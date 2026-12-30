/*
 * How much of a quota is left, as the page may show it: a number only where the provider told one. What is not known is
 * said to be not known; it is never "all of it is left". The providers tell the used share, and that is what is kept and
 * what accounts are chosen by (`usedPercent`): only here it is turned round.
 */
import { tf } from './i18n.js';
import { leftNumber, leftShare } from './quota-left.js';

export { leftLevel, leftShare } from './quota-left.js';

const OLD_MS = 30 * 60_000;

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

export const leftText = (left) => tf`còn ${leftNumber(left)}%`;
