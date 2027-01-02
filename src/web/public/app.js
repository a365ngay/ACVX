/* acm web UI: vanilla JS, no build step. All text from agents/history is inserted as text or
 * through the escaping markdown renderer below, never as raw HTML. */

import { icon, toolIcon } from './icons.js';
import { markdown } from './markdown.js';
import { initLayout } from './layout.js';
import { initViewer } from './viewer.js';
import { chatUsage } from './changes.js';
import { initBrowserPane } from './browserpane.js';
import { initPhonePane } from './phonepane.js';
import { draftText, followBottom, framePainter } from './stream-paint.js';
import { followTurn } from './stream-read.js';
import { waitStatus } from './wait-status.js';
import { serverText, teamReport } from './server-text.js';
import { approvalKeys } from './approval-focus.js';
import { initBoard } from './board.js';
import { showRecovery } from './recovery.js';
import { initFlows } from './flows.js';
import { tr, tf, locale, languagePicker, localizeTemplate } from './i18n.js';
import { S, $, TOKEN, app, h, api, toast, keepFocus, emptyState, guard, fmtTime, ago, baseName, askYes, askText, askChoice } from './ui.js';
import { normQuestions, extractAsk, answersFor, askCard } from './ask.js';
import { leftOpen } from './todos.js';
import { modePicker, saveChatSaver } from './saver.js';
import { checkpointCard, undoTurns } from './checkpoints.js';
import { leftLevel, leftText, scarcest } from './quota-view.js';
import { claimsCard } from './claims.js';
import { openAccept } from './accept.js';
import { heldCard } from './held.js';
import { openTakeover } from './takeover.js';
import { editProjectCheck } from './checks.js';
import { drawTasks } from './tasks.js';
import { money, tokNum, tok, tokTitle } from './stats.js';
import { scheduleSettings } from './schedules.js';
import { teamSettings, teamBoard } from './team.js';
import { appName, branchMark, copyButton, deleteAction, dotOf, fmtDuration, folderKey, itemName, providerOf, runMark, runText } from './marks.js';
import { guaranteeOf, permOf, permissionOptions } from './permissions.js';
import { backgroundCard, enhanceCode, runningSteps, stepBody, stopTask, tasks, todoCard, toolGroup, toolRow, zoomImage } from './steps.js';
import { offerPack } from './carry.js';
import { dragFolder, dragKey, editProjectAccounts, folderTree, loadProjectItems, newFolder, refreshProjects, reindex, renderIndexStatus, renderProjects, resetProjectOrder } from './project-list.js';
import { effortsFor, modelInfo, modelSelect, refreshChat, renderAccounts, resetText, stateOf } from './accounts.js';
import { openSettings, renderSettings, settingsHistory, syncUpdateButton } from './settings.js';

Object.assign(app, {
  changeLanguage, importSession, loadChats, loadOverview, modelSelect, newChat, openChat, openHandoff, openSettings, refreshChanges, refreshProjects,
  removeChat, renderAgentBtn, renderChatHead, renderChatSettings, renderMessages, renderSettings, renderTurnBar, runningSteps, send, settingsHistory,
  showSupport, toolRow,
});

const applyLanguage = localizeTemplate(document);

function replyMarkdown(text) {
  const projectFileBase = S.chat?.attachBase?.replace(/^\/fa\//, '/f/');
  return markdown(text, { projectFileBase });
}

let viewer = null; // file viewer panel, set up at start

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* markdown: see markdown.js */

/* ---------------- data loading ---------------- */

async function loadOverview({ poll = false } = {}) {
  S.ov = await api('overview');
  showRecovery();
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
    if (seq === openSeq && S.chat?.id === id && S.chat.placeAsk) await askPlace(S.chat);
  } catch (error) {
    if (seq === openSeq) throw error;
  } finally {
    finishOpen(seq);
  }
}

/** A chat from the trash whose project may have moved meanwhile: nobody but you can say where it is now. */
async function askPlace(chat) {
  const cwd = await askChoice(tr('Không rõ dự án của chat này đang ở thư mục nào, vì nó có thể đã được chuyển trong lúc chat nằm trong thùng rác. Chọn thư mục đúng; chưa chọn thì chưa gửi tin được.'), chat.placeAsk.map((p) => [p, p]), { paths: true });
  if (!cwd) return;
  await guard(async () => {
    await api(`chats/${chat.id}/place`, { method: 'POST', body: { cwd } });
    await loadChats();
    await refreshProjects();
    if (S.chat?.id === chat.id) await openChat(chat.id);
  });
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
      await offerPack(r.cwd, r.pack);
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
    h('span', { class: 'item-title' }, runMark(c) ?? h('i', { class: `dot ${prov ?? ''}` }), branchMark(c), itemName(c.title || tr('Chat chưa đặt tên')),
      deleteAction(c, () => removeChat(c.id, c.title))),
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
      h('span', { class: 'item-title' }, itemName(t.title || tr('Chat chưa đặt tên')),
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
    h('span', { class: 'item-title' }, h('i', { class: `dot ${r.provider}` }), itemName(r.title || r.id.slice(0, 8))),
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
    : chat.interrupted?.wait ? ['warn', tr('Chờ quota'), tf`Tự chạy tiếp khoảng ${fmtTime(chat.interrupted.until)}`]
    : chat.interrupted?.text ? ['warn', tr('Bị ngắt'), tf`Lượt gửi lúc ${fmtTime(chat.interrupted.at)} chưa xong`]
      : chat.next || chat.team?.effective === 'always' ? ['ok', tr('Sẵn sàng'), tr('Gửi tin để bắt đầu lượt mới')] : ['bad', tr('Chưa gửi được'), tr('Không có tài khoản khả dụng')];
  $('#chat-next').dataset.state = cls;
  return h('span', { class: `state ${cls === 'run' ? 'ok' : cls} chat-status`, role: 'status', title: tip },
    running ? h('i', { class: 'pulse', 'aria-hidden': 'true' }) : null, label);
}

function resumeBtn(chat) {
  return h('button', {
    class: 'btn small primary resume-cut', type: 'button', title: ['quota', 'undo'].includes(chat.interrupted.why) ? tf`Lượt gửi lúc ${fmtTime(chat.interrupted.at)} chưa xong` : tf`Lượt gửi lúc ${fmtTime(chat.interrupted.at)} bị ngắt vì ACVX đã tắt`,
    onclick: async (e) => {
      e.currentTarget.disabled = true; // one resume per click
      await guard(() => api(`chats/${encodeURIComponent(chat.id)}/resume`, { method: 'POST', body: {} }));
      const d = await api(`chats/${encodeURIComponent(chat.id)}`).catch(() => null);
      if (d && S.chat?.id === chat.id) { S.chat = d.chat; renderChatHead(); if (d.chat.running) attachTurn(chat.id); }
    },
  }, tr('Tiếp tục lượt bị ngắt'));
}

function renderChatHead() {
  const chat = S.chat;
  flows.render();
  renderTurnBar();
  renderPerm();
  renderAgentBtn();
  if (S.browsers) renderBrowserBtn(); else loadBrowsers().then(renderBrowserBtn);
  if (S.mobiles) renderMobileBtn(); else loadMobiles().then(renderMobileBtn);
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
  const cut = Boolean(chat.interrupted?.text && !chat.running && !S.streaming);
  next.classList.toggle('cut', cut);
  next.append(chatStatusEl(chat));
  // a turn cut off because acm stopped mid-turn (not resumed by itself): offer to go on with it.
  // Right after the status: what comes later in this row is cut when there is no room
  if (cut && chat.interrupted.wait) {
    next.append(h('span', { class: 'hint' }, tf`Tự chạy tiếp khoảng ${fmtTime(chat.interrupted.until)}`), h('button', {
      class: 'btn small', type: 'button', onclick: () => guard(async () => {
        await api(`chats/${encodeURIComponent(chat.id)}/no-wait`, { method: 'POST', body: {} });
        await refreshChat();
      }),
    }, tr('Không chờ nữa')));
  } else if (cut) next.append(resumeBtn(chat));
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
  if (cut && chat.interrupted.ask) {
    const why = `${chat.interrupted.ask === 'undo' ? tr('Chưa chạy vì chưa giữ được trạng thái thư mục để hoàn tác, nên ACVX chờ bạn') : chat.interrupted.ask === 'team' ? tr('Lượt nhóm sẽ chạy lại từ đầu, nên ACVX chờ bạn') : tr('Có bước chưa rõ đã xong hay chưa, nên ACVX chờ bạn')}${chat.interrupted.steps?.length ? `: ${chat.interrupted.steps.join(', ')}` : ''}`;
    next.append(h('span', { class: 'hint cut-why', title: why }, why));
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
  const held = heldCard(S.chat);
  if (held) $('#messages').append(held);
  approvals.sync();
}
/** Draw the messages again with one of them, `from`, staying where it is on the screen: `find` tells which it is now. */
function renderAround(from, find) {
  const box = $('#messages');
  const y = from?.getBoundingClientRect().top ?? 0;
  box.classList.add('measuring'); // laid out in full once: what is out of sight otherwise only has a guessed height
  renderMessages();
  const first = find([...box.querySelectorAll(':scope > .msg')]);
  let at;
  const hold = () => { if (first?.isConnected) { const off = first.getBoundingClientRect().top - y; if (Math.abs(off) >= 1) box.scrollTop += off; } at = box.scrollTop; follow.sync(); };
  hold();
  // the heights are remembered by now; WebKit may still go back to a guess for some, so look again for a few frames
  let frames = 8;
  const settle = () => { if (Math.abs(box.scrollTop - at) < 1) hold(); else frames = 0; if (frames-- > 0) requestAnimationFrame(settle); };
  requestAnimationFrame(() => requestAnimationFrame(() => { box.classList.remove('measuring'); settle(); }));
  return first;
}
/** New messages from elsewhere go under what you read further up. */
function renderBelow() {
  const box = $('#messages');
  const was = [...box.querySelectorAll(':scope > .msg')];
  const y = box.getBoundingClientRect().top;
  const at = was.findIndex((m) => m.getBoundingClientRect().bottom > y);
  // what was streamed here has no number yet: it is between the last one before it that has, and the next that has
  // (your message gets its number when its turn is over, the reply below it does not)
  const known = was.findLastIndex((m, i) => i <= at && m.dataset.at);
  const next = was.findIndex((m, i) => i > at && m.dataset.at);
  const streamed = at > known;
  // the very paragraph: a reply that was streamed here is drawn shorter once it is read back (its steps are folded)
  const parts = (list) => list.flatMap((m) => [...m.querySelectorAll('p, li, pre, h1, h2, h3, h4, tr')]);
  const all = parts(streamed ? was.slice(known + 1, next < 0 ? undefined : next) : was.slice(at, at + 1));
  const line = all.find((e) => e.getBoundingClientRect().bottom > y);
  const same = (e) => e.tagName === line?.tagName && e.textContent === line.textContent;
  const nth = all.filter(same).indexOf(line);
  S.older = Math.max(0, S.transcript.length - LIMIT - (S.shownFrom ?? 0)); // the first one shown stays the first
  renderAround(line ?? was[at], (now) => {
    const there = now.filter((m) => (streamed ? Number(m.dataset.at) > Number(was[known]?.dataset.at ?? -1) && Number(m.dataset.at) < Number(was[next]?.dataset.at ?? Infinity) : m.dataset.at === was[at].dataset.at));
    return parts(there).filter(same)[nth] ?? there[streamed ? at - known - 1 : 0];
  });
}
/** Older messages go above what you read, which stays where it is. */
function showOlder() {
  const box = $('#messages');
  const was = [...box.querySelectorAll(':scope > .msg')];
  S.older += OLDER;
  const first = renderAround(was[0], (now) => now.find((m) => m.dataset.at === was[0]?.dataset.at));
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
  const start = S.shownFrom = Math.max(0, all.length - LIMIT - S.older);
  if (start > 0) {
    box.append(h('button', { class: 'btn small more', onclick: showOlder }, tf`Hiện thêm ${Math.min(OLDER, start)} tin cũ hơn`, start > OLDER ? h('span', { class: 'hint' }, tf`còn ${start}`) : null));
  }
  let lastAgent = null;
  let importedShown = false;
  let prevSrc = null;
  const cps = new Map();
  for (const cp of S.chat.checkpoints ?? []) cps.set(cp.idx, [...(cps.get(cp.idx) ?? []), cp]);
  const claims = new Map((S.chat.claims ?? []).map((x) => [x.idx, x]));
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
    const place = (el) => { el.dataset.at = at; box.append(el); }; // which message it is, to find it again after a redraw
    if (e.role === 'browser') { place(browserLogEl(e)); continue; }
    const next = all[at + 1];
    if (e.handoff) box.append(contextLine(e.handoff, e.profile));
    if (e.lessons?.length) box.append(h('details', { class: 'relay info' }, h('summary', {}, tf`Đã nhắc agent ${e.lessons.length} điều học từ chat của bạn`), h('ul', {}, e.lessons.map((t) => h('li', {}, t)))));
    if (e.memory?.length) box.append(h('details', { class: 'relay info' }, h('summary', {}, tf`Đã gửi agent ${e.memory.length} điều trong bộ nhớ của bạn`), h('ul', {}, e.memory.map((t) => h('li', {}, t)))));
    place(messageEl(e, { last: at === all.length - 1, reply: next?.role === 'user' ? next : null, todosOpen: leftOpen(all, at), at }));
    for (const cp of cps.get(at) ?? []) box.append(checkpointCard(cp));
    const said = claims.has(at) && claimsCard(claims.get(at), S.chat.id);
    if (said) box.append(said);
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

/* ---------------- permission modes (per chat; new chats of a project start with the last one picked there) ---------------- */

const flows = initFlows({ box: $('#flow'), perms: permissionOptions, openSettings: (tab) => openSettings(tab), editCheck: (cwd) => editProjectCheck(cwd, renderMessages), changes: () => showChanges(),
  async follow(chatId) { // a step was started by the server: show it like any turn
    const d = await api(`chats/${encodeURIComponent(chatId)}`);
    if (S.chat?.id !== chatId || S.streaming) return;
    S.chat = d.chat;
    S.transcript = d.transcript;
    renderMessages();
    renderChatHead();
    if (d.chat.running) attachTurn(chatId);
  } });
app.flows = flows;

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
    const now = tf`Chế độ quyền: ${permOf(S.chat).label}${g ? ` (${S.ov.providers[provider].label}: ${g[0][1]})` : ''}`;
    toast(`${now}. ${tr('Chat mới trong dự án này cũng dùng chế độ này.')}`);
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
    menu.append(h('div', { class: 'perm-rules' }, h('span', { class: 'hint' }, tf`Luôn cho phép trong chat này: ${S.chat.allowRules.map((r) => ownServer(r) ?? r.replace(/^mcp:/, 'MCP ').replace(':', ' ')).join(', ')}`),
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

/** What ACVX's own MCP servers are called for you. */
const ownServer = (rule) => ({ 'mcp:acm_browser': tr('trình duyệt'), 'mcp:acm_mobile': 'Android' })[rule] ?? /^mcp:(desktop:(?:view|control)):/.exec(rule)?.[1];

/* Approval card: an agent wants to run a command / edit a file and this chat's mode asks first.
 * `on`: who moves the focus once it is answered, this chat or the board (board.js). */
function approvalCard(ev, profile, chatId = S.chat?.id, on = approvals) {
  const t = toolIcon(ev.tool);
  const ruleName = ev.rule?.startsWith('mcp:') ? tf`mọi công cụ ${ownServer(ev.rule) ?? ev.rule.slice(4)}` : ev.rule?.includes(':') ? ev.rule.split(':')[1] : t.label;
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
        at === null || !e.ts ? null : act(tr('Rẽ nhánh từ đây'), 'branch', () => branchFrom(at, e)),
        at === null || !e.ts ? null : act(tr('Thử lại'), 'retry', () => sendAgain(at, e)),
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

/** Edit one of your sent messages in place; saving sends it from there, in this chat (see sendAgain). */
function editSent(el, at, e) {
  if (el.querySelector('.msg-edit')) return;
  const body = el.querySelector('.msg-body');
  const box = h('textarea', { class: 'queue-edit', rows: Math.min(12, Math.max(2, e.text.split('\n').length)), 'aria-label': tr('Sửa tin') });
  box.value = e.text;
  const done = () => { form.remove(); body.hidden = false; };
  const save = () => { const t = box.value.trim(); if (!t) return toast(tr('Tin nhắn trống'), true); if (t === e.text.trim()) return done(); sendAgain(at, e, t); };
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
 * Thử lại / Sửa, as the Claude apps do it: in this chat. The chat goes back to just before that message of yours,
 * and the message is sent again, as it was or as you changed it (`text`). What came after it leaves the chat; the
 * agent's own session goes back with it, or the agent is given the messages that stay (rewind.mjs on the server).
 * Files the turns that leave had changed are kept as they are, or put back first: you say which.
 */
async function sendAgain(at, e, text = e.text) {
  if (S.streaming) return toast(tr('Đợi lượt đang chạy xong'), true);
  const chat = S.chat;
  if (!chat) return;
  const after = S.transcript.length - at - 1; // its reply, and everything since
  const later = S.transcript.slice(at + 1).some((x) => x.role === 'user' && !x.injected);
  const turns = (chat.checkpoints ?? []).filter((cp) => cp.idx >= at && cp.files && !cp.undone && !cp.live && !cp.concurrent);
  const leaves = later ? tf`Hội thoại quay về ngay trước tin này: ${after} tin sau nó sẽ rời khỏi chat.` : '';
  let undo = false;
  if (turns.length) {
    const files = tf`Các lượt sau tin này đã đổi tệp trong thư mục dự án (${turns.length} lượt). Giữ nguyên các tệp ấy, hay hoàn tác về như trước các lượt đó?`;
    const how = await askChoice(leaves ? `${leaves}\n\n${files}` : files, [['undo', tr('Hoàn tác tệp')], ['keep', tr('Giữ nguyên tệp')]]);
    if (!how) return;
    undo = how === 'undo';
  } else if (later && !await askYes(leaves)) return;
  if (S.chat?.id !== chat.id || S.streaming) return; // meanwhile
  await guard(async () => {
    if (undo && !await undoTurns(turns, chat.id)) return; // a file could not be put back: nothing leaves the chat yet
    if (S.chat?.id !== chat.id) return;
    await send({ again: { at, ts: e.ts, text, edited: text !== e.text, attachments: (e.attachments ?? []).filter((a) => a?.id).map((a) => ({ ...a })) } });
  });
}

/** Rẽ nhánh từ đây: a new chat with the messages up to this one and its reply. The chat you were in stays as it was. */
async function branchFrom(at, e) {
  if (S.streaming) return toast(tr('Đợi lượt đang chạy xong'), true);
  const from = S.chat?.id;
  if (!from) return;
  await guard(async () => {
    const r = await api(`chats/${encodeURIComponent(from)}/branch`, { method: 'POST', body: { at, ts: e.ts, keep: 'reply' } });
    await openChat(r.chat.id);
    loadChats().catch(() => {});
    toast(tr('Đã rẽ nhánh sang chat mới · chat cũ vẫn giữ nguyên'));
  });
}

/** This chat cannot go back (its disk could lose a message): the same in a new chat, with your words waiting in its box. Nothing is sent by itself. */
async function branchBefore(again, why) {
  const from = S.chat?.id;
  if (!await askYes(`${why}\n\n${tr('Rẽ nhánh sang chat mới bây giờ?')}`)) { if (!$('#input').value.trim()) { $('#input').value = again.text; autosize(); } return; }
  await guard(async () => {
    const r = await api(`chats/${encodeURIComponent(from)}/branch`, { method: 'POST', body: { at: again.at, ts: again.ts, keep: 'before' } });
    S.pending.set(r.chat.id, (again.attachments ?? []).map((a) => ({ ...a })));
    await openChat(r.chat.id);
    $('#input').value = again.text;
    autosize(); renderAttachments();
    loadChats().catch(() => {});
    toast(tr('Đã rẽ nhánh sang chat mới · chat cũ vẫn giữ nguyên'));
  });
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
  const canEdit = (q) => !['unknown', 'held'].includes(q.state) && !(q.inject && !idle);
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
      ['unknown', 'held'].includes(list[0].state) ? null : idle ? h('button', { type: 'button', class: 'btn small primary', onclick: () => guard(async () => {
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
      q.state === 'held' ? h('span', { class: 'attach-size' }, q.apart ? tr('chưa gửi: ACVX đã dừng đột ngột, chờ bạn xem lại') : tr('chưa gửi: Telegram không còn được giao việc cho dự án này')) : null,
      ['unknown', 'held'].includes(q.state) ? h('button', { type: 'button', class: 'btn small', 'data-focus-key': `q:again:${q.id}`, title: q.state === 'held' ? tr('Gửi như tin của bạn, từ máy này') : tr('Tin này đã chuyển cho agent nhưng không có xác nhận. Gửi lại có thể làm agent nhận hai lần.'), onclick: () => guard(async () => {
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

/**
 * Send what is in the box, or follow the turn that runs (`attach`). `again`: one of your sent messages goes out again
 * from where it stood, { at, ts, text, edited, attachments } (see sendAgain): the box and what waits in it are left alone.
 */
async function send({ answers = null, attach = false, again = null } = {}) {
  const input = $('#input');
  if (!attach && pendingOpen) return toast(tr('Đang mở cuộc trò chuyện, vui lòng đợi.'));
  const typed = !attach && !again; // from the box
  let text = attach ? '' : again ? again.text.trim() : input.value.trim();
  const files = attach ? [] : again ? again.attachments : pendingOf();
  if (files.some((a) => !a.id && !a.error)) { toast(tr('Đợi tải xong tệp đính kèm'), true); return; }
  const ready = files.filter((a) => a.id);
  if (typed && !answers && S.streaming && S.chat) { await queueMessage(); return; }
  if ((!attach && !text && !ready.length) || S.streaming || !S.chat) return;
  if (!attach && !text) text = tr('Xem các tệp đính kèm.');
  if (!attach) askNotifyPermission();
  const chatId = S.chat.id;
  const sentAt = performance.now();
  if (typed && !answers) hintOutcome(text);
  let turnId = null;
  let unseen = !attach; // the first words are not on screen yet: how long that took is measured (turn-timing.mjs)
  newChatRevisions.delete(chatId);
  if (typed) S.pending.delete(chatId);
  const here = () => S.chat?.id === chatId;
  const st = { nodes: [], hint: '' };
  const view = $('#messages');
  if (typed) {
    input.value = '';
    autosize();
  }
  // Sent again from where it stood: the chat shows what stays, at once. `was` comes back if the server says no.
  const was = again ? { transcript: S.transcript, checkpoints: S.chat.checkpoints, claims: S.chat.claims } : null;
  let accepted = false; // the server took the message: the turn is under way
  if (again) {
    S.transcript = S.transcript.slice(0, again.at);
    if (S.chat.checkpoints) S.chat.checkpoints = S.chat.checkpoints.filter((cp) => !(cp.idx >= again.at));
    if (S.chat.claims) S.chat.claims = S.chat.claims.filter((x) => !(x.idx >= again.at));
    renderTranscript();
    renderTurnBar();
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
  // the message this turn began with, as shown until the turn is saved; a page that only follows the turn gets it below
  let mine = attach ? null : messageEl({ role: 'user', text, ts: new Date().toISOString(), attachments: ready });
  if (mine) box.append(mine);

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
  const waits = waitStatus();
  let doing = ''; // what the line says when nothing is waited for
  const setActivity = (text) => {
    doing = text;
    if (!act.el) return;
    act.label.textContent = waits.text() ?? text;
  };
  /** Once a second, while you look at this chat. */
  const tick = () => {
    if (!act.el || !here() || document.hidden) return;
    const said = waits.text();
    if (said !== null || act.said) act.label.textContent = said ?? doing;
    act.said = said !== null;
    act.time.textContent = said === null ? secs() : ''; // one count at a time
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
    doing = tr('Đang suy nghĩ');
    act.label = h('span', { class: 'act-label' }, waits.text() ?? doing);
    act.time = h('span', { class: 'act-time' }, waits.text() === null ? secs() : '');
    act.el = h('div', { class: 'activity' }, h('span', { class: 'act-spin' }, icon('sparkle', { size: 15 })), act.label, act.time);
    clearInterval(act.timer);
    act.timer = setInterval(tick, 1000);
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
    if (ev.type === 'rewound') {
      // "Thử lại" / "Sửa" on another page took the chat back to before one of your messages: what left it goes here too
      if (here() && S.transcript.length > ev.at) {
        S.transcript = S.transcript.slice(0, ev.at);
        if (S.chat.checkpoints) S.chat.checkpoints = S.chat.checkpoints.filter((cp) => !(cp.idx >= ev.at));
        if (S.chat.claims) S.chat.claims = S.chat.claims.filter((x) => !(x.idx >= ev.at));
        renderMessages();
        renderTurnBar();
      }
      return;
    }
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
        mine = messageEl({ role: 'user', text: ev.text, ts: ev.ts, attachments: ev.attachments });
        box.append(mine);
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
    if (ev.type === 'status' && 'step' in ev) {
      if (!waits.take(ev, turnId)) return;
      ensureLive(currentProfile);
      tick();
    } else if (ev.type === 'status') {
      currentProfile = ev.text.split(' · ')[0];
      setHint(`▸ ${serverText(ev.text)}`);
      if (live && !liveBody.children.length) {
        // nothing shown yet: the bubble belongs to the account that actually runs
        liveWho.textContent = serverText(currentProfile); // an account, or what ACVX is opening for it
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
    } else if (ev.type === 'claims') {
      if (S.chat?.id === chatId && !S.chat.claims?.some((x) => x.id === ev.claims.id)) (S.chat.claims ??= []).push(ev.claims);
      const card = claimsCard(ev.claims, chatId);
      if (card) box.append(card);
    } else if (ev.type === 'note') {
      box.append(h('div', { class: 'relay info' }, serverText(ev.text)));
    } else if (ev.type === 'done') {
      waits.clear();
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
        body: JSON.stringify({ text, ...(answers ? { answers } : {}), ...(ready.length ? { attachments: ready.map((a) => a.id) } : {}), ...(again ? { rewind: { at: again.at, ts: again.ts } } : {}) }),
      });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      // refused, so it is in no chat: your words go back to the box
      if (typed && !answers && here() && !input.value.trim()) { input.value = text; autosize(); S.pending.set(chatId, ready); renderAttachments(); box.drop(mine); }
      throw Object.assign(new Error(serverText(data.error) ?? `HTTP ${res.status}`), { offer: data.offer });
    }
    accepted = true;
    turnId = res.headers.get('x-acm-turn');
    await followTurn({
      first: res,
      reopen: (turn, from) => fetch(`/api/chats/${encodeURIComponent(chatId)}/stream?turn=${turn}&from=${from}`, { headers: { 'x-acm-token': TOKEN } }),
      lost: () => { waits.gone(); tick(); },
      resumed: () => { dropDraft(); if (here()) follow.sync(); waits.back(); setActivity(tr('Đang suy nghĩ')); }, // what it waits for comes first (follower.mjs)
      handle: show,
    });
  } catch (error) {
    stopActivity();
    if (live && !liveBody.children.length) box.drop(live);
    if (again && !accepted) {
      // not sent again: the chat is as it was (drawn again below, from what the server has), and what you changed is not lost
      box.drop(mine);
      if (here()) { S.transcript = was.transcript; S.chat.checkpoints = was.checkpoints; S.chat.claims = was.claims; renderMessages(); renderTurnBar(); }
      if (error.offer === 'branch' && here()) branchBefore(again, error.message);
      else {
        if (again.edited && here() && !input.value.trim()) { input.value = again.text; autosize(); }
        toast(error.message, true);
      }
    } else box.append(h('div', { class: 'relay bad' }, error.message));
  } finally {
    dropDraft();
    painter.flush();
    steps.clear(); // nothing runs once the turn is over
    waits.clear();
    if (act.el) stopActivity(liveBody?.children.length ? tr('Xong') : null);
    if (live && !liveBody.children.length) box.drop(live);
    S.streams.delete(chatId);
    tasks.end(chatId);
    syncComposer();
    S.settling = (S.settling ?? 0) + 1; // read back below: until then the page knows less than the server
    await guard(async () => {
      await loadOverview();
      await loadChats();
      if (!here()) return; // you are in another chat: this one shows its saved turn when opened
      // Keep what was streamed on screen (thinking, tool steps, notes); only refresh the data.
      const d = await api(`chats/${encodeURIComponent(chatId)}`);
      S.chat = d.chat;
      S.transcript = d.transcript;
      syncNextHint();
      if (idle || (again && !accepted)) renderMessages(); // nothing was streamed here: show the saved turn
      else {
        // the message this turn began with is in the history now: it can be sent again or changed like the others
        const at = turnId && mine?.isConnected ? d.transcript.findIndex((x) => x.role === 'user' && x.turn === turnId && !x.injected) : -1;
        if (at >= 0) { const saved = messageEl(d.transcript[at], { at }); saved.dataset.at = at; mine.replaceWith(saved); }
      }
      renderChatHead();
      renderChatSettings();
      renderQueue();
      if (d.chat.running) attachTurn(chatId); // the messages you queued went out as the next turn
    });
    S.settling -= 1;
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

// keep the countdowns fresh between overview refreshes
setInterval(() => {
  for (const el of document.querySelectorAll('.gauge-reset[data-reset-at]')) el.textContent = resetText(Number(el.dataset.resetAt), !!el.dataset.unused);
}, 30_000);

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
  const mob = (S.mobiles ?? []).find((x) => x.id === chat.mobile);
  if (S.mobiles?.length) sec.append(envRow('phone', 'Android', mob ? mob.name : tr('không dùng'), { onclick: () => $('#toggle-mobile')?.click() }));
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
    h('summary', {}, h('span', { class: 'strong' }, tr('Kết nối')), icon('chevronRight', { size: 14 }), h('span', { class: 'env-value' }, tf`${mcp.length + (br ? 1 : 0) + (mob ? 1 : 0)} đang bật`)));
  const list = h('div', { class: 'env-list' });
  if (br) list.append(envRow('globe', tf`Trình duyệt ${br.name}`, 'acm_browser'));
  if (mob) list.append(envRow('phone', `Android ${mob.name}`, 'acm_mobile'));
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
  box.append(h('p', { class: 'hint proj-acc-hint' }, tr('Nghiệm thu:'), ' ', chat.accept ? tf`${chat.accept} tiêu chí.` : tr('chưa có tiêu chí.'), ' ',
    h('button', { type: 'button', class: 'linkish', onclick: () => openAccept(chat) }, tr('Mở…')), ' · ', h('button', { type: 'button', class: 'linkish', onclick: () => openTakeover(chat) }, tr('Chuyển sang agent khác…'))));
  box.append(scheduleSettings(chat));
  // One agent does the work unless you ask for more, so the rest is folded. It is open where it is in use;
  // once you open or close it yourself it stays that way in every chat.
  const inUse = Boolean(chat.flow) || (chat.team?.effective ?? 'off') !== 'off';
  const kept = localStorage.getItem('acm.chatMore');
  box.append(h('details', { class: 'chat-adv', id: 'chat-more', open: kept ? kept === '1' : inUse },
    h('summary', { onclick: (e) => localStorage.setItem('acm.chatMore', e.currentTarget.parentElement.open ? '0' : '1') },
      tr('Nâng cao'), h('span', { class: 'hint' }, ` · ${inUse ? tr('đang dùng') : tr('quy trình, nhóm agent')}`)),
    h('p', { class: 'hint proj-acc-hint' }, tr('Quy trình:'), ' ', h('button', { type: 'button', class: 'linkish', onclick: () => guard(flows.startDialog) }, tr('Chạy quy trình…'))),
    teamSettings(chat)));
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
  if (r.code === 'can') {
    return r.what.includes('browser') ? tf`${instead} không dùng được trình duyệt của chat này`
      : r.what.includes('mobile') ? tf`${instead} không dùng được Android của chat này` : tf`${instead} không hỏi bạn được trước khi sửa file`;
  }
  if (r.code === 'history') return tf`Trong dự án này, thay đổi qua được kiểm tra: ${name} ${r.good}/${r.judged}, ${instead} ${r.nextGood}/${r.nextJudged}`;
  if (r.code === 'quota') return tf`Quota còn lại: ${name} ${100 - r.used}%, ${instead} ${100 - r.nextUsed}%`;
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
    const top = scarcest(p.quota);
    const meter = !top ? null : h('span', { class: `am-quota${top.old ? ' old' : ` ${leftLevel(top.left)}`}`, title: `${tr('Quota còn lại (cửa sổ còn ít nhất)')}${top.partial ? ` · ${tr('Một số hạn mức chưa rõ')}` : ''}${top.old ? ` · ${tr('Số liệu cũ, có thể đã khác')}` : ''}` },
      h('span', { class: 'am-bar' }, h('i', { style: `width:${top.left}%` })), leftText(top.left));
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
  for (const m of list) if (m.needs !== undefined) {
    // this Claude Code is too old for it: the way to get it, not a choice that would fail
    models.push(item(false, m.label, tf`Cần Claude Code ${m.needs} trở lên. Bấm để cập nhật.`, () => { closeAgentMenu(); openSettings('updates'); }, null, icon('arrowDown', { size: 15 })));
  } else models.push(item(o.model === m.id, m.label === m.id ? m.id : m.label, m.description ?? (m.label === m.id ? null : m.id), () => setOverride(prov, { model: m.id })));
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
      h('button', { type: 'button', class: 'linkish', onclick: () => { closeAgentMenu(); openHandoff(chat.id); } }, tr('Ràng buộc khi bàn giao…')),
      h('button', { type: 'button', class: 'linkish', onclick: () => { closeAgentMenu(); openTakeover(chat); } }, tr('Chuyển sang agent khác…'))));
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

/* ---------------- browser of the chat ---------------- */

async function loadBrowsers() {
  try { S.browsers = (await api('browsers')).browsers; } catch { S.browsers ??= []; }
}
function renderBrowserBtn() {
  const btn = $('#browser-btn');
  btn.hidden = !S.chat;
  const b = (S.browsers ?? []).find((x) => x.id === S.chat?.browser);
  btn.className = `perm-btn${b ? ' env-on' : ''}`;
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
  for (const m of ['browser', 'mobile']) {
    $(`#${m}-menu`).hidden = true;
    $(`#${m}-btn`).setAttribute('aria-expanded', 'false');
  }
}

/* ---------------- Android of the chat ---------------- */

async function loadMobiles() {
  try { S.mobiles = (await api('mobiles')).mobiles; } catch { S.mobiles ??= []; }
}
/** All of it stays out of sight on a computer without an Android emulator. */
function renderMobileBtn() {
  const btn = $('#mobile-btn');
  const m = (S.mobiles ?? []).find((x) => x.id === S.chat?.mobile);
  for (const id of ['#toggle-mobile', '#vtab-mobile']) $(id).hidden = !S.mobiles?.length;
  btn.hidden = !S.chat || !S.mobiles?.length;
  btn.className = `perm-btn${m ? ' env-on' : ' icon-only'}`;
  btn.replaceChildren(icon('phone', { size: 13 }), m ? h('span', {}, m.name) : '', icon('chevronDown', { size: 12 }));
  btn.title = tf`Android của chat: ${m ? m.name : tr('không có')}. Bấm để đổi`; // a narrow row shows no name
  btn.setAttribute('aria-label', btn.title);
}
async function setMobile(id) {
  if (!S.chat) return;
  await guard(async () => {
    const r = await api(`chats/${encodeURIComponent(S.chat.id)}`, { method: 'PATCH', body: { mobile: id } });
    S.chat = r.chat;
    renderMobileBtn();
    phonePane.chatChanged(S.chat); // the Android tab shows the one you chose
    const m = S.mobiles.find((x) => x.id === id);
    toast(m ? tf`Chat này dùng ${m.name}; ACVX tự mở khi agent chạy` : tr('Chat này không gắn Android'));
  });
}
async function openMobileMenu() {
  await loadMobiles();
  const menu = $('#mobile-menu');
  const cur = S.chat?.mobile ?? null;
  const item = (id, label, desc, ico) => h('button', {
    type: 'button', role: 'menuitemradio', class: `perm-item${id === cur ? ' on' : ''}`, 'aria-checked': String(id === cur),
    onclick: () => { closeMenus(); setMobile(id); },
  }, icon(ico, { size: 15 }), h('span', { class: 'perm-text' }, h('span', { class: 'perm-label' }, label), h('span', { class: 'perm-desc' }, desc)), id === cur ? icon('check', { size: 14 }) : null);
  menu.replaceChildren(
    item(null, tr('Không Android'), tr('Agent không điều khiển máy ảo Android nào'), 'x'),
    ...S.mobiles.map((m) => item(m.id, m.name, [m.api && `API ${m.api}`, m.chat ? tf`chat "${m.chat}" đang dùng` : m.running ? tr('đang mở') : tr('ACVX tự mở khi cần')].filter(Boolean).join(' · '), 'phone')),
    h('div', { class: 'perm-rules' }, h('span', { class: 'perm-desc' }, tr('Máy ảo có sẵn trên máy bạn: app và tài khoản đã đăng nhập trong đó được giữ nguyên.'))));
  menu.hidden = false;
  $('#mobile-btn').setAttribute('aria-expanded', 'true');
  menu.querySelector('.perm-item.on')?.focus();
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
const phonePane = initPhonePane({ h, icon, api, toast, $ });
viewer = app.viewer = initViewer({ h, icon, api, toast, getChat: () => S.chat, $, browserPane: initBrowserPane({ h, icon, api, toast, $, getChat: () => S.chat, onLogged: onBrowserLogged }), phonePane });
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
$('#mobile-btn').addEventListener('click', (e) => { e.stopPropagation(); const was = $('#mobile-menu').hidden; closeMenus(); if (was) openMobileMenu(); });
$('#agent-btn').addEventListener('click', (e) => { e.stopPropagation(); const was = $('#agent-menu').hidden; closeMenus(); if (was) openAgentMenu(); });
document.addEventListener('pointerdown', (e) => { if (!e.target.closest?.('.perm-wrap')) closeMenus(); });
for (const m of ['#perm-menu', '#browser-menu', '#mobile-menu', '#agent-menu', '#attach-menu']) $(m).addEventListener('keydown', (e) => {
  const items = [...$(m).querySelectorAll('.perm-item')];
  const i = items.indexOf(document.activeElement);
  if (e.key === 'Escape') { e.stopPropagation(); closeMenus(); $({ '#perm-menu': '#perm-btn', '#browser-menu': '#browser-btn', '#mobile-menu': '#mobile-btn', '#agent-menu': '#agent-btn', '#attach-menu': '#attach-btn' }[m]).focus(); }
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
      await offerPack(r.cwd, r.pack);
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
{ // a chat that was open for long: the first letters have the server read ahead what the turn's undo point needs (api-chat.mjs)
  let last = { id: null, at: 0 };
  $('#input').addEventListener('input', () => {
    const id = S.chat?.id;
    if (!id || (last.id === id && Date.now() - last.at < 600_000)) return;
    last = { id, at: Date.now() };
    api(`chats/${encodeURIComponent(id)}/suggest`).catch(() => {}); // only a head start
  });
}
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
        if (S.settling) seen = ''; // a turn has just ended and is being read back: look again after that
        else if (seq !== openSeq || S.streaming || d.chat.id !== S.chat?.id) { /* changed meanwhile */ } else if (d.chat.running) {
          S.chat = d.chat;
          renderChatHead();
          attachTurn(d.chat.id);
        } else if (d.transcript.length !== S.transcript.length || d.transcript.at(-1)?.ts !== S.transcript.at(-1)?.ts || Boolean(d.chat.external) !== Boolean(S.chat.external)) {
          // as long as before, with another last message: "Thử lại" / "Sửa" of the last one, done in another page
          const box = $('#messages');
          const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
          S.chat = d.chat;
          S.transcript = d.transcript;
          if (atBottom) renderMessages(); else renderBelow();
          renderChatHead();
        }
      } catch { /* chat deleted elsewhere */ }
    }
    if (S.tab === 'projects') await refreshProjects().catch(() => {});
    if (S.tab === 'history' && !$('#history-q').value.trim()) searchHistory();
  }, 3000);
  setInterval(() => { if (document.hidden) api('overview').catch(() => {}); }, 30_000);
  // Quota is refreshed by the server once a minute; the 15 s overview poll above shows it.
})();
