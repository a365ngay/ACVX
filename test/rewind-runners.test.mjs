/*
 * Thử lại / Sửa in the chat itself: what each agent's CLI is started with so that its own session goes back to before
 * the turn that left the chat (src/rewind.mjs). The stand-ins keep a session the way the real programs do, and say in
 * each reply which of your messages the session holds: that is what a rewind must change.
 *  - claude: lines that each follow another (parentUuid), resumed at one of them with --resume-session-at
 *  - codex app-server: threads of turns; thread/fork with beforeTurnId gives a new thread, its turns with the same ids
 */
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';

import { closeWarmCodex, warmCodexInfo } from '../src/codex-server.mjs';
import { initAcm } from '../src/profiles.mjs';
import { closeWarmClaude, runClaudeTurn, runTurn, warmClaudeInfo } from '../src/runners.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const root = makeSandbox().root;
const cfg = initAcm({ log: silent });
const calls = join(root, 'calls.jsonl');
const store = join(root, 'threads.json');
const home = join(root, 'claude-home');
mkdirSync(home, { recursive: true });
after(() => { closeWarmClaude(); closeWarmCodex(); });
beforeEach(() => { rmSync(calls, { force: true }); });
const called = () => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);

/** A script the runners can start as they start a CLI installed with npm. */
function program(name, code) {
  const script = join(root, `${name}.mjs`);
  writeFileSync(script, `#!/usr/bin/env node\n${code}`);
  chmodSync(script, 0o755);
  if (process.platform !== 'win32') return script;
  const shim = join(root, `${name}.cmd`);
  writeFileSync(shim, `@ECHO off\r\n"%dp0%\\${name}.mjs" %*\r\n`);
  return shim;
}

/* ---------------- claude ---------------- */

const CLAUDE = `
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const args = process.argv.slice(2);
const arg = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ args, pid: process.pid }) + '\\n');
// one from before the flag: it says so and ends, as commander does
if (process.env.FAKE_OLD && args.includes('--resume-session-at')) { console.error("error: unknown option '--resume-session-at'"); process.exit(1); }
const session = arg('--resume') ?? arg('--session-id');
const dir = join(process.env.CLAUDE_CONFIG_DIR, 'projects', 'p');
mkdirSync(dir, { recursive: true });
const file = join(dir, session + '.jsonl');
const lines = () => (existsSync(file) ? readFileSync(file, 'utf8').trim().split('\\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const at = arg('--resume-session-at');
if (at && !lines().some((l) => l.uuid === at)) { console.error('No message found with message.uuid of: ' + at); process.exit(1); }
let leaf = at ?? lines().at(-1)?.uuid ?? null; // where the conversation stands: every line follows another
const held = () => { const all = new Map(lines().map((l) => [l.uuid, l])); const said = []; for (let id = leaf; id; id = all.get(id)?.parentUuid) said.unshift(all.get(id)); return said; };
const write = (type, text, uuid = randomUUID()) => { appendFileSync(file, JSON.stringify({ type, uuid, parentUuid: leaf, message: { role: type, content: [{ type: 'text', text }] } }) + '\\n'); leaf = uuid; };
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (!l.trim()) continue; const m = JSON.parse(l);
  if (m.type !== 'user') { if (m.type === 'control_request') out({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: {} } }); continue; }
  const reply = 'knows: ' + held().filter((x) => x.type === 'user').map((x) => x.message.content[0].text).join(' | ');
  write('user', m.message.content.map((c) => c.text).join(''), m.uuid);
  out({ type: 'user', isReplay: true, uuid: m.uuid, message: m.message });
  write('assistant', reply);
  out({ type: 'assistant', message: { content: [{ type: 'text', text: reply }] } });
  out({ type: 'result', subtype: 'success', is_error: false, result: reply, session_id: session });
} });
process.stdin.on('end', () => process.exit(0));
`;
const claudeBin = program('fake-claude', CLAUDE);
const claude = (prompt, more = {}) => runClaudeTurn({
  cfg: { ...cfg, providers: { ...cfg.providers, claude: { ...cfg.providers.claude, bin: claudeBin } } },
  profile: { name: 'x', provider: 'claude', home }, settings: { extraArgs: [] }, cwd: root, prompt, vendorSessionId: null, ...more,
});
const sessionLines = (id) => readFileSync(join(home, 'projects', 'p', `${id}.jsonl`), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const flag = (args, name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);

test('claude: its session is resumed at the line before the turn that left the chat, and goes on from there', async () => {
  const a = await claude('một');
  const session = a.vendorSessionId;
  const b = await claude('hai', { vendorSessionId: session });
  const c = await claude('ba', { vendorSessionId: session });
  assert.deepEqual([a.text, b.text, c.text], ['knows: ', 'knows: một', 'knows: một | hai']);
  // what a turn began with is the line of your message in the session; no session was taken back for these
  const yours = sessionLines(session).filter((l) => l.type === 'user');
  assert.deepEqual([a.mark, b.mark, c.mark], yours.map((l) => l.uuid));
  assert.deepEqual([a.rewound, b.rewound, c.rewound], [undefined, undefined, undefined]);
  assert.ok(called().every((x) => !x.args.includes('--resume-session-at')));

  // Thử lại / Sửa of the third message
  const d = await claude('ba, đã sửa', { vendorSessionId: session, rewind: { before: c.mark } });
  assert.deepEqual([d.ok, d.text, d.vendorSessionId, d.rewound], [true, 'knows: một | hai', session, true]);
  const { args } = called().at(-1);
  assert.equal(flag(args, '--resume'), session);
  assert.equal(flag(args, '--resume-session-at'), yours[2].parentUuid, 'the reply to the second message: the line the third followed');
  assert.notEqual(d.mark, c.mark);
  // the next message follows what was sent again, not what left the chat
  assert.equal((await claude('bốn', { vendorSessionId: session })).text, 'knows: một | hai | ba, đã sửa');
  // further back, over a turn that was itself sent again
  assert.equal((await claude('hai, đã sửa', { vendorSessionId: session, rewind: { before: b.mark } })).text, 'knows: một');
  assert.equal((await claude('năm', { vendorSessionId: session })).text, 'knows: một | hai, đã sửa');
});

test('claude: a session that cannot be taken back is said to be so, and the agent is given nothing', async () => {
  const a = await claude('một');
  const b = await claude('hai', { vendorSessionId: a.vendorSessionId });
  const started = called().length;
  const no = (r) => [r.ok, r.cannotRewind, r.error.kind, r.text];
  // the session began with that turn: there is nothing before it; a line it does not hold; a session that is gone
  for (const [before, vendorSessionId] of [[a.mark, a.vendorSessionId], ['11111111-2222-4333-8444-555555555555', a.vendorSessionId], ['not an id', a.vendorSessionId], [b.mark, '99999999-2222-4333-8444-555555555555']]) {
    assert.deepEqual(no(await claude('lại', { vendorSessionId, rewind: { before } })), [false, true, 'resume-missing', ''], before);
  }
  assert.equal(called().length, started, 'claude was not started for any of them');
  // a claude from before the flag refuses its arguments: the same answer, instead of a turn that fails at every try
  process.env.FAKE_OLD = '1';
  try { assert.deepEqual(no(await claude('lại', { vendorSessionId: a.vendorSessionId, rewind: { before: b.mark } })), [false, true, 'resume-missing', '']); } finally { delete process.env.FAKE_OLD; }
  assert.equal(sessionLines(a.vendorSessionId).length, 4, 'nothing was written to the session');
});

test('claude: a process kept for the session holds it as it was, and is not the one that takes it back', async () => {
  const inject = () => ({ fn: null });
  const a = await claude('một', { inject: inject() });
  const session = a.vendorSessionId;
  const b = await claude('hai', { vendorSessionId: session, inject: inject() });
  const [kept] = warmClaudeInfo().filter((p) => p.sessionId === session);
  assert.ok(kept, 'the process stays for the next message');
  assert.deepEqual(called().map((x) => x.pid), [kept.pid], 'and took the second message as it was');
  const c = await claude('hai, đã sửa', { vendorSessionId: session, inject: inject(), rewind: { before: b.mark } });
  assert.deepEqual([c.text, c.rewound], ['knows: một', true]);
  const now = called().at(-1);
  assert.notEqual(now.pid, kept.pid);
  assert.ok(now.args.includes('--resume-session-at'));
  assert.deepEqual(warmClaudeInfo().filter((p) => p.sessionId === session).map((p) => p.pid), [now.pid], 'the one that took it back is kept from now on');
  // which takes the next message as any kept process does
  assert.equal((await claude('ba', { vendorSessionId: session, inject: inject() })).text, 'knows: một | hai, đã sửa');
  assert.equal(called().length, 2);
});

/* ---------------- codex ---------------- */

const CODEX = `
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const STORE = ${JSON.stringify(store)};
const load = () => (existsSync(STORE) ? JSON.parse(readFileSync(STORE, 'utf8')) : { n: 0, threads: {} });
const save = (s) => writeFileSync(STORE, JSON.stringify(s));
const opened = (id, p) => ({ thread: { id, path: STORE }, cwd: p.cwd, approvalPolicy: p.approvalPolicy, sandbox: { type: 'workspaceWrite' } });
const no = (id, message) => out({ id, error: { code: -32600, message } });
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params: p } = JSON.parse(line);
  if (method && id != null && method !== 'initialize') appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ method, pid: process.pid, threadId: p.threadId, before: p.beforeTurnId, excludeTurns: p.excludeTurns }) + '\\n');
  const s = load();
  if (method === 'initialize') out({ id, result: {} });
  if (method === 'thread/start') { const t = 'th' + (s.n += 1); s.threads[t] = []; save(s); out({ id, result: opened(t, p) }); }
  if (method === 'thread/resume') { if (s.threads[p.threadId]) out({ id, result: opened(p.threadId, p) }); else no(id, 'no rollout found for thread id ' + p.threadId); }
  if (method === 'thread/fork') {
    const from = s.threads[p.threadId];
    // FAKE_WHOLE: a Codex that does not know beforeTurnId. It forks all of the thread and says nothing
    const cut = process.env.FAKE_WHOLE ? from.length : from.findIndex((t) => t.id === p.beforeTurnId);
    if (cut < 0) { no(id, 'turn not found: ' + p.beforeTurnId); continue; }
    const t = 'th' + (s.n += 1); s.threads[t] = from.slice(0, cut); save(s); // the turns keep their ids
    out({ id, result: opened(t, p) });
  }
  if (method === 'thread/turns/list') out({ id, result: { data: [...(s.threads[p.threadId] ?? [])].reverse().slice(0, p.limit ?? 50).map((t) => ({ id: t.id, items: [] })) } });
  if (method === 'thread/delete') { delete s.threads[p.threadId]; save(s); out({ id, result: {} }); }
  if (method === 'turn/start') {
    const turn = 'tu' + (s.n += 1);
    const reply = 'knows: ' + s.threads[p.threadId].map((t) => t.text).join(' | ');
    s.threads[p.threadId].push({ id: turn, text: p.input.at(-1).text }); save(s);
    out({ id, result: { turn: { id: turn } } });
    out({ method: 'turn/started', params: { threadId: p.threadId, turn: { id: turn } } });
    out({ method: 'item/completed', params: { threadId: p.threadId, turnId: turn, item: { type: 'agentMessage', id: 'm' + turn, text: reply } } });
    out({ method: 'turn/completed', params: { threadId: p.threadId, turn: { id: turn, status: 'completed' } } });
  }
}
`;
const codexBin = program('fake-codex', CODEX);
const oldCodexBin = program('fake-codex-old', CODEX); // another program: what is found out about one is not held against the other
const threads = () => JSON.parse(readFileSync(store, 'utf8')).threads;
function codex(prompt, { session = null, rewind = null, bin = codexBin, inject = {}, ...settings } = {}) {
  const events = [];
  return runTurn({
    cfg: { ...cfg, providers: { ...cfg.providers, codex: { ...cfg.providers.codex, bin, appServer: true } } }, profile: { name: 'x', provider: 'codex', home: root },
    settings: { extraArgs: [], sandbox: 'workspace-write', ...settings }, cwd: root, prompt, vendorSessionId: session, ...(inject ? { inject } : {}), ...(rewind ? { rewind } : {}),
    onEvent: (e) => events.push(e),
  }).then((r) => ({ ...r, events }));
}
const methods = () => called().map((x) => x.method);

test('codex: the chat goes on in a fork of its thread from before the turn that left it, the thread itself stays', async () => {
  const a = await codex('một');
  const thread = a.vendorSessionId;
  const b = await codex('hai', { session: thread });
  const c = await codex('ba', { session: thread });
  assert.deepEqual([a.text, b.text, c.text], ['knows: ', 'knows: một', 'knows: một | hai']);
  // what a turn began with is its id in the thread
  assert.deepEqual([a.mark, b.mark, c.mark], threads()[thread].map((t) => t.id));
  assert.deepEqual([a.rewound, c.rewound, methods().includes('thread/fork')], [undefined, undefined, false]);
  const kept = warmCodexInfo().find((p) => p.sessionId === thread);
  assert.ok(kept, 'the process stays for the next message');
  rmSync(calls, { force: true });

  // Thử lại / Sửa of the third message
  const d = await codex('ba, đã sửa', { session: thread, rewind: { before: c.mark } });
  assert.deepEqual([d.ok, d.text, d.rewound], [true, 'knows: một | hai', true]);
  assert.notEqual(d.vendorSessionId, thread);
  const fork = called().find((x) => x.method === 'thread/fork');
  assert.deepEqual([fork.threadId, fork.before, fork.excludeTurns], [thread, c.mark, true]);
  assert.notEqual(fork.pid, kept.pid, 'the process that was kept has the thread open as it was');
  assert.ok(!methods().includes('thread/resume'));
  assert.equal(called().find((x) => x.method === 'turn/start').threadId, d.vendorSessionId, 'the turn runs in the fork');
  assert.deepEqual(d.events.filter((e) => e.type === 'session'), [{ type: 'session', id: d.vendorSessionId }], 'the chat owns the fork from its first line');
  assert.deepEqual(threads()[thread].map((t) => t.text), ['một', 'hai', 'ba'], 'the thread is as it was');
  assert.deepEqual(threads()[d.vendorSessionId].map((t) => t.text), ['một', 'hai', 'ba, đã sửa']);

  // in the fork the turns have the ids they had: back again, to before the second
  const e = await codex('hai, đã sửa', { session: d.vendorSessionId, rewind: { before: b.mark } });
  assert.deepEqual([e.text, e.rewound], ['knows: một', true]);
  // then a message like any other: the fork is resumed, or its kept process used, and nothing is forked
  rmSync(calls, { force: true });
  const f = await codex('bốn', { session: e.vendorSessionId });
  assert.deepEqual([f.text, f.vendorSessionId, f.rewound, methods().includes('thread/fork')], ['knows: một | hai, đã sửa', e.vendorSessionId, undefined, false]);
});

test('codex: a thread that cannot be taken back is said to be so, and the agent is given nothing', async () => {
  closeWarmCodex();
  const a = await codex('một');
  const b = await codex('hai', { session: a.vendorSessionId });
  const no = (r) => [r.ok, r.cannotRewind, r.error.kind, r.text];
  closeWarmCodex();
  rmSync(calls, { force: true });
  // a turn the thread does not hold
  assert.deepEqual(no(await codex('lại', { session: a.vendorSessionId, rewind: { before: 'tu-none' } })), [false, true, 'resume-missing', '']);
  assert.deepEqual(methods(), ['thread/fork']);
  // without its app server Codex is run once for each message: there is nothing to take a thread back with
  rmSync(calls, { force: true });
  assert.deepEqual(no(await codex('lại', { session: a.vendorSessionId, rewind: { before: b.mark }, inject: null })), [false, true, 'resume-missing', '']);
  assert.deepEqual(no(await codex('lại', { session: a.vendorSessionId, rewind: { before: b.mark }, extraArgs: ['--search'] })), [false, true, 'resume-missing', '']);
  assert.deepEqual(methods(), [], 'nothing was started');
  assert.deepEqual(threads()[a.vendorSessionId].map((t) => t.text), ['một', 'hai']);
});

test('codex: one that forks the whole thread whatever it is asked: found out, the fork removed, and not tried again', async () => {
  closeWarmCodex();
  const a = await codex('một', { bin: oldCodexBin });
  const b = await codex('hai', { session: a.vendorSessionId, bin: oldCodexBin });
  closeWarmCodex();
  rmSync(calls, { force: true });
  const before = Object.keys(threads());
  process.env.FAKE_WHOLE = '1';
  try {
    const r = await codex('hai, đã sửa', { session: a.vendorSessionId, bin: oldCodexBin, rewind: { before: b.mark } });
    assert.deepEqual([r.ok, r.cannotRewind, r.text], [false, true, '']);
    assert.deepEqual(methods(), ['thread/fork', 'thread/turns/list', 'thread/turns/list', 'thread/delete'], 'no turn was started in a thread that still holds what left the chat');
    assert.deepEqual(Object.keys(threads()), before, 'the fork made for nothing is gone');
    rmSync(calls, { force: true });
    assert.equal((await codex('hai, đã sửa', { session: a.vendorSessionId, bin: oldCodexBin, rewind: { before: b.mark } })).cannotRewind, true);
    assert.deepEqual(methods(), [], 'this program is not asked again');
    // the other program is: what one cannot do says nothing of another
    const c = await codex('một', { bin: codexBin });
    const d = await codex('hai', { session: c.vendorSessionId });
    delete process.env.FAKE_WHOLE;
    assert.equal((await codex('hai, đã sửa', { session: c.vendorSessionId, rewind: { before: d.mark } })).rewound, true);
  } finally { delete process.env.FAKE_WHOLE; }
});

test('the CLIs that are run once for each message have nothing to take a session back with: they say so before they start', async () => {
  for (const provider of ['gemini', 'agy', 'zcli']) {
    const r = await runTurn({ cfg, profile: { name: 'x', provider, home: root }, settings: { extraArgs: [] }, cwd: root, prompt: 'lại', vendorSessionId: 's1', rewind: { before: 'm1' }, inject: {} });
    assert.deepEqual([r.ok, r.cannotRewind, r.vendorSessionId, r.error.kind], [false, true, 's1', 'resume-missing'], provider);
  }
});
