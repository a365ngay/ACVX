import { learningSettings } from './learning.js';
/* acm web UI: vanilla JS, no build step. All text from agents/history is inserted as text or
 * through the escaping markdown renderer below, never as raw HTML. */

import { icon, toolIcon } from './icons.js';
import { remoteSettings } from './remote.js';
import { markdown } from './markdown.js';
import { initLayout } from './layout.js';
import { initViewer } from './viewer.js';
import { chatUsage } from './changes.js';
import { initBrowserPane } from './browserpane.js';
import { draftText, followBottom, framePainter } from './stream-paint.js';
import { followTurn } from './stream-read.js';
import { serverText, teamReport } from './server-text.js';
import { approvalKeys } from './approval-focus.js';
import { initBoard } from './board.js';
import { initFlows } from './flows.js';
import { changeNote, changeOf } from './step-state.js';
import { tr, tf, locale, languagePicker, localizeTemplate } from './i18n.js';
import { S, $, TOKEN, app, h, api, toast, keepFocus, emptyState, guard, fmtTime, ago, baseName, DEFAULT_KINDS, askYes, askText } from './ui.js';
import { normQuestions, extractAsk, answersFor, askCard } from './ask.js';
import { leftOpen, openSteps } from './todos.js';
import { modePicker, saveChatSaver, settingsSaver } from './saver.js';
import { diffEl, checkpointCard } from './checkpoints.js';
import { editProjectCheck } from './checks.js';
import { chatTasks, drawTasks, errorsText, stepsSummary, stopButton } from './tasks.js';
import { money, tokNum, tok, tokTitle, renderStats } from './stats.js';
import { scheduleSettings } from './schedules.js';
import { presetName, teamSettings, teamFlow, teamEditor, teamBoard } from './team.js';
import { renderTeamCopies } from './team-copies.js';
import { settingsTransfer } from './transfer.js';
import { renderBrowserSettings } from './browser-settings.js';

Object.assign(app, { loadChats, loadOverview, modelSelect, openSettings, refreshChanges, refreshProjects, renderChatHead, renderChatSettings, renderSettings, renderTurnBar, runningSteps, send, settingsHistory, toolRow });

const applyLanguage = localizeTemplate(document);

function replyMarkdown(text) {
  const projectFileBase = S.chat?.attachBase?.replace(/^\/fa\//, '/f/');
  return markdown(text, { projectFileBase });
}

const PROJECT_PAGE = 5; // conversations a group shows when opened
const PROJECT_MORE = 10; // added by each "Xem thêm"
let viewer = null; // file viewer panel, set up at start

const appName = (prov) => ({ codex: 'Codex', gemini: 'Gemini', agy: 'Antigravity', zcli: 'ZCode', zcode: 'ZCode', antigravity: 'Antigravity', vscode: 'VS Code', cursor: 'Cursor' }[prov] ?? 'Claude');
/** Dot classes of an account or message: its platform, plus its API service (glm, deepseek…) when it has one. */
const dotOf = (x) => `dot ${x?.provider ?? ''}${x?.kind && x.kind !== x.provider ? ` ${x.kind}` : ''}`;
/** The run state of a chat in the lists: running in acm, or its linked session running outside acm. */
function runMark(c) {
  if (c.running) return h('i', { class: 'pulse', title: tr('Đang chạy trong ACVX') });
  if (c.external) return h('i', { class: 'pulse ext', title: tf`Đang chạy ngoài ACVX, trong ${appName(c.external.provider)}` });
  return null;
}
const runText = (c) => (c.running ? tr('đang chạy') : c.external ? tf`đang chạy trong ${appName(c.external.provider)}` : null);

const providerOf = (name) => S.ov?.profiles.find((p) => p.name === name)?.provider ?? null;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* markdown: see markdown.js */

/* ---------------- data loading ---------------- */

async function loadOverview({ poll = false } = {}) {
  S.ov = await api('overview');
  const week = S.ov.learningWeek;
  if (week && localStorage.getItem('acm-learning-week') !== week) {
    localStorage.setItem('acm-learning-week', week);
    toast(tf`Có tổng kết tuần ${week} trong Cài đặt → Tự học`);
  }
  renderAccounts();
  renderChatHead();
  renderIndexStatus();
  // A background poll must not wipe a field the user is typing in.
  if (!poll || !$('#chat-settings').contains(document.activeElement)) renderChatSettings();
  if ($('#settings').open && !poll) renderSettings();
}

async function loadChats() {
  S.chats = await api('chats');
  renderChatList();
}

// The last few opened chats, so switching back shows them at once while the fresh copy loads.
const chatCache = new Map();
let openSeq = 0;
const transcriptSig = (t) => `${t.length}|${t.at(-1)?.ts ?? ''}|${t.at(-1)?.text?.length ?? 0}`;

let pendingOpen = null;
function beginOpen() {
  pendingOpen?.abort();
  pendingOpen = new AbortController();
  $('#messages').setAttribute('aria-busy', 'true');
  return ++openSeq;
}

function finishOpen(seq) {
  if (seq !== openSeq) return;
  pendingOpen = null;
  $('#messages').removeAttribute('aria-busy');
}

const newChatRevisions = new Map();

function unusedChat() {
  const chat = S.chat;
  if (!chat || !newChatRevisions.has(chat.id) || chat.running || S.streams.has(chat.id) ||
      S.transcript.length || pendingOf(chat.id).length || $('#input').value.trim()) return null;
  return chat.id;
}

async function discardUnusedChat(id) {
  const revision = newChatRevisions.get(id);
  if (!revision) return;
  newChatRevisions.delete(id);
  const result = await api(`chats/${encodeURIComponent(id)}?ifEmpty=${encodeURIComponent(revision)}`, { method: 'DELETE' });
  if (result.id !== id) return;
  chatCache.delete(id);
  if (S.chat?.id === id) {
    S.chat = null;
    S.transcript = [];
    localStorage.removeItem('acm.chat');
    renderChatHead();
    renderMessages();
    renderChatSettings();
  }
  await Promise.all([loadChats(), refreshProjects()]);
}

async function openChat(id, seq = beginOpen()) {
  const previous = unusedChat();
  try {
    await displayChat(id, seq);
    if (previous && previous !== id && seq === openSeq) await discardUnusedChat(previous);
  } catch (error) {
    if (seq === openSeq) throw error;
  } finally {
    finishOpen(seq);
  }
}

async function displayChat(id, seq) {
  const box = $('#messages');
  const previousFolder = folderKey(S.chat?.cwd);
  const cached = chatCache.get(id);
  let shown = null;
  if (cached && S.chat?.id !== id && !S.streams.has(id)) {
    S.chat = cached.chat;
    S.transcript = cached.transcript;
    S.older = 0;
    renderChatHead();
    renderMessages();
    shown = transcriptSig(cached.transcript);
    box.removeAttribute('aria-busy');
  }
  const data = await api(`chats/${encodeURIComponent(id)}`, { signal: pendingOpen.signal });
  if (seq !== openSeq) return; // a newer click won: do not paint this chat over it
  chatCache.delete(id);
  chatCache.set(id, { chat: data.chat, transcript: data.transcript });
  if (chatCache.size > 8) chatCache.delete(chatCache.keys().next().value);
  const same = shown !== null && shown === transcriptSig(data.transcript) && !data.chat.running
    && Boolean(data.chat.external) === Boolean(cached.chat.external);
  S.chat = data.chat;
  S.transcript = data.transcript;
  S.older = 0;
  viewer?.chatChanged(S.chat.id);
  loadEnv();
  localStorage.setItem('acm.chat', S.chat.id);
  renderChatHead();
  if (!same) renderMessages(); // the cached copy on screen is already current
  else syncComposer();
  renderChatSettings();
  renderAccounts();
  if (S.chat.running) attachTurn(S.chat.id); // running on the server (other window, or before a reload)
  // Do not rebuild both sidebars for a selection change. Preserve focus and scroll.
  markCurrentChat(id);
  // Unfold the chat's project folder so it is easy to find in the Projects tab.
  const k = folderKey(S.chat.cwd);
  if (S.projects.some((p) => p.key === k) && !S.openProjects.has(k)) {
    S.openProjects.add(k);
    loadProjectItems(k).then(() => { if (S.openProjects.has(k)) renderProjects(); }).catch(() => {});
    renderProjects();
  } else if (S.projects.length && previousFolder !== k) {
    renderProjects();
  }
}

async function newChat(folder) {
  if (folder == null) return newChatDialog();
  const cwd = folder;
  await guard(async () => {
    const chat = await api('chats', { method: 'POST', body: { cwd } });
    newChatRevisions.set(chat.id, chat.updatedAt);
    await loadChats();
    await openChat(chat.id);
    await refreshProjects();
    $('#input').focus();
  });
}

/*
 * "Chat mới" without a folder: pick a recent project, browse for a folder (Windows dialog on the
 * server's machine) or type a path. The folder is saved as a project first, so it shows in the
 * Dự án list (and a wrong path is refused) before the chat starts there.
 */
function newChatDialog() {
  const path = h('input', { type: 'text', required: true, placeholder: 'D:\\Code\\du-an', spellcheck: 'false', autocomplete: 'off', value: S.chat?.cwd ?? '', 'aria-label': tr('Thư mục dự án') });
  const err = h('p', { class: 'hint form-error', role: 'alert' });
  const pick = h('button', { type: 'button', class: 'btn with-icon' }, icon('folder', { size: 14 }), tr('Chọn…'));
  const dlg = h('dialog', { class: 'small-dialog', 'aria-label': tr('Chat mới') });
  const close = () => dlg.close();
  let busy = false;
  const start = async (cwd) => {
    if (busy) return;
    if (!cwd) { err.textContent = tr('Chọn hoặc nhập thư mục dự án'); path.focus(); return; }
    busy = true;
    err.textContent = '';
    try {
      const r = await api('projects', { method: 'POST', body: { cwd } });
      S.openProjects.add(r.key);
      localStorage.setItem('acm.openProjects', JSON.stringify([...S.openProjects]));
      close();
      await newChat(r.cwd);
    } catch (e) { err.textContent = e.message; } finally { busy = false; }
  };
  pick.addEventListener('click', async () => {
    pick.disabled = true;
    err.textContent = tr('Đang mở hộp chọn thư mục trên máy…');
    try {
      const r = await api('pick-folder', { method: 'POST', body: { start: path.value.trim() } });
      err.textContent = '';
      if (r.path) { path.value = r.path; await start(r.path); }
    } catch (e) { err.textContent = e.message; } finally { pick.disabled = false; }
  });
  const recent = (S.projects ?? []).slice(0, 6);
  const form = h('form', { class: 'dialog-form', onsubmit: (e) => { e.preventDefault(); start(path.value.trim().replace(/^"(.*)"$/, '$1')); } },
    h('div', { class: 'dialog-head' }, h('h2', {}, tr('Chat mới')), h('button', { type: 'button', class: 'btn ghost icon', 'aria-label': tr('Đóng'), onclick: close }, icon('x', { size: 16 }))),
    recent.length ? h('div', { class: 'field' }, h('span', {}, tr('Dự án gần đây')),
      h('ul', { class: 'recent-projects' }, recent.map((p) => h('li', {},
        h('button', { type: 'button', class: 'recent-project', title: p.cwd, onclick: () => start(p.cwd) },
          icon('folder', { size: 14 }),
          h('span', { class: 'rp-name' }, p.name ?? p.autoName ?? baseName(p.cwd)),
          h('span', { class: 'rp-path' }, p.cwd)))))) : null,
    h('label', { class: 'field' }, recent.length ? tr('Hoặc thư mục khác') : tr('Thư mục dự án'), h('span', { class: 'field-row' }, path, pick)),
    err,
    h('div', { class: 'dialog-actions' },
      h('button', { type: 'button', class: 'btn', onclick: close }, tr('Huỷ')),
      h('button', { type: 'submit', class: 'btn primary' }, tr('Bắt đầu chat'))));
  dlg.append(form);
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  (recent.length ? form.querySelector('.recent-project') : path).focus();
}

/* ---------------- projects (conversations grouped by local folder) ---------------- */

const folderKey = (p) => {
  if (!p) return '';
  let s = String(p).trim().replace(/^\\\\\?\\/, '');
  if (/^[a-z]:/i.test(s) || s.startsWith('\\\\')) return s.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase().replace(/\\\.claude\\worktrees\\[^\\]+(\\.*)?$/, '');
  return s.replace(/\/+$/, '').replace(/\/\.claude\/worktrees\/[^/]+(\/.*)?$/, '');
};
async function refreshProjects() {
  const qs = new URLSearchParams();
  if ($('#project-temp').checked) qs.set('temp', '1');
  if ($('#project-hidden').checked) qs.set('hidden', '1');
  [S.projects, S.folders] = await Promise.all([
    api(`projects${qs.size ? `?${qs}` : ''}`),
    api('projects/folders').then((r) => r.folders ?? []).catch(() => S.folders),
  ]);
  // reload the groups that are open so new chats/sessions show up
  await Promise.all([...S.openProjects].map((k) => loadProjectItems(k).catch(() => {})));
  renderProjects();
}

async function loadProjectItems(key) {
  const p = S.projects.find((x) => x.key === key);
  if (!p) return;
  const limit = S.projectLimit.get(key) ?? PROJECT_PAGE;
  S.projectItems.set(key, await api(`projects/items?cwd=${encodeURIComponent(p.cwd)}&limit=${limit}${$('#project-hidden').checked ? '&hidden=1' : ''}`));
}
/* A group shows only its newest few conversations; "Xem thêm" fetches the next page from the server. */
async function moreProjectItems(key) {
  S.projectLimit.set(key, (S.projectLimit.get(key) ?? PROJECT_PAGE) + PROJECT_MORE);
  await guard(() => loadProjectItems(key));
  renderProjects();
}

/* Manual group order: drag a group (or Alt+↑/↓ on it). The new order is saved for the whole list. */
let dragKey = null;
async function saveProjectOrder(keys) {
  const byKey = new Map(S.projects.map((p) => [p.key, p]));
  S.projects = keys.map((k) => byKey.get(k)).filter(Boolean).map((p) => ({ ...p, pinned: true }));
  renderProjects();
  await guard(() => api('projects', { method: 'PATCH', body: { order: S.projects.map((p) => p.cwd) } }));
}
function moveProject(key, delta) {
  const keys = S.projects.map((p) => p.key);
  const i = keys.indexOf(key);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= keys.length) return;
  [keys[i], keys[j]] = [keys[j], keys[i]];
  saveProjectOrder(keys).then(() => document.querySelector(`.proj-head[data-key="${CSS.escape(key)}"]`)?.focus());
}
async function resetProjectOrder() {
  if (!await askYes(tr('Bỏ thứ tự tự xếp, quay về sắp theo hoạt động mới nhất?'))) return;
  await guard(async () => {
    await api('projects', { method: 'PATCH', body: { order: [] } });
    await refreshProjects();
    if ($('#project-reset-order').hidden && document.activeElement === document.body) $('#project-q').focus();
  });
}

function itemAction(label, name, fn) {
  return h('button', {
    class: 'btn ghost icon item-act', type: 'button', title: label, 'aria-label': label,
    onclick: (e) => { e.stopPropagation(); fn(); },
    onkeydown: (e) => e.stopPropagation(),
  }, icon(name, { size: 14 }));
}

/* One tool call row, like the Claude app: icon, tool, what it touched. */
const FILE_TOOLS = /^(Read|Write|Edit|MultiEdit|NotebookEdit|NotebookRead)$/;
function toolRow(ev) {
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
function stepBody(r, { asking = false } = {}) {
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
function runningSteps() {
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
function backgroundCard(tasks) {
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

function todoCard(todos, title = null, ended = false) {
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
function toolGroup() {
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

/* Copy buttons on a rendered message body (whole message, and each code block). */
function copyButton(getText, label = tr('Sao chép')) {
  const b = h('button', { class: 'btn ghost icon copy', type: 'button', title: label, 'aria-label': label });
  b.append(icon('copy', { size: 14 }));
  b.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(getText());
      b.replaceChildren(icon('check', { size: 14 }));
      setTimeout(() => b.replaceChildren(icon('copy', { size: 14 })), 1400);
    } catch { toast(tr('Không sao chép được'), true); }
  });
  return b;
}

function enhanceCode(body) {
  for (const block of body.querySelectorAll('.code')) {
    const head = block.querySelector('.code-head');
    const pre = block.querySelector('pre');
    if (!head || !pre || head.querySelector('.copy')) continue;
    head.append(copyButton(() => pre.innerText, tr('Sao chép code')));
  }
}

/** A chat made with Rẽ nhánh / Thử lại / Sửa: it can have the same name as the one it came from. */
const branchMark = (c) => (c.branch ? h('span', { class: 'branch-mark', title: tr('Nhánh rẽ từ một chat khác'), 'aria-label': tr('Nhánh rẽ từ một chat khác') }, icon('branch', { size: 12 })) : null);

async function removeChat(id, title) {
  if (!await askYes(tf`Xoá chat "${title || id}"?\n\nChat được chuyển vào thùng rác của ACVX (khôi phục được). Phiên gốc của Claude/Codex/Gemini vẫn giữ nguyên.`)) return;
  await guard(async () => {
    await api(`chats/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (S.chat?.id === id) { S.chat = null; S.transcript = []; localStorage.removeItem('acm.chat'); renderChatHead?.(); renderMessages(); renderChatSettings(); }
    toast(tr('Đã xoá chat · khôi phục ở tab Chat → Thùng rác'));
    await loadChats();
    loadTrash().catch(() => {});
    await refreshProjects();
  });
}

async function hideItem(target, hidden) {
  await guard(async () => {
    await api('projects', { method: 'PATCH', body: { ...target, hidden } });
    toast(hidden ? tr('Đã ẩn. Tích "Hiện mục đã ẩn" để xem lại.') : tr('Đã hiện lại'));
    await refreshProjects();
  });
}

async function removeGroup(p) {
  const name = p.name ?? p.autoName ?? baseName(p.cwd);
  if (!await askYes(tf`Ẩn dự án "${name}" khỏi danh sách?\n(Lịch sử của Claude/Codex/Gemini không bị xoá; hiện lại bằng "Hiện mục đã ẩn".)`)) return;
  const deleteChats = p.chats > 0 && await askYes(tf`Xoá luôn ${p.chats} chat ACVX trong dự án này?\nOK = xoá (vào thùng rác, khôi phục được) · Huỷ = giữ lại`);
  await guard(async () => {
    const r = await api('projects', { method: 'PATCH', body: { cwd: p.cwd, hidden: true, deleteChats } });
    if (deleteChats && S.chat && folderKey(S.chat.cwd) === p.key) { S.chat = null; S.transcript = []; localStorage.removeItem('acm.chat'); renderMessages(); renderChatSettings(); }
    toast(tf`Đã ẩn dự án${r.removed ? tf`, xoá ${r.removed} chat` : ''}`);
    await loadChats();
    await refreshProjects();
  });
}

async function renameProject(p) {
  const next = await askText(tf`Tên hiển thị cho thư mục\n${p.cwd}\n(để trống = dùng tên tự động):`, p.name ?? p.autoName ?? baseName(p.cwd));
  if (next === null) return;
  await guard(async () => {
    const t = next.trim();
    await api('projects', { method: 'PATCH', body: { cwd: p.cwd, name: t === (p.autoName ?? baseName(p.cwd)) && !p.name ? '' : t } });
    await refreshProjects();
  });
}

/**
 * Accounts of one project folder: which run there first, and optionally only those (so company
 * work never runs on a personal account). Applies to every chat and team agent in that folder.
 */
function editProjectAccounts(cwd, current, label = baseName(cwd)) {
  const profiles = (S.ov?.profiles ?? []).filter((p) => p.enabled !== false);
  const picked = new Map((current?.use ?? []).map((n, i) => [n, i]));
  const order = [...profiles].sort((a, b) => (picked.get(a.name) ?? 1e3) - (picked.get(b.name) ?? 1e3));
  const boxes = order.map((p) => {
    const el = h('input', { type: 'checkbox', checked: picked.has(p.name), value: p.name });
    return h('label', { class: 'check' }, el, h('i', { class: dotOf(p) }), p.name, p.email ? h('span', { class: 'hint' }, ` · ${p.email}`) : null);
  });
  const only = h('input', { type: 'checkbox', checked: Boolean(current?.only) });
  const dlg = h('dialog', { class: 'mem-dialog proj-acc-dialog', 'aria-label': tf`Tài khoản của dự án ${label}` });
  const close = () => dlg.close();
  const save = () => guard(async () => {
    const use = boxes.map((b) => b.querySelector('input')).filter((i) => i.checked).map((i) => i.value);
    await api('projects', { method: 'PATCH', body: { cwd, accounts: { use, only: only.checked && use.length > 0 } } });
    close();
    toast(use.length ? `${label}: ${only.checked ? tr('chỉ dùng') : tr('ưu tiên')} ${use.join(', ')}` : tf`${label}: dùng chung thứ tự của mọi tài khoản`);
    await refreshProjects();
    if (S.chat) await refreshChat();
  });
  dlg.append(
    h('div', { class: 'dlg-head' }, h('h2', {}, tr('Tài khoản của dự án')), h('button', { type: 'button', class: 'btn ghost icon', 'aria-label': tr('Đóng'), onclick: close }, icon('x', { size: 16 }))),
    h('p', { class: 'hint mono' }, cwd),
    h('p', { class: 'hint' }, tr('Tài khoản được chọn chạy trước ở thư mục này (theo thứ tự trong danh sách), cho mọi chat và nhóm agent. Không chọn gì = theo thứ tự chung trong Cài đặt.')),
    h('div', { class: 'proj-acc-list' }, boxes),
    h('label', { class: 'check' }, only, tr('Chỉ dùng các tài khoản này (không bao giờ chuyển sang tài khoản khác, kể cả khi hết quota)')),
    h('div', { class: 'dlg-foot' }, h('button', { type: 'button', class: 'btn ghost', onclick: close }, tr('Huỷ')), h('button', { type: 'button', class: 'btn primary', onclick: save }, tr('Lưu'))));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

async function toggleProject(key) {
  if (S.openProjects.has(key)) { S.openProjects.delete(key); S.projectLimit.delete(key); }
  else {
    S.openProjects.add(key);
    await guard(() => loadProjectItems(key));
  }
  localStorage.setItem('acm.openProjects', JSON.stringify([...S.openProjects]));
  renderProjects();
}

function renderProjects() {
  const list = $('#project-list');
  $('#project-reset-order').hidden = !S.projects.some((p) => p.pinned);
  keepFocus(list, () => drawProjects(list), () => list.querySelector('.proj-head'));
}

/* ---------------- nhóm: the user's own tree (IOC › Web › …) that projects are filed under ---------------- */

let dragFolder = null;
const folderById = () => new Map(S.folders.map((f) => [f.id, f]));
/** "IOC › Web" for a folder id. */
function folderPath(id, byId = folderById()) {
  const names = [];
  const seen = new Set();
  for (let cur = byId.get(id); cur && !seen.has(cur.id); cur = byId.get(cur.parent)) { seen.add(cur.id); names.unshift(cur.name); }
  return names.join(' › ');
}
/** Folders in tree order with their depth, skipping `skip` and everything under it. */
function folderTree(skip = null) {
  const kids = new Map();
  for (const f of S.folders) {
    const k = f.parent ?? '';
    if (!kids.has(k)) kids.set(k, []);
    kids.get(k).push(f);
  }
  const out = [];
  const seen = new Set();
  const walk = (parent, depth) => {
    for (const f of kids.get(parent) ?? []) {
      if (f.id === skip || seen.has(f.id)) continue;
      seen.add(f.id);
      out.push({ ...f, depth });
      walk(f.id, depth + 1);
    }
  };
  walk('', 0);
  return out;
}
function saveClosedFolders() { localStorage.setItem('acm.closedFolders', JSON.stringify([...S.closedFolders])); }
function toggleFolder(id) {
  if (S.closedFolders.has(id)) S.closedFolders.delete(id); else S.closedFolders.add(id);
  saveClosedFolders();
  renderProjects();
}

async function newFolder(parent = null) {
  const where = parent ? ` trong "${folderPath(parent)}"` : '';
  const name = await askText(tf`Tên nhóm mới${where}:\n(VD: IOC, Fsel, Cá nhân, AI…)`, '');
  if (!name?.trim()) return;
  await guard(async () => {
    const f = await api('projects/folders', { method: 'POST', body: { name: name.trim(), parent } });
    if (parent) S.closedFolders.delete(parent);
    saveClosedFolders();
    toast(tf`Đã tạo nhóm ${folderPath(f.id, new Map([...folderById(), [f.id, f]]))}`);
    await refreshProjects();
  });
}
async function renameFolder(f) {
  const name = await askText(tr('Tên nhóm:'), f.name);
  if (name === null || !name.trim() || name.trim() === f.name) return;
  await guard(async () => {
    await api(`projects/folders/${encodeURIComponent(f.id)}`, { method: 'PATCH', body: { name: name.trim() } });
    await refreshProjects();
  });
}
async function removeFolder(f, count) {
  const up = f.parent ? `"${folderPath(f.parent)}"` : tr('ngoài cùng');
  if (!await askYes(tf`Xoá nhóm "${f.name}"?\n\nNhóm con và ${count} dự án bên trong được chuyển lên ${up}. Không xoá dự án hay lịch sử chat nào.`)) return;
  await guard(async () => {
    await api(`projects/folders/${encodeURIComponent(f.id)}`, { method: 'DELETE' });
    toast(tf`Đã xoá nhóm ${f.name}`);
    await refreshProjects();
  });
}
async function moveFolderTo(id, parent) {
  const f = S.folders.find((x) => x.id === id);
  if (!f || (f.parent ?? null) === (parent ?? null)) return;
  await guard(async () => {
    await api(`projects/folders/${encodeURIComponent(id)}`, { method: 'PATCH', body: { parent: parent ?? null } });
    if (parent) { S.closedFolders.delete(parent); saveClosedFolders(); }
    await refreshProjects();
  });
}
/** Put folder `id` just before/after `target` (same parent as target). */
async function placeFolder(id, target, after) {
  const t = S.folders.find((x) => x.id === target);
  const f = S.folders.find((x) => x.id === id);
  if (!t || !f || id === target) return;
  await guard(async () => {
    if ((f.parent ?? null) !== (t.parent ?? null)) await api(`projects/folders/${encodeURIComponent(id)}`, { method: 'PATCH', body: { parent: t.parent ?? null } });
    const ids = S.folders.map((x) => x.id).filter((x) => x !== id);
    ids.splice(ids.indexOf(target) + (after ? 1 : 0), 0, id);
    await api('projects/folders', { method: 'PATCH', body: { order: ids } });
    await refreshProjects();
  });
}
async function moveProjectTo(p, folder) {
  if ((p.folder ?? null) === (folder ?? null)) return;
  await guard(async () => {
    await api('projects', { method: 'PATCH', body: { cwd: p.cwd, folder: folder ?? null } });
    if (folder) { S.closedFolders.delete(folder); saveClosedFolders(); }
    toast(folder ? `${p.name ?? p.autoName ?? baseName(p.cwd)} → ${folderPath(folder)}` : tf`${p.name ?? p.autoName ?? baseName(p.cwd)} → ngoài cùng`);
    await refreshProjects();
  });
}

/** Pick a nhóm for a project or a folder (keyboard-friendly alternative to drag and drop). */
function pickFolderDialog({ title, current, skip = null, onPick }) {
  const tree = folderTree(skip);
  const sel = h('select', { class: 'folder-pick', 'aria-label': tr('Nhóm') },
    h('option', { value: '' }, tr('— Ngoài cùng (không thuộc nhóm) —')),
    tree.map((f) => h('option', { value: f.id, selected: f.id === current }, `${'\u00a0\u00a0\u00a0'.repeat(f.depth)}${f.depth ? '└ ' : ''}${f.name}`)));
  const dlg = h('dialog', { class: 'small-dialog', 'aria-label': title });
  const close = () => dlg.close();
  const form = h('form', { class: 'dialog-form', onsubmit: (e) => { e.preventDefault(); close(); onPick(sel.value || null); } },
    h('div', { class: 'dialog-head' }, h('h2', {}, title), h('button', { type: 'button', class: 'btn ghost icon', 'aria-label': tr('Đóng'), onclick: close }, icon('x', { size: 16 }))),
    h('label', { class: 'field' }, tr('Chuyển vào nhóm'), sel),
    h('div', { class: 'dialog-actions' },
      h('button', { type: 'button', class: 'btn', onclick: () => { close(); newFolder(null); } }, tr('+ Nhóm mới')),
      h('span', { style: 'flex:1' }),
      h('button', { type: 'button', class: 'btn', onclick: close }, tr('Huỷ')),
      h('button', { type: 'submit', class: 'btn primary' }, tr('Chuyển'))));
  dlg.append(form);
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  sel.focus();
}

function clearDropMarks() {
  document.querySelectorAll('.drop-before,.drop-after,.drop-into').forEach((x) => x.classList.remove('drop-before', 'drop-after', 'drop-into'));
}

function drawProjects(list) {
  const q = $('#project-q').value.trim().toLowerCase();
  list.replaceChildren();
  list.classList.toggle('has-folders', S.folders.length > 0);
  const match = (p) => !q || p.key.includes(q) || (p.name ?? p.autoName ?? '').toLowerCase().includes(q);
  const shown = S.projects.filter(match);
  if (!shown.length && !S.folders.length) {
    list.append(S.projects.length
      ? emptyState('li', '', tf`Không có thư mục khớp "${q}".`, [[tr('Xoá bộ lọc'), () => { $('#project-q').value = ''; renderProjects(); $('#project-q').focus(); }]])
      : emptyState('li', '', tr('Chưa có lịch sử. Nạp lịch sử mọi tài khoản hoặc mở chat mới ở một thư mục.'), [[tr('Nạp lịch sử'), reindex, true], [tr('Chat mới') + '…', () => newChat()]]));
    return;
  }
  const activeKey = folderKey(S.chat?.cwd);
  const byId = folderById();
  // projects under each folder ('' = top level); a project in a missing folder shows at the top
  const inFolder = new Map();
  for (const p of shown) {
    const k = p.folder && byId.has(p.folder) ? p.folder : '';
    if (!inFolder.has(k)) inFolder.set(k, []);
    inFolder.get(k).push(p);
  }
  const subFolders = new Map();
  for (const f of S.folders) {
    const k = f.parent && byId.has(f.parent) ? f.parent : '';
    if (!subFolders.has(k)) subFolders.set(k, []);
    subFolders.get(k).push(f);
  }
  // how many (shown) projects each folder holds, sub-folders included
  const counts = new Map();
  const count = (id, seen = new Set()) => {
    if (counts.has(id)) return counts.get(id);
    if (seen.has(id)) return 0;
    seen.add(id);
    const n = (inFolder.get(id)?.length ?? 0) + (subFolders.get(id) ?? []).reduce((a, f) => a + count(f.id, seen), 0);
    counts.set(id, n);
    return n;
  };
  const hasActive = (id, seen = new Set()) => !seen.has(id) && (seen.add(id), (inFolder.get(id) ?? []).some((p) => p.key === activeKey) || (subFolders.get(id) ?? []).some((f) => hasActive(f.id, seen)));

  const drawn = new Set();
  const drawLevel = (parent, into, depth) => {
    for (const f of subFolders.get(parent) ?? []) {
      if (drawn.has(f.id)) continue; // a loop in the saved tree
      drawn.add(f.id);
      const n = count(f.id);
      if (q && !n && !f.name.toLowerCase().includes(q)) continue;
      into.append(folderRow(f, n, depth));
    }
    for (const p of inFolder.get(parent) ?? []) into.append(projectRow(p));
  };

  const folderRow = (f, n, depth) => {
    const open = q ? true : !S.closedFolders.has(f.id);
    const head = h('div', {
      class: 'pfolder-head', tabindex: 0, role: 'button', 'aria-expanded': String(open), 'data-focus-key': `f:${f.id}`, 'data-folder': f.id,
      title: tf`${folderPath(f.id, byId)}\nKéo dự án hoặc nhóm khác thả vào đây`, draggable: q ? 'false' : 'true',
      onclick: () => !q && toggleFolder(f.id),
      onkeydown: (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!q) toggleFolder(f.id); }
        if (e.key === 'F2') { e.preventDefault(); renameFolder(f); }
      },
      ondragstart: (e) => { e.stopPropagation(); dragFolder = f.id; e.dataTransfer.effectAllowed = 'move'; list.classList.add('dragging-any'); e.currentTarget.closest('.pfolder').classList.add('dragging'); },
      ondragend: (e) => { dragFolder = null; list.classList.remove('dragging-any'); e.currentTarget.closest('.pfolder').classList.remove('dragging'); clearDropMarks(); },
      ondragover: (e) => {
        if (!dragKey && (!dragFolder || dragFolder === f.id)) return;
        e.preventDefault();
        e.stopPropagation();
        const r = e.currentTarget.getBoundingClientRect();
        const y = (e.clientY - r.top) / r.height;
        const li = e.currentTarget.closest('.pfolder');
        // a folder dropped near the edge goes before/after; in the middle it goes inside
        const zone = dragFolder ? (y < 0.25 ? 'before' : y > 0.75 ? 'after' : 'into') : 'into';
        li.classList.toggle('drop-before', zone === 'before');
        li.classList.toggle('drop-after', zone === 'after');
        li.classList.toggle('drop-into', zone === 'into');
      },
      ondragleave: (e) => e.currentTarget.closest('.pfolder').classList.remove('drop-before', 'drop-after', 'drop-into'),
      ondrop: (e) => {
        e.preventDefault();
        e.stopPropagation();
        const li = e.currentTarget.closest('.pfolder');
        const zone = li.classList.contains('drop-before') ? 'before' : li.classList.contains('drop-after') ? 'after' : 'into';
        clearDropMarks();
        if (dragKey) { const p = S.projects.find((x) => x.key === dragKey); if (p) moveProjectTo(p, f.id); return; }
        if (!dragFolder || dragFolder === f.id) return;
        if (zone === 'into') moveFolderTo(dragFolder, f.id); else placeFolder(dragFolder, f.id, zone === 'after');
      },
    },
    h('span', { class: 'proj-caret' }, icon('chevronRight', { size: 12 })),
    h('span', { class: 'proj-title' },
      icon('folder', { size: 14, cls: 'pfolder-icon' }),
      h('span', { class: 'pfolder-name' }, f.name),
      h('span', { class: 'pfolder-count', 'aria-label': tf`${n} dự án` }, String(n)),
      h('button', { class: 'btn ghost icon rename', type: 'button', title: tr('Thêm nhóm con'), 'aria-label': tf`Thêm nhóm con trong ${f.name}`, onclick: (e) => { e.stopPropagation(); newFolder(f.id); } }, icon('folderPlus', { size: 13 })),
      h('button', { class: 'btn ghost icon rename', type: 'button', title: tr('Đổi tên nhóm (F2)'), 'aria-label': tf`Đổi tên nhóm ${f.name}`, onclick: (e) => { e.stopPropagation(); renameFolder(f); } }, icon('pencil', { size: 13 })),
      h('button', { class: 'btn ghost icon rename', type: 'button', title: tr('Chuyển nhóm này vào nhóm khác'), 'aria-label': tf`Chuyển nhóm ${f.name}`, onclick: (e) => { e.stopPropagation(); pickFolderDialog({ title: tf`Chuyển nhóm "${f.name}"`, current: f.parent, skip: f.id, onPick: (to) => moveFolderTo(f.id, to) }); } }, icon('folder', { size: 13 })),
      h('button', { class: 'btn ghost icon rename', type: 'button', title: tr('Xoá nhóm (dự án bên trong được giữ lại)'), 'aria-label': tf`Xoá nhóm ${f.name}`, onclick: (e) => { e.stopPropagation(); removeFolder(f, n); } }, icon('trash', { size: 13 }))));
    const li = h('li', { class: `pfolder${open ? ' open' : ''}${!open && hasActive(f.id) ? ' current' : ''}`, style: `--depth:${depth}` }, head);
    if (open) {
      const ul = h('ul', { class: 'pfolder-list', role: 'group' });
      drawLevel(f.id, ul, depth + 1);
      if (!ul.children.length) ul.append(h('li', { class: 'hint pfolder-empty' }, tr('Trống. Kéo dự án vào đây, hoặc dùng nút "Chuyển vào nhóm" trên một dự án.')));
      li.append(ul);
    }
    return li;
  };

  const projectRow = (p) => {
    const open = S.openProjects.has(p.key);
    const label = p.name ?? p.autoName ?? baseName(p.cwd);
    const head = h('div', {
      class: 'proj-head', tabindex: 0, role: 'button', 'aria-expanded': String(open), 'data-focus-key': `p:${p.key}`,
      'aria-current': p.key === activeKey ? 'true' : null,
      title: tf`${p.cwd}${p.folder ? tf`\nNhóm: ${folderPath(p.folder, byId)}` : ''}\nKéo để sắp xếp hoặc thả vào một nhóm (Alt+↑/↓)`, draggable: q ? 'false' : 'true', 'data-key': p.key,
      onclick: () => toggleProject(p.key),
      onkeydown: (e) => {
        if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); if (!q) moveProject(p.key, e.key === 'ArrowUp' ? -1 : 1); return; }
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleProject(p.key); }
      },
      ondragstart: (e) => { dragKey = p.key; e.dataTransfer.effectAllowed = 'move'; list.classList.add('dragging-any'); e.currentTarget.closest('.proj').classList.add('dragging'); },
      ondragend: (e) => { dragKey = null; list.classList.remove('dragging-any'); e.currentTarget.closest('.proj').classList.remove('dragging'); clearDropMarks(); },
      ondragover: (e) => {
        if (!dragKey || dragKey === p.key) return;
        e.preventDefault();
        e.stopPropagation();
        const r = e.currentTarget.getBoundingClientRect();
        const after = e.clientY > r.top + r.height / 2;
        const li = e.currentTarget.closest('.proj');
        li.classList.toggle('drop-after', after);
        li.classList.toggle('drop-before', !after);
      },
      ondragleave: (e) => e.currentTarget.closest('.proj').classList.remove('drop-before', 'drop-after'),
      ondrop: (e) => {
        e.preventDefault();
        e.stopPropagation();
        const li = e.currentTarget.closest('.proj');
        const after = li.classList.contains('drop-after');
        clearDropMarks();
        if (!dragKey || dragKey === p.key) return;
        const moved = S.projects.find((x) => x.key === dragKey);
        const keys = S.projects.map((x) => x.key).filter((k) => k !== dragKey);
        keys.splice(keys.indexOf(p.key) + (after ? 1 : 0), 0, dragKey);
        // dropped next to a project in another nhóm: it joins that nhóm too
        if (moved && (moved.folder ?? null) !== (p.folder ?? null)) S.projects = S.projects.map((x) => (x.key === moved.key ? { ...x, folder: p.folder ?? null } : x));
        saveProjectOrder(keys).then(() => moved && (moved.folder ?? null) !== (p.folder ?? null) && moveProjectTo(moved, p.folder ?? null));
      },
    },
    h('span', { class: 'proj-caret' }, icon('chevronRight', { size: 12 })),
    h('span', { class: 'proj-title' },
      h('span', { class: `proj-name${!p.name && p.autoName ? ' auto' : ''}`, title: !p.name && p.autoName ? tf`Tên đặt trong app Claude (${baseName(p.cwd)}). Bấm ✎ để đặt tên khác trong acm.` : '' }, label),
      h('button', {
        class: 'btn ghost icon rename', type: 'button', title: tr('Chat mới ở thư mục này'), 'aria-label': tf`Chat mới ở ${p.name ?? baseName(p.cwd)}`,
        onclick: (e) => { e.stopPropagation(); newChat(p.cwd); },
      }, icon('plus', { size: 13 })),
      h('button', {
        class: 'btn ghost icon rename', type: 'button', title: tr('Đặt tên hiển thị'), 'aria-label': tf`Đặt tên ${p.name ?? baseName(p.cwd)}`,
        onclick: (e) => { e.stopPropagation(); renameProject(p); },
      }, icon('pencil', { size: 13 })),
      h('button', {
        class: 'btn ghost icon rename', type: 'button', title: p.folder ? tf`Nhóm: ${folderPath(p.folder, byId)} · bấm để chuyển` : tr('Chuyển vào nhóm…'), 'aria-label': tf`Chuyển ${label} vào nhóm`,
        onclick: (e) => { e.stopPropagation(); pickFolderDialog({ title: tf`Chuyển "${label}" vào nhóm`, current: p.folder, onPick: (to) => moveProjectTo(p, to) }); },
      }, icon('folder', { size: 13 })),
      p.hidden
        ? h('button', { class: 'btn ghost icon rename', type: 'button', title: tr('Hiện lại dự án'), 'aria-label': tr('Hiện lại dự án'), onclick: (e) => { e.stopPropagation(); hideItem({ cwd: p.cwd }, false); } }, icon('eye', { size: 13 }))
        : h('button', { class: 'btn ghost icon rename', type: 'button', title: tr('Ẩn / xoá dự án'), 'aria-label': tf`Ẩn dự án ${label}`, onclick: (e) => { e.stopPropagation(); removeGroup(p); } }, icon('trash', { size: 13 }))),
    h('span', { class: 'proj-meta' },
    h('span', { class: 'proj-path mono' }, p.cwd)));
    const li = h('li', { class: `proj${open ? ' open' : ''}${p.key === activeKey ? ' current' : ''}${p.hidden ? ' hidden-group' : ''}` }, head);
    if (open) li.append(projectBody(p));
    return li;
  };

  drawLevel('', list, 0);
  if (S.folders.length && !q) {
    // drop here to take a project or a nhóm out to the top level
    list.append(h('li', {
      class: 'proj-root-drop', 'aria-hidden': 'true',
      ondragover: (e) => { if (!dragKey && !dragFolder) return; e.preventDefault(); e.currentTarget.classList.add('drop-into'); },
      ondragleave: (e) => e.currentTarget.classList.remove('drop-into'),
      ondrop: (e) => {
        e.preventDefault();
        clearDropMarks();
        if (dragKey) { const p = S.projects.find((x) => x.key === dragKey); if (p) moveProjectTo(p, null); }
        else if (dragFolder) moveFolderTo(dragFolder, null);
      },
    }, tr('Thả vào đây để đưa ra ngoài cùng')));
  }
  if (q && !list.children.length) list.append(emptyState('li', '', tf`Không có thư mục khớp "${q}".`, [[tr('Xoá bộ lọc'), () => { $('#project-q').value = ''; renderProjects(); $('#project-q').focus(); }]]));
}

const sessionLive = (it) => it.ts && Date.now() - new Date(it.ts).getTime() < 2 * 60_000;

function projectBody(p) {
  const data = S.projectItems.get(p.key);
  const body = h('div', { class: 'proj-body' });
  if (!data) { body.append(h('span', { class: 'hint', role: 'status' }, tr('Đang tải…'))); return body; }
  for (const it of data.items) {
    if (it.type === 'chat') {
      const prov = providerOf(it.current) ?? it.providers[0];
      const covered = it.sessions.length ? tf`gồm ${it.sessions.length} phiên ${[...new Set(it.sessions.map((s) => s.provider))].join('/')}` : null;
      const sub = [runText(it), ago(it.ts), it.current, covered].filter(Boolean).join(' · ');
      body.append(h('div', {
        class: `item${S.chat?.id === it.id ? ' active' : ''}`, tabindex: 0, title: tf`${it.title || tr('Chat chưa đặt tên')}\nChat ACVX (chung mọi tài khoản)\n${sub}`,
        'data-focus-key': `c:${it.id}`, 'aria-current': S.chat?.id === it.id ? 'true' : null,
        onclick: () => guard(() => openChat(it.id)),
        onkeydown: (e) => { if (e.key === 'Enter') guard(() => openChat(it.id)); },
      },
      h('span', { class: 'item-title' }, runMark(it) ?? h('i', { class: `dot ${prov ?? ''}` }), branchMark(it), it.title || tr('Chat chưa đặt tên'),
        it.running ? null : itemAction(tr('Xoá chat'), 'trash', () => removeChat(it.id, it.title))),
      runText(it) ? h('span', { class: 'item-sub live' }, sub) : null));
    } else {
      const live = sessionLive(it);
      const sub = `${live ? tf`đang hoạt động trong ${appName(it.provider)} · ` : ''}${ago(it.ts)} · ${it.n_msgs} ${tr('tin')} · ${it.id.slice(0, 8)}${it.copies?.length ? tf` · có bản sao ${[...new Set(it.copies.map((c) => appName(c.provider)))].join('/')}` : ''}`;
      body.append(h('div', {
        class: 'item', tabindex: 0, title: tf`${it.title || it.id.slice(0, 8)}\nPhiên gốc ${appName(it.provider)}. Bấm để mở thành chat ACVX và chat tiếp.\n${sub}`,
        'data-focus-key': `s:${it.id}`,
        onclick: () => importSession(it.id),
        onkeydown: (e) => { if (e.key === 'Enter') importSession(it.id); },
      },
      h('span', { class: `item-title${it.hidden ? ' is-hidden' : ''}` }, sessionLive(it) ? h('i', { class: 'pulse ext', title: tf`Vừa có hoạt động trong ${appName(it.provider)}` }) : h('i', { class: `dot ${it.provider}` }), it.title || it.id.slice(0, 8),
        it.hidden ? itemAction(tr('Hiện lại phiên này'), 'eye', () => hideItem({ session: it.id }, false))
          : itemAction(tr('Ẩn phiên này (không xoá lịch sử của agent)'), 'eyeOff', () => hideItem({ session: it.id }, true))),
      live ? h('span', { class: 'item-sub live' }, sub) : null));
    }
  }
  if (data.more) {
    body.append(h('button', { class: 'proj-more', type: 'button', title: tf`Còn ${data.more} mục cũ hơn`, 'data-focus-key': `m:${p.key}`, onclick: () => moreProjectItems(p.key) }, tf`Xem thêm (${data.more})`));
  }
  if (!data.items.length) body.append(h('button', { class: 'proj-more', type: 'button', onclick: () => newChat(p.cwd) }, tr('+ Chat mới ở thư mục này')));
  return body;
}

async function reindex() {
  const btn = $('#btn-reindex');
  btn.disabled = true;
  $('#index-status').textContent = tr('Đang cập nhật lịch sử…');
  await guard(async () => {
    const r = await api('index', { method: 'POST', body: { wait: true } });
    $('#index-status').textContent = r.error ? tf`Lỗi: ${serverText(r.error)}` : tf`+${r.last?.indexed ?? 0} phiên mới/đổi`;
    await refreshProjects();
  });
  btn.disabled = false;
}

function renderIndexStatus() {
  const ix = S.ov?.index?.indexing;
  if (!ix) return;
  $('#btn-reindex').title = ix.lastAt
    ? tf`Cập nhật lịch sử mọi tài khoản · Lần cuối ${fmtTime(ix.lastAt)}`
    : tr('Cập nhật lịch sử mọi tài khoản');
  if (!$('#btn-reindex').disabled) $('#index-status').textContent = ix.running ? tr('Đang cập nhật lịch sử…') : '';
}

/* ---------------- sidebar ---------------- */

function markCurrentChat(id) {
  for (const root of [$('#chat-list'), $('#project-list')]) {
    for (const item of root.querySelectorAll('.item[data-focus-key^="c:"]')) {
      const active = item.dataset.focusKey === `c:${id}`;
      if (active === item.classList.contains('active')) continue;
      item.classList.toggle('active', active);
      if (active) item.setAttribute('aria-current', 'true');
      else item.removeAttribute('aria-current');
    }
  }
}

function renderChatList() {
  const list = $('#chat-list');
  keepFocus(list, () => drawChatList(list), () => list.querySelector('.item') ?? $('#btn-new'));
}

function drawChatList(list) {
  list.replaceChildren();
  if (!S.chats.length) {
    list.append(emptyState('li', '', tr('Chưa có cuộc chat nào.'), [[tr('Chat mới') + '…', () => newChat(), true], [tr('Mở phiên cũ trong Lịch sử'), () => { switchTab('history'); $('#history-q').focus(); }]]));
    return;
  }
  for (const c of S.chats) {
    const prov = providerOf(c.current);
    list.append(h('li', {
      class: `item${S.chat?.id === c.id ? ' active' : ''}`,
      tabindex: 0, 'data-focus-key': `c:${c.id}`, 'aria-current': S.chat?.id === c.id ? 'true' : null,
      onclick: () => guard(() => openChat(c.id)),
      onkeydown: (e) => { if (e.key === 'Enter') guard(() => openChat(c.id)); },
    },
    h('span', { class: 'item-title' }, runMark(c) ?? h('i', { class: `dot ${prov ?? ''}` }), branchMark(c), c.title || tr('Chat chưa đặt tên'),
      c.running ? null : itemAction(tr('Xoá chat'), 'trash', () => removeChat(c.id, c.title))),
    h('span', { class: `item-sub${runText(c) ? ' live' : ''}` }, [runText(c), ago(c.updatedAt), c.cwd].filter(Boolean).join(' · '))));
  }
}

/* ---------------- trash ---------------- */

async function loadTrash() {
  const items = await api('trash');
  $('#trash-count').textContent = items.length ? `(${items.length})` : '';
  const list = $('#trash-list');
  list.replaceChildren();
  if (!items.length) { list.append(h('li', { class: 'hint' }, tr('Thùng rác trống.'))); return; }
  for (const t of items) {
    list.append(h('li', { class: 'item trash-item' },
      h('span', { class: 'item-title' }, t.title || tr('Chat chưa đặt tên'),
        h('button', { class: 'btn small', type: 'button', title: tr('Khôi phục chat này'), onclick: () => restoreFromTrash(t) }, tr('Khôi phục'))),
      h('span', { class: 'item-sub' }, tf`xoá ${ago(t.deletedAt)} · ${t.messages} tin · ${t.cwd ?? ''}`)));
  }
}

async function restoreFromTrash(t) {
  await guard(async () => {
    const r = await api('trash/restore', { method: 'POST', body: { key: t.key } });
    toast(tf`Đã khôi phục "${t.title || r.chat.id}"`);
    await loadChats();
    await loadTrash();
    await refreshProjects();
    await openChat(r.chat.id);
  });
}

let historyTimer = null;
let historySeq = 0;
async function searchHistory() {
  const q = $('#history-q').value.trim();
  const provider = $('#history-provider').value;
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (provider) params.set('provider', provider);
  const seq = ++historySeq; // typing fast: only the newest answer may draw
  const list = $('#history-list');
  const meta = $('#history-meta');
  list.setAttribute('aria-busy', 'true');
  meta.textContent = q ? tf`Đang tìm "${q}"…` : tr('Đang tải…');
  let data;
  try {
    data = await api(`history?${params}`);
  } catch (error) {
    if (seq !== historySeq) return;
    list.removeAttribute('aria-busy');
    meta.textContent = '';
    list.replaceChildren(emptyState('li', 'error', tf`Không tải được lịch sử: ${error.message}`, [[tr('Thử lại'), searchHistory, true]]));
    return;
  }
  if (seq !== historySeq) return;
  list.removeAttribute('aria-busy');
  const clearFilters = () => { $('#history-q').value = ''; $('#history-provider').value = ''; searchHistory(); $('#history-q').focus(); };
  keepFocus(list, () => {
  list.replaceChildren();
  if (!data.indexed) {
    meta.textContent = tr('Chưa có chỉ mục lịch sử.');
    list.append(emptyState('li', '', tr('Nạp phiên Claude/Codex/Gemini, ZCode, Antigravity, VS Code, Cursor của mọi tài khoản để tìm và mở lại (tương đương "acm index").'),
      [[tr('Nạp lịch sử'), async () => { await reindex(); searchHistory(); }, true]]));
    return;
  }
  const total = (S.ov?.index?.stats ?? []).reduce((a, s) => a + s.sessions, 0);
  meta.textContent = q ? tf`${data.rows.length} kết quả` : tf`Gần đây · ${total.toLocaleString(locale())} phiên đã nạp`;
  if (!data.rows.length) {
    list.append(emptyState('li', '', q || provider ? tr('Không có phiên nào khớp.') : tr('Chưa có phiên nào.'),
      [q || provider ? [tr('Xoá bộ lọc'), clearFilters, true] : null, [tr('Cập nhật lịch sử'), async () => { await reindex(); searchHistory(); }]]));
    return;
  }
  for (const r of data.rows) {
    const snip = r.snip ? esc(r.snip).replace('\u0001', '<mark>').replace('\u0002', '</mark>') : null;
    list.append(h('li', {
      class: 'item',
      tabindex: 0, 'data-focus-key': `h:${r.id}`,
      title: tr('Mở phiên này thành chat để tiếp tục'),
      onclick: () => importSession(r.id),
      onkeydown: (e) => { if (e.key === 'Enter') importSession(r.id); },
    },
    h('span', { class: 'item-title' }, h('i', { class: `dot ${r.provider}` }), r.title || r.id.slice(0, 8)),
    snip ? h('span', { class: 'item-snip', html: snip }) : null,
    h('span', { class: 'item-sub mono' }, `${r.id.slice(0, 8)} · ${fmtTime(r.ts ?? r.last_ts)}${r.n_msgs ? ` · ${r.n_msgs} ${tr('tin')}` : ''} · ${r.cwd ?? ''}`)));
  }
  });
}

const imports = new Map();
async function importSession(id) {
  const seq = beginOpen();
  await guard(async () => {
    // A POST may already have created a chat. Share it across repeated clicks.
    if (!imports.has(id)) {
      imports.set(id, api('import', { method: 'POST', body: { id } }).finally(() => imports.delete(id)));
    }
    let r;
    try {
      r = await imports.get(id);
    } catch (error) {
      finishOpen(seq);
      if (seq === openSeq) throw error;
      return;
    }
    if (seq !== openSeq) return;
    toast(r.existing ? tr('Phiên này đã có chat ACVX, mở chat đó') : tf`Đã nạp ${r.messages} tin nhắn thành chat ACVX`);
    await openChat(r.chat.id, seq);
    await loadChats();
    if (S.tab === 'projects') await refreshProjects();
  });
}

function switchTab(tab) {
  const previous = tab !== S.tab && unusedChat();
  if (previous) guard(() => discardUnusedChat(previous));
  S.tab = tab;
  for (const t of document.querySelectorAll('.tab')) {
    const on = t.dataset.tab === tab;
    t.classList.toggle('active', on);
    t.setAttribute('aria-selected', String(on));
  }
  $('#pane-projects').hidden = tab !== 'projects';
  $('#pane-chats').hidden = tab !== 'chats';
  $('#pane-history').hidden = tab !== 'history';
  if (tab === 'history' && !$('#history-list').children.length) searchHistory();
}

/* ---------------- chat header ---------------- */

function baton(name, provider, extra = []) {
  return h('span', { class: `baton ${provider ?? ''}` }, h('i', { class: `dot ${provider ?? ''}` }), name, ...extra);
}

/** Current state of the open chat, shown first in its header: running / interrupted / ready / blocked. */
function chatStatusEl(chat) {
  const running = S.streaming || Boolean(chat.running);
  const [cls, label, tip] = running ? ['run', tr('Đang chạy'), tr('Agent đang làm lượt này. Esc hoặc nút Dừng để ngắt; tin gửi thêm sẽ vào hàng chờ.')]
    : chat.interrupted?.text ? ['warn', tr('Bị ngắt'), tf`Lượt gửi lúc ${fmtTime(chat.interrupted.at)} chưa xong`]
      : chat.next || chat.team?.effective === 'always' ? ['ok', tr('Sẵn sàng'), tr('Gửi tin để bắt đầu lượt mới')] : ['bad', tr('Chưa gửi được'), tr('Không có tài khoản khả dụng')];
  $('#chat-next').dataset.state = cls;
  return h('span', { class: `state ${cls === 'run' ? 'ok' : cls} chat-status`, role: 'status', title: tip },
    running ? h('i', { class: 'pulse', 'aria-hidden': 'true' }) : null, label);
}

function renderChatHead() {
  const chat = S.chat;
  flows.render();
  renderTurnBar();
  renderPerm();
  renderAgentBtn();
  if (S.browsers) renderBrowserBtn(); else loadBrowsers().then(renderBrowserBtn);
  $('#chat-head').hidden = !chat;
  if (!chat) return;
  $('#chat-delete').disabled = Boolean(chat.running || S.streams?.has(chat.id));
  if (document.activeElement !== $('#chat-title')) $('#chat-title').value = chat.title ?? '';
  $('#chat-cwd').textContent = chat.cwd;
  $('#chat-cwd').title = chat.cwd;
  const next = $('#chat-next');
  next.replaceChildren();
  // team chats list every role: that row goes under the title instead of squeezing it
  next.classList.toggle('team-roles', chat.team?.effective === 'always');
  next.append(chatStatusEl(chat));
  if (chat.team?.effective === 'auto') {
    // the next message may run as one agent or as a team: show both
    next.append(h('span', { class: 'chip', title: tr('Agent lập kế hoạch xem trước: việc nhỏ thì một agent làm, việc lớn thì cả nhóm. Gõ /team hoặc /solo ở đầu tin để tự chọn.') }, tr('Nhóm: tự quyết')));
  }
  if (chat.team?.effective === 'always') {
    const names = { auto: tr('tự chọn') };
    next.append(h('span', { class: 'hint' }, tr('Nhóm agent')),
      ...chat.team.roles.map((r) => h('span', { class: 'chip', title: r.instructions || r.label }, `${r.label}: ${names[r.agent] ?? r.agent}`)));
  } else if (chat.next) {
    next.append(
      h('span', { class: 'hint' }, chat.pinned ? tr('Đã chọn') : tr('Lượt tới')),
      baton(chat.next.name, chat.next.provider),
    );
  } else {
    next.append(h('span', { class: 'state bad' }, chat.recovery ? tf`Hết quota · sớm nhất ${chat.recovery.profile} lúc ${fmtTime(chat.recovery.at)}` : tr('Không có tài khoản khả dụng')),
      h('button', { class: 'btn small', type: 'button', title: tr('Xem quota, bật hoặc thêm tài khoản'), onclick: () => openSettings('accounts') }, tr('Quản lý tài khoản')));
  }
  // a turn cut off because acm stopped mid-turn (not resumed by itself): offer to go on with it
  if (chat.interrupted?.text && !chat.running && !S.streaming) {
    if (chat.interrupted.ask) next.append(h('span', { class: 'hint' }, `${chat.interrupted.ask === 'team' ? tr('Lượt nhóm sẽ chạy lại từ đầu, nên ACVX chờ bạn') : tr('Có bước chưa rõ đã xong hay chưa, nên ACVX chờ bạn')}${chat.interrupted.steps?.length ? `: ${chat.interrupted.steps.join(', ')}` : ''}`));
    next.append(h('button', {
      class: 'btn small primary', type: 'button', title: tf`Lượt gửi lúc ${fmtTime(chat.interrupted.at)} bị ngắt vì ACVX đã tắt`,
      onclick: async (e) => {
        e.currentTarget.disabled = true; // one resume per click
        await guard(() => api(`chats/${encodeURIComponent(chat.id)}/resume`, { method: 'POST', body: {} }));
        const d = await api(`chats/${encodeURIComponent(chat.id)}`).catch(() => null);
        if (d && S.chat?.id === chat.id) { S.chat = d.chat; renderChatHead(); if (d.chat.running) attachTurn(chat.id); }
      },
    }, tr('Tiếp tục lượt bị ngắt')));
  }
}

/* ---------------- messages ---------------- */

const LIMIT = 120;
const OLDER = 200; // more of them each time you ask

const follow = followBottom($('#messages'), nearBottom, () => {
  const box = $('#messages');
  const card = approvals.here();
  return card ? box.scrollTop + card.getBoundingClientRect().top - box.getBoundingClientRect().top : null;
});
const approvals = approvalKeys({ doc: document, input: $('#input'), box: $('#messages'), following: follow.following, jump: $('#to-bottom'), moving: follow.acts });
function renderMessages() {
  renderTranscript();
  // a turn running in this chat: show what it has streamed so far
  const st = S.streams?.get(S.chat?.id);
  if (st?.nodes.length) {
    const box = $('#messages');
    box.querySelector('.empty')?.remove();
    box.append(...st.nodes);
    follow.toEnd();
  }
  approvals.sync();
}
/** Older messages go above what you read, which stays where it is. */
function showOlder() {
  const box = $('#messages');
  const was = [...box.querySelectorAll(':scope > .msg')];
  const y = was[0]?.getBoundingClientRect().top ?? 0;
  S.older += OLDER;
  box.classList.add('measuring'); // laid out in full once: what is out of sight otherwise only has a guessed height
  renderMessages();
  const now = [...box.querySelectorAll(':scope > .msg')];
  const first = now[now.length - was.length];
  let at;
  const hold = () => { if (first?.isConnected) { const off = first.getBoundingClientRect().top - y; if (Math.abs(off) >= 1) box.scrollTop += off; } at = box.scrollTop; follow.sync(); };
  hold();
  // the heights are remembered by now; WebKit may still go back to a guess for some, so look again for a few frames
  let frames = 8;
  const settle = () => { if (Math.abs(box.scrollTop - at) < 1) hold(); else frames = 0; if (frames-- > 0) requestAnimationFrame(settle); };
  requestAnimationFrame(() => requestAnimationFrame(() => { box.classList.remove('measuring'); settle(); }));
  const go = box.querySelector(':scope > .more') ?? first;
  if (go && !go.matches('button')) go.tabIndex = -1;
  go?.focus({ preventScroll: true });
}
/** Said to a screen reader, once: the page itself changes far too often while an agent writes. */
function say(text) {
  const el = $('#said');
  el.textContent = '';
  setTimeout(() => { el.textContent = String(text).slice(0, 300); }, 50);
}
/** What an agent that takes over was given of the chat: one line, opened for the rest. */
function contextLine(x, profile) {
  const li = (t) => h('li', {}, t);
  return h('details', { class: 'relay info' }, h('summary', {}, tf`Ngữ cảnh đã chuyển cho ${profile ?? 'agent'}`, x.missing ? ` · ${tf`thiếu chỗ cho ${x.missing} ràng buộc`}` : ''),
    h('ul', {}, li(tf`Kèm ${x.given} tin gần nhất, khoảng ${Number(x.tokens).toLocaleString()} token (ước tính)`),
      x.omitted || x.cut ? li(tf`Lược ${x.omitted} tin cũ hơn, agent vẫn mở được toàn văn`) : null,
      x.limits ? li(tf`Giữ ${x.limits} ràng buộc của bạn`) : null),
    h('button', { type: 'button', class: 'linkish', onclick: () => openHandoff(S.chat.id) }, tr('Ràng buộc khi bàn giao…')));
}
function renderTranscript() {
  syncComposer();
  let box = $('#messages');
  box.replaceChildren();
  if (!S.chat) {
    box.append(h('div', { class: 'empty' }, h('h3', {}, tr('Chưa mở chat nào')),
      h('p', {}, tr('Chọn một thư mục trong tab Dự án để mở chat hoặc phiên cũ của mọi tài khoản, hoặc tạo chat mới.')),
      h('div', { class: 'empty-actions' },
        h('button', { type: 'button', class: 'btn primary', onclick: () => newChat() }, tr('Chat mới') + '…'),
        h('button', { type: 'button', class: 'btn', onclick: () => { switchTab('history'); $('#history-q').focus(); } }, tr('Tìm trong lịch sử')))));
    return;
  }
  const all = S.transcript;
  if (!all.length) {
    box.append(h('div', { class: 'empty' },
      h('h3', {}, tr('Bắt đầu cuộc trò chuyện')),
      h('p', {}, tr('ACVX gửi tới tài khoản đang sẵn sàng, tự chuyển sang tài khoản hoặc nền tảng khác khi hết quota và mang theo toàn bộ ngữ cảnh.')),
      h('p', { class: 'hint' }, tr('Gõ / để xem lệnh, @ để chèn tệp, kéo thả hoặc dán ảnh/tệp vào ô soạn tin.')),
      h('div', { class: 'empty-actions' },
        h('button', { type: 'button', class: 'btn', onclick: () => { const i = $('#input'); i.focus(); if (!i.value) { i.value = '/'; i.dispatchEvent(new Event('input', { bubbles: true })); } } }, tr('Xem lệnh /')),
        h('button', { type: 'button', class: 'btn', onclick: () => $('#input').focus() }, tr('Soạn tin')))));
    return;
  }
  const start = Math.max(0, all.length - LIMIT - S.older);
  if (start > 0) {
    box.append(h('button', { class: 'btn small more', onclick: showOlder }, tf`Hiện thêm ${Math.min(OLDER, start)} tin cũ hơn`, start > OLDER ? h('span', { class: 'hint' }, tf`còn ${start}`) : null));
  }
  let lastAgent = null;
  let importedShown = false;
  let prevSrc = null;
  const cps = new Map();
  for (const cp of S.chat.checkpoints ?? []) cps.set(cp.idx, [...(cps.get(cp.idx) ?? []), cp]);
  const out = box;
  box = document.createDocumentFragment(); // build off-DOM, attach once
  for (let at = start; at < all.length; at++) {
    const e = all[at];
    const src = e.imported ? 'imported' : e.external ? 'external' : 'acm';
    if (src === 'external' && prevSrc !== 'external') {
      box.append(h('div', { class: 'relay info' }, tf`Chat tiếp ngoài ACVX, trong ${appName(e.provider)} (tự đồng bộ)`));
      importedShown = true;
    }
    prevSrc = src;
    if (e.imported && !importedShown) {
      importedShown = true;
      box.append(h('div', { class: 'relay info' }, tf`Lịch sử nạp từ phiên ${e.provider}`));
    }
    if (src === 'acm' && importedShown && lastAgent === 'imported') {
      box.append(h('div', { class: 'relay info' }, tr('Tiếp tục trong ACVX')));
    }
    if (e.role === 'assistant' && src === 'acm' && lastAgent && lastAgent !== 'imported' && e.profile && lastAgent !== e.profile) {
      box.append(h('div', { class: 'relay info' }, tf`chuyển ${lastAgent} → ${e.profile}`));
    }
    if (e.role === 'browser') { box.append(browserLogEl(e)); continue; }
    const next = all[at + 1];
    if (e.handoff) box.append(contextLine(e.handoff, e.profile));
    if (e.lessons?.length) box.append(h('details', { class: 'relay info' }, h('summary', {}, tf`Đã nhắc agent ${e.lessons.length} điều học từ chat của bạn`), h('ul', {}, e.lessons.map((t) => h('li', {}, t)))));
    if (e.memory?.length) box.append(h('details', { class: 'relay info' }, h('summary', {}, tf`Đã gửi agent ${e.memory.length} điều trong bộ nhớ của bạn`), h('ul', {}, e.memory.map((t) => h('li', {}, t)))));
    box.append(messageEl(e, { last: at === all.length - 1, reply: next?.role === 'user' ? next : null, todosOpen: leftOpen(all, at), at }));
    for (const cp of cps.get(at) ?? []) box.append(checkpointCard(cp));
    if (e.role === 'assistant') lastAgent = src === 'acm' ? e.profile : 'imported';
  }
  out.append(box);
  box = out;
  if (S.chat.external && !S.streams.has(S.chat.id)) {
    // the linked Claude/Codex session is being written by its own app: say so, it is not idle
    const prov = S.chat.external.provider;
    box.append(h('div', { class: `msg assistant ${prov}` },
      h('div', { class: 'activity', role: 'status' }, h('span', { class: 'act-spin' }, icon('sparkle', { size: 15 })),
        h('span', { class: 'act-label' }, tf`Đang chạy trong ${appName(prov)} (ngoài ACVX)`),
        h('span', { class: 'act-time' }, tf`cập nhật ${ago(S.chat.external.at)}`))));
  }
  follow.toEnd();
}

/* Steps you did yourself in the browser pane (saved by the server, typed text never kept). */
const BSTEP = {
  navigate: ['globe', (s) => tf`Mở ${s.url || tr('trang')}`], newtab: ['plus', (s) => (s.url && s.url !== 'about:blank' ? tf`Tab mới ${s.url}` : tr('Mở tab mới'))],
  click: ['hand', (s) => tf`Bấm${s.count > 1 ? tr(' đúp') : ''} vào trang${s.title ? ` "${s.title}"` : ''}`], type: ['pencil', (s) => tf`Gõ ${s.n} ký tự`],
  key: ['wrench', (s) => tf`Nhấn ${[...(s.mods ?? []), s.key].join('+')}`], scroll: ['arrowDown', (s) => tf`Cuộn trang${s.title ? ` "${s.title}"` : ''}`],
  back: ['arrowLeft', () => tr('Lùi trang')], forward: ['arrowRight', () => tr('Tiến trang')], reload: ['refresh', () => tr('Tải lại trang')],
  close: ['x', () => tr('Đóng một tab')], activate: ['globe', (s) => tf`Chuyển sang tab${s.title ? ` "${s.title}"` : ''}`],
};
function browserLogEl(e) {
  const steps = Array.isArray(e.steps) ? e.steps : [];
  const rows = h('div', { class: 'tool-rows' }, steps.map((s) => {
    const [ic, fn] = BSTEP[s.a] ?? ['globe', () => s.a];
    return h('div', { class: 'tool-row' }, icon(ic, { size: 14 }), h('span', { class: 'tool-detail' }, fn(s)));
  }));
  const el = h('details', { class: 'blog' },
    h('summary', {}, icon('globe', { size: 14 }), h('span', {}, tf`Bạn thao tác ${e.browser ?? tr('trình duyệt')} · ${steps.length} bước`), h('span', { class: 'blog-time' }, fmtTime(e.ts))),
    rows);
  return el;
}

/* ---------------- permission modes (per chat, like the Claude app) ---------------- */

const permissionOptions = () => [
  { id: 'ask', icon: 'hand', label: tr('Hỏi trước'), desc: tr('Hỏi bạn trước khi sửa file hoặc chạy lệnh') },
  { id: 'edits', icon: 'pencil', label: tr('Tự sửa file'), desc: tr('Sửa file không cần hỏi, hỏi trước khi chạy lệnh') },
  { id: 'plan', icon: 'map', label: tr('Lên kế hoạch'), desc: tr('Đọc và lên kế hoạch. Mức chặn tuỳ từng agent') },
  { id: 'full', icon: 'zap', label: tr('Toàn quyền'), desc: tr('Làm mọi thứ không hỏi. Chỉ dùng khi bạn tin việc đang làm') },
];
const flows = initFlows({ box: $('#flow'), perms: permissionOptions, openSettings: (tab) => openSettings(tab), editCheck: (cwd) => editProjectCheck(cwd, renderMessages),
  async follow(chatId) { // a step was started by the server: show it like any turn
    const d = await api(`chats/${encodeURIComponent(chatId)}`);
    if (S.chat?.id !== chatId || S.streaming) return;
    S.chat = d.chat;
    S.transcript = d.transcript;
    renderMessages();
    renderChatHead();
    if (d.chat.running) attachTurn(chatId);
  } });
const permOf = (chat) => permissionOptions().find((p) => p.id === chat?.permission) ?? permissionOptions()[1]; // account default: edit files freely

/** What really holds an agent back (codes from permissionGuarantees in config.mjs): [badge, text]. */
const guarantees = () => {
  const asks = ['ok', tr('Hỏi bạn')];
  const box = ['ok', tr('Sandbox chặn')];
  const refuses = ['mid', tr('Tự từ chối')];
  const rules = ['mid', tr('Theo quy tắc của CLI')];
  const open = ['bad', tr('Không chắc chắn')];
  return {
    ask: [asks, tr('Hỏi bạn trước khi sửa file hoặc chạy lệnh')],
    'ask-commands': [asks, tr('Sửa file không cần hỏi, hỏi trước khi chạy lệnh')],
    'ask-sandbox': [asks, tr('Hỏi trước khi sửa file và chạy lệnh, trừ lệnh đọc mà Codex coi là vô hại.')],
    'sandbox-ask': [box, tr('Tự sửa file và chạy lệnh trong sandbox, hỏi bạn khi cần ra ngoài.')],
    sandbox: [box, tr('Không hỏi: tự sửa file và chạy lệnh. Sandbox chặn ghi ra ngoài thư mục dự án và thư mục tạm.')],
    'sandbox-read': [box, tr('Sandbox chặn ghi file, kể cả từ lệnh.')],
    'rules-ask': [rules, tr('Claude không sửa file theo quy tắc của nó, lệnh cần quyền thì hỏi bạn. Không có sandbox.')],
    rules: [rules, tr('CLI từ chối công cụ làm thay đổi. Không có sandbox.')],
    'as-edits': [refuses, tr('Không hỏi được và không có chế độ này: chạy như "Tự sửa file".')],
    'refuse-commands': [refuses, tr('Tự sửa file. Không hỏi được: lệnh cần quyền bị từ chối.')],
    'refuse-all': [refuses, tr('Không hỏi được: sửa file và chạy lệnh bị từ chối.')],
    'plan-open': [open, tr('CLI từ chối công cụ sửa file khi lập kế hoạch, nhưng tự cho qua bước duyệt kế hoạch.')],
    none: [['bad', tr('Không chặn')], tr('Làm mọi thứ không hỏi. Chỉ dùng khi bạn tin việc đang làm')],
  };
};
/** [badge, text] of a permission mode for one platform; null when the platform is not known yet. */
const guaranteeOf = (provider, mode) => guarantees()[S.ov?.providers?.[provider]?.guarantees?.[mode]] ?? null;

function renderPerm() {
  const btn = $('#perm-btn');
  const p = permOf(S.chat);
  btn.hidden = !S.chat;
  btn.className = `perm-btn perm-${p.id}`;
  btn.replaceChildren(icon(p.icon, { size: 13 }), h('span', {}, p.label), icon('chevronDown', { size: 12 }));
  btn.setAttribute('aria-label', tf`Chế độ quyền: ${p.label}. Bấm để đổi`);
}

async function setPerm(id) {
  if (!S.chat) return;
  await guard(async () => {
    const r = await api(`chats/${encodeURIComponent(S.chat.id)}`, { method: 'PATCH', body: { permission: id } });
    S.chat = r.chat;
    renderPerm();
    const { provider } = S.chat.next ?? {};
    const g = guaranteeOf(provider, id);
    toast(tf`Chế độ quyền: ${permOf(S.chat).label}${g ? ` (${S.ov.providers[provider].label}: ${g[0][1]})` : ''}`);
  });
}

function openPermMenu() {
  const menu = $('#perm-menu');
  const cur = permOf(S.chat).id;
  const { provider } = S.chat?.next ?? {}; // the agent that answers next: what the mode means for it
  const about = (p) => guaranteeOf(provider, p.id)?.[1] ?? p.desc;
  menu.replaceChildren(...(guaranteeOf(provider, 'ask') ? [h('div', { class: 'perm-for hint' }, tf`Với ${S.ov.providers[provider].label}`)] : []), ...permissionOptions().map((p) => h('button', {
    type: 'button', role: 'menuitemradio', class: `perm-item${p.id === cur ? ' on' : ''}`, 'aria-checked': String(p.id === cur),
    onclick: () => { closePermMenu(); setPerm(p.id); },
  }, icon(p.icon, { size: 15 }), h('span', { class: 'perm-text' }, h('span', { class: 'perm-label' }, p.label), h('span', { class: 'perm-desc' }, about(p))),
  p.id === cur ? icon('check', { size: 14 }) : null)));
  if (S.chat?.allowRules?.length) {
    menu.append(h('div', { class: 'perm-rules' }, h('span', { class: 'hint' }, tf`Luôn cho phép trong chat này: ${S.chat.allowRules.map((r) => (r === 'mcp:acm_browser' ? tr('trình duyệt') : r.replace(/^mcp:/, 'MCP ').replace(':', ' '))).join(', ')}`),
      h('button', { type: 'button', class: 'btn ghost small', onclick: async () => {
        closePermMenu();
        await guard(async () => { const r = await api(`chats/${encodeURIComponent(S.chat.id)}`, { method: 'PATCH', body: { allowRules: [] } }); S.chat = r.chat; toast(tr('Đã xoá các quyền "luôn cho phép"')); });
      } }, tr('Xoá'))));
  }
  menu.hidden = false;
  $('#perm-btn').setAttribute('aria-expanded', 'true');
  menu.querySelector('.perm-item.on')?.focus();
}
function closePermMenu() {
  $('#perm-menu').hidden = true;
  $('#perm-btn').setAttribute('aria-expanded', 'false');
}

/* Approval card: an agent wants to run a command / edit a file and this chat's mode asks first.
 * `on`: who moves the focus once it is answered, this chat or the board (board.js). */
function approvalCard(ev, profile, chatId = S.chat?.id, on = approvals) {
  const t = toolIcon(ev.tool);
  const ruleName = ev.rule?.startsWith('mcp:') ? tf`mọi công cụ ${ev.rule.slice(4).replace(/^acm_browser$/, tr('trình duyệt'))}` : ev.rule?.includes(':') ? ev.rule.split(':')[1] : t.label;
  const status = h('span', { class: 'appr-status' });
  const buttons = h('div', { class: 'appr-actions' });
  const card = h('div', { class: 'appr-card waiting', role: 'group', tabindex: '-1', 'aria-keyshortcuts': 'Alt+A', 'aria-label': tf`${profile ?? 'Agent'} xin quyền ${t.label}`, onkeydown: on.onKey },
    h('div', { class: 'appr-head' }, icon('shield', { size: 14 }), h('span', {}, tf`${profile ?? 'Agent'} xin quyền `, h('strong', {}, t.label)), status),
    ev.outside ? h('div', { class: 'appr-outside' }, tr('Chạy ngoài sandbox: có thể đụng tới mọi thứ trên máy này mà bạn đụng tới được.')) : null,
    ev.unsure ? h('div', { class: 'hint' }, tr('Codex có thể chạy lệnh này ngoài sandbox mà không nói rõ.')) : null,
    ev.ends ? h('div', { class: 'hint' }, tr('Nếu bạn từ chối, Codex sẽ dừng cả lượt này.')) : null,
    ev.files ? h('div', { class: 'appr-files' }, ...stepBody(ev, { asking: true })) : h('pre', { class: 'appr-detail' }, ev.detail),
    ev.where ? h('div', { class: 'hint' }, tf`Trong thư mục ${ev.where}`) : null,
    ev.reason ? h('div', { class: 'hint' }, tf`Agent nêu lý do: ${ev.reason}`) : null,
    buttons);
  let mine = false;
  const answer = async (allow, always = false) => {
    const pressed = document.activeElement;
    mine = true;
    for (const b of buttons.querySelectorAll('button')) b.disabled = true;
    try {
      await api(`chats/${encodeURIComponent(chatId)}/approval`, { method: 'POST', body: { id: ev.id, allow, always } });
      on.answered?.(allow);
    } catch (e) {
      toast(e.message, true);
      mine = false;
      for (const b of buttons.querySelectorAll('button')) b.disabled = false;
      if (buttons.contains(pressed)) pressed.focus({ preventScroll: true });
    }
  };
  buttons.append(
    h('button', { class: 'btn primary small', type: 'button', onclick: () => answer(true) }, tr('Cho phép')),
    ev.rule === null ? '' : h('button', { class: 'btn small', type: 'button', onclick: () => answer(true, true), title: tf`Không hỏi lại ${ruleName} trong chat này` }, tf`Luôn cho phép ${ruleName}`),
    h('button', { class: 'btn ghost small', type: 'button', onclick: () => answer(false) }, tr('Từ chối')),
    h('span', { class: 'appr-keys hint' }, h('kbd', {}, 'Alt+A'), ' ', h('kbd', {}, 'Tab'), ' ', h('kbd', {}, 'Enter')));
  card.settle = (allow) => {
    const focused = mine || buttons.contains(document.activeElement) || card === document.activeElement;
    card.classList.remove('waiting');
    card.classList.add(allow ? 'allowed' : 'denied');
    status.textContent = allow ? tr('Đã cho phép') : tr('Đã từ chối');
    buttons.replaceWith();
    if (card === document.activeElement) card.blur();
    on.settled(focused);
  };
  return card;
}

/* A saved approval: what was asked and what you answered (no buttons). */
function approvalRecord(f, profile) {
  const t = toolIcon(f.tool);
  const status = f.auto ? tr('Tự cho phép (đã chọn luôn cho phép)') : f.allow ? (f.always ? tr('Đã cho phép · luôn cho phép') : tr('Đã cho phép')) : f.note ? tf`Từ chối: ${f.note}` : tr('Đã từ chối');
  return h('div', { class: `appr-card ${f.allow ? 'allowed' : 'denied'}${f.auto ? ' auto' : ''}`, role: 'group', 'aria-label': `${t.label}: ${status}` },
    h('div', { class: 'appr-head' }, icon('shield', { size: 14 }), h('span', {}, tf`${profile ?? 'Agent'} xin quyền `, h('strong', {}, t.label)), h('span', { class: 'appr-status' }, status)),
    f.outside ? h('div', { class: 'hint' }, tr('Ngoài sandbox')) : null,
    f.detail ? h('pre', { class: 'appr-detail' }, f.detail) : null);
}

function messageEl(e, { last = false, reply = null, todosOpen = false, at = null } = {}) {
  if (e.role === 'user') {
    // like the Claude app: branch from here, send it again, edit it, copy it. A saved message only (`at`)
    const act = (label, name, fn) => h('button', { class: 'btn ghost icon msg-act', type: 'button', title: label, 'aria-label': label, onclick: fn }, icon(name, { size: 14 }));
    const el = h('div', { class: 'msg user' },
      attachmentsEl(e.attachments),
      h('div', { class: 'msg-body' }, e.text),
      h('div', { class: 'msg-actions' }, h('span', { class: 'msg-time' }, fmtTime(e.ts)),
        at === null || !e.ts ? null : act(tr('Rẽ nhánh từ đây'), 'branch', () => branchFrom(at, e, 'fork')),
        at === null || !e.ts ? null : act(tr('Thử lại'), 'retry', () => branchFrom(at, e, 'retry')),
        at === null || !e.ts ? null : act(tr('Sửa'), 'pencil', () => editSent(el, at, e)),
        copyButton(() => e.text)));
    return el;
  }
  const prov = e.provider ?? providerOf(e.profile);
  if (prov === 'team') e = { ...e, text: teamReport(e.text), profile: serverText(e.profile) }; // written by ACVX in Vietnamese
  const parsed = extractAsk(e.text);
  const asks = [];
  let body;
  if (Array.isArray(e.flow) && e.flow.length) {
    // saved order of the turn: thinking, tool steps, text
    body = h('div', { class: 'msg-flow' });
    let group = null;
    for (const f of e.flow) {
      if (f.k === 'tool' || f.k === 'think') {
        if (!group) { group = toolGroup(); body.append(group.el); }
        if (f.k === 'tool') group.add(f); else group.think(thinkingBlock(f.text));
        continue;
      }
      group = null;
      if (f.k === 'todos') body.append(todoCard(f.todos, f.title, todosOpen));
      else if (f.k === 'approval') body.append(approvalRecord(f, e.profile));
      else if (f.k === 'ask') asks.push(...normQuestions(f.questions));
      else if (f.k === 'text') {
        const t = h('div', { class: 'msg-body', html: replyMarkdown(extractAsk(f.text).clean) });
        enhanceCode(t);
        body.append(t);
      }
    }
    if (!e.flow.some((f) => f.k === 'text') && e.text) {
      const t = h('div', { class: 'msg-body', html: replyMarkdown(parsed.clean) });
      enhanceCode(t);
      body.append(t);
    }
  } else {
    body = h('div', { class: 'msg-body', html: replyMarkdown(parsed.clean) });
    enhanceCode(body);
  }
  if (parsed.questions) asks.push(...parsed.questions);
  if (asks.length) body.append(askCard(asks, { active: last && e.role === 'assistant', profile: e.profile, answered: answersFor(asks, reply) }));
  // a turn that did not finish: stopped by you, or cut off because ACVX was closed
  if (e.cut) body.append(h('div', { class: 'msg-cut', role: 'note' }, e.cut === 'stopped' ? tr('Đã dừng lượt này giữa chừng.') : e.cut === 'failed' ? tf`Lượt này bị lỗi: ${serverText(e.error) ?? ''}` : tf`Lượt này bị ngắt giữa chừng vì ACVX đã tắt${e.text ? tr(' (phần trên đọc lại từ phiên của agent)') : ''}.`));
  return h('div', { class: `msg assistant ${prov ?? ''}` },
    h('div', { class: 'msg-who' }, h('i', { class: dotOf({ provider: prov, kind: e.kind }) }), e.profile ?? appName(prov)),
    body,
    h('div', { class: 'msg-actions' }, copyButton(() => parsed.clean), h('span', { class: 'msg-time' }, `${fmtTime(e.ts)}${e.ms ? ` · ${fmtDuration(e.ms)}` : ''}`)));
}

/** Edit one of your sent messages in place; saving sends it in a branch (see branchFrom). */
function editSent(el, at, e) {
  if (el.querySelector('.msg-edit')) return;
  const body = el.querySelector('.msg-body');
  const box = h('textarea', { class: 'queue-edit', rows: Math.min(12, Math.max(2, e.text.split('\n').length)), 'aria-label': tr('Sửa tin') });
  box.value = e.text;
  const done = () => { form.remove(); body.hidden = false; };
  const save = () => { const t = box.value.trim(); if (!t) return toast(tr('Tin nhắn trống'), true); if (t === e.text.trim()) return done(); branchFrom(at, e, 'edit', t); };
  box.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') { ev.preventDefault(); done(); }
    else if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); save(); }
  });
  const form = h('div', { class: 'msg-edit' }, box, h('div', { class: 'queue-edit-row' },
    h('button', { class: 'btn small primary', type: 'button', onclick: save }, tr('Gửi')),
    h('button', { class: 'btn small ghost', type: 'button', onclick: done }, tr('Huỷ'))));
  body.hidden = true;
  body.after(form);
  box.focus();
  box.setSelectionRange(box.value.length, box.value.length);
}

/**
 * Rẽ nhánh / Thử lại / Sửa: a new chat with the messages before this one (Rẽ nhánh: and its reply).
 * The chat you were in stays as it was. Thử lại and Sửa then send the message (as edited) there; the
 * agent starts a new session and is given the earlier messages, whichever agent it is.
 */
async function branchFrom(at, e, how, text = e.text) {
  if (S.streaming) return toast(tr('Đợi lượt đang chạy xong'), true);
  const from = S.chat?.id;
  if (!from) return;
  await guard(async () => {
    const r = await api(`chats/${encodeURIComponent(from)}/branch`, { method: 'POST', body: { at, ts: e.ts, keep: how === 'fork' ? 'reply' : 'before' } });
    await openChat(r.chat.id);
    loadChats().catch(() => {});
    if (how === 'fork') { toast(tr('Đã rẽ nhánh sang chat mới · chat cũ vẫn giữ nguyên')); return; }
    if (S.chat?.id !== r.chat.id) return;
    $('#input').value = text;
    S.pending.set(r.chat.id, (r.message.attachments ?? []).filter((a) => a?.id).map((a) => ({ ...a })));
    renderAttachments();
    await send();
  });
}

function fmtDuration(ms) {
  const s = Math.round(ms / 1000);
  return s < 60 ? tf`${s} giây` : tf`${Math.floor(s / 60)} phút ${s % 60} giây`;
}

function thinkingBlock(text) {
  const body = h('div', { class: 'think-body', html: markdown(text) });
  return h('details', { class: 'think' }, h('summary', {}, icon('chevronRight', { size: 12 }), h('span', {}, tr('Suy nghĩ'))), body);
}

/* ---------------- attachments (paperclip, paste, drag and drop) ---------------- */

/*
 * Files go to the server as soon as you add them (one request per file, raw bytes), so sending
 * only names them. They wait per chat: switching chats keeps each chat's own list.
 */
S.pending = new Map(); // chat id -> [{ key, name, size, image, id?, error?, url? }]
const pendingOf = (chatId = S.chat?.id) => S.pending.get(chatId) ?? [];
const fmtSize = (n) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function attachUrl(chat, id) {
  return chat?.attachBase ? `${chat.attachBase}${encodeURIComponent(id)}` : null;
}

function renderAttachments() {
  const box = $('#attach-list');
  const list = pendingOf();
  box.hidden = !list.length;
  const progress = (a) => (a.folder && a.files ? tf`đang tải ${a.done ?? 0}/${a.files}` : a.folder ? tr('đang đọc…') : tr('đang tải…'));
  box.replaceChildren(...list.map((a) => h('span', { class: `attach-chip${a.error ? ' bad' : ''}${a.id ? '' : ' busy'}`, title: a.error ?? ((a.linked ? `${a.path}
${tr('Dùng thẳng bản gốc, không chép')}
` : '') + (a.folder ? tf`Thư mục ${a.name} · ${a.files ?? 0} tệp · ${fmtSize(a.size)}` : `${a.name} · ${fmtSize(a.size)}`)) },
    a.image && a.id ? h('img', { src: attachUrl(S.chat, a.id), alt: '' }) : icon(a.folder ? 'folder' : 'file', { size: 14 }),
    h('span', { class: 'attach-name' }, a.name),
    h('span', { class: 'attach-size' }, a.error ? tr('lỗi') : a.id ? (a.folder ? tf`${a.files} tệp · ${fmtSize(a.size)}` : fmtSize(a.size)) : progress(a)),
    h('button', { type: 'button', class: 'attach-x', 'aria-label': tf`Bỏ ${a.name}`, onclick: () => { S.pending.set(S.chat.id, pendingOf().filter((x) => x !== a)); renderAttachments(); syncSend(); } }, icon('x', { size: 12 })))));
}

// Like the Claude / Codex apps: no size limit (the server streams each file to disk), and a
// dropped folder is one attachment that keeps its tree.
const MAX_FOLDER_FILES = 5000;
const refresh = (chatId) => { if (S.chat?.id === chatId) { renderAttachments(); syncSend(); } };

async function addAttachments(files, folders = []) {
  if (!S.chat || (!files?.length && !folders.length)) return;
  const chatId = S.chat.id;
  const list = [...pendingOf(chatId)];
  for (const dir of folders) {
    if (list.length >= 10) { toast(tr('Tối đa 10 tệp mỗi tin nhắn'), true); break; }
    const a = { key: Math.random().toString(36).slice(2), name: dir.name, size: 0, image: false, folder: true, files: 0, done: 0 };
    list.push(a);
    // a drop entry, or { name, items } from the folder picker
    (dir.items ? uploadFolderItems(chatId, dir.name, dir.items, a) : uploadFolder(chatId, dir, a))
      .catch((e) => { a.error = e.message; toast(`${dir.name}: ${e.message}`, true); }).finally(() => refresh(chatId));
  }
  for (const file of [...(files ?? [])]) {
    if (list.length >= 10) { toast(tr('Tối đa 10 tệp mỗi tin nhắn'), true); break; }
    if (!file.size) { toast(tf`${file.name}: tệp trống`, true); continue; }
    const name = file.name && file.name !== 'image.png' ? file.name : `anh-dan-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}.${(file.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`;
    const a = { key: Math.random().toString(36).slice(2), name, size: file.size, image: /^image\/(png|jpe?g|gif|webp)$/.test(file.type) };
    list.push(a);
    fetch(`/api/chats/${encodeURIComponent(chatId)}/attachments`, {
      method: 'POST',
      headers: { 'x-acm-token': TOKEN, 'x-file-name': encodeURIComponent(name), 'content-type': 'application/octet-stream' },
      body: file,
    }).then(async (res) => {
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      Object.assign(a, { id: data.id, name: data.name, image: data.image });
    }).catch((e) => { a.error = e.message; toast(`${name}: ${e.message}`, true); })
      .finally(() => refresh(chatId));
  }
  S.pending.set(chatId, list);
  renderAttachments();
  syncSend();
}

/*
 * Desktop app: a dropped or picked file is sent to the app (WebView2), which answers with its real
 * path (src-tauri file_paths.rs); the chat then links the original instead of copying it, like the
 * Claude / Codex apps. In a browser, or an older app without the bridge, files are uploaded.
 */
const webview = window.chrome?.webview;
const canLink = typeof webview?.postMessageWithAdditionalObjects === 'function';
function nativePaths(files) {
  if (!canLink || !files.length) return Promise.resolve(null);
  return new Promise((done) => {
    const id = Math.random().toString(36).slice(2);
    const finish = (paths) => { clearTimeout(timer); webview.removeEventListener('message', onMessage); done(paths); };
    const onMessage = (e) => { if (e.data?.type === 'acvx-paths' && e.data.id === id) finish(Array.isArray(e.data.paths) ? e.data.paths : null); };
    const timer = setTimeout(() => finish(null), 3000);
    webview.addEventListener('message', onMessage);
    try { webview.postMessageWithAdditionalObjects(`acvx-paths:${id}`, files); } catch { finish(null); }
  });
}

/** Link paths of this computer to the open chat (no copy). False when that is not possible. */
async function linkPaths(paths) {
  if (!S.chat || !paths?.length) return false;
  const chatId = S.chat.id;
  const list = [...pendingOf(chatId)];
  const room = 10 - list.length;
  if (room <= 0) { toast(tr('Tối đa 10 tệp mỗi tin nhắn'), true); return true; }
  if (paths.length > room) toast(tr('Tối đa 10 tệp mỗi tin nhắn'), true);
  const { items } = await api(`chats/${encodeURIComponent(chatId)}/attachments/link`, { method: 'POST', body: { paths: paths.slice(0, room) } });
  for (const x of items) list.push({ key: Math.random().toString(36).slice(2), ...x });
  S.pending.set(chatId, list);
  refresh(chatId);
  return true;
}

/** Files picked or dropped: linked by path in the desktop app, uploaded otherwise. */
async function attachFiles(files, folders = []) {
  const all = [...files, ...folders.map((f) => f.file).filter(Boolean)];
  const paths = all.length === files.length + folders.length ? await nativePaths(all) : null;
  if (paths?.length === all.length) {
    try { if (await linkPaths(paths)) return; } catch (e) { toast(e.message, true); return; }
  }
  addAttachments(files, folders.map((f) => f.entry ?? f));
}

/** Every file under a dropped folder: [{ file, rel }] (rel uses "/"). */
async function readFolder(dir) {
  const out = [];
  const walk = async (d, prefix) => {
    const reader = d.createReader();
    for (;;) {
      const batch = await new Promise((ok, fail) => reader.readEntries(ok, fail)); // at most ~100 per call
      if (!batch.length) return;
      for (const e of batch) {
        if (out.length > MAX_FOLDER_FILES) return;
        if (e.isDirectory) await walk(e, `${prefix}${e.name}/`);
        else if (e.isFile) out.push({ file: await new Promise((ok, fail) => e.file(ok, fail)), rel: `${prefix}${e.name}` });
      }
    }
  };
  await walk(dir, '');
  return out;
}

async function uploadFolder(chatId, dir, a) {
  return uploadFolderItems(chatId, dir.name, await readFolder(dir), a);
}

async function uploadFolderItems(chatId, name, items, a) {
  if (!items.length) throw new Error(tr('thư mục trống'));
  if (items.length > MAX_FOLDER_FILES) throw new Error(tf`quá ${MAX_FOLDER_FILES} tệp, hãy kéo thư mục con cần dùng`);
  Object.assign(a, { files: items.length, size: items.reduce((n, x) => n + x.file.size, 0) });
  refresh(chatId);
  const { id } = await api(`chats/${encodeURIComponent(chatId)}/attachments/folder`, { method: 'POST', body: { name } });
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const { file, rel } = items[next++];
      const res = await fetch(`/api/chats/${encodeURIComponent(chatId)}/attachments`, {
        method: 'POST',
        headers: { 'x-acm-token': TOKEN, 'x-folder': encodeURIComponent(id), 'x-rel-path': encodeURIComponent(rel), 'content-type': 'application/octet-stream' },
        body: file,
      });
      if (!res.ok) throw new Error(`${rel}: ${(await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`}`);
      a.done++;
      refresh(chatId);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, items.length) }, worker));
  a.id = id;
}

/** Attachment chips under your message (pictures as small previews). */
function attachmentsEl(list, chat = S.chat) {
  if (!list?.length) return null;
  return h('div', { class: 'msg-files' }, list.map((a) => {
    if (a.folder) {
      return h('span', { class: 'attach-chip', title: tf`Thư mục ${a.name} · ${a.files ?? 0} tệp · ${fmtSize(a.size ?? 0)}` },
        icon('folder', { size: 14 }), h('span', { class: 'attach-name' }, a.name));
    }
    const url = attachUrl(chat, a.id);
    return h('a', { class: 'attach-chip', href: url ?? '#', target: '_blank', rel: 'noopener', title: `${a.name} · ${fmtSize(a.size ?? 0)}` },
      a.image && url ? h('img', { src: url, alt: a.name }) : icon('file', { size: 14 }),
      h('span', { class: 'attach-name' }, a.name));
  }));
}

/* ---------------- image zoom ---------------- */

// Pictures in chat open in place. The desktop window has no tabs, so target=_blank links to
// images did nothing there. Ctrl/Shift/middle click still follows the link in a browser.
function zoomImage(src, alt = '') {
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

document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const img = e.target.closest?.('a.md-img-link, a.attach-chip')?.querySelector('img');
  if (!img) return;
  e.preventDefault();
  zoomImage(img.currentSrc || img.src, img.alt);
});

function renderTurnBar() {
  const chat = S.chat;
  const existing = $('#turn-bar');
  if (!chat) { existing?.remove(); return; }
  const u = chatUsage(S.transcript);
  const ctx = chat.context;
  const pct = ctx?.window && Number.isFinite(ctx.used) ? (ctx.approx ? '≈' : '') + Math.min(100, Math.round(100 * ctx.used / ctx.window)) + '%' : '—';
  const budget = chat.overrides?.tokenBudget;
  const cp = chat.checkpoints?.at(-1);
  const signature = JSON.stringify([chat.id, chat.overrides?.saver, S.ov?.tokenSaver?.mode, u, pct, budget, cp?.id, cp?.undone, cp?.reverted]);
  if (existing?.dataset.signature === signature) return;
  const bar = h('div', { id: 'turn-bar', 'data-signature': signature },
    modePicker(chat.overrides?.saver ?? '', saver => saveChatSaver(chat.id, { saver: saver || null }), true),
    h('button', { type: 'button', onclick: () => openSettings('saver'), title: tokTitle(u),
      class: budget && u.total >= budget * .8 ? 'budget-alert' : '' },
      tr('Ngữ cảnh') + ' ' + pct + ' · ' + tok(u) + (budget ? ' / ' + tokNum(budget) : '') + ' token' +
      (u.cost !== null ? ' · ' + money(u.cost) : '') + (budget && u.total >= budget * .8 ? ' ⚠' : '')),
    h('button', { type: 'button', class: 'cp-stat', onclick: () => showChanges() },
      icon('code', { size: 14 }), tr('Xem thay đổi'),
      cp && !cp.undone ? [h('span', {}, cp.files + ' ' + tr('tệp')), h('b', { class: 'add' }, '+' + cp.add), h('b', { class: 'del' }, '−' + cp.del)] : null));
  if (existing) existing.replaceWith(bar); else $('#composer').append(bar);
}

function refreshChanges(chat) {
  S.chat = chat;
  chatCache.delete(chat.id);
  renderMessages();
  renderTurnBar();
  viewer?.refresh();
  if ($('#changes-panel')?.open) showChanges();
}

function showChanges() {
  const old = $('#changes-panel');
  old?.close();
  old?.remove();
  const chat = S.chat;
  const cps = [...(chat.checkpoints ?? [])].reverse();
  const content = h('div', { class: 'dialog-body' });
  const filter = h('select', { 'aria-label': tr('Xem thay đổi'), onchange: draw },
    h('option', { value: '' }, tr('Tất cả các lượt')),
    cps.map(cp => h('option', { value: cp.id }, fmtTime(cp.at) + ' · ' + cp.files + ' ' + tr('tệp'))));
  function draw() {
    content.replaceChildren();
    if (!cps.length) content.append(h('p', { class: 'hint' }, tr('Chưa có thay đổi được ghi nhận.')));
    for (const cp of cps) {
      if (filter.value && filter.value !== cp.id) continue;
      const entry = S.transcript[cp.idx];
      const card = checkpointCard(cp, chat.id);
      if (filter.value) { card.dataset.temp = '1'; card.open = true; } // opened for you here: not remembered
      content.append(h('section', {}, h('h3', {}, [fmtTime(cp.at), entry?.profile].filter(Boolean).join(' · ')), card));
    }
  }
  const live = h('button', { type: 'button', class: 'btn small', onclick: () => guard(async () => {
    live.disabled = true;
    try {
      const cp = await api(`chats/${encodeURIComponent(chat.id)}/checkpoints/preview`, { method: 'POST' });
      draw();
      content.prepend(h('section', {}, h('h3', {}, tr('Đang chạy trong ACVX')), checkpointCard(cp, chat.id)));
    } finally { live.disabled = false; }
  }) }, tr('Xem lượt đang chạy'));
  const panel = h('dialog', { id: 'changes-panel', 'aria-label': tr('Xem thay đổi') },
    h('div', { class: 'dialog-head' }, h('h2', {}, tr('Xem thay đổi')), filter,
      chat.running || S.streaming ? live : null,
      h('button', { class: 'btn ghost', type: 'button', 'aria-label': tr('Đóng'), onclick: () => panel.close() }, '×')), content);
  panel.addEventListener('close', () => panel.remove(), { once: true });
  document.body.append(panel);
  draw();
  panel.showModal();
}

/* ---------------- desktop notifications ---------------- */

/** Ask once, on a click of yours (browsers only allow it then). */
function askNotifyPermission() {
  if (!('Notification' in window) || Notification.permission !== 'default' || localStorage.getItem('acm.notifyAsked')) return;
  localStorage.setItem('acm.notifyAsked', '1');
  Notification.requestPermission().catch(() => {});
}

/** A Windows notification when acm is not in front: a turn finished, or it waits for you. */
function notify(title, body, chatId) {
  if (localStorage.getItem('acm.notify') === 'off') return;
  if (!document.hidden && document.hasFocus()) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const n = new Notification(title, { body: String(body ?? '').slice(0, 180), tag: `acm-${chatId ?? 'x'}`});
    n.onclick = () => { window.focus(); if (chatId && S.chat?.id !== chatId) guard(() => openChat(chatId)); n.close(); };
  } catch { /* not supported here */ }
}

/* ---------------- sending ---------------- */

/*
 * Turns run per chat: several chats can run at once. Each running turn keeps the elements it shows
 * (your message, the live answer, notes) in S.streams, so they come back when you return to it.
 */
S.streams = new Map(); // chat id -> { nodes, hint }

/*
 * Next-step suggestion, like the Claude / Codex apps: the last reply's acm-next block shows in the
 * empty message box as grey text; Tab puts it in the box (edit it or press Enter to send).
 */
/** What became of a suggestion, as a count on this machine (turn-timing.mjs): never its words. Shown once per reply. */
function hintSaid(hint, once = null) {
  if (once) {
    let seen = [];
    try { seen = JSON.parse(localStorage.getItem('acm-hints') ?? '[]'); } catch { /* start over */ }
    if (seen.includes(once)) return;
    try { localStorage.setItem('acm-hints', JSON.stringify([...seen, once].slice(-200))); } catch { /* counted again after a reload */ }
  }
  api('timings', { method: 'POST', body: { hint } }).catch(() => {});
}
/** You sent something while one was offered: taken with Tab and sent as it was or changed; typed alike yourself; or something else. */
function hintOutcome(text) {
  if (!S.nextHint) return;
  const words = (t) => t.toLowerCase().split(/\s+/).filter(Boolean);
  const said = new Set(words(text));
  const hint = words(S.nextHint);
  const alike = hint.filter((w) => said.has(w)).length * 2 > hint.length;
  const taken = S.hintTaken === S.nextHint;
  S.hintTaken = null;
  hintSaid(!alike ? 'dismissed' : !taken ? 'typed' : text.trim() === S.nextHint.trim() ? 'sent' : 'edited');
}
let INPUT_PLACEHOLDER = $('#input').placeholder;
function syncNextHint() {
  const input = $('#input');
  let next = null;
  if (S.chat && !S.streaming) {
    const last = S.transcript?.at(-1);
    if (last?.role === 'assistant' && last.text) next = extractAsk(last.text).next;
  }
  if (next && next !== S.nextHint && S.chat && !document.hidden) hintSaid('shown', `${S.chat.id}:${S.transcript.length}`);
  S.nextHint = next;
  input.placeholder = next ? `${next}   ⇥ Tab` : INPUT_PLACEHOLDER;
  input.classList.toggle('has-next', Boolean(next));
}
$('#input').addEventListener('keydown', (e) => {
  if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
  const input = e.target;
  if (!S.nextHint || input.value.trim()) return;
  e.preventDefault();
  input.value = S.nextHint;
  if (S.hintTaken !== S.nextHint) hintSaid('tab');
  S.hintTaken = S.nextHint;
  input.setSelectionRange(input.value.length, input.value.length);
  autosize();
});

function syncComposer() {
  const st = S.streams.get(S.chat?.id);
  const on = Boolean(st);
  S.streaming = on; // "the open chat is running"
  $('#chat-delete').disabled = on || Boolean(S.chat?.running); // stopped first, as in the list on the left
  syncNextHint();
  const stop = $('#btn-stop');
  const hadFocus = document.activeElement === stop;
  stop.hidden = !on;
  stop.title = tr('Dừng lượt này (Esc)');
  stop.setAttribute('aria-label', tr('Dừng lượt đang chạy (Esc)'));
  $('#composer').dataset.state = on ? 'running' : 'idle';
  const chip = $('#chat-next .chat-status');
  if (chip && S.chat) chip.replaceWith(chatStatusEl(S.chat));
  // like the Claude app: you can keep sending while the agent works (it waits in the queue)
  const send = $('#btn-send');
  send.title = on ? tr('Gửi (Enter): Claude dừng bước đang làm và đọc ngay; agent khác nhận khi lượt này xong') : tr('Gửi (Enter)');
  send.setAttribute('aria-label', on ? tr('Gửi thêm vào lượt đang chạy') : tr('Gửi'));
  syncSend();
  // the Stop button vanished under the keyboard: keep typing where you were
  if (hadFocus && !on) $('#input').focus({ preventScroll: true });
  $('#composer-hint').textContent = st?.hint ?? '';
  renderAttachments();
  renderQueue();
}

/** Messages waiting for the running turn to end (sent while it ran). */
function renderQueue() {
  const box = $('#queue-list');
  const list = S.chat?.queued ?? [];
  const hadFocus = box.contains(document.activeElement);
  box.hidden = !list.length;
  box.setAttribute('role', 'region');
  box.setAttribute('aria-label', tr('Tin đang chờ gửi'));
  if (!list.length) { box.replaceChildren(); if (hadFocus) $('#input').focus({ preventScroll: true }); return; }
  keepFocus(box, () => drawQueue(box, list), () => box.querySelector('.attach-x, .queue-head button') ?? $('#input'));
}

function drawQueue(box, list) {
  const chatId = S.chat.id;
  const drop = (id) => guard(async () => {
    const d = await api(`chats/${encodeURIComponent(chatId)}/queue?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (S.chat?.id === chatId) { S.chat.queued = d.queued; renderQueue(); }
  });
  const idle = !S.streaming;
  const handed = list.filter((q) => q.inject).length;
  // one waiting message changed in place; the draft lives in S so a redraw (queue news) keeps it
  if (S.queueEdit && (S.queueEdit.chatId !== chatId || !list.some((q) => q.id === S.queueEdit.id))) S.queueEdit = null;
  const canEdit = (q) => q.state !== 'unknown' && !(q.inject && !idle);
  const save = (q) => guard(async () => {
    const text = S.queueEdit?.text.trim();
    if (!text) { toast(tr('Tin nhắn trống'), true); return; }
    const d = await api(`chats/${encodeURIComponent(chatId)}/queue`, { method: 'PATCH', body: { id: q.id, text } });
    S.queueEdit = null;
    if (S.chat?.id === chatId) { S.chat.queued = d.queued; renderQueue(); }
  });
  const editor = (q) => {
    const area = h('textarea', { class: 'queue-edit', rows: 2, 'aria-label': tr('Sửa tin đang chờ'), 'data-focus-key': `q:edit:${q.id}`,
      oninput: (e) => { S.queueEdit.text = e.target.value; },
      onkeydown: (e) => {
        if (e.key === 'Escape') { e.preventDefault(); S.queueEdit = null; renderQueue(); }
        else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); save(q); }
      } });
    area.value = S.queueEdit.text;
    return h('div', { class: 'queue-edit-row' }, area,
      h('button', { type: 'button', class: 'btn small primary', 'data-focus-key': `q:save:${q.id}`, onclick: () => save(q) }, tr('Lưu')),
      h('button', { type: 'button', class: 'btn small ghost', 'data-focus-key': `q:cancel:${q.id}`, onclick: () => { S.queueEdit = null; renderQueue(); } }, tr('Huỷ')));
  };
  const unsure = list.some((q) => q.state === 'unknown'); // what comes after it waits too, so the order stays
  box.replaceChildren(
    h('div', { class: 'queue-head' },
      h('span', { role: 'status' }, unsure ? tr('Chưa rõ agent đã nhận tin hay chưa. Chọn cho tin đó rồi các tin sau mới đi.') : idle ? tf`${list.length} tin chưa gửi`
        : handed === list.length ? tr('Đang dừng bước hiện tại để agent đọc tin của bạn')
          : tf`${list.length} tin chờ gửi khi lượt này xong`),
      list[0].state === 'unknown' ? null : idle ? h('button', { type: 'button', class: 'btn small primary', onclick: () => guard(async () => {
        await api(`chats/${encodeURIComponent(chatId)}/queue-send`, { method: 'POST' });
        S.chat.queued = [];
        S.chat.running = true;
        renderQueue();
        attachTurn(chatId);
      }) }, tr('Gửi ngay'))
        // the agent cannot take these mid-turn (a team turn, or a runner that does not take messages)
        : handed < list.length ? h('button', {
          type: 'button', class: 'btn small primary',
          title: tr('Dừng lượt đang chạy (kể cả lệnh nền của nó) rồi gửi các tin này ngay'),
          'data-focus-key': 'q:stop-send',
          onclick: () => guard(async () => {
            await api(`chats/${encodeURIComponent(chatId)}/queue-send?stop=1`, { method: 'POST' });
            toast(tr('Đang dừng lượt này để gửi tin của bạn'));
          }),
        }, tr('Dừng và gửi ngay')) : null,
      h('button', { type: 'button', class: 'btn small ghost', 'data-focus-key': 'q:all', onclick: () => drop('all') }, tr('Bỏ hết'))),
    ...list.map((q) => h('div', { class: 'queue-item', title: q.text },
      icon('message', { size: 13 }),
      S.queueEdit?.id === q.id ? editor(q) : h('span', { class: 'queue-text' }, q.text.replace(/\s+/g, ' ')),
      q.attachments?.length ? h('span', { class: 'attach-size' }, tf`${q.attachments.length} tệp`) : null,
      q.inject && !idle ? h('span', { class: 'attach-size', title: tr('Đã chuyển cho agent: bước đang làm bị ngắt và agent đọc tin này ngay, trong cùng lượt') }, tr('đang chèn')) : null,
      q.state === 'unknown' ? h('button', { type: 'button', class: 'btn small', 'data-focus-key': `q:again:${q.id}`, title: tr('Tin này đã chuyển cho agent nhưng không có xác nhận. Gửi lại có thể làm agent nhận hai lần.'), onclick: () => guard(async () => {
        const d = await api(`chats/${encodeURIComponent(chatId)}/queue-resend`, { method: 'POST', body: { id: q.id } });
        if (S.chat?.id !== chatId) return;
        S.chat.queued = d.queued;
        if (d.started) S.chat.running = true;
        renderQueue();
        if (d.started) attachTurn(chatId);
      }) }, tr('Gửi lại')) : null,
      canEdit(q) && S.queueEdit?.id !== q.id ? h('button', { type: 'button', class: 'attach-x', 'data-focus-key': `q:pen:${q.id}`, 'aria-label': tf`Sửa tin "${q.text.slice(0, 40)}"`, title: tr('Sửa'), onclick: () => {
        S.queueEdit = { chatId, id: q.id, text: q.text };
        renderQueue();
        box.querySelector('.queue-edit')?.focus();
      } }, icon('pencil', { size: 12 })) : null,
      // already handed to the agent: it cannot be taken back
      q.inject && !idle ? null : h('button', { type: 'button', class: 'attach-x', 'data-focus-key': `q:${q.id}`, 'aria-label': tf`Bỏ tin "${q.text.slice(0, 40)}" khỏi hàng chờ`, onclick: () => drop(q.id) }, icon('x', { size: 12 })))));
}

/** Sent while the open chat runs: the server keeps it and sends it as the next turn. */
async function queueMessage() {
  const input = $('#input');
  const text = input.value.trim();
  const files = pendingOf();
  if (files.some((a) => !a.id && !a.error)) { toast(tr('Đợi tải xong tệp đính kèm'), true); return; }
  const ready = files.filter((a) => a.id);
  if (!text && !ready.length) return;
  const chatId = S.chat.id;
  input.value = '';
  S.pending.delete(chatId);
  autosize();
  renderAttachments();
  try {
    const d = await api(`chats/${encodeURIComponent(chatId)}/queue`, { method: 'POST', body: { text, attachments: ready.map((a) => a.id) } });
    if (S.chat?.id === chatId) { S.chat.queued = d.queued; renderQueue(); }
  } catch (e) {
    // not queued: give the message back
    if (S.chat?.id === chatId && !input.value) { input.value = text; S.pending.set(chatId, files); autosize(); renderAttachments(); }
    toast(e.message, true);
  }
}

/** Follow a turn that is already running on the server (started in another window, or before a reload). */
function attachTurn(chatId) {
  if (S.streams.has(chatId) || S.chat?.id !== chatId) return;
  send({ attach: true }).catch(() => {});
}

async function send({ answers = null, attach = false } = {}) {
  const input = $('#input');
  if (!attach && pendingOpen) return toast(tr('Đang mở cuộc trò chuyện, vui lòng đợi.'));
  let text = attach ? '' : input.value.trim();
  const files = attach ? [] : pendingOf();
  if (files.some((a) => !a.id && !a.error)) { toast(tr('Đợi tải xong tệp đính kèm'), true); return; }
  const ready = files.filter((a) => a.id);
  if (!attach && !answers && S.streaming && S.chat) { await queueMessage(); return; }
  if ((!attach && !text && !ready.length) || S.streaming || !S.chat) return;
  if (!attach && !text) text = tr('Xem các tệp đính kèm.');
  if (!attach) askNotifyPermission();
  const chatId = S.chat.id;
  const sentAt = performance.now();
  if (!attach && !answers) hintOutcome(text);
  let turnId = null;
  let unseen = !attach; // the first words are not on screen yet: how long that took is measured (turn-timing.mjs)
  newChatRevisions.delete(chatId);
  if (!attach) S.pending.delete(chatId);
  const here = () => S.chat?.id === chatId;
  const st = { nodes: [], hint: '' };
  const view = $('#messages');
  if (!attach) {
    input.value = '';
    autosize();
  }
  if (!attach && !S.chat.title) {
    // show a name right away; the server saves the same one when the turn starts
    S.chat.title = text.replace(/<pasted_content[^>]*>[\s\S]*?<\/pasted_content>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || null;
    renderChatHead();
    setTimeout(() => { loadChats().catch(() => {}); refreshProjects().catch(() => {}); }, 600);
  }
  if (!attach && view.querySelector('.empty')) view.replaceChildren();
  // what this turn shows goes to its own list, and on screen while its chat is open
  const box = {
    append(...els) { view.querySelector('.empty')?.remove(); for (const el of els) { st.nodes.push(el); if (here()) view.append(el); } },
    drop(el) { el?.replaceWith(); st.nodes = st.nodes.filter((n) => n !== el); },
  };
  const setHint = (t) => { st.hint = t; if (here()) $('#composer-hint').textContent = t; };
  if (!attach) box.append(messageEl({ role: 'user', text, ts: new Date().toISOString(), attachments: ready }));

  let live = null; // current assistant bubble while streaming
  let liveBody = null;
  let liveWho = null;
  let liveText = '';
  const liveAsks = [];
  const approvalCards = new Map();
  const steps = runningSteps();
  let seg = null; // last segment: { kind: 'text', el, text } | { kind: 'tools', group } | { kind: 'think', group, ... }
  let started = attach && S.chat.runningSince ? S.chat.runningSince : Date.now();
  // Activity line at the bottom of the bubble, like the Claude app: what the agent does now + time.
  const act = { el: null, label: null, time: null, timer: null };
  const secs = () => { const s = Math.round((Date.now() - started) / 1000); return s < 60 ? tf`${s} giây` : tf`${Math.floor(s / 60)} phút ${s % 60} giây`; };
  const setActivity = (text) => {
    if (!act.el) return;
    act.label.textContent = text;
  };
  const stopActivity = (final) => {
    clearInterval(act.timer);
    act.timer = null;
    if (!act.el) return;
    if (final) { act.el.classList.add('finished'); act.label.textContent = final; act.time.textContent = secs(); } else box.drop(act.el);
    act.el = null;
  };
  const ensureLive = (profile) => {
    if (live) return;
    const prov = providerOf(profile);
    seg = null;
    liveBody = h('div', { class: 'msg-flow' });
    liveWho = h('span', {}, profile ?? 'agent');
    act.label = h('span', { class: 'act-label' }, tr('Đang suy nghĩ'));
    act.time = h('span', { class: 'act-time' }, secs());
    act.el = h('div', { class: 'activity' }, h('span', { class: 'act-spin' }, icon('sparkle', { size: 15 })), act.label, act.time);
    clearInterval(act.timer);
    act.timer = setInterval(() => { if (act.time) act.time.textContent = secs(); }, 1000);
    live = h('div', { class: `msg assistant ${prov ?? ''}` }, h('div', { class: 'msg-who' }, h('i', { class: `dot ${prov ?? ''}` }), liveWho), liveBody, act.el);
    if (todoEl) live.insertBefore(todoEl, act.el); // the checklist stays below the newest reply
    box.append(live);
  };
  /** The steps and thinking that follow each other go to one group. */
  const stepGroup = () => {
    if (seg?.group) return seg.group;
    const group = toolGroup();
    liveBody.append(group.el);
    return group;
  };
  const addThinking = (text) => {
    if (seg?.kind !== 'think') {
      const body = h('div', { class: 'think-body' });
      const el = h('details', { class: 'think' }, h('summary', {}, icon('chevronRight', { size: 12 }), h('span', {}, tr('Suy nghĩ'))), body);
      const group = stepGroup();
      seg = { kind: 'think', group, body, text: '' };
      group.think(el);
    }
    seg.text += `${seg.text ? '\n\n' : ''}${text}`;
    if (!seg.paint) { const s = seg; s.paint = () => { s.body.innerHTML = replyMarkdown(s.text); }; }
    painter.mark(seg);
  };
  let todoEl = null; // the agent's checklist, updated in place
  let currentProfile = attach ? (S.chat.current ?? S.chat.next?.name ?? null) : (S.chat.next?.name ?? null);
  if (!attach) ensureLive(currentProfile);
  let idle = false; // attached, but the turn had already ended
  let board = null; // team mode progress board
  let bgEl = null; // what the agent left running in the background, updated in place
  // Streamed text is re-rendered (markdown) at most once per frame and the scroll position is read
  // once per frame: a fast stream, or replaying a long running turn on attach, stays smooth.
  const painter = framePainter(() => { if (here()) follow.keep(); });
  const scroll = painter.later;

  S.streams.set(chatId, st);
  let draft = null;
  const dropDraft = () => { draft?.text.drop(); draft?.el.remove(); draft = null; };
  const firstWords = () => {
    if (!unseen) return;
    unseen = false;
    if (document.hidden || !here()) return; // nobody looks
    requestAnimationFrame(() => setTimeout(() => api(`chats/${encodeURIComponent(chatId)}/painted`, { method: 'POST', body: { ms: performance.now() - sentAt, turn: turnId } }).catch(() => {})));
  };
  /** Show one event of the turn. */
  const show = (ev) => {
    tasks.track(chatId, ev);
    if (ev.type === 'preview') {
      ensureLive(currentProfile);
      if (!draft) {
        setActivity(tr('Đang viết'));
        const el = h('div', { class: 'msg-body' });
        const node = document.createTextNode('');
        el.append(node);
        draft = { el, text: draftText(painter, node, (raw) => extractAsk(raw).clean) };
        liveBody.append(el);
      }
      // acm-ask / acm-next / acm-plan fences can span chunks; extractAsk hides closed and open
      // ones, so text after a closed acm-plan block keeps streaming.
      draft.text.add(ev.text);
      firstWords();
      return;
    }
    if (ev.type === 'preview-end') {
      dropDraft();
      if (here()) follow.sync();
      return;
    }
    if (ev.type === 'trimmed') {
      ensureLive(currentProfile);
      seg = null;
      liveBody.append(h('div', { class: 'relay info' }, ev.count ? tf`Lượt này rất dài: đã lược ${ev.count} bước cũ, phần trả lời vẫn đủ.` : tr('Lượt này rất dài: đã lược một số bước cũ, phần trả lời vẫn đủ.')));
      return;
    }
    if (ev.type === 'idle') { idle = true; return; }
    if (ev.type === 'queue') { if (here()) { S.chat.queued = ev.queued; renderQueue(); } return; }
    if (ev.type === 'inject') {
      // the agent took in a message you sent mid-turn: it shows here, the answer goes on below it
      stopActivity();
      if (live && !liveBody.children.length) box.drop(live);
      live = null;
      seg = null;
      box.append(messageEl({ role: 'user', text: ev.text, ts: new Date().toISOString(), attachments: ev.attachments }));
      ensureLive(currentProfile);
      scroll();
      return;
    }
    if (ev.type === 'user') {
      // the turn's own message: already on screen when this page sent it
      if (attach) {
        if (ev.ts) started = new Date(ev.ts).getTime();
        box.append(messageEl({ role: 'user', text: ev.text, ts: ev.ts, attachments: ev.attachments }));
        ensureLive(currentProfile);
      }
      return;
    }
    if (ev.type === 'team' || ev.task) {
      board ??= teamBoard(box);
      board.handle(ev);
      scroll();
      return;
    }
    if (ev.type === 'status') {
      currentProfile = ev.text.split(' · ')[0];
      setHint(`▸ ${serverText(ev.text)}`);
      if (live && !liveBody.children.length) {
        // nothing shown yet: the bubble belongs to the account that actually runs
        liveWho.textContent = currentProfile;
        const prov = providerOf(currentProfile);
        live.className = `msg assistant ${prov ?? ''}`;
        live.querySelector('.msg-who .dot').className = `dot ${prov ?? ''}`;
      }
    } else if (ev.type === 'warn') {
      if (live && !liveBody.children.length) { stopActivity(); box.drop(live); }
      else stopActivity(tr('Chuyển tài khoản'));
      live = null;
      box.append(h('div', { class: 'relay' }, serverText(ev.text)));
      ensureLive(currentProfile);
    } else if (ev.type === 'context') {
      if (live && !liveBody.children.length) live.before(contextLine(ev, ev.profile)); else box.append(contextLine(ev, ev.profile));
    } else if (ev.type === 'thinking') {
      ensureLive(currentProfile);
      addThinking(ev.text);
      setActivity(tr('Đang suy nghĩ'));
    } else if (ev.type === 'text') {
      ensureLive(currentProfile);
      setActivity(tr('Đang viết'));
      if (seg?.kind !== 'text') { seg = { kind: 'text', el: h('div', { class: 'msg-body' }), text: '' }; liveBody.append(seg.el); }
      seg.text += `${seg.text ? '\n\n' : ''}${ev.text}`;
      if (!seg.paint) { const s = seg; s.paint = () => { s.el.innerHTML = replyMarkdown(extractAsk(s.text).clean); enhanceCode(s.el); }; }
      painter.mark(seg);
      firstWords();
      liveText += `${liveText ? '\n\n' : ''}${ev.text}`;
    } else if (ev.type === 'approval') {
      ensureLive(currentProfile);
      const card = approvalCard(ev, currentProfile, chatId);
      approvalCards.set(ev.id, card);
      seg = null;
      liveBody.append(card);
      approvals.shown(card);
      if (here() && document.activeElement !== card) say(`${card.getAttribute('aria-label')}. Alt+A`);
      setActivity(tr('Chờ bạn duyệt'));
      if (document.hidden) document.title = tr('● ACVX: cần bạn duyệt');
      notify(tr('ACVX: cần bạn duyệt'), tf`${currentProfile ?? 'Agent'} muốn chạy ${ev.tool}${ev.detail ? `: ${ev.detail}` : ''}`, chatId);
    } else if (ev.type === 'approval-done') {
      approvalCards.get(ev.id)?.settle(ev.allow);
      approvalCards.delete(ev.id);
      if (!approvalCards.size) { // no other one waits for you
        setActivity(ev.allow ? tr('Đang chạy') : tr('Đang suy nghĩ'));
        document.title = 'ACVX';
      }
    } else if (ev.type === 'ask') {
      ensureLive(currentProfile);
      liveAsks.push(...normQuestions(ev.questions));
      setActivity(tr('Chờ bạn quyết định'));
      notify(tr('ACVX: cần bạn quyết định'), normQuestions(ev.questions)[0]?.question ?? '', chatId);
    } else if (ev.type === 'flow') {
      if (S.chat?.id === chatId) { S.chat.flow = ev.flow; flows.render(); }
    } else if (ev.type === 'stopping') {
      setActivity(tr('Đang dừng…'));
    } else if (ev.type === 'tool') {
      ensureLive(currentProfile);
      if (seg?.kind !== 'tools') seg = { kind: 'tools', group: stepGroup() };
      steps.add(ev, seg.group.add(ev));
      todoEl?.step();
      setActivity(tf`Đang chạy ${toolIcon(ev.name).label}`);
    } else if (ev.type === 'tool-output') {
      steps.print(ev);
    } else if (ev.type === 'tool-end') {
      steps.end(ev);
    } else if (ev.type === 'rate' && ev.rateLimit?.status === 'allowed_warning') {
      // Every runner start (each turn, a resumed turn, a re-attached page) reports the warning
      // again. The chat keeps a single quota line: a newer warning replaces the older one.
      const resetsAt = Number(ev.rateLimit.resetsAt) || 0;
      const pct = Number(ev.rateLimit.utilization);
      const detail = [Number.isFinite(pct) ? `${Math.round(pct <= 1 ? pct * 100 : pct)}%` : '', resetsAt ? `reset ${fmtTime(resetsAt)}` : ''].filter(Boolean).join(' · ');
      const line = h('div', { class: 'relay quota-warn', title: detail || null }, tf`${currentProfile} sắp hết quota`, detail ? ` (${detail})` : '');
      for (const old of st.nodes.filter((n) => n.classList?.contains('quota-warn'))) box.drop(old);
      if (here()) view.querySelectorAll('.quota-warn').forEach((n) => n.remove());
      box.append(line);
    } else if (ev.type === 'todos') {
      ensureLive(currentProfile);
      // one checklist per turn, updated in place. Not "on the page": while another chat is open this
      // turn's blocks are kept off the page, and a second card made then showed up beside the first
      if (todoEl) todoEl.update(ev.todos, ev.title);
      else todoEl = todoCard(ev.todos, ev.title);
      if (todoEl.parentNode !== live) live.insertBefore(todoEl, act.el); // a block dropped or replaced since
      const now = ev.todos.find((t) => t.status === 'in_progress');
      if (now) setActivity(now.text.slice(0, 80));
    } else if (ev.type === 'background' && Array.isArray(ev.tasks)) {
      if (!bgEl && !ev.tasks.length) { /* nothing was shown: nothing to clear */ } else {
        ensureLive(currentProfile);
        if (bgEl) bgEl.update(ev.tasks); // stays where it came, also while this chat is not on screen
        else { bgEl = backgroundCard(ev.tasks); seg = null; liveBody.append(bgEl); }
        setActivity(ev.tasks.length ? tf`Chờ ${ev.tasks.length} tác vụ chạy ngầm` : tr('Đang tổng hợp kết quả'));
      }
    } else if (ev.type === 'checkpoint') {
      if (S.chat?.id === chatId && !S.chat.checkpoints?.some(cp => cp.id === ev.checkpoint.id)) {
        (S.chat.checkpoints ??= []).push(ev.checkpoint);
        renderTurnBar();
      }
      box.append(checkpointCard(ev.checkpoint, chatId));
    } else if (ev.type === 'note') {
      box.append(h('div', { class: 'relay info' }, serverText(ev.text)));
    } else if (ev.type === 'done') {
      painter.flush();
      const r = ev.result;
      if (!attach || !idle) {
        const name = S.chats?.find?.((x) => x.id === chatId)?.title ?? (here() ? S.chat?.title : null) ?? 'Chat';
        if (r.ok) notify(`ACVX: xong · ${name}`, (liveText || r.text || '').replace(/```acm-(ask|next)[\s\S]*?```/g, '').replace(/[#*`>_]/g, '').trim() || tr('Agent đã trả lời'), chatId);
        else if (r.outcome) notify(`ACVX: ${r.outcome === 'unverified' ? tr('chưa kiểm chứng') : tr('chưa đạt')} · ${name}`, serverText(r.error?.message) ?? '', chatId);
        else if (!r.aborted) notify(tf`ACVX: lỗi · ${name}`, serverText(r.error?.message) ?? tr('Lỗi'), chatId);
      }
      if (here() && (!attach || !idle)) say(r.ok ? tf`Agent trả lời xong. ${(liveText || r.text || '').replace(/```[\s\S]*?(```|$)/g, '').replace(/[#*`>_]/g, '').trim()}` : r.aborted ? tr('Đã dừng lượt này') : serverText(r.error?.message) ?? tr('Lỗi'));
      board?.finish(r);
      if (r.ok) { stopActivity(tr('Xong')); todoEl?.end(); }
      if (r.ok && live) {
        const qs = [...liveAsks, ...(extractAsk(liveText).questions ?? [])];
        if (qs.length) liveBody.append(askCard(qs, { profile: currentProfile }));
      }
      else { stopActivity(); if (live && !liveBody.children.length) { box.drop(live); live = null; } }
      refreshProjects().catch(() => {}); // the chat just moved to the top of its group
      viewer?.refresh(); loadEnv(); // the agent may have changed the open file
      if (r.ok) {
        if (r.cost) toast(`${r.profile} · $${r.cost.toFixed(4)}`);
      } else if (r.aborted) {
        box.append(h('div', { class: 'relay info' }, tr('Đã dừng lượt này')));
      } else {
        box.append(h('div', { class: r.outcome === 'unverified' ? 'relay' : 'relay bad' }, serverText(r.error?.message) ?? tr('Lỗi')));
      }
    }
    scroll();
  };
  syncComposer();
  follow.toEnd();
  try {
    const res = attach
      ? await fetch(`/api/chats/${encodeURIComponent(chatId)}/stream`, { headers: { 'x-acm-token': TOKEN } })
      : await fetch(`/api/chats/${encodeURIComponent(chatId)}/send`, {
        method: 'POST',
        headers: { 'x-acm-token': TOKEN, 'content-type': 'application/json' },
        body: JSON.stringify({ text, ...(answers ? { answers } : {}), ...(ready.length ? { attachments: ready.map((a) => a.id) } : {}) }),
      });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error ?? `HTTP ${res.status}`);
    }
    turnId = res.headers.get('x-acm-turn');
    await followTurn({
      first: res,
      reopen: (turn, from) => fetch(`/api/chats/${encodeURIComponent(chatId)}/stream?turn=${turn}&from=${from}`, { headers: { 'x-acm-token': TOKEN } }),
      lost: () => setActivity(tr('Mất kết nối, đang nối lại…')),
      resumed: () => { dropDraft(); if (here()) follow.sync(); setActivity(tr('Đang suy nghĩ')); },
      handle: show,
    });
  } catch (error) {
    stopActivity();
    if (live && !liveBody.children.length) box.drop(live);
    box.append(h('div', { class: 'relay bad' }, error.message));
  } finally {
    dropDraft();
    painter.flush();
    steps.clear(); // nothing runs once the turn is over
    if (act.el) stopActivity(liveBody?.children.length ? tr('Xong') : null);
    if (live && !liveBody.children.length) box.drop(live);
    S.streams.delete(chatId);
    tasks.end(chatId);
    syncComposer();
    await guard(async () => {
      await loadOverview();
      await loadChats();
      if (!here()) return; // you are in another chat: this one shows its saved turn when opened
      // Keep what was streamed on screen (thinking, tool steps, notes); only refresh the data.
      const d = await api(`chats/${encodeURIComponent(chatId)}`);
      S.chat = d.chat;
      S.transcript = d.transcript;
      syncNextHint();
      if (idle) renderMessages(); // nothing was streamed here: show the saved turn
      renderChatHead();
      renderChatSettings();
      renderQueue();
      if (d.chat.running) attachTurn(chatId); // the messages you queued went out as the next turn
    });
  }
}

function nearBottom(box) {
  return box.scrollHeight - box.scrollTop - box.clientHeight < 120;
}

function syncSend() {
  $('#btn-send').disabled = !S.chat || (!$('#input').value.trim() && !pendingOf().some((a) => a.id));
}

function autosize() {
  syncSend();
  const t = $('#input');
  t.style.height = 'auto';
  t.style.height = `${Math.min(t.scrollHeight, window.innerHeight * 0.4)}px`;
}

/* ---------------- accounts rail ---------------- */

function gauge(w) {
  const v = Math.max(0, Math.min(100, Number(w.usedPercent) || 0));
  const cls = v >= 90 ? 'high' : v >= 70 ? 'mid' : '';
  const bar = h('div', { class: 'gauge-bar' }, h('i', { class: cls }));
  bar.firstChild.style.width = `${v}%`;
  return [
    h('span', {}, w.name),
    bar,
    h('span', { class: 'gauge-val' }, v > 0 && v < 1 ? '<1%' : `${Math.round(v)}%`),
    resetLabel(w),
  ];
}

/** "còn 1g 39p" until a reset time; empty once it has passed. */
function fmtLeft(at, now = Date.now()) {
  const m = Math.ceil((at - now) / 60_000);
  if (!(m > 0)) return '';
  const d = Math.floor(m / 1440), hr = Math.floor((m % 1440) / 60), mi = m % 60;
  return tf`còn ${d ? `${d}n ${hr}g` : hr ? `${hr}g ${mi}p` : `${mi}p`}`;
}

function resetText(at, unused) {
  const left = fmtLeft(at);
  return `${unused ? tr('chưa dùng · ') : ''}${left ? `reset ${fmtTime(at)} · ${left}` : tr('đã tới giờ reset')}`;
}

function resetLabel(w) {
  if (!w.resetsAt) return w.active === false ? h('span', { class: 'gauge-reset' }, tr('chưa dùng')) : null;
  return h('span', { class: 'gauge-reset', 'data-reset-at': String(w.resetsAt), 'data-unused': w.active === false ? '1' : '', title: new Date(w.resetsAt).toLocaleString(locale()) },
    resetText(w.resetsAt, w.active === false));
}

// keep the countdowns fresh between overview refreshes
setInterval(() => {
  for (const el of document.querySelectorAll('.gauge-reset[data-reset-at]')) el.textContent = resetText(Number(el.dataset.resetAt), !!el.dataset.unused);
}, 30_000);

/** ChatGPT limit-reset passes ("Đặt lại giới hạn sử dụng"); Claude's usage API has no such count. */
function resetCreditsLine(p, rc) {
  if (!rc) return null;
  const why = rc.available > 0 && rc.usable === 0 ? tr(' · chỉ dùng được khi chạm giới hạn 5h/tuần') : '';
  // Spent through the account's own Codex app-server (account/rateLimitResetCredit/consume).
  const use = rc.usable > 0 && p.provider === 'codex'
    ? h('button', { type: 'button', class: 'linkish', style: 'margin-left:.35em', 'data-fk': `credit:${p.name}`, disabled: S.redeeming?.has(p.name), onclick: () => useResetCredit(p.name) },
      S.redeeming?.has(p.name) ? tr('· đang dùng lượt…') : tr('· dùng lượt'))
    : null;
  return h('div', { class: 'acct-detail', title: tr('Số lượt đặt lại giới hạn 5 giờ / hằng tuần còn có trong tài khoản ChatGPT. ChatGPT chỉ cho dùng khi một giới hạn đã chạm trần.') },
    tr('Lượt đặt lại giới hạn: '), h('b', { class: rc.available > 0 ? 'ok' : '' }, String(rc.available)), why, use);
}

const RESET_OUTCOME = {
  reset: ['Đã dùng 1 lượt đặt lại cho {}: giới hạn đã được xoá', false],
  alreadyRedeemed: ['Lượt đặt lại cho {} đã được dùng trước đó', false],
  nothingToReset: ['{} chưa chạm giới hạn nào nên chưa cần dùng lượt (không bị trừ lượt)', true],
  noCredit: ['{} không còn lượt đặt lại nào', true],
};

// randomUUID needs a secure context (missing when the page is opened over plain http on the LAN)
const newKey = () => crypto.randomUUID?.() ?? [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

async function useResetCredit(name) {
  if (!await askYes(tf`Dùng 1 lượt đặt lại giới hạn của ${name}?

Giới hạn 5 giờ / tuần đang chạm trần sẽ được xoá ngay. Lượt đã dùng thì không lấy lại được.`)) return;
  S.redeeming ??= new Set();
  S.redeeming.add(name);
  renderAccounts();
  try {
    await guard(async () => {
      // one key per click: if the request is retried the backend answers "alreadyRedeemed" instead of spending twice
      const r = await api(`profiles/${encodeURIComponent(name)}/reset-credit`, { method: 'POST', body: { idempotencyKey: newKey() } });
      S.ov = r.overview;
      const [msg, bad] = RESET_OUTCOME[r.outcome] ?? [`${r.outcome}`, true];
      toast(tr(msg).replace('{}', name), bad);
    });
  } finally {
    S.redeeming.delete(name);
    await refreshChat();
  }
}

function stateOf(p) {
  if (!p.enabled) return ['off', tr('đã tắt')];
  if (p.loggingIn) return ['warn', tr('đang đăng nhập…')];
  if (!p.loggedIn) return ['bad', tr('chưa đăng nhập')];
  if (p.needsLogin) return ['bad', tr('cần đăng nhập')];
  if (p.unavailable) return ['warn', tr('tạm nghỉ')];
  return ['ok', tr('sẵn sàng')];
}

function renderAccounts() {
  renderAgentBtn();
  const box = $('#accounts');
  if (!box || !S.ov) return;
  // polls re-render the cards: keep keyboard focus on the same button instead of dropping it to <body>
  const had = box.contains(document.activeElement) ? document.activeElement.dataset.fk : null;
  box.replaceChildren();
  const sum = $('#accounts-summary');
  if (sum) {
    const tally = {};
    for (const p of S.ov.profiles) { const [c] = p.enabled ? stateOf(p) : ['off']; tally[c] = (tally[c] ?? 0) + 1; }
    sum.textContent = [tally.ok ? tf`${tally.ok} sẵn sàng` : '', tally.warn ? tf`${tally.warn} tạm nghỉ/đang đăng nhập` : '', tally.bad ? tf`${tally.bad} cần đăng nhập` : '', tally.off ? tf`${tally.off} đang tắt` : '']
      .filter(Boolean).join(' · ') || tr('Chưa có tài khoản nào.');
    sum.className = `hint acct-summary${tally.ok ? '' : ' bad'}`;
  }
  for (const p of S.ov.profiles) {
    const [cls, label] = stateOf(p);
    const q = p.quota;
    box.append(h('div', { class: `card acct${p.enabled ? '' : ' off'}` },
      h('div', { class: 'acct-top' },
        h('i', { class: dotOf(p), title: p.kindLabel ?? '' }),
        h('span', { class: 'acct-name', title: p.name }, p.name),
        renameButton(p.name),
        h('span', { class: `state ${cls}` }, label)),
      p.identity?.email || p.identity?.org ? h('div', { class: 'acct-detail', title: tr('Tài khoản đang đăng nhập trong profile này') }, [p.identity.email, p.identity.org].filter(Boolean).join(' · ')) : null,
      p.unavailable ? h('div', { class: 'acct-detail' }, p.unavailable) : null,
      q?.windows?.length
        ? h('div', { class: 'gauge' }, ...q.windows.map(gauge))
        : q?.note && !q?.error ? null : h('div', { class: `acct-detail${q?.errorKind === 'rate' ? ' muted' : ''}` }, q?.error ? `Quota: ${q.error}` : tr('Chưa lấy quota')),
      q?.note ? h('div', { class: 'acct-detail muted' }, q.note) : null,
      resetCreditsLine(p, q?.resetCredits),
      q?.newFields?.length ? h('div', { class: 'acct-detail muted', title: q.newFields.map((f) => `${f.key}: ${f.preview}`).join('\n') },
        tf`API quota có trường mới: ${q.newFields.map((f) => f.key).join(', ')} (có thể là lượt reset; di chuột để xem)`) : null,
      h('div', { class: 'acct-detail' }, `${q?.plan ? tf`gói ${q.plan} · ` : ''}${p.effective.model ?? tr('model mặc định')} · ${p.effective.effort ?? tr('effort mặc định')}${q?.fetchedAt ? ` · ${q.stale ? tr('số liệu cũ từ') : tr('cập nhật')} ${fmtTime(q.fetchedAt)}` : ''}`),
      h('div', { class: 'acct-actions' },
        (p.unavailable || p.needsLogin) ? h('button', { class: 'btn small', 'data-fk': `reset:${p.name}`, onclick: () => resetAccount(p.name) }, 'Reset') : null,
        // Gemini CLI runs on an API key only (Google stopped personal sign-ins): no login button
        p.apiKey || p.provider === 'gemini' ? null : h('button', { class: `btn small${!p.loggedIn || p.needsLogin ? '' : ' ghost'}`, 'data-fk': `login:${p.name}`, disabled: p.loggingIn, onclick: () => loginAccount(p.name) }, p.loggedIn ? tr('Đăng nhập lại') : p.provider === 'agy' ? tr('Đăng nhập Google') : tr('Đăng nhập')),
        p.apiKey || p.provider === 'gemini' ? h('button', { class: `btn small${!p.hasKey || !p.loggedIn || p.needsLogin ? '' : ' ghost'}`, 'data-fk': `key:${p.name}`, onclick: () => setAccountKey(p) }, p.hasKey ? tr('Đổi API key') : tr('Nhập API key')) : null,
        p.keyState === 'locked' ? h('p', { class: 'hint warn' }, tr('Kho bí mật của máy chưa mở được key này. Mở khoá kho rồi gửi lại, hoặc nhập lại key.'))
          : p.keyState === 'reentry' ? h('p', { class: 'hint warn' }, tr('Key đã lưu không đọc được trên máy này. Nhập lại API key.')) : null,
        h('button', { class: 'btn small ghost', 'data-fk': `toggle:${p.name}`, 'aria-label': tf`${p.enabled ? tr('Tắt') : tr('Bật')} tài khoản ${p.name}`, onclick: () => toggleAccount(p) }, p.enabled ? tr('Tắt') : tr('Bật')))));
  }
  if (had) [...box.querySelectorAll('[data-fk]')].find((b) => b.dataset.fk === had && !b.disabled)?.focus();
  const slot = $('#acct-add-slot');
  if (slot && !slot.firstChild) slot.append(h('button', { class: 'btn small primary', type: 'button', onclick: openAddAccountDialog }, tr('+ Thêm tài khoản')));
}

function openAddAccountDialog() {
  const kinds = S.ov?.kinds?.length ? S.ov.kinds : DEFAULT_KINDS;
  const kind = h('select', {}, ...kinds.map((k) => h('option', { value: k.id }, k.title ?? k.label)));
  const cur = () => kinds.find((k) => k.id === kind.value) ?? kinds[0];
  const suggest = () => {
    const used = new Set((S.ov?.profiles ?? []).map((p) => p.name));
    let i = (S.ov?.profiles ?? []).some((p) => (p.kind ?? p.provider) === kind.value) ? 2 : 1;
    while (used.has(`${kind.value}-${i}`)) i += 1;
    return `${kind.value}-${i}`;
  };
  const name = h('input', { type: 'text', required: true, maxlength: 60, autocomplete: 'off', spellcheck: 'false' });
  const key = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false' });
  const url = h('input', { type: 'url', placeholder: 'https://…/anthropic', autocomplete: 'off', spellcheck: 'false' });
  const model = h('input', { type: 'text', placeholder: 'VD: kimi-k2, qwen3-coder', autocomplete: 'off', spellcheck: 'false' });
  const keyField = h('label', { class: 'field' }, 'API key', key);
  const urlField = h('label', { class: 'field' }, tr('Địa chỉ API (tương thích Anthropic)'), url);
  const modelField = h('label', { class: 'field' }, tr('Tên model'), model);
  const submit = h('button', { class: 'btn primary', type: 'submit' });
  const note = h('p', { class: 'hint acct-add-note', role: 'note' });
  const sync = () => {
    const k = cur();
    name.value = suggest();
    keyField.hidden = k.auth === 'login';
    key.required = k.auth === 'key';
    key.placeholder = k.auth === 'login-or-key' ? tr('Để trống = đăng nhập Google') : '';
    urlField.hidden = !k.needsBaseUrl;
    url.required = !!k.needsBaseUrl;
    modelField.hidden = !k.needsModel;
    model.required = !!k.needsModel;
    submit.textContent = k.auth === 'key' ? tr('Thêm') : tr('Thêm & đăng nhập');
    const parts = [];
    if (k.installed === false && k.autoInstall) parts.push(h('span', { class: 'warn-ink' }, k.auth === 'key' ? tf`Máy này chưa có ${k.provider === 'claude' ? 'Claude Code' : k.label} CLI. ACVX sẽ tự cài khi bấm thêm. ` : tf`Máy này chưa có ${k.label} CLI. ACVX sẽ tự cài khi bấm thêm, rồi mở đăng nhập. `));
    else if (k.installed === false) parts.push(h('span', { class: 'warn-ink' }, tf`Máy này chưa có ${k.provider === 'claude' ? 'Claude Code' : k.label} CLI${k.install ? tf`: chạy ${k.install}` : ''}. `));
    if (k.auth !== 'key') parts.push(tr('Một cửa sổ đăng nhập sẽ mở và tự bật trình duyệt; chọn đúng tài khoản muốn thêm. '));
    if (k.keyHint) parts.push(k.keyHint, ' ');
    if (k.keyUrl) parts.push(h('a', { href: k.keyUrl, target: '_blank', rel: 'noopener noreferrer' }, tr('Lấy API key')));
    if (k.backend) parts.push(h('span', {}, tr(' · chạy qua Claude Code, chung lịch sử với các tài khoản Claude')));
    note.replaceChildren(...parts);
    note.hidden = !parts.length;
  };
  kind.addEventListener('change', () => { sync(); (keyField.hidden ? name : key).focus(); });
  const dlg = h('dialog', { class: 'small-dialog acct-add-dlg', 'aria-labelledby': 'acct-add-title' });
  const close = () => dlg.close();
  const form = h('form', {
    class: 'dialog-form',
    onsubmit: async (e) => {
      e.preventDefault();
      const k = cur();
      submit.disabled = true;
      const label = submit.textContent;
      kind.disabled = true;
      if (k.installed === false && k.autoInstall) submit.textContent = tr('Đang cài CLI…');
      const ok = await addAccount({ kind: k.id, name: name.value.trim(), apiKey: keyField.hidden ? '' : key.value.trim(), baseUrl: urlField.hidden ? '' : url.value.trim(), model: modelField.hidden ? '' : model.value.trim() }, k);
      submit.disabled = false;
      kind.disabled = false;
      submit.textContent = label;
      if (ok) close();
    },
  },
  h('div', { class: 'dialog-head' }, h('h2', { id: 'acct-add-title' }, tr('Thêm tài khoản')), h('button', { type: 'button', class: 'btn ghost icon', 'aria-label': tr('Đóng'), onclick: close }, icon('x', { size: 16 }))),
  h('label', { class: 'field' }, tr('Loại agent'), kind),
  h('label', { class: 'field' }, tr('Tên tài khoản'), name),
  keyField, urlField, modelField, note,
  h('div', { class: 'dialog-actions' },
    h('button', { type: 'button', class: 'btn', onclick: close }, tr('Huỷ')),
    submit));
  sync();
  dlg.append(form);
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  kind.focus();
}

async function addAccount(body, k) {
  let ok = false;
  await guard(async () => {
    S.ov = await api('profiles', { method: 'POST', body: { ...body, login: true } });
    ok = true;
    toast(body.apiKey ? tf`Đã thêm ${body.name} (${k?.title ?? k?.label ?? body.kind})`
      : tf`Đã thêm ${body.name}, đang mở cửa sổ đăng nhập`);
    renderAccounts();
  });
  return ok;
}

async function setAccountKey(p) {
  const v = await askText(tf`API key mới cho "${p.name}" (${p.kindLabel ?? p.provider}):`, '', { secret: true });
  if (!v || !v.trim()) return;
  await guard(async () => {
    S.ov = await api(`profiles/${encodeURIComponent(p.name)}/key`, { method: 'POST', body: { apiKey: v.trim() } });
    toast(tf`Đã lưu API key cho ${p.name}`);
    renderAccounts();
  });
}

async function loginAccount(name) {
  await guard(async () => {
    const p = S.ov?.profiles?.find((x) => x.name === name);
    const k = S.ov?.kinds?.find((x) => !x.backend && x.provider === p?.provider);
    S.ov = await api(`profiles/${encodeURIComponent(name)}/login`, { method: 'POST' });
    toast(k?.installed === false ? tf`Đang cài ${k.label} rồi mở đăng nhập cho ${name}` : tf`Đang mở cửa sổ đăng nhập cho ${name}`);
    renderAccounts();
  });
}

function renameButton(name) {
  return h('button', { class: 'btn ghost icon rename', type: 'button', title: tf`Đổi tên ${name}`, 'aria-label': tf`Đổi tên ${name}`, onclick: () => renameAccount(name) }, icon('pencil', { size: 13 }));
}

async function renameAccount(name) {
  const next = await askText(tf`Tên mới cho "${name}" (chữ, số, . _ -):`, name);
  if (!next || next.trim() === name) return;
  await guard(async () => {
    S.ov = await api(`profiles/${encodeURIComponent(name)}/rename`, { method: 'POST', body: { name: next.trim() } });
    toast(tf`Đã đổi ${name} → ${next.trim()}`);
    await loadChats();
    await refreshChat();
  });
}

async function resetAccount(name) {
  await guard(async () => {
    S.ov = await api('reset', { method: 'POST', body: { names: [name] } });
    // Reset only clears acm's own pause; an account the provider still limits stays paused.
    const still = S.ov.profiles?.find((p) => p.name === name)?.unavailable;
    if (still) toast(tf`${name} vẫn bị nhà cung cấp giới hạn: ${still}. Reset chỉ xoá trạng thái tạm nghỉ của acm, không trả lại quota.`, true);
    else toast(tf`Đã reset ${name}`);
    await refreshChat();
  });
}

async function toggleAccount(p) {
  await guard(async () => {
    S.ov = await api(`profiles/${encodeURIComponent(p.name)}`, { method: 'PATCH', body: { enabled: !p.enabled } });
    await refreshChat();
  });
}

async function refreshChat() {
  if (S.chat) {
    const d = await api(`chats/${encodeURIComponent(S.chat.id)}`);
    S.chat = d.chat;
  }
  renderAccounts(); renderChatHead(); renderChatSettings();
  if ($('#settings').open) renderSettings();
}

async function refreshQuota() {
  const label = () => $('#btn-quota span');
  if ($('#btn-quota')) { $('#btn-quota').disabled = true; label().textContent = tr('Đang lấy…'); }
  await guard(async () => {
    S.ov = await api('quota/refresh', { method: 'POST' });
    await refreshChat();
  });
  if ($('#btn-quota')) { $('#btn-quota').disabled = false; label().textContent = tr('Làm mới quota'); }
}

/* ---------------- per-chat settings ---------------- */

function modelInfo(providerId, model) {
  return model ? (S.ov?.models?.[providerId] ?? []).find((m) => m.id === model) ?? null : null;
}

/** Levels the given model accepts (from the Codex catalogue), else every level of the platform. */
function effortsFor(providerId, model) {
  return modelInfo(providerId, model)?.efforts ?? S.ov?.providers[providerId]?.efforts ?? [];
}

/** Model picker: catalogue list + "default" + "type another id". */
function modelSelect(providerId, value, onchange, emptyLabel = tr('mặc định')) {
  const list = S.ov?.models?.[providerId] ?? [];
  const known = list.some((m) => m.id === value);
  const sel = h('select', { 'aria-label': 'Model' },
    h('option', { value: '' }, emptyLabel),
    ...list.map((m) => h('option', { value: m.id, selected: m.id === value, title: m.description ?? '' }, m.label === m.id ? m.id : `${m.label} · ${m.id}`)),
    value && !known ? h('option', { value, selected: true }, tf`${value} (tự nhập)`) : null,
    h('option', { value: '__custom' }, tr('Nhập tên model khác…')));
  sel.addEventListener('change', async () => {
    if (sel.value === '__custom') {
      const typed = await askText(tr('Tên model (id đầy đủ hoặc alias):'), value ?? '');
      if (typed && typed.trim()) onchange(typed.trim());
      else sel.value = value ?? '';
      return;
    }
    onchange(sel.value || null);
  });
  return sel;
}

function effortSelect(providerId, value, onchange, emptyLabel = tr('mặc định'), model = null) {
  const efforts = effortsFor(providerId, model);
  const sel = h('select', { onchange: (e) => onchange(e.target.value || null) },
    h('option', { value: '' }, emptyLabel),
    ...efforts.map((e) => h('option', { value: e, selected: e === value }, e)),
    value && !efforts.includes(value) ? h('option', { value, selected: true }, tf`${value} (model này không hỗ trợ, sẽ tự hạ)`) : null);
  return sel;
}

/* ---------------- "this chat" environment box (like the Claude app's side panel) ---------------- */

const fmtTok = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
async function loadEnv() {
  const id = S.chat?.id;
  if (!id) return;
  try {
    const env = await api(`chats/${encodeURIComponent(id)}/env`);
    if (S.chat?.id !== id) return;
    S.env = { chatId: id, ...env };
  } catch { S.env = { chatId: id, instructions: [], memory: { count: 0 }, outputs: [] }; }
  renderEnvBox();
}

async function showMemory() {
  const { files } = await api(`chats/${encodeURIComponent(S.chat.id)}/memory`);
  const dlg = h('dialog', { class: 'mem-dialog', 'aria-label': tr('Bộ nhớ của Claude cho dự án này') });
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.append(
    h('div', { class: 'dlg-head' }, h('h2', {}, tr('Bộ nhớ của Claude')), h('button', { type: 'button', class: 'btn ghost icon', 'aria-label': tr('Đóng'), onclick: close }, icon('x', { size: 16 }))),
    h('p', { class: 'hint' }, tr('Những điều Claude tự ghi nhớ về dự án này qua các phiên. Chỉ xem, ACVX không sửa.')),
    files.length ? h('div', { class: 'mem-list' }, files.map((f) => h('details', { open: f.name === 'MEMORY.md' },
      h('summary', {}, f.name), h('div', { class: 'md', html: markdown(f.text.replace(/^---[\s\S]*?---\n/, '')) }))))
      : h('p', {}, tr('Chưa có ghi nhớ nào.')));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

async function addInstructions(name) {
  await guard(async () => {
    const title = name === 'AGENTS.md' ? '# Hướng dẫn cho Codex' : '# Hướng dẫn cho Claude';
    await api(`chats/${encodeURIComponent(S.chat.id)}/file`, { method: 'PUT', body: { path: name, create: true, text: `${title}\n\n- \n` } });
    await loadEnv();
    viewer.edit(name);
  });
}

function envRow(ic, label, value, { onclick, action, title } = {}) {
  const main = [icon(ic, { size: 15 }), h('span', { class: 'env-label' }, label), value != null ? h('span', { class: 'env-value', title: title ?? (typeof value === 'string' ? value : null) }, value) : null];
  return h('div', { class: 'env-row' }, onclick ? h('button', { type: 'button', class: 'env-main', onclick }, ...main) : h('div', { class: 'env-main' }, ...main), action ?? null);
}

const tasks = chatTasks();
/** Stop one command or subagent of this chat's running turn; the turn goes on. */
async function stopTask(stop) {
  try {
    const { ok } = await api(`chats/${encodeURIComponent(S.chat.id)}/task-stop`, { method: 'POST', body: { stop } });
    if (!ok) toast(tr('Chưa dừng được tác vụ này'), true);
    return ok;
  } catch (e) { toast(e.message, true); return false; }
}
const renderTasks = () => drawTasks(h, $('#chat-tasks'), S.chat ? tasks.of(S.chat.id, S.transcript) : { running: [], over: [] }, stopTask);
setInterval(() => { if (!document.hidden && S.streams?.has(S.chat?.id)) renderTasks(); }, 1000);

function renderEnvBox() {
  const box = $('#chat-env');
  if (!box) return;
  renderTasks();
  box.replaceChildren();
  const chat = S.chat;
  if (!chat || !S.ov) { box.hidden = true; return; }
  box.hidden = false;
  const env = S.env?.chatId === chat.id ? S.env : null;
  const cwd = chat.cwd ?? '';
  const proj = S.projects.find((p) => p.key === folderKey(cwd));

  // Environment
  const sec = h('section', { class: 'env-sec' }, h('h3', {}, tr('Môi trường')));
  const who = chat.running ? (chat.current ?? chat.next?.name) : chat.next?.name;
  sec.append(envRow('laptop', tr('Tài khoản'), who ? `${who}${chat.pinned ? tr(' (cố định)') : ''}` : tr('chưa có')));
  sec.append(envRow('folder', (proj?.name ?? proj?.autoName ?? baseName(cwd)) || tr('Thư mục'), cwd, { onclick: () => viewer.open(''), title: tf`${cwd}\nBấm để xem file` }));
  const ins = env?.instructions ?? [];
  const have = ins.filter((x) => x.exists);
  sec.append(envRow('file', tr('Hướng dẫn'), have.length ? have.map((x) => x.name).join(', ') : null, {
    onclick: have.length ? () => viewer.open(have[0].name) : null,
    action: have.length ? null : h('button', { type: 'button', class: 'btn ghost small', title: tr('Tạo CLAUDE.md: Claude đọc file này mỗi lượt'), onclick: () => addInstructions('CLAUDE.md') }, tr('Thêm')),
  }));
  const mem = env?.memory?.count ?? 0;
  sec.append(envRow('brain', tr('Bộ nhớ'), mem ? tf`${mem} ghi nhớ` : tr('trống'), { onclick: mem ? () => guard(showMemory) : null }));
  const br = (S.browsers ?? []).find((x) => x.id === chat.browser);
  sec.append(envRow('globe', tr('Trình duyệt'), br ? br.name : tr('không dùng'), { onclick: () => $('#toggle-browser')?.click() }));
  box.append(sec);

  // Context
  const ctx = chat.context;
  const ctxSec = h('section', { class: 'env-sec' });
  if (ctx?.used && ctx.window) {
    const pct = Math.min(100, Math.round((ctx.used / ctx.window) * 100));
    const level = pct >= 85 ? 'hot' : pct >= 60 ? 'warm' : '';
    ctxSec.append(h('div', { class: 'env-row ctx', title: tf`${fmtTok(ctx.used)} / ${fmtTok(ctx.window)} token${ctx.approx ? tr(' (ước tính)') : ''} · ${ctx.profile ?? ''} · cập nhật ${fmtTime(ctx.at)}` },
      h('div', { class: 'env-main' }, h('span', { class: 'env-label strong' }, tr('Ngữ cảnh')), h('span', { class: 'env-value' }, `${ctx.approx ? '≈' : ''}${pct}%`),
        h('span', { class: `ctx-bar ${level}`, role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct), 'aria-label': tr('Ngữ cảnh đã dùng') }, h('span', { style: `width:${pct}%` })))));
    if (pct >= 85) ctxSec.append(h('p', { class: 'hint' }, tr('Gần đầy: agent sẽ tự tóm tắt bớt. Nên mở chat mới cho việc khác.')));
  } else {
    ctxSec.append(envRow('gauge', tr('Ngữ cảnh'), tr('chưa có lượt nào')));
  }
  box.append(ctxSec);

  // Connectors
  const mcp = (S.ov.mcp ?? []).filter((s) => s.enabled !== false);
  const conSec = h('details', { class: 'env-sec env-fold' },
    h('summary', {}, h('span', { class: 'strong' }, tr('Kết nối')), icon('chevronRight', { size: 14 }), h('span', { class: 'env-value' }, tf`${mcp.length + (br ? 1 : 0)} đang bật`)));
  const list = h('div', { class: 'env-list' });
  if (br) list.append(envRow('globe', tf`Trình duyệt ${br.name}`, 'acm_browser'));
  for (const s of mcp) list.append(envRow('plug', s.name, (s.targets ?? []).join(', ') || null));
  list.append(h('button', { type: 'button', class: 'btn ghost small', onclick: () => openSettings('library') }, tr('Quản lý MCP và skill…')));
  conSec.append(list);
  box.append(conSec);

  // Outputs
  const outs = env?.outputs ?? [];
  const outSec = h('section', { class: 'env-sec' }, h('h3', {}, tr('File đã tạo / sửa')));
  if (!outs.length) outSec.append(h('p', { class: 'hint' }, tr('Chưa có file nào trong chat này.')));
  const LIM = 6;
  const showAll = S.envAllOutputs === chat.id;
  for (const o of showAll ? outs : outs.slice(0, LIM)) {
    const rel = relInside(cwd, o.path);
    const when = tf`${o.tool === 'Write' ? tr('tạo/ghi') : tr('sửa')} lúc ${fmtTime(o.at)}`;
    // files outside the chat folder are not served by the viewer
    outSec.append(rel == null
      ? envRow('code', baseName(o.path), tr('ngoài dự án'), { title: tf`${o.path}\n${when}\nNgoài thư mục của chat nên không mở trong ACVX` })
      : envRow('code', baseName(o.path), null, { onclick: () => viewer.open(rel), title: `${o.path}\n${when}` }));
  }
  if (outs.length > LIM) {
    outSec.append(h('button', { type: 'button', class: 'btn ghost small env-more', onclick: () => { S.envAllOutputs = showAll ? null : chat.id; renderEnvBox(); } },
      showAll ? tr('Thu gọn') : tf`Hiện thêm ${outs.length - LIM}`));
  }
  box.append(outSec);
}

/** Path relative to the chat folder, or null when it is outside it. */
function relInside(root, p) {
  const norm = (x) => String(x).replace(/\\/g, '/').replace(/\/+$/, '');
  const r = norm(root).toLowerCase();
  const full = norm(p);
  if (!/^([a-z]:|\/)/i.test(full)) return full; // already relative
  return full.toLowerCase().startsWith(`${r}/`) ? full.slice(r.length + 1) : null;
}

function renderChatSettings() {
  const box = $('#chat-settings');
  box.replaceChildren();
  renderEnvBox();
  if (!S.chat || !S.ov) {
    box.append(h('p', { class: 'hint' }, tr('Mở một chat để chỉnh.')));
    return;
  }
  const chat = S.chat;
  const pa = chat.projectAccounts;
  box.append(h('p', { class: 'hint proj-acc-hint' },
    pa ? tf`Dự án: ${pa.only ? tr('chỉ dùng') : tr('ưu tiên')} ${pa.use.join(', ')}. ` : tr('Dự án: theo thứ tự chung.') + ' ',
    h('button', { type: 'button', class: 'linkish', onclick: () => editProjectAccounts(chat.cwd, pa) }, tr('Đổi…'))));
  box.append(h('p', { class: 'hint proj-acc-hint' }, tr('Kiểm chứng:'), ' ', chat.projectCheck ? h('span', { class: 'mono' }, chat.projectCheck.command) : tr('chưa đặt lệnh kiểm tra.'), ' ',
    h('button', { type: 'button', class: 'linkish', onclick: () => editProjectCheck(chat.cwd, renderMessages) }, tr('Đổi…'))));
  box.append(h('p', { class: 'hint proj-acc-hint' }, tr('Quy trình:'), ' ', h('button', { type: 'button', class: 'linkish', onclick: () => guard(flows.startDialog) }, tr('Chạy quy trình…'))));
  box.append(teamSettings(chat));
  box.append(scheduleSettings(chat));
  const vendors = Object.entries(chat.vendors ?? {});
  if (vendors.length) {
    // technical session ids: useful when debugging, folded away otherwise (fold survives re-renders)
    box.append(h('details', { class: 'chat-adv', open: Boolean(S.chatAdvOpen), ontoggle: (e) => { S.chatAdvOpen = e.target.open; } },
      h('summary', {}, h('span', { class: 'hint' }, `${tr('Phiên đồng bộ')} (${vendors.length})`)),
      h('div', { class: 'acct-detail mono' }, ...vendors.map(([p, v]) => h('div', {}, tf`${p}: ${String(v.id).slice(0, 13)}… · đồng bộ ${v.synced}`)))));
  }
}

async function setChatAccount(name) {
  await guard(async () => {
    const r = await api(`chats/${encodeURIComponent(S.chat.id)}`, { method: 'PATCH', body: { profile: name || null } });
    S.chat = r.chat;
    renderChatHead(); renderAccounts();
  });
}

async function setOverride(providerId, patch) {
  await guard(async () => {
    const r = await api(`chats/${encodeURIComponent(S.chat.id)}`, { method: 'PATCH', body: { overrides: { [providerId]: patch } } });
    S.chat = r.chat;
    renderChatHead(); renderChatSettings();
    if (!$('#agent-menu').hidden) { renderAgentMenu(); $('#agent-menu .am-sec .perm-item.on')?.focus(); }
  });
}

/* ---------------- agent / model / effort picker (composer corner, like the Claude app) ---------------- */

const shortModel = (providerId, id) => {
  if (!id) return null;
  const m = modelInfo(providerId, id);
  return m?.label && m.label !== m.id ? m.label : id;
};
const usedOf = (p) => {
  const ws = p.quota?.windows ?? [];
  return ws.length ? Math.max(...ws.map((w) => Number(w.usedPercent) || 0)) : null;
};

/** Provider the picker's model/effort apply to: the one chosen in the menu, else the next agent's. */
function pickerProvider() {
  const ids = Object.keys(S.ov?.providers ?? {});
  if (S.pickProv && ids.includes(S.pickProv)) return S.pickProv;
  return S.chat?.next?.provider ?? providerOf(S.chat?.current) ?? ids[0];
}

function renderAgentBtn() {
  const btn = $('#agent-btn');
  if (!btn) return;
  const chat = S.chat;
  btn.hidden = !chat || !S.ov || chat.team?.effective === 'always';
  if (btn.hidden) { if (!$('#agent-menu').hidden) closeAgentMenu(); return; }
  const prov = chat.next?.provider ?? providerOf(chat.current) ?? '';
  const o = chat.overrides?.byProvider?.[prov] ?? {};
  const model = shortModel(prov, chat.next?.model ?? o.model) ?? tr('Model mặc định');
  const effort = chat.next?.effort ?? o.effort;
  const who = chat.pinned ? chat.current : tr('Tự động');
  btn.replaceChildren(
    h('i', { class: `dot ${prov}` }),
    h('span', { class: 'mb-who' }, who),
    h('span', { class: 'mb-sep' }, '·'),
    h('span', { class: 'mb-model' }, model),
    ...(effort ? [h('span', { class: 'mb-effort' }, effort)] : []),
    icon('chevronDown', { size: 12 }));
  btn.setAttribute('aria-label', tf`Agent ${who}, model ${model}${effort ? `, effort ${effort}` : ''}. Bấm để đổi`);
}

/** One reason of suggest.mjs in words. */
function suggestWhy(r, { name, instead }) {
  if (r.code === 'can') return r.what.includes('browser') ? tf`${instead} không dùng được trình duyệt của chat này` : tf`${instead} không hỏi bạn được trước khi sửa file`;
  if (r.code === 'history') return tf`Trong dự án này, thay đổi qua được kiểm tra: ${name} ${r.good}/${r.judged}, ${instead} ${r.nextGood}/${r.nextJudged}`;
  if (r.code === 'quota') return tf`Quota đã dùng: ${name} ${r.used}%, ${instead} ${r.nextUsed}%`;
  return tf`Chi phí mỗi lượt sửa file: ${name} $${r.cost.toFixed(2)}, ${instead} $${r.nextCost.toFixed(2)}`;
}

async function loadSuggestion() {
  const id = S.chat?.id;
  if (!id || S.chat.pinned) return;
  let found = null;
  try { found = (await api(`chats/${encodeURIComponent(id)}/suggest`)).suggestion; } catch { /* only a hint */ }
  if (S.chat?.id !== id) return;
  const was = JSON.stringify(S.suggest?.chat === id ? S.suggest.found : null);
  S.suggest = { chat: id, found };
  if (JSON.stringify(found) === was || $('#agent-menu').hidden) return;
  const at = [...$('#agent-menu').querySelectorAll('button')].indexOf(document.activeElement);
  renderAgentMenu();
  // the row went in above the others: the keyboard stays on the one it was on
  if (at >= 0) $('#agent-menu').querySelectorAll('button')[at + (found ? 1 : 0) - (was === 'null' ? 0 : 1)]?.focus();
}

function renderAgentMenu() {
  const menu = $('#agent-menu');
  const chat = S.chat;
  if (!chat || !S.ov) { closeAgentMenu(); return; }
  const item = (on, main, desc, onclick, extra = null, lead = null) => h('button', {
    type: 'button', role: 'menuitemradio', class: `perm-item${on ? ' on' : ''}`, 'aria-checked': String(on), onclick,
  }, lead, h('span', { class: 'perm-text' }, h('span', { class: 'perm-label' }, main), desc ? h('span', { class: 'perm-desc' }, desc) : null),
  extra, on ? icon('check', { size: 14 }) : h('span', { class: 'am-check' }));

  // Agent
  const agents = [item(!chat.pinned, tr('Tự động'), tr('Theo thứ tự ưu tiên, tự đổi khi hết quota'), () => { closeAgentMenu(); setChatAccount(''); }, null, icon('sparkle', { size: 15 }))];
  for (const p of S.ov.profiles.filter((x) => x.enabled)) {
    const [cls, label] = stateOf(p);
    const used = usedOf(p);
    const meter = used == null ? null : h('span', { class: `am-quota${used >= 90 ? ' high' : used >= 70 ? ' mid' : ''}`, title: tr('Quota đã dùng (cửa sổ cao nhất)') },
      h('span', { class: 'am-bar' }, h('i', { style: `width:${Math.min(100, Math.round(used))}%` })), `${Math.round(used)}%`);
    agents.push(item(chat.pinned && chat.current === p.name, p.name,
      cls === 'ok' ? [p.kindLabel ?? S.ov.providers[p.provider]?.label, p.identity?.email].filter(Boolean).join(' · ') : label,
      () => { closeAgentMenu(); setChatAccount(p.name); }, meter, h('i', { class: dotOf(p) })));
  }

  // another account that would suit this chat better, with why; only you switch
  const hint = !chat.pinned && S.suggest?.chat === chat.id ? S.suggest.found : null;
  if (hint && hint.instead === chat.next?.name && S.ov.profiles.some((p) => p.enabled && p.name === hint.name)) {
    agents.unshift(h('button', { type: 'button', role: 'menuitem', class: 'perm-item am-suggest', onclick: () => { closeAgentMenu(); setChatAccount(hint.name); } },
      icon('sparkle', { size: 15 }),
      h('span', { class: 'perm-text' }, h('span', { class: 'perm-label' }, tf`Gợi ý: dùng ${hint.name} thay ${hint.instead}`),
        ...hint.reasons.map((r) => h('span', { class: 'perm-desc' }, suggestWhy(r, hint))),
        hint.handoff ? h('span', { class: 'perm-desc' }, tr('Khác nền tảng: agent mới nhận bản tóm tắt cuộc trò chuyện.')) : null)));
  }

  // Model + effort for one platform (chosen agent's by default)
  const prov = pickerProvider();
  const pinfo = S.ov.providers[prov] ?? {};
  const o = chat.overrides?.byProvider?.[prov] ?? {};
  const withAcct = Object.keys(S.ov.providers).filter((id) => S.ov.profiles.some((p) => p.provider === id));
  const provIds = withAcct.length ? withAcct : Object.keys(S.ov.providers);
  const provSeg = provIds.length > 1 ? h('span', { class: 'seg am-prov', role: 'group', 'aria-label': tr('Nền tảng') }, ...provIds.map((id) =>
    h('button', { type: 'button', class: id === prov ? 'on' : '', 'aria-pressed': String(id === prov), onclick: (e) => { e.stopPropagation(); S.pickProv = id; renderAgentMenu(); } }, S.ov.providers[id].label))) : null;
  const list = S.ov.models?.[prov] ?? [];
  const models = [item(!o.model, tr('Mặc định'), pinfo.model ? tf`Theo tài khoản / nền tảng (${shortModel(prov, pinfo.model)})` : tr('Theo tài khoản / nền tảng'), () => setOverride(prov, { model: null }))];
  for (const m of list) models.push(item(o.model === m.id, m.label === m.id ? m.id : m.label, m.description ?? (m.label === m.id ? null : m.id), () => setOverride(prov, { model: m.id })));
  if (o.model && !list.some((m) => m.id === o.model)) models.push(item(true, o.model, tr('Tự nhập'), () => {}));
  models.push(item(false, tr('Nhập tên model khác…'), null, async () => {
    const typed = await askText(tr('Tên model (id đầy đủ hoặc alias):'), o.model ?? '');
    if (typed && typed.trim()) setOverride(prov, { model: typed.trim() });
  }, null, icon('pencil', { size: 14 })));

  const efforts = effortsFor(prov, o.model ?? pinfo.model);
  const effortSeg = h('div', { class: 'seg am-effort', role: 'radiogroup', 'aria-label': 'Effort' },
    ...[[null, tr('Mặc định')], ...efforts.map((e) => [e, e])].map(([v, l]) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String((o.effort ?? null) === v), class: (o.effort ?? null) === v ? 'on' : '',
      onclick: () => setOverride(prov, { effort: v }),
    }, l)));

  // each section is a labelled group, so screen readers announce "Agent / Model / Effort"
  const sec = (label, ...kids) => h('div', { class: 'am-sec', role: 'group', 'aria-label': label }, ...kids);
  menu.replaceChildren(
    sec('Agent', h('div', { class: 'am-head' }, 'Agent'), ...agents),
    sec('Model', h('div', { class: 'am-head' }, h('span', {}, 'Model'), provSeg), ...models),
    sec('Effort', h('div', { class: 'am-head' }, h('span', {}, 'Effort'),
      o.effort && efforts.length && !efforts.includes(o.effort) ? h('span', { class: 'hint' }, tf`${o.effort}: model này không hỗ trợ, sẽ tự hạ`) : null),
    efforts.length ? effortSeg : h('p', { class: 'hint am-pad' }, tr('Model này không chỉnh effort.'))),
    h('div', { class: 'am-foot' }, h('button', { type: 'button', class: 'linkish', onclick: () => { closeAgentMenu(); openSettings('accounts'); } }, tr('Quota và tài khoản…')),
      h('button', { type: 'button', class: 'linkish', onclick: () => { closeAgentMenu(); openSettings('learning'); } }, `${tr('Bộ nhớ')}…`),
      h('button', { type: 'button', class: 'linkish', onclick: () => { closeAgentMenu(); openHandoff(chat.id); } }, tr('Ràng buộc khi bàn giao…'))));
}

/** What an agent that takes the chat over is told: your limits (yours to change) and the whole brief. */
async function openHandoff(chatId, done = null) {
  const d = await guard(() => api(`chats/${encodeURIComponent(chatId)}/handoff`));
  if (!d) return;
  const limits = h('textarea', { rows: 8, maxlength: 4000 });
  limits.value = d.limits.join('\n');
  const dlg = h('dialog', { class: 'small-dialog', 'aria-labelledby': 'handoff-title' });
  const save = async (keep) => { await guard(async () => { await api(`chats/${encodeURIComponent(chatId)}`, { method: 'PATCH', body: { keep } }); dlg.close(); }); };
  dlg.append(h('form', { class: 'dialog-form', onsubmit: (e) => { e.preventDefault(); save(limits.value); } },
    h('div', { class: 'dialog-head' }, h('h2', { id: 'handoff-title' }, tr('Ràng buộc khi bàn giao')), h('button', { type: 'button', class: 'btn ghost icon', 'aria-label': tr('Đóng'), onclick: () => dlg.close() }, icon('x', { size: 16 }))),
    h('p', { class: 'hint' }, tr('Agent tiếp quản chat này luôn nhận các dòng dưới đây. Mỗi dòng một ràng buộc.')),
    d.missing.length ? h('p', { class: 'warn-ink' }, tf`Không đủ chỗ cho ${d.missing.length} dòng đầu. Hãy rút gọn danh sách.`) : null,
    h('label', { class: 'field' }, tr('Ràng buộc'), limits),
    d.text ? h('details', {}, h('summary', {}, tr('Xem toàn bộ bản bàn giao')), h('pre', { style: 'max-height:40vh;overflow:auto;white-space:pre-wrap' }, d.text)) : null,
    h('div', { class: 'dialog-actions' },
      d.own ? h('button', { type: 'button', class: 'btn', onclick: () => save(null) }, tr('Lấy lại từ tin nhắn')) : null,
      h('button', { class: 'btn primary', type: 'submit' }, tr('Lưu')))));
  dlg.addEventListener('close', () => { dlg.remove(); done?.(); });
  document.body.append(dlg);
  dlg.showModal();
  limits.focus();
}

function openAgentMenu() {
  if (!S.chat || !S.ov || $('#agent-btn').hidden) return;
  S.pickProv = null;
  renderAgentMenu();
  const menu = $('#agent-menu');
  menu.hidden = false;
  $('#agent-btn').setAttribute('aria-expanded', 'true');
  menu.querySelector('.perm-item.on')?.focus();
  loadSuggestion();
}
function closeAgentMenu() {
  const menu = $('#agent-menu');
  if (!menu) return;
  menu.hidden = true;
  $('#agent-btn').setAttribute('aria-expanded', 'false');
}

/* ---------------- settings dialog ---------------- */

async function patchAndRefresh(path, body) {
  await guard(async () => {
    S.ov = await api(path, { method: 'PATCH', body });
    await refreshChat();
  });
}

const SETTINGS_TABS = [
  { id: 'accounts', label: 'Tài khoản & model', icon: 'laptop' },
  { id: 'pool', label: 'Điều phối', icon: 'listChecks' },
  { id: 'saver', label: 'Ngữ cảnh & chi phí', icon: 'gauge' },
  { id: 'appearance', label: 'Giao diện', icon: 'eye' },
  { id: 'stats', label: 'Báo cáo', icon: 'gauge' },
  { id: 'transfer', label: 'Dữ liệu & chuyển máy', icon: 'copy' },
  { id: 'updates', label: 'Cập nhật ứng dụng', icon: 'arrowDown' },
  // not needed to chat: folded under "Nâng cao"
  { id: 'team', label: 'Nhóm agent', icon: 'listChecks', adv: true },
  { id: 'flows', label: 'Quy trình', icon: 'retry', adv: true },
  { id: 'library', label: 'Skill & MCP', icon: 'plug', adv: true },
  { id: 'browsers', label: 'Trình duyệt', icon: 'globe', adv: true },
  { id: 'remote', label: 'Điện thoại', icon: 'phone', adv: true },
  { id: 'learning', label: 'Tự học', icon: 'brain', adv: true },
];

/** Tabs that were folded into another one: old links still land on the right page. */
const SETTINGS_ALIAS = { platforms: 'accounts', history: 'transfer' };

/** Full-screen settings, like the Claude app: a section list on the left, one section at a time. */
function openSettings(tab) {
  if (tab) S.setTab = SETTINGS_ALIAS[tab] ?? tab;
  if (SETTINGS_TABS.find((t) => t.id === S.setTab)?.adv) S.setAdvOpen = true;
  renderSettings();
  const dlg = $('#settings');
  if (!dlg.open) dlg.showModal();
  $('#settings-nav .fs-tab.on')?.focus();
}

function renderSettings() {
  if (!S.ov) return;
  const tab = SETTINGS_TABS.find((t) => t.id === S.setTab) ?? SETTINGS_TABS[0];
  S.setTab = tab.id;
  const advOpen = S.setAdvOpen ??= localStorage.getItem('acm.setAdv') === '1';
  const tabButton = (t) => h('button', {
    type: 'button', role: 'tab', class: `fs-tab${t.id === tab.id ? ' on' : ''}`, 'aria-selected': String(t.id === tab.id),
    onclick: () => { if (S.setTab !== t.id) { S.setTab = t.id; renderSettings(); $('#settings-body').scrollTop = 0; } },
  }, icon(t.icon, { size: 15 }), h('span', {}, tr(t.label)),
    t.id === 'updates' && window.acvxUpdates?.available ? h('span', { class: 'update-dot', 'aria-label': tr('Đã có bản mới') }) : null);
  const advHasFocus = document.activeElement?.classList.contains('fs-more');
  const more = h('button', {
    type: 'button', class: 'fs-more', 'aria-expanded': String(advOpen),
    onclick: () => {
      S.setAdvOpen = !advOpen;
      localStorage.setItem('acm.setAdv', S.setAdvOpen ? '1' : '0');
      if (!S.setAdvOpen && tab.adv) S.setTab = SETTINGS_TABS[0].id; // the open section would be out of sight
      renderSettings();
    },
  }, icon(advOpen ? 'chevronDown' : 'chevronRight', { size: 14 }), h('span', {}, tr('Nâng cao')));
  $('#settings-nav').replaceChildren(...SETTINGS_TABS.filter((t) => !t.adv).map(tabButton), more, ...(advOpen ? SETTINGS_TABS.filter((t) => t.adv).map(tabButton) : []));
  if (advHasFocus) more.focus();
  const nav = $('#settings-nav');
  if (!nav.dataset.keys) {
    nav.dataset.keys = '1';
    nav.addEventListener('keydown', (e) => {
      const shown = SETTINGS_TABS.filter((t) => !t.adv || S.setAdvOpen);
      const i = shown.findIndex((t) => t.id === S.setTab);
      const j = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: shown.length - 1 }[e.key];
      if (j === undefined || e.target.classList.contains('fs-more')) return;
      e.preventDefault();
      S.setTab = shown[(j + shown.length) % shown.length].id;
      renderSettings();
      $('#settings-body').scrollTop = 0;
      nav.querySelector('.fs-tab.on')?.focus();
    });
  }
  for (const b of nav.querySelectorAll('.fs-tab')) b.tabIndex = b.classList.contains('on') ? 0 : -1;
  // a quiet line at the foot of the section list, outside the tabs
  let support = $('#settings .fs-support');
  if (!support) {
    support = h('button', { type: 'button', class: 'fs-support', onclick: showSupport });
    nav.closest('.fs-nav').append(support);
  }
  support.replaceChildren(h('span', { 'aria-hidden': 'true' }, '☕'), h('span', {}, tr('Mời mình ly cà phê')));
  $('#settings-title').textContent = tr(tab.label);
  const tools = $('#settings-tools');
  tools.replaceChildren();
  const body = $('#settings-body');
  // stats keep their own range and only reload when asked: polls must not wipe them
  if (tab.id === 'stats') {
    if (body.dataset.tab !== 'stats') { body.dataset.tab = 'stats'; body.replaceChildren(h('p', { class: 'hint' }, tr('Đang tải…'))); renderStats(body, S.statsDays ?? 30); }
    return;
  }
  if (tab.id === 'learning') {
    if (body.dataset.tab === 'learning' && body.firstElementChild?.childElementCount && $('#settings').open) return;
    body.dataset.tab = 'learning';
    const panel = h('div', { class: 'fs-inner fs-learning' });
    body.replaceChildren(panel);
    guard(() => learningSettings(panel, { h, api, guard, chat: S.chat, lang: locale(), askYes, openLimits: openHandoff }));
    return;
  }
  if (tab.id === 'flows') {
    if (body.dataset.tab === 'flows' && body.firstElementChild?.childElementCount && $('#settings').open) return; // what you are writing stays
    body.dataset.tab = 'flows';
    const panel = h('div', { class: 'fs-inner fs-flows' });
    body.replaceChildren(panel);
    guard(() => flows.settings(panel));
    return;
  }
  if (tab.id === 'remote') {
    if (body.dataset.tab === 'remote' && body.firstElementChild) return;
    body.dataset.tab = 'remote';
    const panel = h('div', { class: 'fs-inner fs-remote' });
    body.replaceChildren(panel);
    remoteSettings(panel, { h, api, guard, chat: S.chat });
    return;
  }
  body.dataset.tab = tab.id;
  body.replaceChildren();
  const inner = h('div', { class: `fs-inner fs-${tab.id}` });
  body.append(inner);
  ({ accounts: settingsAccounts, pool: settingsPool, team: settingsTeam, library: settingsLibrary, browsers: settingsBrowsers, transfer: settingsTransfer, appearance: settingsAppearance, saver: settingsSaver, updates: settingsUpdates })[tab.id](inner, tools);
}

/** App updates. Only the desktop app can update itself: its window script provides window.acvxUpdates. */
function settingsUpdates(body) {
  const U = window.acvxUpdates;
  if (!U) {
    body.append(h('section', {}, h('h3', {}, tr('Phiên bản đang dùng')),
      h('p', { class: 'hint' }, tr('Bạn đang mở ACVX trong trình duyệt. Chỉ ứng dụng desktop tự cập nhật được; tải bản mới tại trang phát hành.')),
      h('a', { class: 'btn', href: 'https://github.com/a365ngay/ACVX/releases/latest', target: '_blank', rel: 'noopener noreferrer' }, tr('Mở trang phát hành'))));
    return;
  }
  const card = h('div', { class: `update-card${U.available ? ' ready' : ''}` },
    h('div', {}, h('small', {}, tr('Phiên bản đang dùng')), h('strong', {}, U.current)),
    U.available ? h('div', {}, h('small', {}, tr('Đã có bản mới')), h('strong', {}, U.available)) : null);
  const action = U.busy
    ? h('p', { class: 'hint' }, tr('Đang tải bản cập nhật, xem tiến trình ở góc dưới bên phải.'))
    : U.available
      ? h('button', { type: 'button', class: 'btn primary update-go', onclick: U.check }, icon('arrowDown', { size: 15 }), h('span', {}, tr('Cập nhật ngay')))
      : h('button', { type: 'button', class: 'btn update-go', onclick: U.check }, icon('refresh', { size: 15 }), h('span', {}, tr('Kiểm tra cập nhật')));
  body.append(h('section', {}, card, action,
    h('p', { class: 'hint' }, tr('ACVX tự kiểm tra bản mới khi mở và mỗi 6 giờ. Bản cập nhật được kiểm tra chữ ký trước khi cài. Hãy lưu công việc trước khi cập nhật vì ACVX sẽ khởi động lại.'))));
}

/** The home screen's update button: shown only when the desktop app has a new version ready. */
function syncUpdateButton() {
  const btn = $('#btn-update');
  if (!btn) return;
  const U = window.acvxUpdates;
  btn.hidden = !U?.available;
  if (btn.hidden) return;
  const label = U.busy ? tr('Đang cập nhật…') : tf`Cập nhật lên ${U.available}`;
  btn.querySelector('span').textContent = label;
  btn.title = U.busy ? tr('Đang tải bản cập nhật, xem tiến trình ở góc dưới bên phải.') : tf`Đang dùng ${U.current}. Bấm để tải và cài ${U.available}; ACVX sẽ khởi động lại.`;
  btn.disabled = Boolean(U.busy);
  btn.onclick = () => U.check();
}

// The desktop window reports a new version: badge Settings, show the home button and redraw the update section.
window.addEventListener('acvx:update-state', () => {
  $('#btn-settings')?.classList.toggle('has-update', Boolean(window.acvxUpdates?.available));
  syncUpdateButton();
  if ($('#settings')?.open) renderSettings();
});

const SUPPORT_ACCOUNT = { bank: 'TPBank', number: '0233 5658 901', name: 'HOANG VAN HONG', paypal: 'https://paypal.me/hoanghong26' };

/** "Buy me a coffee": the author's VietQR, opened only from the quiet link in Settings. */
function showSupport() {
  $('#support-dialog')?.remove();
  const digits = SUPPORT_ACCOUNT.number.replace(/s+/g, '');
  const copy = h('button', { type: 'button', class: 'btn small', onclick: () => navigator.clipboard.writeText(digits)
    .then(() => toast(tr('Đã chép số tài khoản')), () => toast(tr('Không chép được'), true)) }, icon('copy', { size: 13 }), tr('Chép số tài khoản'));
  const dlg = h('dialog', { id: 'support-dialog', class: 'small-dialog support-dialog', 'aria-labelledby': 'support-title' },
    h('div', { class: 'dialog-head' }, h('h2', { id: 'support-title' }, '☕ ', tr('Mời mình ly cà phê')),
      h('button', { class: 'btn ghost', type: 'button', 'aria-label': tr('Đóng'), onclick: () => dlg.close() }, '×')),
    h('div', { class: 'dialog-body' },
      h('p', { class: 'hint' }, tr('ACVX miễn phí và mã nguồn mở. Nếu ACVX giúp ích cho bạn, có thể mời mình ly cà phê. Cảm ơn bạn!')),
      h('img', { class: 'support-qr', src: 'img/support-qr.png', width: 190, height: 261, alt: tr('Mã QR chuyển khoản TPBank') }),
      h('p', { class: 'support-acct' }, h('b', {}, SUPPORT_ACCOUNT.bank), ' · ', h('b', {}, SUPPORT_ACCOUNT.number), ' · ', SUPPORT_ACCOUNT.name),
      h('p', { class: 'hint' }, tr('Quét bằng ứng dụng ngân hàng bất kỳ (VietQR / NAPAS 247).')),
      h('div', { class: 'support-actions' }, copy),
      h('p', { class: 'hint support-paypal' }, tr('Ở nước ngoài? Có thể ủng hộ qua PayPal:'), ' ',
        h('a', { href: SUPPORT_ACCOUNT.paypal, target: '_blank', rel: 'noopener noreferrer' }, SUPPORT_ACCOUNT.paypal.replace('https://', '')))));
  dlg.addEventListener('close', () => dlg.remove(), { once: true });
  document.body.append(dlg);
  dlg.showModal();
}

/** Settings › Giao diện: palette, light/dark mode, accent, text size, density, motion. Saved per machine (localStorage). */
function settingsAppearance(body) {
  const T = window.acmTheme;
  if (!T) { body.append(h('p', { class: 'hint' }, tr('Không tải được bộ giao diện (theme.js).'))); return; }
  const draw = () => {
    const cur = T.read();
    const live = T.apply(cur);
    const radio = (label, checked, onpick, extra = {}, ...kids) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(checked), 'aria-label': label, onclick: onpick, ...extra,
    }, ...kids);
    const seg = (name, value, opts, key) => h('div', { class: 'theme-seg', role: 'radiogroup', 'aria-label': name },
      opts.map(([v, label]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(value === v), class: value === v ? 'on' : '', onclick: () => T.set({ [key]: v }) }, label)));
    const card = (t) => {
      t = { ...t, name: tr(t.name), note: tr(t.note) };
      const active = t.scheme === 'light' ? cur.light === t.id : cur.dark === t.id;
      const shown = live.theme === t.id;
      const [desk, panel, raised, ink, acc] = t.c;
      const bar = (bg, w) => { const b = h('b'); b.style.background = bg; b.style.width = w; return b; };
      const col = (bg, ...bars) => { const i = h('i', {}, ...bars); i.style.background = bg; return i; };
      const mini = h('span', { class: 'tc-mini', 'aria-hidden': 'true' },
        col(panel, bar(acc, '80%'), bar(raised, '90%'), bar(raised, '70%'), bar(raised, '60%')),
        col(desk, bar(raised, '55%'), bar(ink, '75%'), bar(raised, '90%'), bar(raised, '40%')),
        col(panel, bar(ink, '60%'), bar(acc, '85%'), bar(raised, '70%')));
      mini.style.borderColor = raised;
      return radio(`${t.name} (${t.scheme === 'light' ? tr('sáng') : tr('tối')})`, active, () => {
        const patch = t.scheme === 'light' ? { light: t.id } : { dark: t.id };
        if (cur.mode !== 'system') patch.mode = t.scheme; // picking a palette shows it right away
        T.set(patch);
      }, { class: 'theme-card', title: `${t.name} · ${t.note}` },
      mini, h('span', { class: 'tc-name' }, h('span', { class: 'tc-title' }, active ? icon('check', { size: 13 }) : null, t.name),
        h('small', {}, `${t.scheme === 'light' ? tr('Sáng') : tr('Tối')}${shown ? ' · ' + tr('đang hiện') : ''}`)));
    };
    const swatch = (a) => {
      a = { ...a, name: tr(a.name) };
      const b = radio(a.name, cur.accent === a.id, () => T.set({ accent: a.id }), { class: `swatch${a.id === 'auto' ? ' auto' : ''}`, title: a.name });
      if (a.c) b.style.background = a.c;
      return b;
    };
    const size = h('input', { type: 'range', min: '12', max: '17', step: '1', value: String(cur.size), 'aria-label': tr('Cỡ chữ') });
    const sizeOut = h('span', { class: 'mono' }, `${cur.size}px`);
    size.addEventListener('input', () => { sizeOut.textContent = `${size.value}px`; T.set({ size: Number(size.value) }, { quiet: true }); });
    body.replaceChildren(
      h('section', { class: 'theme-section' }, h('h3', {}, tr('Ngôn ngữ')), languagePicker(h, changeLanguage)),
      h('section', { class: 'theme-section' }, h('h3', {}, tr('Chế độ')),
        seg(tr('Chế độ sáng tối'), cur.mode, [['system', tr('Theo hệ thống')], ['dark', tr('Tối')], ['light', tr('Sáng')]], 'mode'),
        h('p', { class: 'hint' }, cur.mode === 'system' ? tr('Tự đổi giữa chủ đề tối và sáng bên dưới theo cài đặt hệ thống.') : tr('Chọn "Theo hệ thống" để tự đổi theo hệ điều hành.'))),
      h('section', { class: 'theme-section' }, h('h3', {}, tr('Chủ đề')),
        h('p', { class: 'hint' }, tr('Chọn một chủ đề tối và một chủ đề sáng; chế độ ở trên quyết định cái nào đang hiện.')),
        h('div', { class: 'theme-grid', role: 'group', 'aria-label': tr('Chủ đề') }, T.THEMES.map(card))),
      h('section', { class: 'theme-section' }, h('h3', {}, tr('Màu nhấn')),
        h('div', { class: 'theme-row', role: 'radiogroup', 'aria-label': tr('Màu nhấn') }, T.ACCENTS.map(swatch),
          h('span', { class: 'hint' }, tr(T.ACCENTS.find((a) => a.id === cur.accent)?.name ?? '')))),
      h('section', { class: 'theme-section' }, h('h3', {}, tr('Cỡ chữ & mật độ')),
        h('div', { class: 'theme-row' }, size, sizeOut),
        seg(tr('Mật độ'), cur.density, [['compact', tr('Gọn')], ['normal', tr('Vừa')], ['comfy', tr('Thoáng')]], 'density')),
      h('section', { class: 'theme-section' }, h('h3', {}, tr('Chuyển động')),
        seg(tr('Chuyển động'), cur.motion, [['system', tr('Theo hệ thống')], ['full', tr('Đầy đủ')], ['reduce', tr('Giảm')]], 'motion'),
        h('p', { class: 'hint' }, tr('Giảm: tắt hiệu ứng trượt / mờ dần, hợp với máy yếu hoặc điều khiển từ xa.'))),
      h('div', {}, h('button', { type: 'button', class: 'btn small', onclick: () => T.set({ ...T.DEFAULTS }) }, tr('Về mặc định'))));
  };
  draw();
}
// The look changed (here, in another acm window, or Windows switched light/dark): keep the open page in sync.
addEventListener('acm-theme', () => {
  if (!$('#settings').open || S.setTab !== 'appearance') return;
  const body = $('#settings-body');
  const top = body.scrollTop;
  const label = document.activeElement?.closest?.('#settings-body [aria-label], #settings-body button')?.getAttribute('aria-label')
    ?? (body.contains(document.activeElement) ? document.activeElement.textContent : null);
  renderSettings();
  body.scrollTop = top; // re-rendering must not jump the page or drop keyboard focus
  if (label) [...body.querySelectorAll('button, input')].find((el) => (el.getAttribute('aria-label') ?? el.textContent) === label)?.focus({ preventScroll: true });
});

function settingsAccounts(body, tools) {
  const ov = S.ov;
  tools.append(h('button', { class: 'btn small with-icon', id: 'btn-quota', type: 'button', onclick: refreshQuota }, icon('refresh', { size: 13 }), h('span', {}, tr('Làm mới quota'))));
  body.append(h('section', {},
    h('div', { class: 'acct-head' },
      h('div', {}, h('h3', {}, tr('Quota từng tài khoản')), h('p', { id: 'accounts-summary', class: 'hint acct-summary', role: 'status' })),
      h('div', { id: 'acct-add-slot' })),
    h('div', { id: 'accounts', class: 'acct-grid' })));
  renderAccounts();
  settingsPlatforms(body);
  const seal = h('input', { type: 'checkbox', checked: Boolean(ov.secretStore), onchange: async () => {
    seal.disabled = true;
    await guard(async () => { S.ov = await api('secret-store', { method: 'PUT', body: { on: seal.checked } }); if (S.ov.keyProblems) throw new Error(tf`Nhập lại API key cho tài khoản này: ${S.ov.keyProblems}`); toast(tr('Đã chuyển API key')); });
    renderSettings();
  } });
  body.append(h('section', {}, h('h3', {}, tr('Nơi cất API key')),
    h('label', { class: 'check' }, seal, tr('Cất trong kho bí mật của hệ điều hành')),
    h('p', { class: 'hint' }, tr('Windows DPAPI, macOS Keychain hoặc keyring của Linux. Bật thì bản sao thư mục ACVX không mở được key; tắt thì key trở lại file chỉ mình bạn đọc được. Chuyển máy phải nhập lại key, như trước giờ.')),
    ov.keysInFiles?.length ? h('p', { class: 'hint warn', role: 'status' }, tf`Chưa đưa vào kho được, key vẫn nằm trong file: ${ov.keysInFiles.join(', ')}`) : null));
  settingsGuarantees(body);
  body.append(h('details', { class: 'fs-adv', open: S.acctCfgOpen ?? true, ontoggle: (e) => { S.acctCfgOpen = e.target.open; } },
    h('summary', {}, h('h3', { style: 'display:inline' }, tr('Cấu hình tài khoản')), h('span', { class: 'hint' }, tr(' · ưu tiên, model, effort, bật/tắt, gỡ'))),
    h('table', { class: 't' },
      h('tr', {}, h('th', {}, tr('Tên')), h('th', {}, tr('Ưu tiên')), h('th', {}, 'Model'), h('th', {}, 'Effort'), h('th', {}, tr('Bật')), h('th', {}, '')),
      ...ov.profiles.map((p) => {
        const path = `profiles/${encodeURIComponent(p.name)}`;
        const prio = h('input', { type: 'number', value: p.priority, style: 'width:70px' });
        prio.addEventListener('change', () => patchAndRefresh(path, { priority: Number(prio.value) }));
        const model = modelSelect(p.provider, p.model, (v) => patchAndRefresh(path, { model: v }), tr('theo nền tảng'));
        const on = h('input', { type: 'checkbox', checked: p.enabled, 'aria-label': tf`Bật ${p.name}` });
        on.addEventListener('change', () => patchAndRefresh(path, { enabled: on.checked }));
        return h('tr', {},
          h('td', {}, h('span', { class: 'sub' }, h('i', { class: dotOf(p), title: p.kindLabel ?? '' }), p.name, renameButton(p.name))),
          h('td', {}, prio), h('td', {}, model),
          h('td', {}, effortSelect(p.provider, p.effort, (v) => patchAndRefresh(path, { effort: v }), tr('theo nền tảng'), p.model ?? ov.providers[p.provider]?.model)),
          h('td', {}, on),
          h('td', {}, p.base ? h('span', { class: 'hint', title: tr('Tài khoản gốc (~/.claude, ~/.codex, ~/.gemini)') }, tr('gốc')) : h('button', {
            class: 'btn small ghost',
            onclick: async () => { if (await askYes(tf`Gỡ ${p.name} khỏi ACVX? Lịch sử chung không bị xoá; thư mục đăng nhập vẫn còn ở ~/.acm/profiles/${p.name}.`)) guard(async () => {
              const key = p.hasKey && await askYes(tf`Xoá luôn API key đã lưu của ${p.name}?\n\nOK: xoá key khỏi máy này, không lấy lại được. Huỷ: chỉ gỡ tài khoản, key vẫn còn.`);
              S.ov = await api(key ? `${path}?key=delete` : path, { method: 'DELETE' }); await refreshChat();
            }); },
          }, tr('Gỡ'))));
      }))));
}

function settingsPlatforms(body) {
  const ov = S.ov;
  body.append(h('section', {},
    h('h3', {}, tr('Nền tảng · mặc định')),
    h('table', { class: 't' },
      h('tr', {}, h('th', {}, tr('Nền tảng')), h('th', {}, 'Model'), h('th', {}, 'Effort')),
      ...Object.entries(ov.providers).map(([id, p]) => {
        const model = modelSelect(id, p.model, (v) => patchAndRefresh(`providers/${id}`, { model: v }), tr('mặc định của CLI'));
        return h('tr', {}, h('td', {}, h('span', { class: 'sub' }, h('i', { class: `dot ${id}` }), p.label)), h('td', {}, model),
          h('td', {}, effortSelect(id, p.effort, (v) => patchAndRefresh(`providers/${id}`, { effort: v }), tr('mặc định của CLI'), p.model)));
      })),
    h('p', { class: 'hint' }, tr('Dùng khi tài khoản và chat không chọn riêng. Đổi cho từng chat ở nút chọn model cạnh ô nhắn.')),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: Boolean(ov.providers.codex?.askApproval), onchange: (e) => patchAndRefresh('providers/codex', { askApproval: e.target.checked }) }), tr('Codex hỏi xin quyền ngay trong chat (thử nghiệm)')),
    h('p', { class: 'hint' }, tr('Chế độ "Hỏi trước": hỏi trước khi sửa file và chạy lệnh, trừ lệnh đọc mà Codex coi là vô hại. Chế độ "Tự sửa file": tự làm trong sandbox, chỉ hỏi khi cần ra ngoài. Chat Codex có trình duyệt chưa hỏi được. Không ai trả lời trong 30 phút thì coi như từ chối.'))));
}

/** What each permission mode really guarantees, per platform: asked, refused, or stopped by a sandbox. */
function settingsGuarantees(body) {
  const modes = permissionOptions();
  const section = h('section', { class: 'guarantees' });
  const draw = (mode) => section.replaceChildren(
    h('h3', {}, tr('Mức bảo đảm quyền')),
    h('p', { class: 'hint' }, tr('Cùng một chế độ, mỗi agent bị chặn theo cách khác nhau. Chọn chế độ để so sánh.')),
    h('div', { class: 'seg', role: 'group', 'aria-label': tr('Chế độ quyền') }, ...modes.map((m) =>
      h('button', { type: 'button', 'aria-pressed': String(m === mode), class: m === mode ? 'on' : '', onclick: () => { S.guaranteeMode = m.id; draw(m); section.querySelector('.seg .on').focus(); } }, m.label))),
    h('table', { class: 't' }, Object.entries(S.ov.providers).map(([id, p]) => {
      const g = guaranteeOf(id, mode.id);
      return g && h('tr', {}, h('th', { scope: 'row' }, h('span', { class: 'sub' }, h('i', { class: `dot ${id}` }), p.label)),
        h('td', {}, h('span', { class: `guarantee ${g[0][0]}` }, g[0][1])), h('td', {}, g[1]));
    })),
    h('p', { class: 'hint' }, tr('Sandbox do hệ điều hành chặn; các cách khác dựa vào CLI tự giữ quy tắc. Công cụ MCP chạy ngoài sandbox.')));
  draw(modes.find((m) => m.id === S.guaranteeMode) ?? modes[1]);
  body.append(section);
}

function settingsPool(body) {
  const ov = S.ov;
  // Pool
  const pool = ov.pool;
  const seg = h('div', { class: 'seg' }, ...[
    ['priority', tr('Theo ưu tiên'), tr('Dùng theo thứ tự ưu tiên của tài khoản')],
    ['least-used', tr('Ít dùng nhất'), tr('Tài khoản có % quota đã dùng thấp nhất trước')],
    ['reset-soon', tr('Sắp reset trước'), tr('Tài khoản còn nhiều quota mà sắp reset (quota tuần) dùng trước, để không bỏ phí')],
  ].map(([v, l, t]) =>
    h('button', { type: 'button', title: t, class: pool.strategy === v ? 'on' : '', onclick: () => patchAndRefresh('pool', { strategy: v }) }, l)));
  const check = (key, label) => {
    const el = h('input', { type: 'checkbox', checked: pool[key] });
    el.addEventListener('change', () => patchAndRefresh('pool', { [key]: el.checked }));
    return h('label', { class: 'check' }, el, label);
  };
  const switchAt = h('input', { type: 'number', min: 1, max: 100, value: pool.switchAtPercent, style: 'width:80px' });
  switchAt.addEventListener('change', () => patchAndRefresh('pool', { switchAtPercent: Number(switchAt.value) }));
  const cooldown = h('input', { type: 'number', min: 1, value: pool.defaultCooldownMinutes, style: 'width:80px' });
  cooldown.addEventListener('change', () => patchAndRefresh('pool', { defaultCooldownMinutes: Number(cooldown.value) }));
  body.append(h('section', {},
    h('h3', {}, tr('Điều phối')),
    h('div', { style: 'display:grid;gap:10px' },
      h('div', { class: 'row', style: 'justify-content:flex-start' }, h('span', { class: 'hint', style: 'flex:none' }, tr('Chọn tài khoản')), h('span', { style: 'flex:none' }, seg)),
      check('preferSameProvider', tr('Thử hết tài khoản cùng nền tảng trước khi đổi nền tảng')),
      check('crossProvider', tr('Cho phép chuyển Claude ↔ Codex')),
      h('details', { class: 'fs-adv', open: Boolean(S.poolAdvOpen), ontoggle: (e) => { S.poolAdvOpen = e.target.open; } },
        h('summary', {}, h('b', {}, tr('Nâng cao')), h('span', { class: 'hint' }, tf` · bỏ qua khi ≥ ${pool.switchAtPercent}%, nghỉ ${pool.defaultCooldownMinutes} phút`)),
        h('div', { style: 'display:grid;gap:10px;padding-top:8px' },
      h('label', { class: 'check' }, tr('Bỏ qua tài khoản khi đã dùng ≥'), switchAt, '%'),
      h('label', { class: 'check' }, tr('Nghỉ mặc định khi không rõ giờ reset'), cooldown, tr('phút')),
      h('div', {}, h('button', { class: 'btn small', onclick: () => guard(async () => { S.ov = await api('reset', { method: 'POST', body: {} }); toast(tr('Đã reset mọi tài khoản')); await refreshChat(); }) }, tr('Reset mọi tài khoản'))))))));
}

const teamModes = () => [
  ['off', tr('Luôn 1 agent'), tr('Mỗi tin chỉ một agent làm, như chat thường')],
  ['auto', tr('Tự quyết theo từng tin'), tr('Agent lập kế hoạch xem trước: câu hỏi hay việc nhỏ thì một agent làm, việc lớn thì cả nhóm làm song song')],
  ['always', tr('Luôn chạy nhóm'), tr('Mọi tin đều chạy thành nhóm: lập kế hoạch, làm song song, review')],
];

/** Settings: when chats run as an agent team, the default team, and every team: how it works, its setup. */
function settingsTeam(body) {
  const team = S.ov.team ?? { mode: 'off', preset: 'default' };
  const seg = h('div', { class: 'seg', style: 'flex-wrap:wrap', role: 'group', 'aria-label': tr('Chế độ nhóm agent') }, ...teamModes().map(([v, l, t]) =>
    h('button', { type: 'button', title: t, 'aria-pressed': String(team.mode === v), class: team.mode === v ? 'on' : '', onclick: () => patchAndRefresh('team', { mode: v }) }, l)));
  const presetSel = h('select', { 'aria-label': tr('Nhóm mặc định'), onchange: (e) => patchAndRefresh('team', { preset: e.target.value }) },
    h('option', { value: team.preset }, tr('Đang tải nhóm…')));
  const groups = h('div', { class: 'team-groups' }, h('p', { class: 'hint' }, tr('Đang tải nhóm…')));
  const copies = h('div', {}, h('p', { class: 'hint' }, tr('Đang tải…')));
  body.append(h('section', {},
    h('h3', {}, tr('Nhóm agent')),
    h('div', { style: 'display:grid;gap:10px' },
      h('div', { class: 'row', style: 'justify-content:flex-start;flex-wrap:wrap' }, h('span', { class: 'hint', style: 'flex:none' }, tr('Khi nào chạy nhóm')), h('span', { style: 'min-width:0' }, seg)),
      h('p', { class: 'hint' }, teamModes().find(([v]) => v === team.mode)?.[2] ?? ''),
      h('label', { class: 'field' }, tr('Nhóm mặc định cho chat chưa tự chọn'), presetSel),
      h('p', { class: 'hint' }, tr('Mỗi chat chỉ chọn tên nhóm trong khung Chat này. Chat đã chọn một nhóm thì chạy theo "Khi nào chạy nhóm" ở trên; nếu đang là "Luôn 1 agent" thì chat đó tự quyết theo từng tin. Một tin bắt đầu bằng /team luôn chạy nhóm, /solo luôn chỉ 1 agent.')))),
    h('section', {},
      h('h3', {}, tr('Các nhóm')),
      h('p', { class: 'hint' }, tr('Mở một nhóm để xem nó làm việc thế nào. Nhóm có sẵn không sửa được: nhân bản rồi sửa bản của bạn. Sửa nhóm thì mọi chat đang dùng nhóm đó đổi theo.')),
      groups),
    h('section', {},
      h('h3', {}, tr('Bản sao dự án còn giữ lại')),
      h('p', { class: 'hint' }, tr('Khi không chọn được giữa hai cách làm, hoặc thay đổi không gộp được vào dự án, nhóm giữ lại bản sao đang làm để bạn xem. ACVX không tự xoá.')),
      copies));
  renderTeamCopies(copies);
  (async () => {
    S.presets ??= (await api('team-presets')).presets;
    presetSel.replaceChildren(...S.presets.map((p) => h('option', { value: p.id, selected: p.id === team.preset }, `${p.builtin ? '' : '★ '}${presetName(p)}`)));
    renderTeamGroups(groups, team);
  })().catch((e) => groups.replaceChildren(h('p', { class: 'hint' }, tf`Không tải được nhóm: ${e.message}`)));
}

function renderTeamGroups(box, global) {
  // re-render keeping the scroll place: each change saves at once
  const reload = async (r, focus) => {
    S.presets = r.presets;
    if (focus !== undefined) S.teamFocus = focus;
    const sc = $('#settings-body').scrollTop;
    renderSettings();
    $('#settings-body').scrollTop = sc;
    await refreshChat();
  };
  const copy = (p, suggest = tf`${p.name} (bản của tôi)`) => guard(async () => {
    const name = await askText(tr('Tên nhóm mới:'), suggest);
    if (!name?.trim()) return;
    const r = await api('team-presets', { method: 'POST', body: { name, team: p.team } });
    toast(tf`Đã tạo nhóm "${r.preset.name}"`);
    await reload(r, r.preset.id);
  });
  const update = (p, patch) => guard(async () => reload(await api(`team-presets/${encodeURIComponent(p.id)}`, { method: 'PUT', body: patch }), p.id));
  const remove = (p) => guard(async () => {
    if (!await askYes(tf`Xoá nhóm "${p.name}"? Chat đang dùng nhóm này sẽ quay về nhóm mặc định.`)) return;
    await reload(await api(`team-presets/${encodeURIComponent(p.id)}`, { method: 'DELETE' }), null);
  });
  const def = S.presets.find((p) => p.id === 'default') ?? S.presets[0];
  box.replaceChildren(...S.presets.map((p) => {
    const open = S.teamFocus === p.id;
    const d = h('details', { class: 'team-group', open },
      h('summary', {},
        h('b', {}, presetName(p)),
        h('span', { class: 'pill' }, p.builtin ? tr('có sẵn') : tr('của bạn')),
        p.id === global.preset ? h('span', { class: 'pill' }, tr('mặc định')) : null),
      h('div', { class: 'team-group-body' },
        teamFlow(p.team, p.builtin),
        p.builtin
          ? null
          : h('details', { class: 'team-edit', open: S.teamEditOpen === p.id, ontoggle: (e) => { S.teamEditOpen = e.target.open ? p.id : null; } }, h('summary', {}, tr('Sửa nhóm')),
            h('label', { class: 'field' }, tr('Tên nhóm'), h('input', { type: 'text', value: p.name, onchange: (e) => update(p, { name: e.target.value }) })),
            teamEditor(p.team, (next) => update(p, { team: next }))),
        h('div', { class: 'acct-actions' },
          h('button', { type: 'button', class: 'btn small', onclick: () => copy(p) }, p.builtin ? tr('Nhân bản để sửa') : tr('Nhân bản')),
          p.builtin ? null : h('button', { type: 'button', class: 'btn small ghost', onclick: () => remove(p) }, tr('Xoá nhóm')))));
    d.addEventListener('toggle', () => { if (d.open) S.teamFocus = p.id; else if (S.teamFocus === p.id) S.teamFocus = null; });
    if (open) requestAnimationFrame(() => d.scrollIntoView({ block: 'nearest' }));
    return d;
  }), h('div', {}, h('button', { type: 'button', class: 'btn small', onclick: () => copy(def, tr('Nhóm mới')) }, tr('+ Tạo nhóm mới'))));
}

function settingsLibrary(body) {
  const ov = S.ov;
  // Library: skills + MCP already installed, shared across platforms and accounts
  const libBox = h('div', {}, h('span', { class: 'hint' }, tr('Đang quét skill và MCP đã cài…')));
  body.append(h('section', {}, h('h3', {}, tr('Kho skill & MCP · dùng lại cái đã cài')), libBox));
  loadLibrary(libBox);

  // MCP
  const presets = [['chrome', 'Chrome DevTools'], ['playwright', 'Playwright (CDP)'], ['codex-agent', tr('Codex làm tool cho Claude')], ['claude-agent', tr('Claude làm tool cho Codex')]];
  body.append(h('section', {},
    h('h3', {}, tr('MCP · áp cho mọi tài khoản')),
    ov.mcp.length
      ? h('table', { class: 't' }, h('tr', {}, h('th', {}, tr('Tên')), h('th', {}, tr('Lệnh')), h('th', {}, 'Cho'), h('th', {}, '')),
        ...ov.mcp.map((s) => h('tr', {},
          h('td', {}, s.name),
          h('td', { class: 'mono' }, s.url ?? [s.command, ...(s.args ?? [])].join(' ').slice(0, 70)),
          h('td', {}, (s.targets ?? []).join(', '), s.imported ? h('span', { class: 'hint' }, tf` (lấy từ ${s.origin})`) : null, s.enabled === false ? h('span', { class: 'hint' }, tr(' · tắt')) : null),
          h('td', {}, h('button', { class: 'btn small ghost', onclick: async () => { if (await askYes(tf`Gỡ MCP ${s.name} khỏi mọi tài khoản?`)) guard(async () => { S.ov = await api(`mcp/${encodeURIComponent(s.name)}`, { method: 'DELETE' }); renderSettings(); }); } }, tr('Gỡ'))))))
      : h('p', { class: 'hint' }, tr('Chưa có MCP nào do ACVX quản lý. MCP bạn tự cài vẫn giữ nguyên.')),
    h('div', { class: 'acct-actions', style: 'margin-top:8px' },
      ...presets.filter(([n]) => !ov.mcp.some((s) => s.name.startsWith(n === 'chrome' ? 'chrome-devtools' : n === 'playwright' ? 'playwright' : n))).map(([n, l]) =>
        h('button', { class: 'btn small', onclick: () => guard(async () => { S.ov = await api('mcp/preset', { method: 'POST', body: { name: n } }); toast(tf`Đã thêm ${l}`); renderSettings(); }) }, `+ ${l}`)),
      h('button', { class: 'btn small ghost', onclick: () => guard(async () => { S.ov = await api('mcp/sync', { method: 'POST' }); toast(tr('Đã đồng bộ MCP')); }) }, tr('Đồng bộ lại')))));
}

function settingsBrowsers(body) {
  // Browsers agents can drive
  const bBox = h('div', {}, h('p', { class: 'hint' }, tr('Đang kiểm tra…')));
  body.append(h('section', {},
    h('h3', {}, tr('Trình duyệt cho agent điều khiển')),
    h('p', { class: 'hint' }, tr('"Chrome/Edge của bạn" là trình duyệt bạn dùng hằng ngày, đã đăng nhập sẵn: bật "Remote debugging" một lần trong trang inspect, rồi mỗi lần ACVX hoặc agent nối vào thì trình duyệt hỏi bạn cho phép. Hồ sơ riêng của ACVX là cửa sổ tách biệt, đăng nhập web một lần trong đó là giữ. Chọn trình duyệt cho từng chat ở nút cạnh ô nhập.')),
    bBox));
  renderBrowserSettings(bBox);
}

function settingsHistory(body) {
  const ov = S.ov;
  // Shared history
  const stats = ov.index?.stats ?? [];
  body.append(h('section', {},
    h('h3', {}, tr('Lịch sử chung')),
    h('p', { class: 'hint mono' }, ov.hub),
    h('p', { class: 'hint' }, stats.length ? stats.map((s) => tf`${s.provider}: ${s.sessions.toLocaleString(locale())} phiên, ${Number(s.messages).toLocaleString(locale())} tin`).join(' · ') : tr('Chưa index.'), tr(' Cập nhật chỉ mục: '), h('code', { class: 'mono' }, 'acm index'))));
}

/* ---------------- browser of the chat ---------------- */

async function loadBrowsers() {
  try { S.browsers = (await api('browsers')).browsers; } catch { S.browsers ??= []; }
}
function renderBrowserBtn() {
  const btn = $('#browser-btn');
  btn.hidden = !S.chat;
  const b = (S.browsers ?? []).find((x) => x.id === S.chat?.browser);
  btn.className = `perm-btn${b ? ' browser-on' : ''}`;
  btn.replaceChildren(icon('globe', { size: 13 }), h('span', {}, b ? b.name : tr('Không trình duyệt')), icon('chevronDown', { size: 12 }));
  btn.setAttribute('aria-label', tf`Trình duyệt của chat: ${b ? b.name : tr('không có')}. Bấm để đổi`);
}
async function setBrowser(id) {
  if (!S.chat) return;
  await guard(async () => {
    const r = await api(`chats/${encodeURIComponent(S.chat.id)}`, { method: 'PATCH', body: { browser: id } });
    S.chat = r.chat;
    renderBrowserBtn();
    const b = (S.browsers ?? []).find((x) => x.id === id);
    toast(!b ? tr('Chat này không gắn trình duyệt') : b.ext ? tf`Chat này dùng ${b.name} (qua extension, không phải cho phép)` : b.real
      ? (b.enabled ? tf`Chat này dùng ${b.name}. Trình duyệt sẽ hỏi bạn cho phép khi agent nối vào.` : tf`Chat này dùng ${b.name}. Còn phải bật kết nối: Cài đặt → Trình duyệt → "Bật kết nối".`)
      : tf`Chat này dùng ${b.name}; ACVX tự mở khi agent chạy`);
  });
}
async function openBrowserMenu() {
  const menu = $('#browser-menu');
  await loadBrowsers();
  const cur = S.chat?.browser ?? null;
  const item = (id, label, desc, ico) => h('button', {
    type: 'button', role: 'menuitemradio', class: `perm-item${id === cur ? ' on' : ''}`, 'aria-checked': String(id === cur),
    onclick: () => { closeMenus(); setBrowser(id); },
  }, icon(ico, { size: 15 }), h('span', { class: 'perm-text' }, h('span', { class: 'perm-label' }, label), h('span', { class: 'perm-desc' }, desc)), id === cur ? icon('check', { size: 14 }) : null);
  menu.replaceChildren(
    item(null, tr('Không trình duyệt'), tr('Agent không điều khiển trình duyệt nào'), 'x'),
    ...[...(S.browsers ?? []).filter((b) => b.ext), ...(S.browsers ?? []).filter((b) => b.named), ...(S.browsers ?? []).filter((b) => !b.parent && !b.ext)].flatMap((b) => {
      if (b.ext) return [item(b.id, b.name, `${b.kind === 'edge' ? 'Edge' : 'Chrome'} · extension ACVX · ${b.enabled ? tr('đang nối') : tr('chưa mở')}`, 'globe')];
      if (b.named) return [item(b.id, b.name, tf`${b.kind === 'edge' ? 'Edge' : 'Chrome'} của bạn · ${b.profileName}${b.enabled ? '' : tr(' · chưa bật kết nối')}`, 'globe')];
      if (!b.real) return [item(b.id, b.name, !b.installed ? tr('Chưa cài trên máy') : tf`Hồ sơ riêng của ACVX · ${b.running ? tr('đang mở') : tr('ACVX tự mở khi cần')} · cổng ${b.port}`, 'globe')];
      // your everyday browser: any profile, or one of its profiles
      const profs = (S.browsers ?? []).filter((x) => x.parent === b.id && !x.named);
      return [
        h('div', { class: 'menu-group', role: 'presentation' }, `${b.name} · ${b.enabled ? tr('đã bật kết nối') : tr('chưa bật kết nối')}`),
        item(b.id, tr('Profile đang dùng'), tr('Profile nào đang mở thì dùng nó'), 'globe'),
        ...profs.map((p) => item(p.id, p.profileName, `${b.kind === 'edge' ? 'Edge' : 'Chrome'} · ${p.profile}`, 'globe')),
      ];
    }),
    h('div', { class: 'perm-rules' }, h('span', { class: 'hint' }, tr('Thêm hồ sơ Chrome/Edge khác trong Cài đặt')),
      cur ? h('button', { type: 'button', class: 'btn ghost small', onclick: () => guard(async () => { closeMenus(); const r = await api(`browsers/${encodeURIComponent(cur)}/open`, { method: 'POST' }); toast(r.warning ?? tr('Đã mở cửa sổ'), Boolean(r.warning)); }) }, tr('Mở cửa sổ')) : null));
  menu.hidden = false;
  $('#browser-btn').setAttribute('aria-expanded', 'true');
  menu.querySelector('.perm-item.on')?.focus();
}
function closeMenus() {
  closePermMenu();
  closeAttachMenu();
  closeAgentMenu();
  $('#browser-menu').hidden = true;
  $('#browser-btn').setAttribute('aria-expanded', 'false');
}

const getLevel = () => ({
  error: ['bad', tr('Cần cài lại')],
  action: ['warn', tr('Cần bạn làm')],
  warn: ['warn', tr('Lưu ý')],
  skip: ['mute', tr('Không chép')],
  info: ['mute', tr('Ghi chú')],
});

async function loadLibrary(box, report) {
  let r = report;
  if (!r) {
    try { r = await api('library'); } catch (e) { box.replaceChildren(h('p', { class: 'hint' }, e.message)); return; }
  }
  const all = [...r.skills.map((i) => ({ ...i, type: 'skill' })), ...r.mcp.map((i) => ({ ...i, type: 'mcp' }))];
  const issues = all.filter((i) => i.problems.some((p) => p.level !== 'info'));
  const mark = (on) => h('span', { class: on ? 'ok' : 'hint' }, on ? '✓' : '·');
  const showGemini = S.ov?.profiles?.some(p => p.provider === 'gemini');
  const tableOf = (items, type) => h('table', { class: 't lib' },
    h('tr', {}, h('th', {}, tr('Tên')), h('th', {}, 'Claude'), h('th', {}, 'Codex'), showGemini ? h('th', {}, 'Gemini') : null, h('th', {}, '')),
    ...items.map((i) => h('tr', { title: i.description ?? i.summary ?? '' },
      h('td', {}, i.name, type === 'mcp' ? h('span', { class: 'hint' }, ` · ${i.summary}`) : null),
      h('td', {}, mark(i.platforms.claude)), h('td', {}, mark(i.platforms.codex)), showGemini ? h('td', {}, mark(i.platforms.gemini)) : null,
      h('td', {}, i.canShare ? h('span', { class: 'pill' }, `→ ${i.missing.join(', ')}`) : i.sharedByAcm ? h('span', { class: 'hint' }, tr('ACVX đã chia sẻ')) : null,
        i.ignored ? h('button', { class: 'btn small ghost', onclick: () => guard(async () => { await loadLibrary(box, await api('library/unignore', { method: 'POST', body: { name: i.name } })); }) }, tr('Dùng lại')) : null,
        ...i.problems.filter((p) => p.level !== 'info').map((p) => h('span', { class: `lvl ${getLevel()[p.level]?.[0] ?? ''}`, title: p.text }, getLevel()[p.level]?.[1] ?? p.level))))));
  const auto = h('input', { type: 'checkbox', checked: r.auto, onchange: (e) => guard(async () => { await api('library/auto', { method: 'POST', body: { on: e.target.checked } }); toast(e.target.checked ? tr('Sẽ tự dùng chung khi setup') : tr('Đã tắt tự dùng chung')); }) });
  box.replaceChildren(
    h('p', { class: 'hint' }, tf`${r.counts.skills} skill, ${r.counts.mcp} MCP đã cài trên máy. `,
      r.counts.toShare ? h('b', {}, tf`${r.counts.toShare} mục chưa dùng được ở nền tảng kia.`) : tr('Mọi mục dùng được đã có ở cả hai nền tảng.'),
      tr(' Skill được liên kết (không chép, không cài lại) vào thư mục skill chung; MCP được thêm cho mọi tài khoản.')),
    h('div', { class: 'acct-actions' },
      h('button', { class: 'btn small primary', disabled: !r.counts.toShare, onclick: () => guard(async () => {
        const res = await api('library/apply', { method: 'POST' });
        toast(tf`Đã dùng chung ${res.skills.length} skill, ${res.mcp.length} MCP${res.failed.length ? tf` · ${res.failed.length} lỗi` : ''}`);
        S.ov = await api('overview');
        renderSettings();
      }) }, tr('Dùng chung ngay')),
      h('button', { class: 'btn small ghost', onclick: async () => { if (await askYes(tr('Gỡ các liên kết skill và MCP mà ACVX đã chia sẻ? Bản gốc trong Claude/Codex không bị đụng.'))) guard(async () => { const res = await api('library/undo', { method: 'POST' }); toast(tf`Đã gỡ ${res.skills} skill, ${res.mcp} MCP`); S.ov = await api('overview'); renderSettings(); }); } }, tr('Gỡ phần ACVX đã chia sẻ')),
      h('label', { class: 'check small' }, auto, tr(' Tự làm khi setup / thêm tài khoản / mở app'))),
    issues.length ? h('div', { class: 'lib-issues' },
      h('h4', {}, tf`Cần xem (${issues.length})`),
      ...issues.map((i) => h('div', { class: 'lib-issue' },
        h('b', {}, `${i.type === 'mcp' ? 'MCP' : 'Skill'} ${i.name}`),
        ...i.problems.filter((p) => p.level !== 'info').map((p) => h('div', {}, h('span', { class: `lvl ${getLevel()[p.level]?.[0] ?? ''}` }, getLevel()[p.level]?.[1] ?? p.level), ' ', p.text))))) : null,
    h('details', {}, h('summary', {}, `Skill (${r.skills.length})`), tableOf(r.skills, 'skill')),
    h('details', {}, h('summary', {}, `MCP (${r.mcp.length})`), tableOf(r.mcp, 'mcp')));
}

/* ---------------- wiring ---------------- */

function updateLanguageControl() {
  $('#language-control').replaceChildren(icon('globe'), languagePicker(h, changeLanguage));
}

function changeLanguage() {
  applyLanguage();
  INPUT_PLACEHOLDER = $('#input').placeholder;
  updateLanguageControl();
  syncUpdateButton();
  renderChatList();
  renderProjects();
  renderChatHead();
  renderChatSettings();
  if (!S.chat) renderMessages();
  else syncComposer();
  if ($('#settings').open) {
    $('#settings-body').removeAttribute('data-tab');
    renderSettings();
  }
}

updateLanguageControl();

for (const el of document.querySelectorAll('[data-icon]')) el.prepend(icon(el.dataset.icon, { size: Number(el.dataset.size ?? 16) }));
syncUpdateButton();
initLayout({ icon });
// browser pane steps land in the chat a few seconds after you stop: then show them
let blogTimer = null;
const onBrowserLogged = () => {
  clearTimeout(blogTimer);
  blogTimer = setTimeout(() => { if (!pendingOpen && S.chat && !S.streaming) openChat(S.chat.id).catch(() => {}); }, 6500);
};
viewer = app.viewer = initViewer({ h, icon, api, toast, getChat: () => S.chat, $, browserPane: initBrowserPane({ h, icon, api, toast, $, getChat: () => S.chat, onLogged: onBrowserLogged }) });
{
  const box = $('#messages');
  const jump = $('#to-bottom');
  box.addEventListener('scroll', () => { jump.hidden = nearBottom(box); }, { passive: true });
  jump.append(h('span', { class: 'needs-you-text' }, tr('Cần bạn duyệt'), ' ', h('kbd', {}, 'Alt+A')));
  jump.addEventListener('click', () => (jump.classList.contains('needs-you') && approvals.next()) || box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' }));
}
$('#btn-new').addEventListener('click', () => newChat());
// Header "Chat mới" and sidebar "Phím tắt" buttons (layout.js keeps a fallback path until data-wired is set).
for (const [sel, fn] of [['#btn-new-head', () => newChat(S.chat?.cwd)], ['#btn-shortcuts', () => showShortcuts()]]) {
  const b = $(sel);
  if (b) { b.dataset.wired = '1'; b.addEventListener('click', () => guard(fn)); }
}
app.showChat = (id) => { $('#settings').close(); guard(() => openChat(id)); };
$('#perm-btn').addEventListener('click', (e) => { e.stopPropagation(); const was = $('#perm-menu').hidden; closeMenus(); if (was) openPermMenu(); });
$('#browser-btn').addEventListener('click', (e) => { e.stopPropagation(); const was = $('#browser-menu').hidden; closeMenus(); if (was) openBrowserMenu(); });
$('#agent-btn').addEventListener('click', (e) => { e.stopPropagation(); const was = $('#agent-menu').hidden; closeMenus(); if (was) openAgentMenu(); });
document.addEventListener('pointerdown', (e) => { if (!e.target.closest?.('.perm-wrap')) closeMenus(); });
for (const m of ['#perm-menu', '#browser-menu', '#agent-menu', '#attach-menu']) $(m).addEventListener('keydown', (e) => {
  const items = [...$(m).querySelectorAll('.perm-item')];
  const i = items.indexOf(document.activeElement);
  if (e.key === 'Escape') { e.stopPropagation(); closeMenus(); $({ '#perm-menu': '#perm-btn', '#browser-menu': '#browser-btn', '#agent-menu': '#agent-btn', '#attach-menu': '#attach-btn' }[m]).focus(); }
  if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
  if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
});
{
  const dlg = $('#add-project');
  const err = $('#add-project-error');
  const close = () => dlg.close();
  $('#btn-add-project').addEventListener('click', () => {
    err.textContent = '';
    $('#add-project-path').value = '';
    $('#add-project-name').value = '';
    const sel = $('#add-project-folder');
    sel.replaceChildren(h('option', { value: '' }, tr('— Không thuộc nhóm —')),
      ...folderTree().map((f) => h('option', { value: f.id }, `${'\u00a0\u00a0\u00a0'.repeat(f.depth)}${f.depth ? '└ ' : ''}${f.name}`)));
    $('#add-project-folder-field').hidden = !S.folders.length;
    dlg.showModal();
    $('#add-project-path').focus();
  });
  $('#add-project-close').addEventListener('click', close);
  $('#add-project-cancel').addEventListener('click', close);
  $('#add-project-pick').addEventListener('click', async () => {
    const b = $('#add-project-pick');
    b.disabled = true;
    err.textContent = tr('Đang mở hộp chọn thư mục trên máy…');
    try {
      const r = await api('pick-folder', { method: 'POST', body: { start: $('#add-project-path').value.trim() } });
      if (r.path) $('#add-project-path').value = r.path;
      err.textContent = '';
    } catch (e) { err.textContent = e.message; } finally { b.disabled = false; }
  });
  $('#add-project-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    try {
      const r = await api('projects', { method: 'POST', body: { cwd: $('#add-project-path').value.trim(), name: $('#add-project-name').value.trim() } });
      const folder = $('#add-project-folder').value;
      if (folder) await api('projects', { method: 'PATCH', body: { cwd: r.cwd, folder } });
      dlg.close();
      S.openProjects.add(r.key);
      localStorage.setItem('acm.openProjects', JSON.stringify([...S.openProjects]));
      toast(tf`Đã thêm dự án ${r.name ?? baseName(r.cwd)}`);
      if ($('#add-project-chat').checked) await newChat(r.cwd);
      else await refreshProjects();
    } catch (e2) { err.textContent = e2.message; }
  });
}
$('#btn-settings').addEventListener('click', () => openSettings());
$('#btn-stats').addEventListener('click', () => openSettings('stats'));

// Installable app (manifest.webmanifest): once installed, the Windows title bar folds into the header.
// sw.js lets the installed app's icon start ACVX when the server is not running (caches nothing).
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
let installPrompt = null;
const installBtn = $('#btn-install-app'); // optional: never let it stop the rest of this script
const showInstall = (on) => { if (installBtn) installBtn.hidden = !on; };
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  showInstall(true);
});
addEventListener('appinstalled', () => {
  installPrompt = null;
  showInstall(false);
  toast(tr('Đã cài ACVX. Từ giờ lối tắt ACVX mở bản ứng dụng, không còn thanh tiêu đề riêng.'));
});
installBtn?.addEventListener('click', async () => {
  const p = installPrompt;
  if (!p) return;
  installPrompt = null;
  showInstall(false);
  await p.prompt(); // a declined prompt is spent; Edge fires beforeinstallprompt again later
});
$('#settings-close').addEventListener('click', () => $('#settings').close());
$('#settings').addEventListener('close', () => { delete $('#settings-body').dataset.tab; });
$('#settings-nav').addEventListener('keydown', (e) => {
  const tabs = [...$('#settings-nav').querySelectorAll('.fs-tab')];
  const i = tabs.indexOf(document.activeElement);
  const to = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : null;
  if (to == null || i < 0) return;
  e.preventDefault();
  const t = tabs[(to + tabs.length) % tabs.length];
  t.click(); $('#settings-nav .fs-tab.on')?.focus();
});
$('#btn-stop').addEventListener('click', () => S.chat && guard(() => api(`chats/${encodeURIComponent(S.chat.id)}/abort`, { method: 'POST' })));
for (const t of document.querySelectorAll('.tab')) t.addEventListener('click', () => switchTab(t.dataset.tab));
$('#project-q').addEventListener('input', renderProjects);
$('#btn-add-folder').addEventListener('click', () => newFolder(null));
$('#project-temp').addEventListener('change', () => guard(refreshProjects));
$('#project-hidden').addEventListener('change', () => guard(refreshProjects));
$('#project-reset-order').addEventListener('click', resetProjectOrder);
$('#trash').addEventListener('toggle', () => { if ($('#trash').open) guard(loadTrash); });
$('#btn-reindex').addEventListener('click', reindex);
$('#history-form').addEventListener('submit', (e) => { e.preventDefault(); searchHistory(); });
$('#history-q').addEventListener('input', () => { clearTimeout(historyTimer); historyTimer = setTimeout(searchHistory, 300); });
$('#history-provider').addEventListener('change', searchHistory);
$('#composer').addEventListener('submit', (e) => { e.preventDefault(); send(); });
$('#input').addEventListener('input', autosize);
{ // its lines break elsewhere once it is wider or narrower (zoom, a side panel that opens)
  let wide = 0;
  new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); if (w && w !== wide) { wide = w; autosize(); } }).observe($('#input'));
}
function openAttachMenu() {
  const menu = $('#attach-menu');
  const item = (ic, label, desc, input) => h('button', { type: 'button', role: 'menuitem', class: 'perm-item', onclick: () => { closeAttachMenu(); $(input).click(); } },
    icon(ic, { size: 15 }), h('span', { class: 'perm-text' }, h('span', { class: 'perm-label' }, label), h('span', { class: 'perm-desc' }, desc)));
  menu.replaceChildren(
    item('file', tr('Tệp…'), canLink ? tr('Dùng thẳng tệp gốc, không chép, không giới hạn dung lượng') : tr('Ảnh, tài liệu, video… không giới hạn dung lượng'), '#attach-input'),
    item('folder', tr('Thư mục…'), canLink ? tr('Agent đọc thẳng thư mục gốc') : tr('Cả thư mục, giữ nguyên cấu trúc'), '#attach-dir-input'));
  menu.hidden = false;
  $('#attach-btn').setAttribute('aria-expanded', 'true');
  menu.querySelector('.perm-item')?.focus();
}
function closeAttachMenu() {
  $('#attach-menu').hidden = true;
  $('#attach-btn').setAttribute('aria-expanded', 'false');
}
$('#attach-btn').addEventListener('click', (e) => {
  e.stopPropagation();
  if (!S.chat) { toast(tr('Mở một chat trước'), true); return; }
  const was = $('#attach-menu').hidden;
  closeMenus();
  if (was) openAttachMenu();
});
$('#attach-input').addEventListener('change', (e) => { const files = [...e.target.files]; e.target.value = ''; guard(() => attachFiles(files)); });
$('#attach-dir-input').addEventListener('change', (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length) return;
  const name = files[0].webkitRelativePath.split('/')[0] || 'thu-muc';
  guard(async () => {
    // desktop: the folder's own path is the first file's path minus its path inside the folder
    const [first] = (await nativePaths([files[0]])) ?? [];
    const rel = files[0].webkitRelativePath.split('/').slice(1).join('\\');
    if (first && rel && first.replace(/\//g, '\\').endsWith('\\' + rel)) {
      try { if (await linkPaths([first.slice(0, -(rel.length + 1))])) return; } catch (err) { toast(err.message, true); return; }
    }
    addAttachments([], [{ name, items: files.map((file) => ({ file, rel: file.webkitRelativePath.split('/').slice(1).join('/') })) }]);
  });
});
$('#input').addEventListener('paste', (e) => {
  const files = [...(e.clipboardData?.files ?? [])];
  if (!files.length) return; // plain text: paste as usual
  e.preventDefault();
  addAttachments(files);
});
{
  const box = $('#composer');
  const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
  box.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); box.classList.add('dropping'); });
  box.addEventListener('dragleave', (e) => { if (!box.contains(e.relatedTarget)) box.classList.remove('dropping'); });
  box.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    box.classList.remove('dropping');
    // folders: the entries must be taken now, the drop data is gone once this handler returns
    // dataTransfer.files lines up with the items of kind "file" (a dragged link adds string items)
    const entries = [...(e.dataTransfer.items ?? [])].filter((it) => it.kind === 'file').map((it) => it.webkitGetAsEntry?.() ?? null);
    const dropped = [...e.dataTransfer.files];
    const folders = dropped.map((file, i) => (entries[i]?.isDirectory ? { file, entry: entries[i] } : null)).filter(Boolean);
    const files = dropped.filter((_, i) => !entries[i]?.isDirectory);
    guard(() => attachFiles(files, folders));
  });
}
/* ---------------- "@" files and "/" skills in the message box ---------------- */
const turnCommands = () => [
  { name: 'team', description: tr('Tin này chạy bằng nhóm agent (chia việc, làm song song, review)'), cmd: true },
  { name: 'solo', description: tr('Tin này chỉ một agent làm'), cmd: true },
  { name: 'flow', description: tr('Chạy một quy trình nhiều bước, mỗi bước có quyền riêng'), cmd: true, run: () => guard(flows.startDialog) },
];
{
  const input = $('#input');
  const pop = $('#suggest');
  const st = { open: false, items: [], i: 0, kind: null, start: 0, seq: 0 };
  const close = () => { st.open = false; pop.hidden = true; pop.replaceChildren(); input.removeAttribute('aria-activedescendant'); };
  // what is being typed at the caret: "@path" anywhere, "/skill" at the very start
  const token = () => {
    const before = input.value.slice(0, input.selectionStart);
    let m = /(?:^|\s)@([^\s@]*)$/.exec(before);
    if (m) return { kind: 'file', q: m[1], start: before.length - m[1].length - 1 };
    m = /^\/([\w:.-]*)$/.exec(before);
    if (m) return { kind: 'skill', q: m[1], start: 0 };
    return null;
  };
  const paint = () => {
    pop.replaceChildren(...st.items.map((it, i) => h('div', {
      id: `sg-${i}`, role: 'option', class: `sg-item${i === st.i ? ' on' : ''}`, 'aria-selected': i === st.i ? 'true' : 'false',
      onmousedown: (e) => { e.preventDefault(); st.i = i; pick(); },
    }, st.kind === 'file'
      ? [icon('file', { size: 13 }), h('span', { class: 'sg-main mono' }, it.path)]
      : [icon('skill', { size: 13 }), h('span', { class: 'sg-main' }, it.name), h('span', { class: 'sg-desc' }, it.description)])));
    pop.prepend(h('div', { class: 'sg-head' }, st.kind === 'file' ? tr('Tệp trong dự án · Enter/Tab để chèn') : tf`${st.items.some((it) => it.cmd) ? tr('Lệnh & skill') : 'Skill'} · Enter/Tab để chèn`));
    input.setAttribute('aria-activedescendant', `sg-${st.i}`);
    pop.querySelector('.sg-item.on')?.scrollIntoView({ block: 'nearest' });
  };
  const pick = () => {
    const it = st.items[st.i];
    if (!it) return close();
    const caret = input.selectionStart;
    if (it.run) {
      input.value = input.value.slice(0, st.start) + input.value.slice(caret);
      close(); autosize(); it.run();
      return;
    }
    const insert = st.kind === 'file' ? `@${it.path} ` : it.cmd ? `/${it.name} ` : tf`Dùng skill \`${it.name}\`: `;
    input.value = input.value.slice(0, st.start) + insert + input.value.slice(caret);
    const pos = st.start + insert.length;
    input.setSelectionRange(pos, pos);
    close();
    autosize();
    input.focus();
  };
  const update = async () => {
    const t = S.chat ? token() : null;
    if (!t) return close();
    const seq = ++st.seq;
    try {
      const r = await api(`chats/${encodeURIComponent(S.chat.id)}/complete?kind=${t.kind}&q=${encodeURIComponent(t.q)}`);
      if (seq !== st.seq) return; // you typed on meanwhile
      // acm's own commands for this one message, before the skills
      const cmds = t.kind === 'skill' ? turnCommands().filter((c) => c.name.startsWith(t.q.toLowerCase())) : [];
      const items = [...cmds, ...r.items];
      if (!items.length) return close();
      Object.assign(st, { open: true, items, i: 0, kind: t.kind, start: t.start });
      pop.hidden = false;
      paint();
    } catch { close(); }
  };
  let timer = null;
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(update, 80); });
  input.addEventListener('blur', () => setTimeout(close, 150));
  input.addEventListener('keydown', (e) => {
    if (!st.open) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      st.i = (st.i + (e.key === 'ArrowDown' ? 1 : -1) + st.items.length) % st.items.length;
      paint();
    } else if ((e.key === 'Enter' && !e.shiftKey && !e.isComposing) || e.key === 'Tab') {
      pick();
    } else if (e.key === 'Escape') {
      close();
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation(); // the box's own keys (send, history, stop) wait while the list is open
  });
}
$('#input').addEventListener('keydown', (e) => {
  if (e.key === 'Tab' && e.shiftKey && S.chat) {
    // like the Claude app: Shift+Tab cycles the permission mode
    e.preventDefault();
    // "Toàn quyền" is never reached by the shortcut: pick it from the menu on purpose.
    const cycle = permissionOptions().filter((p) => p.id !== 'full');
    const i = cycle.findIndex((p) => p.id === permOf(S.chat).id);
    setPerm(cycle[(i + 1) % cycle.length].id);
    return;
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); return; }
  // Esc while the agent works: stop this turn (as in Claude Code)
  if (e.key === 'Escape' && S.streaming && !document.querySelector('dialog[open]')) { e.preventDefault(); $('#btn-stop').click(); return; }
  // ↑ / ↓ in an empty box (or one still holding a recalled message): your earlier messages of this chat
  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && S.chat) {
    const input = e.target;
    const mine = S.transcript.filter((x) => x.role === 'user' && x.text && !x.imported).map((x) => x.text).filter((t, i, all) => t !== all[i - 1]);
    const recalled = S.recall != null && input.value === mine[mine.length - 1 - S.recall];
    if (input.value && !recalled) return;
    let i = recalled ? S.recall + (e.key === 'ArrowUp' ? 1 : -1) : (e.key === 'ArrowUp' ? 0 : -1);
    if (i >= mine.length) i = mine.length - 1;
    e.preventDefault();
    if (i < 0) { S.recall = null; input.value = ''; } else { S.recall = i; input.value = mine[mine.length - 1 - i]; }
    autosize(); syncSend();
  }
});

/* ---------------- keyboard shortcuts (like the Claude app) ---------------- */

const shortcuts = () => [
  ['Ctrl+Shift+O', tr('Chat mới (cùng thư mục với chat đang mở)')],
  ['Ctrl+K', tr('Tìm trong lịch sử mọi phiên')],
  ['Alt+↑ / Alt+↓', tr('Chat trước / chat sau trong danh sách')],
  ['/', tr('Đưa con trỏ vào ô nhắn')],
  ['Enter · Shift+Enter', tr('Gửi · xuống dòng')],
  [tr('↑ / ↓ (ô nhắn trống)'), tr('Gọi lại tin bạn đã gửi trong chat')],
  ['Esc', tr('Dừng lượt đang chạy · đóng menu, khung bên')],
  ['Shift+Tab', tr('Đổi chế độ quyền')],
  ['Alt+A', tr('Tới thẻ xin quyền đang chờ')],
  ['Ctrl+Shift+C', tr('Chép câu trả lời cuối')],
  ['Ctrl+Shift+U', tr('Đính kèm tệp')],
  ['Ctrl+.', tr('Mở menu agent / model')],
  ['Ctrl+B · Ctrl+Alt+B', tr('Thanh bên · cột Chat này')],
  ['Ctrl+Alt+F · Ctrl+Alt+W', tr('Khung tệp · khung trình duyệt')],
  ['Ctrl+Shift+E', tr('Đổi độ rộng vùng đọc')],
  ['Ctrl+,', tr('Cài đặt')],
  [tr('Ctrl+S (khi sửa tệp)'), tr('Lưu tệp')],
  ['Ctrl+/', tr('Bảng phím tắt này')],
];
function showShortcuts() {
  let d = $('#shortcuts');
  if (!d) {
    d = h('dialog', { id: 'shortcuts', class: 'small-dialog', 'aria-labelledby': 'shortcuts-title' },
      h('div', { class: 'dialog-head' }, h('h2', { id: 'shortcuts-title' }, tr('Phím tắt')),
        h('button', { type: 'button', class: 'btn ghost icon', 'aria-label': tr('Đóng'), onclick: () => d.close() }, icon('x', { size: 14 }))),
      h('table', { class: 'tbl keys' }, h('tbody', {}, shortcuts().map(([k, what]) => h('tr', {}, h('td', {}, ...k.split(' · ').flatMap((x, i) => [i ? ' · ' : null, h('kbd', {}, x)])), h('td', {}, what))))),
      h('p', { class: 'hint keys-note' }, tr('Trên macOS dùng ⌘ thay cho Ctrl.')));
    document.body.append(d);
  }
  if (!d.open) d.showModal();
}
const typing = (el) => el?.closest?.('input, textarea, select, [contenteditable="true"]');
document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  const inDialog = document.querySelector('dialog[open]');
  if (mod && !e.shiftKey && !e.altKey && (k === '/' || e.code === 'Slash')) { e.preventDefault(); showShortcuts(); return; }
  if (inDialog) return;
  if (mod && e.shiftKey && !e.altKey && k === 'o') { e.preventDefault(); newChat(S.chat?.cwd); return; }
  if (mod && !e.shiftKey && !e.altKey && k === 'k') {
    e.preventDefault();
    if (S.tab !== 'history') switchTab('history');
    if (!$('#history-q').offsetParent) $('#toggle-side')?.click(); // the sidebar is closed: open it
    setTimeout(() => { $('#history-q').focus(); $('#history-q').select(); }, 0);
    return;
  }
  if (mod && !e.shiftKey && !e.altKey && k === ',') { e.preventDefault(); openSettings(); return; }
  if (mod && e.altKey && !e.shiftKey && (k === 'f' || e.code === 'KeyF')) { e.preventDefault(); $('#toggle-files')?.click(); return; }
  if (mod && e.altKey && !e.shiftKey && (k === 'w' || e.code === 'KeyW')) { e.preventDefault(); $('#toggle-browser')?.click(); return; }
  if (mod && e.shiftKey && !e.altKey && (k === 'u' || e.code === 'KeyU')) {
    const b = $('#attach-btn');
    if (b && b.offsetParent && !b.disabled) { e.preventDefault(); b.click(); }
    return;
  }
  if (mod && !e.shiftKey && !e.altKey && (k === '.' || e.code === 'Period')) {
    const b = $('#agent-btn');
    if (b && !b.hidden && b.offsetParent && !b.disabled) { e.preventDefault(); b.click(); }
    return;
  }
  if (mod && e.shiftKey && !e.altKey && k === 'c') {
    const last = [...S.transcript].reverse().find((x) => x.role === 'assistant' && x.text);
    if (!last) return;
    e.preventDefault();
    navigator.clipboard.writeText(extractAsk(last.text).clean ?? last.text).then(() => toast(tr('Đã chép câu trả lời cuối')), () => toast(tr('Không chép được'), true));
    return;
  }
  if (e.altKey && !mod && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.target.closest?.('#project-list')) {
    // previous / next chat, in the order of the Chat tab
    if (!S.chats?.length) return;
    e.preventDefault();
    const i = S.chats.findIndex((c) => c.id === S.chat?.id);
    const next = S.chats[Math.min(S.chats.length - 1, Math.max(0, (i < 0 ? 0 : i + (e.key === 'ArrowUp' ? -1 : 1))))];
    if (next && next.id !== S.chat?.id) guard(() => openChat(next.id));
    return;
  }
  if (e.altKey && !mod && !e.shiftKey && e.code === 'KeyA' && approvals.next()) { e.preventDefault(); return; }
  if (e.key === '/' && !mod && !e.altKey && !typing(e.target)) { e.preventDefault(); $('#input').focus(); return; }
  if (e.key === 'Escape' && S.streaming && !typing(e.target) && !document.querySelector('.perm-menu:not([hidden])')) { $('#btn-stop').click(); }
});
$('#chat-delete').addEventListener('click', () => { if (S.chat) removeChat(S.chat.id, S.chat.title); });
$('#chat-title').addEventListener('change', (e) => guard(async () => {
  const r = await api(`chats/${encodeURIComponent(S.chat.id)}`, { method: 'PATCH', body: { title: e.target.value } });
  S.chat = r.chat;
  await loadChats();
}));

(async () => {
  await guard(loadOverview);
  await guard(loadChats);
  await guard(refreshProjects);
  loadTrash().catch(() => {});
  const last = localStorage.getItem('acm.chat');
  const target = S.chats.find((c) => c.id === last) ?? S.chats[0];
  if (target) await guard(() => openChat(target.id));
  else renderMessages();
  renderChatSettings();
  // Keep account state fresh (logins finishing in their own window, cooldowns ending) and tell the
  // app server the window is still open.
  setInterval(() => { if (!S.streaming && !document.hidden) loadOverview({ poll: true }).catch(() => {}); }, 15_000);
  // Conversations inside groups follow real activity (other accounts/agents writing too).
  // Live history: the server indexes a transcript as soon as an agent writes it (file watcher);
  // poll its tiny version counter and refresh the lists only when something changed.
  const board = initBoard({ button: $('#btn-board'), openChat, approvalCard,
    // a chat shown in this window tells of its own; the others (a schedule, one you left) only here
    onWaiting: (x) => { if (!S.streams.has(x.chat)) notify(tr('ACVX: cần bạn duyệt'), x.title ?? '', x.chat); } });
  board.refresh().catch(() => {});
  let seen = null;
  let asking = 0;
  let round = 0;
  setInterval(async () => {
    round += 1;
    if ((document.hidden && round % 3) || dragKey || dragFolder) return;
    let v;
    try { v = await api('index/status'); } catch { return; }
    if (v.waiting !== asking) { asking = v.waiting; board.refresh().catch(() => {}); }
    if (document.hidden) return;
    const key = `${v.version}|${v.chats}|${v.live ?? ''}`;
    if (seen === null) { seen = key; return; }
    if (key === seen) return;
    seen = key;
    await loadChats().catch(() => {});
    board.refresh().catch(() => {});
    // the open chat got new messages (e.g. you kept talking in the Claude/Codex app): show them
    if (!pendingOpen && S.chat && !S.streaming) {
      const seq = openSeq;
      try {
        const d = await api(`chats/${encodeURIComponent(S.chat.id)}`);
        if (seq !== openSeq || S.streaming || d.chat.id !== S.chat?.id) { /* changed meanwhile */ } else if (d.chat.running) {
          S.chat = d.chat;
          renderChatHead();
          attachTurn(d.chat.id);
        } else if (d.transcript.length !== S.transcript.length || Boolean(d.chat.external) !== Boolean(S.chat.external)) {
          const box = $('#messages');
          const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
          S.chat = d.chat;
          S.transcript = d.transcript;
          renderMessages();
          renderChatHead();
          if (atBottom) box.scrollTop = box.scrollHeight;
        }
      } catch { /* chat deleted elsewhere */ }
    }
    if (S.tab === 'projects') await refreshProjects().catch(() => {});
    if (S.tab === 'history' && !$('#history-q').value.trim()) searchHistory();
  }, 3000);
  setInterval(() => { if (document.hidden) api('overview').catch(() => {}); }, 30_000);
  // Quota is refreshed by the server once a minute; the 15 s overview poll above shows it.
})();
