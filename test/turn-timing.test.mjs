/* Where the time of a turn goes: measured on this machine, without anything of yours in it. */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { addProfile, initAcm } from '../src/profiles.mjs';
import { saveConfig } from '../src/config.mjs';
import { closeWarmCodex } from '../src/codex-server.mjs';
import { claudeGlobalConfigFile } from '../src/paths.mjs';
import { closeWarmClaude, runTurn } from '../src/runners.mjs';
import { createTiming, saveTiming, timingsFile, timingStats, withTiming } from '../src/turn-timing.mjs';
import { createAcmServer } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
const cfg = initAcm({ log: silent });
const script = join(root, 'fake-claude.mjs');
writeFileSync(script, `#!/usr/bin/env node
import { createInterface } from 'node:readline';
const out = (o) => console.log(JSON.stringify(o));
import { appendFileSync } from 'node:fs';
const id = process.argv[process.argv.findIndex((a) => a === '--session-id' || a === '--resume') + 1];
appendFileSync(new URL('started.jsonl', import.meta.url), JSON.stringify({ pid: process.pid, argv: process.argv.slice(2) }) + '\\n'); // every start, and with what
out({ type: 'system', subtype: 'init', session_id: id });
for await (const line of createInterface({ input: process.stdin })) {
  if (JSON.parse(line).type !== 'user') continue; // a control request is not a message
  if (line.includes('slow answer')) await new Promise((ok) => setTimeout(ok, 600));
  out({ ...JSON.parse(line), isReplay: true });
  out({ type: 'assistant', message: { content: [{ type: 'text', text: 'secret answer' }] } });
  out({ type: 'result', subtype: 'success', session_id: id, result: 'secret answer' });
}
`, { mode: 0o755 });
const bin = process.platform === 'win32' ? join(root, 'claude.cmd') : script;
if (bin !== script) writeFileSync(bin, '@ECHO off\r\n"%dp0%\\fake-claude.mjs" %*\r\n');
Object.assign(cfg.providers.claude, { bin, keepWarm: { max: 1, idleMinutes: 5 } });
const profile = addProfile(cfg, { name: 'c2', kind: 'claude' }, { log: silent });
after(() => { closeWarmClaude(); closeWarmCodex(); });

const rows = () => readFileSync(timingsFile(), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

test('the parts add up, and what is missing stays empty', () => {
  let clock = 0;
  const t = createTiming(() => clock);
  clock = 40; t.call('claude');
  clock = 540; t.mark('ready');
  clock = 1540; t.mark('first');
  clock = 1600; t.mark('first'); t.mark('ready');
  clock = 3000;
  t.warm('expired');
  t.warm('hit'); // the same turn going on: how it began counts
  assert.deepEqual(t.result({ ok: true, painted: 1565 }), { provider: 'claude', ok: true, outcome: 'ok', warm: 'expired', prepare: 40, start: 500, wait: 1000, show: 25, total: 3000 });
  t.mark('over');
  clock = 9000;
  assert.equal(t.result({ ok: true }).total, 3000);
  assert.equal(t.result({ ok: true }).show, null);
  t.call('codex');
  assert.deepEqual(t.result({ ok: true }), { provider: 'codex', tries: 2, ok: true, outcome: 'ok', total: 3000 }, 'went on with another account: no parts');
  assert.equal(createTiming().result({ ok: true }), null, 'no CLI ran');
});

test('a real run: why it had a kept process or not', async () => {
  const turn = async (vendorSessionId, extraArgs = []) => {
    const timing = createTiming();
    const r = await withTiming(timing, () => runTurn({ cfg, profile, settings: { extraArgs }, prompt: 'secret prompt', cwd: root, inject: {}, vendorSessionId, onEvent() {}, onPreview() {} }));
    assert.ok(r.ok, JSON.stringify(r));
    return { id: r.vendorSessionId, ...timing.result({ ok: r.ok }) };
  };
  const first = await turn(null);
  assert.equal(first.warm, 'new');
  for (const part of ['prepare', 'start', 'wait', 'total']) assert.ok(Number.isInteger(first[part]), part);
  const again = await turn(first.id);
  assert.equal(again.warm, 'hit');
  assert.ok(again.start < 50, `${again.start} ms`);
  // desktop control turned on in Settings meanwhile: claude starts that server by itself, so the kept process lacks it
  const file = claudeGlobalConfigFile(profile);
  const json = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const desktop = { type: 'stdio', command: process.execPath, args: [fileURLToPath(new URL('../src/desktop-mcp.mjs', import.meta.url))], env: {} };
  writeFileSync(file, JSON.stringify({ ...json, mcpServers: { ...json.mcpServers, desktop } }));
  assert.equal((await turn(first.id)).warm, 'changed', 'the next message gets the new tools');
  assert.equal((await turn(first.id)).warm, 'hit', 'and the one after it a kept process again');
  assert.equal((await turn(first.id, ['--x'])).warm, 'changed');
  const other = await turn(null); // one is kept: the older goes
  assert.equal((await turn(first.id, ['--x'])).warm, 'limit');
  assert.equal((await turn(other.id)).warm, 'limit');
  closeWarmClaude();
  assert.equal((await turn(other.id)).warm, 'ended');
  assert.equal((await turn('00000000-0000-4000-8000-000000000000')).warm, 'none');
});

test('review 2: MCP servers added, removed and changed between two messages of a kept claude: a new process for the next message, the same session, nothing more allowed, and the message being answered is left alone', async () => {
  closeWarmClaude();
  const log = join(root, 'started.jsonl');
  const starts = () => readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const turn = async (vendorSessionId, prompt = 'secret prompt') => {
    const timing = createTiming();
    const r = await withTiming(timing, () => runTurn({ cfg, profile, settings: { permissionMode: 'plan', extraArgs: [] }, prompt, cwd: root, inject: {}, vendorSessionId, onEvent() {}, onPreview() {} }));
    assert.ok(r.ok, JSON.stringify(r));
    return { id: r.vendorSessionId, warm: timing.result({ ok: r.ok }).warm };
  };
  const file = claudeGlobalConfigFile(profile);
  const read = () => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return {}; } };
  const servers = (mcpServers) => writeFileSync(file, JSON.stringify({ ...read(), mcpServers }));
  const jira = { type: 'stdio', command: 'uvx', args: ['jira', '--a'], env: { K: 'v', L: 'w' } };
  servers({});
  const first = await turn(null);
  const count = starts().length;
  assert.deepEqual([(await turn(first.id)).warm, starts().length], ['hit', count], 'nothing changed: the kept process');
  // what must be the same for every process of this chat, whatever its servers: the session and what it may do
  const held = (argv) => [argv[argv.indexOf('--resume') + 1], argv[argv.indexOf('--permission-mode') + 1], argv.includes('--dangerously-skip-permissions')];
  const steps = [
    ['a server is added', () => servers({ jira }), 'changed'],
    ['the same settings written in another order: no new process', () => servers({ jira: { env: { L: 'w', K: 'v' }, args: ['jira', '--a'], command: 'uvx', type: 'stdio' } }), 'hit'],
    ['what claude writes at every run: no new process', () => writeFileSync(file, JSON.stringify({ ...read(), numStartups: 99 })), 'hit'],
    ['its arguments in another order are another command', () => servers({ jira: { ...jira, args: ['--a', 'jira'] } }), 'changed'],
    ['it is turned off in this folder', () => writeFileSync(file, JSON.stringify({ ...read(), projects: { [root.replace(/\\/g, '/')]: { disabledMcpServers: ['jira'] } } })), 'changed'],
    ['it is removed', () => servers({}), 'changed'],
    ['the file cannot be read: a new process rather than servers nobody can tell are wanted', () => writeFileSync(file, '{"mcpServers":'), 'changed'],
    ['and stays so: nothing new to tell', () => {}, 'hit'],
    ['it can be read again', () => writeFileSync(file, JSON.stringify({ mcpServers: {} })), 'changed'],
  ];
  for (const [what, change, want] of steps) {
    const before = starts().length;
    change();
    const r = await turn(first.id);
    assert.deepEqual([r.warm, r.id, starts().length - before], [want, first.id, want === 'hit' ? 0 : 1], what);
    if (want !== 'hit') assert.deepEqual(held(starts().at(-1).argv), [first.id, 'plan', false], `${what}: the same session goes on, and it may do no more than before`);
  }
  // changed while a message is being answered: that one ends as it began; the next one has the new process
  const before = starts().length;
  const slow = turn(first.id, 'slow answer');
  await new Promise((ok) => setTimeout(ok, 150));
  servers({ jira });
  assert.deepEqual([(await slow).warm, starts().length - before], ['hit', 0], 'the running message was not ended');
  assert.deepEqual([(await turn(first.id)).warm, starts().length - before], ['changed', 1]);
  closeWarmClaude();
});

test('p50, p95 and the share of kept processes; old lines go away', () => {
  const now = Date.now();
  saveTiming({ provider: 'codex', ok: true, total: 1 }, { now: now - 40 * 86_400_000 });
  for (let i = 1; i <= 100; i += 1) saveTiming({ provider: 'codex', ok: i !== 100, warm: i <= 80 ? 'hit' : i <= 90 ? 'expired' : 'new', prepare: i, start: null, total: i * 10 }, { now });
  saveTiming(null);
  const [codex] = timingStats({ now }).providers;
  assert.deepEqual(codex, { provider: 'codex', turns: 100, skipped: { failed: 1, stopped: 0, switched: 0, unpainted: 99 }, before: 100, stop: null, parts: { prepare: { n: 99, p50: 50, p95: 95 }, start: null, wait: null, show: null, total: { n: 99, p50: 500, p95: 950 } }, warm: { hits: 80, could: 90, cold: { expired: 10, new: 10 } } });
  assert.equal(rows().length, 100);
  writeFileSync(timingsFile(), 'not json\n{"at":"x"}\n');
  assert.deepEqual(timingStats({ now }).providers, []);
});

test('a chat turn is kept with its time on screen, and nothing that tells what it was', async () => {
  writeFileSync(timingsFile(), '');
  saveConfig(cfg);
  const cwd = mkdtempSync(join(root, 'my-secret-project-'));
  const { server } = createAcmServer({ spawnLogin() {}, ensure: async (_, b) => b });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const token = /name="acm-token" content="([^"]+)"/.exec(await (await fetch(base)).text())[1];
    const call = async (path, body) => fetch(`${base}/api/${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-acm-token': token }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const chat = await (await call('chats', { cwd, profile: 'c2' })).json();
    const sent = await call(`chats/${chat.id}/send`, { text: 'secret prompt' });
    await sent.text();
    assert.equal((await call(`chats/${chat.id}/painted`, { ms: 5, turn: 'another' })).status, 200);
    assert.equal((await call(`chats/${chat.id}/painted`, { ms: 60_000, turn: sent.headers.get('x-acm-turn') })).status, 200);
    assert.equal((await call(`chats/${chat.id}/painted`, { ms: 'x' })).status, 400);
    const [row] = rows();
    assert.equal(rows().length, 1);
    assert.deepEqual(Object.keys(row).sort(), ['at', 'ok', 'outcome', 'prepare', 'provider', 'show', 'start', 'total', 'wait', 'warm']);
    assert.ok(row.show > 0);
    assert.doesNotMatch(readFileSync(timingsFile(), 'utf8'), /secret|c2/);
    assert.equal((await (await call('timings?days=7')).json()).providers[0].turns, 1);
  } finally { server.closeAllConnections(); server.close(); }
});

test('each time goes to its own turn: two close together, a late page, another account, Stop, a team', async () => {
  writeFileSync(timingsFile(), '');
  const CANARY = 'CANARY-7f3a';
  const cwd = mkdtempSync(join(root, `${CANARY}-`));
  const json = (o) => `\`\`\`json\n${JSON.stringify(o)}\n\`\`\``;
  let gate = null;
  let spent = false;
  const { turnTiming } = await import('../src/turn-timing.mjs');
  const fake = async ({ prompt, profile: p, signal, onEvent }) => {
    const timing = turnTiming();
    timing.call(p.provider);
    const done = (text) => { timing.mark('ready'); timing.mark('first'); onEvent?.({ type: 'text', text }); return { ok: true, text, vendorSessionId: 's' }; };
    if (prompt.includes('agent LẬP KẾ HOẠCH')) return done(json({ summary: CANARY, tasks: [{ id: 't1', title: CANARY, role: 'coder', detail: 'x' }] }));
    if (prompt.includes('agent REVIEW')) return done(json({ ok: false, summary: CANARY, fixes: [] }));
    if (/hết quota CANARY/.test(prompt) && !spent) { spent = true; return { ok: false, text: '', error: { kind: 'quota', message: CANARY, resetAt: Date.now() + 1000 } }; }
    if (/chờ/.test(prompt)) { gate?.(); await new Promise((ok) => signal.addEventListener('abort', ok, { once: true })); return { ok: false, text: '', error: { kind: 'aborted', message: CANARY } }; }
    return done(CANARY);
  };
  const { server, token } = createAcmServer({ token: 't', runTurn: fake, spawnLogin() {}, ensure: async (_, b) => b });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const call = (path, body, method = body ? 'POST' : 'GET') => fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, { method, headers: { 'content-type': 'application/json', 'x-acm-token': token }, ...(body ? { body: JSON.stringify(body) } : {}) });
  try {
    const chat = await (await call('chats', { cwd, profile: 'c2' })).json();
    const send = async (text) => { const r = await call(`chats/${chat.id}/send`, { text: `${text} ${CANARY}` }); return { turn: r.headers.get('x-acm-turn'), over: r.text() }; };
    // the server waits 3 s for a page's word, from before it records the files: on a busy computer that is over too soon
    const { setTimeout: soon } = globalThis;
    globalThis.setTimeout = (fn, ms, ...more) => soon(fn, ms === 3000 ? 120_000 : ms, ...more);
    try {
      const a = await send('một'); await a.over;
      const b = await send('hai'); await b.over;
      // the first page is late: its word comes after the second turn's
      await call(`chats/${chat.id}/painted`, { ms: 70_000, turn: b.turn });
      await call(`chats/${chat.id}/painted`, { ms: 30_000, turn: a.turn });
    } finally { globalThis.setTimeout = soon; }
    assert.deepEqual(rows().map((r) => Math.round(r.show / 10_000)), [7, 3], 'each its own, in the order they came');
    const waiting = new Promise((ok) => { gate = ok; });
    const c = await send('chờ'); await waiting;
    await call(`chats/${chat.id}/abort`, {}); await c.over;
    await (await send('hết quota')).over;
    await (await send('/team')).over;
    await new Promise((ok) => setTimeout(ok, 3200)); // nobody says they were seen
    const kept = rows().slice(2);
    assert.deepEqual(kept.map((r) => [r.outcome, r.tries ?? 1, Boolean(r.team), Number.isFinite(r.stop)]).sort(), [['failed', 1, true, false], ['ok', 2, false, false], ['stopped', 1, false, true]]);
    for (const hint of ['shown', 'shown', 'tab', 'edited', 'dismissed']) assert.equal((await call('timings', { hint })).status, 200);
    assert.equal((await call('timings', { hint: CANARY })).status, 400);
    const st = await (await call('timings')).json();
    assert.deepEqual(st.counts, { 'hint-shown': 2, 'hint-tab': 1, 'hint-edited': 1, 'hint-dismissed': 1 });
    assert.deepEqual(st.team, { turns: 1, passed: 0, failed: 1, unverified: 0, stopped: 0 });
    const n = st.providers.reduce((x, p) => x + p.turns, 0);
    const counted = st.providers.reduce((x, p) => x + (p.parts.total?.n ?? 0) + p.skipped.failed + p.skipped.stopped + p.skipped.switched, 0);
    assert.deepEqual([n, counted], [4, 4], 'every turn is counted or left out for a reason');
    assert.doesNotMatch(readFileSync(timingsFile(), 'utf8'), /CANARY|c2|sonnet|127\.0/);

    await call('timings', { measure: false });
    const before = rows().length;
    await (await send('ba')).over; await call('timings', { hint: 'shown' });
    await new Promise((ok) => setTimeout(ok, 3200));
    assert.equal(rows().length, before, 'switched off');
    assert.equal((await (await call('timings')).json()).on, false);
    assert.equal((await call('timings', null, 'DELETE')).status, 200);
    assert.throws(rows, /ENOENT/);
  } finally { server.closeAllConnections(); server.close(); }
});
