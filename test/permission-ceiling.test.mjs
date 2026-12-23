/*
 * The 2.x review, F13: what a step of a workflow might do holds for the chat that does it again ("Thử lại", "Sửa tin"),
 * whatever your accounts are set to afterwards. Looked at where it counts: what the agent is started with.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as run } from 'node:test';

import { chatPaths, createChat, loadChat, readChatTranscript, saveChat } from '../src/chats.mjs';
import { PERMISSION_MODES, getProfile, loadConfig, loadState, saveConfig, saveState } from '../src/config.mjs';
import { addProfile, initAcm } from '../src/profiles.mjs';
import { runClaudeTurn } from '../src/runners.mjs';
import { createFlows } from '../src/web/flows.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { beginRun, putWorkflow, stepOver } from '../src/workflow.mjs';
import { makeSandbox, silent } from './helpers.mjs';

const { root, env } = makeSandbox();
const test = (name, fn) => run(name, { timeout: 40_000 }, fn);
addProfile(initAcm({ log: silent }), { name: 'claude-2', kind: 'claude' }, { log: silent });
const tick = (ms) => new Promise((ok) => setTimeout(ok, ms));
const until = async (fn, what = '') => { const end = Date.now() + 20_000; for (;;) { const r = await fn(); if (r) return r; assert.ok(Date.now() < end, `never: ${what || fn}`); await tick(15); } };
const step = (title, permission, prompt = `làm ${title}`, pause = false) => ({ kind: 'agent', title, permission, prompt, pause });
const folder = () => mkdtempSync(join(tmpdir(), 'acm-ceiling-'));
/** What the agent was started with, as the name of the mode on its platform. */
const raw = (x) => x.settings.permissionMode ?? x.settings.sandbox;
const ALL = ['claude-main', 'claude-2', 'codex-main'];

/** What each account is set to by itself; false: switched off. None of them is out of quota. */
function accounts(set) {
  const c = loadConfig();
  for (const name of ALL) {
    const [p, mode] = [c.profiles[name], set[name] ?? set.all];
    p.enabled = mode !== false;
    if (mode) Object.assign(p, p.provider === 'codex' ? { sandbox: PERMISSION_MODES[mode].codex } : { permissionMode: PERMISSION_MODES[mode].claude });
  }
  saveConfig(c);
  const st = loadState(env);
  for (const p of Object.values(st.profiles ?? {})) Object.assign(p, { cooldownUntil: 0, cooldownReason: null, quota: null });
  saveState(st, env);
}

/** A server with a made-up agent: `work(o, n)` is what turn n does. */
async function serve(t, work) {
  const seen = [];
  const { server, token, recoverFlows } = createAcmServer({ ensure: async (_, b) => b, runTurn: async (o) => {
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
  /** A message of yours; what the turn warned of. */
  const send = async (chat, text) => (await call('POST', `chats/${chat.id}/send`, { text })).body.trim().split('\n').map((l) => JSON.parse(l)).filter((e) => e.type === 'warn').map((e) => e.text);
  const use = async (chat, profile) => assert.equal((await call('PATCH', `chats/${chat.id}`, { profile })).status, 200);
  const view = async (chat) => (await call('GET', `chats/${chat.id}`)).body.chat;
  /** A chat runs one step that may do `stepMay`; then "Thử lại" (`keep` 'before') or "Rẽ nhánh" ('reply') of it. */
  const again = async (chatMay, stepMay, keep = 'before') => {
    const chat = createChat(loadConfig(), { cwd: folder() });
    chat.overrides = { permission: chatMay };
    saveChat(loadConfig(), chat);
    const made = await call('POST', 'workflows', { name: 'W', steps: [step('A', stepMay)] });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    await call('POST', `chats/${chat.id}/flow`, { start: made.body.workflows.at(-1).id });
    await state(chat, 'done');
    const { ts } = readChatTranscript(loadConfig(), chat.id)[0];
    const r = await call('POST', `chats/${chat.id}/branch`, { at: 0, ts, keep });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return { old: chat, chat: r.body.chat, text: r.body.message.text };
  };
  return { call, seen, flow, state, send, use, view, again, recoverFlows };
}

test('F13-01, 03: a step that only plans is done again, and your accounts are set to more afterwards: the new chat still only plans', async (t) => {
  const got = [];
  let writes = false;
  const s = await serve(t, async (o) => { if (writes) got.push(await o.approval.ask({ tool: 'Write', input: { file_path: 'a.txt', content: 'x' }, detail: 'a.txt', rule: 'Write' }, o.signal)); return null; });
  accounts({ all: 'plan' });
  const { chat, text } = await s.again(null, 'plan');
  assert.equal(chat.permission, null, 'none of your accounts does more than the step on that day: the chat has no mode of its own');
  accounts({ all: 'full' }); // between making the new chat and its first turn
  const warned = await s.send(chat, text);
  assert.equal(raw(s.seen.at(-1)), 'plan', 'what the agent is started with');
  // what you always allow in the chat does not let it change anything either: you are asked
  saveChat(loadConfig(), { ...loadChat(loadConfig(), chat.id), allowRules: ['Write'] });
  writes = true;
  const sent = s.send(chat, 'ghi thử');
  const card = await until(async () => (await s.call('GET', 'board')).body.waiting.find((x) => x.chat === chat.id && x.kind === 'approval'), 'card');
  await s.call('POST', `chats/${chat.id}/approval`, { id: card.id ?? card.approval?.id, allow: false });
  await sent;
  writes = false;
  assert.deepEqual(got.map((g) => g.allow), [false]);
  assert.ok(warned.some((w) => /không làm nhiều hơn bước đó được phép/.test(w)), `it is said why: ${warned.join(' | ')}`);
  assert.equal((await s.view(chat)).permission, 'plan', 'and the page shows what the next turn has');

  for (const name of ['codex-main', 'claude-2']) { // another account, another platform
    await s.use(chat, name);
    await s.send(chat, 'tiếp');
    assert.deepEqual([s.seen.at(-1).profile, raw(s.seen.at(-1))], [name, name === 'codex-main' ? 'read-only' : 'plan']);
  }
  const c = loadConfig(); // an account added later, set to everything
  addProfile(c, { name: 'claude-3', kind: 'claude' }, { log: silent });
  const now = loadConfig(); now.profiles['claude-3'].permissionMode = 'bypassPermissions'; saveConfig(now);
  t.after(() => { const x = loadConfig(); delete x.profiles['claude-3']; saveConfig(x); });
  await s.use(chat, 'claude-3');
  await s.send(chat, 'tiếp nữa');
  assert.deepEqual([s.seen.at(-1).profile, raw(s.seen.at(-1))], ['claude-3', 'plan']);

  const u = await serve(t); // ACVX started again
  await u.send(chat, 'sau khi mở lại');
  assert.equal(raw(u.seen.at(-1)), 'plan');
  // a chat branched off this one does the same work on: it is held the same
  const { ts } = readChatTranscript(loadConfig(), chat.id)[0];
  const off = (await u.call('POST', `chats/${chat.id}/branch`, { at: 0, ts, keep: 'reply' })).body.chat;
  await u.send(off, 'trong nhánh');
  assert.equal(raw(u.seen.at(-1)), 'plan');

  // F13-06: the command a real Claude Code is started with, from the very settings the turn had
  const args = join(root, 'args.json');
  const script = join(root, 'fake-claude.mjs');
  writeFileSync(script, `#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(args)}, JSON.stringify(process.argv.slice(2)));
console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'ok', session_id: 's' }));
`, { mode: 0o755 });
  const bin = process.platform === 'win32' ? join(root, 'claude.cmd') : script;
  if (bin !== script) writeFileSync(bin, '@ECHO off\r\n"%dp0%\\fake-claude.mjs" %*\r\n');
  const cfg = loadConfig();
  const last = u.seen.findLast((x) => cfg.profiles[x.profile].provider === 'claude');
  await runClaudeTurn({ cfg: { ...cfg, providers: { ...cfg.providers, claude: { ...cfg.providers.claude, bin, keepWarm: { max: 0 } } } }, profile: getProfile(cfg, last.profile), settings: last.settings, prompt: 'hi', cwd: root, onEvent: () => {} });
  const argv = JSON.parse(readFileSync(args, 'utf8'));
  assert.equal(argv[argv.indexOf('--permission-mode') + 1], 'plan', argv.join(' '));

  // you choose the chat's permission yourself: that is yours to decide, and nothing holds it back any more
  assert.equal((await u.call('PATCH', `chats/${chat.id}`, { permission: 'full' })).body.chat.permission, 'full');
  await u.use(chat, 'claude-main');
  assert.deepEqual([await u.send(chat, 'giờ làm hết'), raw(u.seen.at(-1))], [[], 'bypassPermissions']);
  assert.equal(loadChat(loadConfig(), chat.id).overrides.ceiling, undefined);
});

test('F13-02: the chat may do everything, the step asks: done again, it asks, with another account taking over and after a restart too', async (t) => {
  let fails = 0;
  const s = await serve(t, () => (fails-- > 0 ? { ok: false, text: '', error: { kind: 'quota', message: 'hết quota', resetAt: Date.now() + 3_600_000 } } : null));
  accounts({ all: 'full', 'codex-main': false });
  const { chat, text, old } = await s.again('full', 'ask');
  assert.equal(chat.permission, 'ask');
  await s.use(chat, 'claude-main');
  const turns = s.seen.length;
  fails = 1;
  await s.send(chat, text);
  assert.deepEqual(s.seen.slice(turns).map((x) => [x.profile, raw(x)]), [['claude-main', 'default'], ['claude-2', 'default']], 'the account that takes over asks too');
  accounts({ all: 'full', 'codex-main': false });
  const u = await serve(t);
  await u.send(chat, 'sau khi mở lại');
  assert.equal(raw(u.seen.at(-1)), 'default');
  // "Rẽ nhánh", which keeps the step's reply, is a chat of your own from there on: it has what the old chat has
  const { ts } = readChatTranscript(loadConfig(), old.id)[0];
  const off = (await u.call('POST', `chats/${old.id}/branch`, { at: 0, ts, keep: 'reply' })).body.chat;
  assert.deepEqual([off.permission, loadChat(loadConfig(), off.id).overrides.ceiling], ['full', undefined]);
  await u.send(off, 'việc khác');
  assert.equal(raw(u.seen.at(-1)), 'bypassPermissions');
  assert.equal(loadChat(loadConfig(), old.id).overrides.permission, 'full', 'and the old chat is as it was');
});

test('F13-04: an account on a platform that cannot ask before each thing takes over: it is held to what that platform has, and you are told', async (t) => {
  let fails = 0;
  const s = await serve(t, () => (fails-- > 0 ? { ok: false, text: '', error: { kind: 'quota', message: 'hết quota', resetAt: Date.now() + 3_600_000 } } : null));
  accounts({ all: 'full', 'claude-2': false });
  const { chat, text } = await s.again('full', 'ask');
  await s.use(chat, 'claude-main');
  const turns = s.seen.length;
  fails = 1;
  const warned = await s.send(chat, text);
  assert.deepEqual(s.seen.slice(turns).map((x) => [x.profile, raw(x)]), [['claude-main', 'default'], ['codex-main', 'workspace-write']], 'not everything, as the account is set to: inside the project');
  assert.ok(warned.some((w) => /codex-main không hỏi trước từng thao tác/.test(w) && /sandbox của Codex chặn ghi ra ngoài/.test(w)), `what it cannot keep is said: ${warned.join(' | ')}`);
  // with the same platform nothing is lost, and nothing is said
  accounts({ all: 'full', 'codex-main': false });
  fails = 1;
  assert.deepEqual((await s.send(chat, 'lần nữa')).filter((w) => /không hỏi trước/.test(w)), []);
});

const ASKS = 'Cần chọn.\n```acm-ask\n{"questions":[{"question":"A hay B?","options":["A","B"]}]}\n```';
test('F13-05: stopped, gone on with, a question, ACVX started again, your answer: the step never has more than its own permission', async (t) => {
  const s = await serve(t, async (o, n) => {
    if (n === 1) { await new Promise((ok) => o.signal.addEventListener('abort', ok, { once: true })); return { ok: false, aborted: true, error: { kind: 'aborted' } }; }
    return n === 2 ? { text: ASKS } : null;
  });
  accounts({ all: 'full' });
  const chat = createChat(loadConfig(), { cwd: folder() });
  chat.overrides = { permission: 'full' };
  saveChat(loadConfig(), chat);
  const made = await s.call('POST', 'workflows', { name: 'W', steps: [step('A', 'plan')] });
  await s.call('POST', `chats/${chat.id}/flow`, { start: made.body.workflows.at(-1).id });
  await until(() => s.seen.length === 1);
  await s.call('POST', `chats/${chat.id}/abort`);
  await s.state(chat, 'stopped');
  await s.call('POST', `chats/${chat.id}/flow`, { do: 'go' });
  await s.state(chat, 'question');
  const u = await serve(t);
  u.recoverFlows();
  assert.equal((await u.flow(chat)).why, 'question');
  await u.send(chat, 'Chọn A');
  await u.state(chat, 'done');
  assert.deepEqual([...s.seen, ...u.seen].map(raw), ['plan', 'plan', 'plan']);
  assert.equal(loadChat(loadConfig(), chat.id).overrides.permission, 'full', 'the chat keeps its own');
});

test('F13-07: the check before a step is looked at again, and meanwhile the workflow is ended and another one started: that look decides nothing for the new one', async () => {
  const cfg = loadConfig();
  const next = putWorkflow(cfg, { name: 'Mới', steps: [step('X', 'full')] });
  saveConfig(cfg);
  for (const [verdict, what] of [[{ state: 'passed' }, 'the old check still holds'], [{ state: 'failed', why: 'stale' }, 'files changed since the old check']]) {
    const chat = createChat(loadConfig(), { cwd: folder() });
    const started = [];
    let answer = null;
    const flows = createFlows({ cfg: loadConfig, running: new Set(), start: (id, m) => { started.push(m.flow); return true; }, resume: () => false,
      checks: { holds: () => new Promise((ok) => { answer = ok; }) } });
    // a run that waits before a step which may edit, and which rests on the check before it
    const old = stepOver(stepOver(beginRun({ name: 'Cũ', steps: [step('A', 'edits'), { kind: 'check', title: 'Kiểm tra' }, step('B', 'edits', 'b', true)] }), 'ok'), 'ok', '', Date.now(), { cp: 'cp1' });
    assert.deepEqual([old.at, old.state, old.why], [2, 'paused', 'pause']);
    writeFileSync(chatPaths(loadConfig(), chat.id).flow, JSON.stringify(old));
    flows.act(chat.id, 'go');
    assert.ok(answer, 'the check is being looked at again');
    flows.act(chat.id, 'end');
    const now = flows.begin(chat.id, { id: next.id, lang: 'vi' });
    assert.deepEqual([now.name, started], ['Mới', []], 'nothing starts while the look goes on');
    answer(verdict);
    await tick(30);
    assert.deepEqual(started, [{ run: now.id, step: 0, permission: 'full' }], `${what}: the new workflow starts its own first step, with what that step may do`);
    assert.equal(flows.view(chat.id).id, now.id);
  }
});
