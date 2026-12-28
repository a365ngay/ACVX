import { createHash, randomUUID } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { join, parse } from 'node:path';

import { onDisk } from './history/parse.mjs';
import { deleteChat, isUnsaved, listChats, readChatTranscript, viewChats } from './chats.mjs';
import { checkedInputs } from './check-inputs.mjs';
import { claudeAppGroupNames, claudeAppTitles } from './claude-app.mjs';
import { PERMISSION_MODES } from './config.mjs';
import { readJsonOr, sameFile, writeJsonAtomic } from './fsx.mjs';
import { isExternal } from './history/sources.mjs';
import { pathNow, remapPath } from './path-map.mjs';
import { indexPath, openHubIndex } from './sessions.mjs';
import { CHECK_MINUTES, CHECK_MINUTES_MAX, commandProblem } from './verify.mjs';

/*
 * Conversations grouped by local project folder. One folder = one group holding:
 *  - acm chats whose working folder is that folder;
 *  - native Claude / Codex sessions (every account: their history is shared through the hub, so
 *    the index sees all of them) recorded with that folder as cwd.
 * A native session that an acm chat imported or continues (same session id) is shown under that
 * chat instead of twice.
 */

/** Folder key: same folder however it was written (case, slashes, trailing separator, \\?\ prefix). */
export function normCwd(p) {
  if (!p || typeof p !== 'string') return null;
  let s = p.trim().replace(/^\\\\\?\\/, '');
  const windowsLike = /^[a-z]:/i.test(s) || s.startsWith('\\\\');
  if (windowsLike) {
    s = s.replace(/\//g, '\\').replace(/\\+$/, '');
    if (/^[a-z]:$/i.test(s)) s += '\\';
    // a Claude Code worktree belongs to its repository's group
    return s.toLowerCase().replace(/\\\.claude\\worktrees\\[^\\]+(\\.*)?$/, '');
  }
  return s.replace(/\/+$/, '').replace(/\/\.claude\/worktrees\/[^/]+(\/.*)?$/, '') || '/';
}

/** Do two paths lead to one folder? The same one however it is written, or one of them goes there by a link. */
export const sameFolder = (a, b) => { const [x, y] = [normCwd(a), normCwd(b)]; return x === y || Boolean(x && y && sameFile(x, y)); };

/** Group names live in the shared hub (projects.json: folder key -> { name }), so every account sees them. */
function namesFile(cfg) {
  return join(cfg.hub, 'projects.json');
}

/**
 * { groups: { key: { name, folder } }, order: [key, ...], folders: { id: { name, parent } }, folderOrder: [id, ...] }
 * — order is the user's manual arrangement; folders are the user's own tree of nhóm (IOC › Web › …)
 * that project folders are filed under; moved: [{ from, to, at, dirs }], the projects you gave another folder (relocate.mjs).
 */
export function readMeta(cfg) {
  const raw = readJsonOr(namesFile(cfg), {}) ?? {};
  const hidden = { groups: raw.hidden?.groups ?? [], sessions: raw.hidden?.sessions ?? [] };
  const folders = raw.folders && typeof raw.folders === 'object' && !Array.isArray(raw.folders) ? raw.folders : {};
  const folderOrder = Array.isArray(raw.folderOrder) ? raw.folderOrder.filter((id) => folders[id]) : [];
  const moved = Array.isArray(raw.moved) ? { moved: raw.moved } : {};
  if (raw.groups || raw.order || raw.hidden || raw.folders || raw.moved) return { groups: raw.groups ?? {}, order: Array.isArray(raw.order) ? raw.order : [], hidden, folders, folderOrder, ...moved };
  return { groups: raw, order: [], hidden, folders, folderOrder }; // first version stored names only
}

/* ---------------- folders: the user's own tree of nhóm (cha › con › …) ---------------- */

export const FOLDER_DEPTH = 8;
const cleanName = (name) => (typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 80) : '');

/** Folders in display order (siblings by folderOrder, then name), each with its parent id or null. */
export function listFolders(cfg) {
  const { folders, folderOrder } = readMeta(cfg);
  return foldersOf(folders, folderOrder);
}

function foldersOf(folders, folderOrder) {
  const rank = new Map(folderOrder.map((id, i) => [id, i]));
  return Object.entries(folders)
    .filter(([, f]) => f && typeof f === 'object')
    .map(([id, f]) => ({ id, name: String(f.name ?? ''), parent: f.parent && folders[f.parent] && f.parent !== id ? f.parent : null }))
    .sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || a.name.localeCompare(b.name, 'vi'));
}

/** Depth of a folder (1 = top level); Infinity when its parents loop. */
function depthOf(folders, id) {
  let d = 0;
  const seen = new Set();
  for (let cur = id; cur && folders[cur]; cur = folders[cur].parent) {
    if (seen.has(cur)) return Infinity;
    seen.add(cur);
    d += 1;
  }
  return d;
}

/** Height of the subtree under a folder (1 = no children). */
function heightOf(folders, id, seen = new Set()) {
  if (seen.has(id)) return Infinity;
  seen.add(id);
  let h = 0;
  for (const [cid, f] of Object.entries(folders)) if (f?.parent === id) h = Math.max(h, heightOf(folders, cid, seen));
  return h + 1;
}

function checkParent(folders, id, parent) {
  if (parent == null) return null;
  if (!folders[parent]) throw new Error('Không tìm thấy nhóm cha');
  for (let cur = parent, n = 0; cur; cur = folders[cur]?.parent, n++) {
    if (cur === id) throw new Error('Không thể chuyển nhóm vào chính nó hoặc nhóm con của nó');
    if (n > 100) throw new Error('Cây nhóm bị lặp');
  }
  const height = id && folders[id] ? heightOf(folders, id) : 1;
  if (depthOf(folders, parent) + height > FOLDER_DEPTH) throw new Error(`Tối đa ${FOLDER_DEPTH} tầng nhóm`);
  return parent;
}

export function createFolder(cfg, { name, parent = null } = {}) {
  const clean = cleanName(name);
  if (!clean) throw new Error('Thiếu tên nhóm');
  const meta = readMeta(cfg);
  if (Object.keys(meta.folders).length >= 500) throw new Error('Quá nhiều nhóm');
  const id = `f_${randomUUID().slice(0, 8)}`;
  meta.folders[id] = { name: clean, parent: checkParent(meta.folders, id, parent || null) };
  meta.folderOrder = [...meta.folderOrder.filter((x) => meta.folders[x]), id];
  writeJsonAtomic(namesFile(cfg), meta, { copy: true });
  return { id, ...meta.folders[id] };
}

/** Rename and/or move a folder (parent null = top level). */
export function updateFolder(cfg, id, { name, parent } = {}) {
  const meta = readMeta(cfg);
  const f = meta.folders[id];
  if (!f) throw new Error('Không tìm thấy nhóm');
  if (name !== undefined) {
    const clean = cleanName(name);
    if (!clean) throw new Error('Thiếu tên nhóm');
    f.name = clean;
  }
  if (parent !== undefined) f.parent = checkParent(meta.folders, id, parent || null);
  writeJsonAtomic(namesFile(cfg), meta, { copy: true });
  return { id, ...f };
}

/** Delete a folder: its sub-folders and projects move up to its parent. Nothing else is touched. */
export function deleteFolder(cfg, id) {
  const meta = readMeta(cfg);
  const f = meta.folders[id];
  if (!f) throw new Error('Không tìm thấy nhóm');
  const up = f.parent && meta.folders[f.parent] ? f.parent : null;
  for (const c of Object.values(meta.folders)) if (c?.parent === id) c.parent = up;
  for (const [k, g] of Object.entries(meta.groups)) {
    if (g?.folder !== id) continue;
    if (up) g.folder = up;
    else delete g.folder;
    if (!Object.keys(g).length) delete meta.groups[k];
  }
  delete meta.folders[id];
  meta.folderOrder = meta.folderOrder.filter((x) => x !== id && meta.folders[x]);
  writeJsonAtomic(namesFile(cfg), meta, { copy: true });
  return { parent: up };
}

/** Manual order of folders (siblings are shown in this order). */
export function setFolderOrder(cfg, ids) {
  const meta = readMeta(cfg);
  const seen = new Set();
  const listed = (Array.isArray(ids) ? ids : []).map(String).filter((id) => meta.folders[id] && !seen.has(id) && seen.add(id));
  meta.folderOrder = [...listed, ...meta.folderOrder.filter((id) => !seen.has(id) && meta.folders[id])];
  writeJsonAtomic(namesFile(cfg), meta, { copy: true });
  return meta.folderOrder;
}

/** File a project folder under a nhóm (null = top level). */
export function setProjectFolder(cfg, cwd, folder) {
  const key = normCwd(cwd);
  if (!key) throw new Error('Thiếu thư mục');
  const meta = readMeta(cfg);
  if (folder && !meta.folders[folder]) throw new Error('Không tìm thấy nhóm');
  if (folder) meta.groups[key] = { ...(meta.groups[key] ?? {}), folder };
  else if (meta.groups[key]) delete meta.groups[key].folder;
  if (meta.groups[key] && !Object.keys(meta.groups[key]).length) delete meta.groups[key];
  writeJsonAtomic(namesFile(cfg), meta, { copy: true });
  return folder || null;
}

/**
 * Accounts a project folder uses: { use: [names], only }. Listed accounts are tried first, in this
 * order; with `only`, no other account ever runs there (e.g. company work never on a personal account).
 */
export function projectAccounts(cfg, cwd) {
  const key = normCwd(cwd);
  const a = key ? readMeta(cfg).groups[key]?.accounts : null;
  return a && Array.isArray(a.use) && a.use.length ? { use: a.use.filter((n) => cfg.profiles?.[n]), only: Boolean(a.only) } : null;
}

export function setProjectAccounts(cfg, cwd, { use = [], only = false } = {}) {
  const key = normCwd(cwd);
  if (!key) throw new Error('Thiếu thư mục');
  const names = [...new Set((Array.isArray(use) ? use : []).map(String))].filter((n) => cfg.profiles?.[n]).slice(0, 50);
  const meta = readMeta(cfg);
  if (names.length) meta.groups[key] = { ...(meta.groups[key] ?? {}), accounts: { use: names, only: Boolean(only) } };
  else if (meta.groups[key]) delete meta.groups[key].accounts;
  if (meta.groups[key] && !Object.keys(meta.groups[key]).length) delete meta.groups[key];
  writeJsonAtomic(namesFile(cfg), meta, { copy: true });
  return names.length ? { use: names, only: Boolean(only) } : null;
}

/** The project's own check command, which ACVX may run: { command, auto, minutes }, or null. */
export function projectCheck(cfg, cwd) {
  const key = normCwd(cwd);
  const x = key ? readMeta(cfg).groups[key]?.check : null;
  if (!x || typeof x.command !== 'string' || !x.command) return null;
  const inputs = Array.isArray(x.inputs) ? x.inputs.filter((s) => typeof s === 'string' && s) : [];
  return { command: x.command, auto: Boolean(x.auto), minutes: Number(x.minutes) || CHECK_MINUTES, ...(inputs.length ? { inputs } : {}) };
}

/** The check you set to be run by itself after each turn: a command you said may be repeated. Null: none. */
export function repeatedCheck(cfg, cwd) {
  try { const check = projectCheck(cfg, cwd); return check?.auto ? check.command : null; } catch { return null; }
}

export function setProjectCheck(cfg, cwd, check) {
  const key = normCwd(cwd);
  if (!key) throw new Error('Thiếu thư mục');
  const meta = readMeta(cfg);
  if (check) {
    const problem = commandProblem(check.command);
    if (problem) throw new Error(problem);
    const minutes = Math.min(Math.max(Math.round(Number(check.minutes) || CHECK_MINUTES), 1), CHECK_MINUTES_MAX);
    // files Git does not follow that the result depends on (check-inputs.mjs); not told: they stay as they are
    const inputs = check.inputs === undefined ? meta.groups[key]?.check?.inputs ?? [] : checkedInputs(cwd, check.inputs);
    meta.groups[key] = { ...(meta.groups[key] ?? {}), check: { command: check.command.trim(), auto: Boolean(check.auto), minutes, ...(inputs.length ? { inputs } : {}) } };
  } else if (meta.groups[key]) delete meta.groups[key].check;
  if (meta.groups[key] && !Object.keys(meta.groups[key]).length) delete meta.groups[key];
  writeJsonAtomic(namesFile(cfg), meta, { copy: true });
  return projectCheck(cfg, cwd);
}

/** The permission mode last picked in a chat of this project: new chats there start with it. Null: none picked. */
export function projectPermission(cfg, cwd) {
  const key = normCwd(cwd);
  const mode = key ? readMeta(cfg).groups[key]?.permission : null;
  return Object.hasOwn(PERMISSION_MODES, String(mode)) ? mode : null;
}

export function setProjectPermission(cfg, cwd, mode) {
  const key = normCwd(cwd);
  if (!key) return null;
  const next = Object.hasOwn(PERMISSION_MODES, String(mode)) ? mode : null;
  const meta = readMeta(cfg);
  if ((meta.groups[key]?.permission ?? null) === next) return next;
  if (next) meta.groups[key] = { ...(meta.groups[key] ?? {}), permission: next };
  else delete meta.groups[key].permission;
  if (!Object.keys(meta.groups[key]).length) delete meta.groups[key];
  writeJsonAtomic(namesFile(cfg), meta, { copy: true });
  return next;
}

export function projectNames(cfg) {
  return readMeta(cfg).groups;
}

export function setProjectName(cfg, cwd, name) {
  const key = normCwd(cwd);
  if (!key) throw new Error('Thiếu thư mục');
  const clean = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
  const meta = readMeta(cfg);
  if (clean) meta.groups[key] = { ...(meta.groups[key] ?? {}), name: clean };
  else if (meta.groups[key]) delete meta.groups[key].name;
  if (meta.groups[key] && !Object.keys(meta.groups[key]).length) delete meta.groups[key];
  writeJsonAtomic(namesFile(cfg), meta, { copy: true });
  return clean || null;
}

/**
 * Manual group order. Groups listed here come first, in this order; the rest follow by latest
 * activity. Pass the full desired order of the groups the user arranged.
 */
/**
 * Add a project folder by hand, so it shows in the list before any agent has worked there.
 * It goes first when the list is in manual order, and is shown again if it was hidden.
 */
export function addProject(cfg, cwd, name) {
  const path = String(cwd ?? '').trim().replace(/^"(.*)"$/, '$1');
  const key = normCwd(path);
  if (!key) throw new Error('Thiếu thư mục');
  let st;
  try { st = statSync(path); } catch { throw new Error(`Không tìm thấy thư mục ${path}`); }
  if (!st.isDirectory()) throw new Error(`${path} không phải thư mục`);
  const meta = readMeta(cfg);
  const clean = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
  meta.groups[key] = { ...(meta.groups[key] ?? {}), added: true, cwd: path, ...(clean ? { name: clean } : {}) };
  meta.hidden.groups = meta.hidden.groups.filter((k) => k !== key);
  if (meta.order.length) meta.order = [key, ...meta.order.filter((k) => k !== key)];
  writeJsonAtomic(namesFile(cfg), meta, { copy: true });
  return { key, cwd: path, name: meta.groups[key].name ?? null };
}

/**
 * A project and those below it have another folder: name, nhóm, accounts, check command, permission, order and what is
 * hidden go along. What the new folder already has set stays. `move`: { from, to, at, dirs }, kept for what is read later.
 */
export function moveProjectPaths(cfg, move) {
  const meta = readMeta(cfg);
  const pair = { from: normCwd(move.from), to: normCwd(move.to) };
  const now = (key) => remapPath(key, [pair]);
  const groups = {};
  for (const [key, g] of Object.entries(meta.groups)) if (now(key) === key) groups[key] = g;
  for (const [key, g] of Object.entries(meta.groups)) {
    const to = now(key);
    if (to !== key) groups[to] = { ...g, ...(g?.cwd ? { cwd: remapPath(g.cwd, [move]) } : {}), ...(groups[to] ?? {}) };
  }
  meta.groups = groups;
  meta.order = [...new Set(meta.order.map(now))];
  meta.hidden.groups = [...new Set(meta.hidden.groups.map(now))].filter((key) => key !== pair.to);
  meta.moved = [...(meta.moved ?? []), move];
  writeJsonAtomic(namesFile(cfg), meta, { copy: true });
}

export function setProjectOrder(cfg, cwds) {
  const meta = readMeta(cfg);
  const seen = new Set();
  meta.order = (Array.isArray(cwds) ? cwds : []).map(normCwd).filter((k) => k && !seen.has(k) && seen.add(k));
  writeJsonAtomic(namesFile(cfg), meta, { copy: true });
  return meta.order;
}

/** Hide (or show again) a group or a native session in the Projects list. Nothing is deleted. */
export function setHidden(cfg, { cwd, session, hidden = true }) {
  const meta = readMeta(cfg);
  const toggle = (list, v) => (hidden ? [...new Set([...list, v])] : list.filter((x) => x !== v));
  if (cwd) {
    const key = normCwd(cwd);
    if (!key) throw new Error('Thiếu thư mục');
    meta.hidden.groups = toggle(meta.hidden.groups, key);
  }
  if (session) meta.hidden.sessions = toggle(meta.hidden.sessions, String(session));
  writeJsonAtomic(namesFile(cfg), meta, { copy: true });
  return meta.hidden;
}

export function isTempFolder(key) {
  return /\\appdata\\local\\temp(\\|$)|^\/tmp(\/|$)|\\temp\\claude\\|\\scratchpad(\\|$)/i.test(key ?? '');
}

function chatLinks(chat) {
  const ids = [];
  if (chat.imported?.id) ids.push(chat.imported.id);
  for (const v of Object.values(chat.vendors ?? {})) if (v?.id) ids.push(v.id);
  // sessions acm's own turns wrote for this chat (known from their first line, kept if a turn fails)
  for (const id of chat.ownSessions ?? []) ids.push(id);
  return ids;
}

const sameText = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();

/**
 * A session one agent of an acm team wrote (planner, worker, reviewer): part of the team's chat,
 * never a conversation of its own. Newer runs link it through chat.ownSessions; this catches
 * the ones written before that, known by the prompt acm opens them with.
 */
const isTeamAgentSession = (title) => /^\s*\[acm · nhóm agent\]/.test(String(title ?? ''));

const firstPrompts = new Map(); // index file -> Map(session key -> { stamp, first })

/**
 * (row) -> what tells the first prompt of an indexed session apart (null: it has none). The project list asks this of
 * about a thousand sessions, again for every open group and whenever an agent writes: it is kept until that session's
 * file is indexed anew (`stamp`). `keep(rows)` forgets the sessions that are no longer asked about.
 */
function firstPromptsOf(db) {
  const read = db.prepare("SELECT text FROM msgs WHERE key = ? AND role = 'user' ORDER BY seq LIMIT 1");
  const at = db.location();
  if (at && !firstPrompts.has(at)) firstPrompts.set(at, new Map());
  const known = firstPrompts.get(at) ?? new Map();
  const of = (r) => {
    const stamp = `${r.file_size}:${r.file_mtime}`;
    const hit = known.get(r.key);
    if (hit?.stamp === stamp) return hit.first;
    const text = sameText(read.get(r.key)?.text);
    const first = text ? createHash('sha256').update(text).digest('base64') : null; // a prompt can be very long
    known.set(r.key, { stamp, first });
    return first;
  };
  const keep = (rows) => {
    const asked = new Set(rows.map((r) => r.key));
    for (const key of known.keys()) if (!asked.has(key)) known.delete(key);
  };
  return { of, keep };
}

/**
 * Codex rollouts that are copies of a Claude session (Codex's import of another agent's history):
 * Map codex id -> original Claude id. The copy is matched by folder and first prompt; when several
 * Claude sessions match, the one whose first message is closest to the copy's recorded start wins.
 */
export function codexCopies(db) {
  const prompts = firstPromptsOf(db);
  const copies = db.prepare("SELECT key, id, cwd, external_ts, file_size, file_mtime FROM sessions WHERE provider = 'codex' AND external_ts IS NOT NULL AND cwd IS NOT NULL").all();
  const out = new Map();
  if (!copies.length) return out;
  const folders = new Set(copies.map((c) => normCwd(c.cwd)));
  const variants = db.prepare("SELECT DISTINCT cwd FROM sessions WHERE provider = 'claude' AND cwd IS NOT NULL").all()
    .map((r) => r.cwd).filter((c) => folders.has(normCwd(c)));
  if (!variants.length) return out;
  const rows = db.prepare(`SELECT key, id, cwd, first_ts, file_size, file_mtime FROM sessions
    WHERE provider = 'claude' AND n_msgs > 0 AND cwd IN (${variants.map(() => '?').join(',')})`).all(...variants);
  prompts.keep([...rows, ...copies]);
  const originals = rows
    .map((r) => ({ ...r, folder: normCwd(r.cwd), first: prompts.of(r) }))
    .filter((r) => r.first);
  for (const c of copies) {
    const first = prompts.of(c);
    if (!first) continue;
    const folder = normCwd(c.cwd);
    const gap = (r) => (c.external_ts ? Math.abs(Date.parse(r.first_ts) / 1000 - c.external_ts) : 0) || 0;
    const best = originals.filter((r) => r.folder === folder && r.first === first).sort((a, b) => gap(a) - gap(b))[0];
    if (best) out.set(c.id, best.id);
  }
  return out;
}

/** The Claude session a Codex session was copied from, or null. */
export function originalOf(cfg, sessionId) {
  return withIndex(cfg, (db) => {
    const copies = codexCopies(db);
    for (const [copy, original] of copies) if (copy === sessionId || copy.startsWith(sessionId)) return original;
    return null;
  }, null);
}

function withIndex(cfg, fn, fallback) {
  if (!existsSync(indexPath(cfg))) return fallback;
  const db = openHubIndex(cfg);
  try {
    db.exec('PRAGMA cache_size = -16000'); // each list goes over the sessions several times: with SQLite's own 2 MB it reads them from the disk every time
    return fn(db);
  } finally {
    db.close();
  }
}

/**
 * A project with nothing left: its folder is gone and so is every session it had. The index still finds
 * what was said there (Claude clears old sessions away by itself), so it only leaves the list, and it is
 * back as soon as the folder is. Where nobody can tell (a drive not plugged in, a network folder), it stays.
 */
function nothingLeft({ key, cwd, names, files }) {
  if (files.some((f) => onDisk(f))) return false;
  const { root } = parse(cwd);
  const here = process.platform === 'win32' ? /^[a-z]:[\\/]$/i.test(root) : root === '/' && !/^\/(Volumes|media|mnt|run\/media)\//.test(cwd);
  // the project itself too (key): what is listed may have run in a worktree of it that is long removed
  return here && existsSync(root) && ![key, ...names.keys()].some((dir) => existsSync(dir));
}

/** Not there (moved, renamed, or its drive is not plugged in). A network folder is not asked: that can take long. */
const gone = (cwd) => !cwd.startsWith('\\\\') && !cwd.startsWith('//') && !existsSync(cwd);

/** Every project folder with counts, most recent activity first. */
export function listProjects(cfg, { includeTemp = false, includeHidden = false } = {}) {
  const groups = new Map();
  const group = (cwd) => {
    const key = normCwd(cwd);
    if (!key) return null;
    if (!groups.has(key)) groups.set(key, { key, cwd, names: new Map(), claude: 0, codex: 0, chats: 0, last: null, files: [], live: false });
    const g = groups.get(key);
    g.names.set(cwd, (g.names.get(cwd) ?? 0) + 1);
    return g;
  };
  const bump = (g, ts) => { if (ts && (!g.last || ts > g.last)) g.last = ts; };

  const linked = new Set();
  for (const chat of viewChats(cfg)) {
    const g = group(chat.cwd);
    if (!g) continue;
    g.chats += 1;
    bump(g, chat.updatedAt);
    for (const id of chatLinks(chat)) linked.add(id);
  }
  withIndex(cfg, (db) => {
    const copies = codexCopies(db); // a copy is the same conversation as its original: count it once
    const rows = db.prepare(`SELECT id, cwd, provider, file, title, last_ts FROM sessions WHERE n_msgs > 0 AND cwd IS NOT NULL`).all();
    for (const r of rows) {
      if (linked.has(r.id) || copies.has(r.id) || isTeamAgentSession(r.title)) continue;
      const g = group(r.cwd);
      if (!g) continue;
      g[r.provider] = (g[r.provider] ?? 0) + 1;
      if (isExternal(r.provider)) g.live = true; // the index drops these itself when that app does
      else g.files.push(r.file);
      bump(g, r.last_ts);
    }
  }, null);

  const { groups: names, order, hidden, folders, moved } = readMeta(cfg);
  // Group names set in the Claude desktop app's sidebar, by folder.
  const claudeNames = new Map();
  for (const [said, v] of claudeAppGroupNames()) {
    const cwd = pathNow(moved, said);
    const k = normCwd(cwd);
    if (k && (!claudeNames.has(k) || v.at > claudeNames.get(k).at)) claudeNames.set(k, v);
    group(cwd); // a folder named in Claude shows even before it has history
  }
  for (const g of Object.values(names)) if (g?.added && g.cwd) group(g.cwd); // added by hand
  const rank = new Map(order.map((k, i) => [k, i]));
  const hiddenGroups = new Set(hidden.groups);
  return [...groups.values()]
    .filter((g) => includeTemp || names[g.key]?.added || !isTempFolder(g.key))
    .filter((g) => includeHidden || !hiddenGroups.has(g.key))
    // what you made or named yourself is never taken away
    .filter((g) => includeHidden || g.chats || g.live || names[g.key]?.added || names[g.key]?.name || folders[names[g.key]?.folder] || claudeNames.has(g.key) || !nothingLeft(g))
    .map(({ names: spellings, files, live, ...g }) => ({
      ...g,
      name: names[g.key]?.name ?? null,
      accounts: names[g.key]?.accounts ?? null,
      folder: folders[names[g.key]?.folder] ? names[g.key].folder : null,
      // the name from the Claude app sidebar, used when the group has no acm name; never saved here,
      // so a rename in Claude shows up, and ✎ in acm overrides it
      autoName: claudeNames.get(g.key)?.name ?? null,
      hidden: hiddenGroups.has(g.key),
      // show the spelling used most often
      cwd: [...spellings.entries()].sort((a, b) => b[1] - a[1])[0][0],
      total: g.claude + g.codex + g.chats,
    }))
    .map((g) => (gone(g.cwd) ? { ...g, missing: true } : g))
    .map((g) => ({ ...g, pinned: rank.has(g.key) }))
    .sort((a, b) => {
      const ra = rank.get(a.key) ?? Infinity;
      const rb = rank.get(b.key) ?? Infinity;
      if (ra !== rb) return ra - rb;
      return String(b.last ?? '').localeCompare(String(a.last ?? ''));
    });
}

/** Conversations of one folder: acm chats (with the native sessions they cover) and the other sessions. */
export function projectItems(cfg, cwd, { limit = 300, includeHidden = false } = {}) {
  const hiddenSessions = new Set(readMeta(cfg).hidden.sessions);
  const key = normCwd(cwd);
  if (!key) throw new Error('Thiếu thư mục');
  const chats = viewChats(cfg).filter((c) => normCwd(c.cwd) === key);
  const byNative = new Map();
  for (const c of chats) for (const id of chatLinks(c)) byNative.set(id, c.id);

  let copies = new Map();
  const sessions = withIndex(cfg, (db) => {
    copies = codexCopies(db);
    const variants = db.prepare('SELECT DISTINCT cwd FROM sessions WHERE cwd IS NOT NULL AND n_msgs > 0').all()
      .map((r) => r.cwd).filter((c) => normCwd(c) === key);
    if (!variants.length) return [];
    return db.prepare(`SELECT id, provider, title, first_ts, last_ts, n_msgs FROM sessions
      WHERE n_msgs > 0 AND cwd IN (${variants.map(() => '?').join(',')}) ORDER BY last_ts DESC`).all(...variants);
  }, []);

  const appTitles = claudeAppTitles();
  const covered = new Map(); // chat id -> native sessions it covers
  const loose = [];
  const seen = new Set();
  const present = new Set(sessions.map((s) => s.id));
  const copiesOf = new Map(); // original id -> its copies listed in this folder
  for (const s of sessions) {
    if (seen.has(`${s.provider}:${s.id}`)) continue; // same session id indexed from two folders
    seen.add(`${s.provider}:${s.id}`);
    const original = copies.get(s.id);
    // a Codex copy of a Claude session goes with its original: under the original's chat, or
    // folded into the original's row, never as a conversation of its own
    if (original && present.has(original) && !byNative.has(s.id)) {
      const chatId = byNative.get(original);
      if (chatId) {
        if (!covered.has(chatId)) covered.set(chatId, []);
        covered.get(chatId).push({ id: s.id, provider: s.provider, n_msgs: s.n_msgs, copyOf: original });
      } else {
        if (!copiesOf.has(original)) copiesOf.set(original, []);
        copiesOf.get(original).push({ id: s.id, provider: s.provider });
      }
      continue;
    }
    const chatId = byNative.get(s.id);
    if (chatId) {
      if (!covered.has(chatId)) covered.set(chatId, []);
      covered.get(chatId).push({ id: s.id, provider: s.provider, n_msgs: s.n_msgs });
    } else if (!isTeamAgentSession(s.title)) {
      // the name the Claude desktop app shows for this session, when it has one
      const app = s.provider === 'claude' ? appTitles.get(s.id) : null;
      if (hiddenSessions.has(s.id) && !includeHidden) continue;
      loose.push({ type: 'session', id: s.id, provider: s.provider, title: app?.title ?? s.title, ts: s.last_ts, n_msgs: s.n_msgs, hidden: hiddenSessions.has(s.id) });
    }
  }
  for (const it of loose) if (copiesOf.has(it.id)) it.copies = copiesOf.get(it.id);
  const items = [
    ...chats.map((c) => ({
      type: 'chat', id: c.id, title: c.title, ts: c.updatedAt, current: c.current, branch: Boolean(c.branchOf),
      providers: Object.keys(c.vendors ?? {}), sessions: covered.get(c.id) ?? [],
    })),
    ...loose,
  ].sort((a, b) => String(b.ts ?? '').localeCompare(String(a.ts ?? '')));
  return { key, cwd, chats: chats.length, sessions: loose.length, items: items.slice(0, limit), more: Math.max(0, items.length - limit) };
}

/**
 * The acm chat that already holds this native session, if any. A Codex copy of a Claude session
 * belongs to the chat holding its original.
 */
/**
 * Chats that only copy another chat's own session: made by importing the native session an acm
 * turn of an older chat was writing (before acm linked sessions at their start). Such a chat has
 * nothing of its own (every message came from the import or the native mirror), so it goes to the
 * trash (restorable). Returns the ids dropped.
 */
export function dropDuplicateChats(cfg, { running = new Set() } = {}) {
  const chats = listChats(cfg);
  const owned = (c) => new Set([...Object.values(c.vendors ?? {}).map((v) => v?.id), ...(c.ownSessions ?? [])].filter(Boolean));
  const dropped = [];
  for (const dup of chats) {
    const id = dup.imported?.id;
    if (!id || running.has(dup.id) || dup.turnAt || dup.pendingTurn || dup.pinned || isUnsaved(cfg, dup.id)) continue;
    const owner = chats.find((c) => c.id !== dup.id && !dropped.includes(c.id) && !c.imported?.id?.startsWith(id)
      && String(c.createdAt) < String(dup.createdAt) && owned(c).has(id));
    if (!owner) continue;
    if (readChatTranscript(cfg, dup.id).some((e) => !e.imported && !e.external)) continue; // you chatted there: keep it
    deleteChat(cfg, dup.id);
    dropped.push(dup.id);
  }
  return dropped;
}

export function chatForSession(cfg, sessionId) {
  const chats = listChats(cfg);
  const holds = (id) => chats.find((c) => chatLinks(c).some((x) => x === id || x.startsWith(id))) ?? null;
  const direct = holds(sessionId);
  if (direct) return direct;
  const original = originalOf(cfg, sessionId);
  return original ? holds(original) : null;
}
