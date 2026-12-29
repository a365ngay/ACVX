/*
 * The claims of a turn (claims.mjs) for the server: puts together what they are held against, keeps what was found
 * with the chat (`chat.claims`, the last ones, shown below the reply) and in its log (claim-log.mjs), and says what
 * the gate asks the agent when it is on (config `claims.gate`).
 */
import { statSync } from 'node:fs';
import { resolve } from 'node:path';

import { addRecord } from '../claim-log.mjs';
import { alarms, allRuns, checkClaims, proofRequest } from '../claims.mjs';
import { changes } from '../checkpoint.mjs';
import { keepChat } from '../chats.mjs';
import { holds } from '../orchestrator.mjs';
import { within } from '../path-map.mjs';

export { followSteps } from '../claims.mjs';

const KEPT = 50; // turns, as with the changes
const RUNS_KEPT = 6;

/** Was this file written since `at`? null: it is not there; undefined: not in the project, so it is not looked at. */
const writtenSince = (cwd, at) => (path) => {
  const file = resolve(cwd, path);
  if (/^[\\/]{2}/.test(path) || !within(file, cwd)) return undefined;
  try { return statSync(file).mtimeMs >= at - 1000; } catch (e) { return e.code === 'ENOENT' ? null : undefined; }
};

/** The turn that just ended, as the last entries of the history tell it. */
function lastTurn(entries) {
  let from = entries.length - 1;
  while (from > 0 && !(entries[from].role === 'user' && !entries[from].injected)) from -= 1;
  const of = (role) => entries.slice(from).filter((e) => e.role === role).map((e) => e.text ?? '').join('\n\n');
  return { ask: of('user'), reply: of('assistant') };
}

/**
 * The checks of earlier turns that may still tell how things are: the last tests and the last builds, each with `moved`:
 * are files different now (`pre`, the folder as this turn found it) from what it ran on? Whoever changed them: a later
 * turn, one that was taken back, you. null: that cannot be told.
 */
export async function earlierRuns(cfg, chat, pre) {
  const out = [];
  for (const kind of ['tests', 'build']) {
    const had = (chat.claims ?? []).findLast((x) => x.runs?.some((r) => r.kind === kind));
    if (!had) continue;
    const moved = !pre || !had.tree ? null : had.tree === pre ? false : await changes(cfg, chat.cwd, had.tree, pre).then((l) => l.length > 0, () => null);
    out.push(...had.runs.filter((r) => r.kind === kind).map((r) => ({ ...r, moved })));
  }
  return out;
}

/** The record of a turn, or null when there is nothing to tell. `cp`: the change it left; `tree`: the folder after it; `over` false: it was cut off, so only what its tests came to is kept. */
export function claimsOf({ chat, entries, steps, checks, cp, seen, tree = null, earlier = [], concurrent, startedAt, turn, proof = false, over = true }) {
  const { ask, reply } = lastTurn(entries);
  const others = (chat.checkpoints ?? []).filter((x) => x.id !== cp?.id);
  const whole = !cp || cp.list.length === cp.files; // of a very large change the end is not listed
  const found = !over ? null : checkClaims({
    reply, ask, steps, runs: checks, changed: seen ? (cp?.list ?? []).map((f) => f.path) : null,
    before: others.flatMap((x) => (x.list ?? []).map((f) => f.path)), earlier,
    alone: whole && !concurrent, root: chat.cwd, fresh: writtenSince(chat.cwd, startedAt),
  });
  const runs = allRuns(steps, checks).slice(-RUNS_KEPT).map(({ inputs, ...r }) => r);
  if (!found && !runs.length) return null;
  return { id: turn, at: new Date().toISOString(), idx: entries.length - 1, ...(proof ? { proof: true } : {}), ...found, ...(runs.length ? { runs, ...(tree ? { tree } : {}) } : {}) };
}

/** Keeps a record: in the log first, so the chat never knows of one that is not there (`unlogged` when that failed). { problem }: the log could not be written. */
export function keepClaims(cfg, chat, record) {
  let problem = null;
  try { chat.claimLog = addRecord(cfg, chat.id, record); } catch (e) { problem = e.code ?? e.message; }
  chat.claims = [...(chat.claims ?? []), problem ? { ...record, unlogged: true } : record].slice(-KEPT);
  keepChat(cfg, chat);
  return { problem };
}

/** What to ask the agent now, or null: the gate is off, all holds, or something else waits in the chat. */
export function proofFor(cfg, chat, record, { text, busy, agent = null }) {
  if (agent && !holds(agent)) return null; // what it would run could not be left to you
  if (cfg.claims?.gate !== true || cfg.claims?.on === false || busy || !alarms(record).length) return null;
  return proofRequest(record, text);
}
