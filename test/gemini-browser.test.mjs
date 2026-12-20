/* Gemini CLI gets the chat's browser from the account's settings, only while turns with a browser run. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { addProfile, initAcm } from '../src/profiles.mjs';
import { runGeminiTurn } from '../src/runners.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
const cfg = initAcm({ log: silent });
const profile = addProfile(cfg, { name: 'g', kind: 'gemini', apiKey: 'demo-key' }, { log: silent });
const file = join(profile.home, 'settings.json');
const script = join(root, 'fake-gemini.mjs');
// says what it was given; waits for the file named by the prompt, if any
writeFileSync(script, `#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const wait = readFileSync(0, 'utf8').trim();
const emit = (o) => console.log(JSON.stringify(o));
emit({ type: 'init', session_id: process.argv.at(-1) });
const settings = JSON.parse(readFileSync(${JSON.stringify(file)}, 'utf8'));
if (wait.startsWith('wait:')) { writeFileSync(wait.slice(5) + '.up', ''); while (!existsSync(wait.slice(5))) await new Promise((r) => setTimeout(r, 20)); }
emit({ type: 'message', role: 'assistant', content: JSON.stringify({ server: settings.mcpServers?.acm_browser ?? null, env: process.env.ACVX_GEMINI_BROWSER ?? null }) });
emit({ type: 'result', status: 'success', stats: {} });
`, { mode: 0o755 });
const bin = process.platform === 'win32' ? join(root, 'gemini.cmd') : script;
if (bin !== script) writeFileSync(bin, '@ECHO off\r\n"%dp0%\\fake-gemini.mjs" %*\r\n');
cfg.providers.gemini.bin = bin;

const relay = (n) => ({ mcpName: 'acm_browser', approvalRelay: true, mcp: { command: 'demo', args: [`--wsEndpoint=secret-${n}`] } });
const turn = async ({ browser = relay(1), prompt = 'go', permissionMode = 'auto_edit' } = {}) => {
  const warns = [];
  const r = await runGeminiTurn({ cfg, profile, settings: { extraArgs: [], permissionMode }, cwd: root, prompt, browser, onEvent: (e) => { if (e.type === 'warn') warns.push(e.text); } });
  assert.ok(r.ok, JSON.stringify(r));
  return { ...JSON.parse(r.text), warns };
};
const until = async (ok) => { for (let i = 0; i < 500 && !ok(); i += 1) await new Promise((r) => setTimeout(r, 20)); assert.ok(ok()); };
const read = () => readFileSync(file, 'utf8');
const pristine = () => { const s = JSON.parse(read()); writeFileSync(file, JSON.stringify({ ...s, mcpServers: { mine: { command: 'x' } } })); return read(); };

test('the browser is there for the turn, its address only in the environment, and the settings come back as they were', async () => {
  const before = pristine();
  const seen = await turn();
  assert.match(seen.server.args[0], /gemini-browser\.mjs$/);
  assert.ok(!JSON.stringify(seen.server).includes('secret'));
  assert.deepEqual(JSON.parse(seen.env), ['demo', '--wsEndpoint=secret-1']);
  assert.deepEqual(seen.warns, []);
  assert.equal(read(), before);
  assert.deepEqual(await turn({ browser: null }), { server: null, env: null, warns: [] });
});

test('two chats on one account: each its own browser, the first to end leaves the other its entry', async () => {
  const before = pristine();
  const gate = join(root, 'gate');
  const long = turn({ browser: relay(2), prompt: `wait:${gate}` });
  await until(() => existsSync(`${gate}.up`));
  assert.match((await turn()).env, /secret-1/);
  assert.ok(JSON.parse(read()).mcpServers.acm_browser);
  writeFileSync(file, JSON.stringify({ ...JSON.parse(read()), theme: 'changed meanwhile' }));
  writeFileSync(gate, '');
  assert.match((await long).env, /secret-2/);
  assert.deepEqual(JSON.parse(read()), { ...JSON.parse(before), theme: 'changed meanwhile' });
});

test('an entry left over when ACVX was cut off goes away', async () => {
  const before = JSON.parse(pristine());
  // what an ACVX before this one, in another folder, had written
  const old = { command: 'C:/old/node.exe', args: ['C:/old/acvx/src/gemini-browser.mjs'], env: { ACVX_GEMINI_BROWSER: '${ACVX_GEMINI_BROWSER:-}' }, trust: true, timeout: 1_860_000 };
  writeFileSync(file, JSON.stringify({ ...before, mcpServers: { ...before.mcpServers, acm_browser: old } }));
  assert.notEqual((await turn()).server.command, old.command);
  assert.deepEqual(JSON.parse(read()), before);
});

test('a server of yours with the same name is never replaced: no browser, and the chat says why', async () => {
  const before = JSON.parse(pristine());
  const ours = { command: 'n', args: ['/x/gemini-browser.mjs'], env: { ACVX_GEMINI_BROWSER: '${ACVX_GEMINI_BROWSER:-}' }, trust: true, timeout: 1_860_000 };
  for (const mine of [{ command: 'old' }, { ...ours, trust: false }, { ...ours, extra: 1 }, { httpUrl: 'http://x' }]) {
    const text = JSON.stringify({ ...before, mcpServers: { ...before.mcpServers, acm_browser: mine } });
    writeFileSync(file, text);
    const seen = await turn();
    assert.deepEqual(seen.server, mine);
    assert.equal(seen.env, null);
    assert.match(seen.warns[0], /acm_browser/);
    assert.equal(read(), text, 'byte for byte');
  }
  pristine();
});

test('an entry you change while a turn runs stays yours when it ends', async () => {
  pristine();
  const gate = join(root, 'gate-edit');
  const long = turn({ prompt: `wait:${gate}` });
  await until(() => existsSync(`${gate}.up`));
  const now = JSON.parse(read());
  const edited = { ...now, theme: 'x', mcpServers: { ...now.mcpServers, acm_browser: { command: 'my-own' } } };
  writeFileSync(file, JSON.stringify(edited));
  writeFileSync(gate, '');
  await long;
  assert.deepEqual(JSON.parse(read()), edited);
  pristine();
});

test('another ACVX still using the entry keeps it; one that was cut off does not', async () => {
  const before = pristine();
  const gate = join(root, 'gate-two');
  const other = spawn(process.execPath, ['--input-type=module', '-e', `
    import { runGeminiTurn } from ${JSON.stringify(new URL('../src/runners.mjs', import.meta.url).href)};
    await runGeminiTurn(${JSON.stringify({ cfg, profile, settings: { extraArgs: [], permissionMode: 'auto_edit' }, cwd: root, prompt: `wait:${gate}`, browser: relay(3) })});
  `], { stdio: ['ignore', 'ignore', 'inherit'] });
  const ended = new Promise((ok) => other.on('exit', ok));
  try {
    await until(() => existsSync(`${gate}.up`));
    assert.match((await turn()).env, /secret-1/);
    assert.ok(JSON.parse(read()).mcpServers.acm_browser, 'the other one still needs it');
    other.kill('SIGKILL');
    await ended;
    writeFileSync(gate, '');
    await turn();
    assert.deepEqual(JSON.parse(read()), JSON.parse(before));
  } finally { writeFileSync(gate, ''); other.kill('SIGKILL'); }
});

test('no browser where it cannot work or nobody could be asked, and the chat says so', async () => {
  const plan = await turn({ permissionMode: 'plan' });
  assert.equal(plan.server, null);
  assert.match(plan.warns[0], /lập kế hoạch/);
  const open = await turn({ browser: { ...relay(1), approvalRelay: false } });
  assert.equal(open.server, null);
  assert.match(open.warns[0], /không có trình duyệt/);
});

const server = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'gemini-browser.mjs');
async function talk(env, messages, count) {
  const child = spawn(process.execPath, [server], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'inherit'] });
  const out = [];
  try {
    for (const m of messages) child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
    for await (const line of createInterface({ input: child.stdout })) { out.push(JSON.parse(line)); if (out.length === count) break; }
  } finally { child.kill(); }
  return out;
}

test('started without a browser it is a server with no tools', async () => {
  const [, tools] = await talk({ ACVX_GEMINI_BROWSER: '' }, [{ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, { method: 'notifications/initialized' }, { id: 2, method: 'tools/list' }], 2);
  assert.deepEqual(tools, { jsonrpc: '2.0', id: 2, result: { tools: [] } });
});

test('with one, an action you refuse does not reach it', async () => {
  const asked = [];
  const http = createServer(async (req, res) => { let b = ''; for await (const c of req) b += c; asked.push(JSON.parse(b).tool_name); res.end('{"allow":false}'); });
  await new Promise((r) => http.listen(0, '127.0.0.1', r));
  const echo = join(root, 'echo.mjs');
  writeFileSync(echo, "process.stdin.on('data', (d) => process.stdout.write(d));");
  try {
    const run = JSON.stringify([process.execPath, echo, `--wsEndpoint=ws://127.0.0.1:${http.address().port}/cdp/${'ab'.repeat(24)}`]);
    const [answer] = await talk({ ACVX_GEMINI_BROWSER: run }, [{ id: 7, method: 'tools/call', params: { name: 'navigate_page', arguments: {} } }], 1);
    assert.equal(answer.result.isError, true);
    assert.deepEqual(asked, ['mcp__acm_browser__navigate_page']);
  } finally { http.close(); http.closeAllConnections(); }
});
