// The data folder stops taking writes (a full disk, a locked file) while turns run: nothing said is lost.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
let refused = () => false; // path → may not be written now
let half = false; // an append leaves half of what it was given, as a disk that just got full does
const real = {};
for (const name of ['writeFileSync', 'appendFileSync', 'renameSync']) {
  real[name] = fs[name];
  fs[name] = (path, ...rest) => {
    const to = String(name === 'renameSync' ? rest[0] : path);
    if (to.startsWith(root) && refused(to)) {
      if (half && name === 'appendFileSync') real[name](path, String(rest[0]).slice(0, Math.ceil(rest[0].length * 0.7)));
      throw Object.assign(new Error(`ENOSPC: no space left on device, ${name}`), { code: 'ENOSPC' });
    }
    return real[name](path, ...rest);
  };
}
syncBuiltinESMExports();

const { initAcm } = await import('../src/profiles.mjs');
const { loadConfig } = await import('../src/config.mjs');
const { anyUnsaved, chatPaths, createChat, keepChat, keepChatTranscript, loadChat, readChatTail, readChatTranscript, readQueue, saveChat, writeUnsaved } = await import('../src/chats.mjs');
const { createAcmServer } = await import('../src/web/server.mjs');

const ours = (p) => p.includes(`${join('shared', 'chats')}`) || p.endsWith('state.json') || p.includes('state.json.acm-tmp');
let c; let server; let base; let token;
let turn = async () => {}; // what the agent does in a turn
let ran = [];
before(async () => {
  initAcm({ log: silent });
  c = loadConfig();
  ({ server, token } = createAcmServer({ ensure: async (_, b) => b, runTurn: async (o) => {
    ran.push(o.prompt);
    await turn(o);
    const text = `trả lời ${ran.length}`;
    o.onEvent({ type: 'text', text });
    return { ok: true, text, vendorSessionId: 's' };
  } }));
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}/api/`;
});
after(() => { server.closeAllConnections(); server.close(); });
beforeEach(() => { refused = () => false; half = false; turn = async () => {}; ran = []; });

async function call(path, body) {
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'x-acm-token': token, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await r.text();
  return { status: r.status, text, events: text.split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }) };
}
const folder = (name) => { const p = join(root, name); fs.mkdirSync(p, { recursive: true }); return p; };
const said = (id) => readChatTranscript(c, id).map((e) => e.text);
const onDisk = (id) => fs.readFileSync(chatPaths(c, id).transcript, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).text);
const metaOnDisk = (id) => JSON.parse(fs.readFileSync(chatPaths(c, id).meta, 'utf8'));
const until = async (ok) => { for (let i = 0; i < 200; i += 1) { if (await ok()) return; await sleep(25); } assert.fail('chờ quá lâu'); };

test('the disk gets full during a turn: the reply is there, you are told, and it is written later, once', async () => {
  const chat = createChat(c, { cwd: folder('a') });
  await call(`chats/${chat.id}/send`, { text: 'một' });
  turn = async () => { refused = ours; };
  const { events } = await call(`chats/${chat.id}/send`, { text: 'hai' });
  assert.equal(events.at(-1).result.ok, true, 'an answered turn is not a failed one');
  assert.ok(events.some((e) => e.type === 'warn' && /giữ nó trong bộ nhớ/.test(e.text)));
  assert.deepEqual(said(chat.id), ['một', 'trả lời 1', 'hai', 'trả lời 2']);
  assert.equal(JSON.parse((await call(`chats/${chat.id}`)).text).transcript.length, 4, 'and on the page');
  assert.equal(readChatTail(c, chat.id, 3).entries.length, 1);
  assert.equal(loadChat(c, chat.id).pendingTurn, undefined);
  assert.deepEqual(onDisk(chat.id), ['một', 'trả lời 1']);
  assert.equal(metaOnDisk(chat.id).pendingTurn.text, 'hai', 'ending now, ACVX would find it as a turn that was cut off');
  writeUnsaved();
  assert.ok(anyUnsaved());

  refused = () => false;
  await until(() => !anyUnsaved());
  assert.deepEqual(onDisk(chat.id), ['một', 'trả lời 1', 'hai', 'trả lời 2']);
  assert.equal(metaOnDisk(chat.id).pendingTurn, undefined);
  turn = async () => {};
  await call(`chats/${chat.id}/send`, { text: 'ba' });
  assert.deepEqual(onDisk(chat.id), ['một', 'trả lời 1', 'hai', 'trả lời 2', 'ba', 'trả lời 3']);
});

test('half a line went in before the disk was full: no entry is there twice, none is broken', () => {
  const chat = createChat(c, { cwd: folder('b') });
  keepChatTranscript(c, chat.id, [{ role: 'user', text: '1' }]);
  refused = ours; half = true;
  keepChatTranscript(c, chat.id, [{ role: 'user', text: '2' }, { role: 'assistant', text: '3' }]);
  keepChatTranscript(c, chat.id, [{ role: 'user', text: '4' }]);
  assert.deepEqual(said(chat.id), ['1', '2', '3', '4']);
  refused = () => false;
  writeUnsaved();
  assert.deepEqual(onDisk(chat.id), ['1', '2', '3', '4']);
  assert.ok(!anyUnsaved());
});

test('only the history is locked: the chat file does not say the turn is over before it is written', () => {
  const chat = createChat(c, { cwd: folder('c') });
  saveChat(c, { ...chat, pendingTurn: { text: 'x', turn: 't1' } });
  refused = (p) => p.endsWith('.jsonl');
  keepChatTranscript(c, chat.id, [{ role: 'user', text: 'x', turn: 't1' }]);
  keepChat(c, { ...chat, title: 'xong' });
  assert.equal(loadChat(c, chat.id).title, 'xong');
  assert.equal(metaOnDisk(chat.id).pendingTurn.turn, 't1');
  refused = () => false;
  writeUnsaved();
  assert.equal(metaOnDisk(chat.id).pendingTurn, undefined);
  assert.deepEqual(onDisk(chat.id), ['x']);
});

test('a full disk before the turn: it does not start, says why, and the chat is free', async () => {
  const chat = createChat(c, { cwd: folder('d') });
  refused = ours;
  const r = await call(`chats/${chat.id}/send`, { text: 'một' });
  assert.equal(r.status, 507);
  assert.match(r.text, /Chưa gửi được/);
  assert.equal(ran.length, 0);
  refused = () => false;
  assert.equal((await call(`chats/${chat.id}/send`, { text: 'một' })).events.at(-1).result.ok, true);
  assert.deepEqual(onDisk(chat.id), ['một', 'trả lời 1']);
});

test('messages that wait are not lost and not sent twice', async () => {
  const chat = createChat(c, { cwd: folder('e') });
  let go; const held = new Promise((ok) => { go = ok; });
  turn = () => held;
  const first = call(`chats/${chat.id}/send`, { text: 'một' });
  await until(() => ran.length === 1);
  await call(`chats/${chat.id}/queue`, { text: 'tin chờ' });
  assert.equal(readQueue(c, chat.id).length, 1);
  turn = async () => {};
  refused = ours;
  go();
  await first;
  await sleep(200);
  assert.equal(ran.length, 1, 'the next turn could not be recorded');
  assert.equal(readQueue(c, chat.id).length, 1, 'so the message waits');
  refused = () => false;
  await until(() => !anyUnsaved());
  await call(`chats/${chat.id}/send`, { text: 'hai' });
  await until(() => said(chat.id).length === 6);
  assert.deepEqual(said(chat.id).filter((t) => !t.startsWith('trả lời')), ['một', 'hai', 'tin chờ']);
  assert.equal(readQueue(c, chat.id).length, 0);
});

test('what a turn is doing can be written nowhere: the disk says so as soon as it can, while the turn runs', async () => {
  const chat = createChat(c, { cwd: folder('f') });
  let go; const held = new Promise((ok) => { go = ok; });
  turn = async (o) => {
    refused = ours;
    o.onEvent({ type: 'tool', id: 'a', name: 'Bash', detail: 'npm run deploy' });
    await held;
    o.onEvent({ type: 'tool-end', id: 'a', status: 'ok' });
  };
  const sent = call(`chats/${chat.id}/send`, { text: 'phát hành' });
  await until(() => anyUnsaved());
  assert.equal(metaOnDisk(chat.id).pendingTurn.ledgerBroken, undefined);
  refused = () => false;
  await until(() => metaOnDisk(chat.id).pendingTurn?.ledgerBroken === true);
  go();
  await sent;
  assert.equal(metaOnDisk(chat.id).pendingTurn, undefined);
});
