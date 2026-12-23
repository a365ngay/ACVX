/*
 * npm test: the test files with a temp folder of their own, removed when they end. A test that leaves
 * its folders behind (a busy file, a run that was stopped) then costs nothing for long: a folder an
 * earlier run could not remove goes at the next run after a day, and so does one a direct `node --test`
 * left. Only a folder with the note of such a run is ever removed (clearEnded in test-env.mjs).
 * node tools/test-run.mjs [node --test arguments]; with none, every file in test/ with the spec reporter.
 *
 * The run has a home of its own and can reach nothing but this computer (test-env.mjs, test-guard.cjs):
 * no account of yours, no credential, no agent CLI. An attempt to get out is refused, named at the end,
 * and fails the run even when every test passed.
 */
import { spawn } from 'node:child_process';
import { join } from 'node:path';

import { clearEnded, isolatedEnv, refusals, runFolder, startTrap } from './test-env.mjs';

clearEnded();
const run = runFolder();
const { dir } = run;
const log = join(dir, 'guard.ndjson');
const trap = await startTrap(log);
const env = isolatedEnv(dir, { log, proxy: trap.url });
const args = process.argv.slice(2);
const kid = spawn(process.execPath, ['--test', ...(args.length ? args : ['--test-reporter=spec', 'test/*.test.mjs'])], { stdio: 'inherit', env });
run.keep(kid.pid);

// Ctrl+C reaches the tests too: wait for them to end, then clean up
for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(signal, () => {});
kid.on('exit', (code, signal) => {
  trap.close();
  const out = refusals(log);
  if (out.length) console.error(`\ntest-run: attempts to leave this computer were refused. A test must use a stand-in:\n  ${out.join('\n  ')}`);
  try { run.remove(); } catch (e) { console.error(`test-run: could not remove ${dir} yet (${e.code ?? e.message}); the next run removes it after a day`); }
  process.exit(code || (signal || out.length ? 1 : 0));
});
