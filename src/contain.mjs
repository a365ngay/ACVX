/*
 * What runs from a timer has nobody who catches what it throws: one folder that cannot be read for a moment would end
 * the whole server, with every turn in it (review 7, F71). So each of these jobs stands alone: what it throws, or what
 * its promise ends with, stays with it, the other jobs go on, and it is tried again at its next time.
 */
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

import { ensureDir } from './fsx.mjs';
import { acmHome } from './paths.mjs';

export function appLog(env, line) {
  try { appendFileSync(join(ensureDir(acmHome(env)), 'app.log'), `${new Date().toISOString()} ${line}\n`); } catch { /* nowhere to write */ }
}

const AGAIN_MS = 60 * 60_000; // the same trouble of the same job, every few seconds: written down once an hour

/** contain(name, job): the job as a function that never throws and whose promise never fails. Only the kind of trouble is written down, never its text: a path can be in it. */
export function container({ env = process.env, log = (line) => appLog(env, line), now = () => performance.now() } = {}) {
  const told = new Map();
  const failed = (name, error) => {
    try {
      const kind = String(error?.code ?? error?.name ?? 'error').replace(/[^\w.-]/g, '').slice(0, 40);
      const key = `${name} ${kind}`;
      if (now() - (told.get(key) ?? -Infinity) < AGAIN_MS) return;
      told.set(key, now());
      log(`background job failed, tried again at its next time: ${key}`);
    } catch { /* it is only a note */ }
  };
  return (name, job) => () => {
    try {
      const out = job();
      if (typeof out?.then === 'function') return out.then((x) => x, (e) => { failed(name, e); });
      return out;
    } catch (e) { failed(name, e); return undefined; }
  };
}
