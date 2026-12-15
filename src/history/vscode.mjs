import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/*
 * VS Code chat (GitHub Copilot Chat and other chat agents) keeps each session as a file:
 *   <User>/workspaceStorage/<hash>/chatSessions/<session id>.json   (whole session)
 *   <User>/workspaceStorage/<hash>/chatSessions/<session id>.jsonl  (newer: an append-only log
 *     of operations: kind 0 = initial state, 1 = set a path, 2 = append to an array at a path
 *     (from index i), 3 = delete a path)
 *   <User>/globalStorage/emptyWindowChatSessions/...                (chats without a folder)
 * The workspace folder is in <hash>/workspace.json. acm only reads these files.
 *
 * A ref is the session file; index key "vscode:<session id>".
 */

export const VSCODE = 'vscode';

/** VS Code's User folder. Override with ACM_VSCODE_USER (tests). */
export function vscodeUserDir(env = process.env) {
  if (env.ACM_VSCODE_USER) return resolve(env.ACM_VSCODE_USER);
  if (process.platform === 'win32') return join(env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'Code', 'User');
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support', 'Code', 'User');
  return join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'Code', 'User');
}

const SESSION_FILE = /^[\w-]+\.jsonl?$/;
const idOf = (ref) => basename(ref).replace(/\.jsonl?$/, '');

/** The folders that hold session files. */
export function vscodeSessionDirs(userDir) {
  const dirs = [];
  const ws = join(userDir, 'workspaceStorage');
  if (existsSync(ws)) {
    for (const e of readdirSync(ws, { withFileTypes: true })) {
      const d = join(ws, e.name, 'chatSessions');
      if (e.isDirectory() && existsSync(d)) dirs.push(d);
    }
  }
  const empty = join(userDir, 'globalStorage', 'emptyWindowChatSessions');
  if (existsSync(empty)) dirs.push(empty);
  return dirs;
}

/** Every session file: [{ id, ref, size, mtime }]; one id twice (.json and .jsonl): the newer. */
export function listVscode(userDir) {
  const byId = new Map();
  for (const dir of vscodeSessionDirs(userDir)) {
    for (const name of readdirSync(dir)) {
      if (!SESSION_FILE.test(name)) continue;
      const ref = join(dir, name);
      let st;
      try { st = statSync(ref); } catch { continue; }
      if (!st.isFile()) continue;
      const item = { id: idOf(ref), ref, size: st.size, mtime: st.mtimeMs };
      const had = byId.get(item.id);
      if (!had || item.mtime > had.mtime) byId.set(item.id, item);
    }
  }
  return [...byId.values()];
}

export function vscodeStamp(ref) {
  const st = statSync(ref);
  return { stamp: `${st.size}:${st.mtimeMs}`, at: st.mtimeMs };
}

/** Rebuild a session from its .jsonl operation log. */
export function replayJsonl(text) {
  let state = null;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let op;
    try { op = JSON.parse(line); } catch { continue; } // a line still being written
    if (op.kind === 0) { state = op.v; continue; }
    if (!state || !Array.isArray(op.k) || !op.k.length) continue;
    let o = state;
    for (const key of op.k.slice(0, -1)) {
      if (o[key] == null || typeof o[key] !== 'object') o[key] = typeof key === 'number' ? [] : {};
      o = o[key];
    }
    const last = op.k.at(-1);
    if (op.kind === 1) o[last] = op.v;
    else if (op.kind === 2) {
      if (!Array.isArray(o[last])) o[last] = [];
      if (op.i != null) o[last].splice(op.i);
      if (Array.isArray(op.v)) o[last].push(...op.v);
    } else if (op.kind === 3) delete o[last];
  }
  return state;
}

function workspaceCwd(ref) {
  const file = join(dirname(dirname(ref)), 'workspace.json');
  if (!existsSync(file)) return null;
  try {
    const uri = JSON.parse(readFileSync(file, 'utf8')).folder;
    if (!uri?.startsWith('file:')) return null; // remote / virtual workspaces
    const p = fileURLToPath(uri);
    return /^[a-z]:/.test(p) ? p[0].toUpperCase() + p.slice(1) : p;
  } catch { return null; }
}

/** The answer's markdown: parts without a kind ({ value }) and markdownContent; not thinking, tools or progress. */
function responseText(parts) {
  let text = '';
  for (const p of parts ?? []) {
    if (!p || typeof p !== 'object') continue;
    if (p.kind == null && typeof p.value === 'string') text += p.value;
    else if (p.kind === 'markdownContent') text += p.content?.value ?? p.value ?? '';
  }
  return text.trim();
}

const iso = (ms) => (Number.isFinite(Number(ms)) && Number(ms) > 0 ? new Date(Number(ms)).toISOString() : null);

export function messagesOfSession(session) {
  const out = [];
  for (const r of session?.requests ?? []) {
    const ts = iso(r.timestamp);
    const asked = String(r.message?.text ?? '').trim();
    if (asked) out.push({ role: 'user', text: asked, ts });
    const answer = responseText(r.response);
    if (answer) out.push({ role: 'assistant', text: answer, ts: r.elapsedMs ? iso(Number(r.timestamp) + Number(r.elapsedMs)) : ts });
  }
  return out;
}

export function readVscode(ref, { maxMessages = Infinity } = {}) {
  const text = readFileSync(ref, 'utf8');
  const session = ref.endsWith('.jsonl') ? replayJsonl(text) : JSON.parse(text);
  if (!session) throw new Error('Empty VS Code chat session');
  const messages = messagesOfSession(session);
  const firstUser = messages.find((m) => m.role === 'user');
  return {
    id: idOf(ref), provider: VSCODE, file: ref, cwd: workspaceCwd(ref),
    title: session.customTitle?.trim() || (firstUser ? firstUser.text.replace(/\s+/g, ' ').slice(0, 80) : null),
    external: null,
    firstTs: messages[0]?.ts ?? iso(session.creationDate), lastTs: messages.at(-1)?.ts ?? null,
    messages: messages.slice(Math.max(0, messages.length - maxMessages)),
  };
}
