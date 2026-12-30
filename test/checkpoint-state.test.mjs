/*
 * When is a folder recorded? Only once a snapshot of it has its name. git writes its index when it has read the files, so
 * a first snapshot that ended behind that point looked finished, and the next one had neither its time nor its Stop.
 * Here it is ended at every step, and the name itself is missing, packed away, damaged, or cannot be asked for.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess, { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';

import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
const real = childProcess.spawn;
const verb = (args) => args.find((a, i) => i > 0 && !a.startsWith('-') && args[i - 1] !== '-c');
const HANG = ['-e', 'setInterval(() => {}, 1000)'];
let plan = null; // (what, args, more) -> a stand-in for that git, or nothing
const kids = []; // every program started for a git, as the object that saw it begin: its number can be another's later
childProcess.spawn = (cmd, args, more) => {
  if (cmd !== 'git') return real(cmd, args, more);
  const kid = plan?.(verb(args), args, more) ?? real(cmd, args, more);
  let ended = false; kid.once('close', () => { ended = true; });
  kids.push({ what: verb(args), kid, over: () => ended });
  return kid;
};
syncBuiltinESMExports();
const limits = [];
const timer = globalThis.setTimeout;
globalThis.setTimeout = Object.assign((fn, ms, ...x) => { if (x[0] === 'git chạy quá lâu') limits.push([kids.length, ms]); return timer(fn, ms, ...x); }, timer);
/** The time limits given since `limits` was emptied: [what, ms]. The limit is set right after the program was started, so before it is in `kids`. */
const given = (from) => limits.map(([n, ms]) => [kids[n]?.what ?? kids[n - 1]?.what, ms]).slice(from);

const { changes, neverRecorded, repoFor, snapshot, undo } = await import('../src/checkpoint.mjs');
const { initAcm } = await import('../src/profiles.mjs');
const cfg = initAcm({ log: silent });

const project = () => { const dir = mkdtempSync(join(root, 'trạng thái ')); writeFileSync(join(dir, 'a.txt'), 'một\n'); return dir; };
const gitOf = (dir, ...args) => execFileSync('git', [`--git-dir=${repoFor(cfg, dir)}`, `--work-tree=${dir}`, ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const soon = async (p, ms = 20_000) => { let t; try { return await Promise.race([p, new Promise((_, no) => { t = timer(() => no(new Error('it still waits')), ms); })]); } finally { clearTimeout(t); } };
const locks = (dir) => { const at = repoFor(cfg, dir); const all = []; for (const d of ['', 'refs/acm', 'objects/pack']) try { all.push(...readdirSync(join(at, d)).filter((n) => /\.lock$|^tmp_|^\.tmp-/.test(n))); } catch { /* none */ } return all; };
const changed = async (dir, pre) => { writeFileSync(join(dir, 'a.txt'), `khác ${Math.random()}\n`); return (await changes(cfg, dir, pre, await snapshot(cfg, dir))).map((f) => `${f.status} ${f.path}`); };
/** At that git a stand-in that does not end; with `then`, only after the real one did its work. */
function hangAt(what, { then = false } = {}) {
  let begun; const at = new Promise((ok) => { begun = ok; });
  plan = (now, args, more) => {
    if (now !== what) return null;
    if (then) execFileSync('git', args, { ...more, stdio: ['ignore', 'ignore', 'ignore'] });
    setImmediate(begun);
    return real(process.execPath, HANG, more);
  };
  return at;
}

for (const [name, what, then] of [
  ['while the files are listed', 'ls-files', false], ['while they are read', 'add', false], ['right after they were read', 'add', true],
  ['before the tree', 'write-tree', false], ['before the snapshot is made', 'commit-tree', false], ['before it has its name', 'update-ref', false],
]) {
  test(`the first snapshot is stopped ${name}: nothing of it runs on or stays in the way, and the folder still counts as never recorded`, async () => {
    const dir = project(); const ctl = new AbortController(); const from = kids.length;
    const begun = hangAt(what, { then });
    const taken = snapshot(cfg, dir, 'x', { signal: ctl.signal });
    await soon(begun); plan = null;
    const t0 = performance.now(); ctl.abort();
    await assert.rejects(soon(taken), /đã dừng/);
    assert.ok(performance.now() - t0 < 10_000, 'Stop does not wait for the time limit');
    assert.ok(kids.slice(from).every((k) => k.over()), 'every git of it has ended');
    assert.deepEqual(locks(dir), []);
    assert.equal(neverRecorded(cfg, dir), true);
    const mark = limits.length; const pre = await snapshot(cfg, dir);
    const add = given(mark).find(([w]) => w === 'add')[1];
    assert.ok(add > 29 * 60_000 && add <= 30 * 60_000, `the next one has the time of a first one: ${add}`);
    assert.equal(neverRecorded(cfg, dir), false);
    assert.deepEqual(await changed(dir, pre), ['M a.txt']);
  });
}

test('stopped just after it got its name: it is there, and said to be', async () => {
  const dir = project(); const ctl = new AbortController();
  const begun = hangAt('update-ref', { then: true });
  const taken = snapshot(cfg, dir, 'x', { signal: ctl.signal });
  await soon(begun); plan = null; ctl.abort();
  const id = await soon(taken);
  assert.equal(gitOf(dir, 'rev-parse', 'refs/acm/latest'), id);
  assert.equal(neverRecorded(cfg, dir), false); assert.deepEqual(locks(dir), []);
  assert.deepEqual(await changed(dir, id), ['M a.txt']);
});

test('stopped while it waits for another chat\'s: that one goes on, and this one starts no git', async () => {
  const dir = project(); const mine = new AbortController(); const other = new AbortController();
  const begun = hangAt('add');
  const first = snapshot(cfg, dir, 'x', { signal: other.signal });
  await soon(begun);
  const steps = []; const second = snapshot(cfg, dir, 'y', { signal: mine.signal, onStep: (s) => steps.push(s) });
  const from = kids.length; mine.abort();
  await assert.rejects(soon(second, 3000), /đã dừng/);
  assert.deepEqual(steps, ['lock']); assert.equal(kids.length, from);
  plan = null; other.abort(); await assert.rejects(soon(first), /đã dừng/);
  // the queue behind it is not stuck
  assert.match(await soon(snapshot(cfg, dir)), /^[0-9a-f]{40}$/);
});

test('two chats begin there at once: the second has a snapshot too, not the time of a first one', async () => {
  const dir = project();
  const [a, b] = await Promise.all([snapshot(cfg, dir, 'x'), snapshot(cfg, dir, 'y')]);
  assert.equal(a, b);
  assert.equal(neverRecorded(cfg, dir), false);
});

test('all of a first snapshot has one time limit, the attempt after a silent end too', async () => {
  const dir = project(); const mark = limits.length; let cut = 0;
  plan = (what, args, more) => (what === 'write-tree' && !cut++ ? real(process.execPath, ['-e', 'setTimeout(() => process.exit(1), 600)'], more) : null);
  await snapshot(cfg, dir); plan = null;
  const ms = given(mark).filter(([w]) => ['add', 'write-tree', 'commit-tree', 'update-ref'].includes(w)).map(([, v]) => v);
  assert.ok(ms.length >= 6, String(ms));
  assert.ok(ms.every((v, i) => !i || v <= ms[i - 1]), `it only gets less: ${ms}`);
  assert.ok(ms[0] - ms.at(-1) >= 600, `the time of the first attempt counts: ${ms}`);
});

test('its time is up: it ends, and says so', async () => {
  const dir = project(); hangAt('add');
  await assert.rejects(soon(snapshot(cfg, dir, 'x', { timeout: 1500 })), /git chạy quá lâu/); plan = null;
  assert.equal(neverRecorded(cfg, dir), true); assert.deepEqual(locks(dir), []);
  await snapshot(cfg, dir);
});

test('the name is among the packed ones: recorded, and the next snapshot goes on from it', async () => {
  const dir = project(); const pre = await snapshot(cfg, dir);
  gitOf(dir, 'pack-refs', '--all', '--prune');
  assert.equal(existsSync(join(repoFor(cfg, dir), 'refs', 'acm', 'latest')), false);
  assert.equal(neverRecorded(cfg, dir), false);
  writeFileSync(join(dir, 'a.txt'), 'hai\n');
  const mark = limits.length; const post = await snapshot(cfg, dir);
  assert.equal(given(mark).find(([w]) => w === 'add')[1], 120_000);
  assert.equal(gitOf(dir, 'log', '-1', '--format=%P', post), pre);
});

for (const [name, text] of [['empty, as after a power cut', ''], ['full of zero bytes', '\0'.repeat(41)], ['not a name', 'rác\n'], ['the name of a snapshot that is gone', `${'1'.repeat(40)}\n`]]) {
  test(`the name of the latest snapshot is ${name}: it is said, kept aside, and the turn has its snapshot`, async () => {
    const dir = project(); const pre = await snapshot(cfg, dir);
    const at = repoFor(cfg, dir); writeFileSync(join(at, 'refs', 'acm', 'latest'), text);
    writeFileSync(join(dir, 'a.txt'), 'hai\n');
    const said = []; const post = await snapshot(cfg, dir, 'x', { onBroken: (e) => said.push(e.code) });
    assert.deepEqual(said, ['STORE_REF']);
    assert.equal(readFileSync(join(at, readdirSync(at).find((n) => n.startsWith('acvx-latest-'))), 'utf8'), text);
    assert.deepEqual((await changes(cfg, dir, pre, post)).map((f) => `${f.status} ${f.path}`), ['M a.txt'], 'what was recorded before can still be looked at');
    assert.equal((await undo(cfg, dir, pre, post)).restored.length, 1);
    said.length = 0; await snapshot(cfg, dir, 'x', { onBroken: (e) => said.push(e.code) }); assert.deepEqual(said, []);
  });
}

test('damaged, and git still has an older one packed: the snapshots go on from that', async () => {
  const dir = project(); const pre = await snapshot(cfg, dir); gitOf(dir, 'pack-refs', '--all', '--prune');
  writeFileSync(join(dir, 'a.txt'), 'hai\n'); await snapshot(cfg, dir);
  writeFileSync(join(repoFor(cfg, dir), 'refs', 'acm', 'latest'), '');
  writeFileSync(join(dir, 'a.txt'), 'ba\n');
  assert.equal(gitOf(dir, 'log', '-1', '--format=%P', await snapshot(cfg, dir)), pre);
});

test('git cannot look for another reason: said as it is, nothing is recorded, the name stays', async () => {
  const dir = project(); const pre = await snapshot(cfg, dir); writeFileSync(join(dir, 'a.txt'), 'hai\n');
  plan = (what, args, more) => (what === 'log' ? real(process.execPath, ['-e', 'console.error("fatal: detected dubious ownership"); process.exit(128)'], more) : null);
  const from = kids.length;
  await assert.rejects(snapshot(cfg, dir), (e) => e.code === 'STORE_REF' && /dubious ownership/.test(e.message)); plan = null;
  assert.ok(!kids.slice(from).some((k) => k.what === 'add'));
  assert.equal(gitOf(dir, 'rev-parse', 'refs/acm/latest'), pre);
  await snapshot(cfg, dir);
});

test('the disk is full: git\'s own words, no second attempt, and it goes on once there is room', async () => {
  const dir = project(); const from = kids.length;
  plan = (what, args, more) => (what === 'add' ? real(process.execPath, ['-e', 'console.error("fatal: unable to write new index file: No space left on device"); process.exit(128)'], more) : null);
  await assert.rejects(snapshot(cfg, dir), /No space left on device/); plan = null;
  assert.equal(kids.slice(from).filter((k) => k.what === 'add').length, 1);
  assert.equal(neverRecorded(cfg, dir), true);
  await snapshot(cfg, dir); assert.equal(neverRecorded(cfg, dir), false);
});

test('a silent end: which git, its code and its signal are kept for both attempts, and nobody is blamed', async () => {
  const dir = project(); const kept = () => readFileSync(join(repoFor(cfg, dir), 'acvx-cuts'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  await snapshot(cfg, dir); writeFileSync(join(dir, 'a.txt'), 'hai\n');
  let n = 0; plan = (what, args, more) => (what === 'add' && !n++ ? real(process.execPath, ['-e', 'process.exit(1)'], more) : null);
  await snapshot(cfg, dir); plan = null;
  assert.deepEqual(kept().map(({ at, ...x }) => x), [{ attempt: 1, what: 'add', code: 1, signal: null }]);
  writeFileSync(join(dir, 'a.txt'), 'ba\n');
  n = 0; plan = (what, args, more) => (what === 'add' ? real(process.execPath, ['-e', `process.exit(${n++ ? 3 : 1})`], more) : null);
  await assert.rejects(snapshot(cfg, dir), (e) => /thoát mã 3/.test(e.message) && /thoát mã 1/.test(e.message) && !/taskkill/i.test(e.message) && e.ends.map((x) => x.code).join() === '1,3'); plan = null;
  assert.deepEqual(kept().map((x) => `${x.attempt}:${x.code}`), ['1:1', '1:1', '2:3']);
});

test('Stop and a silent end together: not taken anew', async () => {
  const dir = project(); const ctl = new AbortController(); const from = kids.length;
  plan = (what, args, more) => { if (what !== 'add') return null; const kid = real(process.execPath, ['-e', 'process.exit(1)'], more); kid.once('exit', () => ctl.abort()); return kid; };
  await assert.rejects(soon(snapshot(cfg, dir, 'x', { signal: ctl.signal }))); plan = null;
  assert.equal(kids.slice(from).filter((k) => k.what === 'add').length, 1);
});
