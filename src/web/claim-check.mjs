/*
 * The claims of a turn (claims.mjs) for the server: puts together what they are held against, keeps what was found
 * with the chat (`chat.claims`, the last ones, shown below the reply) and in its log (claim-log.mjs), and says what
 * the gate asks the agent when it is on (config `claims.gate`).
 */
import { statSync } from 'node:fs';
import { resolve } from 'node:path';

import { addRecord } from '../claim-log.mjs';
import { alarms, allRuns, checkClaims, proofRequest } from '../claims.mjs';
import { keepChat } from '../chats.mjs';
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

/** The record of a turn, or null when there is nothing to tell. `cp`: the change it left. */
export function claimsOf({ chat, entries, steps, checks, cp, seen, concurrent, startedAt, turn, proof = false }) {
  const { ask, reply } = lastTurn(entries);
  const others = (chat.checkpoints ?? []).filter((x) => x.id !== cp?.id);
  // checks of an earlier turn still hold while no turn changed anything after them, and nothing was undone
  const had = (chat.claims ?? []).findLast((x) => x.runs?.length);
  const still = had && !others.some((x) => x.idx > had.idx || x.undone?.at > had.at || x.reverted?.length);
  const whole = !cp || cp.list.length === cp.files; // of a very large change the end is not listed
  const found = checkClaims({
    reply, ask, steps, runs: checks, changed: seen ? (cp?.list ?? []).map((f) => f.path) : null,
    before: others.flatMap((x) => (x.list ?? []).map((f) => f.path)), earlier: still ? had.runs : [],
    alone: whole && !concurrent, fresh: writtenSince(chat.cwd, startedAt),
  });
  const runs = allRuns(steps, checks).slice(-RUNS_KEPT).map(({ inputs, ...r }) => r);
  if (!found && !runs.length) return null;
  return { id: turn, at: new Date().toISOString(), idx: entries.length - 1, ...(proof ? { proof: true } : {}), ...found, ...(runs.length ? { runs } : {}) };
}

/** Keeps a record: in the log first, so the chat never knows of one that is not there. { problem }: the log could not be written. */
export function keepClaims(cfg, chat, record) {
  let problem = null;
  try { chat.claimLog = addRecord(cfg, chat.id, record); } catch (e) { problem = e.code ?? e.message; }
  chat.claims = [...(chat.claims ?? []), record].slice(-KEPT);
  keepChat(cfg, chat);
  return { problem };
}

/** What to ask the agent now, or null: the gate is off, all holds, or something else waits in the chat. */
export function proofFor(cfg, chat, record, { text, busy }) {
  if (cfg.claims?.gate !== true || cfg.claims?.on === false || busy || !alarms(record).length) return null;
  return proofRequest(record, text);
}
