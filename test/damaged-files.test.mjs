// A power cut can leave a file empty or full of zeros. One such file must not take the others with it.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { chatPaths, createChat, deleteChat, listChats, loadChat, readChatTranscript, readQueue, writeQueue } from '../src/chats.mjs';
import { copyConfig, loadConfig, loadState, saveConfig } from '../src/config.mjs';
import { copyOf, readJsonOr, writeJsonAtomic } from '../src/fsx.mjs';
import { openIndex } from '../src/history/indexer.mjs';
import { operate } from '../src/learning/store.mjs';
import { addProfile, initAcm } from '../src/profiles.mjs';
import { readMeta } from '../src/projects.mjs';
import { createAcmServer, recoverInterrupted } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
const home = join(root, 'acm');
let c; let server; let call;
before(async () => {
  c = initAcm({ log: silent });
  addProfile(c, { name: 'claude-2', kind: 'claude' }, { log: silent });
  let token;
  ({ server, token } = createAcmServer({ ensure: async (_, b) => b, runTurn: async (o) => { o.onEvent({ type: 'text', text: 'xong' }); return { ok: true, text: 'xong', vendorSessionId: 's' }; } }));
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  call = async (path, body, method = body ? 'POST' : 'GET') => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, { method, headers: { 'x-acm-token': token, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const text = await r.text();
    assert.equal(r.status, 200, `${path}: ${text.slice(0, 200)}`);
    try { return JSON.parse(text); } catch { return text; }
  };
});
after(() => { server.closeAllConnections(); server.close(); });
const folder = (name) => { const p = join(root, name); mkdirSync(p, { recursive: true }); return p; };
const zeros = (file) => { const n = statSync(file).size; assert.ok(n > 0, file); writeFileSync(file, Buffer.alloc(n)); };

test('zeros in the settings, a chat, the projects, the quotas and a queue: everything is still there', async () => {
  const cwd = folder('a');
  const chat = await call('chats', { cwd });
  await call(`chats/${chat.id}/send`, { text: 'Việc một' });
  await call(`chats/${chat.id}`, { title: 'Tên tôi đặt' }, 'PATCH');
  await call(`chats/${chat.id}/send`, { text: 'Việc hai' });
  const other = await call('chats', { cwd: folder('b') });
  await call('projects/folders', { name: 'IOC' });
  writeQueue(c, other.id, [{ id: 'q', text: 'chờ', at: new Date().toISOString() }]);
  const names = Object.values(readMeta(c).folders).map((f) => f.name);
  assert.deepEqual(names, ['IOC']);

  for (const f of [join(home, 'acm.json'), join(home, 'state.json'), join(c.hub, 'projects.json'), chatPaths(c, chat.id).meta, chatPaths(c, other.id).queue]) zeros(f);
  assert.deepEqual(Object.keys(loadConfig().profiles).sort(), ['claude-2', 'claude-main', 'codex-main']);
  assert.ok(existsSync(join(home, 'acm.json.damaged')), 'the damaged one is kept');
  assert.deepEqual(JSON.parse(readFileSync(join(home, 'acm.json'), 'utf8')).profiles['claude-2'].provider, 'claude', 'and replaced');
  assert.deepEqual(loadState(), { profiles: {} });
  assert.deepEqual(Object.values(readMeta(c).folders).map((f) => f.name), names);
  assert.deepEqual(readQueue(c, other.id), []);
  assert.deepEqual(await recoverInterrupted(c), []);
  assert.equal((await call('chats')).length, 2);
  const seen = await call(`chats/${chat.id}`);
  assert.equal(seen.chat.title, 'Tên tôi đặt');
  assert.equal(seen.transcript.length, 4);
  await call('overview');
  await call(`chats/${chat.id}/send`, { text: 'Việc ba' });
  assert.equal(JSON.parse(readFileSync(chatPaths(c, chat.id).meta, 'utf8')).cwd, cwd, 'whole again');
});

test('a chat with no copy either is left out, its history stays, the others open', async () => {
  const lost = createChat(c, { cwd: folder('c') });
  await call(`chats/${lost.id}/send`, { text: 'giữ lại' });
  for (const f of [chatPaths(c, lost.id).meta, copyOf(chatPaths(c, lost.id).meta)]) zeros(f);
  const left = listChats(c).map((x) => x.id);
  assert.ok(left.length && !left.includes(lost.id));
  assert.throws(() => loadChat(c, lost.id), /bị hỏng/);
  await recoverInterrupted(c);
  await call('overview');
  assert.equal(readChatTranscript(c, lost.id)[0].text, 'giữ lại');
});

test('history with zeros at its end: what is before them is read, and the next turn is added after', async () => {
  const chat = createChat(c, { cwd: folder('d') });
  await call(`chats/${chat.id}/send`, { text: 'trước' });
  const file = chatPaths(c, chat.id).transcript;
  writeFileSync(file, Buffer.concat([readFileSync(file), Buffer.alloc(300)]));
  await call(`chats/${chat.id}/send`, { text: 'sau' });
  assert.deepEqual(readChatTranscript(c, chat.id).map((e) => e.text), ['trước', 'xong', 'sau', 'xong']);
});

test('settings that are damaged with no copy are not started over', () => {
  const file = join(home, 'acm.json');
  const good = readFileSync(file);
  const copy = readFileSync(copyOf(file));
  try {
    writeFileSync(file, '{ "profiles": '); writeFileSync(copyOf(file), '');
    assert.throws(() => loadConfig(), /acm\.json/);
    assert.throws(() => initAcm({ log: silent }), /acm\.json/);
    assert.equal(readFileSync(file, 'utf8'), '{ "profiles": ');
  } finally { writeFileSync(file, good); writeFileSync(copyOf(file), copy); }
  saveConfig(loadConfig());
  assert.deepEqual(readFileSync(copyOf(file)), readFileSync(file), 'each save keeps a copy');
  if (process.platform !== 'win32') assert.equal(statSync(copyOf(file)).mode & 0o777, 0o600, 'as private as the file');
  // an older ACVX saved it: the copy follows at the next start, and never from a damaged one
  writeFileSync(file, JSON.stringify({ ...loadConfig(), older: true }));
  copyConfig();
  assert.equal(JSON.parse(readFileSync(copyOf(file), 'utf8')).older, true);
  zeros(file);
  copyConfig();
  assert.equal(loadConfig().older, true);
});

test('a file that only cannot be read now is not taken for a damaged one', () => {
  const file = join(folder('e'), 'x.json');
  writeJsonAtomic(file, { a: 1 }, { copy: true });
  assert.deepEqual(readJsonOr(file), { a: 1 });
  assert.equal(readJsonOr(join(root, 'none.json'), 7), 7);
  assert.throws(() => readJsonOr(folder('e')), /Cannot read/); // a folder: EISDIR, as a locked file gives EBUSY
});

test('a damaged history index is made again; a damaged lesson store is kept aside', () => {
  const file = join(folder('f'), 'index.sqlite');
  writeFileSync(file, Buffer.alloc(8192, 1));
  const db = openIndex(file);
  assert.equal(db.prepare('SELECT count(*) n FROM sessions').get().n, 0);
  db.close();
  assert.ok(existsSync(`${file}.damaged`));

  const cfg = { hub: folder('g') };
  operate(cfg, 'status');
  mkdirSync(join(cfg.hub, 'learning-v1'), { recursive: true });
  const store = join(cfg.hub, 'learning-v1', 'memory.sqlite');
  writeFileSync(store, Buffer.alloc(8192));
  assert.equal(operate(cfg, 'status').settings.mode, 'off');
  assert.ok(existsSync(`${store}.damaged`));
});

test('a deleted chat leaves no copy behind', () => {
  const chat = createChat(c, { cwd: folder('h') });
  deleteChat(c, chat.id);
  assert.deepEqual(readdirSync(join(c.hub, 'chats')).filter((f) => f.startsWith(chat.id)), []);
});
