/*
 * Codex asks you before it acts (its app server only; `codex exec` cannot ask). Off unless
 * providers.codex.askApproval is on. What it asks:
 *
 *   chat mode "ask"    'untrusted': each command it does not know as harmless, and each file change
 *   "edits" / none     'on-request': only what has to leave its sandbox; the rest runs inside it
 *   "plan" / "full"    never, as before
 *
 * A run of Codex that cannot ask although you chose "ask" is not started before you agree (sandboxInstead).
 * Everything here fails closed: a request that is not understood, belongs to another thread or turn,
 * comes twice, or that nobody answers, is refused.
 */
import { realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';

import { commandText, keepChanges } from './tool-output.mjs';

const ASK_DIFF = { file: 40_000, all: 100_000 }; // characters of a change shown before you allow it

/** The approval policy of a turn: it needs somebody to ask and a sandbox that lets it write. */
export function codexPolicy({ settings, approval }) {
  const wants = settings?.approvals;
  return ['untrusted', 'on-request'].includes(wants) && settings.sandbox === 'workspace-write' && typeof approval?.ask === 'function' ? wants : 'never';
}

const agreed = new WeakSet(); // the turns (their approval object) where you agreed

/** You chose to be asked first, and this run could only work without asking. */
export const mustAsk = ({ settings }) => settings?.approvals === 'untrusted' && settings.sandbox === 'workspace-write';

/** Asks whether this turn may run in the sandbox without asking. Nothing was sent to Codex yet. Resolves to true or why not. */
export async function sandboxInstead({ approval, signal, cwd }, why) {
  const text = `Codex không hỏi trước từng lệnh được ở lượt này (${why}).`;
  if (typeof approval?.ask !== 'function') return `${text} Chưa gửi gì cho Codex. Chọn chế độ quyền khác cho chat này rồi gửi lại.`;
  if (agreed.has(approval)) return true;
  const detail = `${text}\nCho phép thì riêng lượt này Codex tự chạy lệnh và sửa file mà không hỏi, chỉ ghi được trong thư mục dự án và thư mục tạm:\n${cwd}`;
  let allow = false;
  try { allow = (await approval.ask({ tool: 'codex-sandbox', detail, input: { cwd, why }, reason: null }, signal))?.allow === true; } catch { /* no */ }
  if (allow) agreed.add(approval);
  return allow || `${text} Bạn chưa đồng ý chạy không hỏi, nên chưa gửi gì cho Codex.`;
}

/** The path with its links followed, as far as it exists. */
function real(path) {
  let at = resolve(path);
  const rest = [];
  for (;;) {
    try { return join(realpathSync.native(at), ...rest); } catch { /* not there yet */ }
    const up = dirname(at);
    if (up === at) return resolve(path);
    rest.unshift(basename(at));
    at = up;
  }
}
function inside(cwd, path) {
  const rel = relative(real(cwd), real(resolve(cwd, path)));
  // Codex keeps these folders read-only even inside the project: what is in them can run commands later
  return rel !== '' && !/^\.\.([\\/]|$)/.test(rel) && !isAbsolute(rel) && !/(^|[\\/])(\.(git|codex|agents)[ .]*|[^\\/]*~\d+[^\\/]*)([\\/:]|$)/i.test(rel);
}

/* What a request may carry (Codex 0.177). With anything else in it the card says so: you allow what you see. */
const KNOWN = {
  'item/commandExecution/requestApproval': ['kind', 'threadId', 'turnId', 'itemId', 'startedAtMs', 'approvalId', 'environmentId', 'reason', 'networkApprovalContext', 'command', 'cwd', 'commandActions', 'additionalPermissions', 'proposedExecpolicyAmendment', 'proposedNetworkPolicyAmendments', 'availableDecisions'],
  'item/fileChange/requestApproval': ['threadId', 'turnId', 'itemId', 'startedAtMs', 'reason', 'grantRoot', 'availableDecisions'],
};

/** What is asked for on top of the command or the files, in words; null when nothing. */
function extras(method, p) {
  const out = [];
  const more = p.additionalPermissions;
  if (more) {
    const fs = more.fileSystem ?? {};
    if (more.network) out.push('quyền mạng');
    if (fs.write?.length) out.push(`ghi: ${fs.write.join(', ')}`);
    if (fs.read?.length) out.push(`đọc: ${fs.read.join(', ')}`);
    const rest = { ...more, network: undefined, fileSystem: fs.entries?.length ? { entries: fs.entries } : undefined };
    const left = JSON.stringify(rest);
    if (left !== '{}' || !out.length) out.push(left);
  }
  if (p.grantRoot) out.push(`ghi trong ${p.grantRoot}`);
  const unknown = Object.keys(p).filter((k) => p[k] != null && !KNOWN[method].includes(k));
  if (unknown.length) out.push(`mục ACVX chưa hiểu: ${unknown.join(', ')}`);
  return out.length ? `[Xin thêm ${out.join('; ')}]`.slice(0, 2000) : null;
}

/** The answers Codex takes to this request: { once, no }; null when it does not say it in a way acm knows. */
function offered(p) {
  const list = p.availableDecisions;
  if (list == null) return { once: true, no: 'decline' }; // an older Codex takes all of them
  if (!Array.isArray(list)) return null;
  const no = ['decline', 'cancel'].find((d) => list.includes(d));
  return no ? { once: list.includes('accept'), no } : null;
}

/**
 * What a request of Codex asks for, as acm's card shows it, or null when it is not one of these.
 * There is no "always allow" here: Codex may ask to run a command outside its sandbox in any mode, and
 * only its own words (`reason`) say so. `unsure`: it did not, but that does not prove it stays inside.
 */
export function describeRequest(method, p, { cwd, policy, edits }) {
  const extra = KNOWN[method] ? extras(method, p) : null;
  const reason = [extra, typeof p.reason === 'string' && p.reason.trim() ? p.reason.trim().slice(0, 1000) : null].filter(Boolean).join('\n') || null;
  if (method === 'item/commandExecution/requestApproval') {
    const net = p.networkApprovalContext;
    if (net) return { tool: 'shell', detail: `${net.protocol}://${net.host}`, input: { network: `${net.protocol}://${net.host}`, command: p.command ?? null }, reason, outside: true };
    if (typeof p.command !== 'string' || !p.command.trim()) return null;
    const detail = commandText(p.command);
    const elsewhere = typeof p.cwd === 'string' && resolve(p.cwd) !== resolve(cwd) ? p.cwd : null;
    const outside = policy !== 'untrusted' || Boolean(reason) || (p.kind ?? 'command') !== 'command';
    return { tool: 'shell', detail, input: { command: p.command, ...(elsewhere ? { cwd: elsewhere } : {}) }, reason, outside, unsure: !outside, where: elsewhere };
  }
  if (method === 'item/fileChange/requestApproval') {
    const changes = edits.get(p.itemId);
    if (!changes?.length || changes.length > 200) return null; // it must be possible to show which files
    const paths = changes.flatMap((c) => [c.path, c.kind?.move_path].filter(Boolean));
    const outside = policy !== 'untrusted' || Boolean(reason) || Boolean(p.grantRoot) || !paths.every((f) => inside(cwd, f));
    let left = ASK_DIFF.all;
    const files = keepChanges(changes, { diff: ASK_DIFF.file, files: 200 }).map((f) => {
      if (f.diff === undefined) return f;
      if (f.diff.length > left) { const { diff, ...rest } = f; return { ...rest, cut: true }; }
      left -= f.diff.length;
      return f;
    });
    return { tool: 'edit', detail: paths.join('\n'), input: { files }, files, reason, outside };
  }
  if (method === 'mcpServer/elicitation/request' && p.mode === 'form' && p._meta?.codex_approval_kind === 'mcp_tool_call' && typeof p.serverName === 'string' && typeof p._meta.tool_name === 'string') {
    const input = p._meta.tool_params && typeof p._meta.tool_params === 'object' ? p._meta.tool_params : {};
    return { tool: `mcp__${p.serverName}__${p._meta.tool_name}`, detail: JSON.stringify(input), input, reason: null, mcp: true };
  }
  return null;
}

/**
 * Answers the approval requests of one turn. `current()`: its { threadId, turnId }. `seen`: ids this
 * process used. `refused(text)`: something was refused without asking you.
 */
export function approvalDesk({ ask, cwd, policy, current, send, seen, refused }) {
  const waiting = new Map(); // request id -> AbortController
  const edits = new Map(); // item id -> the changes it will make
  let over = false;

  async function handle(msg) {
    const p = msg.params && typeof msg.params === 'object' ? msg.params : {};
    const key = JSON.stringify(msg.id);
    if (waiting.has(key)) return; // the same one again: it gets the one answer
    const refuse = (message) => send({ id: msg.id, error: { code: -32600, message } });
    if (seen.has(key)) { refuse('Duplicate request'); return; }
    seen.add(key);
    const { threadId, turnId } = current();
    if (over || policy === 'never') { refuse('No one to ask'); return; }
    if (!turnId || p.threadId !== threadId || p.turnId !== turnId) { refuse('Not the current turn'); return; }
    const what = describeRequest(msg.method, p, { cwd, policy, edits });
    const answers = offered(p);
    if (!what || !answers) { refuse('Unsupported client request'); return; }
    if (!answers.once) {
      // only "for the whole session" or a change of Codex's rules: more than acm lets one click give
      refused?.(`Đã từ chối một yêu cầu của Codex vì không cho phép riêng một lần được: ${what.detail.slice(0, 300)}`);
      send({ id: msg.id, result: { decision: answers.no } });
      return;
    }
    if (answers.no === 'cancel') what.ends = true; // Codex takes no other refusal of this one
    const stop = new AbortController();
    waiting.set(key, stop);
    let allow = false;
    try { allow = (await ask(what, stop.signal))?.allow === true; } catch { /* refused */ }
    if (waiting.get(key) !== stop) return; // Codex took the question back, or the turn is over
    waiting.delete(key);
    // one time only: never "for this session", nor a change of Codex's own rules
    send({ id: msg.id, result: what.mcp ? { action: allow ? 'accept' : 'decline', content: allow ? {} : null, _meta: null } : { decision: allow ? 'accept' : answers.no } });
  }

  return {
    handle,
    /** What the turn reports: the files a change is about, and questions that need no answer any more. */
    notice(method, p) {
      if (/^item\/(started|completed)$/.test(method) && p.item?.type === 'fileChange') {
        if (method === 'item/started') edits.set(p.item.id, p.item.changes); else edits.delete(p.item.id);
      } else if (method === 'item/fileChange/patchUpdated') edits.set(p.itemId, p.changes);
      else if (method === 'serverRequest/resolved') {
        const key = JSON.stringify(p.requestId);
        const stop = waiting.get(key);
        waiting.delete(key);
        stop?.abort();
      }
    },
    /** The turn is over: open questions close, nothing more is asked. */
    end() {
      over = true;
      const open = [...waiting.values()];
      waiting.clear();
      for (const stop of open) stop.abort();
    },
  };
}
