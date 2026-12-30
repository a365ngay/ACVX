import { leftLevel, leftNumber, leftShare } from './web/public/quota-left.js';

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
  const width = headers.map((_, i) => Math.max(...all.map((r) => [...r[i]].length)));
  const line = (r) => r.map((v, i) => v + ' '.repeat(width[i] - [...v].length)).join('  ');
  return [c.bold(line(all[0])), ...all.slice(1).map(line)].join('\n');
}

/** What is left in a window of a quota, said and coloured as on the page; `—`: not told. */
export function leftPct(w) {
  const left = leftShare(w);
  if (left === null) return '—';
  return { high: c.red, mid: c.yellow }[leftLevel(left)]?.(`${leftNumber(left)}%`) ?? c.green(`${leftNumber(left)}%`);
}
