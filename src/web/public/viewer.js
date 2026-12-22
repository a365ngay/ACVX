import { tr, tf, locale } from './i18n.js';
import { askYes } from './ui.js';
/*
 * File viewer panel beside the chat (like the Claude app's): code and text with line numbers,
 * Markdown, images, video/audio, PDF, HTML preview (sandboxed), CSV and Excel as tables, and a
 * folder browser. Files come from the chat's project folder only (the server checks).
 */
import { markdown } from './markdown.js';
import { highlight, langOf } from './highlight.js';

const WKEY = 'acm.viewer.w';
const TEXT_MAX = 2 * 1024 * 1024;

export function initViewer({ h, icon, api, toast, getChat, $, browserPane, phonePane }) {
  const app = document.querySelector('.app');
  const panel = $('#viewer');
  const body = $('#viewer-body');
  const crumbs = $('#viewer-path');
  let cur = null; // { chatId, rel, dir, kind, url, abs }
  let mode = null; // 'preview' | 'source' for md / html / csv
  let sheetIdx = 0;
  // Every open() / render() takes a ticket; a reply that comes back after a newer ticket was
  // taken (another file, another chat, panel closed) is dropped instead of painting over it.
  let seq = 0;
  let dirty = false; // the editor holds text that is not saved yet
  const getKindLabel = () => ({ markdown: 'Markdown', html: 'HTML', csv: tr('Bảng CSV'), text: tr('Văn bản'), image: tr('Ảnh'), video: 'Video', audio: tr('Âm thanh'), pdf: 'PDF', office: tr('Tài liệu Office'), sheet: tr('Bảng tính') });
  const getModeLabel = () => ({ preview: tr('Xem trước'), source: tr('Mã nguồn'), edit: tr('Đang sửa') });
  /** Leaving the editor: ask first if there is unsaved text. */
  const canLeaveEdit = async () => !(mode === 'edit' && dirty) || await askYes(tr('File đang sửa chưa lưu. Bỏ các thay đổi này?'));

  const setW = (w) => app.style.setProperty('--viewer-w', `${Math.round(Math.min(Math.max(w, 320), innerWidth * 0.75))}px`);
  setW(Number(localStorage.getItem(WKEY)) || Math.round(innerWidth * 0.42));

  const live = { browser: browserPane, mobile: phonePane }; // the panes that show a running screen
  let pane = 'files'; // 'files' | 'browser' | 'mobile'
  function show(on, which = pane) {
    pane = which;
    panel.hidden = !on;
    app.classList.toggle('viewer-open', on);
    $('#viewer-files').hidden = pane !== 'files';
    $('#bpane').hidden = pane !== 'browser';
    $('#mpane').hidden = pane !== 'mobile';
    for (const p of ['files', 'browser', 'mobile']) {
      const isOn = on && pane === p;
      $(`#toggle-${p}`)?.classList.toggle('on', isOn);
      $(`#toggle-${p}`)?.setAttribute('aria-pressed', String(isOn));
      $(`#vtab-${p}`).classList.toggle('on', pane === p);
      $(`#vtab-${p}`).setAttribute('aria-selected', String(pane === p));
    }
    for (const [p, it] of Object.entries(live)) if (on && pane === p) it?.activate(); else it?.deactivate();
    if (!on) { seq += 1; body.replaceChildren(); cur = null; mode = null; dirty = false; }
  }
  /** Close unless an unsaved edit should stay. */
  async function close() {
    if (pane === 'files' && !(await canLeaveEdit())) return false;
    show(false);
    return true;
  }

  const fmtSize = (n) => (n == null ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
  const nameOf = (p) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

  function renderCrumbs(d) {
    const chat = getChat();
    const parts = d.rel ? d.rel.split('/') : [];
    const root = nameOf(chat?.cwd ?? tr('Dự án'));
    const items = [d.rel
      ? h('button', { type: 'button', class: 'crumb crumb-root', onclick: () => open(''), title: tf`${d.root ?? chat?.cwd ?? ''}\nVề thư mục gốc dự án` }, icon('folder', { size: 13 }), root)
      : h('span', { class: 'crumb crumb-root last', title: d.root ?? chat?.cwd ?? '', 'aria-current': 'page' }, icon('folder', { size: 13 }), root)];
    parts.forEach((p, i) => {
      items.push(h('span', { class: 'crumb-sep', 'aria-hidden': 'true' }, '/'));
      const rel = parts.slice(0, i + 1).join('/');
      const last = i === parts.length - 1;
      items.push(last ? h('span', { class: 'crumb last', title: d.abs, 'aria-current': 'page' }, p) : h('button', { type: 'button', class: 'crumb', title: rel, onclick: () => open(rel) }, p));
    });
    crumbs.replaceChildren(...items);
    crumbs.title = d.abs ?? '';
    const isFile = !d.dir;
    $('#viewer-open').hidden = !isFile;
    const modes = $('#viewer-modes');
    // re-rendering the buttons must not drop keyboard focus from the one just pressed
    const focused = modes.contains(document.activeElement) ? document.activeElement.dataset.mode : null;
    modes.replaceChildren();
    modes.setAttribute('aria-label', tr('Chế độ xem'));
    const setMode = async (m) => {
      if (m === mode) return;
      if (mode === 'edit' && !(await canLeaveEdit())) return;
      dirty = false;
      mode = m;
      render(d);
    };
    if (isFile && ['markdown', 'html', 'csv'].includes(d.kind)) {
      const opts = d.kind === 'html' ? [['preview', tr('Xem trước')], ['source', tr('Mã nguồn')]] : d.kind === 'csv' ? [['preview', tr('Bảng')], ['source', tr('Văn bản')]] : [['preview', 'Xem'], ['source', tr('Mã nguồn')]];
      modes.append(...opts.map(([m, label]) => h('button', {
        type: 'button', class: `seg${mode === m ? ' on' : ''}`, 'data-mode': m, 'aria-pressed': String(mode === m), onclick: () => setMode(m),
      }, label)));
    }
    if (isFile && ['markdown', 'html', 'csv', 'text'].includes(d.kind) && d.size <= TEXT_MAX) {
      modes.append(h('button', {
        type: 'button', class: `seg seg-edit${mode === 'edit' ? ' on' : ''}`, 'data-mode': 'edit', 'aria-pressed': String(mode === 'edit'), title: mode === 'edit' ? tr('Thoát chế độ sửa') : tr('Sửa file này ngay trong ACVX'),
        onclick: () => setMode(mode === 'edit' ? (d.kind === 'text' ? null : 'preview') : 'edit'),
      }, icon('pencil', { size: 13 }), tr('Sửa')));
    }
    if (focused) modes.querySelector(`[data-mode="${focused}"]`)?.focus({ preventScroll: true });
    panel.dataset.mode = d.dir ? 'folder' : mode ?? 'view';
  }

  /** Loading / error states for the file body. */
  function loading(label) {
    body.setAttribute('aria-busy', 'true');
    body.replaceChildren(h('div', { class: 'viewer-loading', role: 'status' }, h('span', { class: 'viewer-spinner', 'aria-hidden': 'true' }), h('span', {}, label)));
  }
  function failView(message, retry) {
    const actions = h('div', { class: 'viewer-note-actions' },
      retry ? h('button', { type: 'button', class: 'btn small primary', onclick: retry }, icon('refresh', { size: 13 }), tr('Thử lại')) : null,
      h('button', { type: 'button', class: 'btn small', onclick: () => open('') }, icon('folder', { size: 13 }), tr('Về thư mục dự án')));
    return h('div', { class: 'viewer-note viewer-error', role: 'alert' }, h('p', {}, message), actions);
  }

  /* A plain editor for text files: saved only if the file did not change on disk meanwhile. */
  async function editView(d) {
    const t = await fetchText(d);
    if (t.binary) return note(tr('File nhị phân, không sửa được.'));
    const area = h('textarea', { class: 'viewer-edit', spellcheck: 'false', 'aria-label': tf`Nội dung ${nameOf(d.rel)}` });
    area.value = t.text;
    dirty = false;
    const status = h('span', { class: 'hint viewer-edit-status', 'aria-live': 'polite' }, tr('Ctrl+S để lưu · Esc để đóng khung'));
    const save = h('button', { type: 'button', class: 'btn primary small' }, tr('Lưu'));
    const chatId = cur.chatId;
    const doSave = async () => {
      if (save.disabled) return;
      save.disabled = true;
      status.textContent = tr('Đang lưu…');
      const r = await guardApi(() => api(`chats/${encodeURIComponent(chatId)}/file`, { method: 'PUT', body: { path: d.rel, text: area.value, mtime: d.mtime } }));
      save.disabled = false;
      if (!r) { status.textContent = tr('Chưa lưu được: xem thông báo lỗi, rồi thử lại hoặc chép nội dung ra ngoài.'); return; }
      dirty = false;
      toast(tf`Đã lưu ${nameOf(d.rel)}`);
      if (cur?.chatId !== chatId || cur?.rel !== d.rel) return; // user moved on meanwhile
      mode = d.kind === 'text' ? null : 'preview';
      open(d.rel, { quiet: true });
    };
    save.addEventListener('click', doSave);
    area.addEventListener('input', () => {
      if (dirty) return;
      dirty = true;
      status.textContent = tr('Chưa lưu · Ctrl+S để lưu');
      status.classList.add('dirty');
    });
    area.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); doSave(); }
      if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end'); area.dispatchEvent(new Event('input')); }
    });
    const cancel = h('button', { type: 'button', class: 'btn small', onclick: async () => {
      if (!(await canLeaveEdit())) return;
      dirty = false;
      mode = d.kind === 'text' ? null : 'preview';
      render(d);
    } }, tr('Hủy'));
    setTimeout(() => area.focus(), 0);
    return h('div', { class: 'viewer-editor' }, area, h('div', { class: 'viewer-edit-foot' }, status, cancel, save));
  }

  function note(text, extra) {
    return h('div', { class: 'viewer-note' }, h('p', {}, text), extra ?? null);
  }

  const openOutside = (reveal) => guardApi(() => api(`chats/${encodeURIComponent(cur.chatId)}/open`, { method: 'POST', body: { path: cur.rel, reveal } }));
  async function guardApi(fn) {
    try { return await fn(); } catch (e) { toast(e.message, true); return null; }
  }

  async function fetchText(d) {
    const big = d.size > TEXT_MAX;
    const res = await fetch(d.url, big ? { headers: { range: `bytes=0-${TEXT_MAX - 1}` } } : {});
    if (!res.ok && res.status !== 206) throw new Error(tf`Không đọc được file (HTTP ${res.status})`);
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.subarray(0, 8000).includes(0)) return { binary: true };
    return { text: new TextDecoder('utf-8').decode(buf), big };
  }

  function codeView(text, big, name) {
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    if (lines.length > 1 && lines.at(-1) === '') lines.pop();
    const gutter = h('pre', { class: 'code-gutter', 'aria-hidden': 'true' }, lines.map((_, i) => i + 1).join('\n'));
    // highlight() escapes everything it returns, so its markup is safe to insert
    const code = h('pre', { class: 'code-text' }, h('code', { html: highlight(lines.join('\n'), langOf(name)) }));
    return h('div', { class: 'viewer-code-wrap' },
      big ? h('div', { class: 'viewer-warn' }, tr('File lớn: chỉ hiện 2 MB đầu.')) : null,
      h('div', { class: 'viewer-code' }, gutter, code));
  }

  function parseCsv(text, sep) {
    const rows = [];
    let row = []; let cell = ''; let q = false;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (q) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') q = false; else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === sep) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i += 1;
        row.push(cell); rows.push(row); row = []; cell = '';
        if (rows.length >= 5000) break;
      } else cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  const colName = (i) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
  function gridTable(rows, { header = false, letters = false } = {}) {
    const width = Math.max(1, ...rows.map((r) => r.length));
    const head = letters
      ? h('thead', {}, h('tr', {}, h('th', { class: 'rownum' }), Array.from({ length: width }, (_, i) => h('th', {}, colName(i)))))
      : header && rows.length ? h('thead', {}, h('tr', {}, Array.from({ length: width }, (_, i) => h('th', {}, rows[0][i] ?? '')))) : null;
    const bodyRows = (header && !letters ? rows.slice(1) : rows).map((r, ri) => h('tr', {},
      letters ? h('th', { class: 'rownum' }, String(ri + 1)) : null,
      Array.from({ length: width }, (_, i) => h('td', { class: /^-?[\d.,]+%?$/.test(r[i] ?? '') ? 'num' : null }, r[i] ?? ''))));
    return h('div', { class: 'viewer-table' }, h('table', {}, head, h('tbody', {}, bodyRows)));
  }

  /* Word / PowerPoint, from the server's JSON (built with DOM calls, never as HTML). */
  function runEls(runs, scale) {
    return runs.map((r) => {
      if (r.img) return h('img', { src: r.img, alt: '', class: 'doc-img', loading: 'lazy' });
      const cls = [r.b && 'b', r.i && 'i', r.u && 'u', r.s && 's'].filter(Boolean).join(' ') || null;
      const style = [r.color && `color:#${r.color}`, r.sz && scale && `font-size:${(r.sz * scale).toFixed(3)}cqw`].filter(Boolean).join(';') || null;
      return r.href ? h('a', { href: r.href, target: '_blank', rel: 'noopener noreferrer', class: cls, style }, r.t ?? '') : h('span', { class: cls, style }, r.t ?? '');
    });
  }
  function docxView(doc) {
    const para = (p) => {
      const tag = p.h ? `h${p.h + 1}` : 'p';
      const el = h(tag, { class: `doc-p${p.list != null ? ' doc-li' : ''}`, style: [p.align && `text-align:${p.align === 'both' ? 'justify' : p.align}`, p.list != null && `margin-left:${1.2 + p.list * 1.4}em`].filter(Boolean).join(';') || null }, runEls(p.runs));
      if (!p.runs.length) el.append(h('br'));
      return el;
    };
    return h('div', { class: 'doc-page' }, doc.blocks.map((b) => (b.type === 'table'
      ? h('div', { class: 'viewer-table doc-table' }, h('table', {}, h('tbody', {}, b.rows.map((r) => h('tr', {}, r.map((c) => h('td', { colspan: c.span ? String(c.span) : null }, c.paras.map(para))))))))
      : para(b))));
  }
  function pptxView(deck) {
    const pt = deck.w / 12700; // slide width in points: font sizes become a share of the slide width
    const pct = (v, of) => `${((v / of) * 100).toFixed(3)}%`;
    return h('div', { class: 'deck' }, deck.slides.map((s, i) => h('figure', { class: 'slide-wrap' },
      h('div', { class: 'slide', style: `aspect-ratio:${deck.w}/${deck.h};${s.bg ? `background:#${s.bg}` : ''}`, role: 'img', 'aria-label': `Slide ${i + 1}` },
        s.shapes.map((sh) => {
          const pos = sh.box ? `left:${pct(sh.box.x, deck.w)};top:${pct(sh.box.y, deck.h)};width:${pct(sh.box.w, deck.w)};height:${pct(sh.box.h, deck.h)}` : 'position:static';
          if (sh.type === 'img') return h('img', { class: 'slide-img', src: sh.src, alt: '', style: pos, loading: 'lazy' });
          return h('div', { class: `slide-text${sh.title ? ' title' : ''}`, style: `${pos};${sh.fill ? `background:#${sh.fill}` : ''}` },
            sh.paras.map((p) => h('p', { style: [p.align && `text-align:${p.align}`, p.lvl && `margin-left:${p.lvl * 4}%`, `font-size:${((sh.title ? 32 : 18) / pt * 100).toFixed(3)}cqw`].filter(Boolean).join(';') }, runEls(p.runs, 100 / pt))));
        })),
      h('figcaption', {}, h('span', { class: 'slide-no' }, `Slide ${i + 1}`), s.notes ? h('span', { class: 'slide-notes' }, s.notes) : null))));
  }

  async function render(d, { keepBody = false } = {}) {
    renderCrumbs(d);
    const chatId = cur.chatId;
    const ticket = ++seq;
    const stale = () => ticket !== seq || cur?.chatId !== chatId || cur?.rel !== d.rel;
    body.removeAttribute('aria-busy');
    if (d.dir) {
      const list = h('ul', { class: 'viewer-list', role: 'list' }, d.entries.map((e) => {
        const rel = d.rel ? `${d.rel}/${e.name}` : e.name;
        return h('li', {}, h('button', { type: 'button', class: `ventry${e.heavy ? ' heavy' : ''}`, onclick: () => open(rel) },
          icon(e.dir ? 'folder' : 'file', { size: 15 }), h('span', { class: 'vname' }, e.name),
          h('span', { class: 'vmeta' }, e.dir ? '' : fmtSize(e.size))));
      }));
      body.replaceChildren(d.entries.length ? list : note(tr('Thư mục trống.')));
      return;
    }
    const modeName = mode === 'edit' ? getModeLabel().edit : ['markdown', 'html', 'csv'].includes(d.kind) ? (mode === 'source' ? getModeLabel().source : getModeLabel().preview) : null;
    const info = h('div', { class: 'viewer-info' },
      h('span', { class: 'viewer-kind' }, getKindLabel()[d.kind] ?? tr('Tệp')),
      modeName ? h('span', { class: `viewer-mode-tag${mode === 'edit' ? ' editing' : ''}` }, modeName) : null,
      h('span', {}, tf`${fmtSize(d.size)} · sửa ${new Date(d.mtime).toLocaleString(locale())}`),
      d.kind === 'html' && mode !== 'source' && mode !== 'edit' ? h('span', { class: 'viewer-sandbox', title: tr('Trang chạy trong khung cô lập: không đọc được dữ liệu của ACVX') }, 'Sandbox') : null);
    // slow kinds get a visible loading state (a quiet refresh keeps the old view until the new one is ready)
    if (!keepBody && ['markdown', 'html', 'csv', 'text', 'office', 'sheet'].includes(d.kind) && (mode === 'edit' || d.kind !== 'html' || mode === 'source')) loading(tf`Đang mở ${nameOf(d.rel)}…`);
    let view;
    try {
      if (mode === 'edit') {
        view = await editView(d);
        if (stale()) return;
        body.replaceChildren(info, view);
        return;
      }
      switch (d.kind) {
        case 'image': {
          const img = h('img', { src: d.url, alt: nameOf(d.rel), class: 'fit' });
          img.addEventListener('click', () => img.classList.toggle('fit'));
          view = h('div', { class: 'viewer-media checker', title: tr('Bấm để xem kích thước thật / vừa khung') }, img);
          break;
        }
        case 'video': view = h('div', { class: 'viewer-media' }, h('video', { src: d.url, controls: true, preload: 'metadata' })); break;
        case 'audio': view = h('div', { class: 'viewer-media' }, h('audio', { src: d.url, controls: true, preload: 'metadata' })); break;
        case 'pdf': view = h('iframe', { class: 'viewer-frame', src: d.url, title: nameOf(d.rel) }); break;
        case 'html':
          if (mode !== 'source') { view = h('iframe', { class: 'viewer-frame white', src: d.url, sandbox: 'allow-scripts', title: tf`Xem trước ${nameOf(d.rel)}` }); break; }
          // falls through to source
        case 'markdown':
        case 'csv':
        case 'text': {
          const t = await fetchText(d);
          if (stale()) return;
          if (t.binary) { view = note(tr('File nhị phân, không xem dạng chữ được.'), h('button', { type: 'button', class: 'btn small', onclick: () => openOutside(false) }, tr('Mở bằng ứng dụng'))); break; }
          if (d.kind === 'markdown' && mode !== 'source') view = h('div', { class: 'viewer-md md', html: markdown(t.text) });
          else if (d.kind === 'csv' && mode !== 'source') view = gridTable(parseCsv(t.text, /\.tsv$/i.test(d.rel) ? '\t' : t.text.split('\n')[0].split(';').length > t.text.split('\n')[0].split(',').length ? ';' : ','), { header: true });
          else view = codeView(t.text, t.big, d.kind === 'markdown' ? 'md' : d.kind === 'csv' ? '' : d.rel);
          break;
        }
        case 'office': {
          const doc = await api(`chats/${encodeURIComponent(chatId)}/office?path=${encodeURIComponent(d.rel)}`);
          if (stale()) return;
          view = doc.kind === 'pptx' ? pptxView(doc) : docxView(doc);
          break;
        }
        case 'sheet': {
          const { sheets } = await api(`chats/${encodeURIComponent(chatId)}/sheet?path=${encodeURIComponent(d.rel)}`);
          if (stale()) return;
          sheetIdx = Math.min(sheetIdx, sheets.length - 1);
          const s = sheets[sheetIdx];
          const tabs = sheets.length > 1 ? h('div', { class: 'sheet-tabs', role: 'tablist' }, sheets.map((x, i) => h('button', {
            type: 'button', role: 'tab', class: `seg${i === sheetIdx ? ' on' : ''}`, 'aria-selected': String(i === sheetIdx), 'data-sheet': String(i),
            onclick: async () => { sheetIdx = i; await render(d, { keepBody: true }); body.querySelector(`.sheet-tabs [data-sheet="${i}"]`)?.focus({ preventScroll: true }); },
          }, x.name))) : null;
          view = h('div', { class: 'viewer-sheet' }, tabs, s ? gridTable(s.rows, { letters: true }) : note(tr('Sheet trống.')),
            s?.truncated ? h('div', { class: 'viewer-warn' }, tr('Chỉ hiện 1000 dòng × 60 cột đầu.')) : null);
          break;
        }
        default:
          view = note(tr('Không xem trước được loại file này trong acm.'), h('button', { type: 'button', class: 'btn small', onclick: () => openOutside(false) }, tr('Mở bằng ứng dụng')));
      }
    } catch (e) {
      if (stale()) return;
      view = failView(e.message, () => open(d.rel));
    }
    if (stale()) return;
    body.removeAttribute('aria-busy');
    body.replaceChildren(info, view);
  }

  async function open(path, { quiet = false, editing = false } = {}) {
    const chat = getChat();
    if (!chat) return;
    const target = path ?? '';
    const sameTarget = cur && cur.chatId === chat.id && cur.rel === target;
    if (!sameTarget && !(await canLeaveEdit())) return;
    const ticket = ++seq;
    // a new file shows a loading state at once; a refresh of the same one keeps the old view
    if (!sameTarget && !quiet) {
      show(true, 'files');
      loading(target ? tf`Đang mở ${nameOf(target)}…` : tr('Đang mở thư mục dự án…'));
    }
    try {
      const d = await api(`chats/${encodeURIComponent(chat.id)}/fs?path=${encodeURIComponent(target)}`);
      if (ticket !== seq || getChat()?.id !== chat.id) return; // a newer open / another chat won
      const same = cur && cur.chatId === chat.id && cur.rel === d.rel;
      if (!same) { mode = d.kind === 'csv' || d.kind === 'html' || d.kind === 'markdown' ? 'preview' : null; sheetIdx = 0; dirty = false; }
      if (editing && !d.dir) mode = 'edit';
      cur = { chatId: chat.id, ...d };
      if (panel.hidden || pane !== 'files') show(true, 'files');
      const scroll = same ? body.scrollTop : 0;
      // keep focus where it was (a sheet tab, a mode button) when the same file is refreshed
      const focusKey = same && body.contains(document.activeElement) ? document.activeElement.textContent : null;
      await render(d, { keepBody: same });
      if (seq !== ticket + 1) return; // render() took the next ticket; anything newer means the user moved on
      body.scrollTop = scroll;
      if (focusKey) [...body.querySelectorAll('button')].find((b) => b.textContent === focusKey)?.focus({ preventScroll: true });
      if (!same && !quiet) panel.focus({ preventScroll: true });
    } catch (e) {
      if (ticket !== seq || getChat()?.id !== chat.id) return;
      if (quiet) { if (cur?.rel === target) toast(e.message, true); return; }
      toast(e.message, true);
      // nothing useful left on screen: say why and offer a way back
      if (!cur || cur.rel !== target) {
        body.removeAttribute('aria-busy');
        crumbs.replaceChildren(h('span', { class: 'crumb last' }, target || tr('Dự án')));
        $('#viewer-modes').replaceChildren();
        body.replaceChildren(failView(e.message, () => open(target)));
      }
    }
  }

  // header buttons
  $('#viewer-close').addEventListener('click', () => close());
  $('#viewer-refresh').addEventListener('click', async () => {
    if (!cur) return;
    if (mode === 'edit' && dirty && !await askYes(tr('Tải lại sẽ bỏ phần đang sửa chưa lưu. Tiếp tục?'))) return;
    dirty = false;
    open(cur.rel, { quiet: true });
  });
  $('#viewer-open').addEventListener('click', () => cur && openOutside(false));
  $('#viewer-reveal').addEventListener('click', () => cur && openOutside(true));
  $('#viewer-copy').addEventListener('click', async () => {
    if (!cur) return;
    try { await navigator.clipboard.writeText(cur.abs); toast(tr('Đã chép đường dẫn')); } catch { toast(tr('Không chép được'), true); }
  });
  panel.addEventListener('keydown', async (e) => {
    if (e.key !== 'Escape' || e.target.closest?.('#bp-screen, #bp-url, #mp-screen')) return; // Esc there belongs to the page or the phone
    if (await close()) $('#input')?.focus();
  });
  $('#toggle-files')?.addEventListener('click', () => (!panel.hidden && pane === 'files' ? close() : cur ? show(true, 'files') : open('')));
  for (const p of Object.keys(live)) {
    $(`#toggle-${p}`)?.addEventListener('click', () => (!panel.hidden && pane === p ? show(false) : show(true, p)));
    $(`#vtab-${p}`).addEventListener('click', () => show(true, p));
  }
  $('#vtab-files').addEventListener('click', () => (cur ? show(true, 'files') : open('')));

  // drag to resize
  const grip = $('#grip-viewer');
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    app.classList.add('resizing');
    const move = (ev) => setW(innerWidth - ev.clientX - (app.classList.contains('rail-docked') ? panel.nextElementSibling?.getBoundingClientRect().width ?? 0 : 0));
    const up = () => {
      app.classList.remove('resizing');
      grip.removeEventListener('pointermove', move);
      localStorage.setItem(WKEY, String(parseInt(getComputedStyle(app).getPropertyValue('--viewer-w'), 10)));
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up, { once: true });
  });

  // clicks on file names anywhere in the chat
  document.addEventListener('click', (e) => {
    const t = e.target.closest?.('[data-path]');
    if (!t || !t.closest('#messages')) return;
    e.preventDefault();
    open(t.dataset.path);
  });
  document.addEventListener('keydown', (e) => {
    const t = e.target.closest?.('[data-path]');
    if (t && (e.key === 'Enter' || e.key === ' ') && t.closest('#messages')) { e.preventDefault(); open(t.dataset.path); }
  });

  return {
    edit: (path) => open(path, { editing: true }),
    open,
    close: () => show(false),
    /** The chat changed: a file of another project would be wrong now. */
    chatChanged: (id) => {
      for (const it of Object.values(live)) it?.chatChanged(getChat());
      if (cur && cur.chatId !== id) {
        if (mode === 'edit' && dirty) toast(tf`Đã bỏ phần sửa chưa lưu của ${nameOf(cur.rel)} khi đổi chat`, true);
        seq += 1; // replies still on the way belong to the old chat
        cur = null; mode = null; dirty = false; body.replaceChildren();
        if (pane === 'files' && !panel.hidden) show(false);
      } else if (!cur) seq += 1;
    },
    /** An agent turn finished: files may have changed. Unsaved edits and the browser pane are left alone. */
    refresh: () => {
      if (!cur || panel.hidden || pane !== 'files') return;
      if (mode === 'edit') { if (dirty) toast(tf`Agent vừa chạy xong: ${nameOf(cur.rel)} có thể đã đổi trên đĩa. Lưu sẽ báo nếu bị trùng.`); return; }
      open(cur.rel, { quiet: true });
    },
  };
}
