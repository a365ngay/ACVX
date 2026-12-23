/*
 * npm test: the test files with a temp folder of their own, removed when they end. A test that leaves
 * its folders behind (a busy file, a run that was stopped) then costs nothing for long: a folder an
 * earlier run could not remove goes at the next run after a day, and so do the folders a direct
 * `node --test` run left in the system temp folder (hundreds a run).
 * node tools/test-run.mjs [node --test arguments]; with none, every file in test/ with the spec reporter.
 *
 * The run has a home of its own and can reach nothing but this computer (test-env.mjs, test-guard.cjs):
 * no account of yours, no credential, no agent CLI. An attempt to get out is refused, named at the end,
 * and fails the run even when every test passed.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { isolatedEnv, refusals, startTrap } from './test-env.mjs';

const PREFIX = 'acvx-t-'; // short: Windows paths under it hold node_modules of test projects
const DAY = 24 * 3600_000;
const base = tmpdir();
const remove = (dir) => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); // links inside go, not what they lead to

/** The names tests and tools give their temp folders (`mkdtempSync(join(tmpdir(), 'acm-verdict-'))`), less any ACVX itself uses. */
function testPrefixes() {
  const named = /tmpdir\(\),\s*['"`]([\w.-]+)/g;
  const found = (folder) => new Set(readdirSync(new URL(`../${folder}/`, import.meta.url), { recursive: true })
    .filter((f) => f.endsWith('.mjs'))
    .flatMap((f) => [...readFileSync(new URL(`../${folder}/${f.replaceAll('\\', '/')}`, import.meta.url), 'utf8').matchAll(named)].map((m) => m[1])));
  const app = new Set([...found('src'), ...found('bin'), ...found('desktop')]);
  const mine = [...found('test'), ...found('tools')].filter((p) => p.length >= 6);
  return [PREFIX, ...mine.filter((p) => ![...app].some((a) => a.startsWith(p) || p.startsWith(a)))];
}

const prefixes = testPrefixes();
for (const name of readdirSync(base)) {
  if (!prefixes.some((p) => name.startsWith(p))) continue;
  const old = join(base, name);
  try { if (Date.now() - statSync(old).mtimeMs > DAY) remove(old); } catch { /* still held: the next run tries again */ }
}

const dir = mkdtempSync(join(base, PREFIX));
const log = join(dir, 'guard.ndjson');
const trap = await startTrap(log);
const env = isolatedEnv(dir, { log, proxy: trap.url });
const args = process.argv.slice(2);
const kid = spawn(process.execPath, ['--test', ...(args.length ? args : ['--test-reporter=spec', 'test/*.test.mjs'])], { stdio: 'inherit', env });

// Ctrl+C reaches the tests too: wait for them to end, then clean up
for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(signal, () => {});
kid.on('exit', (code, signal) => {
  trap.close();
  const out = refusals(log);
  if (out.length) console.error(`\ntest-run: attempts to leave this computer were refused. A test must use a stand-in:\n  ${out.join('\n  ')}`);
  try { remove(dir); } catch (e) { console.error(`test-run: could not remove ${dir} yet (${e.code ?? e.message}); the next run removes it after a day`); }
  process.exit(code || (signal || out.length ? 1 : 0));
});
