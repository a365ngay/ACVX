/*
 * A git of the undo store that is ended from outside: on Windows ACVX ends a program by its number, which takes some
 * 300 ms, and by then the number can be the next git's (seen once on CI: "git thoát mã 1", nothing on stderr).
 * A turn does not begin without its snapshot, so that one is taken anew.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';

import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
const real = childProcess.spawn;
let cut = null; // { what, times, lock }
const asked = [];
childProcess.spawn = (cmd, args, more) => {
  const what = cmd === 'git' ? args.find((a, i) => i > 0 && !a.startsWith('-') && args[i - 1] !== '-c') : null;
  if (what) asked.push(what);
  if (!cut || what !== cut.what || cut.times === 0) return real(cmd, args, more);
  cut.times -= 1;
  // as it is found after such an end: no word, code 1, and the lock it had
  if (cut.lock) writeFileSync(join(args.find((a) => a.startsWith('--git-dir=')).slice(10), cut.lock), '');
  return real(process.execPath, ['-e', 'process.exit(1)'], more);
};
syncBuiltinESMExports();
const { changes, repoFor, snapshot } = await import('../src/checkpoint.mjs');
const { initAcm } = await import('../src/profiles.mjs');
const cfg = initAcm({ log: silent });

const project = () => { const dir = mkdtempSync(join(root, 'cut-')); writeFileSync(join(dir, 'a.txt'), 'một\n'); return dir; };

for (const what of ['add', 'write-tree', 'commit-tree', 'update-ref', 'log', 'ls-files']) {
  test(`${what} is ended from outside once: the snapshot is there, tied to the one before`, async () => {
    const dir = project();
    const pre = await snapshot(cfg, dir);
    writeFileSync(join(dir, 'a.txt'), 'hai\n');
    cut = { what, times: 1, lock: ['add', 'write-tree'].includes(what) ? 'index.lock' : null };
    const post = await snapshot(cfg, dir);
    assert.equal(cut.times, 0, 'it was ended');
    cut = null;
    assert.deepEqual((await changes(cfg, dir, pre, post)).map((f) => `${f.status} ${f.path}`), ['M a.txt']);
    const parent = childProcess.execFileSync('git', [`--git-dir=${repoFor(cfg, dir)}`, 'log', '-1', '--format=%P', post], { encoding: 'utf8' }).trim();
    assert.equal(parent, pre);
    assert.equal(existsSync(join(repoFor(cfg, dir), 'index.lock')), false);
  });
}

test('what a turn changed can be looked at all the same', async () => {
  const dir = project(); const pre = await snapshot(cfg, dir);
  writeFileSync(join(dir, 'a.txt'), 'hai\n'); const post = await snapshot(cfg, dir);
  for (const what of ['diff', 'cat-file']) {
    cut = { what, times: 1 };
    assert.equal((await changes(cfg, dir, pre, post)).length, 1); assert.equal(cut.times, 0); cut = null;
  }
});

test('ended every time: it is said, after two attempts and no more', async () => {
  const dir = project(); await snapshot(cfg, dir);
  writeFileSync(join(dir, 'a.txt'), 'hai\n'); asked.length = 0;
  cut = { what: 'add', times: 99 };
  await assert.rejects(snapshot(cfg, dir), /git thoát mã 1/); cut = null;
  assert.equal(asked.filter((a) => a === 'add').length, 2);
  await snapshot(cfg, dir);
});

test('a git that says what is wrong is not asked again', async () => {
  const dir = project(); const pre = await snapshot(cfg, dir); asked.length = 0;
  await assert.rejects(changes(cfg, dir, pre, 'f'.repeat(40)));
  assert.ok(asked.length <= 4, asked.join());
});
