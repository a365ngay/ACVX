/*
 * What the check of a review package is worth now. Only a command that ran to its end on exactly the files of the
 * package counts, and only while the project's folder, the command and the files it reads outside Git are the same.
 */
import { judgeRun } from '../web/public/verdict.js';

/** The results you may approve on. */
export const ENOUGH = ['passed', 'partial'];

/**
 * { state, why? }. `state`: none (no check yet), running, cut (ACVX ended meanwhile, or the check could not be done), stale,
 * or as verdict.js has it: passed, partial, unverified, failed. `run`: the last one. `moved`: files that are different now; null when
 * nobody could look. `command`: the one the project has now.
 */
export function evidence(run, { moved = null, command = null } = {}) {
  if (run?.state === 'running') return { state: 'running' };
  if (moved === null) return { state: 'stale', why: 'unknown' };
  if (moved.length) return { state: 'stale', why: 'files' };
  if (!run) return { state: 'none' };
  if (run.state !== 'ended' || !run.result) return { state: 'cut' };
  if (run.command !== command) return { state: 'stale', why: 'command' };
  return judgeRun(run.result);
}
