/*
 * Ends this program, with this exit code, and does not get stuck on the way.
 *
 * process.exit() of Node 22 to 26 can wait for ever: it joins V8's threads, and one of those may be waiting for a
 * garbage collection only the main thread can run (nodejs/node#67596; on macOS 4 of 1,171 pairs of ACVX's programs).
 * Where the system can put another program in this one's place, that is done instead: `sh`, which only gives the code.
 * No thread is waited for, and whoever started this program sees it end as usual. Windows has no such call.
 *
 * What is to be done at the end (`process.on('exit')`: the history that is still in memory, the agents that still run)
 * is done first, as Node itself would not do it then. One of them that fails does not keep the others from it, on any
 * system: process.exit() would end at the first one that throws.
 */
import { existsSync, writeSync } from 'node:fs';

const SH = '/bin/sh';

export function leave(code = 0) {
  process.exitCode = code;
  atEnd(code);
  if (typeof process.execve === 'function' && process.platform !== 'win32' && existsSync(SH)) {
    try { process.execve(SH, ['sh', '-c', `exit ${Number(code) & 255}`], {}); } catch { /* not from here: a worker, or no permission */ }
  }
  process.exit(code);
}

/** Each once, in their order, also one that another of them adds; process.exit() then finds none left. */
function atEnd(code) {
  for (let left = 1000, last; left && (last = process.rawListeners('exit')[0]); left -= 1) {
    process.removeListener('exit', last); // before it runs: it may end the program itself
    try { last.call(process, code); } catch (e) {
      try { writeSync(2, `${e?.stack ?? e}\n`); } catch { /* nobody is there to be told; the code stays */ }
    }
  }
}

/**
 * The same once what was written to stdout is with whoever reads it: a program that answers over a pipe. Somebody who
 * has gone is not waited for, nor one who is there and does not read for `wait` ms.
 */
export function leaveWritten(code = 0, { wait = LAST_MS } = {}) {
  const go = () => leave(code);
  process.stdout.on('error', go);
  setTimeout(go, wait);
  process.stdout.write('', go);
}
const LAST_MS = 30_000; // from the end of what is asked until the program is over, all in all
const ANSWER_MS = 12_000; // of that, for what is still being worked on: the longest `wait` of the desktop is 10 s

/**
 * The requests a server over stdio has not answered yet. Its client may close its side and still read the answers, so
 * what was asked is answered before the program ends: with what comes of it, or with why nothing does.
 */
export function openRequests(send) {
  const open = new Set();
  let none = null;
  const over = (r) => { const was = open.delete(r); if (!open.size) none?.(); return was; };
  const answers = {
    get size() { return open.size; },
    /** One that is answered later: done(msg) sends that, once; done() is for one nobody waits for any more. */
    begin(id) { const r = { id }; open.add(r); return (msg) => { if (over(r) && msg) send({ id, ...msg }); }; },
    /** One that a job answers with its result. */
    async answer(id, job) {
      const done = answers.begin(id);
      try { done({ result: await job() }); } catch (e) { done({ error: { code: -32603, message: String(e?.message ?? e) } }); }
    },
    /** What is still open will not be answered any more: it is told so. */
    giveUp(why) { for (const r of [...open]) if (over(r)) send({ id: r.id, error: { code: -32000, message: why } }); },
    /** Nothing more is asked. `stop()`: frees what the server has, once all is answered or given up. */
    async end({ code = 0, stop = () => {}, wait = ANSWER_MS } = {}) {
      const since = Date.now();
      process.stdout.on('error', () => leave(code)); // whoever asked has gone
      if (open.size) await new Promise((ok) => { none = ok; setTimeout(ok, wait); });
      answers.giveUp('The server is ending and this was not finished.');
      try { await stop(); } catch { /* it ends all the same */ }
      leaveWritten(code, { wait: Math.max(1000, LAST_MS - (Date.now() - since)) });
    },
  };
  return answers;
}
