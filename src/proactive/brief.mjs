/*
 * The daily brief: what waits for you, what failed and how much was done in the projects you chose, once a day at the
 * time you set, on the board. No AI, no message to any chat, nothing sent anywhere. It only reads.
 *
 * Everything here is worked out from what is passed in: the clock, the board as it is (web/board.mjs) and the events
 * (events.mjs). The board says how things are now; it shows only the newest twenty of what was done, so what was done
 * is counted from the events alone.
 */
import { hhmm } from '../schedule.mjs';
import { usedNow } from '../team-budget.mjs';

const DAY = 86_400_000;
const WEEK = 7 * DAY;
export const WAIT_MS = 10 * 60_000; // you may be answering it right now
const QUOTA_FRESH_MS = 15 * 60_000;
const QUOTA_LOW = 90; // percent used
const DONE_ROWS = 10;
export const CLOCK_WRONG = 1.5 * DAY; // further ahead than any time zone or a day put back explains

/* ---------------- when ---------------- */

export const computerZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const zoneOk = (zone) => { try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true; } catch { return false; } };

/** The settings from the page, checked. Throws with a message for you. `zone` null: that of this computer. */
export function normalizeBrief(input, prev = {}) {
  const wrong = () => { throw new Error('Cài đặt bản tin không hợp lệ'); };
  const s = { on: prev.on === true, projects: prev.projects ?? [], at: prev.at ?? '08:30', zone: prev.zone ?? null, days: prev.days ?? [0, 1, 2, 3, 4, 5, 6] };
  if (input.on !== undefined) { if (typeof input.on !== 'boolean') wrong(); s.on = input.on; }
  if (input.projects !== undefined) {
    if (!Array.isArray(input.projects) || input.projects.length > 200 || input.projects.some((p) => typeof p !== 'string' || !p || p.length > 1000)) wrong();
    s.projects = [...new Set(input.projects)];
  }
  if (input.at !== undefined) { s.at = hhmm(input.at); if (!s.at) wrong(); }
  if (input.zone !== undefined) { if (input.zone !== null && (typeof input.zone !== 'string' || !zoneOk(input.zone))) wrong(); s.zone = input.zone; }
  if (input.days !== undefined) {
    s.days = [...new Set((Array.isArray(input.days) ? input.days : []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
    if (!s.days.length) throw new Error('Chọn ít nhất một ngày trong tuần');
  }
  if (s.on && !s.projects.length) throw new Error('Chọn ít nhất một dự án cho bản tin');
  return s;
}

/** What a clock on the wall there shows at `t`, as if it were UTC. */
function wall(t, zone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    .formatToParts(t).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}
const dayName = (t) => new Date(t).toISOString().slice(0, 10);

/** When it is `at` on that day there. Twice (the clock is put back): the first. Never (put forward): as much later. */
export function timeAt(day, at, zone) {
  const want = Date.parse(`${day}T${at}:00Z`);
  const [before, after] = [want - DAY, want + DAY].map((t) => want - (wall(t, zone) - t));
  return [before, after].sort((a, b) => a - b).find((t) => wall(t, zone) === want) ?? before;
}

/** The latest of the chosen times up to now, or the first one after it: { day, at }. */
export function slot({ at, zone, days }, now, next = false) {
  const z = zone ?? computerZone();
  const today = Date.parse(dayName(wall(now, z)));
  for (let n = 0; n <= 8; n += 1) {
    const day = today + (next ? n : -n) * DAY;
    if (!days.includes(new Date(day).getUTCDay())) continue;
    const t = timeAt(dayName(day), at, z);
    if (next ? t > now : t <= now) return { day: dayName(day), at: t };
  }
  return null;
}

/**
 * The day whose brief is to be made now, or null. Missed ones (ACVX closed, the computer asleep) are not made up one
 * by one: only the latest. `made`: [{ day, at }]. A day has one brief, also when the clock or the time zone changed.
 */
export function due(settings, now, { since, made }) {
  const s = slot(settings, now);
  if (!s || s.at < since || made.some((x) => x.day === s.day)) return null;
  // one from a time that has not come: the clock was wrong when it was made, and it says nothing
  const last = made.filter((x) => x.at <= now + CLOCK_WRONG).map((x) => x.day).sort().at(-1);
  return last && last >= s.day ? null : s.day;
}

/* ---------------- what ---------------- */

/** Of these accounts ([{ quota }]): how many are nearly used up, and of how many nobody knows it now. */
export function quotaNow(accounts, now) {
  const out = { known: 0, unknown: 0, low: 0 };
  for (const { quota: q } of accounts) {
    const age = now - q?.fetchedAt;
    const used = q && !q.stale && !q.error && age >= 0 && age <= QUOTA_FRESH_MS ? usedNow(q, now) : null;
    if (used === null) out.unknown += 1; else { out.known += 1; if (used > QUOTA_LOW) out.low += 1; }
  }
  return out;
}

const latestBy = (list, key) => { const out = new Map(); for (const e of list) { const k = key(e); if (!(out.get(k)?.at > e.at)) out.set(k, e); } return out; };
/** The part of the board that is about these projects. */
const mineOf = (view, mine) => ({ waiting: view.waiting.filter((x) => mine(x.cwd)), running: new Set(view.running.filter((x) => mine(x.cwd)).map((x) => x.chat)) });

const WAITS = ['approval', 'delivery', 'ask', 'cut', 'flow', 'review', 'doubt', 'expired'];
const FAILS = ['failed', 'turn-failed'];
function count(rows) {
  const n = (kinds) => rows.filter((r) => kinds.includes(r.kind)).length;
  return { waiting: n(WAITS), failed: n(FAILS), unverified: n(['unverified']) };
}

/**
 * The brief: { at, from, partial, counts: { waiting, failed, unverified, done }, quota, rows: [{ kind, chat, at, id? }] }.
 * `chats`: chat -> its folder. `mine(folder)`: is it of a project you chose. `since`: when the last of them was chosen.
 * Every row that waits or failed is there; of what was done only the latest, and the number of all.
 */
export function makeBrief({ now, from, since, view, mine, chats, events, gaps = [], quota }) {
  const start = Math.max(from, now - WEEK);
  const board = mineOf(view, mine);
  const rows = [];
  // from a time to come: the clock was put back, and how long it has waited is not known
  const waited = (x) => { const age = now - x.at; return age < 0 || age >= WAIT_MS; };
  for (const x of board.waiting) {
    if (x.kind !== 'failed' && x.kind !== 'delivery' && !waited(x)) continue;
    rows.push({ kind: x.kind, chat: x.chat, at: x.at, ...(x.id ? { id: x.id } : {}) });
  }
  const told = events.filter((e) => e.at > start && e.at <= now && chats.has(e.chat) && mine(chats.get(e.chat)));
  const turns = told.filter((e) => e.kind === 'turn');
  const lastTurn = latestBy(turns, (e) => e.chat);
  const onBoard = new Set(board.waiting.map((x) => x.chat));
  const free = (chat) => !onBoard.has(chat) && !board.running.has(chat) && !rows.some((r) => r.chat === chat);
  const add = (kind, e) => { if (free(e.chat)) rows.push({ kind, chat: e.chat, at: e.at }); };

  // nobody answered in time and the agent went on without: unless there has been another turn since
  for (const e of latestBy(told.filter((x) => x.kind === 'approval' && x.state === 'expired'), (x) => x.chat).values()) {
    const later = lastTurn.get(e.chat);
    if (!later || later.turn === e.turn || later.at <= e.at) add('expired', e);
  }
  for (const e of lastTurn.values()) if (e.state === 'failed') add('turn-failed', e);
  // a check is about one state of the files: the last word on it counts, and one the board does not show any more is old
  const trees = latestBy(told.filter((e) => e.kind === 'check'), (e) => `${e.chat}/${e.tree ?? e.turn}`);
  for (const e of latestBy([...trees.values()], (x) => x.chat).values()) if (e.state === 'failed') add('old-failed', e);
  for (const e of lastTurn.values()) if (e.state === 'unverified') add('unverified', e);
  const done = turns.filter((e) => e.state === 'ok');
  for (const e of [...latestBy(done, (x) => x.chat).values()].sort((a, b) => b.at - a.at).slice(0, DONE_ROWS)) add('done', e);
  return { at: now, from: start, partial: since > start || gaps.length > 0, counts: { ...count(rows), done: done.length }, quota, rows };
}

/**
 * A brief made earlier, as it stands: what you have dealt with since is left out, and `handled` says how many.
 * `after`: the chats where a turn ended since.
 */
export function standingBrief(brief, { view, mine, chats, after }) {
  const board = mineOf(view, mine);
  const open = (r) => {
    if (!chats.has(r.chat) || !mine(chats.get(r.chat))) return false;
    if (r.kind === 'done') return true;
    if (['expired', 'turn-failed', 'old-failed', 'unverified'].includes(r.kind)) return !after.has(r.chat) && !board.running.has(r.chat);
    return board.waiting.some((x) => x.kind === r.kind && x.chat === r.chat && (x.id ?? null) === (r.id ?? null));
  };
  const rows = brief.rows.filter(open);
  return { ...brief, rows, counts: { ...count(rows), done: brief.counts.done }, handled: brief.rows.filter((r) => r.kind !== 'done' && !rows.includes(r)).length };
}
