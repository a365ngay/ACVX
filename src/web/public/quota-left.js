/* What is left of a quota, in numbers: the page and the command line say it alike. No page and no language here. */

/** 0 to 100, or null: not told, or not a share of a hundred. */
export function leftShare(w) {
  const v = w?.usedPercent;
  return typeof v === 'number' && v >= 0 && v <= 100 ? 100 - v : null;
}

/** Neither "0" while something is left nor "100" once something is used. */
export const leftNumber = (left) => (left > 0 && left < 1 ? '<1' : String(left < 100 ? Math.min(99, Math.round(left)) : 100));

/** How a share is coloured: little left stands out. */
export const leftLevel = (left) => (left <= 10 ? 'high' : left <= 30 ? 'mid' : '');
