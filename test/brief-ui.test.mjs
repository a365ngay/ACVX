/*
 * D13: the daily brief as the page asks for it. Only this computer's own page may; off by default; making one starts no
 * turn, writes to no chat or queue, asks nothing outside; and it is quick with a hundred chats. (An attempt to leave
 * this computer is refused by tools/test-env.mjs and makes the run fail.)
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { appendChatTranscript, chatPaths, createChat, loadChat, saveChat } from '../src/chats.mjs';
import { loadConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { createEvents, eventsFile } from '../src/proactive/events.mjs';
import { createBrief } from '../src/web/api-brief.mjs';
import { createBoard } from '../src/web/board.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { measure } from '../tools/brief-bench.mjs';
import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
initAcm({ log: silent });
const cfg = loadConfig();
const folder = (n) => mkdtempSync(join(tmpdir(), `acm-brief-${n}-`));
const A = folder('a'); const B = folder('b');

async function open(t, options = {}) {
  const app = createAcmServer({ token: 't', ensure: async (_, b) => b, runTurn: async () => ({ ok: true, text: 'xong' }), ...options });
  await new Promise((ok) => app.server.listen(0, '127.0.0.1', ok));
  t.after(async () => { await app.stopAll(100); app.server.closeAllConnections(); await new Promise((ok) => app.server.close(ok)); });
  const { port } = app.server.address();
  const call = async (path, body, headers = { 'x-acm-token': 't' }) => {
    const r = await fetch(`http://127.0.0.1:${port}/api/${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
    return [r.status, await r.json()];
  };
  return { ...app, call, port };
}
/** Every file of the chats, the queues and the trash, with what is in it. */
const chatsNow = () => { const h = createHash('sha256'); for (const d of ['chats', 'trash', 'chat-left']) { const dir = join(cfg.hub, d); if (existsSync(dir)) for (const f of readdirSync(dir, { recursive: true }).sort()) { const p = join(dir, String(f)); if (statSync(p).isFile()) h.update(p).update(readFileSync(p)); } } return h.digest('hex'); };

test('off until you turn it on; settings are checked; a sample keeps nothing; off again closes it', async (t) => {
  const { call } = await open(t);
  createChat(cfg, { cwd: A }); createChat(cfg, { cwd: B });
  const [code, v] = await call('brief');
  assert.equal(code, 200);
  assert.deepEqual([v.settings.on, v.brief, v.next, v.trouble], [false, null, null, null]);
  assert.deepEqual([A, B].every((x) => v.folders.includes(x)), true);
  assert.equal((await call('brief/settings', { sample: true, projects: [A] }))[0], 200);
  assert.equal(loadConfig().brief.on, false);
  assert.equal(existsSync(join(cfg.hub, 'proactive-v1')), false, 'nothing is written while it is off');
  for (const bad of [{ on: true, projects: [] }, { on: 'yes' }, { on: true, projects: [A], at: '99:00' }, { on: true, projects: [A], zone: 'x' }, { on: true, projects: [A], days: [] }]) {
    const [status, said] = await call('brief/settings', bad);
    assert.equal(status, 400, JSON.stringify(bad)); assert.match(said.error, /bản tin|ngày trong tuần/);
  }
  assert.equal(loadConfig().brief.on, false);
  const [, on] = await call('brief/settings', { on: true, projects: [A], at: '07:15', zone: 'Asia/Ho_Chi_Minh', days: [1, 2] });
  assert.ok(on.next > Date.now());
  assert.deepEqual(loadConfig().brief, { on: true, projects: [A], at: '07:15', zone: 'Asia/Ho_Chi_Minh', days: [1, 2] });
  const [, off] = await call('brief/settings', { on: false });
  assert.equal(off.settings.on, false);
  assert.deepEqual(off.settings.projects, [A], 'your choice is there when you turn it on again');
  const e = createEvents({ file: eventsFile(cfg.hub) });
  assert.equal(e.open(true), true, 'the file is let go');
  assert.equal(e.since(), null);
  e.close();
});

test('only this computer\'s own page: no token, another host, an agent\'s token and other methods are refused', async (t) => {
  const { call, port } = await open(t);
  for (const headers of [{}, { 'x-acm-token': 'wrong' }, { 'x-acm-approve-token': 't' }, { 'x-acm-mobile-token': 't' }]) {
    assert.equal((await call('brief', null, headers))[0], 401);
    assert.equal((await call('brief/settings', { on: true, projects: [A] }, headers))[0], 401);
  }
  const from = (host, method = 'GET', path = '/api/brief') => new Promise((ok, no) => { const r = http.request({ port, host: '127.0.0.1', path, method, headers: { host, 'x-acm-token': 't' } }, (x) => { x.resume(); ok(x.statusCode); }); r.on('error', no); r.end(); });
  assert.equal(await from('acvx.example.com'), 403);
  assert.equal(await from(`127.0.0.1:${port}`), 200);
  assert.equal(await from(`127.0.0.1:${port}`, 'DELETE'), 404);
  assert.equal(await from(`127.0.0.1:${port}`, 'GET', '/api/brief/settings'), 404);
  assert.equal(loadConfig().brief.on, false);
  // what a phone may ask for is a list of its own (remote-view.mjs, remote/desktop.mjs), and the brief is not on it
  for (const f of ['../src/web/remote-view.mjs', '../remote/desktop.mjs']) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /api-brief|proactive|'brief/);
});

test('its time comes: one brief, no turn, not a byte of a chat or a queue changed; ACVX may close itself as before', async (t) => {
  const asked = [];
  const app = await open(t, { runTurn: async () => { asked.push(1); return { ok: true, text: '' }; } });
  const chat = createChat(cfg, { cwd: A });
  appendChatTranscript(cfg, chat.id, [{ ts: new Date().toISOString(), role: 'assistant', text: '```acm-ask\n{"questions":[{"question":"Chọn gì?"}]}\n```' }]);
  writeFileSync(chatPaths(cfg, chat.id).queue, JSON.stringify([{ id: 'q', text: 'chờ' }]));
  const meta = loadChat(cfg, chat.id); meta.title = 'Hỏi tôi'; saveChat(cfg, meta);
  await app.call('brief/settings', { on: true, projects: [A], at: '08:30', zone: 'UTC' });
  await app.call('brief/settings', { on: false });

  // the same service with a clock of its own, over the real board
  let clock = Date.parse('2031-03-03T07:00:00Z');
  const board = createBoard({ cfg: loadConfig, turns: new Map(), approvals: new Map(), checkOf: () => null });
  const brief = createBrief({ cfg: loadConfig, env: process.env, board: board.view, accounts: () => [], now: () => clock });
  t.after(() => brief.close());
  const respond = () => { const out = {}; return Object.assign(out, { writeHead(s) { out.status = s; }, end(b) { out.body = JSON.parse(b); } }); };
  const set = async (body) => { const res = respond(); await brief.route((async function* () { yield Buffer.from(JSON.stringify(body)); })(), res, { a: 'brief', b: 'settings', method: 'POST' }); return res; };
  assert.equal((await set({ on: true, projects: [A] })).status, 200);
  const before = chatsNow();
  assert.equal(brief.tick(), null, 'not yet');
  clock += 2 * 3_600_000;
  // the board leaves out what is older than a week: the chat spoke by the real clock
  const real = Date.now; Date.now = () => clock; t.after(() => { Date.now = real; });
  const made = brief.tick();
  assert.ok(made);
  assert.equal(brief.tick(), null, 'one a day');
  const v = brief.view();
  assert.equal(v.brief.day, '2031-03-03');
  Date.now = real;
  assert.equal(chatsNow(), before);
  assert.deepEqual(asked, []);
  assert.equal(app.status().busy, false, 'it does not keep ACVX open');
  await set({ on: false });
});

test('what the card shows: the chat by name and where it opens; gone once you have dealt with it', async (t) => {
  const { call, tickBrief } = await open(t);
  const id = createChat(cfg, { cwd: B }).id;
  const chat = loadChat(cfg, id); chat.title = 'Bị ngắt'; chat.interrupted = { text: 'làm tiếp', at: Date.now() - 3_600_000, ask: 'steps' }; saveChat(cfg, chat);
  const sample = async () => (await call('brief/settings', { sample: true, projects: [B] }))[1].sample;
  assert.deepEqual((await sample()).rows.map((r) => [r.kind, r.chat, r.title, r.cwd]), [['cut', id, 'Bị ngắt', B]]);
  assert.equal((await sample()).counts.waiting, 1);
  assert.equal((await call('brief/settings', { sample: true, projects: [A] }))[1].sample.rows.some((r) => r.chat === id), false);
  await call('brief/settings', { on: true, projects: [B] });
  await call(`chats/${id}/send`, { text: 'tiếp' }).catch(() => {}); // the answer is a stream of lines, read to its end
  assert.deepEqual((await sample()).rows.map((r) => r.kind), ['done']);
  assert.equal((await sample()).counts.done, 1);
  tickBrief();
  await call('brief/settings', { on: false });
});

test('a hundred chats: 40 readings after warming up, 95 of 100 within 500 ms', async () => {
  const m = await measure({ chats: 100, rounds: 40 });
  assert.ok(m.rounds >= 30);
  assert.ok(m.p95 <= 500, `p95 ${m.p95} ms`);
});
