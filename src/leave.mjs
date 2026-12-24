/*
 * Ends this program, with this exit code, and does not get stuck on the way.
 *
 * process.exit() of Node 22 to 26 can wait for ever: it joins V8's threads, and one of those may be waiting for a
 * garbage collection only the main thread can run (nodejs/node#67596; on macOS 4 of 1,171 pairs of ACVX's programs).
 * Where the system can put another program in this one's place, that is done instead: `sh`, which only gives the code.
 * No thread is waited for, and whoever started this program sees it end as usual. Windows has no such call.
 *
 * What is to be done at the end (`process.on('exit')`: the history that is still in memory, the agents that still run)
 * is done first, as Node itself would not do it then.
 */
import { existsSync } from 'node:fs';

const SH = '/bin/sh';

export function leave(code = 0) {
  if (typeof process.execve !== 'function' || process.platform === 'win32' || !existsSync(SH)) process.exit(code);
  process.exitCode = code;
  try { process.emit('exit', code); } catch (e) { process.stderr.write(`${e?.stack ?? e}\n`); } // told, and the code stays, as with process.exit()
  process.removeAllListeners('exit'); // done, should it come to process.exit() after all
  try { process.execve(SH, ['sh', '-c', `exit ${Number(code) & 255}`], {}); } catch { /* not from here: a worker, or no permission */ }
  process.exit(code);
}
