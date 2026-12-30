import { isOld, leftLevel, leftNumber, leftShare, toldAt } from './web/public/quota-left.js';

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const wrap = (code) => (s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : String(s));

export const c = {
  dim: wrap('2'),
  bold: wrap('1'),
  red: wrap('31'),
  green: wrap('32'),
  yellow: wrap('33'),
  blue: wrap('34'),
  magenta: wrap('35'),
  cyan: wrap('36'),
};

export function table(rows, headers) {
  const all = [headers, ...rows].map((r) => r.map((v) => (v == null ? '' : String(v))));
  const wide = (v) => [...v.replace(/\x1b\[[\d;]*m/g, '')].length; // a colour takes no room
  const width = headers.map((_, i) => Math.max(...all.map((r) => wide(r[i]))));
  const line = (r) => r.map((v, i) => v + ' '.repeat(width[i] - wide(v))).join('  ');
  return [c.bold(line(all[0])), ...all.slice(1).map(line)].join('\n');
}

/** What is left in a window of a quota as a sentence, with when that window is over and, for numbers of an earlier time, when they were told. `time(ms)`. */
export function leftLine(w, q, time, now = Date.now()) {
  if (leftShare(w) === null) return 'Chưa rõ';
  const at = toldAt(q, now);
  const old = isOld(q, w, now) ? (at === null ? 'số cũ' : `số cũ lúc ${time(at)}`) : null;
  const reset = w.active === false ? 'chưa dùng' : w.resetsAt > now ? `đặt lại ${time(w.resetsAt)}` : null;
  return [`Còn ${leftPct(w)}`, old && c.dim(old), reset].filter(Boolean).join(' · ');
}
/** The share alone, coloured as on the page; `—`: not told. */
export function leftPct(w) {
  const left = leftShare(w);
  if (left === null) return '—';
  return { high: c.red, mid: c.yellow }[leftLevel(left)]?.(`${leftNumber(left)}%`) ?? c.green(`${leftNumber(left)}%`);
}
