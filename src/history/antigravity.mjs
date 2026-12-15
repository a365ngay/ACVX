import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

/*
 * Antigravity (Google): the desktop app keeps its chats in ~/.gemini/antigravity, the separately
 * installed IDE in ~/.gemini/antigravity-ide. Each chat is <data dir>/conversations/<id>.pb,
 * encrypted. Antigravity's own language server (running while the app or IDE is open, on
 * 127.0.0.1) hands a chat back decrypted through GetCascadeTrajectory, so that is how acm reads
 * it: never the key, never a write.
 *
 * Finding the server of a data dir: the app writes <data dir>/daemon/*.json ({ pid, httpPort,
 * csrfToken }); the IDE does not, so on Windows its process command line is read instead
 * (--csrf_token, --app_data_dir) and its loopback ports are tried.
 *
 * A ref is the .pb file itself; index key "antigravity:<id>".
 */

export const ANTIGRAVITY = 'antigravity';

/** The folder that holds the Antigravity data dirs (~/.gemini). Override with ACM_ANTIGRAVITY_HOME (tests). */
export function antigravityHome(env = process.env) {
  return resolve(env.ACM_ANTIGRAVITY_HOME || join(homedir(), '.gemini'));
}

/** The data dirs to read: the app's and the IDE's. */
export function antigravityDirs(env = process.env) {
  const home = antigravityHome(env);
  return ['antigravity', 'antigravity-ide'].map((d) => join(home, d));
}

export class OfflineError extends Error {
  constructor(message) {
    super(message);
    this.code = 'OFFLINE';
  }
}

const idOf = (ref) => basename(ref, '.pb');
const dataDirOf = (ref) => dirname(dirname(ref));

/** Every chat in these data dirs: [{ id, ref, size, mtime }]. The same id in two dirs: the newer copy. */
export function listAntigravity(dirs) {
  const byId = new Map();
  for (const dir of dirs) {
    const conv = join(dir, 'conversations');
    if (!existsSync(conv)) continue;
    for (const e of readdirSync(conv, { withFileTypes: true })) {
      if (!e.isFile() || !/^[\w-]+\.pb$/.test(e.name)) continue;
      const ref = join(conv, e.name);
      let st;
      try { st = statSync(ref); } catch { continue; }
      const item = { id: idOf(ref), ref, size: st.size, mtime: st.mtimeMs };
      const had = byId.get(item.id);
      if (!had || item.mtime > had.mtime) byId.set(item.id, item);
    }
  }
  return [...byId.values()];
}

export function antigravityStamp(ref) {
  const st = statSync(ref);
  return { stamp: `${st.size}:${st.mtimeMs}`, at: st.mtimeMs };
}

/* ---------------- finding a running server ---------------- */

const servers = new Map(); // data dir -> { port, token, at }
const offline = new Map(); // data dir -> when it was last found not running
const SERVER_TTL = 60_000;
const OFFLINE_TTL = 30_000; // a closed app is looked for again after this, not once per chat
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

function callServer({ port, token }, method, body, timeout = 20_000) {
  return new Promise((ok, fail) => {
    const req = http.request({
      host: '127.0.0.1', port, method: 'POST', timeout,
      path: `/exa.language_server_pb.LanguageServerService/${method}`,
      headers: { 'content-type': 'application/json', 'connect-protocol-version': '1', 'x-codeium-csrf-token': token },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode !== 200) return fail(Object.assign(new Error(`Antigravity ${method}: HTTP ${res.statusCode} ${text.slice(0, 200)}`), { status: res.statusCode }));
        try { ok(JSON.parse(text)); } catch (e) { fail(e); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('Antigravity server timed out')));
    req.on('error', fail);
    req.end(JSON.stringify(body));
  });
}

/** Servers the app announced in <data dir>/daemon/*.json, newest first, whose process still runs. */
function daemonServers(dir) {
  const d = join(dir, 'daemon');
  if (!existsSync(d)) return [];
  const out = [];
  for (const name of readdirSync(d)) {
    if (!name.endsWith('.json')) continue;
    try {
      const file = join(d, name);
      const j = JSON.parse(readFileSync(file, 'utf8'));
      if (!j.httpPort || !j.csrfToken || (j.pid && !alive(j.pid))) continue;
      out.push({ port: j.httpPort, token: j.csrfToken, at: statSync(file).mtimeMs });
    } catch { /* half-written or foreign: skip */ }
  }
  return out.sort((a, b) => b.at - a.at);
}

/** Windows: Antigravity language servers for this data dir, from their command line and loopback ports. */
function processServers(dir) {
  if (process.platform !== 'win32') return Promise.resolve([]);
  const want = resolve(dir).toLowerCase();
  const script = `$ErrorActionPreference='SilentlyContinue'
Get-CimInstance Win32_Process -Filter "Name LIKE 'language_server%'" | ForEach-Object {
  $ports = @(Get-NetTCPConnection -OwningProcess $_.ProcessId -State Listen | Where-Object LocalAddress -eq '127.0.0.1' | ForEach-Object LocalPort)
  [pscustomobject]@{ cmd = $_.CommandLine; ports = $ports }
} | ConvertTo-Json -Compress -Depth 3`;
  return new Promise((ok) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 15_000, maxBuffer: 1 << 20 }, (err, stdout) => {
      if (err || !stdout.trim()) return ok([]);
      let rows;
      try { rows = JSON.parse(stdout); } catch { return ok([]); }
      const out = [];
      for (const r of Array.isArray(rows) ? rows : [rows]) {
        const cmd = String(r?.cmd ?? '');
        const token = /--csrf_token[ =]([\w-]+)/.exec(cmd)?.[1];
        const appDir = /--app_data_dir[ =]("?)([^" ]+)\1/.exec(cmd)?.[2];
        if (!token || !appDir) continue;
        // a bare name lives in ~/.gemini; only the real home's servers match (never a test folder)
        const full = resolve(/[\\/]/.test(appDir) ? appDir : join(homedir(), '.gemini', appDir)).toLowerCase();
        if (full !== want) continue;
        for (const port of [].concat(r.ports ?? [])) out.push({ port: Number(port), token });
      }
      ok(out);
    });
  });
}

/** A server that answers for this data dir (plain-HTTP port), or throws OfflineError. */
async function serverFor(dir) {
  const cached = servers.get(dir);
  if (cached && Date.now() - cached.at < SERVER_TTL) return cached;
  if (Date.now() - (offline.get(dir) ?? 0) < OFFLINE_TTL) throw new OfflineError(`Antigravity is not running for ${dir}`);
  const candidates = [...daemonServers(dir), ...(await processServers(dir))];
  for (const c of candidates) {
    try {
      await callServer(c, 'GetAllCascadeTrajectories', {}, 3000); // cheap: proves port, protocol and token
      const s = { port: c.port, token: c.token, at: Date.now() };
      servers.set(dir, s);
      return s;
    } catch { /* the HTTPS port, or a stale entry: next */ }
  }
  servers.delete(dir);
  offline.set(dir, Date.now());
  throw new OfflineError(`Antigravity is not running for ${dir}`);
}

/* ---------------- reading a chat ---------------- */

/** Titles Antigravity's app keeps (conversation_summaries.db), when present. */
function summaryTitle(dir, id) {
  const file = join(dir, 'conversation_summaries.db');
  if (!existsSync(file)) return null;
  try {
    const db = new DatabaseSync(file, { readOnly: true, timeout: 2000 });
    try {
      const r = db.prepare('SELECT title, preview FROM conversation_summaries WHERE conversation_id = ?').get(id);
      return r?.title?.trim() || r?.preview?.trim() || null;
    } finally { db.close(); }
  } catch { return null; }
}

function uriToPath(uri) {
  if (!uri || !String(uri).startsWith('file:')) return null;
  try {
    const p = fileURLToPath(uri);
    return /^[a-z]:/.test(p) ? p[0].toUpperCase() + p.slice(1) : p;
  } catch { return null; }
}

const DONE = 'CORTEX_STEP_STATUS_DONE';

/**
 * Your messages (USER_INPUT) and what the agent told you: its replies (PLANNER_RESPONSE.response)
 * and its notifications (NOTIFY_USER). Reminders, thinking, tool calls and file views are left out,
 * and so is a reply still being written.
 */
export function messagesOfTrajectory(trajectory) {
  const out = [];
  for (const s of trajectory?.steps ?? []) {
    const ts = s.metadata?.createdAt ?? null;
    const type = String(s.type ?? '').replace('CORTEX_STEP_TYPE_', '');
    let role = null;
    let text = '';
    if (type === 'USER_INPUT') {
      role = 'user';
      text = (s.userInput?.items ?? []).map((i) => i.text ?? '').join('');
    } else if (type === 'PLANNER_RESPONSE' && s.status === DONE) {
      role = 'assistant';
      text = s.plannerResponse?.modifiedResponse || s.plannerResponse?.response || '';
    } else if (type === 'NOTIFY_USER' && s.status === DONE) {
      role = 'assistant';
      text = s.notifyUser?.notificationContent ?? '';
    }
    text = String(text).trim();
    if (role && text) out.push({ role, text, ts });
  }
  return out;
}

export async function readAntigravity(ref, { maxMessages = Infinity } = {}) {
  const id = idOf(ref);
  const dir = dataDirOf(ref);
  const server = await serverFor(dir);
  let res;
  try {
    res = await callServer(server, 'GetCascadeTrajectory', { cascadeId: id });
  } catch (error) {
    servers.delete(dir); // restarted on another port: find it again next time
    throw error;
  }
  const t = res.trajectory ?? {};
  const messages = messagesOfTrajectory(t);
  const ws = t.metadata?.workspaces?.[0];
  const firstUser = messages.find((m) => m.role === 'user');
  return {
    id, provider: ANTIGRAVITY, file: ref,
    cwd: uriToPath(ws?.workspaceFolderAbsoluteUri ?? ws?.gitRootAbsoluteUri),
    title: summaryTitle(dir, id) ?? (firstUser ? firstUser.text.replace(/\s+/g, ' ').slice(0, 80) : null),
    external: null,
    firstTs: messages[0]?.ts ?? t.metadata?.createdAt ?? null,
    lastTs: messages.at(-1)?.ts ?? null,
    messages: messages.slice(Math.max(0, messages.length - maxMessages)),
  };
}

/** Test hook: forget the servers found so far. */
export function forgetAntigravityServers() {
  servers.clear();
  offline.clear();
}
