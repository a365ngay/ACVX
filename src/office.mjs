/*
 * Word (.docx) and PowerPoint (.pptx) to a small, safe JSON document the viewer renders with
 * DOM calls (never as HTML): paragraphs with headings/bold/italic, lists, tables, images
 * (as data: URLs), and slides with positioned text boxes and pictures.
 */
import { posix } from 'node:path';

import { unzip } from './xlsx.mjs';

const unxml = (s) => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (_, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
  return { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[e.toLowerCase()];
});
const attr = (tag, name) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
const IMG_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' };

function relsOf(zip, partPath) {
  const dir = posix.dirname(partPath);
  const relsPath = posix.join(dir, '_rels', `${posix.basename(partPath)}.rels`);
  const xml = zip.get(relsPath)?.() ?? '';
  return new Map([...xml.matchAll(/<Relationship\b[^>]*>/g)].map((m) => {
    const target = attr(m[0], 'Target') ?? '';
    const external = attr(m[0], 'TargetMode') === 'External';
    return [attr(m[0], 'Id'), external ? { external: true, target } : { target: posix.normalize(posix.join(dir, target)).replace(/^\//, '') }];
  }));
}

/** Pictures are not inlined: `imgUrl(part)` gives a URL the viewer loads them from (see server). */
function imageLoader(zip, imgUrl) {
  return (path) => {
    const ext = path.split('.').pop().toLowerCase();
    return IMG_MIME[ext] && zip.has(path) ? imgUrl(path) : null;
  };
}

/** One picture inside a .docx/.pptx/.xlsx: { mime, bytes } or null. */
export function officePart(buf, part) {
  const mime = IMG_MIME[String(part).split('.').pop().toLowerCase()];
  if (!mime || !/^(word|ppt|xl)\/media\//.test(part)) return null;
  const get = unzip(buf).get(part);
  return get ? { mime, bytes: get(true) } : null;
}

/* ---------------- Word ---------------- */

function runsOf(pXml, rels, img) {
  const runs = [];
  for (const m of pXml.matchAll(/<w:hyperlink\b([^>]*)>([\s\S]*?)<\/w:hyperlink>|<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g)) {
    if (m[2] !== undefined) {
      const link = rels.get(attr(m[1], 'r:id'));
      for (const r of runsOf(m[2], rels, img)) runs.push({ ...r, href: link?.external && /^https?:/i.test(link.target) ? link.target : undefined });
      continue;
    }
    const r = m[3];
    const pr = r.match(/<w:rPr>([\s\S]*?)<\/w:rPr>/)?.[1] ?? '';
    const on = (tag) => new RegExp(`<w:${tag}(?:\\s+w:val="(?!0|false)[^"]*")?\\s*/>`).test(pr);
    const style = { b: on('b') || undefined, i: on('i') || undefined, u: /<w:u\s+w:val="(?!none)/.test(pr) || undefined, s: on('strike') || undefined };
    for (const part of r.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>|<a:blip\b[^>]*r:embed="([^"]+)"/g)) {
      if (part[0] === '<w:tab/>') runs.push({ t: '\t' });
      else if (part[0] === '<w:br/>') runs.push({ t: '\n' });
      else if (part[2]) { const rel = rels.get(part[2]); const src = rel && !rel.external ? img(rel.target) : null; if (src) runs.push({ img: src }); }
      else runs.push({ t: unxml(part[1]), ...style });
    }
  }
  return runs;
}

function paragraph(pXml, rels, img, styles) {
  const pPr = pXml.match(/<w:pPr>([\s\S]*?)<\/w:pPr>/)?.[1] ?? '';
  const styleId = pPr.match(/<w:pStyle w:val="([^"]+)"/)?.[1] ?? '';
  const styleName = (styles.get(styleId) ?? styleId).toLowerCase();
  const hm = styleName.match(/^(?:heading|tiêu đề)\s*(\d)/) ?? (styleName === 'title' ? [0, '1'] : null);
  const list = /<w:numPr>/.test(pPr) ? Number(pPr.match(/<w:ilvl w:val="(\d+)"/)?.[1] ?? 0) : null;
  const align = pPr.match(/<w:jc w:val="(center|right|both)"/)?.[1];
  return { type: 'p', h: hm ? Math.min(Number(hm[1]) || 1, 4) : undefined, list: list ?? undefined, align, runs: runsOf(pXml, rels, img) };
}

export function readDocx(buf, { imgUrl = (p) => p } = {}) {
  const zip = unzip(buf);
  const doc = zip.get('word/document.xml')?.() ?? '';
  if (!doc) throw new Error('Không thấy nội dung tài liệu');
  const rels = relsOf(zip, 'word/document.xml');
  const img = imageLoader(zip, imgUrl);
  const styles = new Map([...(zip.get('word/styles.xml')?.() ?? '').matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>[\s\S]*?<w:name w:val="([^"]+)"/g)].map((m) => [m[1], m[2]]));
  const body = doc.match(/<w:body>([\s\S]*)<\/w:body>/)?.[1] ?? doc;
  const blocks = [];
  // top-level paragraphs and tables, in order
  const re = /<w:tbl>([\s\S]*?)<\/w:tbl>|<w:p\b[^>]*\/>|<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  for (const m of body.matchAll(re)) {
    if (blocks.length >= 5000) break;
    if (m[1] !== undefined) {
      const rows = [...m[1].matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g)].slice(0, 500).map((r) => [...r[1].matchAll(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g)].map((c) => {
        const span = Number(c[1].match(/<w:gridSpan w:val="(\d+)"/)?.[1] ?? 1);
        return { span: span > 1 ? span : undefined, paras: [...c[1].matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)].map((p) => paragraph(p[0], rels, img, styles)) };
      }));
      blocks.push({ type: 'table', rows });
    } else if (m[2] !== undefined) {
      blocks.push(paragraph(m[0], rels, img, styles));
    } else blocks.push({ type: 'p', runs: [] });
  }
  return { kind: 'docx', blocks };
}

/* ---------------- PowerPoint ---------------- */

const EMU = (v) => Number(v ?? 0);

function shapesOf(xml, rels, img) {
  const out = [];
  for (const m of xml.matchAll(/<p:(sp|pic)\b[\s\S]*?<\/p:\1>/g)) {
    const s = m[0];
    const off = s.match(/<a:off x="(-?\d+)" y="(-?\d+)"\/>/);
    const ext = s.match(/<a:ext cx="(\d+)" cy="(\d+)"\/>/);
    const box = off && ext ? { x: EMU(off[1]), y: EMU(off[2]), w: EMU(ext[1]), h: EMU(ext[2]) } : null;
    if (m[1] === 'pic') {
      const rel = rels.get(s.match(/r:embed="([^"]+)"/)?.[1]);
      const src = rel && !rel.external ? img(rel.target) : null;
      if (src) out.push({ type: 'img', box, src });
      continue;
    }
    const isTitle = /<p:ph[^>]*type="(title|ctrTitle)"/.test(s);
    const fill = s.match(/<p:spPr>[\s\S]*?<a:solidFill><a:srgbClr val="([0-9A-Fa-f]{6})"/)?.[1];
    const paras = [...s.matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)].map((p) => {
      const lvl = Number(p[1].match(/<a:pPr[^>]*lvl="(\d)"/)?.[1] ?? 0);
      const algn = p[1].match(/<a:pPr[^>]*algn="(ctr|r)"/)?.[1];
      const runs = [...p[1].matchAll(/<a:r>([\s\S]*?)<\/a:r>|<a:br\/>/g)].map((r) => {
        if (!r[1]) return { t: '\n' };
        const rp = r[1].match(/<a:rPr([^>]*)>|<a:rPr([^>]*)\/>/);
        const ra = rp?.[1] ?? rp?.[2] ?? '';
        const color = r[1].match(/<a:solidFill><a:srgbClr val="([0-9A-Fa-f]{6})"/)?.[1];
        const sz = attr(ra, 'sz');
        return { t: unxml(r[1].match(/<a:t>([\s\S]*?)<\/a:t>/)?.[1] ?? ''), b: attr(ra, 'b') === '1' || undefined, i: attr(ra, 'i') === '1' || undefined, sz: sz ? Number(sz) / 100 : undefined, color };
      });
      return { lvl: lvl || undefined, align: algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : undefined, runs };
    }).filter((p) => p.runs.some((r) => r.t.trim()));
    if (paras.length || fill) out.push({ type: 'text', box, title: isTitle || undefined, fill, paras });
  }
  return out;
}

export function readPptx(buf, { maxSlides = 200, imgUrl = (p) => p } = {}) {
  const zip = unzip(buf);
  const pres = zip.get('ppt/presentation.xml')?.() ?? '';
  if (!pres) throw new Error('Không thấy nội dung bản trình chiếu');
  const size = pres.match(/<p:sldSz cx="(\d+)" cy="(\d+)"/);
  const W = Number(size?.[1] ?? 12192000);
  const H = Number(size?.[2] ?? 6858000);
  const rels = relsOf(zip, 'ppt/presentation.xml');
  const img = imageLoader(zip, imgUrl);
  const ids = [...pres.matchAll(/<p:sldId\b[^>]*r:id="([^"]+)"/g)].map((m) => rels.get(m[1])?.target).filter(Boolean).slice(0, maxSlides);
  const slides = ids.map((path) => {
    const xml = zip.get(path)?.() ?? '';
    const srels = relsOf(zip, path);
    const bg = xml.match(/<p:bg>[\s\S]*?<a:srgbClr val="([0-9A-Fa-f]{6})"/)?.[1];
    // pictures and text from the slide's layout too would need theme parsing: only the slide itself
    const notesPath = [...srels.values()].find((r) => /notesSlide/.test(r.target))?.target;
    const notes = notesPath ? [...(zip.get(notesPath)?.() ?? '').matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => unxml(m[1])).join(' ').replace(/\s+\d+\s*$/, '').trim() : '';
    return { bg, shapes: shapesOf(xml, srels, img), notes: notes || undefined };
  });
  return { kind: 'pptx', w: W, h: H, slides };
}
