import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox, silent } from './helpers.mjs';
import { addProfile, initAcm, profileEnv } from '../src/profiles.mjs';
import { parseAgyUsage, readAgyModels, readAgyStatus } from '../src/agy.mjs';
import { runAgyTurn } from '../src/runners.mjs';
import { permissionSettings } from '../src/config.mjs';

const { root } = makeSandbox();
const cfg = initAcm({ log: silent });

test('agy: one account per computer user, run with its own data dir', () => {
  const p = addProfile(cfg, { name: 'agy-1', kind: 'agy' }, { log: silent });
  assert.equal(p.provider, 'agy');
  assert.equal(p.home, join(root, 'dot-agy'));
  assert.equal(p.base, false);
  // no home variable: the environment passes through as it is
  const env = profileEnv(p, { PATH: 'x', GEMINI_CLI_HOME: 'kept' });
  assert.equal(env.GEMINI_CLI_HOME, 'kept');
  assert.throws(() => addProfile(cfg, { name: 'agy-2', kind: 'agy' }, { log: silent }), /chỉ giữ một đăng nhập/);
});

test('agy: permission modes map onto --mode / full access', () => {
  assert.equal(permissionSettings('agy', 'edits').permissionMode, 'accept-edits');
  assert.equal(permissionSettings('agy', 'plan').permissionMode, 'plan');
  assert.equal(permissionSettings('agy', 'full').permissionMode, 'full');
});

test('agy: login status, models and usage are read from its output', () => {
  assert.deepEqual(readAgyStatus({ status: 0, stdout: 'Signed in as someone@gmail.com (Google OAuth).\n' }), { loggedIn: true, email: 'someone@gmail.com' });
  assert.deepEqual(readAgyStatus({ status: 1, stdout: 'Not signed in.' }), { loggedIn: false, email: null });
  assert.deepEqual(readAgyModels({ status: 0, stdout: 'gemini-4-hydrogen-high\tGemini 4 Hydrogen (High)\n\n' }, ['low']),
    [{ id: 'gemini-4-hydrogen-high', label: 'Gemini 4 Hydrogen (High)', efforts: ['low'] }]);
  const q = parseAgyUsage({ command: { data: { groups: [{ name: 'Gemini Models', buckets: [{ window: 'weekly', remaining_fraction: 0.75, reset_time: '2026-12-23T04:59:08Z' }] }] } } });
  assert.equal(q.windows.length, 1);
  assert.equal(q.windows[0].name, 'tuần');
  assert.equal(Math.round(q.windows[0].usedPercent), 25);
  assert.equal(q.windows[0].resetsAt, Date.parse('2026-12-23T04:59:08Z'));
  assert.equal(parseAgyUsage({ response: 'no data' }), null);
});

test('agy: prompt goes in on stdin, text and tools stream, the conversation resumes', async () => {
  const profile = { name: 'agy-1', provider: 'agy', home: join(root, 'dot-agy') };
  const script = join(root, 'fake-agy.mjs');
  const seen = join(root, 'agy-args.json');
  writeFileSync(script, `#!/usr/bin/env node
import { appendFileSync, readFileSync } from 'node:fs';
const args = process.argv.slice(2);
const msg = JSON.parse(readFileSync(0, 'utf8').trim().split('\\n')[0]);
appendFileSync(${JSON.stringify(seen)}, JSON.stringify(args) + '\\n');
const at = args.indexOf('--conversation');
const id = at >= 0 ? args[at + 1] : 'conv-1';
const emit = (o) => console.log(JSON.stringify(o));
if (at >= 0 && id !== 'conv-1') { emit({ event: 'result', result: { conversation_id: id, status: 'ERROR', error: 'conversation "' + id + '" not found' } }); process.exit(1); }
emit({ event: 'init', conversation_id: id, init: { cwd: process.cwd() } });
emit({ event: 'step_update', step_update: { step_type: 'tool', state: 'ACTIVE', tool_name: 'read_file', tool_info: { name: 'read_file', parameters: { Path: 'C:/x/a.txt' } } } });
emit({ event: 'step_update', step_update: { step_type: 'agent_response', state: 'ACTIVE', text_delta: msg.message.content } });
emit({ event: 'result', result: { conversation_id: id, status: 'SUCCESS', response: msg.message.content, usage: { input_tokens: 10, cache_read_tokens: 4, output_tokens: 2 } } });
`, { mode: 0o755 });
  const bin = process.platform === 'win32' ? join(root, 'agy.cmd') : script;
  if (bin !== script) writeFileSync(bin, '@ECHO off\r\n"%dp0%\\fake-agy.mjs" %*\r\n');
  cfg.providers.agy.bin = bin;
  const events = [];
  const long = 'x'.repeat(40_000); // longer than a Windows command line: must travel on stdin
  const first = await runAgyTurn({ cfg, profile, settings: { permissionMode: 'accept-edits', model: 'gemini-4-hydrogen-high', effort: 'high', extraArgs: [] }, cwd: root, prompt: long, onEvent: (e) => events.push(e) });
  assert.ok(first.ok, JSON.stringify(first));
  assert.equal(first.text, long);
  assert.equal(first.vendorSessionId, 'conv-1');
  assert.deepEqual(first.tokens, { input: 10, cached: 4, output: 2 });
  assert.deepEqual(events.map((e) => e.type), ['session', 'tool', 'text', 'tool-end']);
  assert.equal(events[1].detail, 'C:/x/a.txt');

  const second = await runAgyTurn({ cfg, profile, settings: { permissionMode: 'full', extraArgs: [] }, cwd: root, prompt: 'again', vendorSessionId: 'conv-1' });
  assert.ok(second.ok);
  assert.equal(second.vendorSessionId, 'conv-1');
  const runs = readFileSync(seen, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(runs[0].slice(0, 4), ['--input-format', 'stream-json', '--output-format', 'stream-json']);
  assert.ok(runs[0].includes('--mode') && runs[0].includes('accept-edits') && runs[0].includes('--effort'));
  assert.ok(!runs[0].some((a) => a.includes('xxxx')), 'prompt must not be on the command line');
  assert.ok(runs[1].includes('--dangerously-skip-permissions') && !runs[1].includes('--mode'));

  const gone = await runAgyTurn({ cfg, profile, settings: { extraArgs: [] }, cwd: root, prompt: 'x', vendorSessionId: 'conv-9' });
  assert.equal(gone.ok, false);
  assert.equal(gone.error.kind, 'resume-missing');
});

test('agy: found in the winget package folder when the WinGet\Links shortcut is missing', { skip: process.platform !== 'win32' }, async () => {
  const { mkdirSync } = await import('node:fs');
  const { resolveBin } = await import('../src/spawnx.mjs');
  const local = join(root, 'winget-local');
  const pkg = join(local, 'Microsoft', 'WinGet', 'Packages', 'Google.AntigravityCLI_Microsoft.Winget.Source_8wekyb3d8bbwe');
  mkdirSync(pkg, { recursive: true });
  mkdirSync(join(local, 'Microsoft', 'WinGet', 'Links'), { recursive: true }); // link gone
  writeFileSync(join(pkg, 'agy-test-cli.exe'), '');
  const env = { PATH: join(root, 'empty-path'), LOCALAPPDATA: local, ProgramFiles: join(root, 'no-pf') };
  assert.equal(resolveBin('agy-test-cli', env).command, join(pkg, 'agy-test-cli.exe'));
  assert.throws(() => resolveBin('not-installed-cli', env), /Không tìm thấy/);
});

test('gemini: an account with no API key fails as auth at once (personal sign-in is gone)', async () => {
  const { runGeminiTurn } = await import('../src/runners.mjs');
  const g = addProfile(cfg, { name: 'gem-old', kind: 'gemini' }, { log: silent });
  const res = await runGeminiTurn({ cfg, profile: g, settings: {}, prompt: 'hi', cwd: root });
  assert.equal(res.ok, false);
  assert.equal(res.error.kind, 'auth');
  assert.match(res.error.message, /API key/);
});
