import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitPlan, PLAN_NOTE } from '../src/plan.mjs';
import { buildPrompt, recordFlow } from '../src/orchestrator.mjs';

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
