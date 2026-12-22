/*
 * What an agent did, step by step: tool rows and their groups, its checklist, background tasks, code blocks.
 */
import { $, S, api, h, toast } from './ui.js';
import { tf, tr } from './i18n.js';
import { diffEl } from './checkpoints.js';
import { icon, toolIcon } from './icons.js';
import { copyButton, fmtDuration } from './marks.js';
import { changeNote, changeOf } from './step-state.js';
import { chatTasks, errorsText, stepsSummary, stopButton } from './tasks.js';
import { openSteps } from './todos.js';

/* One tool call row, like the Claude app: icon, tool, what it touched. */
const FILE_TOOLS = /^(Read|Write|Edit|MultiEdit|NotebookEdit|NotebookRead)$/;
export function toolRow(ev) {
  const t = toolIcon(ev.name);
  const path = FILE_TOOLS.test(ev.name) && ev.detail && !/\s\(|…$/.test(ev.detail) ? ev.detail : null;
  const state = h('span', { class: 'tool-state' });
  const row = h('div', { class: `tool-row${ev.sub ? ' sub' : ''}`, title: path ? `Xem ${ev.detail}` : ev.detail ? `${ev.name}: ${ev.detail}` : ev.name, 'data-path': path, role: path ? 'button' : null, tabindex: path ? '0' : null },
    ev.sub ? h('span', { class: 'tool-sub', title: tr('Bước của subagent') }, '↳') : null,
    icon(t.icon, { size: 14 }), h('span', { class: 'tool-name' }, t.label), ev.detail ? h('span', { class: 'tool-detail' }, ev.name === 'edit' ? String(ev.detail).split(', ').map(inProject).join(', ') : path ? inProject(path) : ev.detail) : null, state);
  const details = stepDetails(row);
  row.print = details.print;
  /** How it went: 'running' (a spinner), or the fields of a tool-end event or a saved step. */
  row.settle = (r) => {
    const running = r === 'running';
    const bad = ['error', 'refused', 'stopped', 'unknown'].includes(r?.status) ? r.status : null;
    row.classList.toggle('running', running);
    row.classList.toggle('bad', bad === 'error');
    if (!running) details.over(r);
    const changed = running ? null : changeOf(r);
    state.replaceChildren(...(running ? [h('i', { class: 'tool-spin', 'aria-hidden': 'true' }), h('span', { class: 'sr-only' }, tr('đang chạy'))] : [...(changed ? [diffStat(changed), ' '] : []), [
      bad === 'error' ? (Number.isInteger(r.exit) && r.exit ? tf`mã thoát ${r.exit}` : tr('lỗi')) : bad === 'refused' ? tr('bị từ chối') : bad === 'stopped' ? tr('đã dừng') : bad ? tr('chưa rõ kết quả') : '',
      r?.ms >= 1000 ? fmtDuration(r.ms) : '', // a step that took no time says nothing
    ].filter(Boolean).join(' · ')]));
  };
  if (ev.type !== 'tool') row.settle(ev); // saved
  else if (ev.id) row.settle('running');
  return row;
}

/** What a step printed, and the files it changed. `r`: its fields (see tool-events.mjs). */
export function stepBody(r, { asking = false } = {}) {
  const parts = [];
  if (r.output || r.cut) {
    const at = r.cut ? r.cutAt ?? 0 : null;
    parts.push(h('pre', { class: 'tool-output', tabindex: '0', 'aria-label': tr('Kết quả lệnh') }, ...(at == null ? [r.output]
      : [r.output.slice(0, at), h('span', { class: 'tool-cut' }, tf`đã lược ${Number(r.cut).toLocaleString()} ký tự`), r.output.slice(at)])));
  }
  const name = { add: tr('mới'), delete: tr('xoá'), update: tr('sửa') };
  const note = asking ? null : changeNote(r);
  if (note) parts.push(h('div', { class: 'hint' }, note === 'proposed' ? tr('Agent chỉ đề nghị sửa như dưới đây, file chưa đổi.') : tr('Bước này không xong, file có thể chưa đổi. Xem thẻ "Đã đổi" cuối lượt để biết chắc.')));
  for (const f of r.files ?? []) {
    parts.push(h('div', { class: 'tool-file' },
      h('div', { class: 'tool-file-head' }, h('span', { class: 'tool-file-path', title: f.path }, inProject(f.path) + (f.to ? ` → ${inProject(f.to)}` : '')), h('span', { class: 'hint' }, name[f.kind] ?? ''), diffStat(f)),
      f.diff ? diffEl(f.diff) : null,
      f.cut ? h('div', { class: 'hint' }, asking ? tr('Thay đổi dài, không hiện hết ở đây.') : tr('Thay đổi dài, chỉ hiện phần đầu. Xem đủ ở thẻ "Đã đổi" cuối lượt.')) : null));
  }
  return parts;
}
const diffStat = (f) => (Number.isInteger(f.add) ? h('span', { class: 'cp-stat' }, h('b', { class: 'add' }, `+${f.add}`), ' ', h('b', { class: 'del' }, `−${f.del}`)) : null);
/** A path as seen from the chat's folder. */
function inProject(path) {
  const cwd = String(S.chat?.cwd ?? '').replace(/[\\/]+$/, '');
  const p = String(path);
  return cwd && p.toLowerCase().startsWith(cwd.toLowerCase()) && /[\\/]/.test(p[cwd.length] ?? '') ? p.slice(cwd.length + 1) : p;
}

/** Makes a row open to show what its step did. While a command runs longer than a moment, it opens by itself. */
function stepDetails(row) {
  const began = Date.now();
  let shown = null; // the fields it shows
  let live = null; // the <pre> that follows a running command
  let byHand = false;
  let timer = null;
  const body = h('div', { class: 'tool-body', hidden: true });
  const toggle = h('button', { type: 'button', class: 'tool-toggle', 'aria-expanded': 'false', 'aria-label': tr('Xem kết quả bước này') }, icon('chevronRight', { size: 12 }));
  const open = (on) => {
    if (on && !live && !body.children.length) body.append(...stepBody(shown)); // only made when looked at
    body.hidden = !on;
    toggle.setAttribute('aria-expanded', String(on));
    const pre = live ?? (shown?.status === 'error' ? body.querySelector('.tool-output') : null); // what went wrong is at the end
    if (on && pre) pre.scrollTop = pre.scrollHeight;
  };
  const flip = () => { byHand = true; clearTimeout(timer); open(body.hidden); };
  toggle.addEventListener('click', (e) => { e.stopPropagation(); flip(); });
  row.addEventListener('click', (e) => { if (!body.contains(e.target) && !row.dataset.path && toggle.isConnected) flip(); });
  const ready = () => { if (!toggle.isConnected && !row.contains(toggle)) { row.classList.add('can-open'); row.append(toggle, body); } };
  return {
    print(text) {
      ready();
      if (!live) {
        live = h('pre', { class: 'tool-output', tabindex: '0', 'aria-label': tr('Kết quả lệnh') });
        body.append(live);
        timer = setTimeout(() => { if (!byHand) open(true); }, Math.max(0, 1000 - (Date.now() - began)));
      }
      const end = live.scrollHeight - live.scrollTop - live.clientHeight < 24;
      live.append(text);
      if (end) live.scrollTop = live.scrollHeight;
    },
    over(r) {
      clearTimeout(timer);
      const was = !body.hidden;
      if (!r?.output && !r?.cut && !r?.files?.length) { if (live && was && !byHand) open(false); return; }
      ready();
      shown = r;
      live = null;
      body.replaceChildren();
      open(was && (byHand || r.status === 'error')); // a failed command stays open
    },
  };
}

/** Rows of steps that run now, by id. */
export function runningSteps() {
  const rows = new Map();
  return {
    add(ev, row) { if (ev.id) rows.set(ev.id, row); },
    print(ev) { rows.get(ev.id)?.print(ev.text); },
    end(ev) { rows.get(ev.id)?.settle(ev); rows.delete(ev.id); },
    clear() { for (const row of rows.values()) row.settle(null); rows.clear(); },
  };
}

/** The agent's task list (Claude TodoWrite, Codex plan): one checklist, updated in place. */
/** What the agent left running in the background (a command, a subagent): live, updated in place. */
export function backgroundCard(tasks) {
  const el = h('div', { class: 'bg-tasks', role: 'status', 'aria-live': 'polite' });
  const kindLabel = { command: tr('Lệnh'), agent: 'Agent', task: tr('Tác vụ') };
  el.update = (list) => {
    el.classList.toggle('done', !list.length);
    const head = h('div', { class: 'todos-head' }, icon('terminal', { size: 14 }),
      h('span', {}, list.length ? tf`Đang chạy ngầm: ${list.length}` : tr('Tác vụ chạy ngầm đã xong')),
      list.length ? h('span', { class: 'hint' }, tr('lượt chưa kết thúc cho tới khi chúng xong')) : null);
    // replaceChildren would print a null child as the text "null"
    if (!list.length) { el.replaceChildren(head); return; }
    el.replaceChildren(head, h('ul', {}, list.map((t) => h('li', { class: 'bg-task', title: t.label || t.id },
      h('i', { class: 'todo-dot', 'aria-hidden': 'true' }),
      h('span', { class: 'bg-kind' }, kindLabel[t.kind] ?? tr('Tác vụ')),
      h('span', { class: 'bg-label' }, t.label || t.id || tr('(không có mô tả)')),
      t.stop ? stopButton(h, t, stopTask) : null))));
  };
  el.update(tasks);
  return el;
}

export function todoCard(todos, title = null, ended = false) {
  const el = h('div', { class: 'todos', role: 'group', 'aria-label': tr('Danh sách việc của agent') });
  let behind = 0; // steps the agent ran since it last updated the list
  const count = h('span', { class: 'hint' });
  const paintCount = () => {
    const open = openSteps(todos);
    // a list that stands still while the work goes on must not look like a turn that hangs
    const more = !open ? '' : ended ? tr('chưa cập nhật') : behind >= 5 ? tf`đã chạy thêm ${behind} thao tác` : '';
    count.textContent = `${todos.filter((t) => t.status === 'completed').length}/${todos.length}${more ? ` · ${more}` : ''}`;
  };
  el.update = (list, newTitle = null) => {
    if (list !== todos) behind = 0;
    todos = list;
    if (newTitle) title = newTitle;
    // the turn is over and the agent left steps unticked: whether they were done is not known,
    // so none of them shows as still running (the agent's last word is all ACVX has)
    const stale = ended && openSteps(list);
    const shown = (t) => (stale && t.status !== 'completed' ? 'unknown' : t.status);
    paintCount();
    // replaceChildren would print a null child as the text "null"
    el.replaceChildren(...[
      h('div', { class: 'todos-head' }, icon('listChecks', { size: 14 }), h('span', {}, tr('Việc cần làm')), count),
      title ? h('div', { class: 'todos-title' }, title) : null,
      h('ul', {}, list.map((t) => h('li', { class: `todo ${shown(t)}` },
        h('span', { class: 'todo-box', 'aria-hidden': 'true' }, shown(t) === 'completed' ? icon('check', { size: 11 }) : shown(t) === 'in_progress' ? h('i', { class: 'todo-dot' }) : null),
        h('span', { class: 'sr-only' }, shown(t) === 'completed' ? tr('xong: ') : shown(t) === 'in_progress' ? tr('đang làm: ') : shown(t) === 'unknown' ? tr('chưa rõ: ') : tr('chưa làm: ')),
        h('span', { class: 'todo-text' }, t.text)))),
      stale ? h('div', { class: 'todos-note hint', role: 'note' }, tr('Lượt đã kết thúc. Đây là lần cập nhật cuối của agent, có thể chưa khớp với việc đã làm.')) : null,
    ].filter(Boolean));
  };
  /** The agent ran one more step without touching the list. */
  el.step = () => { behind += 1; paintCount(); };
  /** The turn is over: say so if steps are still open, never tick them for the agent. */
  el.end = () => { ended = true; el.update(todos); };
  el.update(todos);
  return el;
}

/*
 * Consecutive steps, and the thinking between them, read as one line ("Chạy 4 lệnh, đọc 2 tệp") that
 * opens to show them, like the Claude app. A single step is its own line. While the agent works, the
 * step it is on shows below the line (style.css).
 */
export function toolGroup() {
  const rows = h('div', { class: 'tool-rows' });
  const more = h('button', { class: 'tool-more', type: 'button', hidden: true, onclick: () => { el.classList.toggle('open'); sync(); } });
  const thumbs = h('div', { class: 'tool-thumbs', hidden: true });
  const el = h('div', { class: 'tools' }, h('div', { class: 'tools-head' }, more, thumbs), rows);
  const seen = new Set();
  const steps = [];
  const changed = { add: 0, del: 0 };
  let bad = 0;
  const sync = () => {
    const many = rows.children.length > 1;
    el.classList.toggle('many', many);
    more.hidden = !many;
    if (!many) return;
    more.setAttribute('aria-expanded', String(el.classList.contains('open')));
    more.replaceChildren(...[h('span', { class: 'tools-what' }, stepsSummary(steps)), changed.add || changed.del ? diffStat(changed) : null,
      bad ? h('span', { class: 'tools-bad' }, errorsText(bad)) : null, icon('chevronRight', { size: 12 })].filter(Boolean));
  };
  /** How a step went, for the line. */
  const count = (r) => {
    if (r?.status === 'error') bad += 1;
    const c = changeOf(r);
    if (c) { changed.add += c.add; changed.del += c.del; }
  };
  const addThumb = (ev) => {
    const src = readImageUrl(ev);
    if (!src || seen.has(src)) return;
    seen.add(src);
    const name = String(ev.detail).split(/[\\/]/).pop();
    const btn = h('button', { type: 'button', class: 'tool-thumb', title: tf`Xem ảnh agent đã đọc: ${name}`, 'aria-label': tf`Phóng to ${name}`, onclick: () => zoomImage(src, name) },
      h('img', { src, alt: '', loading: 'lazy', decoding: 'async', onerror: () => { btn.remove(); layoutThumbs(); } }));
    thumbs.insertBefore(btn, extra);
    layoutThumbs();
  };
  // one row: the first THUMBS pictures, then "+N" (opens the group, where every Read row shows the file)
  const THUMBS = 4;
  const extra = h('button', { type: 'button', class: 'tool-thumb-more', hidden: true, onclick: () => { el.classList.add('open'); sync(); } });
  thumbs.append(extra);
  const layoutThumbs = () => {
    const pics = [...thumbs.querySelectorAll('.tool-thumb')];
    pics.forEach((p, i) => { p.hidden = i >= THUMBS; });
    extra.hidden = pics.length <= THUMBS;
    extra.textContent = `+${pics.length - THUMBS}`;
    thumbs.hidden = !pics.length;
    el.style.setProperty('--thumbs', String(Math.min(pics.length, THUMBS) + (pics.length > THUMBS ? 0.7 : 0)));
  };
  return {
    el,
    add(ev) {
      const row = toolRow(ev);
      const { settle } = row;
      const step = { name: ev.name, detail: ev.detail, status: ev.status };
      row.settle = (r) => { settle(r); count(r); step.status = r?.status; sync(); };
      if (ev.type !== 'tool') count(ev); // saved
      steps.push(step);
      rows.append(row);
      addThumb(ev);
      sync();
      return row;
    },
    think(block) { rows.append(block); sync(); },
  };
}

/** URL of a picture the agent read with a tool (served by /fi/ only for paths it really read). */
const READ_IMAGE = /\.(png|jpe?g|gif|webp|bmp)$/i;
function readImageUrl(ev) {
  const base = S.chat?.attachBase;
  const d = typeof ev?.detail === 'string' ? ev.detail : '';
  if (!base || !READ_IMAGE.test(d) || /…$/.test(d) || !/read|view|image|open/i.test(ev.name ?? '') || /write|edit|save/i.test(ev.name ?? '')) return null;
  return base.replace(/^\/fa\//, '/fi/') + encodeURIComponent(d);
}

export function enhanceCode(body) {
  for (const block of body.querySelectorAll('.code')) {
    const head = block.querySelector('.code-head');
    const pre = block.querySelector('pre');
    if (!head || !pre || head.querySelector('.copy')) continue;
    head.append(copyButton(() => pre.innerText, tr('Sao chép code')));
  }
}

// Pictures in chat open in place. The desktop window has no tabs, so target=_blank links to
// images did nothing there. Ctrl/Shift/middle click still follows the link in a browser.
export function zoomImage(src, alt = '') {
  let dlg = $('#img-zoom');
  if (!dlg) {
    dlg = h('dialog', { id: 'img-zoom', class: 'img-zoom', 'aria-label': tr('Xem ảnh'), onclick: () => dlg.close() },
      h('img', { alt: '' }),
      h('button', { type: 'button', class: 'btn ghost icon img-zoom-close', title: tr('Đóng (Esc)'), 'aria-label': tr('Đóng') }, icon('x')));
    document.body.append(dlg);
  }
  const img = dlg.querySelector('img');
  img.src = src;
  img.alt = alt;
  dlg.showModal();
}

export const tasks = chatTasks();
/** Stop one command or subagent of this chat's running turn; the turn goes on. */
export async function stopTask(stop) {
  try {
    const { ok } = await api(`chats/${encodeURIComponent(S.chat.id)}/task-stop`, { method: 'POST', body: { stop } });
    if (!ok) toast(tr('Chưa dừng được tác vụ này'), true);
    return ok;
  } catch (e) { toast(e.message, true); return false; }
}
