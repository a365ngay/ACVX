/* A chat with an Android emulator: what its agents are given, for a turn of that chat only, and what the page can do. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { branchChat, loadChat, readChatTranscript } from '../src/chats.mjs';
import { saveConfig } from '../src/config.mjs';
import { stripAcmNotes } from '../src/history/parse.mjs';
import { listMobiles, pidOf } from '../src/mobile/android.mjs';
import { mobileIssueNote, mobileNote } from '../src/orchestrator.mjs';
import { addProfile, initAcm } from '../src/profiles.mjs';
import { closeWarmClaude, runCodexTurn, runGeminiTurn } from '../src/runners.mjs';
import { READS } from '../src/step-ledger.mjs';
import { lacks } from '../src/suggest.mjs';
import { toolIcon } from '../src/web/public/icons.js';
import { createAcmServer } from '../src/web/server.mjs';

import { fakeAndroid, node, screen } from './fake-android.mjs';
import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
const cfg = initAcm({ log: silent });
const fake = fakeAndroid(root);
Object.assign(process.env, fake.env);
const until = async (ok, ms = 8000) => { for (const end = performance.now() + ms; performance.now() < end;) { const v = await ok(); if (v) return v; await new Promise((r) => setTimeout(r, 20)); } return assert.fail(`timeout: ${ok}`); };
const cli = (name, text) => {
  const file = join(root, `${name}.mjs`);
  writeFileSync(file, `#!/usr/bin/env node\n${text}`);
  if (process.platform !== 'win32') { chmodSync(file, 0o755); return file; }
  writeFileSync(join(root, `${name}.cmd`), `@ECHO off\r\n"%dp0%\\${name}.mjs" %*\r\n`);
  return join(root, `${name}.cmd`);
};

/* claude that uses the Android server it was given: each line `tap {"n":1}` of a message is a call of it. What it was
 * told and what came back is its answer. It keeps the server between messages, as the real one does. */
const claude = cli('fake-claude', `
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const args = process.argv.slice(2);
const id = args[Math.max(args.indexOf('--resume'), args.indexOf('--session-id')) + 1];
const at = args.indexOf('--mcp-config');
const mine = at < 0 ? null : JSON.parse(readFileSync(args[at + 1], 'utf8')).mcpServers.acm_mobile;
const waiting = new Map(); let n = 0; let child = null;
const rpc = (method, params) => new Promise((ok) => { waiting.set(++n, ok); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\\n'); });
if (mine) {
  child = spawn(mine.command, mine.args, { stdio: ['pipe', 'pipe', 'inherit'] });
  createInterface({ input: child.stdout }).on('line', (l) => { const m = JSON.parse(l); waiting.get(m.id)?.(m.result ?? m.error); });
}
for await (const line of createInterface({ input: process.stdin })) {
  const m = JSON.parse(line);
  if (m.type !== 'user') continue;
  out({ type: 'user', isReplay: true, message: m.message });
  const text = m.message.content.map((c) => c.text ?? '').join('\\n');
  if (text.includes('TRƯỚC HẾT quyết định')) { // it plans for a team that may not be needed
    out({ type: 'assistant', message: { content: [{ type: 'text', text: '{"simple":true}' }] } });
    out({ type: 'result', subtype: 'success', is_error: false, result: '{"simple":true}', session_id: id });
    continue;
  }
  const did = [];
  for (const [, name, input] of mine ? text.matchAll(/^(\\w+) (\\{.*\\})$/gm) : []) {
    const use = 'toolu_' + process.pid + '_' + n;
    out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: use, name: 'mcp__acm_mobile__' + name, input: JSON.parse(input) }] } });
    const r = await rpc('tools/call', { name, arguments: JSON.parse(input) });
    out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: use, is_error: Boolean(r.isError), content: r.content }] } });
    did.push((r.isError ? 'NO: ' : '') + r.content[0].text);
  }
  const result = JSON.stringify({ pid: process.pid, token: mine?.args.at(-1) ?? null, url: mine?.args.at(-2), allowed: args.find((a) => a.startsWith('--allowedTools=')) ?? null, note: /\\[acm\\] Android for this chat:.*/.exec(text)?.[0] ?? null, did });
  out({ type: 'assistant', message: { content: [{ type: 'text', text: result }] } });
  out({ type: 'result', subtype: 'success', is_error: false, result, session_id: id });
}
child?.stdin.end();
`);

/* codex, which a team gives its work to: says it is done */
const codex = cli('fake-coder', `
process.stdin.resume();
for (const e of [{ type: 'thread.started', thread_id: '01900000-0000-7000-8000-000000000001' }, { type: 'item.completed', item: { id: '1', type: 'agent_message', text: 'xong' } }, { type: 'turn.completed', usage: {} }]) console.log(JSON.stringify(e));
process.stdin.on('end', () => process.exit());
`);

const login = (label) => screen(node([0, 0, 720, 1280], {}, node([40, 200, 680, 280], { as: 'Button', text: label, is: 'clickable' })));
const p = fake.add('my_phone', { name: 'Máy của tôi', xml: login('Vào') });
const { server, token, stopAll } = createAcmServer({ token: 'test-token', spawnLogin: () => {}, ensure: async (_, b) => b, mobileProc: fake.proc });
let base;
before(async () => {
  Object.assign(cfg.providers.claude, { bin: claude, keepWarm: { max: 3, idleMinutes: 5 } });
  cfg.providers.codex.bin = codex;
  saveConfig(cfg);
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { closeWarmClaude(); server.closeAllConnections(); server.close(); fake.end(); });
const call = (method, path, body, headers = { 'x-acm-token': token }) => fetch(base + path, { method, headers: { ...headers, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
const json = async (...a) => (await call(...a)).json();
const newChat = async (more = {}) => {
  const cwd = join(root, `project-${Math.random().toString(36).slice(2)}`);
  mkdirSync(cwd);
  const { id } = await json('POST', '/api/chats', { cwd });
  await call('PATCH', `/api/chats/${id}`, { profile: 'claude-main', mobile: p.id, ...more });
  return id;
};
/** Sends a message; `card(event)` answers each question. -> { events, said } */
async function say(id, text, card = () => assert.fail('nobody should be asked')) {
  const events = [];
  let buf = '';
  for await (const chunk of (await call('POST', `/api/chats/${id}/send`, { text })).body) {
    buf += Buffer.from(chunk).toString();
    for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
      const line = buf.slice(0, i).replace(/^data: /, '').trim();
      if (!line.startsWith('{')) continue;
      const e = JSON.parse(line);
      events.push(e);
      const answer = e.type === 'approval' ? await card(e) : null; // null: it has answered itself
      if (answer) assert.ok((await call('POST', `/api/chats/${id}/approval`, { id: e.id, ...answer })).ok);
    }
  }
  const last = readChatTranscript(cfg, id).filter((m) => m.role === 'assistant').at(-1)?.text;
  try { return { events, said: JSON.parse(last) }; } catch { return assert.fail(`${last}\n${JSON.stringify(events).slice(-900)}`); }
}
/** Presses Allow twice at once, as an impatient click does. */
async function twice(id, card) {
  const press = () => call('POST', `/api/chats/${id}/approval`, { id: card.id, allow: true });
  return (await Promise.all([press(), press(), press()])).map((r) => r.status).sort();
}
const agentCall = (tok, tool, args = {}) => call('POST', '/api/mobile', { tool, args }, { 'x-acm-mobile-token': tok });

test('a turn opens the emulator, the agent uses it, you are asked before each step until you allow them all', { timeout: 40_000 }, async () => {
  const id = await newChat();
  assert.equal(loadChat(cfg, id).mobile, p.id);
  p.onDo = (cmd) => { if (cmd === 'input tap 360 240') p.xml = login('Xin chào'); };
  const cards = [];
  const a = await say(id, 'mở ứng dụng\nelements {}\ntap {"n":1}', (e) => { cards.push(e); return { allow: true }; });
  assert.deepEqual(a.events.filter((e) => e.type === 'status' && /Máy của tôi/.test(e.text)).map((e) => e.text), ['Đang mở Máy của tôi…', 'Đã mở Máy của tôi']);
  assert.deepEqual(a.said.did, ['App: com.demo\n[1] "Vào"', 'App: com.demo\n[1] "Xin chào"']);
  assert.match(a.said.note, /the emulator "Máy của tôi" is running.*acm_mobile/);
  assert.equal(a.said.allowed, '--allowedTools=mcp__acm_mobile,mcp__acm_plan__update_plan', 'claude asks nothing itself: ACVX does');
  assert.deepEqual(cards.map((c) => [c.tool, c.detail, c.rule]), [['mcp__acm_mobile__tap', 'tap "Vào" · com.demo', 'mcp:acm_mobile']]);
  // what you sent is kept as you wrote it, the steps are in the chat
  const kept = readChatTranscript(cfg, id);
  assert.equal(kept.find((m) => m.role === 'user').text, 'mở ứng dụng\nelements {}\ntap {"n":1}');
  assert.match(JSON.stringify(kept), /mcp__acm_mobile__tap/);

  // between turns the token opens nothing, and is worth nothing on the page's own addresses
  assert.equal(a.said.url, `${base}/api/mobile`);
  assert.equal((await agentCall(a.said.token, 'elements')).status, 401);
  assert.equal((await call('GET', '/api/mobiles', undefined, { 'x-acm-mobile-token': a.said.token })).status, 401);

  // refused, then allowed for the whole chat: no more cards, also in the next turn, in the same warm process
  let answer = { allow: false };
  const b = await say(id, 'key {"key":"back"}\nkey {"key":"home"}\nkey {"key":"back"}', () => { const now = answer; answer = { allow: true, always: true }; return now; });
  assert.deepEqual(b.said.did.map((s) => s.startsWith('NO: ')), [true, false, false]);
  assert.equal(b.events.filter((e) => e.type === 'approval').length, 2);
  assert.ok(!b.events.some((e) => e.type === 'status' && /mở/.test(e.text) && /Máy của tôi/.test(e.text)), 'it was open');
  assert.deepEqual(loadChat(cfg, id).allowRules, ['mcp:acm_mobile']);
  const c = await say(id, 'key {"key":"back"}');
  assert.deepEqual([c.said.pid, c.said.token, c.said.did.length], [a.said.pid, a.said.token, 1]);

  // the chat without it: no tools, no word about it
  assert.ok((await call('PATCH', `/api/chats/${id}`, { mobile: null })).ok);
  assert.equal(loadChat(cfg, id).mobile, undefined);
  const d = await say(id, 'chào');
  assert.deepEqual([d.said.token, d.said.note, d.said.allowed], [null, null, '--allowedTools=mcp__acm_plan__update_plan']);
});

test('A04-04: Allow pressed several times does the step once', { timeout: 30_000 }, async () => {
  const id = await newChat();
  Object.assign(p, { onDo: null, xml: login('Mua') });
  await say(id, 'elements {}');
  p.did = [];
  let presses = null;
  const { said, events } = await say(id, 'tap {"label":"Mua"}', async (e) => { presses = await twice(id, e); return null; });
  assert.deepEqual([presses, p.did.filter((c) => c.startsWith('input tap'))], [[200, 404, 404], ['input tap 360 240']]);
  assert.deepEqual([said.did, events.filter((e) => e.type === 'approval').length], [['App: com.demo\n[1] "Mua"'], 1]);
});

test('the modes: full access asks nobody, planning cannot act', { timeout: 30_000 }, async () => {
  const id = await newChat({ permission: 'full' });
  assert.equal((await say(id, 'key {"key":"back"}')).said.did[0].startsWith('App: com.demo'), true);
  await call('PATCH', `/api/chats/${id}`, { permission: 'plan' });
  const { said } = await say(id, 'elements {}\nkey {"key":"back"}');
  assert.match(said.did[0], /^App: com\.demo/);
  assert.match(said.did[1], /^NO: This chat is in plan mode/);
});

test('an emulator that does not open: the turn goes on without it, you and the agent are told why', { timeout: 30_000 }, async () => {
  const bad = fake.add('bad', { refuses: 'FATAL        | No space left' });
  const id = await newChat({ mobile: bad.id });
  const { said, events } = await say(id, 'chào');
  assert.ok(events.some((e) => e.type === 'warn' && e.text === 'Không mở được bad: No space left. Lượt này chạy không có Android.'), JSON.stringify(events));
  assert.equal(said.token, null);
  assert.match(said.note, /there are no tools for it this turn \(No space left\)/);
  // one that is no longer on the computer cannot be chosen
  await call('PATCH', `/api/chats/${id}`, { mobile: 'avd:gone' });
  assert.equal(loadChat(cfg, id).mobile, undefined);
  // a branch works with the same emulator
  assert.equal(branchChat(cfg, loadChat(cfg, await newChat()), 0).mobile, p.id);
});

test('a team cannot use it: it is opened only when one agent does the work', { timeout: 90_000 }, async () => {
  const small = fake.add('small', { xml: login('Xem') });
  const id = await newChat({ mobile: small.id, team: { mode: 'auto' } });
  const { said, events } = await say(id, 'elements {}');
  const at = (text) => events.findIndex((e) => e.text === text);
  assert.ok(at('Việc nhỏ: một agent làm') > 0 && at('Đang mở small…') > at('Việc nhỏ: một agent làm'), JSON.stringify(events.map((e) => e.text)));
  assert.ok(!events.some((e) => e.type === 'warn'), 'it was no team after all');
  assert.deepEqual(said.did, ['App: com.demo\n[1] "Xem"']);

  const unused = fake.add('unused');
  await call('PATCH', `/api/chats/${id}`, { mobile: unused.id });
  const log = await (await call('POST', `/api/chats/${id}/send`, { text: '/team chào' })).text();
  assert.match(log, /Các agent trong nhóm chưa dùng được Android của chat này/);
  assert.equal(pidOf(listMobiles()[unused.id]), null);
});

test('the page: the list, the screen, your own touches, open and close', { timeout: 30_000 }, async () => {
  assert.equal((await call('GET', '/api/mobiles', undefined, {})).status, 401);
  assert.deepEqual((await json('GET', '/api/mobiles')).mobiles.map((m) => [m.id, m.name, m.running]), [['avd:bad', 'bad', false], [p.id, 'Máy của tôi', true], ['avd:small', 'small', true], ['avd:unused', 'unused', false]]);
  const at = `/api/mobiles/${encodeURIComponent(p.id)}`;
  const shot = await json('GET', `${at}/shot?long=900`);
  assert.deepEqual([shot.running, shot.w, shot.h, Buffer.from(shot.png, 'base64').toString('latin1', 1, 4)], [true, 720, 1280, 'PNG']);
  assert.equal((await json('GET', `${at}/shot?long=900&was=${shot.hash}`)).png, undefined);
  p.did = [];
  assert.ok((await call('POST', `${at}/act`, { action: 'key', key: 'home' })).ok);
  assert.deepEqual(p.did, ['input keyevent 3']);
  assert.deepEqual([(await call('POST', `${at}/act`, { action: 'x' })).status, (await call('POST', '/api/mobiles/avd%3Anope/open')).status], [400, 400]);
  assert.ok((await call('POST', `${at}/close`)).ok);
  assert.deepEqual(await json('GET', `${at}/shot`), { running: false, starting: false });
  assert.deepEqual(await json('POST', `${at}/open`), { already: false });
});

test('ACVX quits: the emulators it opened go too; for an update they stay for the ACVX after it', { timeout: 20_000 }, async () => {
  const mine = () => pidOf(listMobiles()[p.id]);
  assert.ok(mine());
  await stopAll(1000, { forUpdate: true });
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(mine());
  await stopAll(1000);
  await until(() => !mine());
});

/* ---------- what the other CLIs are given ---------- */

const mobile = { name: 'x', mcpName: 'acm_mobile', mcp: { command: 'node.exe', args: ['C:\\a b\\mobile-mcp.mjs', 'http://127.0.0.1:1/api/mobile', 'tok'] } };

test('Codex gets it for this run alone, and lets ACVX do the asking', async () => {
  const bin = cli('fake-codex', `
const emit = (o) => console.log(JSON.stringify(o));
emit({ type: 'thread.started', thread_id: 't' });
emit({ type: 'item.completed', item: { type: 'agent_message', text: JSON.stringify(process.argv.slice(2)) } });
emit({ type: 'turn.completed' });
`);
  const r = await runCodexTurn({ cfg: { providers: { codex: { bin } } }, profile: { provider: 'codex', home: root }, settings: { extraArgs: [] }, prompt: 'x', cwd: root, onEvent: () => {}, mobile });
  assert.ok(r.ok, JSON.stringify(r));
  const given = JSON.parse(r.text).filter((a) => a.startsWith('mcp_servers.'));
  assert.deepEqual(given, ['mcp_servers.acm_mobile.command="node.exe"', `mcp_servers.acm_mobile.args=${JSON.stringify(mobile.mcp.args)}`,
    'mcp_servers.acm_mobile.default_tools_approval_mode="approve"', 'mcp_servers.acm_mobile.tool_timeout_sec=1860']);
});

test('Gemini gets the browser and Android side by side, each only while its turns run', async () => {
  const profile = addProfile(cfg, { name: 'g', kind: 'gemini', apiKey: 'demo-key' }, { log: silent });
  const file = join(profile.home, 'settings.json');
  const before = JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), mcpServers: { mine: { command: 'x' } } });
  writeFileSync(file, before);
  cfg.providers.gemini.bin = cli('fake-gemini', `
import { readFileSync } from 'node:fs';
readFileSync(0);
const emit = (o) => console.log(JSON.stringify(o));
emit({ type: 'init', session_id: process.argv.at(-1) });
emit({ type: 'message', role: 'assistant', content: JSON.stringify({ servers: JSON.parse(readFileSync(${JSON.stringify(file)}, 'utf8')).mcpServers, browser: process.env.ACVX_GEMINI_BROWSER ?? null, mobile: process.env.ACVX_GEMINI_MOBILE ?? null }) });
emit({ type: 'result', status: 'success', stats: {} });
`);
  const turn = async (more) => {
    const warns = [];
    const r = await runGeminiTurn({ cfg, profile, settings: { extraArgs: [], permissionMode: 'auto_edit' }, cwd: root, prompt: 'go', onEvent: (e) => { if (e.type === 'warn') warns.push(e.text); }, ...more });
    assert.ok(r.ok, JSON.stringify(r));
    return { ...JSON.parse(r.text), warns };
  };
  const browser = { mcpName: 'acm_browser', approvalRelay: true, mcp: { command: 'b', args: [] } };
  const both = await turn({ browser, mobile });
  assert.deepEqual(Object.keys(both.servers).sort(), ['acm_browser', 'acm_mobile', 'mine']);
  const { command, args, ...rest } = both.servers.acm_mobile;
  assert.match(args[0], /[\\/]src[\\/]mobile-mcp\.mjs$/);
  assert.deepEqual([command, args.length, rest], [process.execPath, 1, { env: { ACVX_GEMINI_MOBILE: '${ACVX_GEMINI_MOBILE:-}' }, trust: true, timeout: 1_860_000 }]);
  assert.deepEqual([JSON.parse(both.mobile), JSON.parse(both.browser), both.warns], [[mobile.mcp.command, ...mobile.mcp.args], ['b'], []]);
  assert.ok(!JSON.stringify(both.servers).includes('tok'), 'nothing of the chat is in the settings');
  assert.equal(readFileSync(file, 'utf8'), before, 'byte for byte');
  assert.deepEqual(Object.keys((await turn({ mobile })).servers), ['mine', 'acm_mobile']);

  const plan = await turn({ mobile, settings: { extraArgs: [], permissionMode: 'plan' } });
  assert.deepEqual([Object.keys(plan.servers), plan.mobile], [['mine'], null]);
  assert.match(plan.warns[0], /không dùng được Android ở chế độ lập kế hoạch/);
  // a server of yours with that name stays, one ACVX left behind when it was cut off goes
  const own = JSON.stringify({ ...JSON.parse(before), mcpServers: { acm_mobile: { command: 'mine' } } });
  writeFileSync(file, own);
  const taken = await turn({ mobile });
  assert.deepEqual([taken.servers.acm_mobile, taken.mobile], [{ command: 'mine' }, null]);
  assert.match(taken.warns[0], /"acm_mobile".*không có Android/);
  assert.equal(readFileSync(file, 'utf8'), own);
  writeFileSync(file, JSON.stringify({ ...JSON.parse(before), mcpServers: { mine: { command: 'x' }, acm_mobile: { command: '/old/node', args: ['/old/src/mobile-mcp.mjs'], ...rest } } }));
  assert.equal((await turn({ mobile })).servers.acm_mobile.command, process.execPath);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), JSON.parse(before));
});

test('what ACVX tells the agent about it is not part of your message', () => {
  for (const note of [mobileNote({ name: 'A "b"', mcpName: 'acm_mobile', adb: 'C:\\adb.exe', serial: 'emulator-5554' }), mobileIssueNote({ name: 'A', reason: 'x\ny' })]) {
    assert.equal(stripAcmNotes(`mở trang chủ\n\n${note}`), 'mở trang chủ', note);
  }
});

test('a step on it is shown and judged alike, however the CLI writes its name', () => {
  for (const name of [(t) => `mcp__acm_mobile__${t}`, (t) => `acm_mobile.${t}`, (t) => `mcp_acm_mobile_${t}`]) {
    assert.deepEqual(toolIcon(name('open_app')), { icon: 'phone', label: 'Android · open_app' });
    assert.deepEqual([READS.test(name('elements')), READS.test(name('wait_for')), READS.test(name('tap'))], [true, true, false], 'after a cut only a look may be repeated');
  }
  // the platforms that can be given no tools: the chat is told before it moves there
  const chat = { mobile: p.id };
  assert.deepEqual(['claude', 'codex', 'gemini', 'agy', 'zcli'].map((provider) => lacks(cfg, chat, { provider })), [[], [], [], ['mobile'], ['mobile']]);
  assert.deepEqual(lacks(cfg, {}, { provider: 'agy' }), []);
});

/* ---------- the agent's side of it ---------- */

test('its server: the tools, one call at a time or several, a turn that is over, an ACVX that is gone', { timeout: 20_000 }, async () => {
  const file = fileURLToPath(new URL('../src/mobile-mcp.mjs', import.meta.url));
  const asked = [];
  const cut = [];
  const acvx = createServer(async (req, res) => {
    let b = '';
    for await (const c of req) b += c;
    const body = JSON.parse(b);
    asked.push([req.method, req.url, req.headers['x-acm-mobile-token'], body]);
    if (body.args.label === 'wait') { res.on('close', () => cut.push(true)); return; }
    if (body.args.label === 'over') { res.statusCode = 401; res.end('{"error":"This turn is over."}'); return; }
    if (body.args.label === 'odd') { res.end('<html>'); return; }
    res.end(JSON.stringify({ content: [{ type: 'text', text: body.tool }] }));
  });
  await new Promise((r) => acvx.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${acvx.address().port}/api/mobile`;
  const start = (args, env = {}) => {
    const child = spawn(process.execPath, [file, ...args], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'inherit'] });
    const waiting = new Map();
    let n = 0;
    createInterface({ input: child.stdout }).on('line', (l) => { const m = JSON.parse(l); waiting.get(m.id)?.(m); });
    const send = (m) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
    return { child, send, rpc: (method, params) => new Promise((ok) => { n += 1; waiting.set(n, ok); send({ id: n, method, params }); }), last: () => n };
  };
  const a = start([url, 'tok']);
  const tap = (label, of = a) => of.rpc('tools/call', { name: 'tap', arguments: { label } });
  try {
    assert.deepEqual((await a.rpc('initialize', { protocolVersion: '2025-06-18' })).result.protocolVersion, '2025-06-18');
    a.send({ method: 'notifications/initialized' });
    const { tools } = (await a.rpc('tools/list')).result;
    assert.deepEqual(tools.map((t) => t.name), ['elements', 'screenshot', 'tap', 'type', 'scroll', 'drag', 'key', 'open_app', 'wait_for']);
    assert.deepEqual((await a.rpc('ping')).result, {});
    assert.equal((await a.rpc('resources/list')).error.code, -32601);
    const held = tap('wait');
    const requestId = a.last();
    assert.deepEqual((await tap('x')).result.content[0].text, 'tap');
    assert.deepEqual(asked.at(-1), ['POST', '/api/mobile', 'tok', { tool: 'tap', args: { label: 'x' } }]);
    a.send({ method: 'notifications/cancelled', params: { requestId } });
    assert.equal((await held).result.isError, true);
    await until(() => cut.length);
    const over = (await tap('over')).result;
    assert.deepEqual([over.isError, over.content[0].text], [true, 'This turn is over.']);
    assert.match((await tap('odd')).result.content[0].text, /ACVX answered with 200/);
    acvx.closeAllConnections(); acvx.close();
    assert.match((await tap('x')).result.content[0].text, /ACVX does not answer/);
  } finally { a.child.kill(); acvx.closeAllConnections(); acvx.close(); }

  // Gemini CLI: the command line comes in the environment; without it there is nothing to use
  const g = start([], { ACVX_GEMINI_MOBILE: JSON.stringify(['node', file, url, 'tok']) });
  const none = start([], { ACVX_GEMINI_MOBILE: '' });
  try {
    assert.equal((await g.rpc('tools/list')).result.tools.length, 9);
    assert.deepEqual((await none.rpc('tools/list')).result.tools, []);
    assert.equal((await tap('x', none)).result.isError, true);
  } finally { g.child.kill(); none.child.kill(); }
});
