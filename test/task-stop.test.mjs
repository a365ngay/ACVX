import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { createChat } from '../src/chats.mjs';
import { closeWarmCodex } from '../src/codex-server.mjs';
import { loadConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { closeWarmClaude, runTurn } from '../src/runners.mjs';
import { stopDesk, stopTask } from '../src/task-stop.mjs';
import { createAcmServer } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
initAcm({ log: silent });
const root = mkdtempSync(join(tmpdir(), 'acm-task-stop-'));
after(async () => { closeWarmClaude(); closeWarmCodex(); await new Promise((r) => setTimeout(r, 300)); try { rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* still held by a process that is ending */ } });

function cli(name, code) {
  const file = join(root, `${name}.mjs`);
  writeFileSync(file, `#!/usr/bin/env node\nimport { createInterface } from 'node:readline';\nconst out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');\n${code}`);
  chmodSync(file, 0o755);
  if (process.platform !== 'win32') return file;
  writeFileSync(join(root, `${name}.cmd`), `@ECHO off\r\n"%dp0%\\${name}.mjs" %*\r\n`);
  return join(root, `${name}.cmd`);
}

// as the real CLI (2.1.336) does it: a step that takes a while is announced as a task; stopping it fails the step
const claude = cli('claude', `
let step = 0;
for await (const line of createInterface({ input: process.stdin })) {
  const m = JSON.parse(line);
  if (m.type === 'user') {
    out({ ...m, isReplay: true });
    out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'long' } }] } });
    out({ type: 'system', subtype: 'task_started', task_id: 'a', tool_use_id: 't1', is_backgrounded: false });
    continue;
  }
  const { request_id, request: { subtype, task_id } } = m;
  if (subtype !== 'stop_task') continue;
  if (task_id === 'a' && step++ === 0) { out({ type: 'control_response', response: { subtype: 'error', request_id, error: 'busy' } }); continue; }
  out({ type: 'control_response', response: { subtype: 'success', request_id, response: {} } });
  if (task_id === 'a') {
    out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true, content: 'Exit code 137' }] } });
    out({ type: 'system', subtype: 'background_tasks_changed', tasks: [{ task_id: 'b', task_type: 'local_bash', description: 'watch' }] });
  } else {
    out({ type: 'system', subtype: 'background_tasks_changed', tasks: [] });
    out({ type: 'assistant', message: { content: [{ type: 'text', text: 'went on' }] } });
    out({ type: 'result', subtype: 'success', is_error: false, result: 'went on', session_id: 's' });
  }
}
process.exit(0);
`);

const codex = cli('codex', `
import { writeFileSync } from 'node:fs';
const path = ${JSON.stringify(join(root, 'history'))}; writeFileSync(path, 'x');
const note = (method, p) => out({ method, params: { threadId: 'th', turnId: 'tu', ...p } });
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params: p } = JSON.parse(line);
  if (method === 'initialize') out({ id, result: {} });
  if (method === 'thread/start') out({ id, result: { thread: { id: 'th', path }, cwd: p.cwd, approvalPolicy: p.approvalPolicy, sandbox: { type: 'workspaceWrite' } } });
  if (method === 'turn/start') {
    out({ id, result: { turn: { id: 'tu' } } }); note('turn/started', { turn: { id: 'tu' } });
    note('item/started', { item: { type: 'commandExecution', id: 'x', command: 'long', processId: '7' } });
  }
  if (method === 'thread/backgroundTerminals/terminate') {
    out({ id, result: { terminated: p.processId === '7' } });
    note('item/completed', { item: { type: 'commandExecution', id: 'x', command: 'long', status: 'failed', exitCode: -1, aggregatedOutput: 'half' } });
    note('item/completed', { item: { type: 'agentMessage', id: 'm', text: 'went on' } });
    out({ method: 'turn/completed', params: { threadId: 'th', turn: { id: 'tu', status: 'completed' } } });
  }
}
`);

const opts = (provider, bin, onEvent) => {
  const cfg = loadConfig();
  return { cfg: { ...cfg, providers: { ...cfg.providers, [provider]: { ...cfg.providers[provider], bin, appServer: true, keepWarm: { max: 0 } } } }, profile: { name: `${provider}-main`, provider, base: true },
    settings: { extraArgs: [], sandbox: 'workspace-write' }, prompt: 'go', vendorSessionId: null, cwd: root, inject: { fn: null }, onEvent };
};
const until = async (f) => { for (let i = 0; i < 400; i += 1) { const x = f(); if (x) return x; await new Promise((r) => setTimeout(r, 20)); } return assert.fail(`timeout: ${f}`); };

test('claude: one step, then a background task, stopped on their own; the turn goes on', async () => {
  const events = [];
  const turn = runTurn(opts('claude', claude, (e) => events.push(e)));
  const { id, stop } = await until(() => events.find((e) => e.type === 'tool-stop'));
  assert.equal(id, events.find((e) => e.type === 'tool').id);
  assert.equal(await stopTask(stop), false, 'claude said no');
  assert.equal(await stopTask(stop), true);
  const bg = (await until(() => events.find((e) => e.type === 'background'))).tasks[0];
  assert.equal(events.find((e) => e.type === 'tool-end').status, 'stopped', 'by you, not a failure');
  assert.equal(await stopTask(bg.stop), true);
  const res = await turn;
  assert.equal(res.ok, true, res.error?.message);
  assert.equal(res.text, 'went on');
  assert.equal(await stopTask(stop), false, 'nothing to stop once the turn is over');
});

test('codex: one command stopped on its own; the turn goes on', async () => {
  const events = [];
  const turn = runTurn(opts('codex', codex, (e) => events.push(e)));
  const { stop } = await until(() => events.find((e) => e.type === 'tool-stop'));
  assert.equal(await stopTask(stop), true);
  const res = await turn;
  assert.equal(res.ok, true, res.error?.message);
  const ends = events.filter((e) => e.type === 'tool-end');
  assert.deepEqual(ends.map((e) => [e.status, e.output]), [['stopped', 'half']]);
});

test('server: only a task of this chat that runs now can be stopped', async () => {
  const desk = stopDesk();
  let stopped = 0;
  let over;
  const gate = new Promise((r) => { over = r; });
  const { server, token } = createAcmServer({ token: 't', ensure: async (_, b) => b, runTurn: async (o) => {
    o.onEvent({ type: 'tool', id: '1', name: 'Bash', detail: 'x' });
    o.onEvent({ type: 'tool-stop', id: '1', stop: desk.offer('x', async () => { stopped += 1; return true; }) });
    await gate;
    return { ok: true, text: 'ok', vendorSessionId: 's' };
  } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const post = (path, body) => new Promise((ok, no) => {
    const req = request({ host: '127.0.0.1', port: server.address().port, method: 'POST', path, headers: { 'x-acm-token': token, 'content-type': 'application/json' } }, (res) => { let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => ok({ status: res.statusCode, text: d })); });
    req.on('error', no);
    req.end(JSON.stringify(body));
  });
  try {
    const cfg = loadConfig();
    const [a, b] = [createChat(cfg, { cwd: root }), createChat(cfg, { cwd: root })];
    const sent = post(`/api/chats/${a.id}/send`, { text: 'go' });
    const stop = desk.offer('x', async () => { stopped += 1; return true; });
    let r;
    for (let i = 0; i < 200; i += 1) { r = await post(`/api/chats/${a.id}/task-stop`, { stop }); if (r.status === 200) break; await new Promise((x) => setTimeout(x, 20)); }
    assert.deepEqual([r.status, JSON.parse(r.text), stopped], [200, { ok: true }, 1]);
    assert.equal((await post(`/api/chats/${b.id}/task-stop`, { stop })).status, 404, 'of another chat');
    assert.equal((await post(`/api/chats/${a.id}/task-stop`, { stop: 'nope' })).status, 404);
    over();
    await sent;
    assert.equal(stopped, 1);
  } finally { over(); desk.end(); server.close(); server.closeAllConnections?.(); }
});
