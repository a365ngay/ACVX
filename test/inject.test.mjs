import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { createChat, readChatTranscript } from '../src/chats.mjs';
import { loadConfig } from '../src/config.mjs';
import { sendMessage } from '../src/orchestrator.mjs';
import { addProfile, initAcm } from '../src/profiles.mjs';
import { backgroundTask, closeWarmClaude, runClaudeTurn, warmClaudeInfo } from '../src/runners.mjs';

import { makeSandbox, pidsToEnd, silent } from './helpers.mjs';

makeSandbox();
initAcm({ log: silent });

/*
 * A stand-in for `claude -p --input-format stream-json --replay-user-messages`: it echoes each
 * message it takes in, runs one "tool" (300 ms), takes in what arrived meanwhile after that step,
 * answers, and stays until stdin ends (then exits). A message after the result starts another turn.
 * A prompt with "[bg]" also leaves a background task running for 500 ms: when it ends, claude wakes
 * on its own to report it (another result), as with run_in_background; with "[bg next]" it runs until
 * claude has answered one more message, however long that takes. A prompt with "[slow]" runs
 * its tool for 20 s. An interrupt control_request cuts the running tool at once, ends that turn with
 * an error_during_execution result (as the real CLI does) and claude goes on with what is queued.
 */
const FAKE = `
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const args = process.argv.slice(2);
if (!args.includes('stream-json') || !args.includes('--replay-user-messages')) { console.error('bad args ' + args.join(' ')); process.exit(3); }
const inbox = []; let busy = false; let buf = ''; let cut = null; let answered = 0;
const textOf = (m) => m.message.content.map((c) => c.text).join('');
const asked = new Map();
const ask = (request) => new Promise((r) => { const id = 'r' + asked.size; asked.set(id, r); out({ type: 'control_request', request_id: id, request }); });
const mcp = async (method, params, id = 1) => { const r = (await ask({ subtype: 'mcp_message', server_name: globalThis.init.sdkMcpServers[0], message: { jsonrpc: '2.0', method, ...(params ? { params } : {}), ...(id === null ? {} : { id }) } })).mcp_response; return r.result ?? r.error; };
const step = (tool_name, agent_id) => ask({ subtype: 'hook_callback', callback_id: globalThis.init.hooks.PostToolUse[0].hookCallbackIds[0], input: { tool_name, ...(agent_id ? { agent_id } : {}) } });
const plan = async (id, input, sub = null, shown = true) => {
  const by = sub ? { parent_tool_use_id: sub } : {};
  if (shown) out({ type: 'assistant', ...by, message: { content: [{ type: 'tool_use', id, name: 'mcp__acm_plan__update_plan', input }] } });
  const got = await mcp('tools/call', { name: 'update_plan', arguments: input, _meta: { 'claudecode/toolUseId': id } });
  if (shown) { out({ type: 'user', ...by, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: got.content }] } }); await step('mcp__acm_plan__update_plan', sub); }
  return (got.isError ? '!' : '') + got.content[0].text;
};
async function turn() {
  busy = true;
  const first = inbox.shift();
  if (textOf(first).includes('[helper]')) { // leaves a program running that does not watch its input
    const { spawn } = await import('node:child_process');
    const kid = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true, detached: true }); // Node on Windows would take it along itself
    out({ type: 'assistant', message: { content: [{ type: 'text', text: 'helper ' + kid.pid }] } });
  }
  if (textOf(first).includes('[early]') && !globalThis.early) {
    // a note left from a stopped turn is handled first, with no answer, before your message is taken in
    globalThis.early = true;
    out({ type: 'result', subtype: 'success', is_error: false, result: '', session_id: 'sess-fake' });
    await new Promise((r) => setTimeout(r, 100));
  }
  if (textOf(first).includes('[stale]') && !globalThis.stale) {
    // that note read together with your message: the whole turn taken for the note
    globalThis.stale = true;
    out({ type: 'user', isReplay: true, message: { role: 'user', content: [{ type: 'text', text: textOf(first) }] } });
    out({ type: 'assistant', message: { content: [{ type: 'text', text: 'No response requested.' }] } });
    out({ type: 'result', subtype: 'success', is_error: false, result: 'No response requested.', session_id: 'sess-fake' });
    if (inbox.length) setTimeout(turn, 20); else busy = false; // still busy until then: one turn at a time
    return;
  }
  out({ type: 'user', isReplay: true, message: { role: 'user', content: [{ type: 'text', text: textOf(first) }] } });
  out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'sleep' } }] } });
  if (textOf(first).includes('[list]')) {
    // the checklist's tool, then eight tool steps: acm is asked at each, as the real CLI does, and claude waits for its answer
    const said = []; const notes = [];
    if (globalThis.init) {
      await mcp('initialize', { protocolVersion: '2025-11-25' }); await mcp('notifications/initialized', undefined, null);
      said.push((await mcp('tools/list')).tools.map((t) => t.name).join());
      said.push(await plan('p0', { advance: true })); // before there is a list
      said.push(await plan('p1', { title: 'Hai việc', steps: [{ text: 'A' }, { text: 'B' }] }));
      said.push(await plan('p2', { advance: true }, 'agent1')); // a subagent has the tool too
      for (let i = 1; i <= 8; i++) notes.push(await step('Bash', i <= 2 ? 'agent1' : null)); // the first two are a subagent's
      said.push(await plan('p3', { advance: true }));
    }
    out({ type: 'assistant', message: { content: [{ type: 'text', text: 'notes ' + notes.map((n) => (n?.hookSpecificOutput?.additionalContext ? 'R' : '-')).join('') }, { type: 'text', text: 'said ' + JSON.stringify(said) }] } });
    if (globalThis.init) globalThis.after = () => setTimeout(async () => { globalThis.idle = [await mcp('ping'), await plan('p4', { advance: true }, null, false)]; }, 100); // no turn runs then
  }
  if (textOf(first).includes('[idle]')) out({ type: 'assistant', message: { content: [{ type: 'text', text: 'idle ' + JSON.stringify(globalThis.idle ?? null) }] } });
  const interrupted = await new Promise((r) => { const t = setTimeout(() => r(false), textOf(first).includes('[slow]') ? 20_000 : 300); cut = () => { clearTimeout(t); r(true); }; });
  cut = null;
  if (interrupted) {
    out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true, content: 'The tool use was rejected.' }] } });
    out({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user for tool use]' }] } });
    out({ type: 'result', subtype: 'error_during_execution', is_error: true, session_id: 'sess-fake' });
    if (inbox.length) setTimeout(turn, 20); else busy = false; // still busy until then: one turn at a time
    return;
  }
  out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } });
  const seen = [textOf(first)];
  while (inbox.length) { const m = inbox.shift(); seen.push(textOf(m)); out({ type: 'user', isReplay: true, message: { role: 'user', content: [{ type: 'text', text: textOf(m) }] } }); }
  if (/\\[bg( next)?\\]/.test(seen[0])) {
    out({ type: 'system', subtype: 'background_tasks_changed', tasks: [{ task_id: 'b1', task_type: 'local_bash' }] });
    const mine = answered;
    setTimeout(async () => {
      while (seen[0].includes('[bg next]') && answered < mine + 2) await new Promise((r) => setTimeout(r, 20));
      out({ type: 'system', subtype: 'background_tasks_changed', tasks: [] });
      while (busy) await new Promise((r) => setTimeout(r, 20));
      busy = true;
      out({ type: 'assistant', message: { content: [{ type: 'text', text: 'bg xong' }] } });
      out({ type: 'result', subtype: 'success', is_error: false, result: 'bg xong', session_id: 'sess-fake' });
      busy = false;
      if (inbox.length) turn();
    }, 500);
  }
  if (args.includes('--include-partial-messages')) {
    for (const [parent_tool_use_id, type, text] of [['sub', 'text_delta', 'private'], [null, 'thinking_delta', 'hidden'], [null, 'text_delta', 'saw: ']]) {
      out({ type: 'stream_event', parent_tool_use_id, event: { type: 'content_block_delta', delta: { type, text } } });
    }
  }
  out({ type: 'assistant', message: { content: [{ type: 'text', text: 'saw: ' + seen.join(' + ') }] } });
  out({ type: 'result', subtype: 'success', is_error: false, result: 'saw: ' + seen.join(' + '), session_id: args.includes('--resume') ? args[args.indexOf('--resume')+1] : 'sess-fake' });
  answered += 1;
  busy = false;
  globalThis.after?.(); globalThis.after = null;
  if (inbox.length) turn();
}
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (!l.trim()) continue; const m = JSON.parse(l);
  if (m.type === 'control_response') { asked.get(m.response.request_id)?.(m.response.response); continue; }
  if (m.request?.subtype === 'initialize') globalThis.init = m.request;
  if (m.type === 'control_request') { out({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: { still_queued: [] } } }); if (m.request?.subtype === 'interrupt') cut?.(); continue; }
  inbox.push(m); if (!busy) turn(); } });
process.stdin.on('end', () => { const wait = () => (busy ? setTimeout(wait, 20) : process.exit(0)); wait(); });
`;

function fakeClaude() {
  const dir = mkdtempSync(join(tmpdir(), 'acm-fake-claude-'));
  const script = join(dir, 'fake-claude.mjs');
  writeFileSync(script, `#!/usr/bin/env node\n${FAKE}`);
  if (process.platform === 'win32') {
    // an npm-style shim, as `claude` is installed on Windows
    const shim = join(dir, 'claude.cmd');
    writeFileSync(shim, '@ECHO off\r\n"%dp0%\\fake-claude.mjs" %*\r\n');
    return shim;
  }
  chmodSync(script, 0o755);
  return script;
}

const bin = fakeClaude();
const baseOpts = () => {
  const cfg = loadConfig();
  return {
    cfg: { ...cfg, providers: { ...cfg.providers, claude: { ...cfg.providers.claude, bin } } },
    profile: { name: 'claude-main', provider: 'claude', base: true },
    settings: { extraArgs: [] },
    vendorSessionId: null,
    cwd: process.cwd(),
  };
};

test('claude: a message sent mid-turn cuts the running step and goes in at once, in the same run', async () => {
  const events = [];
  const inject = { fn: null };
  const p = runClaudeTurn({ ...baseOpts(), prompt: 'việc dài [slow]', inject, onEvent: (ev) => events.push(ev) });
  assert.equal(typeof inject.fn, 'function', 'mid-turn messages are possible while it runs');
  while (!events.some((e) => e.type === 'tool')) await new Promise((r) => setTimeout(r, 20));
  const sentAt = Date.now();
  assert.equal(inject.fn('thêm việc', 'q1'), true);
  const res = await p;
  assert.ok(Date.now() - sentAt < 15_000, 'the 20 s step did not run to its end');
  assert.equal(res.ok, true, res.error?.message);
  assert.equal(res.text, 'saw: thêm việc', 'it answered your message');
  const i = events.findIndex((e) => e.type === 'inject');
  assert.deepEqual(events[i], { type: 'inject', id: 'q1', text: 'thêm việc' });
  assert.ok(events.findIndex((e) => e.type === 'text') > i);
  assert.equal(inject.fn, null, 'closed once the turn ended');
});

test('claude: a message with files goes in mid-turn too; the chat shows your text and files, the agent gets their paths', async () => {
  const events = [];
  const inject = { fn: null };
  const p = runClaudeTurn({ ...baseOpts(), prompt: 'việc dài [slow]', inject, onEvent: (ev) => events.push(ev) });
  while (!events.some((e) => e.type === 'tool')) await new Promise((r) => setTimeout(r, 20));
  const files = [{ id: 'f1', name: 'a.png', mime: 'image/png', size: 3, image: true, path: 'C:/x/a.png' }];
  assert.equal(inject.fn('xem ảnh\n\n[acm] tệp: C:/x/a.png', 'q1', { text: 'xem ảnh', attachments: files }), true);
  const res = await p;
  assert.equal(res.ok, true, res.error?.message);
  assert.match(res.text, /C:\/x\/a\.png/, 'the agent got the file path');
  assert.deepEqual(events.find((e) => e.type === 'inject'), { type: 'inject', id: 'q1', text: 'xem ảnh', attachments: files });
});

test('claude: a turn that only answered a note left from a stopped turn sends your message again', async () => {
  const res = await runClaudeTurn({ ...baseOpts(), prompt: 'câu hỏi [stale]', inject: { fn: null }, onEvent: () => {} });
  assert.equal(res.ok, true, res.error?.message);
  assert.match(res.text, /^saw: \(The task notification[^]*câu hỏi \[stale\]$/, 'it answered your message, not "No response requested."');
});

test('claude: the checklist is a tool ACVX answers itself; a subagent cannot move it, and a list left behind is recalled every fifth step', async () => {
  const o = { ...baseOpts(), plan: true, inject: { fn: null } };
  const events = [];
  const res = await runClaudeTurn({ ...o, prompt: 'x [list]', onEvent: (e) => events.push(e) });
  assert.equal(res.ok, true, res.error?.message);
  const said = (word) => events.find((e) => e.type === 'text' && e.text.startsWith(word)).text;
  assert.equal(said('notes '), 'notes ------R-', 'moving the list is not a step of the work');
  assert.deepEqual(JSON.parse(said('said ').slice(5)), [
    'update_plan', '!There is no list in this turn yet: send all its "steps" first.', '0/2 done, now: A',
    '!The checklist belongs to the main agent. Nothing was changed.', '1/2 done, now: B',
  ]);
  const list = (a, b) => ({ type: 'todos', title: 'Hai việc', todos: [{ text: 'A', status: a }, { text: 'B', status: b }] });
  assert.deepEqual(events.filter((e) => e.type === 'todos'), [list('in_progress', 'pending'), list('completed', 'in_progress')]);
  assert.deepEqual(events.filter((e) => e.type === 'tool').map((e) => e.name), ['Bash'], 'the list is not drawn as a step');
  // the process stays for your next message: it is answered then too, and a new turn starts without a list
  await new Promise((r) => setTimeout(r, 400));
  const next = [];
  const again = await runClaudeTurn({ ...o, inject: { fn: null }, vendorSessionId: res.vendorSessionId, prompt: 'y [idle]', onEvent: (e) => next.push(e) });
  assert.equal(again.ok, true, again.error?.message);
  assert.equal(next.find((e) => e.type === 'text' && e.text.startsWith('idle ')).text, 'idle [{},"!No turn is running."]');
  assert.equal(next.some((e) => e.type === 'todos'), false);
  closeWarmClaude();
});

test('claude: no checklist tool where no list is asked for (the checklist off, a team)', async () => {
  const events = [];
  const res = await runClaudeTurn({ ...baseOpts(), prompt: 'x [list] [args]', inject: { fn: null }, onEvent: (e) => events.push(e) });
  assert.equal(res.ok, true, res.error?.message);
  assert.equal(events.find((e) => e.type === 'text' && e.text.startsWith('notes ')).text, 'notes ');
  closeWarmClaude();
});

test('claude: an empty result before your message is taken in does not end the turn', async () => {
  const res = await runClaudeTurn({ ...baseOpts(), prompt: 'câu hỏi [early]', inject: { fn: null }, onEvent: () => {} });
  assert.equal(res.ok, true, res.error?.message);
  assert.equal(res.text, 'saw: câu hỏi [early]');
});

test('claude: messages sent together interrupt once and are read together', async () => {
  const events = [];
  const inject = { fn: null };
  const p = runClaudeTurn({ ...baseOpts(), prompt: 'việc dài [slow]', inject, onEvent: (ev) => events.push(ev) });
  while (!events.some((e) => e.type === 'tool')) await new Promise((r) => setTimeout(r, 20));
  assert.equal(inject.fn('A', 'q1'), true);
  assert.equal(inject.fn('B', 'q2'), true);
  const res = await p;
  assert.equal(res.ok, true, res.error?.message);
  assert.equal(res.text, 'saw: A + B', 'the second did not cut the reply to the first');
  assert.deepEqual(events.filter((e) => e.type === 'inject').map((e) => e.id), ['q1', 'q2']);
});

for (const kind of ['claude', 'glm', 'deepseek']) test(kind + ': previews precede complete text without exposing thinking or subagents', async () => {
  const events = [];
  const opts = baseOpts();
  if (kind !== 'claude') opts.profile = addProfile(opts.cfg, { name: kind, kind, apiKey: 'demo-key' }, { log: silent });
  const res = await runClaudeTurn({ ...opts, prompt: 'hi', onPreview: s => events.push(s),
    onEvent: e => { if (e.type === 'text') events.push(e.text); } });
  assert.deepEqual(events, ['saw: ', 'saw: hi']);
  assert.equal(res.text, 'saw: hi');
});

test('claude: without mid-turn messages the run ends at its result', async () => {
  const inject = { fn: null };
  const res = await runClaudeTurn({ ...baseOpts(), prompt: 'một việc', inject });
  assert.equal(res.ok, true, res.error?.message);
  assert.equal(res.text, 'saw: một việc');
  assert.equal(inject.fn, null);
});

test('claude: while background work runs after the result, a message still goes in', async () => {
  const events = [];
  const inject = { fn: null };
  const p = runClaudeTurn({ ...baseOpts(), prompt: 'deploy [bg next]', inject, onEvent: (ev) => events.push(ev) });
  // claude gave its result but its background task still runs: the turn is not over
  while (!events.some((e) => e.type === 'text')) await new Promise((r) => setTimeout(r, 20));
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(typeof inject.fn, 'function', 'still open after the first result');
  assert.equal(inject.fn('tắt replica nhé', 'q2'), true);
  const res = await p;
  assert.equal(res.ok, true, res.error?.message);
  assert.deepEqual(events.filter((e) => e.type === 'inject'), [{ type: 'inject', id: 'q2', text: 'tắt replica nhé' }]);
  const texts = events.filter((e) => e.type === 'text').map((e) => e.text);
  assert.deepEqual(texts, ['saw: deploy [bg next]', 'saw: tắt replica nhé', 'bg xong'], 'it answered you, then reported the background work');
  assert.equal(inject.fn, null, 'closed once nothing is left');
});

test('claude: background tasks are reported to the chat as they start and end', async () => {
  const events = [];
  const res = await runClaudeTurn({ ...baseOpts(), prompt: 'build [bg]', inject: { fn: null }, onEvent: (ev) => events.push(ev) });
  assert.equal(res.ok, true, res.error?.message);
  const bg = events.filter((e) => e.type === 'background').map((e) => ({ ...e, tasks: e.tasks.map(({ stop, ...t }) => { assert.ok(stop); return t; }) }));
  assert.deepEqual(bg, [
    { type: 'background', tasks: [{ id: 'b1', kind: 'command', label: '' }] },
    { type: 'background', tasks: [] },
  ]);
});

test('claude: a chat turn leaves its process warm and the next message of the session reuses it', async () => {
  closeWarmClaude();
  const opts = () => ({ ...baseOpts(), vendorSessionId: 'sess-fake', inject: { fn: null } });
  const a = await runClaudeTurn({ ...opts(), prompt: 'một' });
  assert.equal(a.ok, true, a.error?.message);
  const [w1] = warmClaudeInfo();
  assert.equal(w1?.sessionId, 'sess-fake', 'parked under the session id claude reported');
  const b = await runClaudeTurn({ ...opts(), prompt: 'hai' });
  assert.equal(b.ok, true, b.error?.message);
  assert.equal(b.text, 'saw: hai', 'the warm process answered only the new message');
  assert.deepEqual(warmClaudeInfo().map((w) => w.pid), [w1.pid], 'same process');
  // started differently (another model): the warm one ends and a new one runs
  const c = await runClaudeTurn({ ...opts(), settings: { extraArgs: [], model: 'other' }, prompt: 'ba' });
  assert.equal(c.ok, true, c.error?.message);
  assert.equal(warmClaudeInfo().length, 1);
  assert.notEqual(warmClaudeInfo()[0].pid, w1.pid);
  closeWarmClaude();
  assert.deepEqual(warmClaudeInfo(), []);
});

test('claude: independent warm chats evict the least recently used session', async t => {
  closeWarmClaude();
  t.after(closeWarmClaude);
  const opts = baseOpts();
  opts.cfg.providers.claude.keepWarm.max = 2;
  const send = vendorSessionId => runClaudeTurn({ ...opts, vendorSessionId, prompt: 'hello', inject: {} });
  await send('one');
  const first = warmClaudeInfo()[0].pid;
  await send('two');
  await send('one');
  await send('three');
  assert.deepEqual(warmClaudeInfo().map(p => p.sessionId), ['one', 'three']);
  assert.equal(warmClaudeInfo()[0].pid, first);
});

test('claude: closing a warm process, or stopping a turn, also ends what it had started', async (t) => {
  closeWarmClaude();
  const kids = [];
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const left = pidsToEnd();
  t.after(() => left.end());
  const gone = async (pid) => { for (const end = Date.now() + 10_000; alive(pid) && Date.now() < end;) await new Promise((r) => setTimeout(r, 30)); return !alive(pid); };
  const seen = (ev) => { const pid = ev.type === 'text' && /^helper (\d+)/.exec(ev.text)?.[1]; if (pid) { kids.push(Number(pid)); left.add(Number(pid)); } return Boolean(pid); };
  const a = await runClaudeTurn({ ...baseOpts(), vendorSessionId: 'sess-fake', prompt: 'x [helper]', inject: { fn: null }, onEvent: seen });
  assert.equal(a.ok, true, a.error?.message);
  assert.ok(alive(kids[0]) && warmClaudeInfo().length === 1);
  // its input must not end first: claude would leave at once, and taskkill would look for a number nobody has, or another process has
  closeWarmClaude();
  assert.ok(await gone(kids[0]), 'the warm process took its helper with it');
  const stop = new AbortController();
  const b = await runClaudeTurn({ ...baseOpts(), prompt: 'x [helper] [slow]', inject: { fn: null }, signal: stop.signal, onEvent: (ev) => { if (seen(ev)) stop.abort(); } });
  assert.equal(b.ok, false);
  assert.ok(await gone(kids[1]), 'a stopped turn too');
});

test('claude: no warm process without a chat turn or with keepWarm.max 0', async () => {
  closeWarmClaude();
  const none = await runClaudeTurn({ ...baseOpts(), vendorSessionId: 'sess-fake', prompt: 'x' });
  assert.equal(none.ok, true, none.error?.message);
  assert.deepEqual(warmClaudeInfo(), [], 'a turn you cannot add to (team agents) exits as before');
  const o = baseOpts();
  o.cfg.providers.claude.keepWarm = { max: 0, idleMinutes: 10 };
  const off = await runClaudeTurn({ ...o, vendorSessionId: 'sess-fake', prompt: 'y', inject: { fn: null } });
  assert.equal(off.ok, true, off.error?.message);
  assert.deepEqual(warmClaudeInfo(), []);
});

test('backgroundTask: keeps an id, a kind and a short label', () => {
  assert.deepEqual(backgroundTask({ task_id: 'x9', task_type: 'local_agent', description: '  review\n the diff ' }), { id: 'x9', kind: 'agent', label: 'review the diff' });
  assert.deepEqual(backgroundTask({ task_id: 'c1', task_type: 'local_bash', command: 'npm run dev' }), { id: 'c1', kind: 'command', label: 'npm run dev' });
  assert.equal(backgroundTask({ task_type: 'other', description: 'x'.repeat(500) }).label.length, 200);
  assert.deepEqual(backgroundTask(null), { id: '', kind: 'task', label: '' });
});

test('history keeps a mid-turn message where the agent took it in', async () => {
  const cfg = loadConfig();
  const chat = createChat(cfg, { cwd: process.cwd() });
  const runTurn = async (opts) => {
    opts.onEvent({ type: 'text', text: 'phần một' });
    opts.onEvent({ type: 'tool', name: 'Bash', detail: 'ls' });
    opts.onEvent({ type: 'inject', id: 'q1', text: 'nhân tiện sửa luôn README' });
    opts.onEvent({ type: 'text', text: 'phần hai' });
    return { ok: true, text: 'phần một\nphần hai', vendorSessionId: 'sess-x' };
  };
  const r = await sendMessage(cfg, chat, 'làm việc A', { runTurn });
  assert.equal(r.ok, true);
  const t = readChatTranscript(cfg, chat.id);
  assert.deepEqual(t.map((e) => [e.role, e.text, Boolean(e.injected)]), [
    ['user', 'làm việc A', false],
    ['assistant', 'phần một', false],
    ['user', 'nhân tiện sửa luôn README', true],
    ['assistant', 'phần hai', false],
  ]);
  assert.equal(t[1].flow.some((f) => f.k === 'tool'), true, 'steps stay with their part');
  assert.equal(chat.vendors.claude?.synced ?? Object.values(chat.vendors)[0].synced, 4);
});

test('a mid-turn message goes with the request when the turn moves to another account', async () => {
  const cfg = loadConfig();
  const chat = createChat(cfg, { cwd: process.cwd() });
  const prompts = [];
  let n = 0;
  const runTurn = async (opts) => {
    prompts.push(opts.prompt);
    if (n++ === 0) {
      opts.onEvent({ type: 'inject', id: 'q1', text: 'thêm B' });
      return { ok: false, text: '', error: { kind: 'quota', message: 'usage limit', resetAt: Date.now() + 3_600_000 } };
    }
    return { ok: true, text: 'xong', vendorSessionId: 'sess-y' };
  };
  const r = await sendMessage(cfg, chat, 'việc A', { runTurn });
  assert.equal(r.ok, true, r.error?.message);
  assert.match(prompts[1], /việc A\n\nthêm B/);
});
