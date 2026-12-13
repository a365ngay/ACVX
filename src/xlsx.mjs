/*
 * Minimal .xlsx reader (no dependencies): unzip with node:zlib, read sheet names, shared strings
 * and cell values. Enough to preview a workbook as tables; formulas show their cached value.
 */
import { inflateRawSync } from 'node:zlib';

export function unzip(buf) {
  // End of central directory: last 22+ bytes, signature 0x06054b50.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Không phải file zip/xlsx hợp lệ');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = new Map();
  for (let n = 0; n < count; n += 1) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    files.set(name, (raw = false) => {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + size);
      const out = method === 8 ? inflateRawSync(data) : data;
      return raw ? out : out.toString('utf8');
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

const unxml = (s) => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (_, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
  return { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[e.toLowerCase()];
});
const attr = (tag, name) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
const texts = (xml) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unxml(m[1])).join('');

function colIndex(ref) {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Read up to maxRows x maxCols of every sheet: [{ name, rows: string[][], truncated }]. */
export function readXlsx(buf, { maxRows = 1000, maxCols = 60, maxSheets = 20 } = {}) {
  const zip = unzip(buf);
  const read = (name) => zip.get(name)?.() ?? '';
  const shared = [...read('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
  const rels = new Map([...read('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)]
    .map((m) => [attr(m[0], 'Id'), attr(m[0], 'Target')]));
  const sheets = [...read('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)].slice(0, maxSheets).map((m) => {
    const target = rels.get(attr(m[0], 'r:id')) ?? '';
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
    return { name: unxml(attr(m[0], 'name') ?? 'Sheet'), path };
  });
  return sheets.map(({ name, path }) => {
    const xml = read(path);
    const rows = [];
    let truncated = false;
    for (const rm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>|<row\b([^>]*)\/>/g)) {
      const r = Number(attr(rm[1] ?? rm[3], 'r')) - 1;
      if (r >= maxRows) { truncated = true; break; }
      const row = [];
      for (const cm of (rm[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(cm[1], 'r');
        const c = ref ? colIndex(ref) : row.length;
        if (c >= maxCols) { truncated = true; continue; }
        const t = attr(cm[1], 't');
        const inner = cm[2] ?? '';
        const v = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        let value = '';
        if (t === 's') value = shared[Number(v)] ?? '';
        else if (t === 'inlineStr') value = texts(inner);
        else if (t === 'b') value = v === '1' ? 'TRUE' : 'FALSE';
        else if (v !== undefined) value = unxml(v);
        row[c] = value;
      }
      rows[Number.isFinite(r) && r >= 0 ? r : rows.length] = Array.from(row, (x) => x ?? '');
    }
    return { name, rows: Array.from(rows, (x) => x ?? []), truncated };
  });
}
