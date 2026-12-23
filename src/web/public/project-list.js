/*
 * The project list at the side: projects, your folders, their conversations, and moving them by hand.
 */
import { $, S, ago, api, app, askText, askYes, baseName, emptyState, fmtTime, guard, h, keepFocus, toast } from './ui.js';
import { tf, tr } from './i18n.js';
import { refreshChat } from './accounts.js';
import { carrySection } from './carry.js';
import { icon } from './icons.js';
import { appName, branchMark, deleteAction, dotOf, folderKey, itemAction, itemName, providerOf, runMark, runText } from './marks.js';
import { serverText } from './server-text.js';

const PROJECT_PAGE = 5; // conversations a group shows when opened
const PROJECT_MORE = 10; // added by each "Xem thêm"

export async function refreshProjects() {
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

export async function loadProjectItems(key) {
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
export let dragKey = null;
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
export async function resetProjectOrder() {
  if (!await askYes(tr('Bỏ thứ tự tự xếp, quay về sắp theo hoạt động mới nhất?'))) return;
  await guard(async () => {
    await api('projects', { method: 'PATCH', body: { order: [] } });
    await refreshProjects();
    if ($('#project-reset-order').hidden && document.activeElement === document.body) $('#project-q').focus();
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
    if (deleteChats && S.chat && folderKey(S.chat.cwd) === p.key) { S.chat = null; S.transcript = []; localStorage.removeItem('acm.chat'); app.renderMessages(); app.renderChatSettings(); }
    toast(tf`Đã ẩn dự án${r.removed ? tf`, xoá ${r.removed} chat` : ''}`);
    await app.loadChats();
    await refreshProjects();
  });
}

/** A project's name and folder. The folder: where you moved it to; ACVX moves what it keeps about it, never your files. */
function editProject(p, { at = 'name' } = {}) {
  const auto = p.autoName ?? baseName(p.cwd);
  const name = h('input', { type: 'text', maxlength: 80, autocomplete: 'off', value: p.name ?? auto });
  const path = h('input', { type: 'text', required: true, spellcheck: 'false', autocomplete: 'off', value: p.cwd });
  const pick = h('button', { type: 'button', class: 'btn with-icon' }, icon('folder', { size: 14 }), tr('Chọn…'));
  const err = h('p', { class: 'hint form-error', role: 'alert' });
  const ok = h('button', { type: 'submit', class: 'btn primary' }, tr('Lưu'));
  const dlg = h('dialog', { class: 'small-dialog', 'aria-label': tr('Sửa dự án') });
  const close = () => dlg.close();
  pick.addEventListener('click', async () => {
    pick.disabled = true;
    err.textContent = tr('Đang mở hộp chọn thư mục trên máy…');
    try {
      const r = await api('pick-folder', { method: 'POST', body: { start: path.value.trim() } });
      if (r.path) path.value = r.path;
      err.textContent = '';
    } catch (e) { err.textContent = e.message; } finally { pick.disabled = false; }
  });
  const save = async (e) => {
    e.preventDefault();
    if (ok.disabled) return;
    ok.disabled = true;
    err.textContent = '';
    try {
      const t = name.value.trim();
      if (t !== (p.name ?? auto)) await api('projects', { method: 'PATCH', body: { cwd: p.cwd, name: t } });
      const to = path.value.trim().replace(/^"(.*)"$/, '$1');
      if (to !== p.cwd) {
        err.textContent = tr('Đang chuyển những gì ACVX giữ của dự án…');
        const moved = await moveProjectPath(p, to);
        close();
        const parts = (moved.left ?? []).map((l) => serverText(l.name)).join(', ');
        // what the project cannot be at its new folder without is still to come: that is not "moved"
        if (moved.left?.some((l) => l.keep)) toast(tf`Chưa đổi xong thư mục của dự án, còn: ${parts}. ACVX sẽ làm tiếp khi bạn thử lại hoặc mở lại ACVX.`, true);
        else {
          toast(tf`Đã đổi thư mục của dự án, ${moved.chats} chat đi theo`);
          if (moved.left?.length) toast(moved.goesOn ? tf`Dự án đã ở thư mục mới, nhưng còn phần chưa chuyển xong: ${parts}. ACVX sẽ làm tiếp khi mở lại.` : tf`Không chuyển theo được: ${parts}. Phần này vẫn được giữ ở chỗ cũ trong dữ liệu của ACVX.`, true);
        }
        // only when they stayed behind for that reason; when they could not be written yet, they are among what is left above
        if (moved.parts ? moved.parts.undo === 'kept' : moved.undo === false) toast(tr('Mốc hoàn tác cũ không theo được, vì thư mục mới đã có mốc riêng.'));
        await alsoMoved(moved.others);
      } else close();
      await app.loadChats();
      await refreshProjects();
      if (S.chat) await refreshChat();
    } catch (e2) { err.textContent = e2.message; } finally { ok.disabled = false; }
  };
  dlg.append(h('form', { class: 'dialog-form', onsubmit: save },
    h('div', { class: 'dialog-head' }, h('h2', {}, tr('Sửa dự án')), h('button', { type: 'button', class: 'btn ghost icon', 'aria-label': tr('Đóng'), onclick: close }, icon('x', { size: 16 }))),
    h('label', { class: 'field' }, tr('Tên hiển thị (để trống = tên tự động)'), name),
    h('label', { class: 'field' }, tr('Thư mục dự án'), h('span', { class: 'field-row' }, path, pick)),
    h('p', { class: 'hint' }, tr('Đã chuyển hoặc đổi tên thư mục ở ngoài? Chọn chỗ mới ở đây: chat, tên, tài khoản, mốc hoàn tác và lịch sử Claude, Codex, Gemini của dự án đi theo. ACVX không động vào file trong thư mục.')),
    err,
    p.missing ? null : carrySection(p),
    h('div', { class: 'dialog-actions' }, h('button', { type: 'button', class: 'btn', onclick: close }, tr('Huỷ')), ok)));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  (at === 'path' ? path : name).select();
}

async function moveProjectPath(p, path) {
  const r = await api('projects', { method: 'PATCH', body: { cwd: p.cwd, path } });
  if (S.openProjects.delete(p.key ?? folderKey(p.cwd))) S.openProjects.add(r.key);
  localStorage.setItem('acm.openProjects', JSON.stringify([...S.openProjects]));
  return r;
}

/** Projects next to it that are gone from the old place and there in the new one. */
async function alsoMoved(others) {
  if (!others?.length) return;
  const names = others.slice(0, 8).map((o) => `• ${o.name ?? baseName(o.cwd)}: ${o.to}`).join('\n') + (others.length > 8 ? '\n…' : '');
  if (!await askYes(tf`${others.length} dự án khác cũng đã nằm ở chỗ mới. Đổi thư mục cho chúng luôn?\n${names}`)) return;
  const failed = [];
  for (const o of others) try { await moveProjectPath(o, o.to); } catch (e) { failed.push(`${baseName(o.cwd)}: ${e.message}`); }
  toast(failed.length ? failed.join('\n') : tf`Đã đổi thư mục của ${others.length} dự án`);
}

/**
 * Accounts of one project folder: which run there first, and optionally only those (so company
 * work never runs on a personal account). Applies to every chat and team agent in that folder.
 */
export function editProjectAccounts(cwd, current, label = baseName(cwd)) {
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

export function renderProjects() {
  const list = $('#project-list');
  $('#project-reset-order').hidden = !S.projects.some((p) => p.pinned);
  keepFocus(list, () => drawProjects(list), () => list.querySelector('.proj-head'));
}

export let dragFolder = null;
const folderById = () => new Map(S.folders.map((f) => [f.id, f]));
/** "IOC › Web" for a folder id. */
function folderPath(id, byId = folderById()) {
  const names = [];
  const seen = new Set();
  for (let cur = byId.get(id); cur && !seen.has(cur.id); cur = byId.get(cur.parent)) { seen.add(cur.id); names.unshift(cur.name); }
  return names.join(' › ');
}
/** Folders in tree order with their depth, skipping `skip` and everything under it. */
export function folderTree(skip = null) {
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

export async function newFolder(parent = null) {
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
      : emptyState('li', '', tr('Chưa có lịch sử. Nạp lịch sử mọi tài khoản hoặc mở chat mới ở một thư mục.'), [[tr('Nạp lịch sử'), reindex, true], [tr('Chat mới') + '…', () => app.newChat()]]));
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
        onclick: (e) => { e.stopPropagation(); app.newChat(p.cwd); },
      }, icon('plus', { size: 13 })),
      h('button', {
        class: 'btn ghost icon rename', type: 'button', title: tr('Sửa tên và thư mục'), 'aria-label': tf`Sửa dự án ${p.name ?? baseName(p.cwd)}`,
        onclick: (e) => { e.stopPropagation(); editProject(p); },
      }, icon('pencil', { size: 13 })),
      h('button', {
        class: 'btn ghost icon rename', type: 'button', title: p.folder ? tf`Nhóm: ${folderPath(p.folder, byId)} · bấm để chuyển` : tr('Chuyển vào nhóm…'), 'aria-label': tf`Chuyển ${label} vào nhóm`,
        onclick: (e) => { e.stopPropagation(); pickFolderDialog({ title: tf`Chuyển "${label}" vào nhóm`, current: p.folder, onPick: (to) => moveProjectTo(p, to) }); },
      }, icon('folder', { size: 13 })),
      p.hidden
        ? h('button', { class: 'btn ghost icon rename', type: 'button', title: tr('Hiện lại dự án'), 'aria-label': tr('Hiện lại dự án'), onclick: (e) => { e.stopPropagation(); hideItem({ cwd: p.cwd }, false); } }, icon('eye', { size: 13 }))
        : h('button', { class: 'btn ghost icon rename', type: 'button', title: tr('Ẩn / xoá dự án'), 'aria-label': tf`Ẩn dự án ${label}`, onclick: (e) => { e.stopPropagation(); removeGroup(p); } }, icon('trash', { size: 13 }))),
    h('span', { class: 'proj-meta' },
      p.missing ? h('button', {
        class: 'proj-missing', type: 'button', title: tf`Không thấy ${p.cwd}. Đã chuyển hay đổi tên? Bấm để chọn chỗ mới.`,
        onclick: (e) => { e.stopPropagation(); editProject(p, { at: 'path' }); },
      }, tr('Đổi thư mục')) : null,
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
        onclick: () => guard(() => app.openChat(it.id)),
        onkeydown: (e) => { if (e.key === 'Enter') guard(() => app.openChat(it.id)); },
      },
      h('span', { class: 'item-title' }, runMark(it) ?? h('i', { class: `dot ${prov ?? ''}` }), branchMark(it), itemName(it.title || tr('Chat chưa đặt tên')),
        deleteAction(it, () => app.removeChat(it.id, it.title))),
      runText(it) ? h('span', { class: 'item-sub live' }, sub) : null));
    } else {
      const live = sessionLive(it);
      const sub = `${live ? tf`đang hoạt động trong ${appName(it.provider)} · ` : ''}${ago(it.ts)} · ${it.n_msgs} ${tr('tin')} · ${it.id.slice(0, 8)}${it.copies?.length ? tf` · có bản sao ${[...new Set(it.copies.map((c) => appName(c.provider)))].join('/')}` : ''}`;
      body.append(h('div', {
        class: 'item', tabindex: 0, title: tf`${it.title || it.id.slice(0, 8)}\nPhiên gốc ${appName(it.provider)}. Bấm để mở thành chat ACVX và chat tiếp.\n${sub}`,
        'data-focus-key': `s:${it.id}`,
        onclick: () => app.importSession(it.id),
        onkeydown: (e) => { if (e.key === 'Enter') app.importSession(it.id); },
      },
      h('span', { class: `item-title${it.hidden ? ' is-hidden' : ''}` }, sessionLive(it) ? h('i', { class: 'pulse ext', title: tf`Vừa có hoạt động trong ${appName(it.provider)}` }) : h('i', { class: `dot ${it.provider}` }), itemName(it.title || it.id.slice(0, 8)),
        it.hidden ? itemAction(tr('Hiện lại phiên này'), 'eye', () => hideItem({ session: it.id }, false))
          : itemAction(tr('Ẩn phiên này (không xoá lịch sử của agent)'), 'eyeOff', () => hideItem({ session: it.id }, true))),
      live ? h('span', { class: 'item-sub live' }, sub) : null));
    }
  }
  if (data.more) {
    body.append(h('button', { class: 'proj-more', type: 'button', title: tf`Còn ${data.more} mục cũ hơn`, 'data-focus-key': `m:${p.key}`, onclick: () => moreProjectItems(p.key) }, tf`Xem thêm (${data.more})`));
  }
  if (!data.items.length) body.append(h('button', { class: 'proj-more', type: 'button', onclick: () => app.newChat(p.cwd) }, tr('+ Chat mới ở thư mục này')));
  return body;
}

export async function reindex() {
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

export function renderIndexStatus() {
  const ix = S.ov?.index?.indexing;
  if (!ix) return;
  $('#btn-reindex').title = ix.lastAt
    ? tf`Cập nhật lịch sử mọi tài khoản · Lần cuối ${fmtTime(ix.lastAt)}`
    : tr('Cập nhật lịch sử mọi tài khoản');
  if (!$('#btn-reindex').disabled) $('#index-status').textContent = ix.running ? tr('Đang cập nhật lịch sử…') : '';
}
