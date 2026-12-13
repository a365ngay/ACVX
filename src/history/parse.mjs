import { createReadStream } from 'node:fs';
import { basename } from 'node:path';
import { createInterface } from 'node:readline';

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
  return String(text).replace(ACM_BROWSER_NOTE, '\n').replace(ACM_ASK_NOTE, '\n').replace(ACM_NEXT_NOTE, '\n').replace(ACM_UI_PREVIEW_NOTE, '\n').trim();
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

/** Session id from a transcript file name (Claude: <uuid>.jsonl, Codex: rollout-<ts>-<uuid>.jsonl). */
export function sessionIdFromFile(provider, file) {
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
export async function readTranscript(provider, file, { maxMessages = Infinity } = {}) {
  const parse = provider === 'claude' ? parseClaudeLine : parseCodexLine;
  const out = { id: sessionIdFromFile(provider, file), provider, file, cwd: null, title: null, firstTs: null, lastTs: null, messages: [], external: null };
  const rl = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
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
