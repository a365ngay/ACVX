import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { belowIn, hasArg, identify, processTable, stopTree } from '../src/proc-tree.mjs';
import { runCodexTurn } from '../src/runners.mjs';
import { killTree, runJsonLines } from '../src/spawnx.mjs';

import { makeSandbox, pidsToEnd } from './helpers.mjs';

const dir = mkdtempSync(join(makeSandbox().root, 'stop-'));
const posix = { skip: process.platform === 'win32' && 'Windows uses taskkill' };
const all = pidsToEnd();
const gone = (pid) => { try { process.kill(pid, 0); } catch { return true; } return process.platform !== 'win32' && !processTable().has(pid); };
const until = async (f, ms = 15_000) => { for (const end = Date.now() + ms; Date.now() < end;) { const v = f(); if (v) return v; await new Promise((ok) => setTimeout(ok, 20)); } return assert.fail(`timeout: ${f}`); };
after(() => all.end());

/* A CLI that runs a command (its own session, ignores SIGTERM), which runs another one. */
const cli = join(dir, 'cli.mjs');
writeFileSync(cli, `
import { spawn } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
const [level, pids, saved] = process.argv.slice(2);
appendFileSync(pids, process.pid + '\\n');
if (level === '0') process.on('SIGTERM', () => setTimeout(() => { writeFileSync(saved, 'session saved'); process.exit(0); }, 300));
else process.on('SIGTERM', () => {});
if (Number(level) < 2) spawn(process.execPath, [process.argv[1], String(Number(level) + 1), pids, saved], { stdio: 'inherit', detached: process.platform !== 'win32' });
setInterval(() => {}, 1000);
`);
const start = async (name, run) => {
  const pids = join(dir, `${name}.pids`);
  const saved = join(dir, `${name}.saved`);
  const started = run([cli, '0', pids, saved]);
  const list = await until(() => { const l = existsSync(pids) ? readFileSync(pids, 'utf8').split('\n').filter(Boolean).map(Number) : []; return l.length === 3 && l; });
  for (const pid of list) all.add(pid);
  return { ...started, list, saved };
};

test('stopping a CLI ends its commands and what they started, and nothing else', { timeout: 40_000 }, async () => {
  const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  all.add(other.pid);
  const { child, done, list, saved } = await start('cli', (args) => runJsonLines(process.execPath, args));
  assert.equal(list[0], child.pid);
  killTree(child);
  killTree(child); // pressed twice
  await done;
  if (process.platform === 'win32') await until(() => list.every(gone));
  assert.deepEqual(list.filter((pid) => !gone(pid)), [], 'all gone when the turn ends');
  if (process.platform !== 'win32') assert.equal(readFileSync(saved, 'utf8'), 'session saved', 'the CLI had time to finish');
  assert.ok(!gone(other.pid), 'a process next to it is left alone');
  other.kill('SIGKILL');
});

test('Stop in a chat reaches the whole tree through the runner', { timeout: 40_000 }, async () => {
  const stop = new AbortController();
  const bin = join(dir, process.platform === 'win32' ? 'codex.cmd' : 'codex');
  const pids = join(dir, 'runner.pids');
  const fake = join(dir, 'fake.mjs');
  writeFileSync(fake, `process.argv.splice(1, Infinity, ${JSON.stringify(cli)}, '0', ${JSON.stringify(pids)}, ${JSON.stringify(join(dir, 'runner.saved'))}); await import(${JSON.stringify(new URL(`file:///${cli.replace(/\\/g, '/').replace(/^\//, '')}`).href)});`);
  if (process.platform === 'win32') writeFileSync(bin, '"%dp0%\\fake.mjs"');
  else writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${fake}"\n`, { mode: 0o755 });
  const turn = runCodexTurn({ cfg: { providers: { codex: { bin } } }, profile: { provider: 'codex', home: dir }, settings: { extraArgs: [] }, prompt: 'x', cwd: dir, signal: stop.signal });
  const list = await until(() => { const l = existsSync(pids) ? readFileSync(pids, 'utf8').split('\n').filter(Boolean).map(Number) : []; return l.length === 3 && l; });
  for (const pid of list) all.add(pid);
  stop.abort();
  const r = await turn;
  assert.equal(r.ok, false);
  await until(() => list.every(gone), 5000);
});

test('a tree that goes quietly is not waited for; one that ignores the request is killed', posix, async () => {
  const quiet = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  all.add(quiet.pid);
  let t = Date.now();
  await stopTree(quiet.pid, { graceMs: 10_000 });
  assert.ok(Date.now() - t < 5000);
  assert.ok(gone(quiet.pid));

  const deaf = spawn(process.execPath, ['-e', 'process.on("SIGTERM", () => {}); console.log(1); setInterval(() => {}, 1000)'], { stdio: ['ignore', 'pipe', 'ignore'] });
  all.add(deaf.pid);
  await new Promise((ok) => deaf.stdout.once('data', ok));
  t = Date.now();
  await stopTree(deaf.pid, { graceMs: 500 });
  assert.ok(Date.now() - t >= 500);
  await until(() => gone(deaf.pid));
});

test('the process table knows this process, its parent and when it started', posix, () => {
  const me = processTable().get(process.pid);
  assert.equal(me.parent, process.ppid);
  assert.ok(me.start);
  assert.equal(processTable().get(process.pid).start, me.start);
});

// F10-03 on macOS: ps in the C locale wrote such letters as escapes, so a leftover npm was never known by its folder
test('a process is known by its command line also when that holds letters outside ASCII', { timeout: 60_000 }, async (t) => {
  // a plain word first: node takes what follows it for the script's, not for an option of its own
  const kid = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', 'install', '--prefix', 'số tiến trình/thư mục'], { stdio: 'ignore' });
  t.after(() => kid.kill());
  const p = (await identify([kid.pid])).get(kid.pid);
  assert.ok(p, 'it is in the list');
  assert.equal(hasArg(p, 'số tiến trình/thư mục'), true);
  assert.equal(hasArg(p, 'số tiến trình'), false, 'a part of a longer argument is not that argument');
});

test('once the CLI is gone, a process that got its number later is not taken for it, nor what that one started', () => {
  const row = (parent, at) => ({ parent, start: String(at), at });
  const known = new Map();
  // Codex (100) runs a command (200)
  let found = belowIn(new Map([[100, row(1, 1000)], [200, row(100, 2000)]]), 100, known, 1);
  assert.deepEqual([...found.keys()], [200]);
  for (const [pid, p] of found) known.set(pid, p);
  // Codex was ended; the system gave 100 to another program (start 9000), which started 300; the command 200 is still there
  found = belowIn(new Map([[100, row(1, 9000)], [200, row(100, 2000)], [300, row(100, 9100)]]), 100, known, 1);
  assert.deepEqual([...found.keys()], [200]);
  // a CLI not there at the first look is never trusted later under its number
  const fresh = new Map();
  belowIn(new Map([[1, row(0, 0)]]), 100, fresh, 1);
  assert.deepEqual([...belowIn(new Map([[100, row(1, 9000)], [300, row(100, 9100)]]), 100, fresh, 1).keys()], []);
});
