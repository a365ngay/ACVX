/*
 * How much of a quota is left, as the page may show it: a number only where the provider told one. What is not known is
 * said to be not known; it is never "all of it is left". The providers tell the used share, and that is what is kept and
 * what accounts are chosen by (`usedPercent`): only here it is turned round.
 */
import { tf } from './i18n.js';

const OLD_MS = 30 * 60_000;

/** 0 to 100, or null: not told, or not a share of a hundred. */
export function leftShare(w) {
  const v = w?.usedPercent;
  return typeof v === 'number' && v >= 0 && v <= 100 ? 100 - v : null;
}

/** Are the numbers of an earlier time: the last question failed, nobody asked for a while, or that window is over? */
export function isOld(q, w = null, now = Date.now()) {
  return Boolean(q?.stale || !(q?.fetchedAt > now - OLD_MS) || (w?.resetsAt && w.resetsAt <= now));
}

/** The window with the least left, of those that are known: { left, old }; null: none is. */
export function scarcest(q, now = Date.now()) {
  let top = null;
  for (const w of q?.windows ?? []) {
    const left = leftShare(w);
    if (left !== null && (!top || left < top.left)) top = { left, old: isOld(q, w, now) };
  }
  return top;
}

/** Neither "0%" while something is left nor "100%" once something is used. */
export const leftText = (left) => tf`còn ${left > 0 && left < 1 ? '<1' : left < 100 ? Math.min(99, Math.round(left)) : 100}%`;
/** How a share is coloured: little left stands out. */
export const leftLevel = (left) => (left <= 10 ? 'high' : left <= 30 ? 'mid' : '');
