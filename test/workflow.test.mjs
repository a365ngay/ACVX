// 1.9.0: work written down as steps, each with its own permission; it can be stopped and gone on with.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as run } from 'node:test';

import { chatPaths, createChat, deleteChat, loadChat, readChatTranscript, saveChat } from '../src/chats.mjs';
import { loadConfig, saveConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { setProjectCheck } from '../src/projects.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { recoverInterrupted } from '../src/web/recover.mjs';
import { beginRun, dropWorkflow, endRun, goOn, isOpen, listWorkflows, normalizeWorkflow, putWorkflow, skipStep, stepMessage, stepOver } from '../src/workflow.mjs';
import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
const test = (name, fn) => run(name, { timeout: 40_000 }, fn);
initAcm({ log: silent });
const tick = (ms) => new Promise((ok) => setTimeout(ok, ms));
const until = async (fn, what = '') => { const end = Date.now() + 20_000; for (;;) { const r = await fn(); if (r) return r; assert.ok(Date.now() < end, `never: ${what || fn}`); await tick(15); } };
const step = (title, permission, prompt = `làm ${title}`, pause = false) => ({ kind: 'agent', title, permission, prompt, pause });
const CHECK = { kind: 'check', title: 'Kiểm tra' };

test('a definition: every agent step says its permission and its work; the first never waits', () => {
  const w = normalizeWorkflow({ name: ' A ', steps: [{ ...step('1', 'plan'), pause: true }, { ...CHECK, pause: 1, prompt: 'x', permission: 'full' }] });
  assert.deepEqual([w.name, w.steps[0].pause, w.steps[1]], ['A', false, { kind: 'check', title: 'Kiểm tra', accept: 'full', pause: true }]);
  for (const [bad, why] of [[{ steps: [step('1', 'plan')] }, /Đặt tên/], [{ name: 'a', steps: [] }, /ít nhất một bước/], [{ name: 'a', steps: [{ title: 'x', prompt: 'y' }] }, /Bước 1: chọn quyền/],
    [{ name: 'a', steps: [step('1', 'plan'), step('2', 'bypassPermissions')] }, /Bước 2: chọn quyền/], [{ name: 'a', steps: [step('1', 'plan', '  ')] }, /Bước 1: nhập việc/], [{ name: 'a', steps: Array(13).fill(step('1', 'plan')) }, /tối đa 12/]]) assert.throws(() => normalizeWorkflow(bad), why);
});

test('yours are kept in the settings; ready-made ones cannot be changed; both languages are the same work', () => {
  const cfg = {};
  const w = putWorkflow(cfg, { name: 'Của tôi', steps: [step('1', 'ask')] });
  putWorkflow(cfg, { name: 'Đổi tên', steps: [step('1', 'plan')] }, w.id);
  assert.deepEqual(listWorkflows(cfg).filter((x) => !x.builtin).map((x) => [x.id, x.name, x.input]), [[w.id, 'Đổi tên', false]]);
  assert.throws(() => putWorkflow(cfg, { name: 'x', steps: [step('1', 'full')] }, 'fix'), /mẫu có sẵn/);
  assert.throws(() => dropWorkflow(cfg, 'fix'), /mẫu có sẵn/);
  dropWorkflow(cfg, w.id);
  const shape = (lang) => listWorkflows(cfg, lang).map((x) => [x.id, x.input, x.steps.map((s) => [s.kind, s.permission, s.pause])]);
  assert.deepEqual(shape('vi'), shape('ja'));
  assert.equal(shape('vi').flat(3).includes('full'), false, 'nothing ready-made may do everything');
  for (const x of listWorkflows(cfg, 'en')) assert.doesNotMatch(JSON.stringify(x), /[ạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹđ]/i);
});

test('the states: on to the next, wait where you said, stop at what failed, again, leave out, end', () => {
  const w = { name: 'W', steps: [step('A', 'plan', 'Xem {{input}}'), step('B', 'edits', 'b', true), CHECK] };
  assert.throws(() => beginRun(w), /Nhập yêu cầu/);
  let r = beginRun(w, 'giá $& và $1');
  assert.equal(stepMessage(r), 'Bước 1/3 · A\n\nXem giá $& và $1');
  r = stepOver(r, 'failed', 'hỏng');
  assert.deepEqual([r.state, r.why, r.note, r.at], ['paused', 'failed', 'hỏng', 0]);
  r = goOn(r);
  assert.match(stepMessage(r), /chưa xong/);
  assert.equal(r.note, undefined);
  r = stepOver(r, 'ok');
  assert.deepEqual([r.state, r.why, r.at, r.again], ['paused', 'pause', 1, undefined]);
  r = goOn(r);
  assert.doesNotMatch(stepMessage(r), /chưa xong/, 'it was never started');
  r = skipStep(stepOver(r, 'stopped'));
  assert.deepEqual([r.state, r.at, r.results.map((x) => x.state)], ['running', 2, ['ok', 'skipped']]);
  assert.throws(() => goOn(r), /không ở trạng thái chờ/);
  const done = stepOver(r, 'nothing');
  assert.deepEqual([done.state, isOpen(done), endRun(done).state, endRun(r).state], ['done', false, 'done', 'ended']);
  assert.equal(stepOver(endRun(r), 'ok').state, 'ended', 'ended meanwhile');
  assert.match(stepMessage(beginRun({ name: 'x', steps: [step('T', 'plan', '/team  chia việc')] })), /^\/team Bước 1\/1 · T\n\nchia việc$/);
});

/** A server with a made-up agent: `work(o, n)` is what turn n does. */
async function serve(t, work) {
  const seen = [];
  const { server, token, recoverFlows, resumeInterrupted, tickSchedules } = createAcmServer({ ensure: async (_, b) => b, runTurn: async (o) => {
    seen.push({ prompt: o.prompt, settings: o.settings, profile: o.profile?.name });
    return { ok: true, text: `xong ${seen.length}`, vendorSessionId: `s${seen.length}`, ...await work?.(o, seen.length) };
  } });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api/`;
  const call = async (method, path, body) => {
    const r = await fetch(base + path, { method, headers: { 'x-acm-token': token, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, body: r.headers.get('content-type')?.includes('ndjson') ? await r.text() : await r.json().catch(() => null) };
  };
  const flow = async (chat) => (await call('GET', `chats/${chat.id}/flow`)).body.flow;
  const state = (chat, s) => until(async () => { const f = await flow(chat); return f && (f.state === s || f.why === s) ? f : null; }, s);
  return { call, seen, flow, state, recoverFlows, resumeInterrupted, tickSchedules, port: server.address().port };
}
const folder = () => mkdtempSync(join(tmpdir(), 'acm-flow-'));
function chatIn(cwd, permission = 'full') {
  const chat = createChat(loadConfig(), { cwd });
  chat.overrides = { permission };
  saveChat(loadConfig(), chat);
  return chat;
}
async function define(s, steps) {
  const r = await s.call('POST', 'workflows', { name: 'W', steps });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.workflows.at(-1).id;
}
const modes = (s) => s.seen.map((x) => x.settings.permissionMode ?? x.settings.sandbox);

test('each step runs with its own permission, whatever the chat is set to, and the chat keeps its own', async (t) => {
  const s = await serve(t);
  const chat = chatIn(folder(), 'full');
  const id = await define(s, [step('A', 'plan'), step('B', 'ask'), step('C', 'edits'), step('D', 'full')]);
  await s.call('POST', `chats/${chat.id}/flow`, { start: id });
  await s.state(chat, 'done');
  assert.deepEqual(modes(s), ['plan', 'default', 'acceptEdits', 'bypassPermissions']);
  const now = loadChat(loadConfig(), chat.id);
  assert.deepEqual([now.overrides.permission, now.title], ['full', 'W']);
  assert.deepEqual(readChatTranscript(loadConfig(), chat.id).filter((e) => e.role === 'user').map((e) => e.text.split('\n')[0]), ['Bước 1/4 · A', 'Bước 2/4 · B', 'Bước 3/4 · C', 'Bước 4/4 · D']);
  await s.call('POST', `chats/${chat.id}/send`, { text: 'tin thường' });
  assert.equal(modes(s).at(-1), 'bypassPermissions', 'an ordinary message: as the chat is set');
});

test('it waits: before a step you marked, after one that failed or that you stopped; you go on, skip or end', async (t) => {
  let hang = false;
  const s = await serve(t, async (o, n) => {
    if (n === 2) return { ok: false, error: { kind: 'other', message: 'mạng hỏng' } };
    if (hang) { hang = false; await new Promise((ok) => o.signal.addEventListener('abort', ok, { once: true })); return { ok: false, aborted: true }; }
    return null;
  });
  const chat = chatIn(folder(), 'ask');
  await s.call('POST', `chats/${chat.id}/flow`, { start: await define(s, [step('A', 'plan'), step('B', 'edits', 'b', true), step('C', 'edits'), step('D', 'plan')]) });
  await s.state(chat, 'pause');
  assert.equal(s.seen.length, 1, 'B was not started');
  assert.equal((await s.call('POST', `chats/${chat.id}/flow`, { start: 'fix', input: 'x' })).status, 409, 'one at a time');
  const wait = (await s.call('GET', 'board')).body.waiting.find((x) => x.chat === chat.id);
  assert.deepEqual([wait.kind, wait.why, wait.flow], ['flow', 'pause', { name: 'W', at: 2, of: 4, title: 'B' }]);
  await s.call('POST', `chats/${chat.id}/flow`, { do: 'go' });
  assert.match((await s.state(chat, 'failed')).note, /mạng hỏng/);
  await tick(100);
  assert.equal(s.seen.length, 2, 'nothing goes on by itself after a failure');
  hang = true;
  await s.call('POST', `chats/${chat.id}/flow`, { do: 'go' });
  await until(() => s.seen.length === 3);
  assert.match(s.seen[2].prompt, /chưa xong/);
  await until(async () => !hang);
  await s.call('POST', `chats/${chat.id}/abort`);
  await s.state(chat, 'stopped');
  assert.equal((await s.call('POST', `chats/${chat.id}/flow`, { do: 'skip' })).body.flow.at, 2);
  const done = await s.state(chat, 'done');
  assert.deepEqual(done.results.map((r) => r.state), ['ok', 'skipped', 'ok', 'ok']);
  assert.equal((await s.call('POST', `chats/${chat.id}/flow`, { do: 'close' })).body.flow, null);
});

test('ended while a step runs: that turn finishes, nothing follows', async (t) => {
  let open; const gate = new Promise((ok) => { open = ok; });
  const s = await serve(t, () => gate.then(() => null));
  const chat = chatIn(folder(), 'ask');
  await s.call('POST', `chats/${chat.id}/flow`, { start: await define(s, [step('A', 'plan'), step('B', 'full')]) });
  await until(() => s.seen.length === 1);
  await s.call('POST', `chats/${chat.id}/flow`, { do: 'end' });
  open();
  await until(async () => !(await s.call('GET', `chats/${chat.id}/flow`)).body.running);
  await tick(100);
  assert.deepEqual([s.seen.length, (await s.flow(chat)).state], [1, 'ended']);
});

test('your own message goes between two steps; stopping it, or a question in its answer, holds the next step', async (t) => {
  for (const [how, expected] of [['fine', ['plan', 'bypassPermissions', 'plan']], ['stop', ['plan', 'bypassPermissions']], ['ask', ['plan', 'bypassPermissions']]]) {
    let open; const gate = new Promise((ok) => { open = ok; });
    const s = await serve(t, async (o, n) => {
      if (n === 1) await gate;
      if (n !== 2) return null;
      if (how === 'ask') return { text: 'Hỏi.\n```acm-ask\n{"questions":[{"question":"A hay B?","options":["A","B"]}]}\n```' };
      if (how === 'stop') { await new Promise((ok) => o.signal.addEventListener('abort', ok, { once: true })); return { ok: false, aborted: true }; }
      return null;
    });
    const chat = chatIn(folder(), 'full');
    await s.call('POST', `chats/${chat.id}/flow`, { start: await define(s, [step('A', 'plan'), step('B', 'plan')]) });
    await until(() => s.seen.length === 1);
    await s.call('POST', `chats/${chat.id}/queue`, { text: 'tin xen giữa' });
    open();
    await until(() => s.seen.length >= 2);
    assert.match(s.seen[1].prompt, /tin xen giữa/);
    if (how === 'stop') await s.call('POST', `chats/${chat.id}/abort`);
    const f = await s.state(chat, how === 'fine' ? 'done' : 'pause');
    await tick(60);
    assert.deepEqual([how, f.at, s.seen.map((x) => x.settings.permissionMode ?? { 'read-only': 'plan', 'danger-full-access': 'bypassPermissions' }[x.settings.sandbox])], [how, how === 'fine' ? 2 : 1, expected]);
  }
});

test('a question holds it; your answer goes to that step with its permission, a scheduled message does not', async (t) => {
  const s = await serve(t, (o, n) => (n === 1 ? { text: 'Cần chọn.\n```acm-ask\n{"questions":[{"question":"A hay B?","options":["A","B"]}]}\n```' } : null));
  const chat = chatIn(folder(), 'full');
  await s.call('POST', `chats/${chat.id}/flow`, { start: await define(s, [step('Hỏi', 'plan'), step('Làm', 'ask')]) });
  await s.state(chat, 'question');
  const c = loadConfig(); const full = loadChat(c, chat.id);
  full.schedules = [{ id: 'x', prompt: 'theo lịch', kind: 'interval', every: 60, enabled: true, nextAt: Date.now() - 1 }]; saveChat(c, full);
  assert.equal(s.tickSchedules().length, 1);
  await until(async () => s.seen.length === 2 && !(await s.call('GET', `chats/${chat.id}/flow`)).body.running);
  assert.deepEqual([modes(s)[1], (await s.flow(chat)).why], ['bypassPermissions', 'question']);
  await s.call('POST', `chats/${chat.id}/send`, { text: 'Chọn A' });
  await s.state(chat, 'done');
  assert.deepEqual(modes(s), ['plan', 'bypassPermissions', 'plan', 'default']);
});

test("the project's check: passes, does not pass, is not set, has nothing to look at, cannot tell", async (t) => {
  let write = null;
  const s = await serve(t, (o) => { write?.(o); return null; });
  const cwd = folder();
  writeFileSync(join(cwd, 'ok.txt'), 'có');
  const flowOf = async (permission) => { const chat = chatIn(cwd, 'ask'); await s.call('POST', `chats/${chat.id}/flow`, { start: await define(s, [step('A', permission), CHECK, step('C', 'plan')]) }); return chat; };
  let chat = await flowOf('edits');
  assert.deepEqual((await s.state(chat, 'done')).results.map((r) => r.state), ['ok', 'nothing', 'ok'], 'no file changed');

  let i = 0; write = (o) => { if (!/Bước 3/.test(o.prompt)) writeFileSync(join(cwd, 'x.txt'), `${i += 1}`); };
  chat = await flowOf('edits');
  await s.state(chat, 'nocheck');
  const c = loadConfig();
  setProjectCheck(c, cwd, { command: `"${process.execPath}" -e "(ok=>(console.log('# tests 1\\n# pass '+(ok?1:0)+'\\n# fail '+(ok?0:1)),process.exit(ok?0:1)))(require('fs').existsSync('ok.txt'))"` }); saveConfig(c);
  await s.call('POST', `chats/${chat.id}/flow`, { do: 'go' });
  await s.state(chat, 'done');

  execFileSync(process.execPath, ['-e', "require('fs').rmSync('ok.txt')"], { cwd });
  chat = await flowOf('edits');
  await s.state(chat, 'check');
  const turns = s.seen.length; await tick(100);
  assert.equal(s.seen.length, turns, 'the step after a failed check is not started');
  writeFileSync(join(cwd, 'ok.txt'), 'có');
  await s.call('POST', `chats/${chat.id}/flow`, { do: 'go' });
  assert.equal((await s.state(chat, 'done')).results[1].state, 'ok', 'checked again, not taken for passed');

  const off = loadConfig(); off.checkpoints = { enabled: false }; saveConfig(off);
  chat = await flowOf('edits');
  assert.match((await s.state(chat, 'check')).note, /không biết cần kiểm tra gì/);
  const on = loadConfig(); delete on.checkpoints; saveConfig(on);
});

test('ACVX closed in the middle: nothing starts by itself; the cut-off turn goes on as its step, with its permission', async (t) => {
  let hang = true;
  const s = await serve(t, async (o) => { if (hang) await new Promise((ok) => setTimeout(ok, 1500)); return null; });
  const chat = chatIn(folder(), 'full');
  await s.call('POST', `chats/${chat.id}/flow`, { start: await define(s, [step('A', 'plan'), step('B', 'ask')]) });
  await until(() => s.seen.length === 1);
  // what the disk holds at that moment is what the next start finds
  const c = loadConfig(); const p = chatPaths(c, chat.id);
  const left = [p.meta, p.flow, p.run, p.transcript].map((f) => [f, existsSync(f) ? readFileSync(f, 'utf8') : '']);
  hang = false;
  await s.state(chat, 'done');
  for (const [f, text] of left) writeFileSync(f, text);
  assert.equal(JSON.parse(left[0][1]).pendingTurn?.flow?.permission, 'plan', left[0][1].slice(0, 900));
  const u = await serve(t);
  const again = await recoverInterrupted(c);
  u.recoverFlows();
  assert.equal((await u.flow(chat)).why, 'closed');
  await tick(100);
  assert.equal(u.seen.length, 0);
  assert.deepEqual(loadChat(c, chat.id).interrupted.flow.step, 0);
  assert.ok(Array.isArray(again));
  await u.call('POST', `chats/${chat.id}/flow`, { do: 'go' });
  await u.state(chat, 'done');
  assert.deepEqual(modes(u), ['plan', 'default']);
  assert.match(u.seen[0].prompt, /bị ngắt giữa chừng/);
  assert.equal(loadChat(c, chat.id).interrupted, undefined);
  deleteChat(c, chat.id);
  assert.equal(existsSync(p.flow), false);
});

test('changing or deleting a workflow does not change what a run may do', async (t) => {
  const s = await serve(t);
  const chat = chatIn(folder(), 'ask');
  const id = await define(s, [step('A', 'plan'), step('B', 'plan', 'b', true)]);
  await s.call('POST', `chats/${chat.id}/flow`, { start: id });
  await s.state(chat, 'pause');
  assert.equal((await s.call('PUT', `workflows/${id}`, { name: 'W', steps: [step('A', 'plan'), step('B', 'full')] })).status, 200);
  assert.equal((await s.call('DELETE', `workflows/${id}`)).status, 200);
  assert.equal((await s.call('PUT', 'workflows/fix', { name: 'W', steps: [step('A', 'full')] })).status, 400);
  await s.call('POST', `chats/${chat.id}/flow`, { do: 'go' });
  await s.state(chat, 'done');
  assert.deepEqual(modes(s), ['plan', 'plan']);
  assert.equal((await s.call('POST', `chats/${chat.id}/flow`, { start: id })).status, 404);
});

const ASKS = 'Cần chọn.\n```acm-ask\n{"questions":[{"question":"A hay B?","options":["A","B"]}]}\n```';
const mode = (x) => x.settings.permissionMode ?? { 'read-only': 'plan', 'workspace-write': 'edits', 'danger-full-access': 'bypassPermissions' }[x.settings.sandbox];
const idle = (s, chat) => until(async () => !(await s.call('GET', `chats/${chat.id}/flow`)).body.running, 'idle');

test('A04-01: you change the agent in the middle of a step: your message still has the permission of that step, and so has your answer', async (t) => {
  const s = await serve(t, async (o, n) => {
    if (n === 1) { o.inject.fn = () => false; await new Promise((ok) => o.signal.addEventListener('abort', ok, { once: true })); return { ok: false, aborted: true, error: { kind: 'aborted' } }; }
    return n === 2 ? { text: ASKS } : null;
  });
  const chat = chatIn(folder(), 'full');
  await s.call('POST', `chats/${chat.id}/flow`, { start: await define(s, [step('A', 'plan'), step('B', 'ask', 'b', true)]) });
  await until(() => s.seen.length === 1);
  assert.equal((await s.call('PATCH', `chats/${chat.id}`, { profile: Object.keys(loadConfig().profiles).find((p) => p !== s.seen[0].profile) })).status, 200);
  await s.call('POST', `chats/${chat.id}/queue`, { text: 'xem cả tệp này' });
  await until(() => s.seen.length === 2);
  await idle(s, chat);
  assert.equal((await s.flow(chat)).why, 'question', 'the step waits: its first turn was cut short');
  await s.call('POST', `chats/${chat.id}/send`, { text: 'Chọn A' });
  await idle(s, chat);
  assert.deepEqual([s.seen.map(mode), s.seen[0].profile !== s.seen[1].profile], [['plan', 'plan', 'plan'], true]);
  assert.equal((await s.flow(chat)).at, 1);
});

test('A04-01: ACVX closed right after a step asked you: your answer is still for that step', async (t) => {
  const s = await serve(t, (o, n) => (n === 1 ? { text: ASKS } : null));
  const chat = chatIn(folder(), 'full');
  await s.call('POST', `chats/${chat.id}/flow`, { start: await define(s, [step('A', 'plan')]) });
  const run = await s.state(chat, 'question');
  const file = chatPaths(loadConfig(), chat.id).flow;
  const { why, ...before } = run;
  writeFileSync(file, JSON.stringify({ ...before, state: 'running' })); // it was not written yet that the turn is over
  const u = await serve(t);
  u.recoverFlows();
  assert.equal((await u.flow(chat)).why, 'question');
  await u.call('POST', `chats/${chat.id}/send`, { text: 'Chọn A' });
  await u.state(chat, 'done');
  assert.deepEqual(modes(u), ['plan']);
  // the last answer is that of the step before: this one was cut off
  writeFileSync(file, JSON.stringify({ ...before, state: 'running', steps: [...before.steps, ...before.steps], at: 1 }));
  u.recoverFlows();
  assert.equal((await u.flow(chat)).why, 'closed');
});

test('A04-01: "Thử lại" of a step: the new chat may do what the step might, never more than the old chat', async (t) => {
  const s = await serve(t);
  for (const [chatMay, stepMay, retried] of [['full', 'plan', 'plan'], ['full', 'ask', 'ask'], [null, 'ask', 'ask'], [null, 'full', null], ['plan', 'full', 'plan'], ['edits', 'edits', 'edits']]) {
    const chat = chatIn(folder(), chatMay);
    await s.call('POST', `chats/${chat.id}/flow`, { start: await define(s, [step('A', stepMay)]) });
    await s.state(chat, 'done');
    const { ts } = readChatTranscript(loadConfig(), chat.id)[0];
    const [before, reply] = await Promise.all(['before', 'reply'].map((keep) => s.call('POST', `chats/${chat.id}/branch`, { at: 0, ts, keep })));
    assert.deepEqual([before.body.chat.permission, reply.body.chat.permission], [retried, chatMay], `${chatMay} ${stepMay}`);
    assert.equal(loadChat(loadConfig(), chat.id).overrides.permission, chatMay);
  }
  // the chat leaves it to the accounts, and one of them may do everything: the step might not
  const c = loadConfig();
  const [name, own] = Object.entries(c.profiles)[0];
  const was = [own.permissionMode, own.sandbox];
  Object.assign(own, own.provider === 'codex' ? { sandbox: 'danger-full-access' } : { permissionMode: 'bypassPermissions' });
  saveConfig(c);
  t.after(() => { const x = loadConfig(); Object.assign(x.profiles[name], { permissionMode: was[0], sandbox: was[1] }); saveConfig(x); });
  for (const [stepMay, retried] of [['edits', 'edits'], ['full', null]]) {
    const chat = chatIn(folder(), null);
    await s.call('POST', `chats/${chat.id}/flow`, { start: await define(s, [step('A', stepMay)]) });
    await s.state(chat, 'done');
    const { ts } = readChatTranscript(loadConfig(), chat.id)[0];
    assert.equal((await s.call('POST', `chats/${chat.id}/branch`, { at: 0, ts, keep: 'before' })).body.chat.permission, retried, stepMay);
  }
});

test('A04-01: "Thử lại" / "Sửa" in the chat itself: not while a workflow is under way; of a step of one that ended, the chat may do what the step might, never more than it did', async (t) => {
  const s = await serve(t, (o, n) => (n === 1 ? { text: ASKS } : null));
  // it waits for your answer: the turns of the chat are not taken from under it
  const asked = chatIn(folder(), 'full');
  await s.call('POST', `chats/${asked.id}/flow`, { start: await define(s, [step('A', 'plan')]) });
  await s.state(asked, 'question');
  const first = readChatTranscript(loadConfig(), asked.id)[0];
  const no = await s.call('POST', `chats/${asked.id}/send`, { text: 'lại', rewind: { at: 0, ts: first.ts } });
  assert.equal(no.status, 409, JSON.stringify(no.body));
  assert.equal(readChatTranscript(loadConfig(), asked.id).length, 2);
  assert.equal((await s.flow(asked)).why, 'question');
  for (const [chatMay, stepMay, retried] of [['full', 'plan', 'plan'], ['full', 'ask', 'ask'], [null, 'ask', 'ask'], [null, 'full', null], ['plan', 'full', 'plan'], ['edits', 'edits', 'edits']]) {
    const chat = chatIn(folder(), chatMay);
    await s.call('POST', `chats/${chat.id}/flow`, { start: await define(s, [step('A', stepMay)]) });
    await s.state(chat, 'done');
    const { ts, text } = readChatTranscript(loadConfig(), chat.id)[0];
    const sent = await s.call('POST', `chats/${chat.id}/send`, { text, rewind: { at: 0, ts } });
    assert.equal(sent.status, 200, `${chatMay} ${stepMay}`);
    assert.equal(loadChat(loadConfig(), chat.id).overrides.permission ?? null, retried, `${chatMay} ${stepMay}`);
    if (retried === 'plan') assert.equal(modes(s).at(-1), 'plan', `what the agent is started with: ${chatMay} ${stepMay}`);
    assert.equal(readChatTranscript(loadConfig(), chat.id).length, 2, 'the step and its answer went; the message and its new answer are there');
    assert.equal(await s.flow(chat), null, 'the card of a workflow whose steps left the chat is put away');
  }
});

test('A04-01: what you always allow in the chat does not let a step that only plans change anything', async (t) => {
  const got = [];
  const s = await serve(t, async (o) => { got.push(await o.approval.ask({ tool: 'Write', input: { file_path: 'a.txt', content: 'x' }, detail: 'a.txt', rule: 'Write' }, o.signal)); return null; });
  const chat = chatIn(folder(), 'full');
  const c = loadConfig();
  saveChat(c, { ...loadChat(c, chat.id), allowRules: ['Write'] });
  await s.call('POST', `chats/${chat.id}/flow`, { start: await define(s, [step('A', 'ask'), step('B', 'plan')]) });
  const card = await until(async () => (await s.call('GET', 'board')).body.waiting.find((x) => x.chat === chat.id && x.kind === 'approval'), 'card');
  assert.deepEqual(got, [{ allow: true, auto: true }], 'the step that asks goes by your rule');
  // pressed twice: the second one finds nothing
  const press = () => s.call('POST', `chats/${chat.id}/approval`, { id: card.id ?? card.approval?.id, allow: false });
  assert.deepEqual((await Promise.all([press(), press()])).map((r) => r.status).sort(), [200, 404]);
  await s.state(chat, 'done');
  assert.equal(got[1].allow, false);
});

test('A04-02: a cut-off step goes on only in its own run, at its own step, while that is open; else nothing starts and you are told why', async (t) => {
  const s = await serve(t, (o, n) => { if (n === 1) { o.onEvent({ type: 'tool', id: 'x', name: 'Bash', detail: 'npm publish' }); return { ok: false, error: { kind: 'quota', message: 'hết quota' } }; } return null; });
  const chat = chatIn(folder(), 'full');
  await s.call('POST', `chats/${chat.id}/flow`, { start: await define(s, [step('A', 'plan'), step('B', 'plan', 'b', true)]) });
  const run = await s.state(chat, 'failed');
  await idle(s, chat);
  const c = loadConfig();
  rmSync(join(process.env.ACM_HOME, 'state.json')); // the quota is back
  const cut = loadChat(c, chat.id);
  assert.deepEqual(cut.interrupted.flow, { run: run.id, step: 0, permission: 'plan' });
  const { flow: file } = chatPaths(c, chat.id);
  const text = (x) => (x === null ? null : JSON.stringify(x));
  const bare = structuredClone(run); delete bare.steps[0].permission;
  const wide = structuredClone(run); wide.steps[0].permission = 'everything';
  for (const [what, disk, why] of [
    ['ended', text({ ...run, state: 'ended' }), /đã kết thúc/], ['done', text({ ...run, state: 'done', at: 2 }), /đã kết thúc/], ['another run', text({ ...run, id: 'other' }), /quy trình khác/],
    ['the next step', text({ ...run, at: 1 }), /sang bước khác/], ['gone', null, /Không còn dữ liệu/], ['cut in half', text(run).slice(0, 80), /Không còn dữ liệu/],
    ['a step without permission', text(bare), /Không còn dữ liệu/], ['an unknown permission', text(wide), /Không còn dữ liệu/], ['a place outside', text({ ...run, at: 7 }), /Không còn dữ liệu/],
  ]) {
    if (disk === null) rmSync(file, { force: true }); else writeFileSync(file, disk);
    const r = await s.call('POST', `chats/${chat.id}/resume`, {});
    assert.equal(r.status, 409, what);
    assert.match(r.body.error, why, what);
    assert.equal(s.resumeInterrupted(chat.id, 'x', s.port), false, `${what}: nor by itself`);
    assert.ok(loadChat(c, chat.id).interrupted, 'it is still there');
  }
  await tick(50);
  assert.equal(s.seen.length, 1);
  // a run that does not say what its step may do is not started either
  writeFileSync(file, text({ ...bare, state: 'paused', why: 'pause' }));
  assert.equal((await s.call('POST', `chats/${chat.id}/flow`, { do: 'go' })).status, 404);
  // the mark in the chat asks for more than the run gives: the run counts
  writeFileSync(file, text(run));
  saveChat(c, { ...loadChat(c, chat.id), interrupted: { ...cut.interrupted, flow: { ...cut.interrupted.flow, permission: 'full' } } });
  assert.equal((await s.call('POST', `chats/${chat.id}/resume`, {})).status, 200);
  await s.state(chat, 'pause');
  assert.deepEqual(s.seen.map(mode), ['plan', 'plan']);
});

test('A04-02: ended while its step is still getting ready: no agent is started', async (t) => {
  const s = await serve(t);
  const chat = chatIn(folder(), 'full');
  const id = await define(s, [step('A', 'edits'), step('B', 'full')]);
  await s.call('POST', `chats/${chat.id}/flow`, { start: id }); // the folder is recorded first
  await s.call('POST', `chats/${chat.id}/flow`, { do: 'end' });
  await idle(s, chat);
  await tick(50);
  assert.deepEqual([s.seen.length, (await s.flow(chat)).state], [0, 'ended']);
  assert.equal(readChatTranscript(loadConfig(), chat.id).at(-1).cut, 'stopped');
});

// last: it leaves an account without quota
test('another account taking over a step is not allowed more; the agents of a team neither', async (t) => {
  let left = 1;
  const s = await serve(t, () => (left-- > 0 ? { ok: false, error: { kind: 'quota', message: 'hết quota' } } : null));
  const chat = chatIn(folder(), 'full');
  await s.call('POST', `chats/${chat.id}/flow`, { start: await define(s, [step('A', 'plan')]) });
  await s.state(chat, 'done');
  assert.equal(s.seen.length, 2); assert.notEqual(s.seen[0].profile, s.seen[1].profile);
  assert.ok(modes(s).every((m) => m === 'plan' || m === 'read-only'), modes(s).join());

  const plan = '```json\n{"summary":"s","tasks":[{"id":"t1","title":"T","role":"coder","detail":"d","files":[]}]}\n```';
  const u = await serve(t, (o) => ({ text: o.prompt.includes('LẬP KẾ HOẠCH') ? plan : o.prompt.includes('agent REVIEW') ? '```json\n{"ok":true,"summary":"Ổn"}\n```' : 'xong' }));
  const two = chatIn(folder(), 'full');
  await u.call('POST', `chats/${two.id}/flow`, { start: await define(u, [step('A', 'plan', '/team chia việc')]) });
  await u.state(two, 'done');
  assert.ok(u.seen.length >= 3);
  assert.ok(modes(u).every((m) => m === 'plan' || m === 'read-only'), modes(u).join());
});
