// ACVX brand: name, tagline and the mark (concept A: an ivory "A" whose second stroke turns into a
// mint chevron, together an "AX"). One source for the .ico, the tray and the docs; the web UI
// inlines the same paths in index.html.

export const BRAND = {
  name: 'ACVX',
  tagline: 'Many agents. One workspace.',
  taglineVi: 'Nhiều agent. Một không gian làm việc.',
  ink: '#F1EDE4',
  mint: '#65D6C4',
  tile: '#141719',
};

/** The mark on a 64x64 grid: filled polygons, drawn in order. */
export const MARK = [
  { color: BRAND.ink, points: [[4, 49], [25.9, 15], [35, 15], [47.8, 33.1], [38.7, 33.9], [30.7, 23.9], [14.6, 49]] },
  { color: BRAND.ink, points: [[27.4, 34.6], [35.6, 34.3], [31.6, 41.6], [22.9, 41.6]] },
  { color: BRAND.mint, points: [[50.1, 15], [59.9, 15], [47.1, 33.1], [59.4, 49], [48.8, 49], [37.9, 33.6]] },
];

export function markSvg({ size = 64, tile = false } = {}) {
  const paths = MARK.map((p) => `<path fill="${p.color}" d="M${p.points.map(([x, y]) => `${x} ${y}`).join(' L')} Z"/>`).join('');
  const bg = tile ? `<rect width="64" height="64" rx="14" fill="${BRAND.tile}"/><g transform="translate(6.4 6.4) scale(.8)">${paths}</g>` : paths;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}">${bg}</svg>`;
}
