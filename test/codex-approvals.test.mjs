/* Codex asks before it acts: allowed, refused, stopped, taken back, twice, from elsewhere, unanswered. */
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { after, test } from 'node:test';

import { createChat, loadChat, readChatTranscript } from '../src/chats.mjs';
import { closeWarmCodex, warmCodexInfo } from '../src/codex-server.mjs';
import { codexPolicy, describeRequest } from '../src/codex-approvals.mjs';
import { loadConfig, resolveRunSettings } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { runTurn } from '../src/runners.mjs';
import { createAcmServer } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const root = makeSandbox().root;
const cfg = initAcm({ log: silent });
after(closeWarmCodex);

/* An app server that sends what says.json holds and writes down the answers it gets. { answers: n }: wait for them. */
const says = join(root, 'says.json');
const answers = join(root, 'answers.jsonl');
const fake = join(root, 'fake.mjs');
writeFileSync(fake, `#!/usr/bin/env node
import { appendFileSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
if (process.argv[2] !== 'app-server') { out({ type: 'item.completed', item: { type: 'agent_message', text: 'exec' } }); out({ type: 'turn.completed' }); process.exit(0); }
let got = 0; let turn = 0; let wake = () => {};
const say = async (turnId) => {
  for (const l of JSON.parse(readFileSync(${JSON.stringify(says)}, 'utf8'))) {
    if (l.answers) { while (got < l.answers) await new Promise((ok) => { wake = ok; }); continue; }
    if (l.wait) { await new Promise((ok) => setTimeout(ok, l.wait)); continue; }
    out(JSON.parse(JSON.stringify(l).replaceAll('"tu"', JSON.stringify(turnId))));
  }
};
for await (const line of createInterface({ input: process.stdin })) {
  const m = JSON.parse(line); const { id, method, params: p } = m;
  if (method === 'initialize') out({ id, result: {} });
  if (method === 'thread/start' || method === 'thread/resume') {
    appendFileSync(${JSON.stringify(answers)}, JSON.stringify({ policy: p.approvalPolicy, reviewer: p.approvalsReviewer }) + '\\n');
    out({ id, result: { thread: { id: 'th', path: ${JSON.stringify(fake)} }, cwd: p.cwd, approvalPolicy: p.approvalPolicy, approvalsReviewer: process.env.FAKE_REVIEWER || p.approvalsReviewer, sandbox: { type: p.sandbox === 'read-only' ? 'readOnly' : 'workspaceWrite' } } });
  }
  if (method === 'turn/start') { const t = 'tu' + (turn += 1); got = 0; out({ id, result: { turn: { id: t } } }); out({ method: 'turn/started', params: { threadId: 'th', turn: { id: t } } }); say(t); }
  if (!method && id != null) { appendFileSync(${JSON.stringify(answers)}, line + '\\n'); got += 1; wake(); }
}
`);
chmodSync(fake, 0o755);
const bin = process.platform === 'win32' ? join(root, 'fake.cmd') : fake;
if (bin !== fake) writeFileSync(bin, '@ECHO off\r\n"%dp0%\\fake.mjs" %*\r\n');

const ids = { threadId: 'th', turnId: 'tu' };
const askCommand = (id, command, more = {}) => ({ id, method: 'item/commandExecution/requestApproval', params: { ...ids, kind: 'command', itemId: `c${id}`, command, cwd: root, reason: null, ...more } });
const askEdit = (id, itemId, more = {}) => ({ id, method: 'item/fileChange/requestApproval', params: { ...ids, itemId, reason: null, grantRoot: null, ...more } });
const edit = (id, path) => ({ method: 'item/started', params: { ...ids, item: { type: 'fileChange', id, status: 'inProgress', changes: [{ path, kind: { type: 'add' }, diff: 'hi\n' }] } } });
const askMcp = (id, meta = {}) => ({ id, method: 'mcpServer/elicitation/request', params: { ...ids, serverName: 'demo', mode: 'form', message: '?', requestedSchema: {}, _meta: { codex_approval_kind: 'mcp_tool_call', tool_name: 'get_word', tool_params: { a: 1 }, ...meta } } });
const over = { method: 'turn/completed', params: { threadId: 'th', turn: { id: 'tu', status: 'completed' } } };

async function codex(lines, ask, { approvals = 'untrusted', sandbox = 'workspace-write', signal, vendorSessionId = null, ...more } = {}) {
  writeFileSync(says, JSON.stringify(lines));
  rmSync(answers, { force: true });
  const asked = [];
  const events = [];
  const result = await runTurn({
    cfg: { ...cfg, providers: { ...cfg.providers, codex: { ...cfg.providers.codex, bin, appServer: true } } },
    profile: { name: 'x', provider: 'codex', home: root }, settings: { extraArgs: [], sandbox, ...(approvals ? { approvals } : {}) }, cwd: root, prompt: 'x',
    vendorSessionId, signal, inject: {}, onEvent: (e) => events.push(e),
    ...(ask ? { approval: { ask: (what, stop) => { asked.push(what); return ask(what, stop); } } } : {}), ...more,
  });
  const [opened, ...replies] = existsSync(answers) ? readFileSync(answers, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
  return { result, asked, events, opened, replies };
}
const yes = async () => ({ allow: true, always: true });
const no = async () => ({ allow: false });

test('allow and deny go back to Codex, for this one time only', async () => {
  const lines = [askCommand(0, 'npm test'), { answers: 1 }, edit('f', join(root, 'a.txt')), askEdit(1, 'f'), { answers: 2 }, askMcp(2), { answers: 3 }, over];
  const a = await codex(lines, yes);
  assert.ok(a.result.ok, JSON.stringify(a.result));
  assert.deepEqual(a.opened, { policy: 'untrusted', reviewer: 'user' });
  assert.deepEqual(a.replies, [{ id: 0, result: { decision: 'accept' } }, { id: 1, result: { decision: 'accept' } }, { id: 2, result: { action: 'accept', content: {}, _meta: null } }]);
  assert.deepEqual(a.asked.map((w) => [w.tool, w.detail]), [['shell', 'npm test'], ['edit', join(root, 'a.txt')], ['mcp__demo__get_word', '{"a":1}']]);
  assert.equal(a.asked[1].files[0].diff, '@@ -0,0 +1,1 @@\n+hi');
  const d = await codex(lines, no);
  assert.deepEqual(d.replies.map((r) => r.result.decision ?? r.result.action), ['decline', 'decline', 'decline']);
  const broken = await codex([askCommand(0, 'x'), { answers: 1 }, over], async () => { throw new Error('no'); });
  assert.equal(broken.replies[0].result.decision, 'decline');
});

test('another thread, another turn, a file nobody named and other questions are refused without asking', async () => {
  const { asked, replies, result } = await codex([
    askCommand(0, 'a', { threadId: 'other' }), askCommand(1, 'a', { turnId: 'old' }), askEdit(2, 'unknown'), askCommand(3, ''),
    askMcp(4, { codex_approval_kind: 'other' }), { id: 5, method: 'item/permissions/requestApproval', params: { ...ids, permissions: {} } },
    { ...askMcp(6), params: { ...askMcp(6).params, mode: 'url' } }, { answers: 7 }, over], yes);
  assert.ok(result.ok);
  assert.equal(asked.length, 0);
  assert.equal(replies.length, 7);
  assert.ok(replies.every((r) => r.error && !r.result), JSON.stringify(replies));
});

test('the same request twice is asked and answered once', async () => {
  const { asked, replies } = await codex([askCommand(7, 'npm test'), askCommand(7, 'rm -rf x'), { answers: 1 }, askCommand(7, 'rm -rf y'), { answers: 2 }, over],
    () => new Promise((ok) => setTimeout(() => ok({ allow: true }), 100)));
  assert.deepEqual(asked.map((w) => w.detail), ['npm test']);
  assert.equal(replies[0].result.decision, 'accept');
  assert.ok(replies[1].error, 'a used id never carries an old answer over');
});

test('Stop closes the question, and a late yes does nothing', async () => {
  const stop = new AbortController();
  let closed = false;
  const { result, replies } = await codex([askCommand(0, 'npm test'), { answers: 1 }, over], (_, signal) => new Promise((ok) => {
    signal.addEventListener('abort', () => { closed = true; setTimeout(() => ok({ allow: true }), 20); });
    setTimeout(() => stop.abort(), 50);
  }), { signal: stop.signal });
  await new Promise((ok) => setTimeout(ok, 60));
  assert.equal(result.error?.kind, 'aborted');
  assert.ok(closed);
  assert.deepEqual(replies, []);
});

test('a question Codex takes back closes, with no answer sent', async () => {
  let closed = false;
  const { result, replies } = await codex([askCommand(0, 'a'), { method: 'serverRequest/resolved', params: { threadId: 'th', requestId: 0 } }, { wait: 50 }, over],
    (_, signal) => new Promise((ok) => signal.addEventListener('abort', () => { closed = true; ok({ allow: true }); })));
  assert.ok(result.ok);
  assert.ok(closed);
  assert.deepEqual(replies, []);
});

test('a process kept warm asks in its next turn, and one opened without questions is not reused', async () => {
  const lines = [askCommand(0, 'npm test'), { answers: 1 }, over];
  closeWarmCodex();
  assert.ok((await codex(lines, yes)).result.ok);
  const [{ pid }] = warmCodexInfo();
  const next = await codex([askCommand(1, 'npm test'), { answers: 1 }, over], no, { vendorSessionId: 'th' });
  assert.equal(next.replies.length, 0); // the first line is this turn's answer: the thread was open already
  assert.equal(next.opened.result.decision, 'decline');
  assert.equal(warmCodexInfo()[0].pid, pid);
  const off = await codex([over], yes, { vendorSessionId: 'th', approvals: null });
  assert.deepEqual(off.opened, { policy: 'never' });
});

test('off, read-only, or with nobody to ask: never asks, and what still comes is refused', async () => {
  for (const o of [{ approvals: null }, { sandbox: 'read-only' }, { nobody: true, approvals: 'on-request' }]) {
    const { opened, asked, replies } = await codex([askCommand(0, 'a'), { answers: 1 }, over], o.nobody ? null : yes, { ...o, nobody: undefined });
    assert.deepEqual(opened, { policy: 'never' });
    assert.equal(asked.length, 0);
    assert.ok(replies[0].error);
  }
});

test('"ask first" that cannot be kept: nothing is sent before you agree to the sandbox instead', async () => {
  closeWarmCodex();
  const browser = { mcpName: 'b', mcp: { command: 'x', args: [] } };
  const ways = { browser: { browser }, 'extra arguments': { settings: { extraArgs: ['--x'], sandbox: 'workspace-write', approvals: 'untrusted' } }, 'app server off': { appServer: false } };
  for (const [why, how] of Object.entries(ways)) {
    const { appServer, ...more } = how;
    const extra = appServer === false ? { cfg: { ...cfg, providers: { ...cfg.providers, codex: { ...cfg.providers.codex, bin, appServer: false } } } } : {};
    const refused = await codex([over], no, { ...more, ...extra });
    assert.equal(refused.result.ok, false, why);
    assert.equal(refused.result.error.kind, 'permission', why);
    assert.equal(refused.result.text, '', why);
    assert.equal(refused.asked.length, 1, why);
    assert.equal(refused.asked[0].tool, 'codex-sandbox');
    assert.match(refused.asked[0].detail, /không hỏi/);
    assert.equal(existsSync(answers), false, 'no Codex was opened');
    if (why === 'browser') continue; // its bridge needs a real relay
    const agreed = await codex([over], yes, { ...more, ...extra });
    assert.equal(agreed.result.text, 'exec', why);
  }
  const alone = await codex([over], null);
  assert.equal(alone.result.error.kind, 'permission', 'nobody there to ask: not run with less');
  assert.equal(alone.opened, undefined);
  const edits = await codex([over], no, { approvals: 'on-request', settings: { extraArgs: ['--x'], sandbox: 'workspace-write', approvals: 'on-request' } });
  assert.equal(edits.result.text, 'exec', 'never asking inside the sandbox allows less than asking to leave it');
  assert.equal(edits.asked.length, 0);
});

test('only an answer Codex offers is given, and what it asks on top is shown', async () => {
  const perms = { network: { enabled: true }, fileSystem: { read: null, write: ['/etc'], entries: [] } };
  const { asked, replies, events } = await codex([
    askCommand(0, 'a', { availableDecisions: ['acceptForSession', 'decline'] }), { answers: 1 },
    askCommand(1, 'b', { availableDecisions: ['acceptForSession', 'cancel'] }), { answers: 2 },
    askCommand(2, 'c', { availableDecisions: 'accept' }), { answers: 3 },
    askCommand(3, 'd', { availableDecisions: ['accept', 'cancel'], additionalPermissions: perms }), { answers: 4 },
    askCommand(4, 'e', { somethingNew: { x: 1 } }), { answers: 5 }, over], yes);
  assert.deepEqual(asked.map((w) => w.detail), ['d', 'e'], 'not asked when "once" is not on offer');
  assert.deepEqual(replies.map((r) => r.result?.decision ?? 'error'), ['decline', 'cancel', 'error', 'accept', 'accept']);
  assert.match(asked[0].reason, /mạng.*\/etc/s);
  assert.equal(asked[0].outside, true);
  assert.match(asked[1].reason, /somethingNew/);
  assert.equal(asked[1].outside, true);
  assert.ok(events.some((e) => e.type === 'warn' && /một lần/.test(e.text)), 'the refusal nobody saw is told');
  const denied = await codex([askCommand(0, 'd', { availableDecisions: ['accept', 'cancel'] }), { answers: 1 }, over], no);
  assert.equal(denied.replies[0].result.decision, 'cancel');
  assert.equal(denied.asked[0].ends, true, 'the card says that Deny ends the turn');
  assert.equal((await codex([askCommand(0, 'd', { availableDecisions: ['accept', 'decline', 'cancel'] }), { answers: 1 }, over], no)).asked[0].ends, undefined);
});

test('when Codex hands its questions to a reviewer model instead of you, that thread is not used', async () => {
  process.env.FAKE_REVIEWER = 'auto_review';
  try {
    const { result, events } = await codex([over], yes);
    assert.equal(result.text, 'exec');
    assert.match(events.find((e) => e.type === 'warn')?.text ?? '', /không hỏi trước được/);
  } finally { delete process.env.FAKE_REVIEWER; }
});

test('the switch is off by default; the chat mode decides when Codex asks', () => {
  const profile = { name: 'x', provider: 'codex' };
  const policy = (on, permission) => {
    const c = { ...cfg, providers: { ...cfg.providers, codex: { ...cfg.providers.codex, ...(on ? { askApproval: true } : {}) } } };
    return codexPolicy({ settings: resolveRunSettings(c, profile, { permission }), approval: { ask: yes } });
  };
  assert.deepEqual(['ask', 'edits', undefined, 'plan', 'full'].map((m) => policy(false, m)), Array(5).fill('never'));
  assert.deepEqual(['ask', 'edits', undefined, 'plan', 'full'].map((m) => policy(true, m)), ['untrusted', 'on-request', 'on-request', 'never', 'never']);
});

test('the card says what leaves the sandbox or the project, through links too', () => {
  const away = join(root, '..', `${basename(root)}-away`);
  mkdirSync(away, { recursive: true });
  after(() => rmSync(away, { recursive: true, force: true }));
  mkdirSync(join(root, 'src'), { recursive: true });
  symlinkSync(away, join(root, 'link'), 'junction');
  const at = (path, p = {}, policy = 'untrusted') => describeRequest('item/fileChange/requestApproval', { itemId: 'f', ...p }, { cwd: root, policy, edits: new Map([['f', [{ path, kind: { type: 'add' }, diff: 'x' }]]]) });
  assert.equal(at(join(root, 'src', 'a.js')).outside, false);
  for (const w of [at(resolve(root, '..', 'a.js')), at(join(root, 'link', 'new', 'a.js')), at(join(root, 'GIT~1', 'config')), at(join(root, '.git', 'hooks', 'pre-commit')), at(join(root, 'sub', '.Codex', 'config.toml')), at(join(root, 'a.js'), { grantRoot: root }), at(join(root, 'a.js'), { reason: 'r' }), at(join(root, 'a.js'), {}, 'on-request')]) {
    assert.equal(w.outside, true);
  }
  const cmd = (p, policy = 'untrusted') => describeRequest('item/commandExecution/requestApproval', { command: 'npm test', cwd: root, ...p }, { cwd: root, policy, edits: new Map() });
  assert.deepEqual([cmd({}).outside, cmd({}).unsure], [false, true]);
  for (const w of [cmd({ reason: 'retry without sandbox?' }), cmd({}, 'on-request'), cmd({ kind: 'writeStdin' }), cmd({ networkApprovalContext: { host: 'evil.test', protocol: 'https' } })]) {
    assert.equal(w.outside, true);
  }
});

/* ---- through the server: the card, a reload, "always", no answer ---- */

async function serve(run, opts = {}) {
  const chat = createChat(cfg, { cwd: root, title: 't' });
  const { server, token } = createAcmServer({ runTurn: run, spawnLogin() {}, ensure: async (_, b) => b, ...opts });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (path, body, method = 'POST') => fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-acm-token': token }, ...(body ? { body: JSON.stringify(body) } : {}) });
  /** Reads events until `until` says so (the rest of the stream is left). */
  const follow = async (res, until) => {
    const events = [];
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return events;
      buf += value;
      for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) { const l = buf.slice(0, i).trim(); if (l) events.push(JSON.parse(l)); }
      if (until?.(events)) { reader.cancel().catch(() => {}); return events; }
    }
  };
  return { chat, call, follow, send: (text = 'x') => call(`/api/chats/${chat.id}/send`, { text }), close: () => { server.closeAllConnections(); server.close(); } };
}
const what = { tool: 'shell', detail: 'npm test', input: { command: 'npm test' }, reason: null, outside: false, unsure: true };

test('a reloaded page still shows the question and can answer it; "always" never covers the next one', async () => {
  const got = [];
  const s = await serve(async ({ approval, onEvent }) => {
    got.push(await approval.ask({ ...what, outside: true, unsure: false, reason: 'cần mạng \u202e' }, undefined));
    got.push(await approval.ask(what, undefined));
    onEvent({ type: 'text', text: 'ok' });
    return { ok: true, text: 'ok', vendorSessionId: 's' };
  });
  try {
    const card = (n) => (evs) => evs.filter((e) => e.type === 'approval').length >= n;
    await s.follow(await s.send(), card(1)); // this page goes away
    const page = await s.follow(await s.call(`/api/chats/${s.chat.id}/stream`, null, 'GET'), card(1));
    const first = page.find((e) => e.type === 'approval');
    assert.deepEqual([first.outside, first.rule, first.reason], [true, null, 'cần mạng \\u202e']);
    assert.equal((await s.call(`/api/chats/${s.chat.id}/approval`, { id: first.id, allow: true, always: true })).status, 200);
    assert.equal((await s.call(`/api/chats/${s.chat.id}/approval`, { id: first.id, allow: true })).status, 404);
    const again = await s.follow(await s.call(`/api/chats/${s.chat.id}/stream`, null, 'GET'), card(2));
    await s.call(`/api/chats/${s.chat.id}/approval`, { id: again.filter((e) => e.type === 'approval')[1].id, allow: true, always: true });
    await s.follow(await s.call(`/api/chats/${s.chat.id}/stream`, null, 'GET'), (e) => e.some((x) => x.type === 'done'));
    assert.deepEqual(got.map((d) => [d.allow, Boolean(d.auto)]), [[true, false], [true, false]]);
    assert.deepEqual(loadChat(cfg, s.chat.id).allowRules ?? [], []);
    const saved = readChatTranscript(cfg, s.chat.id).find((e) => e.role === 'assistant').flow.filter((f) => f.k === 'approval');
    assert.deepEqual(saved.map((f) => [f.allow, Boolean(f.outside), Boolean(f.always), Boolean(f.auto)]), [[true, true, false, false], [true, false, false, false]]);
  } finally { s.close(); }
});

test('no answer in time is a refusal; after the turn nothing can be asked', async () => {
  let late;
  let answer;
  const s = await serve(async ({ approval }) => { late = approval; answer = await approval.ask(what, undefined); return { ok: true, text: 'ok', vendorSessionId: 's' }; }, { approvalMs: 60 });
  try {
    const events = await s.follow(await s.send());
    assert.equal(answer.allow, false);
    assert.equal(events.find((e) => e.type === 'approval-done').allow, false);
    assert.deepEqual(await late.ask(what), { allow: false });
  } finally { s.close(); }
});

test('only the settings page turns it on, and only with a real true', async () => {
  const s = await serve(async () => ({ ok: true, text: '' }));
  try {
    const set = async (v) => { const r = await (await s.call('/api/providers/codex', { askApproval: v }, 'PATCH')).json(); return [r.providers.codex.askApproval, loadConfig().providers.codex.askApproval]; };
    assert.deepEqual(await set('yes'), [false, false]);
    assert.deepEqual(await set(true), [true, true]);
    assert.deepEqual(await set(false), [false, false]);
  } finally { s.close(); }
});
