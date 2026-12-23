/*
 * A07: the tests cannot reach a provider, an account or an agent CLI of yours. Nothing here leaves this computer
 * either: the addresses are ones that belong to nobody (RFC 5737, .invalid), and the guard refuses before sending.
 */
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { clearEnded, isolatedEnv, refusals, runFolder, startTrap } from '../tools/test-env.mjs';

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
  // the same on a computer that sends Node's own requests through a proxy (review 2, N06): refused by the guard, by the test's name
  for (const [where, base] of [['as it is', process.env], ['behind a proxy', { ...process.env, NODE_USE_ENV_PROXY: '1', HTTPS_PROXY: 'http://proxy.invalid:3128', https_proxy: 'http://proxy.invalid:3128' }]]) {
    const r = await node([RUN, '--test-reporter=spec', file], base);
    assert.match(r.out, /pass 2/, where);
    assert.match(r.out, /fail 0/, where);
    assert.equal(r.code, 1, `${where}: every test passed, and the run still fails`);
    for (const host of ['provider.invalid:443', '192.0.2.1:443', 'name.invalid', '127.0.0.1:11434', 'child.invalid:443', 'grandchild.invalid:443', 'worker.invalid:443']) {
      assert.match(r.out, new RegExp(`x (connect|dns) ${host.replaceAll('.', '\\.')} \\| gets-out\\.test\\.mjs `), `${where}: ${host}`);
    }
    assert.doesNotMatch(r.out, /CANARY|private-path|proxy\.invalid/, `${where}: only the host is written down, and the proxy of this computer is never asked`);
  }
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

test('A07-01: no credential, home, data folder or agent CLI of yours comes along', async () => {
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
  // Two things keep the real one away, and each is looked at by itself (F16-01: CI on Linux and macOS started the bare
  // name from this process, met the first, and took its refusal for a failure; on Windows the test went through cmd.exe).
  // 1. Started by its name from a test: refused there, before there is any process, on every system. It is tried in a
  //    process with a list of refusals of its own: this run's list is for what was not meant, and fails the run.
  const CLIS = ['claude', 'codex', 'gemini', 'agy'];
  const tried = mkdtempSync(join(tmpdir(), 'acm-guard-'));
  const log = join(tried, 'log');
  const byName = await node(['-e', `
const { spawnSync } = require('child_process');
for (const cli of ${JSON.stringify(CLIS)}) {
  try { spawnSync(cli, ['--version']); console.log('started'); } catch (e) { console.log([e.acvxTestGuard === true, e.code, e.message.includes('real-cli ' + cli + ' refused')].join(' ')); }
}`], isolatedEnv(tried, { log }));
  assert.deepEqual(byName.out.trim().split(/\r?\n/), CLIS.map(() => 'true ENETUNREACH true'), byName.out);
  assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l).command), CLIS);
  for (const cli of CLIS) {
    // 2. Started by something this process cannot look into, a shell: the name leads to a stand-in that says no.
    const r = process.platform === 'win32'
      ? spawnSync('cmd.exe', ['/d', '/c', cli, '--version'], { encoding: 'utf8' }) : spawnSync('/bin/sh', ['-c', `${cli} --version`], { encoding: 'utf8' });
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

/** A temp folder of its own for these, so that nothing real is ever looked through. */
const fakeTemp = () => mkdtempSync(join(tmpdir(), 'acm-guard-'));
const put = (dir, text = 'yours') => { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'a.txt'), text); return dir; };
const DAYS = 24 * 3600_000;
const older = (dir, days) => { const at = new Date(Date.now() - days * DAYS); utimesSync(dir, at, at); };
const ended = () => spawnSync(process.execPath, ['-e', '']).pid;

test('F08: a run removes no folder because of its name or its date, only one with the note of an ended run', { timeout: 60_000 }, async () => {
  const temp = fakeTemp();
  const file = join(fakeTemp(), 'nothing.test.mjs');
  writeFileSync(file, "import { test } from 'node:test'; test('nothing', () => {});");
  // the names tests give their folders, and what lies where the runs are, all 30 days old
  const yours = ['acm-test-mine', 'acm-save-photos', 'acm-real-work', 'acvx-t-old', 'acvx-t/notes', 'acvx-t/r-noNote'].map((n) => put(join(temp, ...n.split('/'))));
  const wrong = put(join(temp, 'acvx-t', 'r-moved'));
  writeFileSync(join(wrong, '.acvx-test-run.json'), JSON.stringify({ v: 1, run: 'r-another', id: 'x', at: Date.now() - 30 * DAYS, pids: [ended()] }));
  const gone = put(join(temp, 'acvx-t', 'r-ended'));
  writeFileSync(join(gone, '.acvx-test-run.json'), JSON.stringify({ v: 1, run: 'r-ended', id: 'x', at: Date.now() - 30 * DAYS, pids: [ended()] }));
  for (const d of [...yours, wrong, gone]) older(d, 30);
  const r = await node([RUN, '--test-reporter=spec', file], { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp });
  assert.equal(r.code, 0, r.out);
  for (const d of [...yours, wrong]) assert.equal(readFileSync(join(d, 'a.txt'), 'utf8'), 'yours', d);
  assert.deepEqual(readdirSync(join(temp, 'acvx-t')).sort(), ['notes', 'r-moved', 'r-noNote'], 'the ended one went, and this one after itself');
});

test('F08: a run that goes on keeps its folder however long it takes; runs at the same time leave each other alone', { timeout: 60_000 }, async () => {
  const temp = fakeTemp();
  const mine = runFolder(temp);
  put(join(mine.dir, 'work'));
  assert.deepEqual(clearEnded(temp, Date.now() + 40 * DAYS), [], 'this process works in it');
  const file = join(fakeTemp(), 'stays.test.mjs');
  writeFileSync(file, `import { test } from 'node:test'; import assert from 'node:assert/strict'; import { existsSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
test('stays', async () => { const f = join(tmpdir(), 'mine'); writeFileSync(f, '1'); for (let i = 0; i < 20; i += 1) { await new Promise((ok) => setTimeout(ok, 50)); assert.ok(existsSync(f)); } });`);
  const all = await Promise.all([1, 2, 3].map(() => node([RUN, '--test-reporter=spec', file], { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp })));
  for (const r of all) assert.equal(r.code, 0, r.out);
  assert.deepEqual(readdirSync(join(temp, 'acvx-t')), [mine.dir.split(sep).at(-1)]);
  assert.equal(readFileSync(join(mine.dir, 'work', 'a.txt'), 'utf8'), 'yours');
  mine.remove();
});

test('F08: a link among the runs, or in one, is not followed', () => {
  const temp = fakeTemp();
  const outside = put(join(fakeTemp(), 'outside'));
  const run = put(join(temp, 'acvx-t', 'r-ended'));
  const note = (name) => JSON.stringify({ v: 1, run: name, id: 'x', at: Date.now() - 30 * DAYS, pids: [ended()] });
  writeFileSync(join(run, '.acvx-test-run.json'), note('r-ended'));
  writeFileSync(join(outside, '.acvx-test-run.json'), note('r-link')); // even one that looks right behind the link
  symlinkSync(outside, join(run, 'link'), 'junction');
  symlinkSync(outside, join(temp, 'acvx-t', 'r-link'), 'junction');
  assert.deepEqual(clearEnded(temp), ['r-ended']);
  assert.equal(readFileSync(join(outside, 'a.txt'), 'utf8'), 'yours');
  // the place of the runs is itself a link: nothing is cleared, and nothing is made there
  const temp2 = fakeTemp();
  const place = join(fakeTemp(), 'place');
  put(join(place, 'r-ended'));
  writeFileSync(join(place, 'r-ended', '.acvx-test-run.json'), note('r-ended'));
  symlinkSync(place, join(temp2, 'acvx-t'), 'junction');
  assert.deepEqual(clearEnded(temp2), []);
  assert.throws(() => runFolder(temp2), /not a folder of yours/);
  assert.deepEqual(readdirSync(place), ['r-ended']);
});
