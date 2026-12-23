/*
 * Two projects whose folders differ only in capital letters, `App` and `app`: two folders on most Linux disks, on some of
 * macOS, and on Windows in a folder that was set so. Neither gets anything of the other. And one folder by two paths is one.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';

import { changes, folderOf, git, repoFor, snapshot, undo } from '../src/checkpoint.mjs';
import { loadConfig } from '../src/config.mjs';
import { configuredServers } from '../src/lazy-config.mjs';
import { project } from '../src/learning/client.mjs';
import { foldersBefore } from '../src/path-map.mjs';
import { initAcm } from '../src/profiles.mjs';
import { normCwd, sameFolder } from '../src/projects.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
initAcm({ log: silent });
const cfg = loadConfig();

/** A folder where `App` and `app` are two, or null where this disk has no such thing. */
function apart(name) {
  const dir = mkdtempSync(join(root, `${name} `));
  if (process.platform === 'win32') try { execFileSync(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'fsutil.exe'), ['file', 'setCaseSensitiveInfo', dir, 'enable'], { stdio: 'ignore' }); } catch { return null; }
  mkdirSync(join(dir, 'App'));
  try { mkdirSync(join(dir, 'app')); } catch { return null; }
  return { big: join(dir, 'App'), small: join(dir, 'app') };
}
const skip = apart('thử') ? false : 'this disk takes App and app for one folder';
const put = (dir, text) => writeFileSync(join(dir, 'a.txt'), text);
const read = (dir) => readFileSync(join(dir, 'a.txt'), 'utf8');

test('F06-01, 02: App and app have undo points of their own, and undoing one leaves the other alone', { skip, timeout: 60_000 }, async () => {
  const { big, small } = apart('hai dự án');
  for (const [first, second] of [[big, small], [small, big]]) {
    const at = {};
    for (const d of [first, second]) { put(d, `${basename(d)} trước`); at[d] = [await snapshot(cfg, d)]; }
    assert.notEqual(repoFor(cfg, first), repoFor(cfg, second));
    assert.deepEqual([first, second].map((d) => folderOf(repoFor(cfg, d))), [first, second]);
    for (const d of [first, second]) { put(d, `${basename(d)} sau`); at[d].push(await snapshot(cfg, d)); }
    assert.deepEqual((await undo(cfg, first, ...at[first])).restored, ['a.txt']);
    assert.deepEqual([read(first), read(second)], [`${basename(first)} trước`, `${basename(second)} sau`]);
    assert.deepEqual(await changes(cfg, second, at[second][1], await snapshot(cfg, second)), []);
  }
});

test('F06-01: both are snapshotted for the first time at once: still a store each', { skip, timeout: 60_000 }, async () => {
  const { big, small } = apart('cùng lúc');
  for (const d of [big, small]) put(d, basename(d));
  await Promise.all([big, small].map((d) => snapshot(cfg, d)));
  assert.deepEqual([big, small].map((d) => folderOf(repoFor(cfg, d))), [big, small]);
});

test('F06-05, 06: a store both used before is kept whole, for the one it says; the other can look at its changes there, not undo them', { skip, timeout: 60_000 }, async () => {
  const { big, small } = apart('kho chung');
  // as ACVX up to 2.0.0 did it: one store, by the name in lower case
  put(big, 'App 1');
  const old = { [big]: [await snapshot(cfg, big)] };
  const store = repoFor(cfg, big);
  const run = async (dir, ...args) => (await git(args, { gitDir: store, cwd: dir })).toString().trim();
  const legacy = async (dir) => { await run(dir, 'add', '-A'); const id = await run(dir, '-c', 'user.name=acm', '-c', 'user.email=acm@localhost', 'commit-tree', await run(dir, 'write-tree'), '-p', 'refs/acm/latest', '-m', 'acm'); await run(dir, 'update-ref', 'refs/acm/latest', id); return id; };
  put(small, 'app 1'); old[small] = [await legacy(small)];
  put(small, 'app 2'); old[small].push(await legacy(small));
  put(big, 'App 2'); old[big].push(await legacy(big));
  const refs = await run(big, 'rev-list', '--count', 'refs/acm/latest');

  assert.equal(repoFor(cfg, big), store, 'the one it was made for keeps it');
  assert.notEqual(repoFor(cfg, small), store);
  assert.deepEqual((await changes(cfg, small, ...old[small])).map((f) => f.path), ['a.txt']);
  await assert.rejects(undo(cfg, small, ...old[small]), /kho dùng chung với thư mục .*App \(tên chỉ khác chữ hoa, chữ thường\)/);
  assert.equal(read(small), 'app 2');
  assert.equal(await run(big, 'rev-list', '--count', 'refs/acm/latest'), refs, 'nothing was added to it for the other');
  // from now on it has its own, and can still look at the older ones
  const pre = await snapshot(cfg, small);
  put(small, 'app 3');
  assert.deepEqual((await undo(cfg, small, pre, await snapshot(cfg, small))).restored, ['a.txt']);
  assert.equal(read(small), 'app 2');
  assert.equal((await changes(cfg, small, ...old[small])).length, 1);
  assert.deepEqual((await undo(cfg, big, ...old[big])).restored, ['a.txt']);
  assert.deepEqual([read(big), read(small)], ['App 1', 'app 2']);
});

test('F06-05: a store of before, which does not say whose it is, is found by the folder however it is written', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(join(root, 'Kho Cũ '));
  put(dir, '1');
  const pre = await snapshot(cfg, dir);
  put(dir, '2');
  const post = await snapshot(cfg, dir);
  const store = repoFor(cfg, dir);
  rmSync(join(store, 'acvx-folder'));
  assert.equal(repoFor(cfg, dir), store);
  if (existsSync(dir.toUpperCase())) assert.equal(repoFor(cfg, dir.toUpperCase()), store, 'one folder on this disk');
  assert.deepEqual((await undo(cfg, dir, pre, post)).restored, ['a.txt']);
  assert.equal(folderOf(store), dir);
});

test('F06: a folder that only got other capitals is the same project where the disk says so', { timeout: 60_000 }, async () => {
  const dir = join(mkdtempSync(join(root, 'đổi hoa ')), 'Du An');
  mkdirSync(dir);
  if (!existsSync(dir.toLowerCase())) return; // two names here: covered above
  put(dir, '1');
  const pre = await snapshot(cfg, dir);
  const now = join(dirname(dir), 'du an');
  renameSync(dir, now);
  put(now, '2');
  assert.deepEqual((await undo(cfg, now, pre, await snapshot(cfg, now))).restored, ['a.txt']);
  assert.equal(readdirSync(join(cfg.hub, 'checkpoints')).filter((n) => n.endsWith('.git') && /du an$/i.test(folderOf(join(cfg.hub, 'checkpoints', n)) ?? '')).length, 1);
});

test('F06-03: history, memory and servers of App are not taken for those of app', () => {
  const [big, small] = ['/nha/App', '/nha/app'];
  assert.notEqual(normCwd(big), normCwd(small));
  assert.equal(normCwd('D:\\Nha\\App'), normCwd('d:/nha/app/'));
  if (process.platform !== 'win32') assert.notEqual(project(big), project(small));
  // both were moved into one place: both have a past there
  const moves = [big, small].map((from, i) => ({ from, to: `/moi/${i}`, at: `2026-01-0${i + 1}T00:00:00.000Z` }));
  assert.deepEqual(foldersBefore(moves, '/moi').map((m) => m.from).sort(), [big, small]);
  assert.equal(foldersBefore([['D:\\App', 'E:\\x\\1'], ['d:\\app', 'E:\\x\\2']].map(([from, to]) => ({ from, to, at: '2026-01-01' })), 'E:\\x').length, 1);

  const home = mkdtempSync(join(root, 'tài khoản '));
  const profile = { name: 'c1', provider: 'claude', home };
  const cwd = mkdtempSync(join(root, 'App '));
  const servers = (names) => writeFileSync(join(home, '.claude.json'), JSON.stringify({ projects: Object.fromEntries(names.map((n) => [n.replaceAll('\\', '/'), { mcpServers: { [`của ${basename(n)}`]: { command: 'x' } } }])) }));
  const got = () => Object.keys(configuredServers(profile, cwd));
  servers([cwd.toLowerCase(), cwd]);
  assert.deepEqual(got(), [`của ${basename(cwd)}`], 'the one written the same first');
  servers([cwd.toLowerCase()]);
  assert.equal(got().length, process.platform === 'win32' ? 1 : 0);
});

test('F06-04: a folder reached by a link is that folder', () => {
  const dir = mkdtempSync(join(root, 'thật '));
  const alias = `${dir} tắt`;
  symlinkSync(dir, alias, 'junction');
  assert.ok(sameFolder(dir, alias));
  assert.ok(sameFolder(normCwd(alias), dir));
  assert.ok(!sameFolder(dir, root));
  assert.ok(!sameFolder(join(dir, 'không có'), join(alias, 'cũng không')));
});
