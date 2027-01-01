/*
 * A01-04: Stop pressed before the agent's CLI is started. An AbortSignal that has fired already tells
 * nobody again, so a runner that only listens for it would start the CLI and let it work to its end.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { chatPaths, createChat, loadChat, readChatTranscript, saveChat } from '../src/chats.mjs';
import { loadConfig } from '../src/config.mjs';
import { sendMessage } from '../src/orchestrator.mjs';
import { addProfile, initAcm } from '../src/profiles.mjs';
import { runTurn } from '../src/runners.mjs';
import { createAcmServer } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
const cfg = initAcm({ log: silent });
const gemini = addProfile(cfg, { name: 'gemini-1', kind: 'gemini', apiKey: 'test-key-only-for-the-stand-in' }, { log: silent });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A CLI that says it started, works for 8 s, and says that it did. */
function standIn(name) {
  const log = join(root, `${name}.log`);
  const script = join(root, `fake-${name}.mjs`);
  writeFileSync(script, `#!/usr/bin/env node
import { appendFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(log)}, 'started ');
setTimeout(() => { appendFileSync(${JSON.stringify(log)}, 'worked '); process.exit(0); }, 8000);
`, { mode: 0o755 });
  const bin = process.platform === 'win32' ? join(root, `${name}.cmd`) : script;
  if (bin !== script) writeFileSync(bin, `@ECHO off\r\n"%dp0%\\fake-${name}.mjs" %*\r\n`);
  return { bin, said: () => (existsSync(log) ? readFileSync(log, 'utf8') : '') };
}

const agents = {
  claude: { profile: { name: 'claude-main', provider: 'claude', base: true } },
  codex: { profile: { name: 'codex-main', provider: 'codex', base: true } },
  'codex with approvals': { provider: 'codex', profile: { name: 'codex-main', provider: 'codex', base: true }, settings: { approvals: true, sandbox: 'workspace-write' }, more: () => ({ inject: { fn: null }, approval: { ask: async () => ({ allow: true }) } }) },
  gemini: { profile: gemini ?? { name: 'gemini-1', provider: 'gemini' } },
  agy: { profile: { name: 'agy-1', provider: 'agy', home: join(root, 'dot-agy') } },
  zcli: { profile: { name: 'zcode-1', provider: 'zcli', home: join(root, 'dot-zcode') } },
};

test('A01-04: Stop before the launch: no CLI is started, for every agent; Stop right after it: the CLI is ended', async () => {
  await Promise.all(Object.entries(agents).flatMap(([name, { provider = name, profile, settings, more }]) => ['before', 'right after'].map(async (when) => {
    const cli = standIn(`${name.replace(/\W/g, '-')}-${when.replace(/\W/g, '-')}`);
    const c = { ...cfg, providers: { ...cfg.providers, [provider]: { ...cfg.providers[provider], bin: cli.bin, keepWarm: false } } };
    const stop = new AbortController();
    if (when === 'before') stop.abort();
    const going = runTurn({ cfg: c, profile, settings: { extraArgs: [], ...settings }, vendorSessionId: null, prompt: 'việc', cwd: root, signal: stop.signal, onEvent() {}, ...more?.() });
    if (when !== 'before') stop.abort();
    const res = await going; // over once the program is: ended by Stop, or, had Stop been lost, at the end of its work
    assert.equal(res.ok, false, `${name}, ${when}`);
    assert.equal(res.error.kind, 'aborted', `${name}, ${when}: ${JSON.stringify(res.error)}`);
    if (when === 'before') assert.equal(cli.said(), '', `${name}: the CLI was started after Stop`);
    assert.doesNotMatch(cli.said(), /worked/, `${name}, ${when}: the CLI worked to its end after Stop`);
  })));
});

test('A01-04: a turn stopped before its first call keeps your message, and the agent hears it with the next one', async () => {
  const c = loadConfig();
  const chat = createChat(c, { cwd: root });
  const prompts = [];
  const run = async (o) => { prompts.push(o.prompt); return { ok: true, vendorSessionId: 's1', text: 'xong' }; };
  await sendMessage(c, chat, 'việc một', { runTurn: run });
  const res = await sendMessage(c, chat, 'việc hai', { runTurn: run, signal: AbortSignal.abort() });
  assert.deepEqual([res.ok, res.aborted, prompts.length], [false, true, 1], 'no call for the second');
  assert.deepEqual(readChatTranscript(c, chat.id).filter((e) => e.role === 'user').map((e) => e.text), ['việc một', 'việc hai']);
  assert.equal(readChatTranscript(c, chat.id).at(-1).cut, 'stopped');
  await sendMessage(c, chat, 'việc ba', { runTurn: run });
  assert.match(prompts[1], /việc hai/, 'its session never had that message: it is told');
});

/* ---------------- the whole app: Stop while the turn is being prepared, a disk that takes no record ---------------- */

const work = mkdtempSync(join(tmpdir(), 'acm-stop-first-'));
const calls = [];
let port;
const { server, token } = createAcmServer({ token: 'tok', spawnLogin() {}, runTurn: async (o) => {
  calls.push({ aborted: o.signal.aborted, prompt: o.prompt, settings: o.settings });
  await new Promise((ok) => { if (o.signal.aborted) ok(); o.signal.addEventListener('abort', ok, { once: true }); setTimeout(ok, 100); });
  return o.signal.aborted ? { ok: false, text: '', vendorSessionId: null, error: { kind: 'aborted', message: 'Đã dừng' } } : { ok: true, text: 'xong', vendorSessionId: 'v' };
} });
before(async () => { await new Promise((ok) => server.listen(0, '127.0.0.1', ok)); port = server.address().port; });
after(() => { server.closeAllConnections(); server.close(); rmSync(work, { recursive: true, force: true }); });
const call = async (method, path, body) => {
  const res = await fetch(`http://127.0.0.1:${port}/api/chats${path}`, { method, headers: { 'x-acm-token': token, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await res.text();
  return { status: res.status, text, json: () => JSON.parse(text) };
};
const quiet = async (id) => { for (let i = 0; i < 500 && (await call('GET', `/${id}`)).json().chat.running; i += 1) await sleep(10); };

test('A01-04: Stop at any moment while a turn starts, 20 times: never a call after it, the message is always kept once', async () => {
  let stoppedFirst = 0;
  for (let i = 0; i < 20; i += 1) {
    const cwd = mkdtempSync(join(work, 'p-')); // never recorded: even a fast computer needs a while before the call
    writeFileSync(join(cwd, 'a.txt'), `${i}`);
    const { id } = (await call('POST', '', { cwd })).json();
    const n = calls.length;
    // it answers once the turn is there: a Stop before that finds nothing to stop, and the turn runs on
    const sent = await fetch(`http://127.0.0.1:${port}/api/chats/${id}/send`, { method: 'POST', headers: { 'x-acm-token': token, 'content-type': 'application/json' }, body: JSON.stringify({ text: `việc ${i}` }) });
    assert.equal(sent.status, 200);
    await sleep(i * 8); // from before the folder is recorded to well into the call
    assert.equal((await call('POST', `/${id}/abort`, {})).status, 200);
    await sent.text();
    await quiet(id);
    assert.ok(calls.slice(n).every((x) => !x.aborted), `round ${i}: the agent was called after Stop`);
    if (calls.length === n) stoppedFirst += 1;
    const c = loadConfig();
    assert.equal(readChatTranscript(c, id).filter((e) => e.role === 'user').length, 1, `round ${i}`);
    assert.equal(loadChat(c, id).pendingTurn, undefined);
    assert.equal(loadChat(c, id).interrupted, undefined, `round ${i}: Stop is not a turn to go on with`);
  }
  assert.ok(stoppedFirst > 0, 'some rounds were stopped before the call');
});

test('A01-03: what a turn does cannot be written at its start: no agent is called, your message and the turn to go on with stay', async () => {
  const c = loadConfig();
  const { id } = (await call('POST', '', { cwd: work })).json();
  const { run } = chatPaths(c, id);
  rmSync(run, { recursive: true, force: true });
  writeFileSync(join(work, 'x.txt'), 'x');
  const { mkdirSync } = await import('node:fs');
  mkdirSync(run); // its place is taken: it can be neither written nor removed
  const n = calls.length;
  const sent = await call('POST', `/${id}/send`, { text: 'triển khai' });
  await quiet(id);
  assert.equal(calls.length, n, 'nothing was started');
  assert.match(sent.text, /không ghi được trạng thái lượt|Chưa chạy/);
  const told = readChatTranscript(c, id);
  assert.deepEqual(told.map((e) => [e.role, e.text, e.cut ?? null]), [['user', 'triển khai', null], ['assistant', '', 'failed']]);
  // a turn that was cut off earlier: "Tiếp tục" does not lose it
  saveChat(c, { ...loadChat(c, id), interrupted: { text: 'việc cũ', at: Date.now(), auto: 0, ask: 'step', steps: ['Bash'] } });
  await call('POST', `/${id}/resume`, {});
  await quiet(id);
  assert.equal(calls.length, n);
  assert.equal(loadChat(c, id).interrupted?.text, 'việc cũ', 'still there to go on with');
  assert.equal(loadChat(c, id).interrupted.ask, 'step');
  rmSync(run, { recursive: true, force: true });
  assert.equal((await call('POST', `/${id}/resume`, {})).status, 200);
  await quiet(id);
  assert.equal(calls.length, n + 1, 'the disk is fine again: it goes on, once');
});

test('A01-04: going on with a turn does not change what the agent may do', async () => {
  const c = loadConfig();
  const { id } = (await call('POST', '', { cwd: work })).json();
  saveChat(c, { ...loadChat(c, id), overrides: { permission: 'plan' } });
  await call('POST', `/${id}/send`, { text: 'đọc thôi' });
  await quiet(id);
  const first = calls.at(-1).settings;
  saveChat(c, { ...loadChat(c, id), interrupted: { text: 'đọc thôi', at: Date.now(), auto: 0, ask: 'step', steps: ['Bash'] } });
  const n = calls.length;
  const twice = await Promise.all([call('POST', `/${id}/resume`, {}), call('POST', `/${id}/resume`, {})]);
  assert.equal(twice.filter((r) => r.status === 200).length, 1, 'the second click is told that it is running');
  await quiet(id);
  assert.equal(calls.length, n + 1);
  assert.deepEqual([calls.at(-1).settings.permissionMode, calls.at(-1).settings.sandbox], [first.permissionMode, first.sandbox]);
  assert.equal(first.permissionMode, 'plan');
});
