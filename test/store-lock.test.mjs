/*
 * Several ACVX at the same stores of undo points, and ACVX ended at any point of its work there: no undo point that
 * was given out is lost, and nothing stays locked. ACVX_ROUNDS=100 runs the numbers of the acceptance plan.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, openSync, closeSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { changes, git, repoFor, snapshot, undo } from '../src/checkpoint.mjs';
import { tidyStore } from '../src/checkpoint-tidy.mjs';
import { loadConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { gitsIn, inStore, isBusy } from '../src/store-lock.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
initAcm({ log: silent });
const cfg = loadConfig();
const ROUNDS = Number(process.env.ACVX_ROUNDS) || 8;
const LONG = ROUNDS >= 100;
const DAY = 86_400_000;
const WORKER = fileURLToPath(new URL('fixtures/store-worker.mjs', import.meta.url));
const small = { file: 1000, total: 3000 };
const noLimits = { file: Infinity, total: Infinity };
const inside = (dir, ...args) => execFileSync('git', [`--git-dir=${repoFor(cfg, dir)}`, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const whole = (dir, msg) => assert.doesNotThrow(() => inside(dir, 'fsck', '--full', '--strict', '--no-dangling'), msg);
const snap = (dir, days = 0) => {
  const at = `${Math.floor((Date.now() - days * DAY) / 1000)} +0700`;
  return snapshot(cfg, dir, `mốc ${days}`, { limits: noLimits, env: { ...process.env, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } });
};
const sha = (dir) => Object.fromEntries(readdirSync(dir).sort().map((n) => [n, createHash('sha1').update(readFileSync(join(dir, n))).digest('hex')]));
/** Runs a worker: { lines, code, signal }. `onLine`: each thing it says. */
function worker(job, o, onLine) {
  const kid = spawn(process.execPath, ['--no-warnings', WORKER, job, JSON.stringify({ hub: cfg.hub, ...o })], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; let err = '';
  kid.stdout.on('data', (d) => { out += d; if (onLine) onLine(String(d)); });
  kid.stderr.on('data', (d) => { err += d; });
  const over = new Promise((ok) => kid.on('close', (code, signal) => ok({ lines: out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)), code, signal, err })));
  return { kid, over };
}
/** `job` for each of `list`, some at a time. */
async function each(list, size, job) {
  const rest = [...list.entries()];
  await Promise.all(Array.from({ length: size }, async () => { for (let x = rest.shift(); x; x = rest.shift()) await job(x[1], x[0]); }));
}

test('A02-02: three processes want one store: never two in it at once, and all of them get their turn', { timeout: 120_000 }, async () => {
  const store = repoFor(cfg, join(root, 'khoá'));
  const ends = await Promise.all([1, 2, 3].map(() => worker('hold', { store, rounds: LONG ? 100 : 25 }).over));
  assert.deepEqual(ends.map((e) => [e.code, e.lines]), [1, 2, 3].map(() => [0, [{ clashes: 0 }]]), ends.map((e) => e.err).join());
  assert.deepEqual(readdirSync(join(cfg.hub, 'checkpoints', 'locks')).filter((n) => !n.endsWith('.lock')), [], 'no note and no request is left');
});

test('A02-03: the lock of a process that is killed is free at once; one that lives keeps it, however long', { timeout: 60_000 }, async () => {
  const store = repoFor(cfg, join(root, 'khoá 2'));
  let held;
  const inIt = new Promise((ok) => { held = ok; });
  const { kid, over } = worker('keep', { store }, held);
  await inIt;
  const note = join(cfg.hub, 'checkpoints', 'locks', readdirSync(join(cfg.hub, 'checkpoints', 'locks')).find((n) => n.endsWith('.lock.json')));
  // an old note is no reason to take it over
  writeFileSync(note, JSON.stringify({ ...JSON.parse(readFileSync(note, 'utf8')), at: Date.now() - 30 * DAY }));
  await assert.rejects(inStore(store, 'tidy', async () => assert.fail('two at once'), { wait: 300, clears: true }), isBusy);
  await assert.rejects(inStore(store, 'snapshot', async () => assert.fail('two at once'), { wait: 300 }), isBusy);
  kid.kill('SIGKILL');
  await over;
  // whether its git has ended cannot be told: nothing is cleared, while a snapshot, which only adds, goes on
  await assert.rejects(inStore(store, 'tidy', async () => assert.fail('not sure'), { clears: true, list: async () => null }), isBusy);
  let runs = 0;
  await inStore(store, 'snapshot', async ({ left }) => { runs += 1; assert.equal(left, true); }, { list: async () => null });
  await inStore(store, 'tidy', async ({ left }) => { runs += 1; assert.equal(left, false); }, { clears: true });
  assert.equal(runs, 2);
});

test('A02-03: what tidied last died and its git may still be clearing: nobody goes in until that is known', async () => {
  const store = repoFor(cfg, join(root, 'khoá 3'));
  await inStore(store, 'tidy', async () => {});
  const note = join(cfg.hub, 'checkpoints', 'locks', `${store.split(/[\\/]/).at(-1)}.lock.json`);
  const left = (what, at = Date.now()) => writeFileSync(note, JSON.stringify({ id: 'x', pid: 1, what, at }));
  left('tidy');
  await assert.rejects(inStore(store, 'snapshot', async () => assert.fail('it may lose what it adds'), { list: async () => null }), isBusy);
  // it is there, then it is gone
  let asked = 0;
  await inStore(store, 'snapshot', async () => {}, { list: async () => ((asked += 1) < 3 ? [2 ** 30] : []) });
  assert.equal(asked, 3);
  // an undo's git writes the project's files: it is waited for, never ended
  left('undo');
  await assert.rejects(inStore(store, 'snapshot', async () => assert.fail('no'), { signal: AbortSignal.timeout(500), list: async () => [process.pid] }), /đã dừng/);
  rmSync(note, { force: true });
});

test('A02-03: Stop while the one who died is still looked at: the next turn has to look again', async () => {
  const store = repoFor(cfg, join(root, 'khoá 4'));
  await inStore(store, 'undo', async () => {});
  const note = join(cfg.hub, 'checkpoints', 'locks', `${store.split(/[\\/]/).at(-1)}.lock.json`);
  writeFileSync(note, JSON.stringify({ id: 'x', pid: 1, what: 'undo', at: Date.now() }));
  const list = async () => [process.pid];
  for (const what of ['snapshot', 'snapshot']) await assert.rejects(inStore(store, what, async () => assert.fail('no'), { signal: AbortSignal.timeout(300), list }), /đã dừng/);
  assert.equal(JSON.parse(readFileSync(note, 'utf8')).what, 'undo');
  await inStore(store, 'snapshot', async ({ left }) => assert.equal(left, true), { list: async () => [] });
  assert.equal(existsSync(note), false);
});

test('A02-01: an older ACVX, which takes no lock, is at work in the store: its git is never ended, and nothing of it is cleared away', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(join(root, 'bản cũ '));
  writeFileSync(join(dir, 'a.txt'), '1');
  await snapshot(cfg, dir);
  const store = repoFor(cfg, dir);
  const lock = join(store, 'index.lock');
  writeFileSync(lock, '');
  const kid = spawn('git', [`--git-dir=${store}`, `--work-tree=${dir}`, 'cat-file', '--batch'], { cwd: dir, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
  const over = new Promise((ok) => { kid.once('close', ok); });
  let ended = false;
  over.then(() => { ended = true; });
  writeFileSync(join(dir, 'a.txt'), '2');
  await assert.rejects(snapshot(cfg, dir, 'x', { signal: AbortSignal.timeout(5000) }), /đã dừng/); // longer than a git without its ACVX is given
  assert.deepEqual([ended, existsSync(lock)], [false, true]);
  // the list of processes cannot be read: the lock is new, so somebody may be at it; one of hours ago is not
  const doubt = { list: async () => null, doubt: () => Date.now() };
  await assert.rejects(inStore(store, 'snapshot', async () => assert.fail('no'), doubt), isBusy);
  await inStore(store, 'snapshot', async ({ left }) => assert.equal(left, true), { ...doubt, doubt: () => Date.now() - 3 * 3_600_000 });
  kid.stdin.end();
  await over;
  assert.ok((await snapshot(cfg, dir)).id ?? true, 'it is over: the store is used again');
  assert.equal(existsSync(lock), false);
  whole(dir);
});

test('A02-03: the gits at work in a store are found by the store they name', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(join(root, 'dự án git '));
  writeFileSync(join(dir, 'a.txt'), '1');
  await snapshot(cfg, dir);
  assert.deepEqual(await gitsIn(repoFor(cfg, dir)), []);
  const kid = spawn('git', [`--git-dir=${repoFor(cfg, dir)}`, `--work-tree=${dir}`, 'cat-file', '--batch'], { cwd: dir, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
  await new Promise((ok) => { kid.once('spawn', ok); });
  const over = new Promise((ok) => { kid.once('close', ok); });
  assert.ok((await gitsIn(repoFor(cfg, dir))).length > 0);
  assert.deepEqual(await gitsIn(repoFor(cfg, join(root, 'khác'))), [], 'not those of another');
  kid.stdin.end();
  await over;
});

test(`A02-02: snapshots in one process, tidying in another, ${ROUNDS} rounds: every snapshot given out is there and right`, { timeout: 600_000 }, async () => {
  const lanes = 4;
  await Promise.all(Array.from({ length: lanes }, async () => {
    const dir = mkdtempSync(join(root, 'hai bên '));
    writeFileSync(join(dir, 'a.txt'), 'đầu\n');
    await snapshot(cfg, dir);
    const until = `${dir}.xong`;
    const tidier = worker('tidy', { dir, rounds: 1, until });
    const s = await worker('snap', { dir, rounds: Math.ceil(ROUNDS / lanes) }).over;
    writeFileSync(until, '');
    const t = await tidier.over;
    assert.deepEqual([s.code, t.code], [0, 0], s.err + t.err);
    assert.deepEqual(Object.keys(t.lines[0]).filter((k) => !['less', 'packed', 'null', 'busy', 'đã dừng'].includes(k)), [], JSON.stringify(t.lines[0]));
    whole(dir);
    const ids = s.lines;
    assert.equal(ids.length, Math.ceil(ROUNDS / lanes));
    for (const [i, x] of ids.entries()) {
      if (i) assert.deepEqual((await changes(cfg, dir, ids[i - 1].id, x.id)).map((f) => f.path).filter((p) => p !== 'v.bin'), ['a.txt'], `round ${i}`);
      if (i < ids.length - 1) continue;
      writeFileSync(join(dir, 'a.txt'), 'sau\n');
      const post = await snapshot(cfg, dir);
      assert.deepEqual((await undo(cfg, dir, x.id, post)).conflicts, []);
      assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), x.body);
    }
  }));
});

test(`A02-02: two processes tidy one store, ${ROUNDS} rounds: only one is at it, and nothing kept is lost`, { timeout: 600_000 }, async () => {
  const lanes = 4;
  await Promise.all(Array.from({ length: lanes }, async () => {
    const dir = mkdtempSync(join(root, 'hai lần dọn '));
    const ids = [];
    for (const n of [9, 8, 7, 6, 5]) { writeFileSync(join(dir, 'a.txt'), `${n}\n`); writeFileSync(join(dir, 'v.bin'), Buffer.alloc(5000, String(n))); ids.push(await snap(dir, n)); }
    const ends = await Promise.all([1, 2].map(() => worker('tidy', { dir, rounds: Math.ceil(ROUNDS / lanes), expire: 'now' }).over));
    for (const e of ends) assert.deepEqual([e.code, Object.keys(e.lines[0]).filter((k) => !['less', 'packed', 'null', 'busy', 'đã dừng'].includes(k))], [0, []], e.err + JSON.stringify(e.lines));
    assert.ok(ends.some((e) => e.lines[0].less), 'it was made smaller');
    whole(dir);
    assert.deepEqual((await undo(cfg, dir, ids[3], ids[4])).conflicts, []);
    assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), '6\n');
    assert.deepEqual(readFileSync(join(dir, 'v.bin')), Buffer.alloc(5000, '6'));
  }));
});

let n = 0;
/** A project with a store that has something to clear, to be copied for each case. */
async function pattern() {
  const dir = mkdtempSync(join(root, 'mẫu '));
  const put = (files) => { for (const [n, t] of Object.entries(files)) writeFileSync(join(dir, n), t); };
  put({ 'a.txt': 'một\n', 'v.bin': Buffer.alloc(5000, 'v') });
  await snap(dir, 9);
  for (const days of [8, 7, 6]) { put({ 'b.txt': `${days}\n` }); await snap(dir, days); }
  const want = sha(dir);
  const pre = await snap(dir, 5);
  put({ 'a.txt': 'hai\n', 'b.txt': 'lượt\n', 'w.bin': Buffer.alloc(4000, 'w') });
  const post = await snap(dir, 4);
  return {
    pre, post, want,
    async copy() {
      const to = join(root, `ca ${n += 1}`);
      cpSync(dir, to, { recursive: true, preserveTimestamps: true });
      cpSync(repoFor(cfg, dir), repoFor(cfg, to), { recursive: true, preserveTimestamps: true });
      // git takes a copied file for a touched one until it has looked into it
      execFileSync('git', [`--git-dir=${repoFor(cfg, to)}`, `--work-tree=${to}`, 'update-index', '-q', '--refresh'], { cwd: to });
      return to;
    },
  };
}
/** After what happened to it: the store takes snapshots, is whole, and the last turn is undone to the byte. */
async function fine(dir, { pre, post, want }, msg) {
  const now = await snapshot(cfg, dir, 'sau');
  whole(dir, msg);
  assert.deepEqual(await changes(cfg, dir, post, now), [], msg);
  const r = await undo(cfg, dir, pre, post);
  assert.deepEqual([r.conflicts, r.large], [[], []], msg);
  assert.deepEqual(sha(dir), want, msg);
  const left = readdirSync(repoFor(cfg, dir), { recursive: true }).filter((f) => /\.lock$|acvx-(marks|reindex)/.test(f));
  assert.deepEqual(left, [], msg);
}

test('A02-03: tidying killed before, during or after each git it runs: the store is whole and the turn is undone to the byte', { timeout: 600_000 }, async () => {
  const p = await pattern();
  const through = await worker('tidyDie', { dir: await p.copy(), at: 0 }).over;
  const { done, calls } = through.lines[0];
  assert.equal(done, 'less');
  const all = Array.from({ length: calls }, (_, i) => ['before', 'during', 'after'].map((when) => ({ at: i + 1, when }))).flat();
  // the ones around the change of the references always, the others in turn
  const cases = LONG ? all : all.filter((c, i) => i % 11 === 0 || (c.at > calls - 6 && c.when === 'during'));
  await each(cases, 5, async (c) => {
    const dir = await p.copy();
    const e = await worker('tidyDie', { dir, ...c }).over;
    assert.ok(e.signal === 'SIGKILL' || e.code !== 0, 'it was killed');
    await fine(dir, p, `${c.when} call ${c.at} of ${calls}`);
    assert.ok(['less', 'packed', null].includes(await tidyStore(repoFor(cfg, dir), { cwd: dir, limits: small, worth: 1 })), 'and it can be tidied');
  });
});

test('A02-03: no more room on the disk at any of its steps: tidying ends with the reason, nothing is lost, and it works later', { timeout: 600_000 }, async () => {
  const p = await pattern();
  let calls = 0;
  await tidyStore(repoFor(cfg, await p.copy()), { limits: small, worth: 1, call: (...a) => { calls += 1; return git(...a); } });
  const cases = Array.from({ length: calls }, (_, i) => i + 1).filter((n) => LONG || n % 5 === 0 || n > calls - 6);
  await each(cases, 5, async (at) => {
    const dir = await p.copy();
    let done = 0;
    const call = (...a) => { done += 1; return done === at ? Promise.reject(new Error('fatal: write error: No space left on device')) : git(...a); };
    await assert.rejects(tidyStore(repoFor(cfg, dir), { cwd: dir, limits: small, worth: 1, call }), /No space left/);
    await fine(dir, p, `call ${at} of ${calls}`);
  });
});

test('A02-03: a snapshot killed at any moment, or cut off by the power: the next one works', { timeout: 300_000 }, async () => {
  const dirs = await Promise.all((LONG ? Array.from({ length: 40 }, (_, i) => 60 + i * 15) : [120, 200, 280, 360]).map(async (ms) => {
    const dir = mkdtempSync(join(root, 'chụp dở '));
    for (let i = 0; i < 150; i += 1) writeFileSync(join(dir, `${i}.txt`), `${i} ${'x'.repeat(2000)}`);
    return { dir, ms };
  }));
  await each(dirs, 5, async ({ dir, ms }) => {
    await worker('snapDie', { dir, ms }).over;
    const pre = await snapshot(cfg, dir);
    const want = sha(dir);
    // the power went: git's locks are there, and no note says who had them
    writeFileSync(join(repoFor(cfg, dir), 'index.lock'), '');
    writeFileSync(join(repoFor(cfg, dir), 'refs', 'acm', 'latest.lock'), '');
    writeFileSync(join(dir, '1.txt'), 'đổi');
    rmSync(join(dir, '2.txt'));
    const post = await snapshot(cfg, dir);
    whole(dir, `${ms} ms`);
    assert.equal((await changes(cfg, dir, pre, post)).length, 2);
    await undo(cfg, dir, pre, post);
    assert.deepEqual(sha(dir), want, `${ms} ms`);
  });
});

test('A02-03: an undo killed halfway is asked for again and goes on to the end', { timeout: 300_000 }, async () => {
  await each(LONG ? Array.from({ length: 30 }, (_, i) => 150 + i * 25) : [250, 400, 550], 3, async (ms) => {
    const dir = mkdtempSync(join(root, 'hoàn tác dở '));
    for (let i = 0; i < 300; i += 1) writeFileSync(join(dir, `${i}.txt`), `${i} trước`);
    const pre = await snapshot(cfg, dir);
    const want = sha(dir);
    for (let i = 0; i < 300; i += 1) if (i % 3) writeFileSync(join(dir, `${i}.txt`), `${i} sau`); else rmSync(join(dir, `${i}.txt`));
    for (let i = 0; i < 50; i += 1) writeFileSync(join(dir, `mới ${i}.txt`), 'của lượt');
    const post = await snapshot(cfg, dir);
    await worker('undoDie', { dir, pre, post, ms }).over;
    const r = await undo(cfg, dir, pre, post);
    assert.deepEqual([r.conflicts, r.restored.length, r.removed.length], [[], 300, 50], `${ms} ms`);
    assert.deepEqual(sha(dir), want, `${ms} ms`);
  });
});

test('A02-03: a file the undo had only begun to write is written by the next one; what you did meanwhile stays', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(join(root, 'ghi dở '));
  const write = (text) => { for (const n of ['rỗng', 'một nửa', 'chưa có', 'bạn sửa', 'xong', 'bạn xoá trắng']) writeFileSync(join(dir, `${n}.txt`), `${n} ${text}`); };
  write('trước, và dài hơn');
  const pre = await snapshot(cfg, dir);
  write('sau');
  const post = await snapshot(cfg, dir);
  // the undo ended while git was writing
  const note = join(repoFor(cfg, dir), 'acvx-undo');
  writeFileSync(note, JSON.stringify({ [pre]: ['rỗng.txt', 'một nửa.txt', 'chưa có.txt', 'bạn sửa.txt', 'xong.txt'], [post]: ['x'] }));
  for (const [n, text] of [['rỗng', ''], ['một nửa', 'một nửa trư'], ['bạn sửa', 'của bạn'], ['xong', 'xong trước, và dài hơn'], ['bạn xoá trắng', '']]) writeFileSync(join(dir, `${n}.txt`), text);
  rmSync(join(dir, 'chưa có.txt'));
  const r = await undo(cfg, dir, pre, post);
  assert.deepEqual([r.conflicts.sort(), r.restored.sort()], [['bạn sửa.txt', 'bạn xoá trắng.txt'], ['chưa có.txt', 'một nửa.txt', 'rỗng.txt', 'xong.txt']]);
  for (const n of ['rỗng', 'một nửa', 'chưa có', 'xong']) assert.equal(readFileSync(join(dir, `${n}.txt`), 'utf8'), `${n} trước, và dài hơn`);
  assert.deepEqual(['bạn sửa', 'bạn xoá trắng'].map((n) => readFileSync(join(dir, `${n}.txt`), 'utf8')), ['của bạn', '']);
  assert.deepEqual(JSON.parse(readFileSync(note, 'utf8')), { [post]: ['x'] });
});

test('A02-03: a file nobody can read at the snapshot is only noted: undoing the turn does not put older content in its place', { timeout: 60_000, skip: process.platform !== 'win32' && process.getuid?.() === 0 }, async () => {
  const dir = mkdtempSync(join(root, 'đang khoá '));
  const file = join(dir, 'sổ.txt');
  writeFileSync(file, 'cũ');
  writeFileSync(join(dir, 'a.txt'), '1');
  await snapshot(cfg, dir);
  writeFileSync(file, 'bạn vừa sửa');
  // held by another program
  const EXLOCK = 0x10000000;
  let fd = null;
  if (process.platform === 'win32') fd = openSync(file, 2 | EXLOCK); else execFileSync('chmod', ['000', file]);
  let pre;
  try { pre = await snapshot(cfg, dir); } finally { if (fd !== null) closeSync(fd); else execFileSync('chmod', ['644', file]); }
  writeFileSync(file, 'của lượt');
  writeFileSync(join(dir, 'a.txt'), '2');
  const post = await snapshot(cfg, dir);
  const r = await undo(cfg, dir, pre, post);
  assert.deepEqual([r.restored, r.large], [['a.txt'], ['sổ.txt']]);
  assert.equal(readFileSync(file, 'utf8'), 'của lượt', 'not "cũ", which was not there before the turn either');
});

test('A02: a data folder where locks do not work: snapshots go on as before, clearing does not', async () => {
  const dir = mkdtempSync(join(root, 'không khoá '));
  writeFileSync(join(dir, 'a.txt'), '1');
  const pre = await snapshot(cfg, dir);
  const file = join(cfg.hub, 'checkpoints', 'locks', `${repoFor(cfg, dir).split(/[\\/]/).at(-1)}.lock`);
  rmSync(file, { force: true });
  mkdirSync(file); // SQLite cannot open it
  writeFileSync(join(dir, 'a.txt'), '2');
  const post = await snapshot(cfg, dir);
  assert.deepEqual((await undo(cfg, dir, pre, post)).restored, ['a.txt']);
  await assert.rejects(tidyStore(repoFor(cfg, dir), { cwd: dir, limits: small, worth: 1 }));
  assert.ok(existsSync(repoFor(cfg, dir)));
});
