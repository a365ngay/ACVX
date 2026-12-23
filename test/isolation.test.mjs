/*
 * A07: the tests cannot reach a provider, an account or an agent CLI of yours. Nothing here leaves this computer
 * either: the addresses are ones that belong to nobody (RFC 5737, .invalid), and the guard refuses before sending.
 */
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { isolatedEnv, refusals, startTrap } from '../tools/test-env.mjs';

import './helpers.mjs';

const RUN = fileURLToPath(new URL('../tools/test-run.mjs', import.meta.url));
const node = (args, env) => new Promise((done) => {
  const clean = { ...env };
  delete clean.NODE_TEST_CONTEXT; // a run of its own, not a part of this one
  execFile(process.execPath, args, { env: clean, timeout: 60_000 }, (error, stdout, stderr) => done({ code: error ? error.code ?? 1 : 0, out: stdout + stderr }));
});

test('A07-02: the test process, what it starts and a worker of it are all refused, by name; a stand-in on this computer is not', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'acm-guard-'));
  const file = join(dir, 'gets-out.test.mjs');
  writeFileSync(file, `
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
const code = (p) => p.then(() => 'got out', (e) => e.cause?.code ?? e.code);
const over = (s) => new Promise((ok) => { s.on('error', (e) => ok(e.code)); s.on('connect', () => ok('got out')); });
test('out', async () => {
  assert.equal(await code(fetch('https://provider.invalid/private-path?key=CANARY', { headers: { authorization: 'Bearer CANARY' } })), 'ENETUNREACH');
  assert.equal(await over(connect(443, '192.0.2.1')), 'ENETUNREACH');
  assert.equal(await code(lookup('name.invalid')), 'ENETUNREACH');
  assert.equal(await over(connect({ port: 11434, host: '127.0.0.1' })), 'ENETUNREACH', 'a real program of yours here');
  const inner = "fetch('https://CHILD.invalid/').then(() => console.log('got out'), (e) => console.log(e.cause.code))";
  assert.equal(execFileSync(process.execPath, ['-e', inner.replace('CHILD', 'child')], { encoding: 'utf8' }).trim(), 'ENETUNREACH');
  const deep = "console.log(require('child_process').execFileSync(process.execPath, ['--input-type=module', '-e', " + JSON.stringify(inner.replace('CHILD', 'grandchild')) + "], { encoding: 'utf8' }))";
  assert.equal(execFileSync(process.execPath, ['-e', deep], { encoding: 'utf8' }).trim(), 'ENETUNREACH');
  for (const more of [{}, { execArgv: [] }]) {
    const w = new Worker("fetch('https://worker.invalid/').then(() => 'got out', (e) => e.cause.code).then((x) => require('worker_threads').parentPort.postMessage(x))", { eval: true, ...more });
    assert.equal(await new Promise((ok) => w.once('message', ok)), 'ENETUNREACH');
  }
});
test('a stand-in here', async () => {
  const s = createServer((q, r) => r.end('hi'));
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  for (const host of ['127.0.0.1', 'localhost']) assert.equal(await (await fetch('http://' + host + ':' + s.address().port + '/')).text().catch(String), 'hi');
  s.close(); s.closeAllConnections();
});
`);
  const r = await node([RUN, '--test-reporter=spec', file], process.env);
  assert.match(r.out, /pass 2/);
  assert.match(r.out, /fail 0/);
  assert.equal(r.code, 1, 'every test passed, and the run still fails');
  for (const host of ['provider.invalid:443', '192.0.2.1:443', 'name.invalid', '127.0.0.1:11434', 'child.invalid:443', 'grandchild.invalid:443', 'worker.invalid:443']) {
    assert.match(r.out, new RegExp(`x (connect|dns) ${host.replaceAll('.', '\\.')} \\| gets-out\\.test\\.mjs `), host);
  }
  assert.doesNotMatch(r.out, /CANARY|private-path/, 'only the host is written down');
});

test('A07-02: git and curl do not get out either', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'acm-guard-'));
  const log = join(dir, 'log');
  const trap = await startTrap(log);
  const env = isolatedEnv(dir, { log, proxy: trap.url });
  const run = (cmd, args) => new Promise((done) => { execFile(cmd, args, { env, timeout: 30_000 }, (error, stdout, stderr) => done({ error, err: stderr })); });
  const git = await run('git', ['ls-remote', 'https://git.invalid/x.git']);
  assert.match(git.err, /not allowed/);
  const curl = await run(process.platform === 'win32' ? 'curl.exe' : 'curl', ['-sS', '-m', '10', 'https://curl.invalid/']);
  if (curl.error?.code !== 'ENOENT') {
    assert.ok(curl.error);
    assert.deepEqual(refusals(log).map((l) => l.split(' | ')[0]), ['1x proxy curl.invalid:443']);
  }
  trap.close();
});

test('A07-01: no credential, home, data folder or agent CLI of yours comes along', () => {
  const dir = mkdtempSync(join(tmpdir(), 'acm-guard-'));
  const yours = { ANTHROPIC_API_KEY: 'x', ANTHROPIC_BASE_URL: 'x', CLAUDE_CODE_MESSAGING_TOKEN: 'x', OPENAI_API_KEY: 'x', GEMINI_API_KEY: 'x', GH_TOKEN: 'x', HF_TOKEN: 'x', AWS_PROFILE: 'x', SSH_AUTH_SOCK: 'x', SQLCMDPASSWORD: 'x', KUBECONFIG: 'x', ACM_HOME: 'x', ANDROID_SDK_ROOT: 'x', npm_config_userconfig: 'x' };
  const env = isolatedEnv(dir, { base: { ...yours, HOME: '/real', USERPROFILE: 'C:\\real', APPDATA: 'C:\\real', LOCALAPPDATA: 'C:\\real', PATH: '/bin', ACVX_NEED_STORE: '1', CI: '' } });
  for (const [k, v] of Object.entries(yours)) assert.notEqual(env[k], v, k);
  assert.ok(!Object.values(env).some((v) => /real/i.test(v) && !v.includes('no-real-cli')));
  assert.equal(env.ACVX_NEED_STORE, '1', 'what a CI job says stays');
  // and this very process
  const inside = (p) => resolve(p).toLowerCase().startsWith(resolve(process.env.ACVX_TEST_DIR).toLowerCase() + sep);
  assert.ok(inside(homedir()), homedir());
  // a new one has nothing in it (this one is shared with the test files before: their stand-ins may be there)
  const home = env[process.platform === 'win32' ? 'USERPROFILE' : 'HOME'];
  assert.ok(home.startsWith(dir) && !existsSync(join(home, '.acm')) && !existsSync(join(home, '.claude')));
  for (const cli of ['claude', 'codex', 'gemini', 'agy']) {
    const r = process.platform === 'win32'
      ? spawnSync('cmd.exe', ['/d', '/c', cli, '--version'], { encoding: 'utf8' }) : spawnSync(cli, ['--version'], { encoding: 'utf8' });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, new RegExp(`a test must not start the real ${cli}`));
  }
});

test('A07-01: a real agent CLI named by its path is refused before it starts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'acm-guard-'));
  const log = join(dir, 'log');
  const env = isolatedEnv(dir, { log });
  mkdirSync(join(dir, 'fake'));
  const r = await node(['-e', `
const { spawn, spawnSync } = require('child_process');
for (const go of [() => spawn('/opt/somewhere/claude', []), () => spawnSync('/opt/somewhere/codex.exe', [])]) { try { go(); console.log('started'); } catch (e) { console.log(e.code); } }
spawn(${JSON.stringify(join(dir, 'fake', 'claude'))}, []).on('error', (e) => console.log('stand-in ' + e.code));`], env);
  assert.deepEqual(r.out.trim().split(/\r?\n/), ['ENETUNREACH', 'ENETUNREACH', 'stand-in ENOENT']);
  assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l).command), ['claude', 'codex.exe']);
});
