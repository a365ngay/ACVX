import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

/*
 * Cursor keeps its chats (composers) in <User>/globalStorage/state.vscdb, table cursorDiskKV:
 *   composerData:<composer id>            JSON: name, createdAt, lastUpdatedAt, and either the
 *                                          messages inline (conversation[]) or only their headers
 *                                          (fullConversationHeadersOnly[{ bubbleId, type }])
 *   bubbleId:<composer id>:<bubble id>    JSON of one message: type (1 you, 2 Cursor), text
 * Which folder a composer belongs to: <User>/workspaceStorage/<hash>/state.vscdb (ItemTable
 * "composer.composerData" lists its composer ids) and <hash>/workspace.json. Read-only.
 *
 * A ref is "<global state.vscdb>#<composer id>"; index key "cursor:<composer id>".
 */

export const CURSOR = 'cursor';

/** Cursor's User folder. Override with ACM_CURSOR_USER (tests). */
export function cursorUserDir(env = process.env) {
  if (env.ACM_CURSOR_USER) return resolve(env.ACM_CURSOR_USER);
  if (process.platform === 'win32') return join(env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'Cursor', 'User');
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support', 'Cursor', 'User');
  return join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'Cursor', 'User');
}

export const cursorDbPath = (userDir) => join(userDir, 'globalStorage', 'state.vscdb');
export const cursorRef = (db, id) => `${db}#${id}`;

export function splitCursorRef(ref) {
  const at = String(ref).lastIndexOf('#');
  return at === -1 ? { db: String(ref), id: null } : { db: ref.slice(0, at), id: ref.slice(at + 1) || null };
}

function withDb(file, fn) {
  const db = new DatabaseSync(file, { readOnly: true, timeout: 3000 });
  try { return fn(db); } finally { db.close(); }
}

const hasKv = (db) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'cursorDiskKV'").get());
const text = (v) => (v == null ? null : Buffer.isBuffer(v) || v instanceof Uint8Array ? Buffer.from(v).toString('utf8') : String(v));
const json = (v) => { try { return JSON.parse(text(v)); } catch { return null; } };

/** What tells a composer changed: its record (length + last update) and how many messages it has. */
const STAMP_SQL = `SELECT substr(key, 14) AS id, length(value) AS size,
  COALESCE(json_extract(CAST(value AS TEXT), '$.lastUpdatedAt'), json_extract(CAST(value AS TEXT), '$.createdAt'), 0) AS updated
  FROM cursorDiskKV WHERE key LIKE 'composerData:%' AND value IS NOT NULL`;

/** Every composer: [{ id, ref, size, mtime }]. */
export function listCursor(userDir) {
  const file = cursorDbPath(userDir);
  if (!existsSync(file)) return [];
  return withDb(file, (db) => {
    if (!hasKv(db)) return [];
    return db.prepare(STAMP_SQL).all().map((r) => ({ id: r.id, ref: cursorRef(file, r.id), size: Number(r.size), mtime: Number(r.updated) || 0 }));
  });
}

export function cursorStamp(ref) {
  const { db: file, id } = splitCursorRef(ref);
  const r = withDb(file, (db) => db.prepare(`${STAMP_SQL} AND key = ?`).get(`composerData:${id}`));
  if (!r) throw new Error('Cursor chat gone');
  return { stamp: `${r.size}:${r.updated}`, at: Number(r.updated) || 0 };
}

export function cursorExists(ref) {
  try { cursorStamp(ref); return true; } catch { return false; }
}

/* composer id -> folder, from every workspace's own state.vscdb (cached a minute) */
const folderCache = new Map(); // user dir -> { at, map }
function composerFolders(userDir) {
  const hit = folderCache.get(userDir);
  if (hit && Date.now() - hit.at < 60_000) return hit.map;
  const map = new Map();
  const ws = join(userDir, 'workspaceStorage');
  if (existsSync(ws)) {
    for (const e of readdirSync(ws, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const state = join(ws, e.name, 'state.vscdb');
      const wsFile = join(ws, e.name, 'workspace.json');
      if (!existsSync(state) || !existsSync(wsFile)) continue;
      try {
        const uri = JSON.parse(readFileSync(wsFile, 'utf8')).folder;
        if (!uri?.startsWith('file:')) continue;
        let folder = fileURLToPath(uri);
        if (/^[a-z]:/.test(folder)) folder = folder[0].toUpperCase() + folder.slice(1);
        const data = withDb(state, (db) => json(db.prepare("SELECT value FROM ItemTable WHERE key = 'composer.composerData'").get()?.value));
        for (const c of data?.allComposers ?? []) if (c?.composerId) map.set(c.composerId, folder);
      } catch { /* locked or another layout: that workspace stays unknown */ }
    }
  }
  folderCache.set(userDir, { at: Date.now(), map });
  return map;
}

const iso = (v) => {
  if (v == null || v === '') return null;
  const n = Number(v);
  const d = Number.isFinite(n) ? new Date(n) : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

function bubbleMessage(b) {
  if (!b) return null;
  const role = b.type === 1 ? 'user' : b.type === 2 ? 'assistant' : null;
  const body = String(b.text ?? b.rawText ?? '').trim();
  if (!role || !body) return null; // tool calls, thinking-only and empty bubbles
  return { role, text: body, ts: iso(b.createdAt ?? b.timingInfo?.clientStartTime) };
}

export function readCursor(ref, { maxMessages = Infinity } = {}) {
  const { db: file, id } = splitCursorRef(ref);
  if (!id) throw new Error('Cursor chat id missing');
  const { composer, bubbles } = withDb(file, (db) => {
    const c = json(db.prepare('SELECT value FROM cursorDiskKV WHERE key = ?').get(`composerData:${id}`)?.value);
    if (!c) throw new Error(`Cursor chat not found: ${id}`);
    let list = Array.isArray(c.conversation) && c.conversation.length ? c.conversation : null;
    if (!list) {
      const get = db.prepare('SELECT value FROM cursorDiskKV WHERE key = ?');
      list = (c.fullConversationHeadersOnly ?? []).map((h) => json(get.get(`bubbleId:${id}:${h.bubbleId}`)?.value) ?? null);
    }
    return { composer: c, bubbles: list };
  });
  const messages = bubbles.map(bubbleMessage).filter(Boolean);
  const userDir = dirname(dirname(file));
  const firstUser = messages.find((m) => m.role === 'user');
  return {
    id, provider: CURSOR, file: ref, cwd: composerFolders(userDir).get(id) ?? null,
    title: composer.name?.trim() || (firstUser ? firstUser.text.replace(/\s+/g, ' ').slice(0, 80) : null),
    external: null,
    firstTs: messages[0]?.ts ?? iso(composer.createdAt), lastTs: messages.at(-1)?.ts ?? iso(composer.lastUpdatedAt),
    messages: messages.slice(Math.max(0, messages.length - maxMessages)),
  };
}
