/*
 * How long each part of a turn takes, kept on this machine: ~/.acm/timings.jsonl. A line holds only
 * times, the platform and why a kept process was or was not used; never a chat, a path, a prompt or
 * an account. Lines go away after KEEP_DAYS. Nothing is sent anywhere.
 *
 *   prepare  your message is in -> the CLI is called
 *   start    -> the CLI answers for the first time (a kept process: at once)
 *   wait     -> its first words (the model reads and thinks)
 *   show     -> they are on your screen (only the page that sent the message, and while you look)
 *   total    your message is in -> the turn is over
 *   stop     you pressed Stop -> everything it ran is gone
 *
 * All but `show` come from one steady clock in this process; `show` joins two clocks (the page's and
 * this one's, each counting from the same message), so it is off by the way between them.
 * A turn is kept whatever became of it: `outcome`, how many accounts it took (`tries`), whether a
 * team did it. Its speed is only counted when one account did it all and it ended well; the report
 * says how many others there were, and why. Lines with `count` are events: what became of a suggested
 * next message, a message whose delivery is not known.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { appendFileSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { ensureDir, PRIVATE, writeFileAtomic } from './fsx.mjs';
import { acmHome } from './paths.mjs';

const KEEP_DAYS = 30;
const KEEP_BYTES = 2_000_000;
const DAY = 86_400_000;
const PARTS = ['prepare', 'start', 'wait', 'show', 'total'];
export const COUNTS = ['hint-shown', 'hint-tab', 'hint-sent', 'hint-edited', 'hint-dismissed', 'hint-typed', 'delivery-unknown'];
/** Why a turn did not get a kept process. `new`: the session had none to keep yet. */
const COLD = ['new', 'expired', 'limit', 'changed', 'session-changed', 'ended', 'none', 'off'];

const NONE = { call() {}, mark() {}, warm() {} };
const current = new AsyncLocalStorage();
export const withTiming = (timing, fn) => current.run(timing, fn);
/** The timing of the turn this code runs for; does nothing when none is taken. Ask at the start: a kept process calls back from an older turn. */
export const turnTiming = () => current.getStore() ?? NONE;

export function createTiming(now = () => performance.now()) {
  const t0 = now();
  let at = {};
  let calls = 0;
  let stopped;
  let ended;
  let provider = null;
  let warm = null;
  return {
    /** A CLI is called; again when the turn went on with another account. */
    call(id) { calls += 1; provider = id; warm = null; at = { call: now() }; },
    /** 'ready' or 'first'; only the first time counts. */
    mark(name) { if (name === 'over') ended ??= now(); at[name] ??= now(); },
    stop() { stopped ??= now(); },
    warm(why) { warm ??= why; },
    /** What is kept; null when no CLI ran. The parts only when one ran (a switch says nothing about speed). */
    result({ ok, painted = null, outcome = ok ? 'ok' : 'failed', team = false }) {
      if (!calls && !team) return null;
      const span = (a, b) => (a === undefined || b === undefined ? null : Math.max(0, Math.round(b - a)));
      const first = span(t0, at.first);
      const whole = { ok: Boolean(ok), outcome, ...(stopped === undefined ? {} : { stop: span(stopped, ended ?? now()) }), total: span(t0, ended ?? now()) };
      if (team) return { provider: 'team', team: true, ...whole };
      if (calls > 1) return { provider, tries: calls, ...whole };
      return {
        provider, ...whole, ...(warm ? { warm } : {}),
        prepare: span(t0, at.call), start: span(at.call, at.ready), wait: span(at.ready, at.first),
        show: painted !== null && first !== null && painted >= first ? Math.round(painted - first) : null,
      };
    },
  };
}

/** A runner's callbacks, with its first sign of life and its first words noted. */
export function noteFirsts(timing, { onEvent, onPreview }) {
  return {
    onEvent: onEvent && ((ev) => {
      if (ev?.type !== 'warn' && ev?.type !== 'session') timing.mark('ready'); // those can come from ACVX itself
      if (ev?.type === 'text') timing.mark('first');
      onEvent(ev);
    }),
    onPreview: onPreview && ((text) => { timing.mark('ready'); timing.mark('first'); onPreview(text); }),
  };
}

/* Why a kept process is not there any more: session id -> reason (the last 200). */
const gone = new Map();
export function noteGone(id, why) {
  if (!id) return;
  gone.delete(id);
  gone.set(id, why);
  if (gone.size > 200) gone.delete(gone.keys().next().value);
}
export function whyGone(id) {
  const why = gone.get(id) ?? 'none';
  gone.delete(id);
  return why;
}

export const timingsFile = (env = process.env) => join(acmHome(env), 'timings.jsonl');
const read = (file) => {
  let text = '';
  try { text = readFileSync(file, 'utf8'); } catch { return []; }
  return text.split('\n').flatMap((l) => { try { const r = JSON.parse(l); return Number.isFinite(r?.at) ? [r] : []; } catch { return []; } });
};

let trimmedAt = 0;
/** Never in a turn's way: a disk that refuses only costs the measurement. */
export function saveTiming(record, { env = process.env, now = Date.now() } = {}) {
  if (!record) return;
  const file = timingsFile(env);
  try {
    ensureDir(dirname(file));
    appendFileSync(file, `${JSON.stringify({ at: now, ...record })}\n`, { mode: PRIVATE });
    if (now - trimmedAt < DAY && statSync(file).size < KEEP_BYTES) return;
    trimmedAt = now;
    let keep = read(file).filter((r) => r.at > now - KEEP_DAYS * DAY).map((r) => `${JSON.stringify(r)}\n`);
    if (keep.join('').length > KEEP_BYTES / 2) keep = keep.slice(-Math.ceil(keep.length / 2));
    writeFileAtomic(file, keep.join(''), { mode: PRIVATE });
  } catch { /* not measured */ }
}

/** One more of COUNTS happened. */
export const countEvent = (count, opts) => { if (COUNTS.includes(count)) saveTiming({ count }, opts); };
/** Forget all of it. */
export const clearTimings = (env = process.env) => rmSync(timingsFile(env), { force: true });

const percentile = (sorted, p) => sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)];

/** Per platform: how many turns, p50 and p95 of each part, and how often a kept process was used. */
export function timingStats({ env = process.env, days = KEEP_DAYS, now = Date.now() } = {}) {
  const by = new Map();
  const counts = {};
  const team = { turns: 0, passed: 0, failed: 0, unverified: 0, stopped: 0 };
  for (const r of read(timingsFile(env))) {
    if (r.at <= now - days * DAY) continue;
    if (COUNTS.includes(r.count)) counts[r.count] = (counts[r.count] ?? 0) + 1;
    if (r.team) { team.turns += 1; if (Object.hasOwn(team, r.outcome) && r.outcome !== 'turns') team[r.outcome] += 1; continue; }
    if (!r.provider) continue;
    by.set(r.provider, [...(by.get(r.provider) ?? []), r]);
  }
  return {
    keepDays: KEEP_DAYS, counts, team,
    providers: [...by].map(([provider, rows]) => {
      const parts = {};
      for (const part of PARTS) {
        const v = rows.filter((r) => r.ok && !(r.tries > 1) && Number.isFinite(r[part])).map((r) => r[part]).sort((a, b) => a - b);
        parts[part] = v.length ? { n: v.length, p50: percentile(v, 0.5), p95: percentile(v, 0.95) } : null;
      }
      const cold = {};
      let hits = 0;
      for (const { warm } of rows) if (warm === 'hit') hits += 1; else if (COLD.includes(warm)) cold[warm] = (cold[warm] ?? 0) + 1;
      // a first message cannot have one, and `off` never would: the rate is about the others
      const could = hits + Object.entries(cold).reduce((n, [why, c]) => n + (why === 'new' || why === 'off' ? 0 : c), 0);
      // turns whose speed is not counted above, and why; `before`: from when only the others were kept
      const skipped = { failed: 0, stopped: 0, switched: 0, unpainted: 0 };
      for (const r of rows) {
        if (r.tries > 1) skipped.switched += 1; else if (r.outcome === 'stopped') skipped.stopped += 1; else if (!r.ok) skipped.failed += 1; else if (!Number.isFinite(r.show)) skipped.unpainted += 1;
      }
      const stops = rows.filter((r) => Number.isFinite(r.stop)).map((r) => r.stop).sort((a, b) => a - b);
      return { provider, turns: rows.length, skipped, before: rows.filter((r) => !r.outcome).length, stop: stops.length ? { n: stops.length, p50: percentile(stops, 0.5), p95: percentile(stops, 0.95) } : null, parts, warm: { hits, could, cold } };
    }).sort((a, b) => b.turns - a.turns),
  };
}
