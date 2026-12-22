import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planWatch, splitPlan, PLAN_REMINDER, PLAN_NOTE, PLAN_NOTE_COMPACT } from '../src/plan.mjs';
import { buildPrompt, recordFlow } from '../src/orchestrator.mjs';
import { leftOpen } from '../src/web/public/todos.js';

test('plan: the last acm-plan block becomes the checklist and leaves the reply', () => {
  const text = 'Bắt đầu.\n\n```acm-plan\n[ ] A\n```\nGiữa.\n```acm-plan\n**Trích khung hình rồi viết SRS**\n- [x] Kiểm tra video\n2. [>] Chuyển giọng nói\n[ ] Viết SRS\n```\nCuối.';
  const { text: rest, plan } = splitPlan(text);
  assert.equal(rest, 'Bắt đầu.\n\nGiữa.\n\nCuối.');
  assert.equal(plan.title, 'Trích khung hình rồi viết SRS');
  assert.deepEqual(plan.todos.map((t) => t.status), ['completed', 'in_progress', 'pending']);
  assert.equal(plan.todos[1].text, 'Chuyển giọng nói');
});

test('plan: text without a block or with an empty block is left alone', () => {
  assert.deepEqual(splitPlan('Xong.'), { text: 'Xong.', plan: null });
  assert.equal(splitPlan('```acm-plan\nchỉ có tiêu đề\n```').plan, null);
});

test('plan: only agents without a native task list are asked for acm-plan', () => {
  const cfg = { hub: process.cwd(), tokenSaver: { mode: 'normal' } };
  const chat = { id: 'chat0001', overrides: {}, vendors: {} };
  for (const p of ['claude', 'agy', 'zcli']) assert.ok(buildPrompt(cfg, chat, [], p, 'x').includes(PLAN_NOTE), p);
  for (const p of ['codex', 'gemini']) assert.ok(!buildPrompt(cfg, chat, [], p, 'x').includes('acm-plan'), p);
  assert.ok(!buildPrompt({ ...cfg, ui: { planCards: false } }, chat, [], 'claude', 'x').includes('acm-plan'));
});

test('plan: both notes ask for a last update before the final answer', () => {
  assert.match(PLAN_NOTE, /Trước khi viết câu trả lời cuối, luôn gửi lại khối/);
  assert.match(PLAN_NOTE_COMPACT, /repost it one last time right before your final answer/);
  const cfg = { hub: process.cwd(), tokenSaver: { mode: 'maximum' } };
  const chat = { id: 'chat0001', overrides: {}, vendors: {} };
  assert.ok(buildPrompt(cfg, chat, [], 'claude', 'x').includes(PLAN_NOTE_COMPACT));
});

test('plan: the saved flow keeps one checklist with its title', () => {
  const flow = recordFlow();
  flow.add({ type: 'todos', title: 'Việc', todos: [{ text: 'A', status: 'pending' }] });
  flow.add({ type: 'tool', name: 'Read', detail: 'a.png' });
  flow.add({ type: 'todos', todos: [{ text: 'A', status: 'completed' }] });
  const { flow: saved } = flow.entry(1);
  assert.equal(saved.filter((f) => f.k === 'todos').length, 1);
  assert.equal(saved[0].title, 'Việc');
  assert.equal(saved[0].todos[0].status, 'completed');
});

test('plan: a full record still takes the state of its checklist', () => {
  const flow = recordFlow();
  flow.add({ type: 'todos', todos: [{ text: 'A', status: 'pending' }] });
  for (let i = 0; i < 500; i++) flow.add({ type: 'tool', name: 'Read', detail: `${i}` });
  flow.add({ type: 'todos', todos: [{ text: 'A', status: 'completed' }] });
  assert.equal(flow.entry(1).flow.find((f) => f.k === 'todos').todos[0].status, 'completed');
});

test('plan: the agent is reminded only while its list is open and has not moved', () => {
  const steps = (w, n) => Array.from({ length: n }, () => (w.step() ? 'R' : '-')).join('');
  const w = planWatch();
  assert.equal(steps(w, 6), '------', 'no list, nothing to recall');
  w.text('```acm-plan\n[>] A\n[ ] B\n```');
  assert.equal(steps(w, 11), '----R----R-');
  w.text('```acm-plan\n[x] A\n[>] B\n```');
  assert.equal(steps(w, 4), '----', 'a new list starts the count again');
  w.text('just text');
  assert.equal(steps(w, 1), 'R', 'other text does not');
  w.text('```acm-plan\n[x] A\n[x] B\n```');
  assert.equal(steps(w, 6), '------', 'all done');
  w.text('```acm-plan\n[ ] A\n[ ] B\n```');
  assert.equal(steps(w, 5), 'R---R', 'no step marked as being done');
  assert.match(PLAN_REMINDER, /only on steps really done/);
});

test('plan: only the last list of a finished turn with steps open gets the note', () => {
  const said = (status, extra = {}) => ({ role: 'assistant', flow: status ? [{ k: 'todos', todos: [{ text: 'A', status }] }] : [], ...extra });
  const added = { role: 'user', injected: true };
  assert.equal(leftOpen([said('in_progress')], 0), true);
  assert.equal(leftOpen([said('completed')], 0), false);
  assert.equal(leftOpen([{ role: 'assistant', text: 'x' }], 0), false, 'no list');
  for (const cut of ['stopped', 'failed', 'crashed']) assert.equal(leftOpen([said('pending', { cut })], 0), false, cut);
  // a message added mid-turn: the later part decides
  const replaced = [said('pending'), added, said('completed')];
  assert.deepEqual([leftOpen(replaced, 0), leftOpen(replaced, 2)], [false, false]);
  assert.equal(leftOpen([said('pending'), added, said(null)], 0), true);
  assert.equal(leftOpen([said('pending'), added, said(null, { cut: 'stopped' })], 0), false);
  assert.equal(leftOpen([said('pending'), { role: 'user' }, said('completed')], 0), true, 'another turn does not replace it');
});
