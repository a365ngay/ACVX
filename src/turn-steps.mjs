/*
 * What a turn waits for, step by step, and where the waits of many turns were: <hub>/timing-steps-v1/steps.jsonl, one
 * line for every try of an agent (turn-timing.mjs measures it). A line holds step names, milliseconds, yes or no, and a
 * random id; never a chat, a project, an account or a word of yours. An older ACVX does not know the folder.
 */
import { randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { ensureDir, PRIVATE, writeFileAtomic } from './fsx.mjs';

const DAY = 86_400_000;
export const STEP_DAYS = 7;
export const STEP_TURNS = 5000;
const KEEP_BYTES = 3_000_000;
export const FEW = 20; // below that a step is not compared with others

/** In the order a turn comes by them. `probe` and `wake` are parts of `browser`, `plan` of a turn that found out it needs no team. */
export const STEPS = ['update', 'check', 'lock', 'snapshot', 'first', 'record', 'browser', 'probe', 'wake', 'mobile', 'plan', 'context', 'mcp', 'agent', 'reply', 'paint'];
/** Said while one takes long; the page counts the seconds. For the phone too, which shows it as it is. */
export const STEP_SAYS = {
  update: 'Đang cập nhật CLI', check: 'Đang dừng lượt kiểm tra trước', lock: 'Đang đợi lượt chụp',
  snapshot: 'Đang ghi trạng thái của dự án để hoàn tác được. Lượt chạy ngay khi xong.',
  first: 'Lần đầu ghi trạng thái của dự án này để hoàn tác được. Dự án lớn có thể mất vài phút; lượt chạy ngay khi xong.',
  record: 'Đang ghi lượt chạy', browser: 'Đang nối trình duyệt', mobile: 'Đang mở Android', context: 'Đang soạn ngữ cảnh', mcp: 'Đang chuẩn bị công cụ', agent: 'Đang khởi động agent',
};
const OUTCOMES = ['ok', 'failed', 'stopped', 'limit'];

export const stepsFile = (cfg) => join(cfg.hub, 'timing-steps-v1', 'steps.jsonl');

const ms = (x) => Number.isFinite(x) && x >= 0;
const good = (r) => r?.v === 1 && Number.isFinite(r.at) && typeof r.turn === 'string' && r.steps && typeof r.steps === 'object';
const parse = (text) => text.split('\n').flatMap((l) => { try { const r = JSON.parse(l); return good(r) ? [r] : []; } catch { return []; } });

/** The lines of the last turns that count, no matter how often the file is cut down. */
function within(rows, now, days) {
  const recent = rows.filter((r) => r.at > now - days * DAY);
  const turns = new Set();
  let from = recent.length;
  while (from > 0 && (turns.has(recent[from - 1].turn) || turns.size < STEP_TURNS)) turns.add(recent[from -= 1].turn);
  return recent.slice(from);
}

let trimmedAt = 0;
/** `tries`: createTiming().steps(). Never in a turn's way: a disk that refuses only costs the measurement. */
export function saveSteps(cfg, tries, { now = Date.now() } = {}) {
  if (!tries?.length) return false;
  const file = stepsFile(cfg);
  const turn = randomUUID().slice(0, 13);
  try {
    ensureDir(dirname(file));
    appendFileSync(file, tries.map((t, i) => `${JSON.stringify({ v: 1, at: now, turn, try: i + 1, ...t })}\n`).join(''), { mode: PRIVATE });
    if (now - trimmedAt < DAY && statSync(file).size < KEEP_BYTES) return true;
    trimmedAt = now;
    writeFileAtomic(file, within(parse(readFileSync(file, 'utf8')), now, STEP_DAYS).map((r) => `${JSON.stringify(r)}\n`).join(''), { mode: PRIVATE });
    return true;
  } catch { return false; }
}

export const clearSteps = (cfg) => rmSync(stepsFile(cfg), { force: true });

const at = (sorted, p) => sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)];
function rowsOf(rows) {
  const over = (v, limit) => v.filter((x) => x > limit).length / v.length;
  return STEPS.map((step) => {
    const v = rows.map((r) => r.steps[step]).filter(ms).sort((a, b) => a - b);
    if (!v.length) return { step, n: 0 };
    return { step, n: v.length, p50: at(v, 0.5), p90: at(v, 0.9), over2: over(v, 2000), over10: over(v, 10_000), sum: v.reduce((a, b) => a + b, 0) };
  });
}

/** What a group of tries has in common. */
export const GROUPS = {
  all: () => true, warm: (r) => r.warm === 'hit', cold: (r) => Boolean(r.warm) && r.warm !== 'hit',
  browser: (r) => r.browser === true, plain: (r) => r.browser === false, bad: (r) => r.outcome !== 'ok',
};

/**
 * Where turns waited: { state: 'ok' | 'empty' | 'error', to, turns, groups: { [group]: { tries, unassigned, steps } } }.
 * A step nobody had is there with n: 0: not known, never 0 ms.
 */
export function stepStats(cfg, { now = Date.now(), days = STEP_DAYS } = {}) {
  let text;
  try { text = readFileSync(stepsFile(cfg), 'utf8'); } catch (e) { return { state: e.code === 'ENOENT' ? 'empty' : 'error', few: FEW, days: STEP_DAYS, groups: {} }; }
  const rows = within(parse(text), now, Math.min(days, STEP_DAYS));
  if (!rows.length) return { state: /\S/.test(text) && !parse(text).length ? 'error' : 'empty', few: FEW, days: STEP_DAYS, groups: {} };
  const groups = {};
  for (const [name, has] of Object.entries(GROUPS)) {
    const own = rows.filter(has);
    const rest = own.map((r) => r.rest).filter(ms).sort((a, b) => a - b);
    groups[name] = { tries: own.length, unassigned: rest.length ? { p50: at(rest, 0.5), p90: at(rest, 0.9) } : null, steps: rowsOf(own) };
  }
  return { state: 'ok', few: FEW, days: STEP_DAYS, to: Math.max(...rows.map((r) => r.at)), turns: new Set(rows.map((r) => r.turn)).size, groups };
}

/** How a try of an agent ended, as one of a few words; undefined when it never had the message. */
export const outcomeOf = (r) => { if (r?.cannotRewind) return undefined; const o = r?.ok ? 'ok' : r?.error?.kind === 'aborted' ? 'stopped' : r?.error?.kind === 'quota' ? 'limit' : 'failed'; return OUTCOMES.includes(o) ? o : 'failed'; };
