import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/*
 * ZCode (Z.ai's desktop agent app) keeps every chat in one SQLite database,
 * ~/.zcode/cli/db/db.sqlite: session (one row per chat), message (role + semantics as JSON)
 * and part (the pieces of a message: text, reasoning, tool calls...). acm only ever reads it,
 * read-only, while ZCode may be running and writing to it.
 *
 * The rest of the history code thinks in transcript files, so a ZCode session is addressed as
 * "<db path>#<session id>" (a ref). Index key: "zcode:<session id>".
 */

export const ZCODE = 'zcode';

/** The ZCode database. Override the ZCode home (the .zcode folder) with ACM_ZCODE_HOME (tests). */
export function zcodeDbPath(env = process.env) {
  return join(resolve(env.ACM_ZCODE_HOME || join(homedir(), '.zcode')), 'cli', 'db', 'db.sqlite');
}

export const zcodeRef = (dbPath, id) => `${dbPath}#${id}`;

/** { db, id } of a ref; id is null for the bare database path. */
export function splitZcodeRef(ref) {
  const at = String(ref).lastIndexOf('#');
  if (at === -1) return { db: String(ref), id: null };
  return { db: ref.slice(0, at), id: ref.slice(at + 1) || null };
}

/** The parts of ZCode's schema acm reads. Another layout (a future ZCode) is skipped, not misread. */
const NEEDED = {
  session: ['id', 'parent_id', 'directory', 'title', 'time_created', 'time_updated'],
  message: ['id', 'session_id', 'data', 'sequence', 'time_created', 'time_updated'],
  part: ['message_id', 'session_id', 'data', 'sequence', 'time_created'],
};

function openZcode(dbPath) {
  const db = new DatabaseSync(dbPath, { readOnly: true, timeout: 3000 });
  try {
    for (const [table, cols] of Object.entries(NEEDED)) {
      const have = new Set(db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => c.name));
      const missing = cols.filter((c) => !have.has(c));
      if (missing.length) throw new Error(`ZCode database has an unknown layout (${table}: ${missing.join(', ')})`);
    }
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}

function withZcode(dbPath, fn) {
  const db = openZcode(dbPath);
  try { return fn(db); } finally { db.close(); }
}

const iso = (ms) => (Number.isFinite(Number(ms)) && Number(ms) > 0 ? new Date(Number(ms)).toISOString() : null);
const parseJson = (s) => { try { return JSON.parse(s); } catch { return null; } };

// The last change to a session (an answer completing updates its message, not always the session)
// and its message count.
const STAMP = `MAX(COALESCE(s.time_updated, 0), COALESCE((SELECT MAX(m.time_updated) FROM message m WHERE m.session_id = s.id), 0)) AS updated,
  (SELECT COUNT(*) FROM message m WHERE m.session_id = s.id) AS count`;

/**
 * Top-level chats (subagent sessions have a parent) with what tells a change cheaply:
 * [{ id, cwd, title, updated (ms), count (messages) }].
 */
export function listZcodeSessions(dbPath) {
  if (!existsSync(dbPath)) return [];
  return withZcode(dbPath, (db) => db.prepare(`
    SELECT s.id, s.directory AS cwd, s.title, ${STAMP} FROM session s WHERE s.parent_id IS NULL`).all().map((r) => ({ ...r })));
}

/** "<updated>:<messages>" of one session, or null when it is gone. */
export function zcodeStamp(ref) {
  const { db: dbPath, id } = splitZcodeRef(ref);
  if (!id || !existsSync(dbPath)) return null;
  return withZcode(dbPath, (db) => {
    const r = db.prepare(`SELECT ${STAMP} FROM session s WHERE s.id = ?`).get(id);
    return r ? `${r.updated}:${r.count}` : null;
  });
}

export function zcodeSessionExists(ref) {
  try { return zcodeStamp(ref) != null; } catch { return false; }
}

/**
 * What you see in ZCode: your prompts and the agent's answers. Reminders the app adds for the
 * model (token budget, todo, environment...), compaction summaries, timeline events, reasoning
 * and tool calls are left out.
 */
function visibleMessage(data) {
  const sem = data?.semantics;
  if (data?.synthetic || data?.visibility === 'model-only') return false;
  if (sem && typeof sem === 'object') {
    if (sem.transcriptVisibility && sem.transcriptVisibility !== 'visible') return false;
    if (sem.kind && !['user_prompt', 'assistant_response'].includes(sem.kind)) return false;
  }
  return data?.role === 'user' || data?.role === 'assistant';
}

/** One ZCode session in the shape of readTranscript(): { id, provider, file, cwd, title, ... }. */
export function readZcodeSession(ref, { maxMessages = Infinity } = {}) {
  const { db: dbPath, id } = splitZcodeRef(ref);
  if (!id) throw new Error('ZCode session id missing');
  return withZcode(dbPath, (db) => {
    const s = db.prepare('SELECT id, directory, title FROM session WHERE id = ?').get(id);
    if (!s) throw new Error(`ZCode session not found: ${id}`);
    const rows = db.prepare(`SELECT m.id AS mid, m.data AS mdata, m.time_created AS mts, p.data AS pdata
      FROM message m LEFT JOIN part p ON p.message_id = m.id
      WHERE m.session_id = ? ORDER BY m.sequence, m.time_created, p.sequence, p.time_created`).all(id);
    const messages = [];
    const push = (m) => {
      if (m?.ok && m.texts.length) messages.push({ role: m.role, text: m.texts.join('\n\n'), ts: m.ts, done: m.done });
    };
    let cur = null;
    for (const r of rows) {
      if (!cur || cur.mid !== r.mid) {
        push(cur);
        const data = parseJson(r.mdata);
        cur = {
          mid: r.mid, ok: visibleMessage(data), role: data?.role, ts: iso(data?.time?.created ?? r.mts), texts: [],
          done: data?.role !== 'assistant' || data?.time?.completed != null || data?.finish != null || data?.error != null,
        };
      }
      if (!cur.ok || !r.pdata) continue;
      const part = parseJson(r.pdata);
      if (part?.type !== 'text' || part.synthetic || part.ignored) continue;
      const text = String(part.text ?? '').trim();
      if (text) cur.texts.push(text);
    }
    push(cur);
    // An answer ZCode is still writing grows in place: leave it out until it is complete, so a
    // mirror never keeps a half-written copy.
    while (messages.length && !messages.at(-1).done) messages.pop();
    for (const m of messages) delete m.done;
    let title = s.title?.trim() || null;
    if (!title) {
      const firstUser = messages.find((m) => m.role === 'user');
      if (firstUser) title = firstUser.text.replace(/\s+/g, ' ').slice(0, 80);
    }
    return {
      id: s.id, provider: ZCODE, file: ref, cwd: s.directory || null, title, external: null,
      firstTs: messages[0]?.ts ?? null, lastTs: messages.at(-1)?.ts ?? null,
      messages: messages.slice(Math.max(0, messages.length - maxMessages)),
    };
  });
}
