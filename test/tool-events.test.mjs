/* Every agent reports its steps the same way: one start, one end with the same id, none left running. */
import assert from 'node:assert/strict';
import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { createChat, loadChat, readChatTranscript } from '../src/chats.mjs';
import { closeWarmCodex } from '../src/codex-server.mjs';
import { recordFlow, sendMessage } from '../src/orchestrator.mjs';
import { addProfile, initAcm } from '../src/profiles.mjs';
import { runTurn } from '../src/runners.mjs';
import { toolTracker } from '../src/tool-events.mjs';
import { createTurnLog } from '../src/web/turn-log.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const root = makeSandbox().root;
const cfg = initAcm({ log: silent });
const gemini = addProfile(cfg, { name: 'gemini-test', kind: 'gemini', apiKey: 'demo-key' }, { log: silent }); // it needs a key
after(closeWarmCodex);

/* A CLI that says what the test tells it to, then ends, or keeps running when the last line is "hang". */
const fake = join(root, 'fake.mjs');
writeFileSync(fake, `#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const lines = JSON.parse(readFileSync(${JSON.stringify(join(root, 'says.json'))}, 'utf8'));
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const say = async () => {
  for (const l of lines) {
    if (l === 'hang') { setInterval(() => {}, 1000); return; }
    if (l.wait) await new Promise((ok) => setTimeout(ok, l.wait)); else out(l);
  }
  if (process.argv[2] !== 'app-server') process.exit(0);
};
if (process.argv[2] !== 'app-server') await say();
else for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params: p } = JSON.parse(line);
  if (method === 'initialize') out({ id, result: {} });
  if (method === 'thread/start') out({ id, result: { thread: { id: 'th', path: ${JSON.stringify(fake)} }, cwd: p.cwd, approvalPolicy: p.approvalPolicy, sandbox: { type: 'readOnly' } } });
  if (method === 'turn/start') { out({ id, result: { turn: { id: 'tu' } } }); say(); }
}
`);
chmodSync(fake, 0o755);
const bin = process.platform === 'win32' ? join(root, 'fake.cmd') : fake;
if (bin !== fake) writeFileSync(bin, '@ECHO off\r\n"%dp0%\\fake.mjs" %*\r\n');

const claude = (content, type = 'assistant') => ({ type, message: { role: type, content: [content] } });
const agy = (u) => ({ event: 'step_update', step_update: { step_type: 'tool', tool_name: 'run', ...u } });
const zcli = (p) => ({ type: 'tool.updated', sessionId: 's', payload: { toolName: 'Bash', ...p } });
const server = (method, item) => ({ method, params: { threadId: 'th', turnId: 'tu', item: { type: 'commandExecution', command: 'npm  test', ...item } } });
// for each agent: a step that works, one that fails, one it never reports on, then the end of its turn
const AGENTS = {
  claude: {
    ok: [claude({ type: 'tool_use', id: 'a', name: 'Bash', input: { command: 'npm test' } }), { wait: 400 }, claude({ type: 'tool_result', tool_use_id: 'a', content: 'ok' }, 'user')],
    bad: [claude({ type: 'tool_use', id: 'b', name: 'Bash', input: { command: 'x' } }), claude({ type: 'tool_result', tool_use_id: 'b', is_error: true, content: [{ type: 'text', text: 'Exit code 3\nno' }] }, 'user')], exit: 3,
    open: [claude({ type: 'tool_use', id: 'c', name: 'Read', input: {} })],
    end: [{ type: 'result', subtype: 'success', is_error: false, result: 'ok', session_id: 's' }],
  },
  codex: {
    ok: [{ type: 'item.started', item: { id: 'i0', type: 'command_execution', command: 'npm test', status: 'in_progress' } }, { wait: 400 }, { type: 'item.completed', item: { id: 'i0', type: 'command_execution', command: 'npm test', exit_code: 0, status: 'completed' } }],
    bad: [{ type: 'item.started', item: { id: 'i1', type: 'command_execution', command: 'x' } }, { type: 'item.completed', item: { id: 'i1', type: 'command_execution', command: 'x', exit_code: 3, status: 'failed' } }], exit: 3,
    open: [{ type: 'item.started', item: { id: 'i2', type: 'mcp_tool_call', server: 's', tool: 't' } }],
    end: [{ type: 'item.completed', item: { id: 'i3', type: 'agent_message', text: 'ok' } }, { type: 'turn.completed' }],
  },
  'codex app-server': {
    ok: [server('item/started', { id: 'i0', status: 'inProgress' }), server('item/completed', { id: 'i0', status: 'completed', exitCode: 0, durationMs: 60 })],
    bad: [server('item/started', { id: 'i1', status: 'inProgress' }), server('item/completed', { id: 'i1', status: 'failed', exitCode: 3, durationMs: 5 })], exit: 3,
    open: [server('item/started', { id: 'i2' })],
    end: [{ method: 'turn/completed', params: { threadId: 'th', turn: { id: 'tu', status: 'completed' } } }],
  },
  gemini: {
    ok: [{ type: 'tool_use', tool_name: 'run', tool_id: 'a', parameters: {} }, { wait: 400 }, { type: 'tool_result', tool_id: 'a', status: 'success' }],
    bad: [{ type: 'tool_use', tool_name: 'run', tool_id: 'b', parameters: {} }, { type: 'tool_result', tool_id: 'b', status: 'error' }],
    open: [{ type: 'tool_use', tool_name: 'run', tool_id: 'c', parameters: {} }],
    end: [{ type: 'result', status: 'success' }],
  },
  agy: {
    ok: [agy({ step_index: 1, state: 'ACTIVE' }), agy({ step_index: 1, state: 'ACTIVE' }), { wait: 400 }, agy({ step_index: 1, state: 'DONE' })],
    bad: [agy({ state: 'ACTIVE' }), agy({ state: 'ERROR' })], // an older one, without numbers
    open: [agy({ step_index: 3, state: 'ACTIVE' })],
    end: [{ event: 'result', result: { status: 'SUCCESS', response: 'ok' } }],
  },
  zcli: {
    ok: [zcli({ kind: 'scheduled', toolCallId: 'a', input: {} }), zcli({ kind: 'started', toolCallId: 'a' }), zcli({ kind: 'result', toolCallId: 'a', result: {}, duration: 60 })],
    bad: [zcli({ kind: 'started', toolCallId: 'b' }), zcli({ kind: 'error', toolCallId: 'b', error: { type: 'x', message: 'no' } })],
    open: [zcli({ kind: 'scheduled', toolCallId: 'c' })],
    end: [{ type: 'result', sessionId: 's', response: 'ok' }],
  },
};

async function run(agent, says, { stopAtTool = false, approval } = {}) {
  const provider = agent.split(' ')[0];
  const app = agent.includes('app-server');
  writeFileSync(join(root, 'says.json'), JSON.stringify(says));
  const events = [];
  const stop = new AbortController();
  const result = await runTurn({
    cfg: { ...cfg, providers: { ...cfg.providers, [provider]: { ...cfg.providers[provider], bin, appServer: app } } },
    profile: provider === 'gemini' ? gemini : { name: 'x', provider, home: root }, settings: { extraArgs: [], sandbox: 'read-only' }, cwd: root, prompt: 'x',
    vendorSessionId: null, signal: stop.signal, approval, ...(app ? { inject: {} } : {}),
    onEvent: (e) => { events.push(e); if (stopAtTool && e.type === 'tool') stop.abort(); },
  });
  return { result, steps: events.filter((e) => e.type === 'tool'), ends: events.filter((e) => e.type === 'tool-end') };
}

for (const [agent, a] of Object.entries(AGENTS)) {
  test(`${agent}: each step ends once, with its result, time and exit code`, async () => {
    const { result, steps, ends } = await run(agent, [...a.ok, ...a.bad, ...a.open, ...a.end]);
    assert.ok(result.ok, JSON.stringify(result));
    assert.equal(new Set(steps.map((s) => s.id)).size, 3);
    assert.deepEqual(ends.map((e) => e.id), steps.map((s) => s.id));
    assert.deepEqual(ends.map((e) => e.status), ['ok', 'error', 'unknown']);
    assert.ok(ends[0].ms >= 40 && ends[0].ms < 5000, `${ends[0].ms} ms`);
    assert.equal(ends[1].exit, a.exit);
  });

  test(`${agent}: Stop, or a CLI that dies, ends the step that runs`, async () => {
    const stopped = await run(agent, [...a.open, 'hang'], { stopAtTool: true });
    assert.ok(!stopped.result.ok);
    assert.deepEqual(stopped.ends.map((e) => [e.id, e.status]), [[stopped.steps[0].id, 'stopped']]);
    if (agent.includes('app-server')) return; // it answers only while it lives
    const died = await run(agent, a.open);
    assert.ok(!died.result.ok);
    assert.deepEqual(died.ends.map((e) => e.status), ['stopped']);
    assert.notEqual(died.ends[0].id, stopped.ends[0].id, 'ids of different runs never meet');
  });
}

test('a file change Codex reports only when done is a step with no time; a refused command says so', async () => {
  const { steps, ends } = await run('codex', [
    { type: 'item.completed', item: { id: 'f', type: 'file_change', changes: [{ path: 'a.js' }, { path: 'b.js' }], status: 'completed' } },
    { type: 'item.completed', item: { id: 'r', type: 'command_execution', command: 'rm x', status: 'declined' } }, ...AGENTS.codex.end]);
  assert.deepEqual(steps.map((s) => s.detail), ['a.js, b.js', 'rm x']);
  assert.deepEqual(ends.map(({ status, ms }) => [status, ms]), [['ok', undefined], ['refused', undefined]]);
});

test('claude: a step you refused is not one that failed', async () => {
  const { ends } = await run('claude', [...AGENTS.claude.bad, ...AGENTS.claude.end], { approval: { denied: new Set(['b']) } });
  assert.deepEqual(ends.map((e) => e.status), ['refused']);
});

test('an end nobody started, or a second one, is not passed on', () => {
  const got = [];
  const tools = toolTracker((e) => got.push(e));
  tools.end('never');
  tools.start('a', { name: 'x' }); tools.start('a', { name: 'x' });
  tools.end('a'); tools.end('a', { status: 'error' }); tools.end('a', { step: { name: 'x' } }); tools.finish();
  assert.deepEqual(got.map((e) => e.type), ['tool', 'tool-end']);
});

test('how each step went is saved with the reply, also across a message you added; older steps stay as they were', async () => {
  const chat = createChat(cfg, { cwd: root, title: 't' });
  await sendMessage(cfg, loadChat(cfg, chat.id), 'x', { runTurn: async ({ onEvent }) => {
    onEvent({ type: 'tool', id: '1', name: 'Bash', detail: 'a' });
    onEvent({ type: 'tool', id: '2', name: 'Bash', detail: 'b' });
    onEvent({ type: 'tool-end', id: '2', status: 'error', ms: 1200, exit: 2 });
    onEvent({ type: 'inject', id: 'q', text: 'thêm' });
    onEvent({ type: 'tool', name: 'Read', detail: 'old' }); // no id: from before this contract
    onEvent({ type: 'tool-end', id: '1', status: 'ok', ms: 30 });
    onEvent({ type: 'tool-end', id: 'other', status: 'ok' });
    return { ok: true, text: 'ok', vendorSessionId: 's' };
  } });
  const flows = readChatTranscript(cfg, chat.id).filter((e) => e.role === 'assistant').map((e) => e.flow);
  assert.deepEqual(flows, [
    [{ k: 'tool', name: 'Bash', detail: 'a', ms: 30 }, { k: 'tool', name: 'Bash', detail: 'b', status: 'error', ms: 1200, exit: 2 }],
    [{ k: 'tool', name: 'Read', detail: 'old' }],
  ]);
  const full = recordFlow(); // no room for more steps: those that are there still end
  for (let i = 0; i < 500; i += 1) full.add({ type: 'tool', id: `n${i}`, name: 'x' });
  assert.ok(full.end({ id: 'n399', status: 'stopped' }));
  assert.equal(full.entry(1).flow.at(-1).status, 'stopped');
});

test('a condensed log counts a step once', () => {
  const log = createTurnLog([], 8);
  for (let i = 0; i < 6; i += 1) { log.add({ type: 'tool', id: String(i), name: 'x' }); log.add({ type: 'tool-end', id: String(i), status: 'ok' }); }
  const replay = log.replay();
  const left = replay.filter((e) => e.type === 'tool').length;
  assert.equal(replay.find((e) => e.type === 'trimmed').count, 6 - left);
});
