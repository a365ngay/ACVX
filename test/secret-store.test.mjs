/* API keys in the system's secret store: no key is ever lost on the way there or back. */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, rmSync, watch, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { getProfile, loadConfig, saveConfig } from '../src/config.mjs';
import { accountIdentity, addProfile, addProfileWithCli, hasApiKey, initAcm, placeKeys, profileEnv, readApiKey, saveApiKey, setApiKey } from '../src/profiles.mjs';
import { forgetOpened, forgetSecret, sealSecret, useStore } from '../src/secret-store.mjs';
import { createAcmServer } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
const cfg = initAcm({ log: silent });
const KEY = `sk-"tricky$(x)'\\%PATH%-${'k'.repeat(40)}`;
const glm = addProfile(cfg, { name: 'glm1', kind: 'glm', apiKey: KEY }, { log: silent });
const gem = addProfile(cfg, { name: 'gem1', kind: 'gemini', apiKey: 'gemini-key-123' }, { log: silent });
const file = (p) => join(p.home, 'acvx-key.json');
const raw = (p) => readFileSync(file(p), 'utf8');

// Windows always has its store. On a Mac the keychain is yours: only the CI machine's is used here.
let has = process.platform === 'win32';
if (!has && process.env.CI) has = await sealSecret('probe-value').then((s) => forgetSecret(s).then(() => true), () => false);

if (process.env.ACVX_NEED_STORE) test('this computer has a store, so nothing below is skipped', () => assert.ok(has));

test('into the store and back: the key stays the same, the file no longer tells it', { skip: !has && 'no secret store to try here' }, async () => {
  cfg.secretStore = 'os';
  assert.deepEqual(await placeKeys(cfg), []);
  for (const [p, key] of [[glm, KEY], [gem, 'gemini-key-123']]) {
    assert.ok(!raw(p).includes(key) && !raw(p).includes(Buffer.from(key).toString('base64')));
    assert.ok(hasApiKey(p));
    forgetOpened(); // as after a restart
    assert.equal(readApiKey(p), key);
  }
  assert.equal(profileEnv(glm).ANTHROPIC_AUTH_TOKEN, KEY);
  assert.match(accountIdentity(glm).org, /…kkkk$/);
  const sealed = raw(glm);
  assert.deepEqual(await placeKeys(cfg), []);
  assert.equal(raw(glm), sealed, 'nothing to do the second time');

  setApiKey(glm, 'another-key-1');
  assert.equal(readApiKey(glm), 'another-key-1');
  await placeKeys(cfg);
  assert.ok(!raw(glm).includes('another-key-1'));

  delete cfg.secretStore;
  forgetOpened();
  assert.deepEqual(await placeKeys(cfg), []);
  assert.equal(JSON.parse(raw(glm)).key, 'another-key-1');
  assert.equal(JSON.parse(raw(gem)).key, 'gemini-key-123');
  assert.equal(JSON.parse(raw(gem)).sealed, undefined);
});

test('a key sealed on another computer is not a crash, and its file stays', async () => {
  const before = raw(gem);
  for (const sealed of [{ by: 'dpapi', data: Buffer.from('from elsewhere').toString('base64') }, { by: 'keychain', id: '00000000-0000-4000-8000-000000000000' }, { by: 'keychain', id: '-x; rm' }, {}]) {
    const text = JSON.stringify({ sealed, tail: 'abcd' });
    writeFileSync(file(gem), text);
    assert.equal(readApiKey(gem), null);
    assert.ok(hasApiKey(gem));
    assert.equal((await placeKeys(cfg)).length, 1);
    assert.equal(raw(gem), text);
  }
  writeFileSync(file(gem), before);
});

test('a store that does not answer holds up the app once, not at every look', { skip: !has }, () => {
  const before = raw(gem);
  const bad = process.platform === 'win32' ? { by: 'dpapi', data: 'AAAA' } : { by: process.platform === 'darwin' ? 'keychain' : 'secret-service', id: '00000000-0000-4000-8000-000000000001' };
  writeFileSync(file(gem), JSON.stringify({ sealed: bad }));
  assert.equal(readApiKey(gem), null);
  const t = performance.now();
  for (let i = 0; i < 20; i++) assert.equal(readApiKey(gem), null);
  assert.ok(performance.now() - t < 100);
  writeFileSync(file(gem), before);
});

test('passes asked for at the same time run one after the other, each with the config of its moment', { skip: !has }, async () => {
  const conf = { ...cfg, secretStore: 'os' };
  const a = placeKeys(() => conf);
  const b = placeKeys(() => { delete conf.secretStore; return conf; });
  assert.deepEqual([await a, await b], [[], []]);
  assert.ok(JSON.parse(raw(glm)).key && JSON.parse(raw(gem)).key);
});

test('when the store does not work, the setting goes back and every key still works', async () => {
  saveConfig(cfg);
  const { server } = createAcmServer({ spawnLogin() {}, ensure: async (_, b) => b });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  try {
    const token = /name="acm-token" content="([^"]+)"/.exec(await (await fetch(base)).text())[1];
    const put = (body) => fetch(`${base}/api/secret-store`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-acm-token': token }, body: JSON.stringify(body) });
    assert.equal((await put({ on: 'yes' })).status, 400);
    const before = raw(glm);
    Object.defineProperty(process, 'platform', { value: 'freebsd' }); // a system without one
    const r = await put({ on: true });
    Object.defineProperty(process, 'platform', real);
    assert.equal(r.status, 409);
    assert.match((await r.json()).error, /glm1.*không mất key nào/);
    assert.equal(loadConfig().secretStore, undefined);
    assert.equal(raw(glm), before);
    if (!has) return;
    assert.deepEqual((await (await put({ on: false })).json()).keysInFiles, []);
    assert.equal((await (await put({ on: true })).json()).secretStore, true);
    assert.ok(JSON.parse(raw(glm)).sealed);
    assert.equal((await (await put({ on: false })).json()).secretStore, false);
    assert.equal(raw(glm).includes(readApiKey(getProfile(loadConfig(), 'glm1'))), true);

    // one key cannot be opened any more: the switch still goes off, the others come back, and it says which
    assert.equal((await put({ on: true })).status, 200);
    writeFileSync(file(gem), JSON.stringify({ sealed: { by: 'elsewhere', id: 'x' } }));
    const off = await (await put({ on: false })).json();
    assert.equal(off.secretStore, false);
    assert.match(off.keyProblems, /^gem1: /);
    assert.ok(JSON.parse(raw(glm)).key);
  } finally { Object.defineProperty(process, 'platform', real); server.closeAllConnections(); server.close(); }
});

/* ---- saving a new key while the store is on: a store that can fail at every step ---- */

const vault = join(root, 'vault.json');
const trouble = join(root, 'trouble');
const program = join(root, 'fake-store.mjs');
writeFileSync(program, `
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const [verb, id] = process.argv.slice(2);
const how = existsSync(${JSON.stringify(trouble)}) ? readFileSync(${JSON.stringify(trouble)}, 'utf8') : '';
const all = existsSync(${JSON.stringify(vault)}) ? JSON.parse(readFileSync(${JSON.stringify(vault)}, 'utf8')) : {};
if (how === verb) process.exit(5);
if (how === 'hang ' + verb) { setInterval(() => {}, 1000); await new Promise(() => {}); }
if (verb === 'seal') { all[id] = readFileSync(0, 'utf8'); writeFileSync(${JSON.stringify(vault)}, JSON.stringify(all)); if (how === 'sealed but says no') process.exit(5); }
if (verb === 'open') process.stdout.write(how === 'opens wrong' ? 'bm8=' : all[id] ?? '');
if (verb === 'forget') { delete all[id]; writeFileSync(${JSON.stringify(vault)}, JSON.stringify(all)); }
`);
const b64 = (s) => Buffer.from(s).toString('base64');
const told = () => (existsSync(trouble) ? readFileSync(trouble, 'utf8') : '');
/** Only the step that is to hang is given up on soon. The others have the time the app gives a store: on a busy computer a program can need more than 1.5 s only to start. */
const step = (verb, id, more = {}) => ({ cmd: process.execPath, args: [program, verb, id], ...(told() === `hang ${verb}` ? { timeoutMs: 1500 } : {}), ...more });
const fakeStore = {
  by: 'fake',
  seal: (secret, id) => step('seal', id, { input: b64(secret), read: () => ({ by: 'fake', id }) }),
  open: ({ id }) => step('open', id, { read: (out) => Buffer.from(out, 'base64').toString() }),
  forget: ({ id }) => step('forget', id),
};
const kept = () => (existsSync(vault) ? Object.values(JSON.parse(readFileSync(vault, 'utf8'))).map((v) => Buffer.from(v, 'base64').toString()) : []);
const OS = { ...cfg, secretStore: 'os' };

async function withFake(run) {
  useStore(fakeStore);
  const before = raw(glm);
  forgetOpened();
  try { await run(); } finally { useStore(null); rmSync(trouble, { force: true }); rmSync(vault, { force: true }); writeFileSync(file(glm), before); }
}

test('a new key goes straight into the store: no file ever holds it', () => withFake(async () => {
  await saveApiKey(glm, 'first-key-1', OS);
  const seen = new Set();
  const look = () => { for (const n of readdirSync(glm.home)) { try { seen.add(readFileSync(join(glm.home, n), 'utf8')); } catch { /* a folder, or gone */ } } };
  const watcher = watch(glm.home, look);
  const timer = setInterval(look, 1);
  try { await saveApiKey(glm, 'canary-key-2', OS); look(); } finally { clearInterval(timer); watcher.close(); } // left running, they would keep this file from ever ending
  assert.ok(seen.size > 1);
  for (const text of seen) assert.ok(!text.includes('canary-key-2') && !text.includes(b64('canary-key-2')));
  forgetOpened();
  assert.equal(readApiKey(glm), 'canary-key-2');
  assert.deepEqual(kept(), ['canary-key-2'], 'the one before is gone from the store');
}));

test('whatever fails, the old key stays and works, the new one is nowhere, and it is said', () => withFake(async () => {
  for (const start of ['sealed', 'file']) {
    rmSync(trouble, { force: true });
    if (start === 'file') await saveApiKey(glm, 'old-key-123', cfg); else await saveApiKey(glm, 'old-key-123', OS);
    const record = raw(glm);
    for (const how of ['seal', 'open', 'hang seal', 'hang open', 'sealed but says no', 'opens wrong']) {
      writeFileSync(trouble, how);
      await assert.rejects(saveApiKey(glm, 'new-key-456', OS), /Kho bí mật/, `${start}: ${how}`);
      rmSync(trouble, { force: true });
      forgetOpened();
      assert.equal(raw(glm), record, how);
      assert.equal(readApiKey(glm), 'old-key-123', how);
      await placeKeys(cfg.secretStore ? cfg : { ...cfg, profiles: {} }); // nothing to do with it
      assert.ok(!kept().includes('new-key-456'), `${how}: left in the store`);
    }
    // the record cannot be written
    const { home } = glm;
    await assert.rejects(saveApiKey(glm, 'new-key-456', OS, { write: () => { throw new Error('đĩa đầy'); } }), /đĩa đầy/);
    assert.equal(glm.home, home);
    assert.equal(raw(glm), record);
    assert.ok(!kept().includes('new-key-456'));
    // somebody else (a terminal) changed the key meanwhile
    const other = JSON.stringify({ key: 'from-terminal', savedAt: 'x' });
    await assert.rejects(saveApiKey(glm, 'new-key-456', OS, { beforeWrite: () => writeFileSync(file(glm), other) }), /vừa được đổi/);
    assert.equal(raw(glm), other);
    assert.ok(!kept().includes('new-key-456'));
  }
}));

test('what could not be cleaned up is remembered without the key, and goes away later', () => withFake(async () => {
  await saveApiKey(glm, 'old-key-123', OS);
  writeFileSync(trouble, 'forget');
  await saveApiKey(glm, 'new-key-456', OS); // saved: only the old one could not be taken out
  const note = join(glm.home, 'acvx-key-cleanup.json');
  assert.ok(existsSync(note));
  assert.ok(!/key-\d/.test(readFileSync(note, 'utf8')));
  assert.deepEqual(kept().sort(), ['new-key-456', 'old-key-123']);
  rmSync(trouble, { force: true });
  forgetOpened();
  assert.deepEqual(await placeKeys({ ...OS, profiles: { glm1: OS.profiles.glm1 } }), []); // the next start
  assert.deepEqual(kept(), ['new-key-456']);
  assert.ok(!existsSync(note));
  assert.equal(readApiKey(glm), 'new-key-456');
}));

test('two new keys at once: the last one asked for wins, whole; a new account gets its key or is not made', () => withFake(async () => {
  await Promise.all([saveApiKey(glm, 'key-number-1', OS), saveApiKey(glm, 'key-number-2', OS)]);
  assert.equal(readApiKey(glm), 'key-number-2');
  assert.deepEqual(kept(), ['key-number-2']);
  const conf = { ...structuredClone(cfg), secretStore: 'os' };
  saveConfig(conf);
  const opts = { env: process.env, log: silent, ensure: async (_, b) => b };
  writeFileSync(trouble, 'seal');
  await assert.rejects(addProfileWithCli(conf, { name: 'fresh', kind: 'glm', apiKey: 'fresh-key-1' }, opts), /Kho bí mật/);
  assert.equal(loadConfig().profiles.fresh, undefined);
  rmSync(trouble, { force: true });
  const made = await addProfileWithCli(loadConfig(), { name: 'fresh', kind: 'glm', apiKey: 'fresh-key-1' }, opts);
  assert.ok(!raw(made).includes('fresh-key-1'));
  assert.equal(readApiKey(made), 'fresh-key-1');
  assert.throws(() => addProfile(loadConfig(), { name: 'direct', kind: 'glm', apiKey: 'direct-key-1' }, { log: silent }), /kho bí mật/i);
  saveConfig(cfg);
}));
