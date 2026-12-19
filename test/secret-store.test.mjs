/* API keys in the system's secret store: no key is ever lost on the way there or back. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { getProfile, loadConfig, saveConfig } from '../src/config.mjs';
import { accountIdentity, addProfile, hasApiKey, initAcm, placeKeys, profileEnv, readApiKey, setApiKey } from '../src/profiles.mjs';
import { forgetOpened, forgetSecret, sealSecret } from '../src/secret-store.mjs';
import { createAcmServer } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
const cfg = initAcm({ log: silent });
const KEY = `sk-"tricky$(x)'\\%PATH%-${'k'.repeat(40)}`;
const glm = addProfile(cfg, { name: 'glm1', kind: 'glm', apiKey: KEY }, { log: silent });
const gem = addProfile(cfg, { name: 'gem1', kind: 'gemini', apiKey: 'gemini-key-123' }, { log: silent });
const file = (p) => join(p.home, 'acvx-key.json');
const raw = (p) => readFileSync(file(p), 'utf8');

// Windows always has its store. On a Mac the keychain is yours: only the CI machine's is used here.
let has = process.platform === 'win32';
if (!has && process.env.CI) has = await sealSecret('probe-value').then((s) => forgetSecret(s).then(() => true), () => false);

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
