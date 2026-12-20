/* What you are told about keys, leftover copies and faults is true, and gives nothing private away. */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { createChat, readChatTranscript, saveChat, writeQueue } from '../src/chats.mjs';
import { diagnostics } from '../src/diagnostics.mjs';
import { sendMessage } from '../src/orchestrator.mjs';
import { addProfile, deleteApiKey, initAcm, keyState, saveApiKey } from '../src/profiles.mjs';
import { forgetOpened, preopen, useStore } from '../src/secret-store.mjs';
import { listCopies } from '../src/team-copies.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { copiesDir, copyNote } from '../src/worktree.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
const cfg = initAcm({ log: silent });
const CANARY = 'CANARY7f3a';
const KEY = `key-${CANARY}-000`;
const cwd = join(root, CANARY);
mkdirSync(cwd);
const add = (name) => ({ name, ...addProfile(cfg, { name, kind: 'glm', apiKey: KEY }, { log: silent }) });

// a store of our own: the system's is not touched
const vault = join(root, 'vault.json');
const program = join(root, 'store.mjs');
writeFileSync(program, `import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const f = ${JSON.stringify(vault)}; const [verb, id] = process.argv.slice(2);
const all = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {};
if (all.locked && verb === 'open') process.exit(5);
if (verb === 'seal') all[id] = readFileSync(0, 'utf8');
if (verb === 'open') process.stdout.write(all[id] ?? '');
if (verb === 'forget') delete all[id];
writeFileSync(f, JSON.stringify(all));
`);
const step = (verb, id, more) => ({ cmd: process.execPath, args: [program, verb, id], timeoutMs: 10_000, ...more });
useStore({ by: 'fake', seal: (s, id) => step('seal', id, { input: s, read: () => ({ by: 'fake', id }) }), open: ({ id }) => step('open', id, { read: (o) => o }), forget: ({ id }) => step('forget', id) });
after(() => useStore(null));

const keyFile = (p) => join(p.home, 'acvx-key.json');
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const one = add('glm-one');
const two = add('glm-two');

test('a key is only called available once it was read; locked, from elsewhere and absent are told apart', async () => {
  assert.equal(keyState(one), 'available', 'in a file');
  await saveApiKey(one, KEY, { ...cfg, secretStore: 'os' });
  assert.equal(keyState(one), 'available');
  forgetOpened();
  assert.equal(keyState(one), 'unchecked');
  const { sealed } = json(keyFile(one));
  const all = json(vault);
  writeFileSync(vault, JSON.stringify({ ...all, locked: true }));
  await assert.rejects(preopen(sealed));
  assert.equal(keyState(one), 'locked');
  writeFileSync(vault, JSON.stringify(all));
  await preopen(sealed);
  assert.equal(keyState(one), 'available', 'unlocked again');
  writeFileSync(keyFile(two), JSON.stringify({ sealed: { by: 'another', id: 'x' } }));
  assert.equal(keyState(two), 'reentry');
  rmSync(keyFile(two));
  assert.equal(keyState(two), 'absent');
});

test('a key is deleted only when asked, never one that is still used', async () => {
  writeFileSync(keyFile(two), readFileSync(keyFile(one), 'utf8')); // both point at the same one
  await assert.rejects(deleteApiKey(cfg, one), /giữ lại/, 'the account is still there');
  assert.ok(existsSync(keyFile(one)));
  const { [one.name]: _, ...others } = cfg.profiles;
  await deleteApiKey({ ...cfg, profiles: others }, one);
  assert.ok(!existsSync(keyFile(one)));
  forgetOpened();
  await preopen(json(keyFile(two)).sealed);
  assert.equal(keyState(two), 'available', 'the other account keeps it');
  await deleteApiKey({ ...cfg, profiles: {} }, two);
  assert.deepEqual(json(vault), {}, 'and with the last one it is gone');
});

test('a copy whose folder is gone is still told', () => {
  mkdirSync(copiesDir(cfg), { recursive: true });
  writeFileSync(copyNote(join(copiesDir(cfg), 'task-abcdef')), JSON.stringify({ cwd, task: CANARY, at: 5, why: 'undecided' }));
  assert.deepEqual(listCopies(cfg).map((c) => [c.name, c.gone, c.why]), [['task-abcdef', true, 'undecided']]);
});

test('what an agent that takes over was given is shown and kept; without a handoff nothing is said', async () => {
  const chat = createChat(cfg, { cwd, title: CANARY });
  const run = async () => {
    const events = [];
    const r = await sendMessage(cfg, chat, 'Không được đổi cổng.', { ui: { event: (e) => events.push(e) }, runTurn: async () => ({ ok: true, text: 'xong', vendorSessionId: 's' }) });
    assert.ok(r.ok, JSON.stringify(r));
    return events.filter((e) => e.type === 'context');
  };
  assert.deepEqual(await run(), []);
  assert.deepEqual(await run(), [], 'the same agent goes on');
  chat.vendors = {};
  const [said] = await run();
  assert.deepEqual([said.how, said.given, said.omitted, said.limits, said.missing], ['handoff', 4, 0, 1, 0]);
  assert.equal(readChatTranscript(cfg, chat.id).at(-1).handoff.given, 4);
});

test('diagnostics: the faults are counted, and nothing tells whose they are', async () => {
  const chat = createChat(cfg, { cwd, title: CANARY });
  saveChat(cfg, { ...chat, interrupted: { at: 1 } });
  writeQueue(cfg, chat.id, [{ id: 'q', text: CANARY, state: 'unknown' }, { id: 'r', text: CANARY }]);
  writeFileSync(join(cfg.hub, 'timings.jsonl'), `${JSON.stringify({ at: Date.now(), provider: CANARY, ok: true, outcome: 'ok', total: 5 })}\n`);
  const d = diagnostics(cfg, { version: `1.2.3-${CANARY}` });
  assert.deepEqual([d.acvx, d.todo.unconfirmed, d.todo.waiting, d.todo.interrupted, d.todo.copies, d.todo.copiesGone, d.todo.keys.absent], ['1.2.3', 1, 2, 1, 1, 1, 2]);
  assert.doesNotMatch(JSON.stringify(d), new RegExp(`${CANARY}|glm-one|[\\\\/]`), 'no name, and no path');

  const { server, token } = createAcmServer({ token: 't', spawnLogin() {}, ensure: async (_, b) => b });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const call = (p, method = 'GET') => fetch(`http://127.0.0.1:${server.address().port}/api/${p}`, { method, headers: { 'x-acm-token': token } });
  try {
    assert.match((await (await call('diagnostics')).json()).acvx, /^\d+\.\d+\.\d+$/);
    assert.deepEqual((await (await call('unconfirmed')).json()).chats, [{ id: chat.id, title: CANARY }], 'which chat, for you only');
    assert.equal((await call('team-copies/task-abcdef?files=0', 'DELETE')).status, 200);
    assert.deepEqual(listCopies(cfg), [], 'taken off the list');
  } finally { server.closeAllConnections(); server.close(); }
});
