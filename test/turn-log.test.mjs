import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { initAcm } from '../src/profiles.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { createTurnLog } from '../src/web/turn-log.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const cwd = mkdtempSync(join(makeSandbox().root, 'project-')); // empty: each turn snapshots its folder
initAcm({ log: silent });

const seen = new Map(); // command -> approval id, from the page that stays open
const asked = [];
let finish;
const ask = async (approval, command) => {
  const r = await fetch(approval.url, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-acm-approve-token': approval.token },
    body: JSON.stringify({ tool_name: 'Bash', input: { command } }),
  });
  return r.json();
};
const runTurn = async ({ onEvent, onPreview, approval }) => {
  onEvent({ type: 'todos', todos: [{ text: 'bước cũ', status: 'in_progress' }] });
  asked.push(ask(approval, 'npm test')); // asked early, answered after the log is full
  await until(() => seen.has('npm test'));
  for (let i = 0; i < 20_000; i += 1) onEvent({ type: 'tool', name: 'Read', detail: `f${i}` });
  onEvent({ type: 'todos', todos: [{ text: 'bước mới', status: 'in_progress' }] });
  onEvent({ type: 'background', tasks: [{ id: 'b1', label: 'dev server' }] });
  asked.push(ask(approval, 'git push'));
  onPreview('đang gõ');
  await new Promise((ok) => { finish = ok; });
  return { ok: true, text: 'xong', vendorSessionId: 's1', cost: 0 };
};
const { server, token } = createAcmServer({ runTurn, token: 'test-token', spawnLogin: () => {}, ensure: async (_, b) => b });
let base;
before(async () => { await new Promise((ok) => server.listen(0, '127.0.0.1', ok)); base = `http://127.0.0.1:${server.address().port}`; });
after(() => { finish?.(); server.closeAllConnections(); server.close(); });
const call = (path, body) => fetch(base + path, {
  method: body ? 'POST' : 'GET', headers: { 'x-acm-token': token, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
});

/** Follow a turn like a page does; `events` grows while it runs. */
async function follow(res, events = []) {
  let buf = '';
  const dec = new TextDecoder();
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const ev of lines.map((l) => JSON.parse(l))) { events.push(ev); if (ev.type === 'approval') seen.set(ev.detail, ev.id); }
  }
}
async function until(f) {
  for (let i = 0; i < 1000; i += 1) { if (f()) return; await new Promise((ok) => setTimeout(ok, 10)); }
  assert.fail(`timeout: ${f}`);
}

test('after 20,000 events a reloaded page still shows the pending approval and can answer it', { timeout: 60_000 }, async () => {
  const chat = await (await call('/api/chats', { cwd })).json();
  const sent = follow(await call(`/api/chats/${chat.id}/send`, { text: 'làm việc rất dài' }));
  await until(() => seen.has('git push'));
  await call(`/api/chats/${chat.id}/approval`, { id: seen.get('npm test'), allow: true });
  assert.equal((await asked[0]).allow, true);

  const page = [];
  const reloaded = follow(await call(`/api/chats/${chat.id}/stream`), page);
  await until(() => page.some((e) => e.type === 'preview'));
  const last = (type) => page.filter((e) => e.type === type).at(-1);
  const settled = new Set(page.filter((e) => e.type === 'approval-done').map((e) => e.id));
  const waiting = page.filter((e) => e.type === 'approval' && !settled.has(e.id));
  assert.deepEqual(waiting.map((e) => e.detail), ['git push'], 'the answered one is not asked again');
  assert.equal(last('todos').todos[0].text, 'bước mới');
  assert.equal(last('background').tasks[0].label, 'dev server');
  assert.equal(last('preview').text, 'đang gõ');

  const r = await call(`/api/chats/${chat.id}/approval`, { id: waiting[0].id, allow: true });
  assert.equal(r.status, 200);
  assert.equal((await asked[1]).allow, true);
  await until(() => page.some((e) => e.type === 'approval-done' && e.id === waiting[0].id));
  finish();
  await Promise.all([sent, reloaded]);
  assert.ok(page.some((e) => e.type === 'done'));
});

const bare = (list) => list.map(({ seq, ...ev }) => ev);

test('below the limit the log is replayed as it happened', () => {
  const log = createTurnLog([{ type: 'user' }], 4);
  const more = [{ type: 'todos', todos: [1] }, { type: 'text', text: 'a' }, { type: 'todos', todos: [2] }];
  more.forEach((ev) => log.add(ev));
  assert.deepEqual(bare(log.replay()), [{ type: 'user' }, ...more]);
  assert.deepEqual(log.replay().map((ev) => ev.seq), [1, 2, 3, 4]);
  assert.deepEqual(bare(log.recent(2)), more.slice(-2));
});

test('past the limit steps and old state go, so it cannot grow with them', () => {
  const log = createTurnLog([{ type: 'user' }], 8);
  for (let i = 0; i < 5000; i += 1) {
    log.add({ type: 'tool', name: 'Read' });
    log.add({ type: 'thinking', text: 'x' });
    log.add({ type: 'todos', todos: [i] });
    log.add({ type: 'status', text: `s${i}`, task: `t${i % 2}` });
  }
  assert.ok(log.replay().length <= 8 + 5, `${log.replay().length}`);
  assert.equal(log.replay()[0].type, 'user');
  assert.equal(log.count, 20_001, 'a follower still sees that something happened');
});

test('messages, questions, approvals, team steps, the reply and the end all stay', () => {
  const log = createTurnLog([], 4);
  const all = ['inject', 'text', 'ask', 'team', 'approval', 'approval-done', 'text', 'checkpoint', 'done'].map((type, n) => ({ type, n }));
  all.forEach((ev) => log.add(ev));
  assert.deepEqual(bare(log.replay()), all);
});

test('the phone gets the state set long before the last events', () => {
  const log = createTurnLog([], 100);
  log.add({ type: 'status', text: 'claude-main' });
  log.add({ type: 'background', tasks: ['dev'] });
  for (let i = 0; i < 500; i += 1) log.add({ type: 'tool', n: i });
  assert.deepEqual(log.recent(3).map((ev) => ev.type), ['status', 'background', 'tool', 'tool', 'tool']);
});
