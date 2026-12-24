// 1.7.1: whether an inferred lesson helps, from chats that had it against chats that did not.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { appendChatTranscript, createChat, loadChat, saveChat } from '../src/chats.mjs';
import { learningTurn, root } from '../src/learning/client.mjs';
import { operate } from '../src/learning/store.mjs';
import { makeSandbox } from './helpers.mjs';

const { root: dir } = makeSandbox();
const P = 'claude-main';
const cwd = join(dir, 'repo');
mkdirSync(cwd, { recursive: true });
const SAY = 'Trả lời ngắn gọn';

/** A store with one lesson nobody said outright: the same words in two chats, approved. */
function store({ compare = true } = {}) {
  const cfg = { hub: join(dir, randomUUID()), profiles: [P] };
  mkdirSync(join(cfg.hub, 'chats'), { recursive: true });
  const f = (op = 'status', body = {}) => operate(cfg, op, body);
  const set = (more) => { const { mode, reports, trial, muted, ai, epoch } = f().settings; return f('settings', { mode, profiles: [P], reports, trial, muted, ai, agentConsent: ai, epoch, ...more }); };
  const chat = () => createChat(cfg, { cwd, profile: P });
  const send = (c, text = 'Làm việc tiếp theo', tokens = { input: 100, cached: 9000, output: 20 }) => {
    // two messages of a person never have the same time; on a fast computer two of these would
    for (const now = Date.now(); Date.now() === now;);
    const turn = learningTurn(cfg, c, text, P);
    appendChatTranscript(cfg, c.id, [{ role: 'user', text }, { role: 'assistant', text: 'xong', tokens }], turn);
    return turn;
  };
  f('settings', { mode: 'balanced', profiles: [P], reports: false, trial: false, muted: [], ai: false, agentConsent: false, epoch: f().settings.epoch });
  send(chat(), SAY); send(chat(), SAY); f('tick');
  const [r] = f().lessons;
  f('decisions', { requestId: randomUUID(), items: [{ id: r.id, version: r.version, action: 'approve' }] });
  if (compare) set({ compare: true });
  return { cfg, f, set, chat, send, lesson: r.id, tick: () => { for (let i = 0; i < 12; i += 1) f('tick'); } };
}
const left = (c, id) => createHash('sha256').update(`${c.id}:${id}`).digest()[0] % 2 === 1;
/** Chats on one side and the other in turn. Left to chance, about 1 run in 1,500 has under 10 of the first 40 on one side, too few for a verdict. */
const inTurn = (chat, id) => { let held = false; return () => { held = !held; for (;;) { const c = chat(); if (left(c, id) === held) return c; } }; };

test('off unless you turn it on: every lesson goes, nothing is counted', () => {
  const { f, chat, send, tick } = store({ compare: false });
  for (let i = 0; i < 12; i += 1) assert.match(send(chat()).note, /ngắn gọn/);
  tick();
  assert.deepEqual(f().compared, []);
  assert.throws(() => f('settings', { ...{ mode: 'balanced', profiles: [P], reports: false, trial: false, muted: [], epoch: f().settings.epoch }, compare: 'yes' }), { status: 422 });
});

test('a chat is on one side for all its turns, about half of them on each', () => {
  const { chat, send, lesson } = store();
  let held = 0;
  for (let i = 0; i < 60; i += 1) {
    const c = chat();
    const a = send(c); const b = send(c);
    assert.equal(Boolean(a.note), !left(c, lesson));
    assert.equal(Boolean(a.note), Boolean(b.note));
    assert.deepEqual(a.compare, a.note ? { shown: [lesson], held: [] } : { shown: [], held: [lesson] });
    if (!a.note) { held += 1; assert.deepEqual([a.lessons, a.ids], [[], []]); }
  }
  assert.ok(held > 15 && held < 45, String(held));
});

test('what you said outright or wrote down is never left out', () => {
  const { f, chat, send } = store();
  f('remember', { text: 'Dùng pnpm', scope: '*' });
  send(chat(), `Từ nay ${SAY.toLowerCase()}`); f('tick');
  assert.equal(f().lessons.find((r) => !r.own).explicit, 1);
  for (let i = 0; i < 20; i += 1) { const t = send(chat()); assert.match(t.note, /ngắn gọn/); assert.equal(t.compare, undefined); }
  // a store from before 1.7.1 does not say how the lesson came about: it goes too
  const { cfg, chat: other, send: say } = store();
  const file = join(root(cfg), 'active.json');
  const data = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...data, active: data.active.map(({ explicit, ...r }) => r) }));
  for (let i = 0; i < 20; i += 1) assert.match(say(other()).note, /ngắn gọn/);
});

test('counts, tokens and side effects per side; no verdict before there are enough chats', () => {
  const { cfg, f, chat: any, send, tick, lesson } = store();
  const chat = inTurn(any, lesson);
  const seen = { shown: 0, held: 0 };
  for (let i = 0; i < 30; i += 1) {
    const c = chat();
    const on = !left(c, lesson);
    seen[on ? 'shown' : 'held'] += 1;
    send(c, 'Làm việc tiếp theo', { input: on ? 100 : 300, cached: 5000, output: 20 });
    if (!on) send(c, SAY, { input: 300, cached: 5000, output: 20 }); // you had to say it again
    if (on && seen.shown === 1) {
      const now = loadChat(cfg, c.id);
      now.checkpoints = [{ id: 'a', at: new Date(Date.now() + 1000).toISOString(), undone: { at: 'x' }, checks: [{ exit: 1 }] }];
      saveChat(cfg, now);
    }
  }
  tick();
  const [r] = f().compared;
  assert.deepEqual([r.shown.chats, r.held.chats], [seen.shown, seen.held]);
  assert.deepEqual([r.shown.again, r.held.again], [0, seen.held]);
  assert.deepEqual([r.shown.undone, r.shown.failed, r.held.undone], [1, 1, 0]);
  assert.deepEqual([r.shown.fresh, r.held.fresh], [120, 320], 'cache reads are not counted as new');
  assert.deepEqual([r.verdict, r.next, r.looked], [null, 40, false], 'however clear it looks, 30 chats are not enough');
  for (let i = 0; i < 40; i += 1) { const c = chat(); send(c); if (left(c, lesson)) send(c, SAY); }
  tick();
  const [later] = f().compared;
  assert.equal(later.verdict, 'confirmed_better');
  assert.equal(later.looked, true);
});

test('no difference is said to be none, and deleting a lesson or forgetting a chat takes its numbers along', () => {
  const { f, chat, send, tick, lesson } = store();
  const chats = [];
  for (let i = 0; i < 44; i += 1) { const c = chat(); chats.push(c); send(c); }
  tick();
  const [r] = f().compared;
  assert.deepEqual([r.verdict, r.looked, r.next], [null, true, 80]);
  const total = (x) => x.shown.chats + x.held.chats;
  assert.equal(total(r), 44);
  f('forget', { chat: chats[0].id });
  assert.equal(total(f().compared[0]), 43);
  const row = f().lessons.find((l) => l.id === lesson);
  f('decisions', { requestId: randomUUID(), items: [{ id: row.id, version: row.version, action: 'delete' }] });
  assert.deepEqual(f().compared, []);
});
