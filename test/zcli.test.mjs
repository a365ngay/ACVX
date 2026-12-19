import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox, silent } from './helpers.mjs';
import { accountIdentity, addProfile, homeHasLogin, initAcm, profileEnv } from '../src/profiles.mjs';
import { explainZcliError, zcliStatus } from '../src/zcli.mjs';
import { runZcliTurn, turnTokens } from '../src/runners.mjs';
import { permissionSettings } from '../src/config.mjs';
import { quotaUnsupported } from '../src/quota.mjs';

const { root } = makeSandbox();
const cfg = initAcm({ log: silent });
const stateDir = join(root, 'dot-zcode', 'v2');

test('zcli: one account per computer user, pointing at ZCode\'s data dir', () => {
  const p = addProfile(cfg, { name: 'zcode-1', kind: 'zcli' }, { log: silent });
  assert.equal(p.provider, 'zcli');
  assert.equal(p.home, join(root, 'dot-zcode'));
  const env = profileEnv(p, { PATH: 'x' });
  assert.equal(env.ELECTRON_RUN_AS_NODE, '1'); // the app's Electron binary runs the CLI in Node mode
  assert.throws(() => addProfile(cfg, { name: 'zcode-2', kind: 'zcli' }, { log: silent }), /chỉ giữ một đăng nhập/);
  assert.ok(quotaUnsupported(p));
});

test('zcli: permission modes map onto --mode', () => {
  assert.equal(permissionSettings('zcli', 'ask').permissionMode, 'edit');
  assert.equal(permissionSettings('zcli', 'edits').permissionMode, 'edit');
  assert.equal(permissionSettings('zcli', 'plan').permissionMode, 'plan');
  assert.equal(permissionSettings('zcli', 'full').permissionMode, 'yolo');
});

test('zcli: signed in when ZCode holds a Z.ai token (values never read)', () => {
  const p = cfg.profiles['zcode-1'] ? { ...cfg.profiles['zcode-1'], name: 'zcode-1' } : null;
  assert.deepEqual(zcliStatus(), { loggedIn: false, region: null });
  assert.equal(homeHasLogin(p), false);
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(join(stateDir, 'credentials.json'), JSON.stringify({ 'oauth:zai:access_token': 'encrypted', zcodejwttoken: 'x' }));
  assert.deepEqual(zcliStatus(), { loggedIn: true, region: 'Z.ai' });
  assert.equal(homeHasLogin(p), true);
  assert.deepEqual(accountIdentity(p), { email: null, org: 'Z.ai' });
  writeFileSync(join(stateDir, 'credentials.json'), 'not json');
  assert.equal(zcliStatus().loggedIn, false);
});

test('zcli: an expired plan is explained', () => {
  assert.match(explainZcliError('Error: Select a model before sending a message (traceId: t)'), /hết hạn/);
  assert.equal(explainZcliError('other'), 'other');
  assert.deepEqual(turnTokens('zcli', { inputTokens: 10, cachedInputTokens: 4, outputTokens: 2 }), { input: 6, cached: 4, output: 2 });
});

test('zcli: prompt as -p, text and tools stream, the session resumes, long prompts are attached', async () => {
  const profile = { name: 'zcode-1', provider: 'zcli', home: join(root, 'dot-zcode') };
  const script = join(root, 'fake-zcode.mjs');
  const seen = join(root, 'zcode-args.json');
  writeFileSync(script, `#!/usr/bin/env node
import { appendFileSync, readFileSync } from 'node:fs';
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(seen)}, JSON.stringify(args) + '\\n');
const at = args.indexOf('--resume');
const id = at >= 0 ? args[at + 1] : 'sess_1';
const att = args.indexOf('--attach');
const prompt = att >= 0 ? readFileSync(args[att + 1], 'utf8') : args[args.indexOf('-p') + 1];
const emit = (o) => console.log(JSON.stringify(o));
if (id === 'sess_expired') { process.stderr.write('Error: Select a model before sending a message (traceId: t)\\n'); process.exit(1); }
emit({ type: 'session.created', sessionId: id, payload: {} });
emit({ type: 'tool.updated', sessionId: id, payload: { kind: 'scheduled', toolCallId: 't1', toolName: 'Read', input: { file_path: 'C:/x/a.txt' } } });
emit({ type: 'tool.updated', sessionId: id, payload: { kind: 'started', toolCallId: 't1', toolName: 'Read' } });
emit({ type: 'model.streaming', sessionId: id, payload: { kind: 'text_delta', delta: prompt.slice(0, 5) } });
emit({ type: 'model.streaming', sessionId: id, payload: { kind: 'text_delta', delta: prompt.slice(5) } });
emit({ type: 'result', sessionId: id, response: prompt, usage: { inputTokens: 10, outputTokens: 2 }, projection: { contextUsed: 1200, contextWindow: 200000 } });
`, { mode: 0o755 });
  const bin = process.platform === 'win32' ? join(root, 'zcode.cmd') : script;
  if (bin !== script) writeFileSync(bin, '@ECHO off\r\n"%dp0%\\fake-zcode.mjs" %*\r\n');
  cfg.providers.zcli = { ...(cfg.providers.zcli ?? {}), bin };
  const events = [];
  const first = await runZcliTurn({ cfg, profile, settings: { permissionMode: 'edit', extraArgs: [] }, cwd: root, prompt: 'hello world', onEvent: (e) => events.push(e) });
  assert.ok(first.ok, JSON.stringify(first));
  assert.equal(first.text, 'hello world');
  assert.equal(first.vendorSessionId, 'sess_1');
  assert.deepEqual(first.tokens, { input: 10, cached: 0, output: 2 });
  assert.deepEqual(events.map((e) => e.type), ['session', 'tool', 'text', 'tool-end']);
  assert.equal(events[1].detail, 'C:/x/a.txt');

  const long = 'y'.repeat(40_000); // longer than a Windows command line: goes in as an attached file
  const second = await runZcliTurn({ cfg, profile, settings: { permissionMode: 'yolo', extraArgs: [] }, cwd: root, prompt: long, vendorSessionId: 'sess_1' });
  assert.ok(second.ok, JSON.stringify(second));
  assert.equal(second.vendorSessionId, 'sess_1');
  assert.equal(second.text, long);

  const runs = readFileSync(seen, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(runs[0].slice(0, 2), ['--output-format', 'stream-json']);
  assert.ok(runs[0].includes('--mode') && runs[0].includes('edit') && runs[0].includes('--cwd'));
  assert.equal(runs[0].at(-2), '-p');
  assert.ok(runs[1].includes('--resume') && runs[1].includes('--attach') && runs[1].includes('yolo'));
  assert.ok(!runs[1].some((a) => a.includes('yyyy')), 'a long prompt must not be on the command line');

  const expired = await runZcliTurn({ cfg, profile, settings: { extraArgs: [] }, cwd: root, prompt: 'x', vendorSessionId: 'sess_expired' });
  assert.equal(expired.ok, false);
  assert.match(expired.error?.message ?? expired.errText ?? JSON.stringify(expired), /hết hạn/);
});
