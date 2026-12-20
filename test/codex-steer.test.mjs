/* Stop keeps the Codex process but none of its commands; a message you add mid-turn arrives exactly once. */
import assert from 'node:assert/strict';
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';

import { closeWarmCodex, warmCodexInfo } from '../src/codex-server.mjs';
import { processesBelow, processTable } from '../src/proc-tree.mjs';
import { initAcm } from '../src/profiles.mjs';
import { runTurn } from '../src/runners.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const root = makeSandbox().root;
const cfg = initAcm({ log: silent });
const calls = join(root, 'calls.jsonl');
const pids = join(root, 'pids');
const all = new Set();
// on Windows the first process list can take seconds, and then Stop rightly does not wait for it
before(async () => { for (let i = 0; i < 5; i += 1) if (await processesBelow(process.pid).catch(() => null)) return; });
after(() => { closeWarmCodex(); for (const pid of all) try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } });
beforeEach(() => { closeWarmCodex(); for (const f of [calls, pids]) rmSync(f, { force: true }); });

/* Like the real one: a turn's words say what it does, an interrupt leaves its commands running. */
const fake = join(root, 'fake.mjs');
writeFileSync(fake, `#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const path = ${JSON.stringify(join(root, 'history'))};
writeFileSync(path, 'x');
const run = () => { const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: process.platform !== 'win32' }); appendFileSync(${JSON.stringify(pids)}, c.pid + '\\n'); return c; };
let n = 0; let turn = null; let words = ''; const commands = [];
if (process.env.FAKE_HELPER) run(); // like an MCP server: there before any command
const note = (method, p) => out({ method, params: { threadId: 'th', turnId: turn, ...p } });
const end = (status) => { const id = turn; turn = null; out({ method: 'turn/completed', params: { threadId: 'th', turn: { id, status } } }); };
const say = (text) => note('item/completed', { item: { type: 'agentMessage', id: 'm' + (n += 1), text } });
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params: p } = JSON.parse(line);
  if (method && id != null) appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ method, text: p.input?.at(-1).text, pid: process.pid }) + '\\n');
  if (method === 'initialize') out({ id, result: {} });
  if (method === 'thread/start' || method === 'thread/resume') out({ id, result: { thread: { id: 'th', path }, cwd: p.cwd, approvalPolicy: p.approvalPolicy, sandbox: { type: 'workspaceWrite' } } });
  if (method === 'turn/start') {
    words = p.input.at(-1).text; turn = 'tu' + (n += 1);
    out({ id, result: { turn: { id: turn } } }); note('turn/started', { turn: { id: turn } });
    if (!/wait/.test(words)) { say('re: ' + words); end('completed'); continue; }
    if (/mcp/.test(words)) note('item/started', { item: { type: 'mcpToolCall', id: 'c', server: 's', tool: 't' } });
    const command = !/mcp/.test(words);
    if (command && process.env.FAKE_HELPER) await new Promise((ok) => setTimeout(ok, 1500));
    if (/agents/.test(words)) out({ method: 'turn/started', params: { threadId: 'child', turn: { id: 'x' } } });
    note('item/started', { item: { type: 'commandExecution', id: 'x', command: 'x' } });
    if (command) commands.push(run()); // after it is announced, as Codex does
  }
  if (method === 'turn/steer') {
    if (/die/.test(words)) process.exit(1);
    if (/refuse/.test(words) || p.expectedTurnId !== turn) { out({ id, error: { code: -32600, message: 'no active turn to steer' } }); continue; }
    note('item/started', { item: { type: 'userMessage', id: 'u', clientId: p.clientUserMessageId } });
    out({ id, result: { turnId: turn } });
    note('item/completed', { item: { type: 'userMessage', id: 'u', clientId: p.clientUserMessageId } });
    say('got ' + p.input[0].text);
    if (/last/.test(p.input[0].text)) end('completed');
  }
  if (method === 'turn/interrupt') { if (/deaf/.test(words)) continue; out({ id, result: {} }); end('interrupted'); }
  if (method === 'thread/backgroundTerminals/clean') {
    if (process.env.FAKE_CLEAN === 'silent') continue;
    if (process.env.FAKE_CLEAN === 'slow') await new Promise((ok) => setTimeout(ok, 5000));
    if (process.env.FAKE_CLEAN === 'old') { out({ id, error: { code: -32600, message: 'unknown' } }); continue; }
    if (process.env.FAKE_CLEAN !== 'leaky') for (const c of commands.splice(0)) { c.kill('SIGKILL'); note('item/completed', { turnId: 'tu1', item: { type: 'commandExecution', id: 'x', status: 'failed', exitCode: -1 } }); }
    out({ id, result: {} });
  }
}
`);
chmodSync(fake, 0o755);
const bin = process.platform === 'win32' ? join(root, 'fake.cmd') : fake;
if (bin !== fake) writeFileSync(bin, '@ECHO off\r\n"%dp0%\\fake.mjs" %*\r\n');

const sent = (method) => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []).filter((c) => c.method === method);
const started = () => { const l = existsSync(pids) ? readFileSync(pids, 'utf8').trim().split('\n').map(Number) : []; for (const p of l) all.add(p); return l; };
// one that ended but is not collected yet (posix) still takes signals: it is not alive
const alive = (pid) => { try { process.kill(pid, 0); } catch { return false; } return process.platform === 'win32' || processTable().has(pid); };
const until = async (f) => { for (let i = 0; i < 500; i += 1) { if (f()) return; await new Promise((ok) => setTimeout(ok, 20)); } assert.fail(`timeout: ${f}`); };

function go(prompt, { onTool, reason, keepWarm, ...more } = {}) {
  const events = [];
  const stop = new AbortController();
  const inject = {};
  // time enough for the process list on a busy machine; what happens without it has a test of its own
  const codex = { ...cfg.providers.codex, bin, appServer: true, keepWarm: { stopMs: /deaf/.test(prompt) ? 2000 : 60_000, ...keepWarm } };
  const done = runTurn({
    cfg: { ...cfg, providers: { ...cfg.providers, codex } }, profile: { name: 'x', provider: 'codex', home: root },
    settings: { extraArgs: [], sandbox: 'workspace-write' }, cwd: root, prompt, vendorSessionId: null, inject, signal: stop.signal,
    onEvent: (e) => { events.push(e); if (e.type === 'tool') onTool?.({ inject, stop: () => stop.abort(reason) }); }, ...more,
  });
  return done.then((result) => ({ result, events, injected: events.filter((e) => e.type === 'inject').map((e) => [e.id, e.text]) }));
}
const stopIt = (prompt, more) => go(prompt, { ...more, onTool: (t) => setTimeout(t.stop, 50) });

test('messages added mid-turn go into the running turn, in order, once', async () => {
  const { result, events, injected } = await go('wait', { onTool: ({ inject }) => { assert.ok(inject.fn('one', 'q1')); assert.ok(inject.fn('last\n\n[acm] C:/a.png', 'q2', { text: 'last', attachments: [{ id: 'f' }] })); } });
  assert.ok(result.ok, JSON.stringify(result));
  assert.deepEqual(injected, [['q1', 'one'], ['q2', 'last']]);
  assert.deepEqual(events.find((e) => e.id === 'q2').attachments, [{ id: 'f' }]);
  assert.deepEqual(events.filter((e) => ['inject', 'text'].includes(e.type)).map((e) => e.text), ['one', 'got one', 'last', 'got last\n\n[acm] C:/a.png']);
  assert.equal(sent('turn/start').length, 1, 'nothing was cut or started again');
  assert.equal(sent('turn/interrupt').length, 0);
  assert.equal(warmCodexInfo().length, 1);
});

test('when Codex says no, the turn is cut and goes on with the messages, each sent once', async () => {
  const { result, injected } = await go('wait refuse', { onTool: ({ inject }) => { inject.fn('one', 'q1'); inject.fn('two', 'q2'); } });
  assert.ok(result.ok, JSON.stringify(result));
  assert.deepEqual(injected, [['q1', 'one'], ['q2', 'two']]);
  const turns = sent('turn/start').map((c) => c.text);
  assert.equal(turns[0], 'wait refuse');
  assert.equal(turns.slice(1).join('\n\n'), 'one\n\ntwo');
  await until(() => started().every((pid) => !alive(pid))); // Windows ends a tree on its own time (taskkill)
});

test('a message that comes as the turn ends becomes the next one', async () => {
  let fn;
  const late = await go('wait', { onTool: ({ inject }) => { fn = inject; inject.fn('last', 'q1'); inject.fn('after', 'q2'); } });
  assert.ok(late.result.ok, JSON.stringify(late.result));
  assert.deepEqual(late.injected, [['q1', 'last'], ['q2', 'after']]);
  assert.deepEqual(sent('turn/start').map((c) => c.text), ['wait', 'after']);
  assert.equal(fn.fn, null);
});

test('Codex gone before it answered: the message is not sent again, nor called delivered', async () => {
  const { result, injected } = await go('wait die', { onTool: ({ inject }) => inject.fn('one', 'q1') });
  assert.ok(!result.ok);
  assert.deepEqual(injected, []); // it stays in the chat's queue
  assert.equal(sent('turn/steer').length, 1);
  assert.deepEqual(sent('turn/start').map((c) => c.text), ['wait die']);
});

test('Stop ends the command and keeps the process for the next message', { timeout: 120_000 }, async () => {
  // the process itself is older than the command, as in a real turn
  process.env.FAKE_HELPER = '1';
  const { result, events } = await stopIt('wait').finally(() => { delete process.env.FAKE_HELPER; });
  assert.equal(result.error.kind, 'aborted');
  assert.deepEqual(events.filter((e) => e.type === 'tool-end').map((e) => e.status), ['stopped']);
  const [, command] = started();
  assert.ok(!alive(command), 'the command is gone when the turn is over');
  const [{ pid }] = warmCodexInfo();
  const next = await go('hello', { vendorSessionId: 'th' });
  assert.equal(next.result.text, 're: hello');
  assert.deepEqual(sent('turn/start').map((c) => c.pid), [pid, pid]);
  assert.equal(sent('thread/resume').length, 0);
});

test('what was there before the commands, like an MCP server, stays with the process', { timeout: 120_000 }, async () => {
  process.env.FAKE_HELPER = '1';
  try {
    await stopIt('wait');
    const [helper, command] = started();
    assert.ok(!alive(command), 'the command is gone');
    assert.ok(alive(helper), 'the helper is still there');
    assert.equal(warmCodexInfo().length, 1);
    closeWarmCodex();
    await until(() => !alive(helper));
  } finally { delete process.env.FAKE_HELPER; }
});

// only Windows gets the list from another program; elsewhere it is there before the time starts to count
test('a process list that takes too long: Codex is ended itself, with its commands', { timeout: 30_000, skip: process.platform !== 'win32' }, async () => {
  const { result } = await stopIt('wait', { keepWarm: { stopMs: 1 } });
  assert.equal(result.error.kind, 'aborted');
  assert.equal(warmCodexInfo().length, 0);
  const [command] = started();
  await until(() => !alive(command) && !alive(sent('turn/start')[0].pid));
});

for (const how of ['leaky', 'old']) {
  test(`a Codex that does not end its commands (${how}) is ended itself, with them`, { timeout: 120_000 }, async () => {
    process.env.FAKE_CLEAN = how;
    try {
      const { result } = await stopIt('wait');
      assert.equal(result.error.kind, 'aborted');
      assert.equal(warmCodexInfo().length, 0);
      const [command] = started();
      await until(() => !alive(command) && !alive(sent('turn/start')[0].pid));
    } finally { delete process.env.FAKE_CLEAN; }
  });
}

for (const how of ['silent', 'slow']) {
  test(`cleaning up that gets no answer in time (${how}) does not hold up Stop: one deadline for all of it`, { timeout: 30_000 }, async () => {
    process.env.FAKE_CLEAN = how;
    try {
      let at;
      const { result } = await go('wait', { keepWarm: { stopMs: 4000 }, onTool: (t) => setTimeout(() => { at = performance.now(); t.stop(); t.stop(); }, 50) });
      const took = performance.now() - at;
      assert.equal(result.error.kind, 'aborted');
      assert.ok(took < 5500, `${Math.round(took)} ms`);
      assert.equal(warmCodexInfo().length, 0);
      await until(() => !alive(started()[0]) && !alive(sent('turn/start')[0].pid));
    } finally { delete process.env.FAKE_CLEAN; }
  });
}

for (const [why, prompt, more] of [
  ['no answer to the interrupt', 'wait deaf', {}], ['an MCP tool runs', 'wait mcp', {}], ['it has agents of its own', 'wait agents', {}],
  ['ACVX quits', 'wait', { reason: new Error('ACVX quits') }], ['keeping processes is off', 'wait', { keepWarm: { max: 0, idleMinutes: 5 } }],
]) {
  test(`Stop ends the whole process when ${why}`, { timeout: 30_000 }, async () => {
    const { result } = await stopIt(prompt, more);
    assert.equal(result.error.kind, 'aborted');
    assert.equal(warmCodexInfo().length, 0);
    await until(() => !alive(sent('turn/start')[0].pid) && started().every((pid) => !pid || !alive(pid)));
    if (!/deaf/.test(prompt)) assert.equal(sent('turn/interrupt').length, 0);
  });
}
