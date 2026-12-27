/*
 * A link of Windows (a junction) to a folder the project is in: git goes round in it. The undo point of a turn is made
 * all the same, soon, with the project's own files; a real folder in the link's place is in it again.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { gitDirOf, snapshot } from '../src/checkpoint.mjs';
import { initAcm } from '../src/profiles.mjs';
import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
const cfg = initAcm({ log: silent });

test('a link to a folder above the project does not hold up a turn, and only that link is left out', { skip: process.platform !== 'win32' && 'git does not go through a link here', timeout: 100_000 }, async () => {
  const dir = mkdtempSync(join(root, 'project-'));
  const far = mkdtempSync(join(root, 'far-'));
  writeFileSync(join(dir, 'a.txt'), 'x');
  writeFileSync(join(far, 'b.txt'), 'y');
  mkdirSync(join(dir, 'sâu [1]'));
  const loop = join(dir, 'sâu [1]', 'lên #2');
  symlinkSync(root, loop, 'junction');
  symlinkSync(far, join(dir, 'way'), 'junction');
  const files = async () => { const id = await snapshot(cfg, dir); const { gitDir } = await gitDirOf(cfg, dir, id); return execFileSync('git', [`--git-dir=${gitDir}`, 'ls-tree', '-r', '-z', '--name-only', id], { encoding: 'utf8' }).split('\0').filter(Boolean); };
  assert.deepEqual(await files(), ['a.txt', 'way/b.txt']);
  assert.ok(readdirSync(loop).length, 'the link and what is behind it stay');
  rmdirSync(loop);
  mkdirSync(loop);
  writeFileSync(join(loop, 'c.txt'), 'z');
  assert.deepEqual(await files(), ['a.txt', 'sâu [1]/lên #2/c.txt', 'way/b.txt']);
});
