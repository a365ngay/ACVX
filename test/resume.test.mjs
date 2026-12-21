import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { chatPaths, loadChat, readChatTranscript, saveChat } from '../src/chats.mjs';
import { loadConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { createAcmServer, recoverInterrupted } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
initAcm({ log: silent });

const prompts = [];
let gate = null;
const runTurn = async (opts) => {
  prompts.push(opts.prompt);
  if (gate) await gate;
  return { ok: true, text: 'xong', vendorSessionId: opts.vendorSessionId ?? 'sess-1', cost: 0 };
};
const { server, token } = createAcmServer({ runTurn, token: 'test-token', spawnLogin: () => {} });
let port;
before(async () => { await new Promise((ok) => server.listen(0, '127.0.0.1', ok)); port = server.address().port; });
after(() => server.close());

function call(method, path, body) {
  return new Promise((ok, fail) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers: { 'x-acm-token': token, 'content-type': 'application/json' } }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => ok({ status: res.statusCode, text: data, json: () => JSON.parse(data) }));
    });
    req.on('error', fail);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}
const wait = async (f) => { for (let i = 0; i < 200 && !(await f()); i += 1) await new Promise((r) => setTimeout(r, 20)); };

test('a running turn keeps its request on the chat; it is cleared when the turn ends', async () => {
  const chat = (await call('POST', '/api/chats', { cwd: process.cwd() })).json();
  let release;
  gate = new Promise((ok) => { release = ok; });
  const sent = call('POST', `/api/chats/${chat.id}/send`, { text: 'sửa màn hình đăng nhập' });
  await wait(() => prompts.length > 0);
  assert.equal(loadChat(loadConfig(), chat.id).pendingTurn?.text, 'sửa màn hình đăng nhập');
  release(); gate = null;
  await sent;
  assert.equal(loadChat(loadConfig(), chat.id).pendingTurn, undefined);
});

test('after a restart, a cut-off turn becomes interrupted, is resumed with its request, and only once', async () => {
  const c = loadConfig();
  const chat = (await call('POST', '/api/chats', { cwd: process.cwd() })).json();
  const full = loadChat(c, chat.id);
  Object.assign(full, { turnAt: Date.now(), pendingTurn: { text: 'viết báo cáo tuần', at: Date.now(), auto: 0, turn: 'week' } });
  saveChat(c, full);
  writeFileSync(chatPaths(c, chat.id).run, JSON.stringify({ turn: 'week', phase: 'run', open: [] }));
  // an old one (over a day) is kept but not resumed by itself; one already resumed once neither
  const old = (await call('POST', '/api/chats', { cwd: process.cwd() })).json();
  saveChat(c, { ...loadChat(c, old.id), pendingTurn: { text: 'cũ', at: Date.now() - 2 * 86_400_000, auto: 0 } });
  const again = (await call('POST', '/api/chats', { cwd: process.cwd() })).json();
  saveChat(c, { ...loadChat(c, again.id), pendingTurn: { text: 'lần hai', at: Date.now(), auto: 1 } });

  const ids = await recoverInterrupted(c);
  assert.deepEqual(ids, [chat.id]);
  const rec = loadChat(c, chat.id);
  assert.equal(rec.turnAt, undefined);
  assert.equal(rec.interrupted.text, 'viết báo cáo tuần');
  assert.equal(loadChat(c, old.id).interrupted.text, 'cũ');

  // "Tiếp tục lượt bị ngắt" (the same path the start-up resume takes)
  const view = (await call('GET', `/api/chats/${chat.id}`)).json();
  assert.equal(view.chat.interrupted.text, 'viết báo cáo tuần');
  const n = prompts.length;
  assert.equal((await call('POST', `/api/chats/${chat.id}/resume`, {})).status, 200);
  await wait(async () => !(await call('GET', `/api/chats/${chat.id}`)).json().chat.running && prompts.length > n);
  assert.match(prompts.at(-1), /bị ngắt giữa chừng/);
  assert.match(prompts.at(-1), /viết báo cáo tuần/);
  const after2 = loadChat(c, chat.id);
  assert.equal(after2.interrupted, undefined);
  assert.equal(after2.pendingTurn, undefined);
  // the cut-off turn stays in the history (your message + a cut note), then the resumed turn
  const tr = (await call('GET', `/api/chats/${chat.id}`)).json().transcript;
  assert.deepEqual(tr.map((e) => [e.role, e.text, e.cut ?? null, e.resumed ?? null]), [
    ['user', 'viết báo cáo tuần', null, null],
    ['assistant', '', 'crashed', null],
    ['user', '↻ Tiếp tục lượt bị ngắt', null, true],
    ['assistant', 'xong', null, null],
  ]);
  // nothing left to resume
  assert.equal((await call('POST', `/api/chats/${chat.id}/resume`, {})).status, 404);
});

test('a resumed turn cut off again is not resumed by itself', async () => {
  const c = loadConfig();
  const chat = (await call('POST', '/api/chats', { cwd: process.cwd() })).json();
  saveChat(c, { ...loadChat(c, chat.id), interrupted: { text: 'việc dở', at: Date.now(), auto: 0 } });
  let release;
  gate = new Promise((ok) => { release = ok; });
  const n = prompts.length;
  await call('POST', `/api/chats/${chat.id}/resume`, {});
  await wait(() => prompts.length > n);
  const mid = loadChat(c, chat.id).pendingTurn;
  assert.equal(mid.text, 'việc dở', 'the original request is kept, not the resume note');
  assert.equal(mid.auto, 1);
  // acm stops now: on the next start it is kept for you, not run again
  assert.deepEqual((await recoverInterrupted(c)).filter((id) => id === chat.id), []);
  release(); gate = null;
  await wait(async () => !(await call('GET', `/api/chats/${chat.id}`)).json().chat.running);
});

test('a cut-off turn is read back from the native session it was writing, and that session is resumed', async () => {
  const c = loadConfig();
  const chat = (await call('POST', '/api/chats', { cwd: process.cwd() })).json();
  const sid = '9b18106a-0000-4000-8000-00000000abcd';
  const at = Date.now() - 60_000;
  const dir = join(c.hub, 'claude', 'projects', 'D--cut-turn');
  mkdirSync(dir, { recursive: true });
  const line = (type, t, content) => JSON.stringify({ type, sessionId: sid, cwd: 'D:\\cut', timestamp: new Date(t).toISOString(), message: { role: type, content } });
  writeFileSync(join(dir, `${sid}.jsonl`), [
    line('assistant', at - 3_600_000, [{ type: 'text', text: 'lượt cũ hơn' }]),
    line('user', at + 100, '[acm] ngữ cảnh + yêu cầu'),
    line('assistant', at + 5_000, [{ type: 'text', text: 'Đã đọc mã, đang sửa parser.' }]),
    line('assistant', at + 9_000, [{ type: 'text', text: 'Sửa xong 2/3 file.' }]),
  ].join('\n'));
  saveChat(c, { ...loadChat(c, chat.id), turnAt: at, pendingTurn: { text: 'sửa parser', at, auto: 1, session: { provider: 'claude', profile: 'p1', id: sid } } });

  assert.deepEqual((await recoverInterrupted(c)).filter((id) => id === chat.id), []);
  const tr = readChatTranscript(c, chat.id);
  assert.equal(tr.at(-1).cut, 'crashed');
  assert.equal(tr.at(-1).text, 'Đã đọc mã, đang sửa parser.\n\nSửa xong 2/3 file.');
  assert.equal(tr.at(-2).resumed, true, 'an auto-resumed turn does not repeat the request');
  const rec = loadChat(c, chat.id);
  assert.deepEqual(rec.vendors.claude, { id: sid, synced: tr.length });
  assert.equal(rec.native[sid], 'rebase');
  assert.equal(rec.interrupted.session, undefined);
});

test('stopping a turn keeps your message and the partial reply in the history', async () => {
  const c = loadConfig();
  let started = false;
  const stopping = createAcmServer({
    token: 'stop-token', spawnLogin: () => {},
    runTurn: async ({ signal, onEvent }) => {
      onEvent({ type: 'text', text: 'Đang làm dở' });
      started = true;
      if (!signal.aborted) await new Promise((ok) => signal.addEventListener('abort', ok, { once: true }));
      return { ok: false, text: 'Đang làm dở', vendorSessionId: 'sess-stop', error: { kind: 'aborted', message: 'Đã dừng' } };
    },
  });
  await new Promise((ok) => stopping.server.listen(0, '127.0.0.1', ok));
  const p2 = stopping.server.address().port;
  const call2 = (method, path, body) => new Promise((ok, fail) => {
    const req = request({ host: '127.0.0.1', port: p2, method, path, headers: { 'x-acm-token': 'stop-token', 'content-type': 'application/json' } }, (res) => {
      let data = '';
      res.on('data', (d) => { data += d; });
      res.on('end', () => ok({ status: res.statusCode, json: () => JSON.parse(data) }));
    });
    req.on('error', fail);
    req.end(body ? JSON.stringify(body) : undefined);
  });
  try {
    const chat = (await call2('POST', '/api/chats', { cwd: process.cwd() })).json();
    const sent = call2('POST', `/api/chats/${chat.id}/send`, { text: 'làm việc dài' });
    await wait(() => started);
    await call2('POST', `/api/chats/${chat.id}/abort`, {});
    await sent;
    await wait(async () => !(await call2('GET', `/api/chats/${chat.id}`)).json().chat.running);
    const tr = readChatTranscript(c, chat.id);
    assert.deepEqual(tr.map((e) => [e.role, e.text, e.cut ?? null]), [['user', 'làm việc dài', null], ['assistant', 'Đang làm dở', 'stopped']]);
    assert.equal(loadChat(c, chat.id).vendors[tr[1].provider].id, 'sess-stop');
  } finally {
    stopping.server.close();
  }
});
