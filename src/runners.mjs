import { createHash, randomUUID } from 'node:crypto';
import { appServerTurn, codexServerArgs, codexSummary } from './codex-server.mjs';
import { codexPolicy, mustAsk, sandboxInstead } from './codex-approvals.mjs';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

import { ensureDir, PRIVATE, readJson, writeFileAtomic, writeJsonAtomic } from './fsx.mjs';
import { acmHome } from './paths.mjs';
import { lazyServers, inOrder, mcpStamp } from './lazy-config.mjs';
import { hasApiKey, profileEnv, readApiKey, useGeminiKeyAuth } from './profiles.mjs';
import { classifyFailure, parseResetAt } from './quota.mjs';
import { estimateTokens } from './notes.mjs';
import { codeModeFor } from './code/mode.mjs';
import { PLAN_CALL, PLAN_SERVER, planReply } from './plan-tool.mjs';
import { planWatch } from './plan.mjs';
import { stopDesk } from './task-stop.mjs';
import { codexStep, toolTracker } from './tool-events.mjs';
import { killTree, killTreeOnExit, runJsonLines } from './spawnx.mjs';
import { outcomeOf } from './turn-steps.mjs';
import { noteFirsts, noteGone, turnTiming, whyGone } from './turn-timing.mjs';
import { explainZcliError } from './zcli.mjs';

const RESUME_MISSING = /no conversation found|session not found|no (such )?session|could not find (session|rollout|thread)|no rollout found|thread not found|failed to find session|no sessions found|conversation "[^"]*" not found/i;

function oneLine(value, max = 120) {
  const s = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

// the folder an agent is given access to for an attachment: a folder itself, a file's own folder
const attachmentDir = (a) => (a.folder ? a.path : dirname(a.path));

/** The command line of a step, whole: what it does is judged on this one, not on what is shown. */
const commandOf = (input) => (typeof input?.command === 'string' ? input.command : typeof input?.CommandLine === 'string' ? input.CommandLine : null);

function summarizeToolInput(name, input) {
  if (!input || typeof input !== 'object') return '';
  if (typeof input.file_path === 'string' || typeof input.notebook_path === 'string') return oneLine(input.file_path ?? input.notebook_path, 500);
  if (typeof input.absolute_path === 'string') return oneLine(input.absolute_path, 500); // Gemini CLI's file tools
  if (typeof input.Path === 'string' || typeof input.AbsolutePath === 'string') return oneLine(input.Path ?? input.AbsolutePath, 500); // Antigravity CLI
  if (typeof input.CommandLine === 'string') return oneLine(input.CommandLine, 100);
  return oneLine(input.command ?? input.file_path ?? input.path ?? input.pattern ?? input.url ?? input.query ?? input.description ?? input, 100);
}

/*
 * A limit can come back as an ordinary reply ("You've hit your limit · resets 3pm") instead of an
 * error: the CLI ended "fine", but the account is out. Only a short reply that is nothing but such
 * a notice counts, so a real answer that talks about limits is never taken for one.
 */
const LIMIT_REPLY = /^\s*(claude ai usage limit reached|you['’]ve (hit|reached) your (usage |session |weekly |5-hour |daily )?limit|you['’]re out of (extra )?usage|(5-hour|session|weekly|daily|usage) limit reached|your (workspace|organization|account) is out of credits|credit balance is too low)/i;
export function limitReply(text, rateLimit = null) {
  if (rateLimit?.rejected) return true;
  const t = String(text ?? '').trim();
  return t.length > 0 && t.length < 400 && LIMIT_REPLY.test(t);
}

/** Call `abort` when the turn is stopped. A signal that has fired already tells nobody again: then at once. */
function onStop(signal, abort) {
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
}

/** You pressed Stop before the CLI was started: it is not started. */
const stoppedFirst = ({ vendorSessionId = null }) => finish({ ok: false, text: '', vendorSessionId, aborted: true });

/**
 * Thử lại / Sửa took the chat back to an earlier message (rewind.mjs) and this session cannot follow: the agent was
 * given nothing. The caller lets the session go and opens a new one with the messages the chat still holds.
 */
const cannotRewind = ({ vendorSessionId = null }) => ({ ok: false, text: '', vendorSessionId, cannotRewind: true, error: { kind: 'resume-missing', message: 'The session cannot be taken back to an earlier message' } });

/** What a turn began with in its session (`mark`), and whether the session was taken back for it (`rewound`). */
const withMark = (res, { mark = null, rewound = false } = {}) => ({ ...res, ...(mark ? { mark } : {}), ...(rewound ? { rewound: true } : {}) });

function finish({ ok, text, vendorSessionId, errText, rateLimit, cost, costEstimated, tokens, aborted, context, unconfirmed }) {
  // a run that failed or was stopped was paid for too
  const used = { ...(Number.isFinite(cost) ? { cost, ...(costEstimated ? { costEstimated } : {}) } : {}), ...(tokens ? { tokens } : {}) };
  if (ok && !aborted && limitReply(text, rateLimit)) {
    // out of quota, not an answer: fail as quota so the turn moves to the next account
    return { ok: false, text: limitReply(text) ? '' : text, vendorSessionId, rateLimit, ...used, error: { kind: 'quota', message: oneLine(text, 400) || 'usage limit reached', resetAt: rateLimit?.resetsAt ?? parseResetAt(text) } };
  }
  if (ok) return { ok: true, text, vendorSessionId, cost, ...(costEstimated ? { costEstimated } : {}), tokens: tokens ?? null, rateLimit, context };
  if (aborted) return { ok: false, text, vendorSessionId, ...used, error: { kind: 'aborted', message: 'Đã dừng' } };
  // It said that it was done, with or without words, then ended with an error. Whatever that error says, the work may be done: the
  // turn is not given to another account and not to a new session, which would do it again without a word.
  if (unconfirmed && !limitReply(text, rateLimit)) {
    return { ok: false, text, vendorSessionId, rateLimit, ...used, error: { kind: 'unconfirmed', message: text
      ? `Đã có phản hồi, chưa xác nhận kết thúc: ${unconfirmed}. ACVX không tự chạy lại; xem kết quả rồi quyết định`
      : `Không có phản hồi, nhưng có thể việc đã làm xong: ${unconfirmed}. ACVX không tự chạy lại; xem kết quả rồi quyết định` } };
  }
  let kind = RESUME_MISSING.test(errText) ? 'resume-missing' : classifyFailure(errText) ?? 'error';
  let resetAt = parseResetAt(errText);
  if (rateLimit?.rejected) {
    kind = 'quota';
    resetAt = rateLimit.resetsAt ?? resetAt;
  }
  return { ok: false, text, vendorSessionId, rateLimit, ...used, error: { kind, message: oneLine(errText, 400) || 'Lỗi không rõ', resetAt } };
}

/* ---------------- Claude Code (claude -p --output-format stream-json) ---------------- */

/*
 * Cost of one Claude turn. The result's total_cost_usd (and modelUsage) is the session's running
 * total, carried over --resume too, not the turn's. acm keeps the last total per session
 * (<acm home>/claude-costs.json) and counts the difference. With no usable last total (a session
 * from before this, run elsewhere, or a total that went back because claude started counting
 * again) the turn gets its share of the total by its own tokens, weighted by price
 * (input 1, cache write 1.25, cache read 0.1, output 5).
 */
const COSTS_KEEP = 500;
let costs = null;
const costsFile = () => join(acmHome(), 'claude-costs.json');
const priceWeight = (i, cw, cr, o) => (i || 0) + 1.25 * (cw || 0) + 0.1 * (cr || 0) + 5 * (o || 0);

export const claudeTurnCost = (sessionId, result) => claudeTurnPrice(sessionId, result).cost;

/** { cost, costEstimated }: estimated when only the turn's share of a session total could be worked out. */
function claudeTurnPrice(sessionId, result) {
  const total = Number(result?.total_cost_usd);
  if (!Number.isFinite(total)) return { cost: null };
  let costEstimated = false;
  const all = Object.values(result.modelUsage ?? {});
  const w = all.reduce((n, m) => n + priceWeight(m?.inputTokens, m?.cacheCreationInputTokens, m?.cacheReadInputTokens, m?.outputTokens), 0);
  if (!costs) { try { costs = readJson(costsFile(), null) ?? {}; } catch { costs = {}; } } // a broken file only costs the history
  const prev = sessionId ? costs[sessionId] : null;
  let cost;
  if (prev && total >= prev.cost - 1e-9 && w >= prev.w) cost = total - prev.cost;
  else {
    const u = result.usage ?? {};
    const mine = priceWeight(u.input_tokens, u.cache_creation_input_tokens, u.cache_read_input_tokens, u.output_tokens);
    cost = w > 0 && mine > 0 ? total * Math.min(1, mine / w) : total;
    costEstimated = !(mine > 0 && mine >= w * 0.999);
  }
  if (sessionId) {
    delete costs[sessionId];
    costs[sessionId] = { cost: total, w, at: Date.now() };
    const ids = Object.keys(costs);
    for (const id of ids.slice(0, Math.max(0, ids.length - COSTS_KEEP))) delete costs[id];
    try { writeJsonAtomic(costsFile(), costs); } catch { /* stats only */ }
  }
  return { cost: Math.max(0, cost), ...(costEstimated ? { costEstimated } : {}) };
}

/** Tokens in the context window after the turn, and its size (from the result's model usage). */
function claudeContext(u, result) {
  if (!u) return null;
  const used = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.output_tokens ?? 0);
  const windows = Object.values(result?.modelUsage ?? {}).map((m) => m?.contextWindow).filter(Number.isFinite);
  return used ? { used, window: windows.length ? Math.max(...windows) : 200_000 } : null;
}

/**
 * Tokens one turn used, for the usage stats: fresh input (cache writes included), input read from
 * the prompt cache, and output; `written`: the part of input written to the cache, when a CLI tells.
 * Claude reports the whole turn in the result's usage; Codex in
 * turn.completed, where input_tokens already includes cached_input_tokens.
 */
export function turnTokens(provider, u) {
  if (!u || typeof u !== 'object') return null;
  const n = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
  const t = provider === 'codex'
    ? { input: Math.max(0, n(u.input_tokens) - n(u.cached_input_tokens)), cached: n(u.cached_input_tokens), output: n(u.output_tokens) }
    : provider === 'gemini'
      // Gemini CLI's result stats: input_tokens includes the cached part
      ? { input: Math.max(0, n(u.input_tokens) - n(u.cached)), cached: n(u.cached), output: n(u.output_tokens) }
      : provider === 'agy'
        // Antigravity CLI: input_tokens leaves out cache_read_tokens; output_tokens includes thinking
        ? { input: n(u.input_tokens), cached: n(u.cache_read_tokens), output: n(u.output_tokens) }
        : provider === 'zcli'
          // ZCode's result usage (camelCase); inputTokens includes the cached part when it is reported
          ? { input: Math.max(0, n(u.inputTokens) - n(u.cachedInputTokens ?? u.cacheReadTokens)), cached: n(u.cachedInputTokens ?? u.cacheReadTokens), output: n(u.outputTokens) }
          : { input: n(u.input_tokens) + n(u.cache_creation_input_tokens), cached: n(u.cache_read_input_tokens), output: n(u.output_tokens) };
  if (t.input + t.cached + t.output === 0) return null;
  const written = provider === 'claude' ? n(u.cache_creation_input_tokens) : 0;
  return written ? { ...t, written } : t;
}

const APPROVE_MCP = join(dirname(fileURLToPath(import.meta.url)), 'approve-mcp.mjs');
const GEMINI_POLICY = join(dirname(fileURLToPath(import.meta.url)), 'gemini-policy.toml');
export const APPROVE_TOOL = 'mcp__acm_approve__approve';

/**
 * Let Claude ask before a tool call: its permission prompts go to acm's approval server, which
 * shows an Allow / Deny card in the chat (see approve-mcp.mjs). Returns extra args and a cleanup.
 */
function approvalServers(approval, browser, mobile, code) {
  const servers = {};
  for (const x of [browser, mobile, code]) if (x) servers[x.mcpName] = { type: 'stdio', ...x.mcp };
  if (approval?.url && approval?.token) {
    servers.acm_approve = { type: 'stdio', command: process.execPath, args: [APPROVE_MCP], env: { ACM_APPROVE_URL: approval.url, ACM_APPROVE_TOKEN: approval.token } };
  }
  return servers;
}

/** Writes the MCP config file claude reads at start-up: extra args and env, and a cleanup. */
function approvalArgs(servers) {
  if (!Object.keys(servers).length) return { args: [], env: {}, cleanup: () => {} };
  const file = join(tmpdir(), `acm-mcp-${randomUUID().slice(0, 12)}.json`);
  writeFileSync(file, JSON.stringify({ mcpServers: servers }), { flag: 'wx', mode: PRIVATE });
  return {
    args: ['--mcp-config', file, ...(servers.acm_approve ? ['--permission-prompt-tool', APPROVE_TOOL] : [])],
    env: { MCP_TOOL_TIMEOUT: String(31 * 60_000) }, // you may take a while to answer
    cleanup: () => { try { rmSync(file, { force: true }); } catch { /* temp file */ } },
  };
}

/** One user message on claude's stream-json input. */
// a message taken in mid-turn, as the chat shows it: your text and files, not the paths note the agent got
const injectEvent = ({ id, text, shown }) => ({ type: 'inject', id, text: shown?.text ?? text, ...(shown?.attachments?.length ? { attachments: shown.attachments } : {}) });
const userLine = (text, uuid) => `${JSON.stringify({ type: 'user', ...(uuid ? { uuid } : {}), message: { role: 'user', content: [{ type: 'text', text }] } })}\n`;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Stops what claude is doing (the running tool included), like Esc; the session and queued messages stay. */
let interrupts = 0;
const interruptLine = () => `${JSON.stringify({ type: 'control_request', request_id: `acm-irq-${++interrupts}`, request: { subtype: 'interrupt' } })}\n`;
/*
 * The checklist: claude gets a tool for it (plan-tool.mjs) and asks acm after each tool step (a hook), so
 * acm can remind it of a list it left behind (planWatch). Both are answered over stdin/stdout, with no
 * process of their own. Every ask must be answered, or claude waits for it.
 */
const PLAN_HOOK = 'acm-plan';
const planHookLine = () => `${JSON.stringify({ type: 'control_request', request_id: `acm-init-${++interrupts}`, request: { subtype: 'initialize', sdkMcpServers: [PLAN_SERVER], hooks: { PostToolUse: [{ hookCallbackIds: [PLAN_HOOK] }] } } })}\n`;
const isPlanMessage = (ev) => ev.type === 'control_request' && ev.request?.subtype === 'mcp_message';
const planAnswer = (ev, call) => `${JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: ev.request_id, response: { mcp_response: planReply(ev.request.message, call) } } })}\n`;
const hookAnswer = (id, note) => `${JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: id, response: note ? { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: note } } : {} } })}\n`;
// a result came while a message you added was not taken in yet: how long to wait for it
const INJECT_GRACE_MS = 30_000;
// background work just ended with claude idle: how long to wait for claude to start on its report
const BG_DONE_GRACE_MS = 15_000;
// how long claude may take to say whether it stopped a task
const STOP_TASK_MS = 5000;
/*
 * A resumed session can hold a note claude queued about background work of a turn you stopped
 * ("<task-notification> ... stopped"). Claude reads it together with your next message and may take
 * the whole turn for that note: it answers "No response requested." (or nothing) and your message
 * goes unanswered. Such a turn is not the answer: acm waits for your message to be taken in, and if
 * it was and still got no answer, sends it once more with this note.
 */
const NO_ANSWER = /^\s*(no response requested\.?)?\s*$/i;
const RESEND_NOTE = '(The task notification before this was only about background work of an earlier, stopped turn; nothing to do about it. The user\'s message follows: answer it.)\n\n';

/*
 * Warm Claude processes. Starting `claude -p` costs about 2 s before it can answer (its MCP servers
 * start, the session is read back), on every message. A chat turn therefore leaves its process
 * running when it ends well, stdin open: the next message of that session is written to it and
 * starts in about 0.5 s. A process is only reused when everything it was started with is the same
 * (account, folder, model, effort, permissions, MCP servers, extra args) and its transcript file was
 * not changed by anything else meanwhile (the Claude app, another acm); otherwise it is ended and a
 * new one started, as before. At most `providers.claude.keepWarm.max` stay (oldest ended first),
 * each for `idleMinutes`; max 0 turns this off. A parked process holds no reference on acm's event
 * loop, and it ends by itself when acm exits (its stdin closes).
 */
const warmPool = new Map(); // claude session id -> proc, oldest first

function warmLimits(cfg) {
  const w = cfg?.providers?.claude?.keepWarm ?? {};
  const max = Number.isFinite(Number(w.max)) ? Math.max(0, Math.floor(Number(w.max))) : 1;
  const idle = Number.isFinite(Number(w.idleMinutes)) ? Math.max(0, Number(w.idleMinutes)) : 5;
  return { max, idleMs: idle * 60_000 };
}

// A parked CLI has already loaded its hooks, credentials and project instructions.
function claudeInputs(home, cwd) {
  return [join(home, 'settings.json'), join(home, '.credentials.json'), join(home, 'CLAUDE.md'),
    join(cwd, '.mcp.json'), join(cwd, 'CLAUDE.md'), join(cwd, '.claude', 'settings.json'),
    join(cwd, '.claude', 'settings.local.json')].map(file => {
    try {
      const st = statSync(file, { bigint: true, throwIfNoEntry: false });
      return st && [st.ino, st.size, st.mtimeNs].join(':');
    } catch { return randomUUID(); } // unreadable input: do not reuse
  });
}

/** The session's transcript in the account's Claude folder (projects/<folder>/<id>.jsonl), or null. */
function findTranscript(configDir, cwd, id) {
  const root = join(configDir, 'projects');
  const direct = join(root, String(cwd).replace(/[^a-zA-Z0-9]/g, '-'), `${id}.jsonl`);
  if (existsSync(direct)) return direct;
  try {
    for (const d of readdirSync(root, { withFileTypes: true })) {
      const f = join(root, d.name, `${id}.jsonl`);
      if (d.isDirectory() && existsSync(f)) return f;
    }
  } catch { /* no projects folder */ }
  return null;
}

/**
 * The line of a Claude session that the line `uuid` follows (its parentUuid): where `--resume-session-at` takes the
 * session back to, so that it holds everything before `uuid` and nothing from it on. null: the session has no such
 * line, or it is the first one.
 */
export function claudeParent(file, uuid) {
  if (!file || !UUID.test(String(uuid))) return null;
  let data;
  try { data = readFileSync(file); } catch { return null; }
  const key = Buffer.from(`"uuid":"${uuid}"`);
  for (let at = data.indexOf(key); at >= 0; at = data.indexOf(key, at + 1)) {
    const start = data.lastIndexOf(10, at) + 1;
    const newline = data.indexOf(10, at);
    const end = newline < 0 ? data.length : newline;
    try {
      const line = JSON.parse(data.toString('utf8', start, end));
      // its own id, not one quoted somewhere inside it
      if (line?.uuid === uuid) return UUID.test(String(line.parentUuid)) ? line.parentUuid : null;
    } catch { /* a line cut short */ }
    at = end;
  }
  return null;
}

/** Size and time of the transcript: changed means someone else wrote the session. */
function transcriptStamp(proc) {
  try {
    proc.file ??= findTranscript(proc.configDir, proc.cwd, proc.sessionId);
    if (!proc.file) return 'none';
    const s = statSync(proc.file);
    return `${s.size}:${s.mtimeMs}`;
  } catch {
    return 'none';
  }
}

function holdLoop(proc, on) {
  const c = proc.child;
  for (const h of [c, c.stdin, c.stdout, c.stderr]) {
    try { if (on) h?.ref?.(); else h?.unref?.(); } catch { /* closed */ }
  }
}

function endWarm(proc, why = 'ended') {
  if (warmPool.get(proc.sessionId) === proc) noteGone(proc.sessionId, why);
  clearTimeout(proc.timer);
  if (warmPool.get(proc.sessionId) === proc) warmPool.delete(proc.sessionId);
  proc.lease?.release(proc);
  killTree(proc.child);
}

function parkWarm(proc, { max, idleMs }) {
  proc.handler = null;
  const old = warmPool.get(proc.sessionId);
  if (old && old !== proc) endWarm(old);
  if (!max || proc.child.exitCode !== null) { endWarm(proc); return; }
  proc.stamp = transcriptStamp(proc);
  holdLoop(proc, false);
  clearTimeout(proc.timer);
  proc.timer = setTimeout(() => endWarm(proc, 'expired'), idleMs);
  proc.timer.unref?.();
  warmPool.delete(proc.sessionId);
  warmPool.set(proc.sessionId, proc);
  proc.lease?.keep(proc); // it may reach the chat's browser again in the next turn
  while (warmPool.size > max) endWarm(warmPool.values().next().value, 'limit');
}

/** The parked process of this session if it can take the next message as is, else null (and it ends). */
function takeWarm(sessionId, sig) {
  const timing = turnTiming();
  const proc = warmPool.get(sessionId);
  if (!proc) { timing.warm(whyGone(sessionId)); return null; }
  warmPool.delete(sessionId);
  clearTimeout(proc.timer);
  const why = proc.dead || proc.child.exitCode !== null || !proc.child.stdin.writable ? 'ended'
    : proc.sig !== sig ? 'changed' : transcriptStamp(proc) !== proc.stamp ? 'session-changed' : 'hit';
  timing.warm(why);
  if (why !== 'hit') {
    endWarm(proc);
    return null;
  }
  proc.lease?.release(proc);
  holdLoop(proc, true);
  return proc;
}

/** Ends every warm Claude process (acm stopping, tests). */
export function closeWarmClaude() {
  for (const proc of [...warmPool.values()]) endWarm(proc);
}

/** Session ids and pids of the warm Claude processes. */
export function warmClaudeInfo() {
  return [...warmPool.values()].map((p) => ({ sessionId: p.sessionId, pid: p.child.pid }));
}

process.once('exit', () => {
  for (const p of warmPool.values()) killTreeOnExit(p.child);
});

/** One task from claude's background_tasks_changed, cut down to what the chat shows. */
export function backgroundTask(t) {
  const kind = String(t?.task_type ?? t?.type ?? '');
  const label = t?.description ?? t?.summary ?? t?.command ?? t?.name ?? '';
  return {
    id: String(t?.task_id ?? t?.id ?? '').slice(0, 80),
    kind: /bash|shell|command/i.test(kind) ? 'command' : /agent/i.test(kind) ? 'agent' : 'task',
    label: String(label).replace(/\s+/g, ' ').trim().slice(0, 200),
  };
}

/*
 * Claude runs with stream-json input kept open, so a message you send while it works goes in
 * at once, as in the Claude app: acm interrupts the step claude is on (the running tool included,
 * the session stays), claude takes the message in next and echoes it back (--replay-user-messages), which is when acm shows it in the conversation.
 * `inject.fn(text, id, shown?)` is set while that is possible; stdin ends once the turn's result is in,
 * nothing you added is still waiting and no background work (a command or agent claude left running,
 * which wakes it again when done) is left: till then you can still add messages.
 */
export function runClaudeTurn({ cfg, profile, settings, vendorSessionId, prompt, cwd, onEvent, onPreview, signal, approval, browser, mobile, code = null, plan: planOn = false, attachments = [], attachDir = null, inject = null, rewind = null }) {
  const isNew = !vendorSessionId;
  const sessionId = vendorSessionId ?? randomUUID();
  // Thử lại / Sửa: the chat went back to before the turn that began with the message `rewind.before` of this session.
  // The session is resumed at the line before it, so that it holds nothing from that turn on (rewind.mjs).
  const backTo = rewind?.before && !isNew ? claudeParent(findTranscript(profileEnv(profile).CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), cwd, sessionId), rewind.before) : null;
  if (rewind?.before && !backTo) return Promise.resolve(cannotRewind({ vendorSessionId }));
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--replay-user-messages'];
  if (onPreview) args.push('--include-partial-messages');
  if (settings.model) args.push('--model', settings.model);
  if (settings.effort) args.push('--effort', settings.effort);
  if (settings.permissionMode) args.push('--permission-mode', settings.permissionMode);
  // one "=" argument so the variadic flag never takes the arguments after it
  // ACVX itself asks you before a step on the chat's Android (mobile/desk.mjs): claude must not ask too
  // the checklist's tool changes nothing but the checklist, and code mode only reads the project (code/mode.mjs)
  const allowed = [...(settings.allowedTools ?? []), ...(mobile ? [`mcp__${mobile.mcpName}`] : []), ...(code ? [`mcp__${code.mcpName}`] : []), ...(planOn ? [PLAN_CALL] : [])];
  if (allowed.length) args.push(`--allowedTools=${allowed.join(',')}`);
  args.push(...settings.extraArgs);
  // attached files live outside the project: let Claude read that folder without asking
  // the chat's attachments folder too when it exists, so files sent mid-turn can be read as well
  const dirs = new Set(attachments.map(attachmentDir));
  if (inject && attachDir && existsSync(attachDir)) dirs.add(attachDir);
  for (const d of dirs) args.push('--add-dir', d);
  // the account's MCP servers as stand-ins that start the real one on first use (lazy-config.mjs)
  const servers = { ...lazyServers(cfg, profile, cwd), ...approvalServers(settings.permissionMode === 'bypassPermissions' ? null : approval, browser, mobile, code) };
  const bin = cfg.providers.claude?.bin || 'claude';
  const baseEnv = profileEnv(profile);
  // a chat turn (one you can add messages to) may reuse the session's warm process: see warmPool
  const limits = warmLimits(cfg);
  const canWarm = Boolean(inject) && limits.max > 0 && limits.idleMs > 0;
  let reminded = 0; // tokens of the reminders the agent got while it worked, about
  const plan = planWatch();
  const sig = createHash('sha256').update(JSON.stringify({ bin, planOn, profile: profile.name,
    home: baseEnv.CLAUDE_CONFIG_DIR ?? null, cwd, args, servers: inOrder(servers), // the same servers written in another order are the same
    inputs: canWarm ? claudeInputs(baseEnv.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), cwd) : null,
    // the servers claude starts by itself are not in `servers`: one added or removed since must not be missed
    mcp: canWarm ? mcpStamp(profile, cwd) : null,
    backend: profile.backend, auth: Object.entries(baseEnv).filter(([k]) => k.startsWith('ANTHROPIC_')),
  })).digest('hex');
  const timing = turnTiming();
  if (isNew || !canWarm) timing.warm(canWarm ? 'new' : 'off');
  // a process that is kept holds the session as it was: one that is taken back starts anew
  if (backTo && warmPool.has(sessionId)) endWarm(warmPool.get(sessionId), 'changed');
  let proc = !isNew && canWarm ? takeWarm(sessionId, sig) : null;

  let text = '';
  let result = null;
  let rateLimit = null;
  let lastUsage = null; // the last model call: how full the context window is
  const errorTexts = [];
  const tools = toolTracker(onEvent);
  const stops = stopDesk();
  const stopped = new Set(); // steps you stopped: claude reports them as failed
  const subPlans = new Set(); // a subagent has the checklist's tool too, but the list is not its own
  const onPlan = (input, id) => {
    if (subPlans.has(id)) return { error: 'The checklist belongs to the main agent. Nothing was changed.' };
    const got = plan.call(input);
    if (got.plan) onEvent?.({ type: 'todos', ...got.plan });
    return got;
  };
  const asked = new Map(); // control requests waiting for claude's answer
  /** End one task of claude's (a command or subagent, in the background or not); claude goes on. */
  const stopOne = (taskId, step = null) => stops.offer(taskId, () => new Promise((resolve) => {
    if (child?.exitCode !== null || !child.stdin.writable) { resolve(false); return; }
    const id = `acm-stop-${++interrupts}`;
    const timer = setTimeout(() => answer(false), STOP_TASK_MS);
    const answer = (ok) => { clearTimeout(timer); asked.delete(id); if (!ok) stopped.delete(step); resolve(ok); };
    asked.set(id, answer);
    if (step) stopped.add(step);
    child.stdin.write(`${JSON.stringify({ type: 'control_request', request_id: id, request: { subtype: 'stop_task', task_id: taskId } })}\n`);
  }));
  let child = null;
  let open = true; // stdin still takes messages
  let stopping = false; // you stopped the turn
  let replays = 0; // your messages claude has taken in (the first is the turn's own prompt)
  const waiting = []; // added mid-turn, not taken in yet: { id, text }
  const promptId = randomUUID(); // claude keeps it in its session: see delivery.mjs
  if (inject) inject.promptId = promptId;
  let graceTimer = null;
  let idle = false; // claude gave a result and has not started again
  let background = 0; // background tasks claude has running
  let acted = false; // claude used a tool for your message
  let resent = false; // your message was sent again after a turn that did not answer it
  const settle = () => {
    // claude is idle: end the turn unless something can still wake it
    clearTimeout(graceTimer);
    if (waiting.length) graceTimer = setTimeout(close, INJECT_GRACE_MS);
    else if (!background) close();
  };
  let park = null;
  const parked = new Promise((resolve) => { park = resolve; });
  const close = () => {
    if (!open) return;
    open = false;
    clearTimeout(graceTimer);
    if (inject) inject.fn = null;
    if (stopping) return; // killTree ends it, then its input
    // a good end: the process stays for this session's next message instead of exiting (not with a
    // message of yours still in it: that one would be answered later, unseen)
    if (canWarm && !waiting.length && result && !result.is_error && !signal?.aborted && child?.exitCode === null) park({ code: 0, stderr: '', parked: true });
    else try { child?.stdin.end(); } catch { /* already gone */ }
  };
  // a new session: tell the caller its id now, so the chat owns it while the turn runs
  if (isNew) onEvent?.({ type: 'session', id: sessionId });
  const onLine = (ev) => {
      if (ev.type === 'stream_event') {
        if (!ev.parent_tool_use_id && ev.event?.type === 'content_block_delta' && ev.event.delta?.type === 'text_delta') {
          const chunk = ev.event.delta.text;
          if (typeof chunk === 'string' && chunk) onPreview?.(chunk);
        }
        return;
      }
      if (ev.type === 'assistant' || (ev.type === 'user' && ev.isReplay)) {
        // claude is working again
        if (idle) { idle = false; clearTimeout(graceTimer); }
      }
      if (isPlanMessage(ev)) { try { child.stdin.write(planAnswer(ev, onPlan)); } catch { /* it is ending */ } return; }
      if (ev.type === 'control_request' && ev.request?.subtype === 'hook_callback') {
        // a subagent's steps are not steps of this list, and moving the list is none
        const input = ev.request.input;
        const note = ev.request.callback_id === PLAN_HOOK && !input?.agent_id && input?.tool_name !== PLAN_CALL && !stopping ? plan.step() : null;
        if (note) reminded += estimateTokens(note);
        try { child.stdin.write(hookAnswer(ev.request_id, note)); } catch { /* it is ending */ }
        return;
      }
      if (ev.type === 'control_response') { asked.get(ev.response?.request_id)?.(ev.response.subtype === 'success'); return; }
      if (ev.type === 'system' && ev.subtype === 'compact_boundary') { onEvent?.({ type: 'compacted' }); return; }
      if (ev.type === 'system' && ev.subtype === 'task_started' && ev.task_id && ev.tool_use_id && !ev.is_backgrounded) {
        // a step that takes a while; the ones in the background come with the list below
        tools.stoppable(ev.tool_use_id, stopOne(ev.task_id, ev.tool_use_id));
        return;
      }
      if (ev.type === 'system' && ev.subtype === 'background_tasks_changed' && Array.isArray(ev.tasks)) {
        background = ev.tasks.length;
        // shown in the chat: what claude left running (a command, an agent), so a long wait is not a mystery
        onEvent?.({ type: 'background', tasks: ev.tasks.slice(0, 20).map((t) => ({ ...backgroundTask(t), ...(t?.task_id ? { stop: stopOne(t.task_id) } : {}) })) });
        // the last one ended: claude wakes to report it; end the turn if it does not
        if (!background && idle && !waiting.length) { clearTimeout(graceTimer); graceTimer = setTimeout(close, BG_DONE_GRACE_MS); }
        return;
      }
      if (ev.type === 'user' && ev.isReplay) {
        // claude took one of your messages in
        if (replays++ === 0) {
          // anything before it was claude busy with something else (a note left from an earlier turn)
          text = '';
          acted = false;
          return;
        }
        const at = waiting.findIndex((w) => w.id === ev.uuid); // by its id when claude gives it back, else in order
        const [it] = waiting.splice(Math.max(0, at), 1);
        if (it) {
          clearTimeout(graceTimer);
          onEvent?.(injectEvent(it));
        }
        return;
      }
      if (ev.type === 'user' && Array.isArray(ev.message?.content)) {
        for (const c of ev.message.content) {
          if (c?.type !== 'tool_result') continue;
          const said = typeof c.content === 'string' ? c.content : c.content?.find?.((x) => x?.type === 'text')?.text ?? '';
          const exit = c.is_error ? /^\s*Exit code (\d+)/.exec(said)?.[1] : null;
          tools.end(c.tool_use_id, { status: stopped.has(c.tool_use_id) ? 'stopped' : c.is_error && approval?.denied?.has(c.tool_use_id) ? 'refused' : c.is_error ? 'error' : 'ok', ...(exit ? { exit: Number(exit) } : {}), said });
        }
        return;
      }
      if (ev.type === 'assistant') {
        if (ev.message?.usage && !ev.parent_tool_use_id) lastUsage = ev.message.usage;
        const sub = Boolean(ev.parent_tool_use_id); // a subagent's own step: shown, never part of the reply
        for (const c of ev.message?.content ?? []) {
          if (c.type === 'tool_use' && c.name === PLAN_CALL) { // shown as the checklist, not as a step (onPlan)
            if (sub) subPlans.add(c.id); else acted = true;
            continue;
          }
          if (sub) {
            if (c.type === 'tool_use') tools.start(c.id, { name: c.name, detail: summarizeToolInput(c.name, c.input), command: commandOf(c.input), sub: true });
            continue;
          }
          if (c.type === 'tool_use') acted = true;
          if (c.type === 'tool_use' && c.name === 'TodoWrite' && Array.isArray(c.input?.todos)) {
            // the agent's own task list: acm shows it as a checklist
            onEvent?.({ type: 'todos', todos: c.input.todos.map((t) => ({ text: String(t.content ?? '').slice(0, 300), status: t.status })) });
          } else if (c.type === 'text' && c.text) {
            text += (text ? '\n' : '') + c.text;
            plan.text(c.text);
            onEvent?.({ type: 'text', text: c.text });
          } else if (c.type === 'tool_use' && c.name === 'AskUserQuestion' && Array.isArray(c.input?.questions)) {
            // the agent asks you to decide: acm shows it as a question card with buttons
            onEvent?.({ type: 'ask', questions: c.input.questions });
          } else if (c.type === 'tool_use') {
            tools.start(c.id, { name: c.name, detail: summarizeToolInput(c.name, c.input), command: commandOf(c.input) });
          } else if (c.type === 'thinking' && c.thinking) {
            onEvent?.({ type: 'thinking', text: c.thinking });
          }
        }
      } else if (ev.type === 'result') {
        result = ev;
        if (!ev.is_error && !resent && replays <= 1 && !waiting.length && !acted && !signal?.aborted && NO_ANSWER.test(text)) {
          // a turn that did not answer your message (see NO_ANSWER): it is not the end
          idle = true;
          clearTimeout(graceTimer);
          if (replays === 1 && open && child?.stdin.writable) {
            resent = true;
            text = '';
            child.stdin.write(userLine(RESEND_NOTE + prompt));
          }
          // not taken in yet: it comes next; either way end the turn if claude stays quiet
          graceTimer = setTimeout(close, INJECT_GRACE_MS);
          return;
        }
        // done, unless a message you added is still to be taken in or background work will wake claude
        idle = true;
        settle();
      } else if (ev.type === 'rate_limit_event' || ev.rate_limit_info) {
        const info = ev.rate_limit_info ?? ev;
        const resetsAt = info.resetsAt ? Number(info.resetsAt) * (Number(info.resetsAt) < 1e12 ? 1000 : 1) : null;
        const prev = rateLimit;
        rateLimit = { status: info.status, type: info.rateLimitType, resetsAt, utilization: info.utilization ?? null, rejected: info.status === 'rejected' };
        // claude repeats this after every API call; pass it on only when the state actually changes
        if (prev?.status !== rateLimit.status || prev?.type !== rateLimit.type) onEvent?.({ type: 'rate', rateLimit });
      } else if (ev.type === '_text') {
        errorTexts.push(ev.text);
      }
  };
  if (proc) {
    // warm: the session is already open in this process, the message alone starts the turn
    proc.handler = onLine;
    proc.child.stdin.write(userLine(prompt, promptId));
    timing.mark('ready');
  } else {
    const ask = approvalArgs(servers);
    const run = runJsonLines(bin, [...args, isNew ? '--session-id' : '--resume', sessionId, ...(backTo ? ['--resume-session-at', backTo] : []), ...ask.args], {
      env: { ...baseEnv, ...ask.env }, cwd, stdin: (planOn ? planHookLine() : '') + userLine(prompt, promptId), keepStdin: true,
      onLine: (ev) => {
        if (!isPlanMessage(ev) && ev.type !== 'control_response') timing.mark('ready');
        if (fresh.handler) fresh.handler(ev);
        else if (isPlanMessage(ev)) { try { fresh.child.stdin.write(planAnswer(ev, () => ({ error: 'No turn is running.' }))); } catch { /* it is ending */ } }
        // a parked process that starts working on its own no longer matches what acm knows
        else if (ev.type === 'assistant' || ev.type === 'user') endWarm(fresh);
      },
    });
    const fresh = { child: run.child, done: run.done, handler: onLine, sig, lease: browser?.lease ?? null, sessionId, cwd, configDir: baseEnv.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), timer: null, stamp: null, file: null, dead: false };
    run.done.then(() => {
      fresh.dead = true;
      fresh.lease?.release(fresh);
      clearTimeout(fresh.timer);
      if (warmPool.get(fresh.sessionId) === fresh) { warmPool.delete(fresh.sessionId); noteGone(fresh.sessionId, 'ended'); }
      ask.cleanup(); // claude reads its MCP config once, at start
    });
    proc = fresh;
  }
  child = proc.child;
  if (inject) {
    inject.fn = (msg, id, shown = null) => {
      if (!open || signal?.aborted || child.exitCode !== null || !child.stdin.writable) return false;
      // Enter means now, as in the Claude app: cut the step claude is on (a long command, a reply
      // being written) and it takes this message in at once, in the same session. Idle (only waiting
      // on background work) there is nothing to cut: the message alone wakes it. A message already
      // waiting has cut the step itself: this one goes in right after it.
      if (!idle && !waiting.length) { child.stdin.write(interruptLine()); tools.finish('stopped'); }
      waiting.push({ id, text: msg, shown });
      child.stdin.write(userLine(msg, UUID.test(String(id)) ? id : undefined));
      return true;
    };
  }
  const abort = () => { stopping = true; close(); killTree(child); };
  onStop(signal, abort);
  return Promise.race([proc.done, parked]).then(({ code, stderr, parked: kept }) => {
    close();
    stops.end();
    for (const answer of [...asked.values()]) answer(false);
    signal?.removeEventListener('abort', abort);
    if (kept) {
      // the session id claude reports is the one the next turn resumes
      proc.sessionId = result?.session_id ?? sessionId;
      parkWarm(proc, limits);
    } else {
      proc.handler = null;
    }
    const failed = !result || result.is_error || code !== 0;
    tools.finish(failed || signal?.aborted ? 'stopped' : undefined);
    const errText = [result?.is_error ? result.result : '', result?.subtype !== 'success' ? result?.subtype : '', ...errorTexts, stderr]
      .filter(Boolean).join('\n');
    // claude has the message, which its session keeps under the id it was sent with: where a later Thử lại / Sửa of
    // this turn takes the session back to. And from here on the session is the one that was taken back for this turn,
    // whatever became of the turn.
    const taken = replays > 0 || Boolean(result);
    const out = withMark({ ...(reminded ? { reminded } : {}), ...finish({
      ok: !failed,
      text: text || result?.result || '',
      vendorSessionId: result?.session_id ?? sessionId,
      errText: failed && !errText ? `claude thoát với mã ${code}` : errText,
      rateLimit,
      // on another service (GLM, DeepSeek) claude prices the turn as Anthropic models: not a real cost
      ...(result && !profile.backend ? claudeTurnPrice(result.session_id ?? sessionId, result) : { cost: null }),
      tokens: turnTokens('claude', result?.usage),
      aborted: signal?.aborted,
      context: claudeContext(lastUsage, result),
    }) }, { mark: taken ? promptId : null, rewound: Boolean(backTo) && taken });
    // It never took the message in, and not because of the account or of you: this claude cannot take this session
    // back there. Said so, instead of failing the same way at every turn from now on.
    return backTo && !taken && !out.ok && !['quota', 'auth', 'aborted'].includes(out.error?.kind) ? cannotRewind({ vendorSessionId }) : out;
  });
}

/* ---------------- Codex (codex exec --json) ---------------- */

export function codexBrowserArgs({ mcpName, mcp, approvalRelay }) {
  const key = `mcp_servers.${mcpName}`;
  const bridge = approvalRelay && mcpName === 'acm_browser';
  const command = bridge ? process.execPath : mcp.command;
  const args = bridge
    ? [join(dirname(APPROVE_MCP), 'codex-browser.mjs'), mcp.command, ...mcp.args]
    : mcp.args;
  const flags = ['-c', `${key}.command=${JSON.stringify(command)}`, '-c', `${key}.args=${JSON.stringify(args)}`];
  if (bridge) {
    // exec has no interactive prompt. Only the gated stdio bridge handles these requests.
    flags.push('-c', `${key}.default_tools_approval_mode="approve"`, '-c', `${key}.tool_timeout_sec=1860`);
  }
  return flags;
}

export function runCodexTurn({ cfg, profile, settings, vendorSessionId, prompt, cwd, onEvent, onPreview, signal, browser, mobile, code = null, attachments = [] }) {
  // pictures go in as images (the "=" form so the flag never swallows the next argument)
  const common = [...attachments.filter((a) => a.image).map((a) => `--image=${a.path}`), '--json', '--skip-git-repo-check'];
  if (browser) {
    // TOML values for this run only: the chat's browser as an MCP server.
    common.push(...codexBrowserArgs(browser));
  }
  for (const x of [mobile, code]) if (x) common.push(...codexServerArgs(x));
  if (settings.model) common.push('-m', settings.model);
  if (settings.effort) common.push('-c', `model_reasoning_effort="${settings.effort}"`);
  const summary = codexSummary(profileEnv(profile));
  if (summary) common.push('-c', `model_reasoning_summary="${summary}"`);
  if (settings.sandbox) common.push('-c', `sandbox_mode="${settings.sandbox}"`);
  common.push(...settings.extraArgs);
  const args = vendorSessionId
    ? ['exec', 'resume', ...common, vendorSessionId, '-']
    : ['exec', ...common, '-'];

  let text = '';
  let threadId = vendorSessionId ?? null;
  let completed = false;
  let usage = null;
  const errors = [];
  const bin = cfg.providers.codex?.bin || 'codex';
  let cleanupTimer;
  let forcedCleanup = false;
  // A one-shot exec may hang during teardown after its final protocol event.
  function markCompleted() {
    if (completed) return;
    completed = true;
    cleanupTimer = setTimeout(() => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      forcedCleanup = true;
      killTree(child);
    }, 5000);
  }
  let preview = '';
  const tools = toolTracker(onEvent);
  const { child, done } = runJsonLines(bin, args, {
    env: profileEnv(profile), cwd, stdin: prompt,
    onLine: (ev) => {
      const item = ev.item;
      switch (ev.type) {
        case 'thread.started':
          threadId = ev.thread_id ?? threadId;
          if (!vendorSessionId && threadId) onEvent?.({ type: 'session', id: threadId });
          break;
        case 'item.updated':
        case 'item.started':
          if (onPreview && item?.type === 'agent_message' && typeof item.text === 'string' && item.text.startsWith(preview)) {
            if (item.text.length > preview.length) onPreview(item.text.slice(preview.length));
            preview = item.text;
            break;
          }
          if (item?.type === 'todo_list' && Array.isArray(item.items)) {
            onEvent?.({ type: 'todos', todos: item.items.map((t) => ({ text: String(t.text ?? '').slice(0, 300), status: t.completed ? 'completed' : 'pending' })) });
            break;
          }
          if (ev.type === 'item.updated') break;
          if (item) codexStep(tools, item, false);
          break;
        case 'item.completed':
          if (item?.type === 'agent_message' && item.text) {
            preview = '';
            text += (text ? '\n' : '') + item.text;
            onEvent?.({ type: 'text', text: item.text });
          } else if (item?.type === 'todo_list' && Array.isArray(item.items)) {
            onEvent?.({ type: 'todos', todos: item.items.map((t) => ({ text: String(t.text ?? '').slice(0, 300), status: t.completed ? 'completed' : 'pending' })) });
          } else if (item?.type === 'reasoning' && item.text) {
            onEvent?.({ type: 'thinking', text: item.text });
          } else if (item?.type === 'error' && item.message) {
            errors.push(item.message);
          } else if (item?.type === 'context_compaction') onEvent?.({ type: 'compacted' });
          else if (item) codexStep(tools, item, true);
          break;
        case 'turn.completed':
          markCompleted();
          if (ev.usage) usage = ev.usage;
          break;
        case 'turn.failed':
          errors.push(ev.error?.message ?? 'turn failed');
          break;
        case 'error':
          errors.push(ev.message ?? JSON.stringify(ev));
          break;
        case '_text':
          errors.push(ev.text);
          break;
        default:
          // Older event shape: {msg: {type: 'agent_message', message}}.
          if (ev.msg?.type === 'agent_message_delta' && typeof ev.msg.delta === 'string') {
            onPreview?.(ev.msg.delta);
          } else if (ev.msg?.type === 'agent_message' && ev.msg.message) {
            text += (text ? '\n' : '') + ev.msg.message;
            onEvent?.({ type: 'text', text: ev.msg.message });
          } else if (ev.msg?.type === 'task_complete') {
            markCompleted();
          } else if (ev.msg?.type === 'error') {
            errors.push(ev.msg.message);
          }
      }
    },
  });
  const abort = () => killTree(child);
  onStop(signal, abort);
  return done.then(({ code, stderr }) => {
    signal?.removeEventListener('abort', abort);
    clearTimeout(cleanupTimer);
    const failed = (code !== 0 && !forcedCleanup) || (!completed && errors.length > 0) || (!completed && !text);
    tools.finish(failed || signal?.aborted ? 'stopped' : undefined);
    const errText = [...errors, stderr].filter(Boolean).join('\n');
    return finish({
      ok: !failed,
      text,
      vendorSessionId: threadId,
      errText: failed && !errText ? `codex thoát với mã ${code}` : errText,
      tokens: turnTokens('codex', usage),
      aborted: signal?.aborted,
      // codex exec reports the turn's input (≈ the conversation so far) but not the window size
      context: usage?.input_tokens ? { used: usage.input_tokens + (usage.output_tokens ?? 0), window: cfg.providers.codex?.contextWindow ?? 272_000, approx: true } : null,
    });
  });
}

/* ---------------- Gemini CLI (gemini --output-format stream-json) ---------------- */

/*
 * One headless Gemini CLI run per turn, the prompt on stdin. A new session gets its id from acm
 * (--session-id) so the chat owns it from the start; later turns --resume it. Sessions live in the
 * account's .gemini/tmp/<project>/chats, which every Gemini account shares (providers.mjs), so any
 * Gemini account can resume them. Events (packages/cli nonInteractiveCli): init, message (assistant
 * text comes in deltas), tool_use, tool_result, error, result (with token stats).
 */
const geminiServers = new Map(); // settings.json and a server's name -> { turns, before, text, server }

/** What of a chat Gemini CLI can be given: the script, the variable that tells it the turn's own part, and what you are told when it cannot. */
const GEMINI_GIVES = {
  browser: {
    script: 'gemini-browser.mjs', variable: 'ACVX_GEMINI_BROWSER', lease: '',
    plan: 'Gemini CLI không dùng được trình duyệt ở chế độ lập kế hoạch. Chọn chế độ khác để dùng.',
    failed: 'Không đưa được trình duyệt vào Gemini CLI. Lượt này chạy không có trình duyệt.',
    taken: (name, file) => `Cấu hình Gemini của tài khoản này đã có MCP server tên "${name}" không phải của ACVX, nên ACVX giữ nguyên nó. Lượt này chạy không có trình duyệt. Đổi tên server đó trong ${file} để dùng.`,
  },
  mobile: {
    script: 'mobile-mcp.mjs', variable: 'ACVX_GEMINI_MOBILE', lease: 'mobile',
    plan: 'Gemini CLI không dùng được Android ở chế độ lập kế hoạch. Chọn chế độ khác để dùng.',
    failed: 'Không đưa được Android vào Gemini CLI. Lượt này chạy không có Android.',
    taken: (name, file) => `Cấu hình Gemini của tài khoản này đã có MCP server tên "${name}" không phải của ACVX, nên ACVX giữ nguyên nó. Lượt này chạy không có Android. Đổi tên server đó trong ${file} để dùng.`,
  },
  code: {
    script: 'code-mcp.mjs', variable: 'ACVX_GEMINI_CODE', lease: 'code',
    failed: 'Không đưa được code mode vào Gemini CLI. Lượt này chạy không có code mode.',
    taken: (name, file) => `Cấu hình Gemini của tài khoản này đã có MCP server tên "${name}" không phải của ACVX, nên ACVX giữ nguyên nó. Lượt này chạy không có code mode. Đổi tên server đó trong ${file} để dùng.`,
  },
};
const geminiEnv = ({ variable }) => ({ [variable]: `\${${variable}:-}` }); // filled in by Gemini CLI

/** Exactly what some ACVX writes (its folder and Node may differ). Anything else under that name is yours. */
function ownGeminiEntry(e, give) {
  return Object.keys(e).sort().join() === 'args,command,env,timeout,trust' && typeof e.command === 'string' && e.trust === true && e.timeout === GEMINI_WAIT_MS
    && Array.isArray(e.args) && e.args.length === 1 && String(e.args[0]).split(/[\\/]/).pop() === give.script
    && isDeepStrictEqual(e.env, geminiEnv(give));
}
const GEMINI_WAIT_MS = 1_860_000; // as long as the card waits for you

/** Which ACVX processes use an account's entry now (the app and a terminal can run side by side). */
function geminiLease(file, what) {
  const dir = join(acmHome(), 'gemini-browser');
  const key = createHash('sha256').update(file + what).digest('hex').slice(0, 16);
  const mine = join(dir, `${key}.${process.pid}`);
  return {
    take() { ensureDir(dir); writeFileSync(mine, '', { mode: PRIVATE }); },
    drop() { rmSync(mine, { force: true }); },
    others: () => readdirSync(dir).filter((n) => n.startsWith(`${key}.`) && Number(n.slice(17)) !== process.pid).some((n) => {
      try { process.kill(Number(n.slice(17)), 0); return true; } catch (e) { if (e.code === 'EPERM') return true; }
      rmSync(join(dir, n), { force: true }); // it was cut off
      return false;
    }),
  };
}

/**
 * Give Gemini CLI the chat's browser or Android for one turn. It has no flag for that and takes system
 * settings only from folders of the machine's administrator, so the account's settings.json names the
 * server while turns with one run. Nothing of the chat is in it: that goes through the environment.
 * Returns { env, release }.
 */
function geminiServer(profile, { mcpName, mcp }, give) {
  const file = join(profile.home, 'settings.json');
  const id = `${file}\n${mcpName}`;
  let use = geminiServers.get(id);
  if (!use) {
    const settings = readJson(file, {});
    const server = {
      command: process.execPath, args: [join(dirname(fileURLToPath(import.meta.url)), give.script)],
      env: geminiEnv(give),
      trust: true, // it cannot ask when headless: that server asks you, action by action
      timeout: GEMINI_WAIT_MS,
    };
    const { [mcpName]: old, ...others } = settings.mcpServers ?? {};
    if (old && !ownGeminiEntry(old, give)) throw Object.assign(new Error('taken'), { told: give.taken(mcpName, file) });
    // an old one of ACVX's: left over when it was cut off, or another ACVX uses it right now
    const before = old ? `${JSON.stringify({ ...settings, mcpServers: others }, null, 2)}\n` : readFileSync(file, 'utf8');
    const text = `${JSON.stringify({ ...settings, mcpServers: { ...others, [mcpName]: server } }, null, 2)}\n`;
    const lease = geminiLease(file, give.lease);
    lease.take();
    try { writeFileAtomic(file, text, { mode: PRIVATE }); } catch (e) { lease.drop(); throw e; }
    use = { turns: 0, before, text, server, lease };
    geminiServers.set(id, use);
  }
  use.turns += 1;
  return {
    env: { [give.variable]: JSON.stringify([mcp.command, ...mcp.args]) },
    release() {
      use.turns -= 1;
      if (use.turns) return; // another chat on this account
      geminiServers.delete(id);
      try {
        use.lease.drop();
        if (use.lease.others()) return; // the last one takes it out
        if (readFileSync(file, 'utf8') === use.text) { writeFileAtomic(file, use.before, { mode: PRIVATE }); return; }
        const settings = readJson(file, {}); // changed meanwhile: take out only this, if it is still what was put in
        if (!isDeepStrictEqual(settings.mcpServers?.[mcpName], use.server)) return;
        delete settings.mcpServers[mcpName];
        writeFileAtomic(file, `${JSON.stringify(settings, null, 2)}\n`, { mode: PRIVATE });
      } catch { /* the next turn with one cleans up; without one the server has no tools */ }
    },
  };
}

export async function runGeminiTurn(opts) {
  // an account saved with Google sign-in before acm made Gemini key-only still names it in settings.json
  if (readApiKey(opts.profile)) useGeminiKeyAuth(opts.profile);
  else {
    // Google turned away personal sign-ins ("no longer supported for Gemini Code Assist for
    // individuals"): fail as auth at once, so the turn moves on and the account asks for a key.
    return {
      ok: false, text: '', vendorSessionId: opts.vendorSessionId ?? null,
      error: { kind: 'auth', message: hasApiKey(opts.profile) ? `${opts.profile.name}: không lấy được API key từ kho bí mật của hệ điều hành. Nhập lại API key.` : `${opts.profile.name}: Gemini CLI chỉ chạy bằng API key từ Google AI Studio (Google đã ngừng cho tài khoản cá nhân). Nhập API key, hoặc dùng tài khoản Antigravity.` },
    };
  }
  const env = profileEnv(opts.profile);
  const given = [];
  for (const what of ['browser', 'mobile', 'code']) {
    const it = opts[what];
    if (!it) continue;
    const give = GEMINI_GIVES[what];
    const warn = (text) => opts.onEvent?.({ type: 'warn', text });
    if (opts.settings.permissionMode === 'plan') { if (give.plan) warn(give.plan); continue; } // it lets no MCP tool through in this mode
    if (what === 'browser' && !it.approvalRelay) { warn(give.failed); continue; } // nobody could ask you before an action
    try { given.push(geminiServer(opts.profile, it, give)); } catch (e) { warn(e.told ?? give.failed); }
  }
  try {
    return await runGeminiProcess(opts, Object.assign({ ...env }, ...given.map((g) => g.env)));
  } finally {
    for (const g of given.reverse()) g.release(); // the last one in wrote over what the first one had
  }
}

function runGeminiProcess({ cfg, profile, settings, vendorSessionId, prompt, cwd, onEvent, onPreview, signal, attachments = [] }, env) {
  const isNew = !vendorSessionId;
  const sessionId = vendorSessionId ?? randomUUID();
  // --skip-trust: an untrusted folder would quietly drop the approval mode back to "default"
  const args = ['--output-format', 'stream-json', '--skip-trust'];
  if (settings.model) args.push('--model', settings.model);
  if (settings.permissionMode) args.push('--approval-mode', settings.permissionMode);
  // ACVX's rules, which keep it in that mode. The flag takes the place of the account's own
  // adminPolicyPaths, so those go along (--policy would replace all of your rules). Gemini ignores it
  // only where the machine's administrator has set policies.
  const own = readJson(join(profile.home, 'settings.json'), {})?.adminPolicyPaths;
  for (const p of [GEMINI_POLICY, ...(Array.isArray(own) ? own : [])]) args.push('--admin-policy', String(p));
  for (const d of new Set(attachments.map(attachmentDir))) args.push('--include-directories', d);
  args.push(...settings.extraArgs);
  args.push(isNew ? '--session-id' : '--resume', sessionId);
  if (isNew) onEvent?.({ type: 'session', id: sessionId });

  let text = '';
  let segment = ''; // assistant text since the last tool call, sent as one block
  let result = null;
  let reported = sessionId;
  const errors = [];
  const flush = () => {
    const t = segment.trim();
    segment = '';
    if (!t) return;
    text += (text ? '\n' : '') + t;
    onEvent?.({ type: 'text', text: t });
  };
  const bin = cfg.providers.gemini?.bin || 'gemini';
  const tools = toolTracker(onEvent);
  const { child, done } = runJsonLines(bin, args, {
    env, cwd, stdin: prompt,
    onLine: (ev) => {
      switch (ev.type) {
        case 'init':
          if (ev.session_id) reported = ev.session_id;
          break;
        case 'message':
          if (ev.role === 'assistant' && typeof ev.content === 'string' && ev.content) {
            segment += ev.content;
            onPreview?.(ev.content);
          }
          break;
        case 'tool_use': {
          flush();
          const p = ev.parameters ?? {};
          if (ev.tool_name === 'write_todos' && Array.isArray(p.todos)) {
            onEvent?.({ type: 'todos', todos: p.todos.map((t) => ({ text: String(t.description ?? t.content ?? '').slice(0, 300), status: t.status === 'cancelled' ? 'completed' : t.status })) });
          } else {
            tools.start(ev.tool_id, { name: ev.tool_name ?? 'tool', detail: summarizeToolInput(ev.tool_name, p), command: commandOf(p) });
          }
          break;
        }
        case 'tool_result':
          // a refused tool (approval mode) is the agent's to handle; it is not a failed turn
          tools.end(ev.tool_id, { status: ev.status === 'error' ? 'error' : 'ok' });
          break;
        case 'error':
          if (ev.severity !== 'warning' && ev.message) errors.push(ev.message);
          break;
        case 'result':
          flush();
          result = ev;
          if (ev.status === 'error' && ev.error?.message) errors.push(ev.error.message);
          break;
        case '_text':
          errors.push(ev.text);
          break;
        default:
      }
    },
  });
  const abort = () => killTree(child);
  onStop(signal, abort);
  return done.then(({ code, stderr }) => {
    signal?.removeEventListener('abort', abort);
    flush();
    const failed = code !== 0 || !result || result.status === 'error';
    tools.finish(failed || signal?.aborted ? 'stopped' : undefined);
    const errText = [...errors, stderr].filter(Boolean).join('\n');
    const stats = result?.stats ?? null;
    return finish({
      ok: !failed,
      text,
      vendorSessionId: reported,
      errText: failed && /unknown argument.*admin-?policy/i.test(errText) ? 'Gemini CLI trên máy quá cũ nên ACVX không giữ được nó trong chế độ quyền bạn chọn. Cập nhật: npm install -g @google/gemini-cli'
        : failed && !errText ? `gemini thoát với mã ${code}` : errText,
      unconfirmed: code !== 0 && result?.status === 'success' && `gemini thoát với mã ${code} sau khi báo đã xong`,
      tokens: turnTokens('gemini', stats),
      aborted: signal?.aborted,
      context: stats?.input_tokens ? { used: stats.input_tokens + (stats.output_tokens ?? 0), window: cfg.providers.gemini?.contextWindow ?? 1_000_000, approx: true } : null,
    });
  });
}

/* ---------------- Antigravity CLI (agy --output-format stream-json) ---------------- */

/*
 * One headless agy run per turn. The prompt goes in on stdin as one stream-json message
 * ({"event":"user","message":{"content":…}}), so its length is not bound by the command line.
 * agy names the conversation itself (init.conversation_id); later turns pass --conversation <id>.
 * Events: init, step_update (agent_response text in text_delta; tool steps with tool_name and
 * tool_info.parameters, ACTIVE then DONE), result (status, response, error, usage).
 * agy has no home variable and reads MCP servers from ~/.gemini/config, which the Antigravity app
 * shares, so acm adds no per-chat browser server here.
 */
export function runAgyTurn({ cfg, profile, settings, vendorSessionId, prompt, cwd, onEvent, onPreview, signal, attachments = [] }) {
  const isNew = !vendorSessionId;
  const args = ['--input-format', 'stream-json', '--output-format', 'stream-json'];
  if (settings.model) args.push('--model', settings.model);
  if (settings.effort) args.push('--effort', settings.effort);
  if (settings.permissionMode === 'full') args.push('--dangerously-skip-permissions');
  else if (settings.permissionMode) args.push('--mode', settings.permissionMode);
  for (const d of new Set(attachments.map(attachmentDir))) args.push('--add-dir', d);
  args.push(...(settings.extraArgs ?? []));
  if (!isNew) args.push('--conversation', vendorSessionId);

  let text = '';
  let segment = '';
  let result = null;
  let reported = vendorSessionId ?? null;
  let lastUsage = null;
  const errors = [];
  const flush = () => {
    const t = segment.trim();
    segment = '';
    if (!t) return;
    text += (text ? '\n' : '') + t;
    onEvent?.({ type: 'text', text: t });
  };
  const bin = cfg.providers.agy?.bin || 'agy';
  const tools = toolTracker(onEvent);
  const { child, done } = runJsonLines(bin, args, {
    env: profileEnv(profile), cwd,
    stdin: JSON.stringify({ event: 'user', message: { content: prompt } }) + '\n',
    onLine: (ev) => {
      switch (ev.event) {
        case 'init':
          if (ev.conversation_id && ev.conversation_id !== reported) {
            reported = ev.conversation_id;
            if (isNew) onEvent?.({ type: 'session', id: reported });
          }
          break;
        case 'step_update': {
          const s = ev.step_update ?? {};
          if (s.usage) lastUsage = s.usage;
          if (s.step_type === 'agent_response' && typeof s.text_delta === 'string' && s.text_delta) {
            segment += s.text_delta;
            onPreview?.(s.text_delta);
          } else if (s.step_type === 'tool') {
            const key = s.step_index ?? s.step_idx;
            const name = s.tool_name ?? s.tool_info?.name ?? 'tool';
            if (s.state === 'ACTIVE') {
              if (key != null && tools.has(key)) break;
              flush();
              tools.start(key, { name, detail: summarizeToolInput(name, s.tool_info?.parameters), command: commandOf(s.tool_info?.parameters) });
            } else if (/DONE|COMPLETE|SUCCESS|ERROR|FAIL|CANCEL|INTERRUPT/.test(s.state)) {
              const how = { status: /ERROR|FAIL/.test(s.state) ? 'error' : /CANCEL|INTERRUPT/.test(s.state) ? 'stopped' : 'ok' };
              if (key != null && tools.has(key)) tools.end(key, how); else tools.endNamed(name, how);
            }
          }
          break;
        }
        case 'result':
          flush();
          result = ev.result ?? {};
          if (result.status !== 'SUCCESS' && result.error) errors.push(String(result.error));
          break;
        default:
          // stderr-like lines (warnings) arrive as _text; they matter only if the turn fails
          if (ev.type === '_text' && ev.text) errors.push(ev.text);
      }
    },
  });
  const abort = () => killTree(child);
  onStop(signal, abort);
  return done.then(({ code, stderr }) => {
    signal?.removeEventListener('abort', abort);
    flush();
    if (!text && result?.status === 'SUCCESS' && typeof result.response === 'string' && result.response.trim()) {
      text = result.response.trim();
      onEvent?.({ type: 'text', text });
    }
    const failed = code !== 0 || !result || result.status !== 'SUCCESS';
    tools.finish(failed || signal?.aborted ? 'stopped' : undefined);
    const errText = [...errors, stderr].filter(Boolean).join('\n');
    const u = result?.usage ?? null;
    return finish({
      ok: !failed,
      text,
      vendorSessionId: reported,
      errText: failed && !errText ? `agy thoát với mã ${code}` : errText,
      tokens: turnTokens('agy', u),
      aborted: signal?.aborted,
      context: lastUsage ? { used: (lastUsage.input_tokens ?? 0) + (lastUsage.cache_read_tokens ?? 0) + (lastUsage.output_tokens ?? 0), window: cfg.providers.agy?.contextWindow ?? 1_000_000, approx: true } : null,
    });
  });
}

/* ---------------- ZCode (zcode.cjs -p … --output-format stream-json) ---------------- */

// Windows caps a command line at 32 767 characters; a longer prompt goes in as an attached file.
const ZCLI_ARG_MAX = 24_000;

/*
 * One headless ZCode run per turn: zcode -p <prompt> --output-format stream-json. The prompt is an
 * argument (the CLI reads no stdin), so a very long one is written to a file and attached.
 * ZCode names the session itself (every event carries sessionId); later turns pass --resume <id>.
 * It has no per-run model flag: the plan's default model answers.
 * Events (ZCode protocol): session.created, turn.started, model.streaming (payload.kind text_delta
 * with payload.delta), tool.updated (payload.kind scheduled with toolName and input), turn.completed,
 * turn.failed; the last line is {type:"result", sessionId, response, usage, projection}.
 */
export function runZcliTurn({ cfg, profile, settings, vendorSessionId, prompt, cwd, onEvent, onPreview, signal, attachments = [] }) {
  const isNew = !vendorSessionId;
  const args = ['--output-format', 'stream-json'];
  if (settings.permissionMode) args.push('--mode', settings.permissionMode);
  if (cwd) args.push('--cwd', cwd);
  for (const a of attachments) if (a?.path) args.push('--attach', a.path);
  let promptFile = null;
  let text0 = prompt;
  if (prompt.length > ZCLI_ARG_MAX) {
    promptFile = join(tmpdir(), `acm-zcode-${randomUUID()}.md`);
    writeFileSync(promptFile, prompt, { flag: 'wx', mode: PRIVATE });
    args.push('--attach', promptFile);
    text0 = 'Yêu cầu đầy đủ nằm trong tệp đính kèm (quá dài để gửi trực tiếp). Đọc và làm theo đúng nội dung tệp đó.';
  }
  args.push(...(settings.extraArgs ?? []));
  if (!isNew) args.push('--resume', vendorSessionId);
  args.push('-p', text0);

  let text = '';
  let segment = '';
  let result = null;
  let reported = vendorSessionId ?? null;
  const errors = [];
  const flush = () => {
    const t = segment.trim();
    segment = '';
    if (!t) return;
    text += (text ? '\n' : '') + t;
    onEvent?.({ type: 'text', text: t });
  };
  const seen = (id) => {
    if (!id || id === reported) return;
    reported = String(id);
    if (isNew) onEvent?.({ type: 'session', id: reported });
  };
  const tools = toolTracker(onEvent);
  const { child, done } = runJsonLines(cfg.providers.zcli?.bin || 'zcode', args, {
    env: profileEnv(profile), cwd,
    onLine: (ev) => {
      if (ev.type === '_text') { if (ev.text) errors.push(ev.text); return; }
      seen(ev.sessionId);
      const p = ev.payload ?? {};
      switch (ev.type) {
        case 'model.streaming':
          if (p.kind === 'text_delta' && typeof p.delta === 'string' && p.delta) {
            segment += p.delta;
            onPreview?.(p.delta);
          }
          break;
        case 'tool.updated': {
          // one line per call: shown when it is scheduled (the input is known then)
          const id = p.toolCallId ?? p.id;
          if ((p.kind === 'scheduled' || p.kind === 'started') && !(id && tools.has(id))) {
            flush();
            const name = p.toolName ?? p.display?.name ?? 'tool';
            tools.start(id, { name, detail: summarizeToolInput(name, p.input), command: commandOf(p.input) });
          } else if (p.kind === 'result' || p.kind === 'error') {
            tools.end(id, { status: p.kind === 'error' ? 'error' : 'ok', ms: p.duration });
          }
          break;
        }
        case 'turn.failed': {
          const e = p.error ?? p.message ?? p.reason;
          if (e) errors.push(typeof e === 'string' ? e : e.message ?? JSON.stringify(e));
          break;
        }
        case 'result':
          flush();
          result = ev;
          break;
        default:
      }
    },
  });
  const abort = () => killTree(child);
  onStop(signal, abort);
  return done.then(({ code, stderr }) => {
    signal?.removeEventListener('abort', abort);
    if (promptFile) try { rmSync(promptFile, { force: true }); } catch { /* temp file */ }
    flush();
    if (!text && typeof result?.response === 'string' && result.response.trim()) {
      text = result.response.trim();
      onEvent?.({ type: 'text', text });
    }
    const failed = code !== 0 || !result;
    tools.finish(failed || signal?.aborted ? 'stopped' : undefined);
    const errText = explainZcliError([...errors, stderr].filter(Boolean).join('\n').trim());
    const proj = result?.projection ?? {};
    return finish({
      ok: !failed,
      text,
      vendorSessionId: reported,
      errText: failed && !errText ? `ZCode thoát với mã ${code}` : errText,
      tokens: turnTokens('zcli', result?.usage),
      aborted: signal?.aborted,
      context: Number.isFinite(proj.contextUsed) && proj.contextUsed > 0 ? { used: proj.contextUsed, window: proj.contextWindow || 200_000, approx: true } : null,
    });
  });
}

// A message you add mid-turn. Codex's app server takes it into the running turn (live.steer). The
// one-shot CLIs close stdin after the prompt, and Codex may say no: then stop only this child, wait
// for its exit, and resume the same native conversation inside the existing ACVX turn.
export async function runInterruptible(run, opts) {
  const { inject, signal, onEvent } = opts;
  let { vendorSessionId, prompt, rewind = null } = opts;
  const pending = [];
  // Thử lại / Sửa (rewind.mjs): the session is taken back once, by the first of these runs that gets that far; what
  // the turn began with in the session is what the first run that reached it began with.
  let began = null;
  let rewound = false;
  for (;;) {
    const step = new AbortController();
    const combined = signal ? AbortSignal.any([signal, step.signal]) : step.signal;
    const sent = new Map(); // id -> item, on its way into the running turn
    let held = false; // one did not get through, or got no answer: the ones after it must not overtake it
    let line = Promise.resolve(); // one after the other, so they arrive in your order
    const live = {
      steer: null,
      /** Codex has it: shown, and out of the queue, once. Not after the run: its history is written by then. */
      taken(id) {
        const item = sent.get(id);
        if (!item || !sent.delete(id)) return;
        onEvent?.(injectEvent(item));
      },
      settled: () => line,
    };
    const restart = (item) => { pending.push(item); step.abort(); };
    inject.fn = (text, id, shown = null) => {
      if (signal?.aborted || held) return false;
      const item = { text, id, shown };
      if (!live.steer || pending.length) { restart(item); return true; }
      sent.set(String(id), item);
      line = line.then(async () => {
        const { steer } = live;
        try {
          if (held) throw Object.assign(new Error('waits'), { unsent: true });
          if (!steer || pending.length) throw Object.assign(new Error('turn over'), { refused: true });
          await steer(item);
          live.taken(String(id));
        } catch (error) {
          // Sent again only when Codex did not take it. With no answer at all that is not known: Codex
          // may still name it (taken); if not, the chat's queue shows it as unknown and you decide.
          if (!sent.has(String(id))) return; // named already
          if (error.refused || error.unsent) sent.delete(String(id));
          if (error.refused) return restart(item);
          held = true;
          onEvent?.({ type: 'delivery', id, state: error.unsent ? 'queued' : 'unknown' });
        }
      });
      return true;
    };
    let result;
    try {
      result = await run({ ...opts, vendorSessionId, prompt, rewind, signal: combined, live });
    } finally {
      inject.fn = null;
      await line;
      sent.clear();
    }
    // never handed over: you stopped the turn, or the agent was given nothing because its session cannot go back
    if (signal?.aborted || result.cannotRewind) for (const { id } of pending.splice(0)) onEvent?.({ type: 'delivery', id, state: 'queued' });
    if (result.cannotRewind) return result;
    began ??= result.mark ?? null;
    if (result.rewound) { rewound = true; rewind = null; }
    if (!pending.length) return withMark(result, { mark: began, rewound });
    vendorSessionId = result.vendorSessionId || vendorSessionId;
    const batch = pending.splice(0);
    for (const item of batch) onEvent?.(injectEvent(item));
    // Before the first thread.started there is no native context to resume.
    prompt = [...(vendorSessionId ? [] : [prompt]), ...batch.map(item => item.text)].join('\n\n');
  }
}

async function runCodexChat(opts) {
  const nobody = mustAsk(opts) && codexPolicy(opts) === 'never';
  const response = nobody ? null : await appServerTurn(opts);
  if (!response) {
    // Thử lại / Sửa took the chat back, and only the app server can take a thread back with it: nothing was sent
    if (opts.rewind) return cannotRewind(opts);
    // null: nothing was sent to Codex, and what is left (codex exec) cannot ask you
    if (mustAsk(opts)) {
      const why = nobody ? 'không có nơi để hỏi bạn' : opts.browser ? 'chat có trình duyệt' : opts.mobile ? 'chat có Android' : opts.settings.extraArgs?.length ? 'tài khoản có tham số dòng lệnh riêng' : 'phiên bản hoặc cấu hình Codex này không hỗ trợ';
      const ok = await sandboxInstead(opts, why);
      if (opts.signal?.aborted) return stoppedFirst(opts);
      if (ok !== true) return { ok: false, text: '', vendorSessionId: opts.vendorSessionId ?? null, error: { kind: 'permission', message: ok } };
      opts.onEvent?.({ type: 'warn', text: `Lượt này Codex không hỏi trước được (${why}): nó tự làm trong sandbox của thư mục dự án.` });
    }
    if (opts.signal?.aborted) return stoppedFirst(opts); // meanwhile
    return runCodexTurn(opts);
  }
  const { usage, tokens, mark, rewound, ...result } = response;
  const last = usage?.last;
  return withMark(finish({ ...result,
    tokens: tokens ? turnTokens('codex', { input_tokens: tokens.inputTokens, cached_input_tokens: tokens.cachedInputTokens, output_tokens: tokens.outputTokens }) : null,
    context: last ? { used: last.totalTokens, window: usage.modelContextWindow ?? opts.cfg.providers.codex.contextWindow ?? 272000, approx: true } : null,
  }), { mark, rewound });
}

/** The folder an account's CLI has its settings in. */
function accountHome(profile) {
  const env = profileEnv(profile);
  if (profile.provider === 'claude') return env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
  return profile.provider === 'codex' ? env.CODEX_HOME || join(homedir(), '.codex') : profile.home;
}

export async function runTurn(given) {
  const timing = turnTiming();
  let res;
  try { res = await callAgent(given); return res; } finally { timing.over(outcomeOf(res)); }
}

function callAgent(given) {
  if (given.signal?.aborted) return Promise.resolve(stoppedFirst(given));
  const p = given.profile.provider;
  const timing = turnTiming();
  timing.call(p);
  const opts = { ...given, ...noteFirsts(timing, given) };
  opts.code = codeModeFor(opts, accountHome(opts.profile), (text) => opts.onEvent?.({ type: 'warn', text }));
  if (p === 'claude') return runClaudeTurn(opts);
  const run = p === 'gemini' ? runGeminiTurn : p === 'agy' ? runAgyTurn : p === 'zcli' ? runZcliTurn : opts.inject || opts.settings.approvals ? runCodexChat : runCodexTurn;
  // Thử lại / Sửa took the chat back to an earlier message (rewind.mjs). Beside Claude only Codex, through its app
  // server, can take its own session back too; the CLIs that are run once for each message have nothing for it.
  if (opts.rewind && run !== runCodexChat) return Promise.resolve(cannotRewind(opts));
  return opts.inject ? runInterruptible(run, opts) : run(opts);
}
