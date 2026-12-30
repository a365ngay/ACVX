/* A project nobody touched since the last snapshot is not gone through a second time; everything else is recorded as before. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { changes, repoFor, snapshot, undo } from '../src/checkpoint.mjs';
import { loadConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { makeSandbox, silent } from './helpers.mjs';

makeSandbox(); initAcm({ log: silent });
const cfg = loadConfig();
const project = () => { const d = mkdtempSync(join(tmpdir(), 'same-')); mkdirSync(join(d, 'src')); for (const n of ['a', 'b', 'c']) writeFileSync(join(d, 'src', `${n}.txt`), `${n} một\n`); return d; };
/** The gits a snapshot starts, by what they do (git writes them down itself). */
async function gits(dir) {
  const log = join(mkdtempSync(join(tmpdir(), 'same-log-')), 'trace');
  const id = await snapshot(cfg, dir, 'x', { env: { ...process.env, GIT_TRACE2_EVENT: log } });
  const verbs = readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((e) => e.event === 'cmd_name').map((e) => e.name);
  return { id, verbs };
}
const names = async (dir, a, b) => (await changes(cfg, dir, a, b)).map((f) => `${f.status} ${f.path}`).sort();

test('nothing touched: the same snapshot, and nothing is added', async () => {
  const dir = project(); const first = await snapshot(cfg, dir);
  const { id, verbs } = await gits(dir);
  assert.equal(id, first); assert.deepEqual(verbs.sort(), ['diff-files', 'log', 'ls-files']);
  // the index was written anew by somebody else, with the same in it: what it holds is asked for
  execFileSync('git', [`--git-dir=${repoFor(cfg, dir)}`, 'read-tree', 'refs/acm/latest']);
  const after = await gits(dir); assert.equal(after.id, first); assert.ok(after.verbs.includes('write-tree'));
  // changed and put back: two snapshots, and then nothing to do again
  writeFileSync(join(dir, 'src', 'a.txt'), 'x\n'); const x = await snapshot(cfg, dir); writeFileSync(join(dir, 'src', 'a.txt'), 'a một\n'); const back = await snapshot(cfg, dir);
  assert.notEqual(x, back); assert.deepEqual(await names(dir, first, back), []); assert.equal((await gits(dir)).id, back);
});

test('new, changed, gone, renamed, of the same size, and back again: each is recorded, and undone', async () => {
  const dir = project(); const at = (n) => join(dir, 'src', n); const start = await snapshot(cfg, dir); let was = start;
  const step = async (what, want) => { what(); const { id, verbs } = await gits(dir); assert.ok(verbs.includes('add')); assert.deepEqual(await names(dir, was, id), want); was = id; };
  await step(() => writeFileSync(at('mới.txt'), 'mới\n'), ['A src/mới.txt']);
  await step(() => writeFileSync(at('a.txt'), 'a hai\n'), ['M src/a.txt']);
  await step(() => rmSync(at('b.txt')), ['D src/b.txt']);
  await step(() => { const s = statSync(at('c.txt')); writeFileSync(at('c.txt'), readFileSync(at('c.txt'), 'utf8').replace('m', 'n')); assert.equal(statSync(at('c.txt')).size, s.size); utimesSync(at('c.txt'), s.atime, new Date(s.mtimeMs + 5000)); }, ['M src/c.txt']);
  await undo(cfg, dir, start, was);
  assert.deepEqual(['a', 'b', 'c'].map((n) => readFileSync(at(`${n}.txt`), 'utf8')), ['a một\n', 'b một\n', 'c một\n']);
  assert.deepEqual(await names(dir, start, await snapshot(cfg, dir)), []);
});

test('written in the same moment as the snapshot before it, of the same size: 20 times, none is missed', async () => {
  const dir = project(); const f = join(dir, 'src', 'a.txt'); let was = await snapshot(cfg, dir);
  for (let i = 0; i < 20; i += 1) { writeFileSync(f, `a ${100 + i}\n`); const id = await snapshot(cfg, dir); assert.notEqual(id, was, `${i}`); was = id; }
});

test('what an older snapshot left in the index and did not finish is in the next one, though no file changed since', async () => {
  const dir = project(); const first = await snapshot(cfg, dir);
  writeFileSync(join(dir, 'src', 'a.txt'), 'a hai\n');
  execFileSync('git', [`--git-dir=${repoFor(cfg, dir)}`, `--work-tree=${dir}`, '-c', 'core.autocrlf=false', 'add', '-A', '.'], { cwd: dir, stdio: 'ignore' });
  const { id, verbs } = await gits(dir);
  assert.ok(!verbs.includes('add')); assert.deepEqual(await names(dir, first, id), ['M src/a.txt']);
});

test('a repository inside the project that is at another commit is recorded as before', async () => {
  const dir = project(); const inner = join(dir, 'lib'); mkdirSync(inner);
  const g = (...a) => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@localhost', ...a], { cwd: inner, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  g('init', '-q'); writeFileSync(join(inner, 'l.txt'), '1'); g('add', '.'); g('commit', '-qm', '1');
  const first = await snapshot(cfg, dir); const again = await gits(dir); assert.equal(again.id, first);
  writeFileSync(join(inner, 'l.txt'), '2'); g('commit', '-qam', '2');
  const tree = (id) => execFileSync('git', [`--git-dir=${repoFor(cfg, dir)}`, 'ls-tree', id, 'lib']).toString();
  const now = await gits(dir);
  assert.match(tree(now.id), new RegExp(g('rev-parse', 'HEAD'))); assert.notEqual(now.id, first);
});
