import assert from 'node:assert/strict';
import { request } from 'node:http';
import { after, before, test } from 'node:test';

import { loadChat, saveChat } from '../src/chats.mjs';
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
  Object.assign(full, { turnAt: Date.now(), pendingTurn: { text: 'viết báo cáo tuần', at: Date.now(), auto: 0 } });
  saveChat(c, full);
  // an old one (over a day) is kept but not resumed by itself; one already resumed once neither
  const old = (await call('POST', '/api/chats', { cwd: process.cwd() })).json();
  saveChat(c, { ...loadChat(c, old.id), pendingTurn: { text: 'cũ', at: Date.now() - 2 * 86_400_000, auto: 0 } });
  const again = (await call('POST', '/api/chats', { cwd: process.cwd() })).json();
  saveChat(c, { ...loadChat(c, again.id), pendingTurn: { text: 'lần hai', at: Date.now(), auto: 1 } });

  const ids = recoverInterrupted(c);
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
  assert.equal((await call('GET', `/api/chats/${chat.id}`)).json().transcript.length, 2);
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
  assert.deepEqual(recoverInterrupted(c).filter((id) => id === chat.id), []);
  release(); gate = null;
  await wait(async () => !(await call('GET', `/api/chats/${chat.id}`)).json().chat.running);
});
