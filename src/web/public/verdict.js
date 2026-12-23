/* How far what a turn changed was checked. No page code here: the server uses it too (verify.mjs). */

/**
 * How one run counts: { state, why? }. `state`: passed, partial, unverified or failed.
 * `why` says what is missing: timeout, stopped, start (it did not start), empty (no test ran),
 * changed (files changed while it ran), stale, skipped, narrow (a part was picked), build (no tests),
 * unread (it ended well, but nothing it printed says that a test ran). A command that ended well is not
 * yet a suite that passed: only counted tests, none left out, make a pass.
 */
export function judgeRun(run) {
  if (run.end === 'timeout' || run.end === 'stopped' || run.end === 'start') return { state: 'unverified', why: run.end };
  if (run.counts && !run.counts.failed && !run.counts.passed) return { state: 'unverified', why: 'empty' };
  if (run.exit !== 0 || run.counts?.failed) return { state: 'failed' };
  if (run.changed) return { state: 'unverified', why: 'changed' };
  if (run.stale) return { state: 'unverified', why: 'stale' };
  if (run.kind === 'build') return { state: 'partial', why: 'build' };
  if (run.wide === false) return { state: 'partial', why: 'narrow' };
  if (!run.counts) return { state: 'partial', why: 'unread' };
  if (run.counts.skipped) return { state: 'partial', why: 'skipped' };
  return { state: 'passed' };
}

const RANK = { passed: 0, partial: 1, unverified: 2, failed: 3 };

/**
 * What a turn's changes rest on. The project's own check is the last word from when it ran on; before
 * that, the agent's: one that failed counts, else the best there is.
 */
export function verdict(runs) {
  if (!runs?.length) return { state: 'unverified', why: 'none' };
  const own = runs.findLast((r) => r.by === 'acvx');
  if (own) return judgeRun(own);
  const all = runs.map(judgeRun);
  return all.find((x) => x.state === 'failed') ?? all.sort((a, b) => RANK[a.state] - RANK[b.state])[0];
}

/**
 * The same as it stands now. `newest`: no later turn changed files. `stale`: a file is different from
 * what was checked. `busy`: a turn runs in the folder. `known`: the folder was looked at.
 * A failure stays one until a check passes; anything better needs the files to be the same still.
 */
export function standing(runs, { newest = true, stale = false, busy = false, known = true } = {}) {
  const v = verdict(runs);
  if (v.state !== 'passed' && v.state !== 'partial') return v;
  if (!newest || stale) return { state: 'unverified', why: 'stale' };
  if (busy) return { state: 'unverified', why: 'busy' };
  return known ? v : { state: 'unverified', why: 'looking' };
}

/** In words: Vietnamese, which the page and the phone translate. */
export const STATES = { passed: 'đã kiểm chứng', partial: 'đạt một phần', unverified: 'chưa kiểm chứng', failed: 'kiểm tra thất bại' };
export const WHYS = {
  timeout: 'quá thời gian nên đã dừng',
  stopped: 'đã dừng giữa chừng',
  start: 'lệnh không khởi động được',
  empty: 'không có test nào chạy',
  changed: 'tệp thay đổi trong lúc kiểm tra',
  stale: 'tệp đã đổi sau khi kiểm tra',
  skipped: 'có test bị bỏ qua',
  narrow: 'mới chạy một phần test',
  build: 'mới build hoặc lint, chưa chạy test',
  unread: 'lệnh chạy xong nhưng không đọc được số test',
  none: 'chưa chạy test nào',
  busy: 'đang có lượt chạy trong thư mục',
  looking: 'đang so với tệp hiện tại',
};
