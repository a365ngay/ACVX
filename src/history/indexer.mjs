import { existsSync, readdirSync, realpathSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { movedPath, movesOf, remapPath, winLike } from '../path-map.mjs';
import { readTranscript, sessionIdFromFile } from './parse.mjs';
import { EXTERNAL, isExternal } from './sources.mjs';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions (
  key TEXT PRIMARY KEY,
  id TEXT NOT NULL,
  provider TEXT NOT NULL,
  file TEXT NOT NULL,
  cwd TEXT,
  title TEXT,
  first_ts TEXT,
  last_ts TEXT,
  n_msgs INTEGER,
  file_size INTEGER,
  file_mtime REAL,
  external_ts INTEGER
);
CREATE TABLE IF NOT EXISTS moves (at TEXT PRIMARY KEY);
CREATE INDEX IF NOT EXISTS sessions_id ON sessions(id);
CREATE INDEX IF NOT EXISTS sessions_last ON sessions(last_ts);
CREATE TABLE IF NOT EXISTS msgs (
  id INTEGER PRIMARY KEY,
  key TEXT NOT NULL,
  role TEXT,
  ts TEXT,
  seq INTEGER,
  text TEXT
);
CREATE INDEX IF NOT EXISTS msgs_key ON msgs(key);
-- Contentless: only the search index is stored; the readable text lives in msgs.
CREATE VIRTUAL TABLE IF NOT EXISTS msgs_fts USING fts5(
  folded, content = '', contentless_delete = 1,
  tokenize = 'unicode61 remove_diacritics 2'
);
`;

/**
 * unicode61 strips accents (ă, ơ, ê...) but treats đ as its own letter, so fold it by hand:
 * "dang nhap" then finds "đăng nhập".
 */
export function fold(text) {
  return String(text).replace(/đ/g, 'd').replace(/Đ/g, 'D');
}

export function openIndex(dbPath, { waitMs = 5000 } = {}) {
  const end = Date.now() + waitMs;
  for (let again = true; ;) {
    const db = new DatabaseSync(dbPath, { timeout: waitMs });
    try {
      db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
      db.exec(SCHEMA);
      migrate(db);
      return db;
    } catch (error) {
      db.close();
      if (again && /not a database|malformed/i.test(error.message)) {
        // damaged: it only holds what the agents' own files say, so it is made again from them
        again = false;
        for (const end of ['-wal', '-shm']) rmSync(dbPath + end, { force: true });
        renameSync(dbPath, `${dbPath}.damaged`);
        continue;
      }
      // on the first start the app and the indexer make it together; SQLite does not wait for some of these steps
      if (!/locked|busy/i.test(error.message) || Date.now() > end) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
}

/** Columns added after the first release; rows indexed before them are re-read once. */
function migrate(db) {
  const cols = new Set(db.prepare('PRAGMA table_info(sessions)').all().map((c) => c.name));
  if (!cols.has('external_ts')) {
    try {
      db.exec('ALTER TABLE sessions ADD COLUMN external_ts INTEGER');
      db.exec("UPDATE sessions SET file_size = NULL WHERE provider = 'codex'"); // re-read to find imported copies
    } catch (error) {
      if (!/duplicate column/i.test(error.message)) throw error; // another process migrated first
    }
  }
}

function listJsonl(root, { recursive, match }) {
  if (!existsSync(root)) return [];
  const real = realpathSync(root);
  const entries = readdirSync(real, { recursive, withFileTypes: true });
  const out = [];
  for (const e of entries) {
    if (!e.isFile() || !e.name.endsWith('.jsonl') || (match && !match.test(e.name))) continue;
    out.push(join(e.parentPath ?? e.path, e.name));
  }
  return out;
}

export function geminiFiles(hub) {
  const root = join(hub, 'gemini', 'tmp');
  if (!existsSync(root)) return [];
  const files = [];
  const base = realpathSync(root);
  for (const project of readdirSync(base, { withFileTypes: true })) {
    if (!project.isDirectory()) continue;
    const dir = join(base, project.name, 'chats');
    if (!existsSync(dir)) continue;
    const names = new Set(readdirSync(dir, { withFileTypes: true }).filter(e => e.isFile()).map(e => e.name));
    for (const name of names) {
      if (/^session-.*\.jsonl?$/.test(name) && !names.has(name + 'l')) files.push(join(dir, name));
    }
  }
  return files;
}

/**
 * A session is listed under the folder it was recorded in. For a project you gave another folder (relocate.mjs) that
 * is the new one: what was indexed before follows here, each move once; what is read later, as it is written.
 * `dirs`: Claude Code's folders that got another name with it; its sessions are known by their files.
 */
export function applyMoves(db, moves) {
  const known = db.prepare('SELECT 1 FROM moves WHERE at = ?');
  if (moves.every((m) => known.get(m.at))) return;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const m of moves) {
      if (known.get(m.at)) continue;
      for (const { cwd } of db.prepare('SELECT DISTINCT cwd FROM sessions WHERE cwd IS NOT NULL').all()) {
        const now = remapPath(cwd, [m]);
        if (now !== cwd) db.prepare('UPDATE sessions SET cwd = ? WHERE cwd = ? AND (first_ts IS NULL OR first_ts < ?)').run(now, cwd, m.at);
      }
      const key = (name) => (winLike(m.from) ? name?.toLowerCase() : name); // elsewhere it may be another project's
      const names = new Map((m.dirs ?? []).map(([a, b]) => [key(a), b]));
      for (const { key: id, file } of names.size ? db.prepare("SELECT key, file FROM sessions WHERE provider = 'claude'").all() : []) {
        const parts = file.split(/([\\/])/);
        const name = names.get(key(parts.at(-3)));
        if (!name) continue;
        parts[parts.length - 3] = name;
        const next = parts.join('');
        if (!existsSync(next) || db.prepare('SELECT 1 FROM sessions WHERE key = ?').get(`claude:${next}`)) continue;
        db.prepare('UPDATE sessions SET key = ?, file = ? WHERE key = ?').run(`claude:${next}`, next, id);
        db.prepare('UPDATE msgs SET key = ? WHERE key = ?').run(`claude:${next}`, id);
      }
      db.prepare('INSERT INTO moves VALUES (?)').run(m.at);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/** Every transcript file reachable from the hub. */
export function discoverTranscripts(hub) {
  const files = [];
  const claudeProjects = join(hub, 'claude', 'projects');
  if (existsSync(claudeProjects)) {
    for (const dir of readdirSync(realpathSync(claudeProjects), { withFileTypes: true })) {
      if (!dir.isDirectory()) continue;
      // Top level of each project only: sub-folders hold subagent transcripts.
      for (const f of listJsonl(join(realpathSync(claudeProjects), dir.name), { recursive: false })) files.push({ provider: 'claude', file: f });
    }
  }
  for (const sub of ['sessions', 'archived_sessions']) {
    for (const f of listJsonl(join(hub, 'codex', sub), { recursive: true, match: /^rollout-.*\.jsonl$/ })) files.push({ provider: 'codex', file: f });
  }
  for (const file of geminiFiles(hub)) files.push({ provider: 'gemini', file });
  return files;
}

/**
 * Incremental: a file whose size and mtime did not change is skipped; a changed file is
 * re-read whole (transcripts are append-only, but re-reading keeps the logic simple and exact).
 */
export async function indexAll(db, hub, { onProgress, limit = Infinity, provider, files: only, external, zcodeDb } = {}) {
  // `files`: index just these ({ provider, file }), e.g. the ones a file watcher saw change.
  // `external`: other apps' chats to read ({ zcode, antigravity, vscode, cursor }: where each keeps
  // them, see sources.mjs). Without it none are read. A watcher entry of such a source means
  // "check that source" (listing it is cheap; only changed chats are read).
  const ext = external ?? (zcodeDb ? { zcode: zcodeDb } : {});
  applyMoves(db, movesOf(hub));
  const sources = Object.keys(EXTERNAL).filter((id) => ext[id] && (!provider || provider === id) && (!only || only.some((f) => f.provider === id)));
  let files = only ? only.filter((f) => !isExternal(f.provider) && existsSync(f.file)) : discoverTranscripts(hub);
  if (provider) files = files.filter((f) => f.provider === provider);
  files = files
    .map((f) => ({ ...f, st: statSync(f.file) }))
    .sort((a, b) => b.st.mtimeMs - a.st.mtimeMs)
    .slice(0, limit);
  const getRow = db.prepare('SELECT file_size, file_mtime FROM sessions WHERE key = ?');
  const delFts = db.prepare('DELETE FROM msgs_fts WHERE rowid IN (SELECT id FROM msgs WHERE key = ?)');
  const delMsgs = db.prepare('DELETE FROM msgs WHERE key = ?');
  const delSession = db.prepare('DELETE FROM sessions WHERE key = ?');
  const upsert = db.prepare(`INSERT OR REPLACE INTO sessions
    (key, id, provider, file, cwd, title, first_ts, last_ts, n_msgs, file_size, file_mtime, external_ts)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insMsg = db.prepare('INSERT INTO msgs (key, role, ts, seq, text) VALUES (?, ?, ?, ?, ?)');
  const insFts = db.prepare('INSERT INTO msgs_fts (rowid, folded) VALUES (?, ?)');
  // pending: chats that can only be read while their app runs (Antigravity), tried again next pass
  const stats = { total: files.length, indexed: 0, skipped: 0, failed: 0, pending: 0, messages: 0 };
  for (const id of sources) {
    let items = [];
    try {
      items = await EXTERNAL[id].list(ext[id]);
      const live = new Set(items.map((s) => `${id}:${s.id}`));
      for (const { key } of db.prepare('SELECT key FROM sessions WHERE provider = ?').all(id)) {
        if (live.has(key)) continue; // deleted in that app: drop it here too
        delFts.run(key);
        delMsgs.run(key);
        delSession.run(key);
      }
    } catch {
      stats.failed += 1; // locked or an unknown layout: the next pass tries again
    }
    items.sort((a, b) => b.mtime - a.mtime);
    for (const s of items) files.push({ provider: id, file: s.ref, key: `${id}:${s.id}`, st: { size: s.size, mtimeMs: s.mtime } });
  }
  stats.total = files.length;
  let i = 0;
  for (const f of files) {
    i += 1;
    const key = f.key ?? `${f.provider}:${f.file}`; // file, not id: the same id can exist in two project folders
    const row = getRow.get(key);
    if (row && row.file_size === f.st.size && row.file_mtime === f.st.mtimeMs) {
      stats.skipped += 1;
      continue;
    }
    try {
      const t = await readTranscript(f.provider, f.file);
      db.exec('BEGIN');
      try {
        // Gemini upgrades a legacy .json to .jsonl on resume. Retire the
        // previous index entry only once the replacement parsed successfully.
        if (f.provider === 'gemini' && f.file.endsWith('.jsonl')) {
          const legacy = key.slice(0, -1);
          if (getRow.get(legacy)) {
            delFts.run(legacy);
            delMsgs.run(legacy);
            delSession.run(legacy);
          }
        }
        delFts.run(key);
        delMsgs.run(key);
        // read here, with the index already held: a move made meanwhile waits, and then sees this row
        const cwd = movedPath(movesOf(hub), t.cwd, t.firstTs);
        upsert.run(key, t.id, f.provider, f.file, cwd, t.title, t.firstTs, t.lastTs, t.messages.length, f.st.size, f.st.mtimeMs, t.external);
        t.messages.forEach((m, seq) => {
          const { lastInsertRowid } = insMsg.run(key, m.role, m.ts, seq, m.text);
          insFts.run(lastInsertRowid, fold(m.text));
        });
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      stats.indexed += 1;
      stats.messages += t.messages.length;
    } catch (error) {
      if (error?.code === 'OFFLINE') stats.pending += 1; // not an error: its app is closed
      else stats.failed += 1;
    }
    onProgress?.(i, files.length, f.file);
  }
  return stats;
}

function queryTokens(q) {
  return fold(q).match(/[\p{L}\p{N}_]+/gu) ?? [];
}

const strip = (s) => fold(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Short excerpt around the first query word, with the original accents kept. */
export function makeSnippet(text, tokens, width = 90, [open, close] = ['[', ']']) {
  const flat = text.replace(/\s+/g, ' ');
  const hay = strip(flat);
  let at = -1;
  let len = 0;
  for (const t of tokens) {
    const i = hay.indexOf(strip(t));
    if (i !== -1 && (at === -1 || i < at)) { at = i; len = t.length; }
  }
  if (at === -1) return flat.slice(0, width * 2);
  const start = Math.max(0, at - width);
  const end = Math.min(flat.length, at + len + width);
  return `${start > 0 ? '… ' : ''}${flat.slice(start, at)}${open}${flat.slice(at, at + len)}${close}${flat.slice(at + len, end)}${end < flat.length ? ' …' : ''}`;
}

export function searchMessages(db, q, { provider, cwd, limit = 20, marks } = {}) {
  const tokens = queryTokens(q);
  if (tokens.length === 0) return [];
  const where = ['msgs_fts MATCH ?'];
  const args = [tokens.map((t) => `"${t}"`).join(' ')];
  if (provider) { where.push('s.provider = ?'); args.push(provider); }
  if (cwd) { where.push('lower(s.cwd) = lower(?)'); args.push(cwd); }
  args.push(limit);
  const rows = db.prepare(`
    SELECT s.id, s.provider, s.cwd, s.title, m.role, m.ts, m.text
    FROM msgs_fts f JOIN msgs m ON m.id = f.rowid JOIN sessions s ON s.key = m.key
    WHERE ${where.join(' AND ')}
    ORDER BY f.rank LIMIT ?`).all(...args);
  return rows.map(({ text, ...r }) => ({ ...r, snip: makeSnippet(text, tokens, 90, marks) }));
}

export function recentSessions(db, { provider, cwd, limit = 20 } = {}) {
  const where = ['n_msgs > 0'];
  const args = [];
  if (provider) { where.push('provider = ?'); args.push(provider); }
  if (cwd) { where.push('lower(cwd) = lower(?)'); args.push(cwd); }
  args.push(limit);
  return db.prepare(`SELECT id, provider, cwd, title, last_ts, n_msgs, file FROM sessions
    WHERE ${where.join(' AND ')} ORDER BY last_ts DESC LIMIT ?`).all(...args);
}

export function findSession(db, idOrPrefix) {
  // Linked chats use full UUIDs. SQLite's default LIKE cannot use the binary id index.
  if (/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(idOrPrefix)) {
    const row = db.prepare('SELECT * FROM sessions WHERE id = ? ORDER BY last_ts DESC LIMIT 1').get(idOrPrefix);
    if (row) return row;
  }
  const rows = db.prepare('SELECT * FROM sessions WHERE id LIKE ? ORDER BY last_ts DESC LIMIT 2').all(`${idOrPrefix}%`);
  if (rows.length > 1 && rows[0].id !== idOrPrefix) throw new Error(`Id "${idOrPrefix}" khớp nhiều phiên, gõ dài hơn`);
  return rows[0] ?? null;
}

export function indexStats(db) {
  return db.prepare('SELECT provider, COUNT(*) AS sessions, SUM(n_msgs) AS messages FROM sessions GROUP BY provider').all();
}
