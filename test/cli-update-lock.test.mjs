/* Two ACVX, one npm folder: one at a time replaces a program there, and what one that ended left halfway is put right by the next. No real npm and no real agent. */
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { installCli, npmLocks } from '../src/cli-install.mjs';
import { createCliUpdates, leftOver, npmCopy, run, versionsIn } from '../src/cli-update.mjs';
import { initAcm } from '../src/profiles.mjs';
import { forgetBins } from '../src/spawnx.mjs';
import { aloneIn } from '../src/store-lock.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const isWin = process.platform === 'win32';
const PKG = '@anthropic-ai/claude-code';
const NPM = fileURLToPath(new URL('fixtures/fake-npm.mjs', import.meta.url));
const WORKER = fileURLToPath(new URL('fixtures/update-worker.mjs', import.meta.url));
const ROUNDS = Number(process.env.ACVX_ROUNDS) >= 50 ? 50 : 12;
const { root } = makeSandbox();
const cfg = initAcm({ log: silent });
const shared = npmLocks();

/** A global npm folder with a Claude Code in it that says `version`, first on PATH. */
function place(name, version) {
  const prefix = join(root, name);
  const dir = join(prefix, ...(isWin ? [] : ['lib']), 'node_modules', ...PKG.split('/'));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: PKG, version }));
  writeFileSync(join(dir, 'cli.js'), `#!${process.execPath}\nconsole.log('${version} (Claude Code)');\n`);
  if (isWin) writeFileSync(join(prefix, 'claude.cmd'), `@"%dp0%\\node.exe" "%dp0%\\node_modules\\${PKG.replace('/', '\\')}\\cli.js" %*\n`);
  else { mkdirSync(join(prefix, 'bin'), { recursive: true }); chmodSync(join(dir, 'cli.js'), 0o755); symlinkSync(join(dir, 'cli.js'), join(prefix, 'bin', 'claude')); }
  forgetBins();
  const env = { ...process.env, PATH: [isWin ? prefix : join(prefix, 'bin'), process.env.PATH ?? process.env.Path].join(delimiter) };
  delete env.Path;
  return { prefix, dir, env, log: join(dir, '..', 'npm.log') };
}
const install = (box, how = {}) => (args, timeout, started) => (args[0] === 'view' ? Promise.resolve({ code: 0, out: `${box.latest}\n` })
  : run(process.execPath, [NPM, box.dir, args.at(-1).split('@').at(-1), JSON.stringify(typeof how === 'function' ? how(args.at(-1)) : how)], { env: process.env, timeout, started }));
const settle = async (u) => { while (u.working()) await u.working().done; };
const claude = (u) => u.list().find((c) => c.id === 'claude');
/** The times npm was at work, in the order they began: [{ pid, version, from, to }]. */
function works(box) {
  const out = [];
  for (const [pid, what, version, at] of (existsSync(box.log) ? readFileSync(box.log, 'utf8') : '').trim().split('\n').filter(Boolean).map((l) => l.split(' '))) {
    if (what === 'begin') out.push({ pid: Number(pid), version, from: Number(at), to: null });
    else out.findLast((x) => x.pid === Number(pid)).to = Number(at);
  }
  return out;
}
const notes = () => (existsSync(shared) ? readdirSync(shared).filter((n) => n.endsWith('.json')) : []);
const old = (env = process.env) => join(env.ACM_HOME, 'cli-update.json');
function worker(box, o, env = box.env) {
  let child;
  const done = new Promise((ok) => { child = execFile(process.execPath, ['--no-warnings', WORKER, JSON.stringify({ npm: NPM, dir: box.dir, ...o })], { env }, (error, out, err) => ok({ error, out: error ? null : JSON.parse(out), err })); });
  return { child, done };
}

test('A06-03: the version a program says is read whole', () => {
  assert.deepEqual(['1.2.3 (Claude Code)', 'codex-cli 1.2.30', 'v1.2.3-beta.1.', '11.2.3', '1.2.3.4', 'có bản 1.2.4.\n1.2.3', '', null].map(versionsIn), [['1.2.3'], ['1.2.30'], ['1.2.3-beta.1'], ['11.2.3'], [], ['1.2.4', '1.2.3'], [], []]);
});

test(`A06-01: two ACVX on different data, one npm folder, ${ROUNDS} versions: never two at it, and each version is there after its round`, { timeout: 240_000 }, async () => {
  const box = place('both', '2.1.100');
  const gate = join(root, 'gate'); mkdirSync(gate);
  const homes = ['a', 'b'].map((name) => { const env = { ...box.env, ACM_HOME: join(root, `data-${name}`) }; initAcm({ log: silent, env }); return env; });
  const two = homes.map((env, i) => worker(box, { rounds: ROUNDS, gate, name: String(i), latest: '2.1.100' }, env));
  let over = false;
  Promise.all(two.map((w) => w.done)).then(() => { over = true; });
  for (let i = 1; i <= ROUNDS; i += 1) {
    const all = (what) => [0, 1].every((n) => existsSync(join(gate, `${what}-${i}-${n}`)));
    while (!all('ready') && !over) await sleep(3);
    writeFileSync(join(gate, `go-${i}`), '');
    while (!all('done') && !over) await sleep(3);
    assert.ok(!over || i === ROUNDS, 'one of them ended');
    assert.deepEqual([0, 1].map((n) => readFileSync(join(gate, `done-${i}-${n}`), 'utf8')), [`2.1.${100 + i}`, `2.1.${100 + i}`]);
    assert.deepEqual([notes(), homes.map((env) => existsSync(old(env)))], [[], [false, false]], `round ${i}: every note is gone`);
  }
  for (const w of two) assert.equal((await w.done).error, null);
  const at = works(box);
  assert.equal(at.length, ROUNDS, 'the second one finds it done');
  for (let i = 1; i < at.length; i += 1) assert.ok(at[i].from >= at[i - 1].to, `two at once: ${JSON.stringify([at[i - 1], at[i]])}`);
});

test('A06-01: messages here wait while another ACVX is at it; a note of somebody else is never taken away', async () => {
  const box = place('theirs', '2.1.100');
  box.latest = '2.1.101';
  const updates = createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm: install(box) });
  await updates.check(true);
  const w = worker(box, { latest: '2.1.101', how: { slow: 1500 } });
  while (!notes().length) await sleep(10);
  await sleep(100);
  const wait = updates.working();
  assert.deepEqual([wait.id, wait.label], ['claude', 'Claude Code']);
  updates.want('claude'); // it is not begun beside the other one
  await settle(updates);
  assert.equal((await w.done).out.version, '2.1.101');
  assert.equal(works(box).length, 1);
  assert.equal(updates.working(), null);

  // another folder is being worked on, by an ACVX whose note lies where older versions look
  const other = { v: 2, token: 'của người khác', id: 'claude', prefix: join(root, 'nơi khác'), from: '2.1.1', at: Date.now(), owner: process.pid };
  writeFileSync(old(), JSON.stringify(other));
  box.latest = '2.1.102';
  const again = createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm: install(box) });
  await again.check(true);
  again.want('claude');
  await settle(again);
  assert.equal(claude(again).version, '2.1.102');
  assert.deepEqual(JSON.parse(readFileSync(old(), 'utf8')), other);
  writeFileSync(old(), '{}');
});

test('A06-01: a turn that has begun meanwhile is looked for once more when the folder is ours', async () => {
  const box = place('turns', '2.1.100');
  box.latest = '2.1.101';
  let asked = 0;
  const updates = createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => (asked += 1) === 2, npm: install(box) });
  await updates.check(true);
  updates.want('claude'); await settle(updates);
  assert.deepEqual([asked, works(box), claude(updates).state, notes()], [2, [], 'waiting', []]);
  updates.want('claude'); await settle(updates);
  assert.equal(claude(updates).version, '2.1.101');
});

test('A06-02: ACVX is ended while npm is at work: what goes on without it is waited for, and nothing is installed over it', { timeout: 60_000 }, async () => {
  const box = place('killed', '2.1.100');
  const w = worker(box, { latest: '2.1.101', how: { slow: 3500, script: true } });
  while (!works(box).length) await sleep(10);
  await sleep(300);
  w.child.kill('SIGKILL');
  await w.done;
  assert.equal(npmCopy('claude', null, box.env), null, 'the program is taken apart');
  assert.equal(notes().length, 1);
  box.latest = '2.1.101';
  const next = createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm: install(box) });
  const done = next.recover();
  assert.equal(next.working().id, 'claude', 'messages wait for it');
  await done;
  const at = works(box);
  assert.deepEqual([at.length, at[0].version, at[0].to !== null], [1, '2.1.101', true], 'the one that was at work has finished, and that was all');
  assert.deepEqual([claude(next).version, notes(), existsSync(old())], ['2.1.101', [], false]);
});

test('A06-02: the npm that was left alone does not end: it is given the time of an install, then ended, and the old version is put back', { timeout: 60_000 }, async () => {
  const box = place('stuck', '2.1.100');
  const gone = spawn(process.execPath, ['-e', '']);
  await once(gone, 'exit');
  const left = spawn(process.execPath, [NPM, box.dir, '2.1.101', '{"hang":true}'], { stdio: 'ignore' });
  const at = Date.now();
  while (!works(box).length) await sleep(10);
  mkdirSync(shared, { recursive: true });
  writeFileSync(old(), JSON.stringify({ v: 2, token: 't', id: 'claude', prefix: box.prefix, from: '2.1.100', to: '2.1.101', at, owner: gone.pid, npm: left.pid, npmAt: at }));
  const next = createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm: install(box), installMs: 6000 });
  await next.recover();
  const done = works(box);
  assert.ok(done[1].from - at >= 6000, 'not before the time of an install is over');
  assert.ok(left.exitCode !== null || left.signalCode !== null, 'it is gone');
  assert.deepEqual([done.length, done[1].version, claude(next).version, notes(), existsSync(old())], [2, '2.1.100', '2.1.100', [], false]);
});

test('A06-02: an npm that hangs is ended; one that cannot be ended is not installed over, and the note stays', { timeout: 60_000 }, async () => {
  const box = place('hang', '2.1.100');
  box.latest = '2.1.101';
  const updates = createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm: install(box, (what) => ({ hang: what.endsWith('101') })), installMs: 1500 });
  await updates.check(true);
  updates.want('claude'); await settle(updates);
  assert.match(claude(updates).last.error, /đã trả lại bản cũ/);
  assert.deepEqual([claude(updates).version, notes(), works(box).map((x) => x.version)], ['2.1.100', [], ['2.1.101', '2.1.100']]);

  const calls = [];
  const never = createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm: async (args) => { calls.push(args[0]); return args[0] === 'view' ? { code: 0, out: '2.1.101\n' } : { code: null, out: 'quá thời gian', running: true }; } });
  await never.check(true);
  never.want('claude'); await settle(never);
  assert.deepEqual([calls, notes().length], [['view', 'view', 'view', 'install'].slice(-1 - calls.filter((c) => c === 'view').length), 1]);
  assert.match(claude(never).last.error, /npm chưa dừng hẳn/);
  assert.equal(never.tick(), null, 'not again at once');
  await createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm: install(box) }).recover(); // it is whole after all
  assert.deepEqual([notes(), existsSync(old())], [[], false]);
});

test('A06-02: no network: the old one still works and is said to; its number of another program is not mistaken for npm', async () => {
  const box = place('offline', '2.1.100');
  box.latest = '2.1.101';
  const updates = createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm: async (args) => (args[0] === 'view' ? { code: 0, out: '2.1.101\n' } : { code: 1, out: 'ENOTFOUND registry' }) });
  await updates.check(true);
  updates.want('claude'); await settle(updates);
  assert.match(claude(updates).last.error, /bản cũ vẫn dùng được/);
  assert.deepEqual([claude(updates).version, notes()], ['2.1.100', []]);
  // a note whose npm ended long ago; the system gave the number to a program that goes on (this one)
  mkdirSync(shared, { recursive: true });
  writeFileSync(old(), JSON.stringify({ v: 2, token: 't', id: 'claude', prefix: box.prefix, from: '2.1.100', at: Date.now() - 86_400_000, owner: 1, npm: process.pid, npmAt: Date.now() - 86_400_000 }));
  const t = Date.now();
  await createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm: install(box) }).recover();
  assert.ok(Date.now() - t < 15_000 && !existsSync(old()));
});

test('A06-02: a program is installed anew where an update was cut off: not beside the npm that goes on, and none is ended that may be another program', { timeout: 60_000 }, async () => {
  const box = place('mới', '2.1.100');
  const w = worker(box, { latest: '2.1.101', how: { slow: 2500, script: true } });
  while (!works(box).length) await sleep(10);
  await sleep(300);
  assert.equal(await leftOver(join(root, 'nơi khác nữa'), box.env), true, 'another folder has nothing to do with it');
  w.child.kill('SIGKILL');
  await w.done;
  assert.equal(works(box)[0].to, null);
  assert.equal(await leftOver(box.prefix, box.env), true);
  assert.notEqual(works(box)[0].to, null, 'it was waited for');
  await createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm: install(box) }).recover();
  assert.deepEqual(notes(), []);

  // the time of an install is long over, and which programs run cannot be read: that number may be anybody's
  const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const long = Date.now() - 86_400_000;
  writeFileSync(old(box.env), JSON.stringify({ v: 2, token: 't', id: 'claude', prefix: box.prefix, from: '2.1.101', at: long, owner: 1, npm: other.pid, npmAt: long }));
  assert.equal(await leftOver(box.prefix, box.env, { started: async () => { throw new Error('No process list'); } }), false);
  await sleep(300);
  assert.deepEqual([other.exitCode, other.signalCode], [null, null]);
  // an ACVX up to 2.0.0 is at it: adding an account does not install over it
  writeFileSync(old(box.env), JSON.stringify({ id: 'claude', prefix: box.prefix, from: '2.1.101', at: Date.now(), owner: other.pid }));
  await assert.rejects(installCli('claude', { env: { ...box.env, npm_config_prefix: box.prefix }, log: silent }), /Một ACVX khác đang cài/);
  other.kill();
  writeFileSync(old(box.env), '{}');
});

test('A06-03: another version than asked for, a broken one, and no way back: never said to have worked', { timeout: 60_000 }, async () => {
  const box = place('wrong', '2.1.100');
  box.latest = '2.1.101';
  const attempt = async (how) => {
    const updates = createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm: install(box, how) });
    await updates.check(true);
    updates.want('claude'); await settle(updates);
    return claude(updates);
  };
  for (const how of [{ says: '2.1.1010' }, { says: '2.1.101-beta.1' }, { broken: true }]) {
    const c = await attempt((what) => (what.endsWith('101') ? how : {}));
    assert.deepEqual([c.version, c.last.error, notes()], ['2.1.100', 'bản mới không chạy được, đã trả lại bản cũ', []], JSON.stringify(how));
  }
  const c = await attempt(() => ({ broken: true }));
  assert.match(c.last.error, /không cài lại được bản cũ/);
  assert.equal(notes().length, 1, 'the next start knows of it');
  const next = createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm: install(box) });
  await next.recover();
  assert.deepEqual([claude(next).version, notes()], ['2.1.100', []]);
});

test('A06-03: a program that npm did not install is not touched', async () => {
  const dir = join(root, 'riêng'); mkdirSync(dir);
  const file = join(dir, isWin ? 'claude.cmd' : 'claude');
  writeFileSync(file, isWin ? `@"${process.execPath}" -e "console.log('2.0.0 (Claude Code)')"\n` : '#!/bin/sh\necho "2.0.0 (Claude Code)"\n');
  if (!isWin) chmodSync(file, 0o755);
  forgetBins();
  const env = { ...process.env, PATH: [dir, process.env.PATH ?? process.env.Path].join(delimiter) };
  delete env.Path;
  const calls = [];
  const updates = createCliUpdates({ cfg: () => ({ providers: {} }), env, busy: () => false, auto: () => true, npm: async (args) => { calls.push(args); return { code: 0, out: '9.9.9\n' }; } });
  await updates.check(true);
  updates.want('claude'); await settle(updates);
  updates.tick(); await settle(updates);
  assert.deepEqual([calls.filter((a) => a.join(' ').includes(PKG)), claude(updates).npm, claude(updates).newer, readdirSync(dir)], [[], false, null, [isWin ? 'claude.cmd' : 'claude']]);
});

test('the lock of the folder is the same by whatever path it is reached', async () => {
  const box = place('thật', '2.1.100');
  box.latest = '2.1.101';
  const link = join(root, 'liên kết');
  symlinkSync(box.prefix, link, isWin ? 'junction' : 'dir');
  const lock = () => readdirSync(shared).filter((n) => n.endsWith('.lock'));
  const before = lock();
  const env = { ...box.env, PATH: [isWin ? link : join(link, 'bin'), box.env.PATH].join(delimiter) };
  const a = createCliUpdates({ cfg: () => cfg, env, busy: () => false, npm: install(box) });
  await a.check(true); a.want('claude'); forgetBins(); await settle(a);
  const mine = lock().filter((n) => !before.includes(n));
  assert.equal(mine.length, 1);
  box.latest = '2.1.102';
  const b = createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm: install(box) });
  await b.check(true);
  await aloneIn(join(shared, mine[0]), async () => { b.want('claude'); await settle(b); });
  assert.equal(works(box).length, 1);
});
