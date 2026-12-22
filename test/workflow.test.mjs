// 1.9.0: work written down as steps, each with its own permission; it can be stopped and gone on with.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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
  assert.deepEqual([w.name, w.steps[0].pause, w.steps[1]], ['A', false, { kind: 'check', title: 'Kiểm tra', pause: true }]);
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
  setProjectCheck(c, cwd, { command: `"${process.execPath}" -e "process.exit(require('fs').existsSync('ok.txt')?0:1)"` }); saveConfig(c);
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
