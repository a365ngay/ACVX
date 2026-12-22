/*
 * Move acm to another machine: one .acm.tar.gz with acm's own data (chats, project names/order/
 * accounts, attachments, deleted chats) and, if asked, the native Claude/Codex history.
 *
 * Never exported: logins (.credentials.json, auth.json, tokens), account homes, MCP settings (they
 * can hold API keys), checkpoints and the search index (rebuilt on the new machine).
 *
 * Import merges, never overwrites blindly: when both sides have a file, the longer native
 * transcript / the newer chat wins and the other copy goes to <hub>/_conflicts/import-<time>/.
 * Folder paths can be moved (D:\Code -> E:\Work) so project groups and chats line up again.
 */
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';
import {
  appendFileSync, closeSync, copyFileSync, createReadStream, createWriteStream, existsSync, openSync, readdirSync, readFileSync, readSync,
  realpathSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { StringDecoder } from 'node:string_decoder';

import { listProfiles, saveConfig } from './config.mjs';
import { ensureDir, readJson, readJsonOr, writeJsonAtomic } from './fsx.mjs';
import { claudeDirName, claudePlace, cleanRoot, foldersBefore, movedPath, movesOf, normalizeMap, remapPath, textRemapper, winLike, within } from './path-map.mjs';
import { normCwd, readMeta } from './projects.mjs';
import { geminiFiles } from './history/indexer.mjs';
import { readTranscript, sessionIdFromFile } from './history/parse.mjs';
import { addProfile, keyState } from './profiles.mjs';
import { readTarGz, StopTar, writeTarGz } from './tar.mjs';
import { SECRET } from './web/files.mjs';

export { claudeDirName, normalizeMap, remapPath, textRemapper };
export const FORMAT = 'acm-export';
export const VERSION = 1;
export const PACK_EXT = '.acm.tar.gz';
/** What Claude Code keeps with a session: text, and the pictures its tools gave it. Nothing that runs. */
export const CARRIED = /\.(jsonl|json|md|txt|png|jpe?g|gif|webp|pdf)$/i;
const MANIFEST = 'acm-export.json';
const CHAT_ID = /^[0-9a-zA-Z-]{1,40}$/;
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

function knownFolders(cfg, claudeDirs) {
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

/** Everything that would go in the pack: { entries, manifest } (nothing is written). */
export function planExport(cfg, { native = false } = {}) {
  const hub = cfg.hub;
  const entries = [];
  if (existsSync(join(hub, 'projects.json'))) {
    const st = statSync(join(hub, 'projects.json'));
    entries.push({ name: 'acm/projects.json', file: join(hub, 'projects.json'), size: st.size, mtimeMs: st.mtimeMs });
  }
  // a chat's .json sorts before its .jsonl: import decides on the chat before its transcript
  entries.push(...walk(join(hub, 'chats'), 'acm/chats', []).filter((e) => /\.jsonl?$/.test(e.name) && e.name.split('/').length === 3));
  entries.push(...walk(join(hub, 'attachments'), 'acm/attachments', []));
  entries.push(...walk(join(hub, 'trash', 'chats'), 'acm/trash/chats', []));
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

/** Write the pack. onProgress({ files, totalFiles, bytes, totalBytes, file }). */
export async function exportPack(cfg, out, { native = false, overwrite = false, plan = null, onProgress = () => {} } = {}) {
  let target = resolve(String(out ?? '').trim().replace(/^"(.*)"$/, '$1'));
  if (!/\.(tar\.gz|tgz)$/i.test(target)) target += PACK_EXT;
  const hubReal = realpathSync(cfg.hub).toLowerCase();
  if (target.toLowerCase().startsWith(`${hubReal}${sep}`)) throw new Error('Không lưu file xuất vào trong thư mục dữ liệu của ACVX');
  if (!existsSync(dirname(target))) throw new Error(`Không có thư mục ${dirname(target)}`);
  if (existsSync(target) && !overwrite) throw new Error(`Đã có file ${target}`);
  const { entries, manifest } = plan ?? planExport(cfg, { native });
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
  }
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
      return { write: (b) => { parts.push(Buffer.from(b)); }, end: () => { manifest = JSON.parse(Buffer.concat(parts).toString('utf8')); throw new StopTar(); } };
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

function moveFile(src, dst) {
  ensureDir(dirname(dst));
  try {
    renameSync(src, dst);
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
    copyFileSync(src, dst);
    rmSync(src, { force: true });
  }
}

/** Entry name -> safe relative parts, or null (absolute, '..', drive letters, credentials). */
function safeParts(name) {
  const parts = String(name).split('/');
  if (parts.some((p) => !p || p === '.' || p === '..' || /[\\:\0]/.test(p))) return null;
  const base = parts.at(-1);
  if (SECRET.test(base) || CREDENTIALS.test(base)) return null;
  return parts;
}

function inside(root, parts) {
  const r = resolve(root);
  const p = resolve(r, ...parts);
  return p.startsWith(`${r}${sep}`) ? p : null;
}

/** A sink that writes to `tmp`, line by line through `remap` when given (JSON text files). */
function fileSink(tmp, remap) {
  ensureDir(dirname(tmp));
  const ws = createWriteStream(tmp);
  const failed = once(ws, 'error').then(([e]) => { throw e; });
  failed.catch(() => {});
  const put = async (data) => {
    if (!ws.write(data)) await Promise.race([once(ws, 'drain'), failed]);
  };
  const decoder = remap ? new StringDecoder('utf8') : null;
  let carry = '';
  return {
    async write(chunk) {
      if (!remap) return put(Buffer.from(chunk));
      const s = carry + decoder.write(chunk);
      const i = s.lastIndexOf('\n');
      if (i === -1) { carry = s; return undefined; }
      carry = s.slice(i + 1);
      return put(remap(s.slice(0, i + 1)));
    },
    async end() {
      if (remap) { const s = carry + decoder.end(); if (s) await put(remap(s)); }
      ws.end();
      await Promise.race([once(ws, 'close'), failed]);
    },
  };
}

function collectSink(onDone) {
  const parts = [];
  return { write: (b) => { parts.push(Buffer.from(b)); }, end: () => onDone(Buffer.concat(parts).toString('utf8')) };
}

const fileSize = (p) => { try { return statSync(p).size; } catch { return -1; } };

/** Same bytes? (only called for two files of the same size) */
function sameContent(a, b) {
  const fa = openSync(a, 'r');
  const fb = openSync(b, 'r');
  try {
    const ba = Buffer.alloc(1 << 20);
    const bb = Buffer.alloc(1 << 20);
    for (let pos = 0; ; ) {
      const na = readSync(fa, ba, 0, ba.length, pos);
      const nb = readSync(fb, bb, 0, bb.length, pos);
      if (na !== nb) return false;
      if (na === 0) return true;
      if (!ba.subarray(0, na).equals(bb.subarray(0, nb))) return false;
      pos += na;
    }
  } finally {
    closeSync(fa);
    closeSync(fb);
  }
}

/**
 * Import a pack into this machine.
 *   map: [{from, to}] folder roots to move; native: also import the Claude/Codex history in it.
 *   only: a folder of this machine; the pack lay in it (project-pack.mjs) and may be anybody's. Nothing outside that
 *     project is touched, no account is made, and a chat brings what was said and with which agent: not what an agent
 *     may do, and nothing that would start by itself (schedules, a turn to go on with).
 * Returns a report of what was added / updated / skipped / kept aside.
 */
export async function importPack(cfg, file, { map = [], native = true, only = null, env = process.env, onProgress = () => {} } = {}) {
  const manifest = await inspectPack(file);
  const pairs = normalizeMap(map);
  const remap = textRemapper(pairs);
  const here = (p) => typeof p === 'string' && /^([a-z]:[\\/]|\/)/i.test(p) && within(resolve(p), resolve(only)); // `only`: however it is written
  const hub = cfg.hub;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const conflictsRoot = join(hub, '_conflicts', `import-${stamp}`);
  const report = {
    file: manifest.file, map: pairs, conflictsDir: null,
    chats: { added: 0, updated: 0, same: 0, keptAside: 0 },
    attachments: { added: 0, same: 0, keptAside: 0 },
    trash: { added: 0, same: 0 },
    native: { included: Boolean(manifest.native), imported: Boolean(manifest.native && native), added: 0, updated: 0, same: 0, keptAside: 0, merged: 0 },
    profiles: { created: [], mapped: {}, skipped: [] },
    projects: { added: 0, merged: 0 },
    skipped: 0,
  };
  const aside = (rel, src) => { report.conflictsDir = conflictsRoot; moveFile(src, join(conflictsRoot, ...rel)); };

  // Accounts: same name kept; the old machine's main account maps to this machine's main account;
  // the others are created empty (log in to use them). Logins never travel.
  const rename = {};
  for (const p of manifest.profiles ?? []) {
    if (!p?.name || cfg.profiles[p.name]) continue;
    if (only) { rename[p.name] = listProfiles(cfg).filter((x) => x.provider === p.provider).sort((a, b) => Number(Boolean(b.base)) - Number(Boolean(a.base)))[0]?.name ?? null; continue; }
    const localBase = p.base ? listProfiles(cfg).find((x) => x.provider === p.provider && x.base) : null;
    if (localBase) { rename[p.name] = localBase.name; report.profiles.mapped[p.name] = localBase.name; continue; }
    try {
      addProfile(cfg, { name: p.name, ...(p.backend ? { kind: p.backend, baseUrl: p.baseUrl ?? undefined } : { providerId: p.provider }), model: p.model ?? undefined, effort: p.effort ?? undefined, priority: p.priority ?? undefined }, { env, log: () => {} });
      if (p.enabled === false) cfg.profiles[p.name].enabled = false;
      report.profiles.created.push(p.name);
    } catch {
      report.profiles.skipped.push(p.name);
    }
  }
  const acct = (n) => (only ? (cfg.profiles[n] ? n : rename[n] ?? null) : rename[n] ?? n);
  // a key never travels: these have to be given one here; the others sign in with their own CLI
  report.profiles.needsKey = (only ? [] : manifest.profiles ?? []).map((p) => acct(p?.name)).filter((n) => {
    const p = cfg.profiles[n];
    return p && (p.backend || p.provider === 'gemini') && ['absent', 'reentry'].includes(keyState({ name: n, ...p }));
  });
  if (!only && !cfg.pool.order.length && manifest.poolOrder?.length) {
    cfg.pool.order = [...new Set(manifest.poolOrder.map(acct))].filter((n) => cfg.profiles[n]);
  }
  if (!only) saveConfig(cfg, env);

  const chatDecision = new Map(); // id -> 'write' | 'aside' | 'same'
  let projectsText = null;
  /** Is this session of the project the pack is for? By the folder the list of sessions will read in it. */
  const belongs = async (provider, f, moves = []) => {
    const { cwd, firstTs } = await readTranscript(provider, f, { maxMessages: 1 });
    return cwd ? here(movedPath(moves, cwd, firstTs)) : provider === 'claude';
  };
  /** What is here may still name the folder the project had before; the pack never does. To compare the two: `f` written as of now. */
  const renamed = only ? textRemapper(normalizeMap(foldersBefore(movesOf(hub), resolve(only)))) : null;
  const asOfNow = async (f) => {
    if (!renamed || !f.endsWith('.jsonl') || !existsSync(f)) return f;
    const sink = fileSink(`${f}.acm-now`, renamed);
    for await (const chunk of createReadStream(f)) await sink.write(chunk);
    await sink.end();
    return `${f}.acm-now`;
  };
  const codexIds = new Set(); // sessions of Codex that do
  const codexLines = {};
  const progress = { files: 0, totalFiles: manifest.files ?? 0, bytes: 0, totalBytes: manifest.bytes ?? 0, file: null };
  const claudeDir = (dir) => {
    const cwd = manifest.claudeDirs?.[dir];
    const moved = remapPath(cwd, pairs);
    if (only) return here(moved) && claudeHere(claudeDirName(resolve(moved))) ? claudeDirName(resolve(moved)) : null;
    return !cwd || moved === cwd ? dir : claudeDirName(moved);
  };

  // Claude Code gives D:\a\b and D:\a-b the same history folder: it may be that of another project here
  const claudeNames = new Map();
  const beside = (name) => { // the folders next to this one, for what claims to be of a folder in it
    if (name === claudeDirName(resolve(only))) return [];
    try { return readdirSync(dirname(resolve(only))).map((n) => join(dirname(resolve(only)), n)); } catch { return []; }
  };
  const claudeHere = (name) => {
    const same = (x) => x.toLowerCase() === name.toLowerCase();
    if (!claudeNames.has(name)) {
      const cwd = Object.values(claudeDirCwds(join(hub, 'claude', 'projects'), same))[0];
      claudeNames.set(name, cwd ? here(claudePlace(movesOf(hub), name, cwd)) : !knownFolders(cfg, {}).concat(beside(name)).some((f) => same(claudeDirName(f)) && !here(f)));
    }
    return claudeNames.get(name);
  };

  // Gemini names a project's folder after the project: another one of that name may be here
  const geminiDirs = new Map();
  const geminiHere = (dir) => {
    if (!only) return true;
    if (!geminiDirs.has(dir)) {
      const root = join(hub, 'gemini', 'tmp', dir);
      let ok = false; // a new one: when the pack says it is of this project (.project_root)
      if (existsSync(root)) try { ok = here(readFileSync(join(root, '.project_root'), 'utf8').trim()); } catch { /* nobody knows whose it is */ }
      geminiDirs.set(dir, ok);
    }
    return geminiDirs.get(dir);
  };

  await readTarGz(manifest.file, async ({ name, size }) => {
    if (name === MANIFEST) return null;
    progress.files += 1;
    progress.file = name;
    onProgress(progress);
    const parts = safeParts(name);
    if (!parts) { report.skipped += 1; return null; }
    const [top, kind] = parts;
    const isJson = /\.jsonl?$/.test(name);

    if (top === 'acm' && name === 'acm/projects.json') return collectSink((t) => { projectsText = t; });

    if (top === 'acm' && kind === 'chats' && parts.length === 3) {
      const m = /^(.+)\.(json|jsonl)$/.exec(parts[2]);
      if (!m || !CHAT_ID.test(m[1])) { report.skipped += 1; return null; }
      const [, id, ext] = m;
      const dest = join(hub, 'chats', parts[2]);
      if (ext === 'json') {
        return collectSink((raw) => {
          const had = JSON.parse(remap ? remap(raw) : raw);
          const local = only ? readJson(dest, null) : null;
          const chat = only ? plainChat(had, id, local) : had;
          if (only && (!here(chat.cwd) || !here((local ?? chat).cwd))) { chatDecision.set(id, 'none'); report.skipped += 1; return; }
          if (chat.current) chat.current = acct(chat.current);
          if (chat.context?.profile) chat.context.profile = acct(chat.context.profile);
          const text = `${JSON.stringify(chat, null, 2)}\n`;
          const cur = readJson(dest, null);
          if (!cur) { writeJsonAtomic(dest, chat); chatDecision.set(id, 'write'); report.chats.added += 1; return; }
          if (JSON.stringify(cur) === JSON.stringify(chat) || (only && cur.updatedAt === chat.updatedAt)) { chatDecision.set(id, 'same'); report.chats.same += 1; return; }
          if (String(chat.updatedAt ?? '') > String(cur.updatedAt ?? '')) {
            aside(['chats', `${id}.json`], dest);
            const tr = join(hub, 'chats', `${id}.jsonl`);
            if (existsSync(tr)) aside(['chats', `${id}.jsonl`], tr);
            writeJsonAtomic(dest, chat);
            chatDecision.set(id, 'write');
            report.chats.updated += 1;
          } else {
            report.conflictsDir = conflictsRoot;
            ensureDir(join(conflictsRoot, 'chats'));
            writeJsonAtomic(join(conflictsRoot, 'chats', `${id}.json`), chat);
            chatDecision.set(id, 'aside');
            report.chats.keptAside += 1;
          }
        });
      }
      const decision = chatDecision.get(id) ?? (only ? 'none' : existsSync(dest) ? 'aside' : 'write');
      if (decision === 'same' || decision === 'none') return null;
      const target = decision === 'write' ? dest : join(conflictsRoot, 'chats', parts[2]);
      if (decision === 'aside') report.conflictsDir = conflictsRoot;
      const tmp = `${target}.acm-import`;
      const sink = fileSink(tmp, remap);
      return { write: sink.write, end: async () => { await sink.end(); moveFile(tmp, target); } };
    }

    if (top === 'acm' && kind === 'attachments' && parts.length === 4 && CHAT_ID.test(parts[2])) {
      const dest = inside(join(hub, 'attachments'), parts.slice(2));
      if (!dest || (only && !['write', 'same', 'aside'].includes(chatDecision.get(parts[2])))) { report.skipped += 1; return null; }
      const tmp = `${dest}.acm-import`;
      const sink = fileSink(tmp, null);
      return {
        write: sink.write,
        end: async () => {
          await sink.end();
          if (!existsSync(dest)) { moveFile(tmp, dest); report.attachments.added += 1; } else if (fileSize(dest) === fileSize(tmp) && sameContent(dest, tmp)) { rmSync(tmp, { force: true }); report.attachments.same += 1; } else { aside(parts.slice(1), tmp); report.attachments.keptAside += 1; }
        },
      };
    }

    if (!only && top === 'acm' && kind === 'trash' && parts[2] === 'chats' && parts.length === 4) {
      const dest = inside(join(hub, 'trash', 'chats'), [parts[3]]);
      if (!dest) { report.skipped += 1; return null; }
      if (existsSync(dest)) { report.trash.same += 1; return null; }
      const tmp = `${dest}.acm-import`;
      const sink = fileSink(tmp, isJson ? remap : null);
      return { write: sink.write, end: async () => { await sink.end(); moveFile(tmp, dest); if (dest.endsWith('.json')) report.trash.added += 1; } };
    }

    if (top === 'native') {
      if (!native) return null;
      let dest = null;
      let rel = null;
      if (kind === 'claude' && parts[2] === 'projects' && parts.length >= 5) {
        const dir = claudeDir(parts[3]);
        if (dir && (!only || CARRIED.test(name))) rel = ['claude', 'projects', dir, ...parts.slice(4)];
      } else if (kind === 'gemini' && parts[2] === 'tmp' && parts.length === 6 &&
          parts[4] === 'chats' && /^session-.*\.jsonl?$/.test(parts[5]) && geminiHere(parts[3])) {
        rel = parts.slice(1);
      } else if (kind === 'gemini' && parts[2] === 'tmp' && parts.length === 5 && parts[4] === '.project_root') {
        const marker = inside(hub, parts.slice(1));
        if (!marker || size > 8192 || existsSync(only ? dirname(marker) : marker)) return null;
        return collectSink(text => {
          if (text.length > 8192 || !/^(?:[a-z]:[\\/]|\/)/i.test(text.trim())) return;
          const root = remapPath(text.trim(), pairs);
          if (only && !here(root)) return;
          ensureDir(dirname(marker));
          writeFileSync(marker, root, { flag: 'wx' });
          geminiDirs.set(parts[3], true);
        });
      } else if (kind === 'codex' && (parts[2] === 'sessions' || parts[2] === 'archived_sessions') && parts.length >= 4 && (!only || /^rollout-.*\.jsonl$/.test(parts.at(-1)))) {
        rel = parts.slice(1);
      } else if (kind === 'codex' && parts.length === 3 && (parts[2] === 'session_index.jsonl' || (parts[2] === 'history.jsonl' && !only))) {
        return collectSink((t) => { codexLines[parts[2]] = remap ? remap(t) : t; });
      }
      if (rel) dest = inside(hub, rel);
      if (!dest) { report.skipped += 1; return null; }
      const tmp = `${dest}.acm-import`;
      const sink = fileSink(tmp, isJson ? remap : null);
      return {
        write: sink.write,
        end: async () => {
          await sink.end();
          // the sessions themselves; what lies beside one of Claude Code's is not listed anywhere
          if (only && name.endsWith('.jsonl') && (kind === 'codex' || (kind === 'claude' && parts.length === 5))) {
            if (!await belongs(kind, tmp) || (kind === 'codex' && existsSync(dest) && !await belongs(kind, dest, movesOf(hub)))) { rmSync(tmp, { force: true }); report.skipped += 1; return; }
            if (kind === 'codex') codexIds.add(sessionIdFromFile('codex', dest));
          }
          const now = await asOfNow(dest);
          const have = fileSize(now);
          const got = fileSize(tmp);
          const same = have === got && sameContent(now, tmp);
          if (now !== dest) rmSync(now, { force: true });
          if (have < 0) { moveFile(tmp, dest); report.native.added += 1; } else if (same) { rmSync(tmp, { force: true }); report.native.same += 1; } else if (have >= got) { aside(rel, tmp); report.native.keptAside += 1; } else {
            // transcripts only grow: the longer copy is the newer one; keep the shorter aside
            // (a tie that differs keeps this machine's copy)
            aside(rel, dest);
            moveFile(tmp, dest);
            report.native.updated += 1;
          }
        },
      };
    }
    report.skipped += 1;
    return null;
  }, { onBytes: (n) => { progress.bytes += n; onProgress(progress); } });

  // Codex index files are hard-linked to the account: append the lines this machine lacks.
  for (const [f, text] of Object.entries(codexLines)) {
    const dest = join(hub, 'codex', f);
    ensureDir(dirname(dest));
    const have = new Set(existsSync(dest) ? readFileSync(dest, 'utf8').split('\n').filter(Boolean) : []);
    const mine = (l) => { try { return codexIds.has(JSON.parse(l).id); } catch { return false; } };
    const add = text.split('\n').filter((l) => l && !have.has(l) && (!only || mine(l)));
    if (add.length) { appendFileSync(dest, `${add.join('\n')}\n`); report.native.merged += add.length; }
  }

  if (projectsText) {
    const incoming = JSON.parse(projectsText);
    if (only) {
      const mine = (p) => typeof p === 'string' && here(remapPath(p, pairs));
      const groups = Object.entries(incoming?.groups ?? {}).filter(([k, g]) => mine(k) && (!g?.cwd || mine(g.cwd)));
      mergeProjects(cfg, {
        groups: Object.fromEntries(groups.map(([k, g]) => [k, { ...(typeof g?.name === 'string' ? { name: g.name.slice(0, 80) } : {}), ...(g?.cwd ? { added: true, cwd: g.cwd } : {}) }])),
      }, pairs, acct, report);
    } else mergeProjects(cfg, incoming, pairs, acct, report);
  }
  return report;
}

/** A chat from a pack that lay in a project's folder: what was said there, and with which agent. Every value is looked at: an id or a model goes to an agent's command line. */
function plainChat(chat, id, local) {
  const text = (x, max = 500) => (typeof x === 'string' ? x.slice(0, max) : undefined);
  const session = (x) => (typeof x === 'string' && /^[a-z0-9][\w-]{5,99}$/i.test(x) ? x : null);
  const count = (x) => (Number.isSafeInteger(x) && x >= 0 ? x : 0);
  const known = (x) => Object.entries(x && typeof x === 'object' ? x : {}).filter(([p, v]) => /^[a-z]{2,12}$/.test(p) && v && typeof v === 'object');
  const date = (x) => (Number.isNaN(Date.parse(x)) ? new Date().toISOString() : new Date(x).toISOString());
  const { imported: im } = chat;
  return {
    ...(local ?? { pinned: false }), // what you set for it on this machine stays
    id, title: text(chat.title) ?? null, cwd: text(chat.cwd, 1000), createdAt: date(chat.createdAt), updatedAt: date(chat.updatedAt),
    current: text(chat.current, 100) ?? null,
    vendors: Object.fromEntries(known(chat.vendors).filter(([, v]) => session(v.id)).map(([p, v]) => [p, { id: v.id, synced: count(v.synced) }])),
    overrides: { ...local?.overrides, byProvider: Object.fromEntries(known(chat.overrides?.byProvider).map(([p, o]) => [p, {
      ...(/^[a-z0-9][\w.:/[\]-]{1,99}$/i.test(o.model ?? '') ? { model: o.model } : {}), ...(/^[a-z]{2,12}$/.test(o.effort ?? '') ? { effort: o.effort } : {}) }])) },
    imported: session(im?.id) && /^[a-z]{2,12}$/.test(im.provider ?? '') ? { provider: im.provider, id: im.id, count: count(im.count) } : null,
    ownSessions: (Array.isArray(chat.ownSessions) ? chat.ownSessions : []).filter(session).slice(-100),
    native: Object.fromEntries(Object.entries(chat.native && typeof chat.native === 'object' ? chat.native : {}).filter(([k, v]) => session(k) && (v === 'rebase' || Number.isSafeInteger(v)))),
    ...(CHAT_ID.test(chat.branchOf?.id ?? '') ? { branchOf: { id: chat.branchOf.id, upto: count(chat.branchOf.upto) } } : {}),
  };
}

/** The moves of project folders a projects.json tells of, with the paths of this machine. */
const movesIn = (raw, pairs) => (Array.isArray(raw?.moved) ? raw.moved : [])
  .filter((m) => typeof m?.from === 'string' && typeof m.to === 'string' && Date.parse(m.at) <= Date.now())
  .map((m) => ({ from: remapPath(m.from, pairs), to: remapPath(m.to, pairs), at: m.at }))
  .filter((m) => normCwd(m.from) !== normCwd(m.to) && !existsSync(m.from)); // a folder that is here is a project of its own

function mergeProjects(cfg, incoming, pairs, acct, report) {
  const raw = incoming ?? {};
  const inc = raw.groups || raw.order || raw.hidden || raw.folders
    ? { groups: raw.groups ?? {}, order: raw.order ?? [], hidden: { groups: raw.hidden?.groups ?? [], sessions: raw.hidden?.sessions ?? [] } }
    : { groups: raw, order: [], hidden: { groups: [], sessions: [] } };
  const key = (k) => normCwd(remapPath(k, pairs));
  const meta = readMeta(cfg);
  for (const [k, g] of Object.entries(inc.groups)) {
    const nk = key(k);
    if (!nk || !g || typeof g !== 'object') continue;
    const next = { ...g };
    if (next.cwd) next.cwd = remapPath(next.cwd, pairs);
    if (Array.isArray(next.accounts?.use)) next.accounts = { ...next.accounts, use: [...new Set(next.accounts.use.map(acct))].filter((n) => cfg.profiles[n]) };
    if (next.accounts && !next.accounts.use?.length) delete next.accounts;
    delete next.permission; // what agents may do here is picked on this machine, not brought in by a pack
    if (next.check) next.check = { ...next.check, auto: false }; // nor what ACVX runs here by itself
    if (!meta.groups[nk]) { meta.groups[nk] = next; report.projects.added += 1; } else {
      // this machine's own choices win; fill in only what it has not set
      meta.groups[nk] = { ...next, ...meta.groups[nk] };
      report.projects.merged += 1;
    }
  }
  // projects that had another folder before, over there: their older sessions name that one (applyMoves)
  const moves = movesIn(raw, pairs).filter((m) => !meta.moved?.some((x) => x.at === m.at));
  if (moves.length) meta.moved = [...(meta.moved ?? []), ...moves].sort((a, b) => a.at.localeCompare(b.at));
  const order = (Array.isArray(inc.order) ? inc.order : []).map(key).filter(Boolean);
  if (order.length) meta.order = [...new Set([...meta.order, ...order])];
  meta.hidden.groups = [...new Set([...meta.hidden.groups, ...inc.hidden.groups.map(key).filter(Boolean)])];
  meta.hidden.sessions = [...new Set([...meta.hidden.sessions, ...inc.hidden.sessions.map(String)])];
  // the tree of nhóm: folders this machine does not have yet are added; its own ones win
  const incFolders = raw.folders && typeof raw.folders === 'object' && !Array.isArray(raw.folders) ? raw.folders : {};
  for (const [id, f] of Object.entries(incFolders)) {
    if (!f || typeof f !== 'object' || meta.folders[id]) continue;
    meta.folders[id] = { name: String(f.name ?? '').slice(0, 80) || id, parent: f.parent ? String(f.parent) : null };
  }
  for (const f of Object.values(meta.folders)) if (f.parent && !meta.folders[f.parent]) f.parent = null;
  meta.folderOrder = [...new Set([...meta.folderOrder, ...(Array.isArray(raw.folderOrder) ? raw.folderOrder : []), ...Object.keys(meta.folders)])].filter((id) => meta.folders[id]);
  for (const g of Object.values(meta.groups)) if (g?.folder && !meta.folders[g.folder]) delete g.folder;
  writeJsonAtomic(join(cfg.hub, 'projects.json'), meta);
}
