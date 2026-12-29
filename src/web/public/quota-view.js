/*
 * How much of a quota is used, as the page may show it: a number only where the provider told one. What is not known is
 * said to be not known; it is never 0%, which would read as "all of it is left".
 */
const OLD_MS = 30 * 60_000;

/** 0 to 100, or null: not told, or not a share of a hundred. */
export function usedShare(w) {
  const v = w?.usedPercent;
  return typeof v === 'number' && v >= 0 && v <= 100 ? v : null;
}

/** Are the numbers of an earlier time: the last question failed, nobody asked for a while, or that window is over? */
export function isOld(q, w = null, now = Date.now()) {
  return Boolean(q?.stale || !(q?.fetchedAt > now - OLD_MS) || (w?.resetsAt && w.resetsAt <= now));
}

/** The fullest window that is known: { used, old }; null: none is. */
export function fullest(q, now = Date.now()) {
  let top = null;
  for (const w of q?.windows ?? []) {
    const used = usedShare(w);
    if (used !== null && (!top || used > top.used)) top = { used, old: isOld(q, w, now) };
  }
  return top;
}

export const shareText = (v) => (v === null ? '?' : v > 0 && v < 1 ? '<1%' : `${Math.round(v)}%`);
