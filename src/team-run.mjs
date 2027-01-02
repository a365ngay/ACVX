/*
 * Where one run of an agent team is, on the disk (<hub>/team-runs-v1/<chat>.json): the plan, and for every task whether
 * it waits, runs, is done or failed, with what its agent said. Written before a task starts and when it is over. So after
 * ACVX was cut off with it, what is done is not done again, a task that was under way is known to be in doubt, and the
 * copy everything was put together in is found again. The last run of a chat stays there, over, for the project's view.
 *
 * It never starts anything: going on is yours to say (recover.mjs asks for a team's turn). An older ACVX does not know
 * the folder. It is in no export; it holds what the agents said, so it is for your eyes only (0600).
 */
import { readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { ensureDir, PRIVATE, readJson, writeFileAtomic } from './fsx.mjs';

const V = 1;
const DAY = 86_400_000;
const KEEP_MS = 30 * DAY;
const RESUME_MS = 7 * DAY;
const SAID = 6000; // of an agent's reply: what the tasks after it and the review are given
const isChat = (id) => typeof id === 'string' && /^[\w-]{1,80}$/.test(id);

export const runsDir = (cfg) => join(cfg.hub, 'team-runs-v1');
const fileOf = (cfg, chat) => join(runsDir(cfg), `${chat}.json`);

/** The run kept for a chat, or null: none, damaged, or of a later ACVX. */
export function readRun(cfg, chat) {
  if (!isChat(chat)) return null;
  let r;
  try { r = readJson(fileOf(cfg, chat), null); } catch { return null; }
  if (r?.v !== V || r.chat !== chat || !Array.isArray(r.plan?.tasks) || !r.tasks || typeof r.tasks !== 'object') return null;
  return r;
}

export function dropRun(cfg, chat) { if (isChat(chat)) rmSync(fileOf(cfg, chat), { force: true }); }

/** May a turn that was cut off go on with its team's run? `planned` false: a run whose plan was still being written. */
export function goesOn(cfg, chat, asked, now = Date.now(), planned = true) {
  const r = readRun(cfg, chat.id);
  return r && !r.over && Boolean(r.planned) === planned && r.asked === asked && r.cwd === chat.cwd && now - r.at < RESUME_MS ? r : null;
}

/** What is over for a month goes; also of a chat that is gone (`has`). Never throws. */
export function tidyRuns(cfg, { has = () => true, now = Date.now() } = {}) {
  let files = [];
  try { files = readdirSync(runsDir(cfg)).filter((f) => f.endsWith('.json')); } catch { return; }
  for (const f of files) {
    try { if (!has(f.slice(0, -5)) || statSync(join(runsDir(cfg), f)).mtimeMs < now - KEEP_MS) rmSync(join(runsDir(cfg), f), { force: true }); } catch { /* in use: the next time */ }
  }
}

const brief = (r) => ({
  id: r.id, title: r.title, role: r.role, ok: r.ok === true, ...(r.profile ? { profile: r.profile } : {}), ...(r.blocked ? { blocked: true } : {}),
  ...(r.uncertain ? { uncertain: true } : {}), ...(r.budget ? { budget: true } : {}), ...(r.error ? { error: String(r.error).slice(0, 1000) } : {}),
  ...(r.files?.length ? { files: r.files.slice(0, 50) } : {}), text: String(r.text ?? '').slice(-SAID),
});

/**
 * Follows a run. `asked`: what you wrote, the same for a turn that goes on with one that was cut off (`again`): then
 * `before` is that run. `onBroken`: it could not be written (once); the run goes on, only not after a crash.
 */
export function followTeam(cfg, chat, { asked, again = false, now = Date.now, onBroken = () => {} }) {
  const before = again ? goesOn(cfg, chat, asked, now()) : null;
  // tasks can be done before the plan is (stream): it is planned anew, by someone who is told of them
  const early = again && !before ? goesOn(cfg, chat, asked, now(), false) : null;
  const run = before ? { ...before, pid: process.pid, resumed: (before.resumed ?? 0) + 1, seen: now(), stopped: undefined }
    : { v: V, chat: chat.id, cwd: chat.cwd, asked, at: now(), seen: now(), pid: process.pid, planned: false, plan: { summary: '', tasks: [] }, tasks: {}, hold: null };
  let broken = false;
  const save = () => {
    run.seen = now();
    try { ensureDir(runsDir(cfg)); writeFileAtomic(fileOf(cfg, chat.id), JSON.stringify(run), { mode: PRIVATE }); } catch {
      // an old record must not say that a task waits while it runs
      try { rmSync(fileOf(cfg, chat.id), { force: true }); } catch { /* said below */ }
      if (!broken) { broken = true; onBroken(); }
    }
  };
  return {
    before,
    early: early && Object.keys(early.tasks).length ? early : null,
    run,
    plan(plan, planned) { run.plan = { summary: plan.summary, tasks: plan.tasks }; run.planned = planned; save(); },
    task(id, state, result = null) { run.tasks[id] = { state, at: now(), ...(result ? { result: brief(result) } : {}) }; save(); },
    hold(hold) { run.hold = hold; save(); },
    note(more) { Object.assign(run, more); save(); },
    over(outcome, more = {}) { Object.assign(run, more, { over: now(), outcome }); save(); },
    /** Nothing came of it that is worth a line: one agent did it. */
    forget() { dropRun(cfg, chat.id); },
  };
}

/**
 * The tasks of a run as they stand: [{ id, title, role, files, after, state, waits?, error?, profile?, at? }]. `state`:
 * waiting, running, done, failed, blocked, uncertain (it was under way when ACVX ended, or its account gave out in a step).
 * `live`: this run is going on now.
 */
export function tasksOf(run, { live = false } = {}) {
  const over = (id) => run.tasks[id]?.state;
  return run.plan.tasks.map((t) => {
    const s = run.tasks[t.id];
    const waits = (t.after ?? []).filter((a) => run.plan.tasks.some((x) => x.id === a) && over(a) !== 'done');
    let state = s?.state ?? 'waiting';
    if (state === 'running' && !live) state = 'uncertain';
    if (s?.result?.uncertain) state = 'uncertain';
    return {
      id: t.id, title: t.title, role: t.role, files: t.files ?? [], after: t.after ?? [], state, ...(s?.at ? { at: s.at } : {}),
      ...(['waiting', 'blocked'].includes(state) && waits.length ? { waits } : {}), ...(s?.result?.error ? { error: s.result.error } : {}), ...(s?.result?.profile ? { profile: s.result.profile } : {}),
    };
  });
}
