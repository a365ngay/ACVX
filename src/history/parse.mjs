import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, openSync, readSync, closeSync, existsSync, statSync } from 'node:fs';
import { pipeline } from 'node:stream';
import { createZstdDecompress } from 'node:zlib';
import { basename, dirname, join, isAbsolute } from 'node:path';
import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { EXTERNAL, isExternal } from './sources.mjs';
import { fileStampOf } from './stamp.mjs';

export const HISTORY_FILTER = fileURLToPath(new URL('../../native/history/target/release/acm-history' +
  (process.platform === 'win32' ? '.exe' : ''), import.meta.url));

const MAX_TEXT = 4000;

function clip(text) {
  const t = text.trim();
  return t.length > MAX_TEXT ? `${t.slice(0, MAX_TEXT)} …` : t;
}

function textOfClaudeContent(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter((c) => c?.type === 'text' && typeof c.text === 'string').map((c) => c.text).join('\n');
}

/** acm's own note appended to what it sends an agent (how to ask for a decision): not your words. */
const ACM_ASK_NOTE = /\s*\[acm\] Khi cần người dùng chọn hoặc quyết định[\s\S]*?bấm chọn\.\s*/;
const ACM_BROWSER_NOTE = /\s*\[acm\] Trình duyệt của chat này:[^\n]*/;
const ACM_NEXT_NOTE = /\s*\[acm\] Gợi ý bước tiếp:[^\n]*/;
const ACM_UI_PREVIEW_NOTE = /\s*\[acm\] (?:Xem trước trong chat:|Khi sửa giao diện và có thể mở bản đang chạy,)[^\n]*/;
export function stripAcmNotes(text) {
  return String(text).replace(ACM_BROWSER_NOTE, '\n').replace(ACM_ASK_NOTE, '\n').replace(ACM_NEXT_NOTE, '\n').replace(ACM_UI_PREVIEW_NOTE, '\n')
    .replace(/^\[acm\] (?:If you need the user to choose|Next message:|Preview in chat:|Token saver:|If blocked on a decision,|Otherwise optionally end|For visual changes capture|Danh sách bước:|For 3\+ step work,|As told before:|Android for this chat:|Bộ nhớ người dùng tự ghi)[^\n]*/gm, '')
    .replace(/^\[ACM\] Gợi ý cá nhân, chỉ dùng khi[^\n]*(?:\n- [^\n]*)*/gm, '').trim();
}

/** Wrapper messages the CLI injects that are noise when reading a conversation. */
function isNoiseUserText(text) {
  const t = text.trimStart();
  return t.startsWith('<environment_context>') || t.startsWith('<user_instructions>')
    || t.startsWith('<local-command-stdout>') || t.startsWith('<command-name>')
    || t.startsWith('<system-reminder>') || t.startsWith('# AGENTS.md instructions')
    || t.startsWith('Caveat: The messages below');
}

const CLAUDE_SKIP_PREFIX = ['{"type":"api-request', '{"type":"file-history', '{"type":"queue-operation', '{"type":"cost-state', '{"type":"atis'];

/**
 * Parse one Claude Code transcript line. Returns {kind:'msg', role, text, ts} | {kind:'meta', ...} | null.
 * Cheap string checks come first: big transcripts are mostly tool results and request blobs.
 */
export function parseClaudeLine(line) {
  if (CLAUDE_SKIP_PREFIX.some((p) => line.startsWith(p))) return null;
  const isMsg = line.includes('"type":"user"') || line.includes('"type":"assistant"');
  const isTitle = line.includes('"type":"custom-title"') || line.includes('"type":"summary"');
  if (!isMsg && !isTitle) return null;
  if (isMsg && line.includes('"tool_use_id"') && !line.includes('"type":"text"')) return null;
  let r;
  try { r = JSON.parse(line); } catch { return null; }
  if (r.type === 'custom-title' && r.customTitle) return { kind: 'meta', title: r.customTitle };
  if (r.type === 'summary' && r.summary) return { kind: 'meta', summary: r.summary };
  if ((r.type !== 'user' && r.type !== 'assistant') || r.isSidechain || r.isMeta) return null;
  const text = textOfClaudeContent(r.message?.content);
  const meta = { kind: 'meta', cwd: r.cwd, sessionId: r.sessionId, ts: r.timestamp };
  if (!text.trim() || (r.type === 'user' && isNoiseUserText(text))) return meta.cwd ? meta : null;
  return { kind: 'msg', role: r.type, text: clip(r.type === 'user' ? stripAcmNotes(text) : text), ts: r.timestamp, cwd: r.cwd, sessionId: r.sessionId };
}

/**
 * Codex can import another agent's conversation (e.g. a Claude Code session) into a new rollout:
 * the copied turns carry turn ids "external-import-turn-N", and the first one's started_at is the
 * original first prompt's time (seconds). Such a rollout is a copy, not a conversation of its own.
 */
function codexImportMark(line) {
  if (!line.includes('"turn_id":"external-import')) return null;
  let r;
  try { r = JSON.parse(line); } catch { return null; }
  const p = r.payload ?? {};
  if (p.type !== 'task_started' || !String(p.turn_id ?? '').startsWith('external-import')) return null;
  return { kind: 'meta', external: Number.isFinite(p.started_at) ? p.started_at : 0 };
}

export function parseCodexLine(line) {
  const mark = codexImportMark(line);
  if (mark) return mark;
  const isMeta = line.includes('"type":"session_meta"');
  const isMsg = line.includes('"type":"response_item"') && line.includes('"type":"message"');
  if (!isMeta && !isMsg) return null;
  let r;
  try { r = JSON.parse(line); } catch { return null; }
  const p = r.payload ?? {};
  if (r.type === 'session_meta') return { kind: 'meta', sessionId: p.id ?? p.session_id, cwd: p.cwd, ts: p.timestamp ?? r.timestamp };
  if (r.type !== 'response_item' || p.type !== 'message') return null;
  if (p.role !== 'user' && p.role !== 'assistant') return null;
  const text = (p.content ?? []).filter((c) => typeof c?.text === 'string').map((c) => c.text).join('\n');
  if (!text.trim() || (p.role === 'user' && isNoiseUserText(text))) return null;
  return { kind: 'msg', role: p.role, text: clip(p.role === 'user' ? stripAcmNotes(text) : text), ts: r.timestamp };
}

// Gemini names files with a shortened id. Only the header has the resumable id.
export function geminiSessionId(file) {
  let fd;
  try {
    fd = openSync(file, 'r');
    const buf = Buffer.alloc(8192);
    return buf.toString('utf8', 0, readSync(fd, buf)).match(/"sessionId"\s*:\s*"([\w-]+)"/)?.[1] ?? null;
  } catch { return null; }
  finally { if (fd !== undefined) closeSync(fd); }
}

async function readGemini(file, maxMessages) {
  const rows = new Map();
  let id, title, cwd = null;
  const put = m => {
    if (!m?.id) return;
    // Keep only visible text, never tool payloads, thoughts or inline media.
    const content = m.displayContent ?? m.content;
    const text = typeof content === 'string' ? content : Array.isArray(content) ? content.map(p => p?.text ?? '').join('') : '';
    rows.set(m.id, { type: m.type, timestamp: m.timestamp, content: text });
  };
  function apply(r) {
    if (typeof r.$rewindTo === 'string') {
      const keys = [...rows.keys()];
      for (const key of keys.slice(Math.max(0, keys.indexOf(r.$rewindTo)))) rows.delete(key);
    } else if (r.$patch) {
      const p = r.$patch;
      for (const patch of [p, ...(p.updates ?? [])]) {
        if (rows.has(patch.id) && patch.content != null) put({ ...rows.get(patch.id), id: patch.id, content: patch.content });
      }
      for (const key of p.removeIds ?? []) rows.delete(key);
      if (Array.isArray(p.orderIds)) {
        const sorted = new Map();
        for (const key of p.orderIds) if (rows.has(key)) sorted.set(key, rows.get(key));
        for (const [key, value] of rows) sorted.set(key, value);
        rows.clear();
        for (const [key, value] of sorted) rows.set(key, value);
      }
    } else if (r.id) put(r);
    else {
      const meta = r.$set ?? r;
      id = meta.sessionId ?? id;
      if (typeof meta.summary === 'string') title = meta.summary;
      if (Array.isArray(meta.messages)) {
        rows.clear();
        meta.messages.forEach(put);
      }
    }
  }
  if (file.endsWith('.json')) apply(JSON.parse(readFileSync(file, 'utf8')));
  else {
    const lines = createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity });
    for await (const line of lines) if (line.trim()) apply(JSON.parse(line));
  }
  if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) throw new Error('Invalid Gemini session id');
  try {
    const root = readFileSync(join(dirname(dirname(file)), '.project_root'), 'utf8').trim();
    if (isAbsolute(root)) cwd = root;
  } catch { /* older project directories may lack a marker */ }
  const messages = [];
  for (const m of rows.values()) {
    if (!['user', 'gemini'].includes(m.type)) continue;
    const text = clip(m.type === 'user' ? stripAcmNotes(m.content) : m.content);
    if (!text || (m.type === 'user' && (text.startsWith('<session_context>') || isNoiseUserText(text)))) continue;
    if (!title && m.type === 'user') title = text.replace(/\s+/g, ' ').slice(0, 80);
    messages.push({ role: m.type === 'user' ? 'user' : 'assistant', text, ts: m.timestamp ?? null });
  }
  return { id, provider: 'gemini', file, cwd, title: title ?? null, external: null,
    firstTs: messages[0]?.ts ?? null, lastTs: messages.at(-1)?.ts ?? null,
    messages: messages.slice(Math.max(0, messages.length - maxMessages)) };
}

export function sessionIdFromFile(provider, file) {
  if (isExternal(provider)) return EXTERNAL[provider].idOf(file);
  if (provider === 'gemini') return geminiSessionId(file);
  const name = basename(file, '.jsonl');
  if (provider === 'claude') return name;
  const m = name.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
  return m ? m[1] : name;
}

/**
 * Stream a transcript file into {id, cwd, title, firstTs, lastTs, messages[], external}.
 * external: for a Codex rollout imported from another agent, the original start time in seconds
 * (0 when unknown); null otherwise.
 */
export async function readTranscript(provider, file, { maxMessages = Infinity, native = process.env.ACM_NATIVE_HISTORY !== '0' } = {}) {
  if (provider === 'gemini') return readGemini(file, maxMessages);
  if (isExternal(provider)) {
    // another app's chat (ZCode, Antigravity, VS Code, Cursor): its own reader
    const t = await EXTERNAL[provider].read(file, { maxMessages });
    return { ...t, messages: t.messages.map((m) => ({ ...m, text: clip(m.text) })) };
  }
  if (native && (provider === 'claude' || provider === 'codex') &&
      existsSync(file) && statSync(file).size >= 16 * 1024 * 1024 && existsSync(HISTORY_FILTER)) {
    try {
      const child = spawn(HISTORY_FILTER, [provider, file], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      const done = new Promise((resolve) => {
        child.once('error', () => resolve(false));
        child.once('close', (code) => resolve(code === 0));
      });
      try {
        const result = await collectTranscript(provider, file, maxMessages, child.stdout);
        if (await done) return result;
      } finally {
        if (child.exitCode === null) child.kill();
      }
    } catch { /* Discard partial output and retry from the original file. */ }
  }
  return collectTranscript(provider, file, maxMessages, openTranscript(file));
}

async function collectTranscript(provider, file, maxMessages, input) {
  const parse = provider === 'claude' ? parseClaudeLine : parseCodexLine;
  const out = { id: sessionIdFromFile(provider, file), provider, file, cwd: null, title: null, firstTs: null, lastTs: null, messages: [], external: null };
  const rl = createInterface({ input, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line) continue;
    const item = parse(line);
    if (!item) continue;
    if (item.cwd && !out.cwd) out.cwd = item.cwd;
    if (item.title) out.title = item.title;
    if (item.external != null && out.external == null) out.external = item.external;
    if (item.summary && !out.title) out.title = item.summary;
    if (item.kind !== 'msg') continue;
    if (item.ts) {
      out.firstTs ??= item.ts;
      out.lastTs = item.ts;
    }
    out.messages.push({ role: item.role, text: item.text, ts: item.ts ?? null });
    if (out.messages.length > maxMessages) out.messages.shift();
  }
  if (!out.title) {
    const firstUser = out.messages.find((m) => m.role === 'user');
    if (firstUser) out.title = firstUser.text.replace(/\s+/g, ' ').slice(0, 80);
  }
  return out;
}

/**
 * Where a session file is now: Codex (0.180) packs old sessions, x.jsonl becomes x.jsonl.zst. Everywhere else
 * a session keeps its .jsonl name. null: neither is there.
 */
export function onDisk(file) {
  if (existsSync(file)) return file;
  return file.endsWith('.jsonl') && existsSync(`${file}.zst`) ? `${file}.zst` : null;
}

/** The text of a session file as a stream, packed or not. */
export function openTranscript(file) {
  const real = onDisk(file) ?? file;
  if (!real.endsWith('.zst')) return createReadStream(real, { encoding: 'utf8' });
  const text = createZstdDecompress();
  pipeline(createReadStream(real), text, () => {}); // a failure reaches the reader through `text`
  return text.setEncoding('utf8');
}

/** How messages are read here, as one number: another ACVX may read the same session as slightly other words. */
export const READS = createHash('sha256').update([MAX_TEXT, clip, textOfClaudeContent, ACM_ASK_NOTE, ACM_BROWSER_NOTE, ACM_NEXT_NOTE, ACM_UI_PREVIEW_NOTE, stripAcmNotes, isNoiseUserText, CLAUDE_SKIP_PREFIX, parseClaudeLine, parseCodexLine].join('\n')).digest('hex').slice(0, 8);

/** Whether a transcript can still be read (another app's chat: asked of its source). */
export function transcriptExists(provider, file) {
  if (!file) return false;
  return isExternal(provider) ? EXTERNAL[provider].exists(file) : onDisk(file) !== null;
}

/** What changes when a transcript gets new messages: of a file (stamp.mjs), or a source's own stamp. Throws when unreadable. */
export function transcriptStamp(provider, file) {
  if (isExternal(provider)) return EXTERNAL[provider].stamp(file);
  return fileStampOf(onDisk(file) ?? file);
}
