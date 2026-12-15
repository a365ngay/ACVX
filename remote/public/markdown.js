import { tr } from './i18n.js';
/*
 * Markdown -> safe HTML for agent replies, laid out in regions like the Claude app: headings,
 * paragraphs, nested and task lists, tables, block quotes, code blocks (language label, diff
 * colours), images, videos and file references. Every piece of text is escaped before markup is
 * added; links are only http(s). No dependencies.
 */

import { highlight, langOf } from './highlight.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([\w+#.-]*)/;
const HEAD = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const LIST = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const QUOTE = /^\s{0,3}>/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const IMG_EXT = /\.(png|jpe?g|gif|webp|svg|avif)(\?\S*)?$/i;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v|ogv)(\?\S*)?$/i;
const PROJECT_MEDIA_EXT = /\.(png|jpe?g|webp|gif|mp4|webm|m4v|ogv)$/i;
const FILE_KIND = [
  [/\.(pptx?|key|odp)$/i, 'Slide'], [/\.(xlsx?|csv|ods)$/i, tr('Bảng tính')], [/\.(docx?|odt|rtf)$/i, tr('Tài liệu')],
  [/\.pdf$/i, 'PDF'], [IMG_EXT, tr('Ảnh')], [VIDEO_EXT, 'Video'], [/\.(zip|rar|7z|tar|gz)$/i, tr('Nén')],
];

export function markdown(src, { projectFileBase } = {}) {
  return blocks(String(src ?? '').replace(/\r\n?/g, '\n').split('\n'), projectFileBase);
}

function blocks(lines, projectFileBase) {
  const out = [];
  let para = [];
  const flush = () => {
    if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`);
    para = [];
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    let m;
    if ((m = line.match(FENCE))) {
      flush();
      const fence = m[1];
      const body = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence)) body.push(lines[i++]);
      i++;
      out.push(codeBlock(body.join('\n'), m[2]));
      continue;
    }
    if (!line.trim()) { flush(); i++; continue; }
    if ((m = line.match(HEAD))) {
      flush();
      const level = Math.min(m[1].length + 1, 5);
      out.push(`<h${level}>${inline(m[2])}</h${level}>`);
      i++;
      continue;
    }
    if (HR.test(line)) { flush(); out.push('<hr>'); i++; continue; }
    if (line.includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      flush();
      const rows = [line];
      const sep = lines[i + 1];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(lines[i++]);
      out.push(table(rows, sep));
      continue;
    }
    if (QUOTE.test(line)) {
      flush();
      const inner = [];
      while (i < lines.length && QUOTE.test(lines[i])) inner.push(lines[i++].replace(/^\s{0,3}> ?/, ''));
      out.push(`<blockquote>${blocks(inner)}</blockquote>`);
      continue;
    }
    if (LIST.test(line)) {
      flush();
      const [html, next] = list(lines, i);
      out.push(html);
      i = next;
      continue;
    }
    const t = line.trim();
    const preview = projectFileBase && t.match(/^!\[([^\]]*)\]\(([^()]+)\)$/);
    if (preview) {
      const parts = preview[2].split('/');
      if (PROJECT_MEDIA_EXT.test(preview[2])
        && parts.every((part) => part && part !== '.' && part !== '..' && !/[:\\%?#\x00-\x1f]/.test(part))) {
        flush();
        out.push(media(projectFileBase + parts.map(encodeURIComponent).join('/'), preview[1]));
        i++;
        continue;
      }
    }
    if (/^https?:\/\/\S+$/.test(t) && (IMG_EXT.test(t) || VIDEO_EXT.test(t))) {
      flush();
      out.push(media(t, ''));
      i++;
      continue;
    }
    para.push(line.replace(/^\s+/, ''));
    i++;
  }
  flush();
  return out.join('');
}

function codeBlock(code, lang) {
  const l = (lang || '').toLowerCase();
  const body = highlight(code, langOf(l));
  return `<div class="code"><div class="code-head"><span class="code-lang">${esc(lang || 'code')}</span></div><pre><code>${body}</code></pre></div>`;
}

function splitRow(row) {
  let s = row.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  // split on pipes that are not escaped and not inside `code`
  const cells = [];
  let cur = '';
  let tick = false;
  for (let k = 0; k < s.length; k++) {
    const c = s[k];
    if (c === '`') tick = !tick;
    if (c === '|' && !tick && s[k - 1] !== '\\') { cells.push(cur); cur = ''; continue; }
    cur += c;
  }
  cells.push(cur);
  return cells.map((c) => c.trim().replace(/\\\|/g, '|'));
}

function table(rows, sep) {
  const align = splitRow(sep).map((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : ''));
  const head = splitRow(rows[0]);
  const cell = (tag, text, k) => `<${tag}${align[k] ? ` class="a-${align[k]}"` : ''}>${inline(text ?? '')}</${tag}>`;
  const bodyRows = rows.slice(1).map((r) => {
    const cells = splitRow(r);
    return `<tr>${head.map((_, k) => cell('td', cells[k], k)).join('')}</tr>`;
  }).join('');
  return `<div class="table-wrap"><table><thead><tr>${head.map((c, k) => cell('th', c, k)).join('')}</tr></thead><tbody>${bodyRows}</tbody></table></div>`;
}

function list(lines, start) {
  const items = [];
  let i = start;
  while (i < lines.length) {
    const l = lines[i];
    const m = l.match(LIST);
    if (m) {
      items.push({ indent: m[1].replace(/\t/g, '    ').length, ordered: /\d/.test(m[2]), start: parseInt(m[2], 10), lines: [m[3]] });
      i++;
      continue;
    }
    if (!l.trim()) {
      const nx = lines[i + 1];
      if (nx !== undefined && items.length && LIST.test(nx)) { i++; continue; }
      if (nx !== undefined && items.length && /^\s{2,}\S/.test(nx)) { items.at(-1).lines.push(''); i++; continue; }
      break;
    }
    if (items.length && /^\s{2,}\S/.test(l)) {
      const last = items.at(-1);
      // an indented fence inside an item: keep it with the item
      last.lines.push(l.replace(/^\s{2,4}/, ''));
      i++;
      continue;
    }
    break;
  }
  return [renderItems(items), i];
}

function renderItems(items) {
  let html = '';
  let k = 0;
  while (k < items.length) {
    const base = items[k].indent;
    const ordered = items[k].ordered;
    const tag = ordered ? 'ol' : 'ul';
    const startAttr = ordered && items[k].start !== 1 ? ` start="${items[k].start}"` : '';
    let task = false;
    let inner = '';
    while (k < items.length && items[k].indent >= base) {
      if (items[k].indent === base && items[k].ordered !== ordered) break;
      const it = items[k++];
      const kids = [];
      while (k < items.length && items[k].indent > base) kids.push(items[k++]);
      let first = it.lines[0];
      let box = '';
      const tm = first.match(/^\[( |x|X)\]\s+(.*)$/);
      if (tm) {
        task = true;
        first = tm[2];
        box = `<span class="task${tm[1].trim() ? ' done' : ''}" aria-hidden="true"></span>`;
      }
      const rest = [first, ...it.lines.slice(1)];
      const body = rest.some((x) => !x.trim()) || rest.some((x) => FENCE.test(x) || QUOTE.test(x))
        ? blocks(rest)
        : rest.map(inline).join('<br>');
      inner += `<li${tm ? ` class="task-item${tm[1].trim() ? ' done' : ''}"` : ''}>${box}${body}${kids.length ? renderItems(kids) : ''}</li>`;
    }
    html += `<${tag}${startAttr}${task ? ' class="tasks"' : ''}>${inner}</${tag}>`;
  }
  return html;
}

function media(url, alt) {
  if (VIDEO_EXT.test(url)) return `<video class="md-video" controls playsinline preload="metadata" aria-label="${esc(alt || 'Video')}" src="${esc(url)}"></video>`;
  return `<a class="md-img-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer"><img class="md-img" src="${esc(url)}" alt="${esc(alt)}" loading="lazy"></a>`;
}

function fileChip(label, target) {
  const name = target.split(/[\\/]/).pop() || target;
  const kind = FILE_KIND.find(([re]) => re.test(name))?.[1] ?? 'File';
  return `<span class="file-chip" role="button" tabindex="0" data-path="${esc(target)}" title="${esc(tr('Xem'))} ${esc(target)}"><span class="file-kind">${esc(kind)}</span>${esc(label || name)}</span>`;
}

/* `outputs/report.xlsx`, `src\app.js`: inline code that names a file opens in the viewer. */
const PATHISH = /^(?:[A-Za-z]:[\\/]|\.{0,2}[\\/])?(?:[^\s`'"<>|*?:\\/]+[\\/])*[^\s`'"<>|*?:\\/]+\.(?:md|markdown|txt|log|json|jsonl|ya?ml|toml|ini|cfg|conf|env\.example|csv|tsv|xlsx|xlsm|docx|pptx|pdf|png|jpe?g|gif|webp|svg|bmp|mp4|webm|mov|mp3|wav|html?|css|scss|less|js|mjs|cjs|ts|tsx|jsx|vue|svelte|py|ipynb|java|kt|cs|go|rs|rb|php|swift|c|cc|cpp|h|hpp|sql|sh|ps1|bat|cmd|xml|gradle|dart)$/i;
export const isPathLike = (s) => PATHISH.test(s) && !/^\.[a-z0-9]+$/i.test(s);
function codeSpan(c) {
  const text = c.trim() ? c.replace(/^ (.*) $/, '$1') : c;
  return isPathLike(text)
    ? `<code class="md-path" role="button" tabindex="0" data-path="${esc(text)}" title="Xem ${esc(text)}">${esc(text)}</code>`
    : `<code>${esc(text)}</code>`;
}

function inline(raw) {
  const keep = [];
  const stash = (html) => `\u0000${keep.push(html) - 1}\u0000`;
  let s = String(raw);
  // code spans first: their content is shown as is
  s = s.replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (_, _t, c) => stash(codeSpan(c)));
  // images and links: ![alt](url) / [text](url) — http(s) open in the browser, local paths show as a file chip
  s = s.replace(/!\[([^\]]*)\]\(<?([^)\s>]+)>?\)/g, (_, alt, url) => stash(/^https?:\/\//i.test(url) ? media(url, alt) : fileChip(alt, url)));
  s = s.replace(/\[([^\]]+)\]\(<?([^)\s>]+)>?\)/g, (_, text, url) => stash(/^https?:\/\//i.test(url)
    ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${inlineText(text)}</a>`
    : fileChip(text, url.replace(/^file:\/\/\/?/i, ''))));
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<>()]*[^\s<>().,!?:;'"])/g, (_, pre, url) => `${pre}${stash(`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>`)}`);
  s = inlineText(s);
  return s.replace(/\u0000(\d+)\u0000/g, (_, n) => keep[Number(n)]);
}

function inlineText(s) {
  return esc(s)
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\w])__(?=\S)([\s\S]*?\S)__(?!\w)/g, '$1<strong>$2</strong>')
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>')
    .replace(/(^|[^*\w])\*(?=[^\s*])([^*]*?[^\s*])\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])_(?=[^\s_])([^_]*?[^\s_])_(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>');
}
