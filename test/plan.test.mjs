import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planWatch, splitPlan, PLAN_REMINDER, PLAN_NOTE, PLAN_NOTE_COMPACT, PLAN_TOOL_NOTE } from '../src/plan.mjs';
import { PLAN_CALL, planReply } from '../src/plan-tool.mjs';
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

test('plan: Claude is told of its tool, agents without one are asked for acm-plan, the others for nothing', () => {
  const cfg = { hub: process.cwd(), tokenSaver: { mode: 'normal' } };
  const chat = { id: 'chat0001', overrides: {}, vendors: {} };
  for (const p of ['agy', 'zcli']) assert.ok(buildPrompt(cfg, chat, [], p, 'x').includes(PLAN_NOTE), p);
  for (const p of ['codex', 'gemini']) assert.ok(!/acm-plan|update_plan/.test(buildPrompt(cfg, chat, [], p, 'x')), p);
  for (const mode of ['normal', 'balanced', 'maximum']) {
    const said = buildPrompt({ ...cfg, tokenSaver: { mode } }, chat, [], 'claude', 'x');
    assert.ok(said.includes(PLAN_TOOL_NOTE) && !said.includes(PLAN_NOTE) && !said.includes(PLAN_NOTE_COMPACT), mode);
  }
  assert.ok(!/acm-plan|update_plan/.test(buildPrompt({ ...cfg, ui: { planCards: false } }, chat, [], 'claude', 'x')));
});

test('plan: both notes ask for a last update before the final answer', () => {
  assert.match(PLAN_NOTE, /Trước khi viết câu trả lời cuối, luôn gửi lại khối/);
  assert.match(PLAN_NOTE_COMPACT, /repost it one last time right before your final answer/);
  const cfg = { hub: process.cwd(), tokenSaver: { mode: 'maximum' } };
  const chat = { id: 'chat0001', overrides: {}, vendors: {} };
  assert.ok(buildPrompt(cfg, chat, [], 'agy', 'x').includes(PLAN_NOTE_COMPACT));
  assert.match(PLAN_TOOL_NOTE, /once more before your final answer/);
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
  assert.match(PLAN_REMINDER, /Mark only steps really done/);
  assert.ok(PLAN_REMINDER.includes(PLAN_CALL));
  w.call({ advance: true });
  assert.equal(steps(w, 5), '----R', 'a call starts the count again, with a step marked as being done');
});

test('plan: what each call of the tool makes of the list', () => {
  const w = planWatch();
  const short = (r) => r.error ?? `${r.plan.title ?? '-'}: ${r.plan.todos.map((t) => `${t.text}${{ completed: '+', in_progress: '>', pending: '' }[t.status]}`).join(' ')} (${r.said})`;
  assert.match(short(w.call({ advance: true })), /no list in this turn yet/);
  assert.match(short(w.call({})), /no list in this turn yet/);
  assert.equal(short(w.call({ title: ' Ba việc ', steps: [{ text: 'A' }, { text: ' B ' }, { text: 'C' }] })), 'Ba việc: A> B C (0/3 done, now: A)');
  assert.equal(short(w.call({ advance: true })), 'Ba việc: A+ B> C (1/3 done, now: B)');
  assert.match(short(w.call({ title: { toString: 1 } })), /Send "steps"/);
  const odd = { toString: 1, valueOf: 1 }; // JSON an agent can send, and no text can be made of it
  assert.match(short(w.call({ steps: [{}, null, 5, { text: ' ' }, { text: odd }] })), /needs its "text"/);
  assert.equal(short(w.call({ advance: true })), 'Ba việc: A+ B+ C> (2/3 done, now: C)', 'a call that cannot be read changes nothing');
  assert.equal(short(w.call({ advance: true })), 'Ba việc: A+ B+ C+ (3/3 done)');
  assert.equal(short(w.call({ advance: true })), 'Ba việc: A+ B+ C+ (3/3 done)');
  // the plan changed: the whole list again, in any state, plain texts and unknown states too
  assert.equal(short(w.call({ steps: [{ text: 'A', status: 'completed' }, { text: 'D', status: 'pending' }, { text: 'C', status: 'completed' }, 'E', { text: 'F', status: 'later' }] })), 'Ba việc: A+ D> C+ E F (2/5 done, now: D)');
  assert.equal(short(w.call({ title: 'Mới', steps: [{ text: 'X', status: 'in_progress' }, { text: 'Y', status: 'in_progress' }, { text: 'Z' }] })), 'Mới: X> Y> Z (0/3 done, now: X)');
  assert.equal(short(w.call({ advance: true })), 'Mới: X+ Y> Z (1/3 done, now: Y)', 'two at once: the other one goes on');
  const long = w.call({ steps: Array.from({ length: 80 }, (_, i) => ({ text: 'x'.repeat(400) + i })) }).plan.todos;
  assert.deepEqual([long.length, long[0].text.length], [50, 300]);
});

test('plan: the tool is given over the turn itself, in the words Claude Code expects', () => {
  const ask = (method, params, call = () => ({ said: 'ok' })) => planReply({ jsonrpc: '2.0', id: 7, method, params }, call);
  assert.deepEqual(ask('initialize', { protocolVersion: '2025-11-25' }).result, { protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'acm_plan', version: '1.0.0' } });
  const [tool, ...more] = ask('tools/list').result.tools;
  assert.equal(more.length, 0);
  assert.equal(`mcp__acm_plan__${tool.name}`, PLAN_CALL);
  assert.equal(tool._meta['anthropic/alwaysLoad'], true, 'else claude has to look it up before it can use it');
  assert.equal(tool.annotations.readOnlyHint, true, 'else it is refused in plan mode');
  const call = (input, id) => ({ said: `${JSON.stringify(input)} ${id}` });
  assert.deepEqual(ask('tools/call', { name: 'update_plan', arguments: { advance: true }, _meta: { 'claudecode/toolUseId': 't1' } }, call), { jsonrpc: '2.0', id: 7, result: { content: [{ type: 'text', text: '{"advance":true} t1' }] } });
  assert.deepEqual(ask('tools/call', { name: 'update_plan' }, () => ({ error: 'no' })).result, { content: [{ type: 'text', text: 'no' }], isError: true });
  const broken = ask('tools/call', { name: 'update_plan' }, () => { throw new Error('x'); }).result;
  assert.deepEqual(broken, { content: [{ type: 'text', text: 'The list was not changed: x' }], isError: true }, 'claude waits for an answer, whatever happens');
  assert.equal(ask('tools/call', { name: 'other' }).error.code, -32601);
  assert.equal(ask('resources/list').error.code, -32601);
  assert.deepEqual(planReply({ jsonrpc: '2.0', method: 'notifications/initialized' }), { jsonrpc: '2.0', id: 0, result: {} });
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
