/*
 * Move acm to another machine: one .acm.tar.gz with acm's own data (chats, project names/order/
 * accounts, attachments, deleted chats) and, if asked, the native Claude/Codex history.
 *
 * Never exported: logins (.credentials.json, auth.json, tokens), account homes, MCP settings (they
 * can hold API keys), checkpoints and the search index (rebuilt on the new machine).
 *
 * Taking it in on the other one: take-in.mjs. Folder paths can be moved (D:\Code -> E:\Work) so project
 * groups and chats line up again.
 */
import { DatabaseSync } from 'node:sqlite';
import { closeSync, copyFileSync, existsSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';

import { copyForPack, stateForPack, wholeForPack } from './chats.mjs';
import { listProfiles } from './config.mjs';
import { readJsonOr } from './fsx.mjs';
import { doubts } from './history-journal.mjs';
import { claudeDirName, claudePlace, cleanRoot, movesOf, normalizeMap, remapPath, textRemapper, winLike } from './path-map.mjs';
import { normCwd, readMeta } from './projects.mjs';
import { geminiFiles } from './history/indexer.mjs';
import { readTarGz, StopTar, writeTarGz } from './tar.mjs';
import { SECRET } from './web/files.mjs';

export { claudeDirName, normalizeMap, remapPath, textRemapper };
export { importPack } from './take-in.mjs';
export const FORMAT = 'acm-export';
export const VERSION = 1;
export const PACK_EXT = '.acm.tar.gz';
const MAX_MANIFEST = 64 << 20; // read as a whole
/** What Claude Code keeps with a session: text, and the pictures its tools gave it. Nothing that runs. */
export const CARRIED = /\.(jsonl|json|md|txt|png|jpe?g|gif|webp|pdf)$/i;
export const MANIFEST = 'acm-export.json';
const CREDENTIALS = /^(\.credentials\.json|auth\.json|\.claude\.json)$/i;

/** Where a folder belongs for the "move paths" list: drive + first folder, or the home folder. */
export function rootOf(p, home = homedir()) {
  if (!p || typeof p !== 'string') return null;
  const s = cleanRoot(p);
  const h = cleanRoot(home);
  if (winLike(s)) {
    if (h && winLike(h) && (s.toLowerCase() === h.toLowerCase() || s.toLowerCase().startsWith(`${h.toLowerCase()}\\`))) return { path: h, home: true };
    const parts = s.split('\\');
    if (s.startsWith('\\\\')) return { path: parts.slice(0, 4).join('\\'), home: false };
    return { path: parts.slice(0, Math.min(parts.length, 2)).join('\\'), home: false };
  }
  if (!s.startsWith('/')) return null;
  if (h && (s === h || s.startsWith(`${h}/`))) return { path: h, home: true };
  const parts = s.split('/');
  return { path: parts.slice(0, Math.min(parts.length, 3)).join('/') || '/', home: false };
}

/* ---------------- export ---------------- */

export function walk(root, prefix, out) {
  if (!existsSync(root)) return out;
  const real = realpathSync(root);
  const visit = (dir, rel) => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const abs = join(dir, e.name);
      const name = `${rel}/${e.name}`;
      if (e.isDirectory()) visit(abs, name); // links inside are not followed (no loops, no escapes)
      else if (e.isFile() && !SECRET.test(e.name) && !CREDENTIALS.test(e.name) && !/\.(acm-tmp-|acm-import)/.test(e.name)) {
        try {
          const st = statSync(abs);
          out.push({ name: `${prefix}${name}`, file: abs, size: st.size, mtimeMs: st.mtimeMs });
        } catch { /* gone meanwhile */ }
      }
    }
  };
  visit(real, '');
  return out;
}

function headText(file, bytes = 256 * 1024) {
  let fd;
  try {
    fd = openSync(file, 'r');
    const b = Buffer.alloc(bytes);
    const n = readSync(fd, b, 0, bytes, 0);
    return b.subarray(0, n).toString('utf8');
  } catch {
    return '';
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** The folder a session of Claude Code was recorded in; null when it does not say. */
function sessionCwd(file) {
  // it is almost always in the first lines: a small read first, a larger one only if needed
  for (const bytes of [16 * 1024, 256 * 1024]) {
    const m = /"cwd":"((?:[^"\\]|\\.)*)"/.exec(headText(file, bytes));
    if (m) try { return JSON.parse(`"${m[1]}"`); } catch { /* cut in the middle */ }
  }
  return null;
}

/**
 * Whose sessions one of Claude Code's folders holds: { cwd, ids, others }. Folders with one name there ('my app' and
 * 'my-app') share it. `mine(cwd)`: is that the project's? ids: its sessions; others: some are another project's.
 */
export function claudeShare(dir, mine) {
  const out = { cwd: null, ids: [], others: false };
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.jsonl')) continue;
    const cwd = sessionCwd(join(dir, f));
    if (cwd && !mine(cwd)) { out.others = true; continue; }
    if (!cwd) continue; // it goes, or stays, with the folder
    out.cwd ??= cwd;
    out.ids.push(f.slice(0, -'.jsonl'.length));
  }
  return out;
}

/** The folder each Claude project dir was recorded for (read from its first transcripts). */
export function claudeDirCwds(projectsDir, only = () => true) {
  const out = {};
  if (!existsSync(projectsDir)) return out;
  for (const d of readdirSync(realpathSync(projectsDir), { withFileTypes: true })) {
    if (!d.isDirectory() || !only(d.name)) continue;
    const dir = join(projectsDir, d.name);
    let files = [];
    try { files = readdirSync(dir).filter((f) => f.endsWith('.jsonl')).slice(0, 5); } catch { continue; }
    // the cwd is almost always in the first lines: a small read first, a larger one only if needed
    for (const bytes of [16 * 1024, 256 * 1024]) {
      for (const f of files) {
        const m = /"cwd":"((?:[^"\\]|\\.)*)"/.exec(headText(join(dir, f), bytes));
        if (!m) continue;
        try { out[d.name] = JSON.parse(`"${m[1]}"`); break; } catch { /* next file */ }
      }
      if (out[d.name]) break;
    }
  }
  return out;
}

export function knownFolders(cfg, claudeDirs) {
  const seen = new Map(); // normCwd -> original spelling
  const add = (p) => { const k = normCwd(p); if (k && !seen.has(k)) seen.set(k, p); };
  const chats = join(cfg.hub, 'chats');
  if (existsSync(chats)) for (const f of readdirSync(chats)) if (f.endsWith('.json')) add(readJsonOr(join(chats, f), {})?.cwd);
  const meta = readMeta(cfg);
  for (const [k, g] of Object.entries(meta.groups)) add(g?.cwd ?? k);
  for (const cwd of Object.values(claudeDirs)) add(cwd);
  const db = join(cfg.hub, 'index.sqlite');
  if (existsSync(db)) {
    try {
      const d = new DatabaseSync(db, { readOnly: true });
      for (const r of d.prepare('SELECT DISTINCT cwd FROM sessions WHERE cwd IS NOT NULL').all()) add(r.cwd);
      d.close();
    } catch { /* index busy or missing: the folders above are enough */ }
  }
  return [...seen.values()];
}

function rootsOf(folders, home) {
  const roots = new Map();
  for (const f of folders) {
    const r = rootOf(f, home);
    if (!r) continue;
    const key = winLike(r.path) ? r.path.toLowerCase() : r.path;
    const cur = roots.get(key) ?? { path: r.path, home: r.home, folders: 0 };
    cur.folders += 1;
    roots.set(key, cur);
  }
  return [...roots.values()].sort((a, b) => b.folders - a.folders);
}

/**
 * Of these chats (null: of all, also those in the trash), what may or may not have been in the history already: nobody but
 * you can tell, so it goes along, byte for byte, and is kept apart on the other computer as it is here. Never in a chat by itself.
 */
export const doubtEntries = (cfg, ids = null) => doubts(cfg.hub).filter((d) => !ids || ids.includes(d.id)).map(({ name, file }) => {
  const st = statSync(file);
  return { name: `acm/chat-left/doubt/${name}`, file, size: st.size, mtimeMs: st.mtimeMs };
});

/** Everything that would go in the pack: { entries, manifest } (nothing is written). */
export function planExport(cfg, { native = false } = {}) {
  const hub = cfg.hub;
  const entries = [];
  if (existsSync(join(hub, 'projects.json'))) {
    const st = statSync(join(hub, 'projects.json'));
    entries.push({ name: 'acm/projects.json', file: join(hub, 'projects.json'), size: st.size, mtimeMs: st.mtimeMs });
  }
  // nothing may lie beside a history: who takes the pack in would never see it
  const chatFiles = () => walk(join(hub, 'chats'), 'acm/chats', []).filter((e) => /\.jsonl?$/.test(e.name) && e.name.split('/').length === 3);
  wholeForPack(cfg, [...new Set(chatFiles().map((e) => basename(e.name).replace(/\.jsonl?$/, '')))].filter((id) => existsSync(join(hub, 'chats', `${id}.json`))), { all: true });
  // a chat's .json sorts before its .jsonl: import decides on the chat before its transcript
  entries.push(...chatFiles());
  entries.push(...walk(join(hub, 'attachments'), 'acm/attachments', []));
  entries.push(...walk(join(hub, 'trash', 'chats'), 'acm/trash/chats', []).filter((e) => !/\.(?:moves|claims)$/.test(e.name))); // which are about this computer
  entries.push(...doubtEntries(cfg));
  let claudeDirs = {};
  const counts = { chats: entries.filter((e) => e.name.startsWith('acm/chats/') && e.name.endsWith('.json')).length, attachments: entries.filter((e) => e.name.startsWith('acm/attachments/')).length, trash: entries.filter((e) => e.name.startsWith('acm/trash/') && e.name.endsWith('.json')).length, claude: 0, codex: 0, gemini: 0 };
  if (native) {
    claudeDirs = Object.fromEntries(Object.entries(claudeDirCwds(join(hub, 'claude', 'projects'))).map(([d, cwd]) => [d, claudePlace(movesOf(hub), d, cwd)]));
    const claude = walk(join(hub, 'claude', 'projects'), 'native/claude/projects', []);
    const codex = [
      ...walk(join(hub, 'codex', 'sessions'), 'native/codex/sessions', []),
      ...walk(join(hub, 'codex', 'archived_sessions'), 'native/codex/archived_sessions', []),
    ];
    for (const f of ['session_index.jsonl', 'history.jsonl']) {
      const p = join(hub, 'codex', f);
      if (existsSync(p)) { const st = statSync(p); codex.push({ name: `native/codex/${f}`, file: p, size: st.size, mtimeMs: st.mtimeMs }); }
    }
    counts.claude = claude.filter((e) => e.name.endsWith('.jsonl')).length;
    counts.codex = codex.filter((e) => /\/rollout-[^/]*\.jsonl$/.test(e.name)).length;
    entries.push(...claude, ...codex);
    // Only session files, never the rest of Gemini's tmp directory.
    const projects = new Set();
    for (const file of geminiFiles(hub)) {
      const dir = dirname(dirname(file));
      const prefix = 'native/gemini/tmp/' + basename(dir);
      const { size, mtimeMs } = statSync(file);
      entries.push({ name: prefix + '/chats/' + basename(file), file, size, mtimeMs });
      counts.gemini++;
      if (projects.has(dir)) continue;
      projects.add(dir);
      const marker = join(dir, '.project_root');
      if (existsSync(marker) && realpathSync(marker) === marker) {
        const st = statSync(marker);
        if (st.isFile() && st.size < 8192) entries.push({ name: prefix + '/.project_root', file: marker, size: st.size, mtimeMs: st.mtimeMs });
      }
    }
  }
  const home = homedir();
  const manifest = {
    format: FORMAT, version: VERSION, createdAt: new Date().toISOString(),
    source: { platform: process.platform, home },
    native, counts,
    files: entries.length,
    bytes: entries.reduce((s, e) => s + e.size, 0),
    roots: rootsOf(knownFolders(cfg, claudeDirs), home),
    claudeDirs,
    // API accounts carry their service and address (never the key: it stays in the account home)
    profiles: listProfiles(cfg).map(({ name, provider, backend, baseUrl, base, enabled, priority, model, effort }) => ({ name, provider, ...(backend ? { backend, baseUrl: baseUrl ?? null } : {}), base: Boolean(base), enabled: enabled !== false, priority: priority ?? null, model: model ?? null, effort: effort ?? null })),
    poolOrder: Array.isArray(cfg.pool?.order) ? cfg.pool.order : [],
  };
  return { entries, manifest };
}

/**
 * The chats as they are at one moment each, in a folder of their own: { entries, bytes, drop }. A turn may end, or a chat
 * be taken back, while a large pack is written. What was planned gives only which chats go. That it is the same moment
 * for all of them is seen to by who calls this (atOneMoment).
 */
async function snapshotChats(cfg, planned) {
  const dir = mkdtempSync(join(tmpdir(), 'acvx-pack-'));
  const drop = () => rmSync(dir, { recursive: true, force: true });
  try {
    const at = /^acm\/chats\/([0-9a-f]{8})\.(jsonl?)$/;
    const copies = new Map();
    const entries = [];
    const put = (name, file) => { const st = statSync(file); entries.push({ name, file, size: st.size, mtimeMs: st.mtimeMs, sure: true }); };
    for (const e of planned) {
      const [, id, ext] = at.exec(e.name) ?? [];
      // one small file that ACVX writes at any time
      if (e.name === 'acm/projects.json' && e.file) { const data = readFileSync(e.file); entries.push({ name: e.name, data, size: data.length, mtimeMs: e.mtimeMs }); continue; }
      if (!id || !e.file) { entries.push(e.name.startsWith('acm/') ? { ...e, sure: true } : e); continue; }
      if (ext === 'jsonl') { // a history whose chat is gone goes as it is
        if (!copies.has(id) && existsSync(e.file)) { const to = join(dir, `${id}.jsonl`); copyFileSync(e.file, to); put(e.name, to); }
        continue;
      }
      const got = copyForPack(cfg, id, dir);
      copies.set(id, got);
      put(e.name, got.json);
      if (got.jsonl) put(`acm/chats/${id}.jsonl`, got.jsonl);
      await new Promise((ok) => { setImmediate(ok); }); // turns go on meanwhile
    }
    return { entries, bytes: entries.reduce((n, e) => n + e.size, 0), drop };
  } catch (error) { drop(); throw error; }
}

const PACK_TRIES = 5;
/**
 * What goes in the pack, all chats as they were at one and the same moment: what one chat says of another is then in the
 * pack too. Each is copied by itself, and turns go on meanwhile; so how all of them are is taken before the first is even
 * listed and compared after the last is copied. Was anything written in between, all of it is done again, a few times;
 * then you are told, and there is no pack. `chats()`: the ids of the chats it is about; null: all.
 */
async function atOneMoment(cfg, plan, chats) {
  const files = (ids) => (ids ? ids.map((id) => join(cfg.hub, 'attachments', id)) : [join(cfg.hub, 'attachments'), join(cfg.hub, 'trash', 'chats')])
    .flatMap((dir) => walk(dir, dir, []).map((e) => [e.name, e.size, e.mtimeMs]));
  const now = () => { const ids = chats?.() ?? null; return JSON.stringify([ids, stateForPack(cfg, ids), files(ids)]); };
  for (let tries = 1; ; tries += 1) {
    const ids = chats?.() ?? null;
    // what lies beside the histories goes in first: that writes to them
    wholeForPack(cfg, ids ?? readdirSync(join(cfg.hub, 'chats')).flatMap((f) => /^([0-9a-f]{8})\.json$/.exec(f)?.[1] ?? []), { all: !ids });
    const was = now();
    const planned = plan();
    const taken = await snapshotChats(cfg, planned.entries);
    let same = false;
    try { same = now() === was; } catch (error) { taken.drop(); throw error; }
    if (same) return { planned, ...taken };
    taken.drop();
    if (tries >= PACK_TRIES) throw Object.assign(new Error('Các chat liên tục được ghi thêm trong lúc đóng gói nên chưa có gói nào. Đợi các lượt đang chạy xong rồi xuất lại'), { status: 409 });
    await new Promise((ok) => { setTimeout(ok, 100 * tries); });
  }
}

/** Write the pack. `plan()`: what goes in, when that is not everything, and `chats()` whose. onProgress({ files, totalFiles, bytes, totalBytes, file }). */
export async function exportPack(cfg, out, { native = false, overwrite = false, plan = null, chats = null, onProgress = () => {} } = {}) {
  let target = resolve(String(out ?? '').trim().replace(/^"(.*)"$/, '$1'));
  if (!/\.(tar\.gz|tgz)$/i.test(target)) target += PACK_EXT;
  const hubReal = realpathSync(cfg.hub).toLowerCase();
  if (target.toLowerCase().startsWith(`${hubReal}${sep}`)) throw new Error('Không lưu file xuất vào trong thư mục dữ liệu của ACVX');
  if (!existsSync(dirname(target))) throw new Error(`Không có thư mục ${dirname(target)}`);
  if (existsSync(target) && !overwrite) throw new Error(`Đã có file ${target}`);
  const { planned, entries, bytes, drop } = await atOneMoment(cfg, plan ?? (() => planExport(cfg, { native })), chats);
  const manifest = Object.assign(planned.manifest, { files: entries.length, bytes });
  const all = [{ name: MANIFEST, data: Buffer.from(JSON.stringify(manifest, null, 2)), mtimeMs: Date.now() }, ...entries];
  const progress = { files: 0, totalFiles: entries.length, bytes: 0, totalBytes: manifest.bytes, file: null };
  let last = null;
  const part = `${target}.part`;
  try {
    await writeTarGz(part, all, {
      onBytes: (n, e) => {
        progress.bytes += n;
        if (e !== last) { last = e; if (e.file) progress.files += 1; progress.file = e.name; }
        onProgress(progress);
      },
    });
    if (existsSync(target)) rmSync(target, { force: true });
    renameSync(part, target);
  } catch (error) {
    rmSync(part, { force: true });
    throw error;
  } finally { drop(); }
  progress.files = entries.length;
  onProgress(progress);
  return { file: target, size: statSync(target).size, manifest };
}

/* ---------------- import ---------------- */

/** Read just the manifest (the first entry): fast even for a 10 GB pack. */
export async function inspectPack(file) {
  const path = resolve(String(file ?? '').trim().replace(/^"(.*)"$/, '$1'));
  if (!existsSync(path)) throw new Error(`Không có file ${path}`);
  let manifest = null;
  let first = true;
  try {
    await readTarGz(path, ({ name }) => {
      if (!first) throw new StopTar();
      first = false;
      if (name !== MANIFEST) throw new Error('Không phải file xuất của ACVX');
      const parts = [];
      let size = 0;
      return { write: (b) => { if ((size += b.length) > MAX_MANIFEST) throw new Error('Không phải file xuất của ACVX'); parts.push(Buffer.from(b)); }, end: () => { manifest = JSON.parse(Buffer.concat(parts).toString('utf8')); throw new StopTar(); } };
    });
  } catch (error) {
    if (/incorrect header check|unexpected end/i.test(error.message)) throw new Error('File không đúng định dạng .tar.gz của ACVX');
    throw error;
  }
  if (!manifest || manifest.format !== FORMAT) throw new Error('Không phải file xuất của ACVX');
  if (manifest.version > VERSION) throw new Error('File xuất từ bản ACVX mới hơn, hãy cập nhật ACVX trên máy này');
  return { ...manifest, file: path };
}

/** Default "move paths" list for this machine: the old home goes to this home, the rest stay. */
export function suggestMap(manifest, home = homedir()) {
  return (manifest.roots ?? []).map((r) => ({ from: r.path, to: r.home ? cleanRoot(home) : r.path, folders: r.folders, home: Boolean(r.home) }));
}
