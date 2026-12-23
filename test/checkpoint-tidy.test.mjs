import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createCipheriv, createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { changes, fileDiff, folderOf, git as storeGit, repoFor, snapshot, undo } from '../src/checkpoint.mjs';
import { previewStore, tidyStore, tooMuch } from '../src/checkpoint-tidy.mjs';
import { loadConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
initAcm({ log: silent });
const cfg = loadConfig();

const DAY = 86_400_000;
const noLimits = { file: Infinity, total: Infinity };
const FILM = process.platform === 'win32' ? 'phim hay.mp4' : 'phim "hay"\\\n.mp4';
const small = { file: 1000, total: 3000 };
const noise = (n) => createCipheriv('aes-128-ctr', Buffer.alloc(16), Buffer.alloc(16, n % 251)).update(Buffer.alloc(n)); // git cannot make it smaller
const shown = (list) => list.map((f) => `${f.status} ${f.path}${f.large ? ' (large)' : ''}`).sort();
const size = (d) => readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(join(d, e.name)) : statSync(join(d, e.name)).size), 0);
const git = (dir, ...args) => execFileSync('git', [`--git-dir=${repoFor(cfg, dir)}`, ...args], { encoding: 'utf8' });
const whole = (dir) => assert.doesNotThrow(() => git(dir, 'fsck', '--full', '--strict', '--no-dangling'));
/** A snapshot as of `days` ago. */
const snap = (dir, days = 0, limits = noLimits) => {
  const at = `${Math.floor((Date.now() - days * DAY) / 1000)} +0700`;
  return snapshot(cfg, dir, `mốc ${days}`, { limits, env: { ...process.env, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } });
};
function project(files = {}) {
  const dir = mkdtempSync(join(root, 'dự án '));
  for (const [name, text] of Object.entries({ 'a.txt': 'một\n', ...files })) { mkdirSync(join(dir, name, '..'), { recursive: true }); writeFileSync(join(dir, name), text); }
  return dir;
}
const past = new Date(Date.now() - 60_000);
const settle = (dir, ...names) => { for (const n of names) utimesSync(join(dir, n), past, past); };
/** As many small changes as are always kept: what came before them is no longer among the last. */
const later = async (dir, days = 2) => { for (const n of [1, 2, 3]) { writeFileSync(join(dir, 'sau.txt'), `${n}\n`); await snap(dir, days); } };
/** Every file of a store with what is in it: nothing at all has changed when it is the same. */
const print = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? print(join(d, e.name)) : [`${join(d, e.name)} ${createHash('sha1').update(readFileSync(join(d, e.name))).digest('hex')}`])).sort();

test('tidy: what an older ACVX copied whole becomes a note, and turns on text can still be undone', async () => {
  const dir = project({ [FILM]: noise(300_000), 'nhỏ/ảnh.png': noise(900) });
  settle(dir, FILM);
  const pre = await snap(dir, 3);
  writeFileSync(join(dir, 'a.txt'), 'hai\n');
  writeFileSync(join(dir, 'mới.txt'), 'của lượt\n');
  const post = await snap(dir, 3);
  const store = repoFor(cfg, dir);
  const before = size(store);
  assert.equal(await tidyStore(store, { cwd: dir, limits: small }), 'less');
  assert.ok(size(store) < before - 290_000, `${before} -> ${size(store)}`);
  whole(dir);
  assert.deepEqual(shown(await changes(cfg, dir, pre, post)), ['A mới.txt', 'M a.txt'], 'by the names the chat has');
  assert.match((await fileDiff(cfg, dir, pre, post, 'a.txt')).text, /^-một$/m);
  // the note is the one a snapshot writes for it now, so it is not copied again and does not show as changed
  const now = await snap(dir, 0, small);
  assert.deepEqual(await changes(cfg, dir, post, now), []);
  assert.ok(size(store) < before - 290_000);
  assert.equal(await tidyStore(store, { cwd: dir, limits: small }), null, 'nothing more to do');
  const r = await undo(cfg, dir, pre, post);
  assert.deepEqual([r.restored, r.removed, r.conflicts], [['a.txt'], ['mới.txt'], []]);
  assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'một\n');
  assert.equal(statSync(join(dir, FILM)).size, 300_000);
});

test('tidy: a turn that changed a large file still says so, and undoing it leaves the file alone', async () => {
  const dir = project({ 'v.bin': noise(5000) });
  const pre = await snap(dir, 3);
  writeFileSync(join(dir, 'v.bin'), noise(6000));
  writeFileSync(join(dir, 'a.txt'), 'hai\n');
  const post = await snap(dir, 3);
  rmSync(join(dir, 'v.bin'));
  const without = await snap(dir, 2);
  await later(dir);
  await tidyStore(repoFor(cfg, dir), { cwd: dir, limits: small });
  assert.deepEqual(shown(await changes(cfg, dir, pre, post)), ['M a.txt', 'M v.bin (large)']);
  assert.deepEqual(shown(await changes(cfg, dir, post, without)), ['D v.bin (large)']);
  assert.deepEqual((await undo(cfg, dir, pre, post)).large, ['v.bin']);
  assert.ok(!existsSync(join(dir, 'v.bin')));
});

test('tidy: above the size in all, the largest go first; what the last day changed stays', async () => {
  const sizes = [['a', 10], ['b', 900], ['c', 500], ['d', 2000], ['e', Infinity], ['f', 5000]];
  assert.deepEqual([...tooMuch(sizes, new Set(), { file: 3000, most: 1500 })].sort(), ['d', 'e', 'f']);
  assert.deepEqual([...tooMuch(sizes, new Set(['d', 'e', 'f']), { file: 3000, most: 1500 })], ['e'], 'one of over 4 GB cannot be kept');
  assert.deepEqual([...tooMuch(sizes.slice(0, 3), new Set(), { file: 3000, most: 1500 })], []);

  const dir = project({ x1: noise(900), x2: noise(800), x3: noise(700) });
  settle(dir, 'x1', 'x2', 'x3');
  await snap(dir, 3);
  writeFileSync(join(dir, 'x3'), noise(950));
  const pre = await snap(dir, 0.2);
  rmSync(join(dir, 'x3'));
  const post = await snap(dir, 0.1);
  await tidyStore(repoFor(cfg, dir), { cwd: dir, limits: small, most: 1900 });
  await undo(cfg, dir, pre, post);
  assert.deepEqual(readFileSync(join(dir, 'x3')), noise(950), 'today’s turn is undone whole');
  const at = await snap(dir, 0, small);
  assert.deepEqual(await changes(cfg, dir, at, await snap(dir, 0, small)), []);
});

test('A02-01/A02-04: the last three changes can be undone however old and large they are; what that is above the limit is told', async () => {
  const dir = project({ 'v.bin': noise(5000), 'yên.bin': noise(7000) });
  settle(dir, 'v.bin', 'yên.bin');
  await snap(dir, 90);
  writeFileSync(join(dir, 'a.txt'), 'hai\n');
  const pre = await snap(dir, 80);
  writeFileSync(join(dir, 'v.bin'), noise(6000));
  const one = await snap(dir, 70);
  rmSync(join(dir, 'v.bin'));
  const two = await snap(dir, 60);
  writeFileSync(join(dir, 'w.bin'), noise(4000));
  const post = await snap(dir, 50);
  const store = repoFor(cfg, dir);
  let over = null;
  // the file no change touched goes (it lies in the project itself), the three that were changed stay
  assert.equal(await tidyStore(store, { cwd: dir, limits: small, most: 1000, worth: 1, expire: 'now', over: (n) => { over = n; } }), 'less');
  assert.ok(over >= 14_000 && over < 15_000, `${over} above the limit`);
  whole(dir);
  assert.equal(git(dir, 'rev-list', '--count', 'refs/acm/latest').trim(), '4', 'the point before them too');
  for (const [from, to, large] of [[two, post, null], [one, two, 6000], [pre, one, 5000]]) {
    const r = await undo(cfg, dir, from, to);
    assert.deepEqual([r.conflicts, r.large], [[], []]);
    if (large) assert.deepEqual(readFileSync(join(dir, 'v.bin')), noise(large));
  }
  assert.deepEqual(readFileSync(join(dir, 'yên.bin')), noise(7000));
});

/** The room the loose objects of a store take on the disk, as git counts it. */
const looseBytes = (dir) => Number(/^size: (\d+)/m.exec(git(dir, 'count-objects', '-v'))[1]) * 1024;

/*
 * F16-01. CI on Linux and macOS had 'packed' where the test below meant "too little to be worth it". Whether loose
 * objects are worth packing goes by the room they take on the disk (git count-objects), and on ext4 and APFS every
 * small file takes a whole block of 4 KiB, on NTFS little more than its size: 40 objects of a few bytes are 160 KiB
 * there. Whether old points go is by what they hold, the same everywhere. Packing drops nothing, so both answers
 * were safe; the test had one number for both. Here the disk that counts in blocks is made up, so that this runs on
 * every system, and each threshold is set from what the store itself reports.
 */
test('F16-01: packing loose objects drops no undo point; whether it is worth it goes by the room they take on this disk', async () => {
  const aged = async () => {
    const dir = project();
    const ids = [];
    for (const days of [50, 40, 31, 20, 10, 6, 4, 2]) { writeFileSync(join(dir, 'a.txt'), noise(1000 + days)); writeFileSync(join(dir, `f${days}`), `${days}\n`); ids.push(await snap(dir, days)); }
    return { dir, ids, store: repoFor(cfg, dir) };
  };
  let reported = 0;
  const blocks = async (args, opts) => {
    const out = await storeGit(args, opts);
    if (!args.includes('count-objects')) return out;
    const count = Number(/^count: (\d+)/m.exec(out.toString('latin1'))[1]);
    reported = count * 4096;
    return Buffer.from(out.toString('latin1').replace(/^size: \d+/m, `size: ${count * 4}`), 'latin1');
  };
  const one = await aged();
  assert.equal(await tidyStore(one.store, { cwd: one.dir, worth: 100_000, call: blocks }), 'packed', 'what CI saw: 4 KiB for each of them is more than 100 000 bytes');
  assert.ok(reported > 100_000, `${reported}`);
  whole(one.dir);
  assert.equal(git(one.dir, 'rev-list', '--count', 'refs/acm/latest').trim(), '8', 'every point is still there');
  for (let i = 1; i < one.ids.length; i += 1) assert.ok((await changes(cfg, one.dir, one.ids[i - 1], one.ids[i])).length > 0, `turn ${i} can still be looked at`);
  assert.equal(looseBytes(one.dir), 0, 'and the loose objects are in one pack');

  const two = await aged();
  const before = print(two.store);
  assert.equal(await tidyStore(two.store, { cwd: two.dir, worth: reported + 1, call: blocks }), null, 'a byte less than is worth it: nothing is done');
  assert.deepEqual(print(two.store), before, 'nothing at all changed');
  assert.equal(await tidyStore(two.store, { cwd: two.dir, worth: reported, call: blocks }), 'packed');
  assert.equal(git(two.dir, 'rev-list', '--count', 'refs/acm/latest').trim(), '8');
  // points go only by what they hold: that is far less here, and with a threshold below it they do
  assert.equal(await tidyStore(two.store, { cwd: two.dir, worth: 1, expire: 'now', call: blocks }), 'less');
  assert.equal(git(two.dir, 'rev-list', '--count', 'refs/acm/latest').trim(), '6');
  whole(two.dir);
});

test('tidy: points older than the days asked for go, the ones within them all stay', async () => {
  const dir = project();
  const ids = [];
  for (const days of [50, 40, 31, 20, 10, 6, 4, 2]) { writeFileSync(join(dir, 'a.txt'), noise(1000 + days)); writeFileSync(join(dir, `f${days}`), `${days}\n`); ids.push(await snap(dir, days)); }
  const store = repoFor(cfg, dir);
  // above both what the old points hold (a few KB) and the room the loose objects take on this disk, which is not the same
  // on every system (F16-01 below): then it is too little on each of them
  assert.equal(await tidyStore(store, { cwd: dir, worth: Math.max(100_000, looseBytes(dir) + 1) }), null, 'too little to be worth it');
  assert.equal(await tidyStore(store, { cwd: dir, worth: 1, expire: 'now' }), 'less');
  whole(dir);
  assert.equal(git(dir, 'rev-list', '--count', 'refs/acm/latest').trim(), '6');
  await assert.rejects(changes(cfg, dir, ids[0], ids[1]), /đã được dọn/);
  await assert.rejects(undo(cfg, dir, ids[1], ids[2]), /đã được dọn/);
  assert.deepEqual(shown(await changes(cfg, dir, ids[2], ids[3])), ['A f20', 'M a.txt'], 'the first turn within them, whole');
  // once more, some days later: the names the chats have still lead there
  assert.equal(await tidyStore(store, { cwd: dir, worth: 1, expire: 'now', now: Date.now() + 15 * DAY }), 'less');
  await assert.rejects(changes(cfg, dir, ids[2], ids[3]), /đã được dọn/);
  assert.deepEqual(shown(await changes(cfg, dir, ids[3], ids[4])), ['A f10', 'M a.txt']);
  writeFileSync(join(dir, 'a.txt'), 'tiếp\n');
  assert.deepEqual(shown(await changes(cfg, dir, ids[7], await snap(dir))), ['M a.txt']);
});

test('A02-01: a preview says what would go and changes nothing; only that very preview is carried out', async () => {
  const dir = project({ 'v.bin': noise(5000) });
  await snap(dir, 60);
  writeFileSync(join(dir, 'v.bin'), noise(6000));
  await snap(dir, 50);
  await later(dir, 10);
  const store = repoFor(cfg, dir);
  const was = print(store);
  const how = { limits: small, worth: 1 };
  const look = await previewStore(store, how);
  assert.deepEqual([look.points, look.oldPoints, look.turns, look.unused, look.something], [5, 1, 0, false, true]);
  assert.deepEqual([look.files, look.fileCount], [[{ path: 'v.bin', size: 6000 }], 1]);
  assert.ok(look.bytes > 5000);
  assert.deepEqual(print(store), was, 'not one byte of the store is different');
  // a turn in between: what was said yes to is not what would happen now
  writeFileSync(join(dir, 'a.txt'), 'hai\n');
  await snap(dir);
  assert.equal(await tidyStore(store, { ...how, cwd: dir, agreed: look }), 'changed');
  assert.equal(git(dir, 'rev-list', '--count', 'refs/acm/latest').trim(), '6');
  const again = await previewStore(store, how);
  assert.equal(await tidyStore(store, { ...how, cwd: dir, agreed: again, expire: 'now' }), 'less');
  assert.equal(git(dir, 'rev-list', '--count', 'refs/acm/latest').trim(), String(again.points - again.oldPoints));
  whole(dir);
});

test('tidy: what another ACVX is just writing there stays, and goes later when nothing names it', async () => {
  const dir = project({ [FILM]: noise(300_000) });
  await snap(dir, 3);
  writeFileSync(join(dir, 'a.txt'), 'hai\n');
  await snap(dir, 2);
  const store = repoFor(cfg, dir);
  writeFileSync(join(root, 'đang ghi'), noise(200_000));
  const id = git(dir, 'hash-object', '-w', join(root, 'đang ghi')).trim(); // a snapshot of the other one: no index, no commit names it yet
  assert.equal(await tidyStore(store, { cwd: dir, limits: small }), 'less');
  assert.equal(git(dir, 'cat-file', '-t', id).trim(), 'blob');
  assert.equal(await tidyStore(store, { cwd: dir, limits: small, worth: 100_000 }), 'packed');
  assert.equal(git(dir, 'cat-file', '-t', id).trim(), 'blob');
  const file = join(store, 'objects', id.slice(0, 2), id.slice(2));
  utimesSync(file, new Date(Date.now() - DAY), new Date(Date.now() - DAY));
  assert.equal(await tidyStore(store, { cwd: dir, limits: small, worth: 100_000 }), 'packed');
  assert.ok(!existsSync(file));
  assert.equal(await tidyStore(store, { cwd: dir, limits: small, worth: 100_000 }), null);
  whole(dir);
});

test('A02-01: a store unused for that long is not touched by itself; it goes whole only when you say so for it', async () => {
  const dir = project({ 'v.bin': noise(5_000_000) });
  const old = await snap(dir, 60);
  const store = repoFor(cfg, dir);
  for (const f of ['index', 'acvx-folder']) utimesSync(join(store, f), new Date(Date.now() - 59 * DAY), new Date(Date.now() - 59 * DAY));
  assert.equal(folderOf(store), dir);
  const was = print(store);
  assert.equal(await tidyStore(store, { cwd: null }), null, 'the round of the day');
  assert.equal(await tidyStore(store, { cwd: null, whole: true }), 'changed', 'not without a preview');
  const look = await previewStore(store);
  assert.deepEqual([look.unused, look.something, look.points], [true, false, 1]);
  assert.equal(await tidyStore(store, { cwd: null, agreed: look }), null, 'nor with one alone');
  assert.deepEqual(print(store), was);
  assert.equal(await tidyStore(store, { cwd: null, agreed: look, whole: true }), 'gone');
  assert.ok(!existsSync(store) && !existsSync(`${store}.gone`));
  await assert.rejects(changes(cfg, dir, old, 'a'.repeat(40)), /đã được dọn/);
  const pre = await snap(dir);
  writeFileSync(join(dir, 'a.txt'), 'hai\n');
  assert.deepEqual(shown(await changes(cfg, dir, pre, await snap(dir))), ['M a.txt']);
});

test('tidy: the folder is gone, or is in use elsewhere: its points stay readable', async () => {
  const dir = project({ 'v.bin': noise(50_000) });
  const pre = await snap(dir, 3);
  writeFileSync(join(dir, 'a.txt'), 'hai\n');
  const post = await snap(dir, 3);
  assert.equal(await tidyStore(repoFor(cfg, dir), { cwd: null, limits: small }), 'less');
  assert.deepEqual(shown(await changes(cfg, dir, pre, post)), ['M a.txt']);
  await undo(cfg, dir, pre, post);
  assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'một\n');
});

test('tidy: stopped at any moment by a turn, it loses nothing and holds nobody up', async () => {
  const files = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`src/${i}.txt`, `${i}\n`.repeat(200)]));
  const outcomes = new Set();
  await Promise.all([0, 60, 150, 250, 350, 450, 600, 800].map(async (ms) => {
    const dir = project({ ...files, 'v.bin': noise(400_000) });
    settle(dir, 'v.bin');
    const ids = [await snap(dir, 5)];
    for (const n of [4, 3, 2]) { writeFileSync(join(dir, 'a.txt'), `${n}\n`); ids.push(await snap(dir, n)); }
    const tidied = tidyStore(repoFor(cfg, dir), { cwd: dir, limits: small }).then(() => 'done', (e) => e.message);
    await new Promise((ok) => setTimeout(ok, ms));
    writeFileSync(join(dir, 'src/1.txt'), 'lượt mới\n');
    const next = await snap(dir, 0, small);
    outcomes.add(await tidied);
    whole(dir);
    assert.deepEqual(shown(await changes(cfg, dir, ids[1], ids[2])), ['M a.txt'], `${ms} ms`);
    assert.deepEqual(shown(await changes(cfg, dir, ids[3], next)).filter((f) => !f.includes('v.bin')), ['M src/1.txt']);
    assert.deepEqual(readdirSync(repoFor(cfg, dir)).filter((n) => /lock|marks/.test(n)), []);
    assert.equal(await tidyStore(repoFor(cfg, dir), { cwd: dir, limits: small }).then((r) => r === 'less' || r === null), true, 'and it can go on later');
    assert.deepEqual(shown(await changes(cfg, dir, ids[0], ids[3])), ['M a.txt']);
  }));
  assert.ok(outcomes.has('đã dừng'), [...outcomes].join());
});
