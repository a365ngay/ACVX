/* What is left of a quota, in numbers: the page and the command line say it alike. No page and no language here. */

/** 0 to 100, or null: not told, or not a share of a hundred. */
export function leftShare(w) {
  const v = w?.usedPercent;
  return typeof v === 'number' && v >= 0 && v <= 100 ? 100 - v : null;
}

const OLD_MS = 30 * 60_000;
const AHEAD_MS = 60_000; // two clocks may differ by so much

/** When these numbers were told, or null: not known, or a time that is still to come (the computer's clock was set back since). */
export function toldAt(q, now = Date.now()) {
  const at = q?.fetchedAt;
  return Number.isFinite(at) && at > 0 && at <= now + AHEAD_MS ? at : null;
}

/** Are the numbers of an earlier time: the last question failed, nobody asked for half an hour, nobody knows when, or that window is over? */
export function isOld(q, w = null, now = Date.now()) {
  const at = toldAt(q, now);
  return Boolean(q?.stale || at === null || at <= now - OLD_MS || (w?.resetsAt && w.resetsAt <= now));
}

/**
 * The window with the least left, of those told lately; only when all of them are old, the least of those: { left, old, partial }.
 * `partial`: of some window nobody knows. null: of none is it known.
 */
export function scarcest(q, now = Date.now()) {
  let top = null;
  let partial = false;
  for (const w of q?.windows ?? []) {
    const left = leftShare(w);
    if (left === null) { partial = true; continue; }
    const old = isOld(q, w, now);
    if (!top || (top.old && !old) || (top.old === old && left < top.left)) top = { left, old };
  }
  return top && { ...top, partial };
}

/** Neither "0" while something is left nor "100" once something is used. */
export const leftNumber = (left) => (left > 0 && left < 1 ? '<1' : String(left < 100 ? Math.min(99, Math.round(left)) : 100));

/** How a share is coloured: little left stands out. */
export const leftLevel = (left) => (left <= 10 ? 'high' : left <= 30 ? 'mid' : '');
