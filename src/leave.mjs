/*
 * Ends this program, with this exit code, and does not get stuck on the way.
 *
 * process.exit() of Node 22 to 26 can wait for ever: it joins V8's threads, and one of those may be waiting for a
 * garbage collection only the main thread can run (nodejs/node#67596; on macOS 4 of 1,171 pairs of ACVX's programs).
 * Where the system can put another program in this one's place, that is done instead: `sh`, which only gives the code.
 * No thread is waited for, and whoever started this program sees it end as usual. Windows has no such call.
 *
 * What is to be done at the end (`process.on('exit')`: the history that is still in memory, the agents that still run)
 * is done first, as Node itself would not do it then. One of them that fails does not keep the others from it.
 */
import { existsSync } from 'node:fs';

const SH = '/bin/sh';

export function leave(code = 0) {
  if (typeof process.execve !== 'function' || process.platform === 'win32' || !existsSync(SH)) process.exit(code);
  process.exitCode = code;
  for (const last of process.rawListeners('exit')) {
    try { last.call(process, code); } catch (e) { process.stderr.write(`${e?.stack ?? e}\n`); } // told, and the code stays
  }
  process.removeAllListeners('exit'); // done, should it come to process.exit() after all
  try { process.execve(SH, ['sh', '-c', `exit ${Number(code) & 255}`], {}); } catch { /* not from here: a worker, or no permission */ }
  process.exit(code);
}

/**
 * The same once what was written to stdout is with whoever reads it: a program that answers over a pipe. Somebody who
 * has gone is not waited for, nor one who is there and does not read for `wait` ms.
 */
export function leaveWritten(code = 0, { wait = 30_000 } = {}) {
  const go = () => leave(code);
  process.stdout.on('error', go);
  setTimeout(go, wait);
  process.stdout.write('', go);
}
