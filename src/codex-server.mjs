import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { approvalDesk, codexPolicy } from './codex-approvals.mjs';
import { readJson } from './fsx.mjs';
import { endNow, processesBelow, START_SLACK_MS } from './proc-tree.mjs';
import { profileEnv } from './profiles.mjs';
import { stopDesk } from './task-stop.mjs';
import { codexStep, toolTracker } from './tool-events.mjs';
import { noteGone, turnTiming, whyGone } from './turn-timing.mjs';
import { killTree, killTreeOnExit, runJsonLines } from './spawnx.mjs';

// One private stdio server per conversation. Only idle servers are eligible for eviction.
const idle = new Map();
const halting = new Set(); // stopped by you, their commands are being ended
const wholeForks = new Set(); // Codex programs whose fork of a thread cannot leave its last turns out (openThread)
const policies = new Map([['read-only', 'readOnly'], ['workspace-write', 'workspaceWrite'], ['danger-full-access', 'dangerFullAccess']]);

function stamp(path) {
  try {
    const s = statSync(path, { bigint: true });
    return [s.ino, s.size, s.mtimeNs].join(':');
  } catch { return null; }
}

/*
 * What the account's config.toml says, without the folders marked as trusted: Codex writes one down by
 * itself the first time it runs in a folder, which is no reason to start every kept process again.
 */
function settingsStamp(path) {
  let text = '';
  try { text = readFileSync(path, 'utf8'); } catch { /* none yet */ }
  return text.replace(/^\[projects\.[^\n]*\][ \t]*\r?\ntrust_level[ \t]*=[ \t]*"trusted"[ \t]*(\r?\n|$)/gm, '').split(/\r?\n/).filter((l) => l.trim()).join('\n');
}

function identity(opts, env) {
  const home = env.CODEX_HOME || join(homedir(), '.codex');
  const files = [join(home, 'auth.json'), join(home, 'AGENTS.md'),
    join(opts.cwd, 'AGENTS.md'), join(opts.cwd, '.codex', 'config.toml')];
  return createHash('sha256').update(JSON.stringify([opts.profile.name, home, opts.cwd, opts.settings, codexPolicy(opts),
    opts.code ?? null, opts.cfg.providers.codex?.bin, env.OPENAI_API_KEY, env.CODEX_API_KEY, settingsStamp(join(home, 'config.toml')), files.map(stamp)])).digest('hex');
}

function dispose(proc, why = 'ended') {
  clearTimeout(proc.timer);
  if (idle.get(proc.threadId) === proc) { idle.delete(proc.threadId); noteGone(proc.threadId, why); }
  if (proc.closed) return;
  proc.closed = true;
  proc.quiet?.(); // nothing will answer any more
  killTree(proc.child);
}

export function closeWarmCodex() {
  for (const proc of [...idle.values(), ...halting]) dispose(proc);
}

export function warmCodexInfo() {
  return [...idle.values()].map(p => ({ sessionId: p.threadId, pid: p.child.pid }));
}

process.once('exit', () => {
  for (const p of [...idle.values(), ...halting]) killTreeOnExit(p.child);
});

function hold(proc, active) {
  for (const h of [proc.child, proc.child.stdin, proc.child.stdout, proc.child.stderr]) {
    if (active) h.ref?.(); else h.unref?.();
  }
}

/** An MCP server for this run only, whose tools Codex may call without asking: the chat's Android asks you itself, code mode only reads. */
export const codexServerArgs = ({ mcpName, mcp }) => Object.entries({ command: mcp.command, args: mcp.args, default_tools_approval_mode: 'approve', tool_timeout_sec: 1860 })
  .flatMap(([k, v]) => ['-c', `mcp_servers.${mcpName}.${k}=${JSON.stringify(v)}`]);

function launch(bin, env, cwd, extra = []) {
  let seq = 0;
  const pending = new Map();
  const { child, done } = runJsonLines(bin, ['app-server', ...extra], { cwd, env, stdin: '', keepStdin: true,
    onLine(msg) {
      if (msg.id != null && msg.method) {
        // Only a turn that can ask you answers these.
        if (proc.request) proc.request(msg);
        else send({ id: msg.id, error: { code: -32601, message: 'Unsupported client request' } });
      } else if (msg.id != null) {
        const request = pending.get(msg.id);
        if (!request) return;
        pending.delete(msg.id);
        clearTimeout(request.timer);
        if (msg.error) request.reject(Object.assign(new Error(msg.error.message), { refused: true }));
        else request.resolve(msg.result);
      } else if (msg.method) proc.notify?.(msg.method, msg.params ?? {});
    },
  });
  const send = msg => child.stdin.write(JSON.stringify(msg) + '\n');
  const proc = { seen: new Set(), child, done, send, quiet: () => { for (const r of pending.values()) clearTimeout(r.timer); }, call(method, params) {
    if (proc.closed || !child.stdin.writable) throw new Error('Codex app-server closed');
    return new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('Codex timeout: ' + method));
      }, 30000);
      pending.set(id, { resolve, reject, timer });
      send({ id, method, params });
    });
  } };
  done.then(({ code }) => {
    const err = new Error('Codex app-server exited (' + code + ')');
    for (const req of pending.values()) { clearTimeout(req.timer); req.reject(err); }
    pending.clear();
    proc.failed?.(err);
    dispose(proc);
  });
  return proc;
}

async function openThread(proc, opts) {
  // experimentalApi: for thread/backgroundTerminals/clean (stopTurn)
  await proc.call('initialize', { clientInfo: { name: 'acvx', title: 'ACVX', version: '1.0.0' }, capabilities: { experimentalApi: true } });
  proc.send({ method: 'initialized', params: {} });
  const { cwd, settings, vendorSessionId } = opts;
  const policy = codexPolicy(opts);
  const params = { cwd, sandbox: settings.sandbox, approvalPolicy: policy, model: settings.model ?? null,
    // you, not the reviewer model Codex may use by default
    ...(policy === 'never' ? {} : { approvalsReviewer: 'user' }) };
  const before = turnBefore(opts);
  const result = before ? await proc.call('thread/fork', { ...params, threadId: vendorSessionId, beforeTurnId: before, excludeTurns: true })
    : vendorSessionId ? await proc.call('thread/resume', { ...params, threadId: vendorSessionId, excludeTurns: true })
      : await proc.call('thread/start', params);
  // a resumed thread is the one asked for; a fork is another one
  if (!result.thread?.id || (vendorSessionId && (result.thread.id === vendorSessionId) === Boolean(before)) ||
      result.sandbox?.type !== policies.get(settings.sandbox) || result.approvalPolicy !== policy ||
      (policy !== 'never' && result.approvalsReviewer !== 'user') ||
      resolve(result.cwd) !== resolve(cwd)) throw new Error('Incompatible Codex thread');
  if (before) {
    // A Codex that does not know `beforeTurnId` forks the whole thread and says nothing: the turns that left the
    // chat would still be in it. It shows in the newest turn, which is then the same in both.
    const [mine, theirs] = [await newestTurn(proc, result.thread.id), await newestTurn(proc, vendorSessionId)];
    if (!theirs || mine === theirs) {
      wholeForks.add(opts.cfg.providers.codex?.bin || 'codex');
      await proc.call('thread/delete', { threadId: result.thread.id }).catch(() => {}); // made a moment ago, for nothing
      throw new Error('Codex forked the whole thread');
    }
  }
  proc.threadId = result.thread.id;
  proc.file = result.thread.path;
}

/*
 * Thử lại / Sửa took the chat back to before the turn `rewind.before` of this thread (rewind.mjs). Codex keeps a
 * thread as it was written: the chat goes on in a fork of it, which holds what came before that turn and nothing from
 * it on. The turns of a fork have the ids they had in the thread, so the chat can be taken back in the fork again.
 */
const turnBefore = (opts) => (opts.vendorSessionId && opts.rewind?.before ? String(opts.rewind.before) : null);

/** The newest turn of a thread, by its id; null when it has none. */
const newestTurn = async (proc, threadId) => (await proc.call('thread/turns/list', { threadId, sortDirection: 'desc', limit: 1, itemsView: 'notLoaded' }))?.data?.[0]?.id ?? null;

/**
 * Codex sends no summary of its thinking unless asked, and "auto" gives none on recent models.
 * Not asked for with an API key or another provider: those may refuse the whole turn for it. What
 * the account's own config.toml says about it stays.
 */
export function codexSummary(env) {
  const home = env.CODEX_HOME || join(homedir(), '.codex');
  if (!readJson(join(home, 'auth.json'), {})?.tokens?.id_token) return null;
  let own = '';
  try { own = readFileSync(join(home, 'config.toml'), 'utf8'); } catch { /* none */ }
  return /^\s*(model_reasoning_summary|model_provider|openai_base_url)\s*=/m.test(own) ? null : 'detailed';
}

const STOP_MS = 2000; // for everything stopTurn does; after that Codex itself is ended
const GONE_MS = 5000; // for an ended Codex to be gone
/** Steps that end with the turn, or whose processes stopTurn can end. With any other, Codex itself is ended. */
const STOPPABLE = new Set(['commandExecution', 'fileChange', 'reasoning', 'agentMessage', 'userMessage', 'plan', 'webSearch', 'contextCompaction']);

/**
 * You pressed Stop: end the turn but keep the process, which makes your next message start sooner.
 * turn/interrupt leaves commands running, so they are ended here, and the process list must agree:
 * nothing that started since its first command may be left (its MCP servers started before). One
 * deadline covers all of it. Returns false when that cannot be shown in time; then the whole process
 * goes, with everything below it.
 */
async function stopTurn(proc, turnId, completed, limit = STOP_MS) {
  // every process seen below Codex, kept once its parent is gone: that is the only way to find it again
  const seen = new Map();
  const look = async () => {
    const now = await processesBelow(proc.child.pid, seen);
    for (const [pid, p] of now) seen.set(pid, p);
    return [...now].filter(([, p]) => p.at >= proc.commandAt - START_SLACK_MS).map(([pid]) => pid);
  };
  const before = proc.commandAt ? look() : null;
  before?.catch(() => {});
  let timer;
  const late = new Promise((_, no) => { timer = setTimeout(no, limit, new Error('late')); });
  late.catch(() => {});
  const inTime = (step) => Promise.race([step, late]);
  try {
    await inTime(Promise.all([proc.call('turn/interrupt', { threadId: proc.threadId, turnId }).catch(() => {}), completed, before]));
    if (!before) return !proc.closed; // it never ran a command
    await inTime(proc.call('thread/backgroundTerminals/clean', { threadId: proc.threadId }));
    for (const wait of [0, 300, 700]) {
      if (wait) await inTime(new Promise((ok) => setTimeout(ok, wait)));
      if (!(await inTime(look())).length) return !proc.closed;
    }
  } catch { /* too late, an older Codex, or no process list */ } finally { clearTimeout(timer); }
  // ending Codex takes what is below it; a command whose own parent is gone is no longer found that way
  if (before) {
    (async () => {
      await before.catch(() => {});
      // again when the list could not be read (a busy computer), or one had just started another
      for (const wait of [500, 500, 1500]) {
        await new Promise((ok) => setTimeout(ok, wait));
        const at = Date.now();
        const left = await look().catch(() => null);
        if (left && !left.length) return;
        // Windows gives a number out again after some 5 s: an older list may name another program by now
        if (Date.now() - at < 3000) endNow(left ?? []);
      }
    })();
  }
  return false;
}

const RESET_OUTCOMES = new Set(['reset', 'nothingToReset', 'noCredit', 'alreadyRedeemed']);

/**
 * Spend one ChatGPT limit-reset pass of this Codex account through its own app-server
 * (account/rateLimitResetCredit/consume). The same idempotencyKey makes a retry safe: the backend
 * answers "alreadyRedeemed" instead of spending a second pass.
 */
export async function consumeCodexResetCredit(cfg, profile, { idempotencyKey, creditId = null, launchImpl = launch } = {}) {
  if (!idempotencyKey) throw new Error('idempotencyKey required');
  const env = profileEnv(profile);
  const proc = launchImpl(cfg.providers.codex?.bin || 'codex', env, env.CODEX_HOME || homedir());
  try {
    await proc.call('initialize', { clientInfo: { name: 'acvx', title: 'ACVX', version: '1.0.0' } });
    proc.send({ method: 'initialized', params: {} });
    const res = await proc.call('account/rateLimitResetCredit/consume', { idempotencyKey, ...(creditId ? { creditId } : {}) });
    if (!RESET_OUTCOMES.has(res?.outcome)) throw new Error(`Codex trả kết quả lạ: ${JSON.stringify(res)?.slice(0, 200)}`);
    return res.outcome;
  } finally {
    dispose(proc);
  }
}

// null means the prompt was never submitted and exec is safe to try.
export async function appServerTurn(opts) {
  const { cfg, profile, vendorSessionId, settings, signal, onEvent, onPreview, live } = opts;
  const config = cfg.providers.codex ?? {};
  const timing = turnTiming();
  const before = turnBefore(opts); // the thread is to be taken back first: see openThread
  if (config.appServer === false || (config.bin && config.bin !== 'codex' && config.appServer !== true) ||
      opts.browser || opts.mobile || settings.extraArgs?.length || !policies.has(settings.sandbox) ||
      (before && wholeForks.has(config.bin || 'codex'))) {
    const parked = idle.get(vendorSessionId);
    if (parked) dispose(parked);
    timing.warm('off');
    return null;
  }
  const env = profileEnv(profile);
  const key = identity(opts, env);
  let proc = idle.get(vendorSessionId);
  if (proc) {
    idle.delete(vendorSessionId);
    clearTimeout(proc.timer);
    // a process that is kept has the thread open as it was: one that is taken back is opened anew
    const why = config.keepWarm?.max === 0 || config.keepWarm?.idleMinutes === 0 ? 'off'
      : proc.closed || !proc.child.stdin.writable ? 'ended'
        : proc.key !== key || before ? 'changed' : stamp(proc.file) !== proc.stamp ? 'session-changed' : 'hit';
    timing.warm(why);
    if (why !== 'hit') {
      dispose(proc);
      proc = null;
    } else hold(proc, true);
  } else timing.warm(vendorSessionId ? whyGone(vendorSessionId) : 'new');
  let submitted = false;
  let parked = false;
  let good = false;
  const tools = toolTracker(onEvent);
  const stops = stopDesk();
  const stopped = new Set(); // commands you stopped: Codex reports them as failed
  let text = '';
  let usage;
  let firstUsage;
  let desk = null;
  let turnId;
  let completed;
  let halt = null; // stopTurn's answer, once you pressed Stop
  // what the turn began with in the thread, and whether the chat goes on in a fork of it (Thử lại / Sửa: openThread)
  const taken = () => ({ ...(turnId ? { mark: turnId } : {}), ...(before && proc?.threadId && proc.threadId !== vendorSessionId ? { rewound: true } : {}) });
  const doing = new Map(); // steps that run now: id -> type
  const canWarm = (config.keepWarm?.max ?? 2) > 0 && (config.keepWarm?.idleMinutes ?? 5) > 0;
  const abort = () => {
    desk?.end();
    if (!proc || halt) return;
    // ACVX quitting gives its own reason: then there is no time for this
    if (canWarm && submitted && turnId && !proc.others && signal.reason?.name === 'AbortError' && [...doing.values()].every((t) => STOPPABLE.has(t))) {
      tools.finish('stopped'); // by you: not the failure Codex reports when its command is ended
      halting.add(proc);
      halt = stopTurn(proc, turnId, completed, config.keepWarm?.stopMs).then((clean) => { halting.delete(proc); if (!clean) dispose(proc); return clean; });
    } else dispose(proc);
    const { done } = proc;
    (halt ?? Promise.resolve(false)).then(async (clean) => {
      if (clean) return;
      let timer;
      const gone = await Promise.race([done.then(() => true), new Promise((ok) => { timer = setTimeout(ok, GONE_MS, false); })]);
      clearTimeout(timer);
      if (gone) return;
      onEvent?.({ type: 'warn', text: 'Đã dừng lượt, nhưng chưa xác nhận được tiến trình Codex đã kết thúc.' });
      proc.failed?.(new Error('Codex did not end'));
    });
  };
  try {
    signal?.throwIfAborted();
    if (!proc) proc = launch(config.bin || 'codex', env, opts.cwd, opts.code ? codexServerArgs(opts.code) : []);
    signal?.addEventListener('abort', abort, { once: true });
    if (!proc.threadId) await openThread(proc, opts);
    signal?.throwIfAborted();
    desk = approvalDesk({ ask: opts.approval?.ask, cwd: opts.cwd, policy: codexPolicy(opts), seen: proc.seen,
      current: () => ({ threadId: proc.threadId, turnId }),
      refused: (text) => onEvent?.({ type: 'warn', text }),
      send: (msg) => { if (!proc.closed && proc.child.stdin.writable) proc.send(msg); } });
    proc.request = (msg) => { desk.handle(msg); };
    let began;
    const started = new Promise((ok) => { began = ok; });
    completed = new Promise((resolve, reject) => {
      proc.failed = reject;
      proc.notify = (method, p) => {
        if (p.threadId !== proc.threadId) { if (p.threadId) proc.others = true; return; } // agents of its own
        desk.notice(method, p);
        const id = p.turnId ?? p.turn?.id;
        if (turnId && id && id !== turnId) return;
        timing.mark('ready');
        if (method === 'turn/started') { turnId = p.turn.id; began(); }
        if (method === 'item/started' && p.item) {
          doing.set(p.item.id, p.item.type);
          if (p.item.type === 'commandExecution') proc.commandAt ??= Date.now();
        }
        if (method === 'item/completed' && p.item) doing.delete(p.item.id);
        if (p.item?.type === 'userMessage' && p.item.clientId) live?.taken?.(p.item.clientId);
        if (method === 'item/agentMessage/delta' && p.delta) onPreview?.(p.delta);
        if (method === 'thread/tokenUsage/updated' && p.tokenUsage?.last) {
          firstUsage ??= p.tokenUsage;
          usage = p.tokenUsage;
        }
        if (method === 'turn/plan/updated' && Array.isArray(p.plan)) {
          onEvent?.({ type: 'todos', ...(p.explanation ? { title: String(p.explanation) } : {}), todos: p.plan.map(x => ({ text: x.step, status: x.status === 'inProgress' ? 'in_progress' : x.status })) });
        }
        if (method === 'item/completed' && stopped.has(p.item?.id)) tools.end(p.item.id, { status: 'stopped', text: p.item.aggregatedOutput, ms: p.item.durationMs ?? undefined });
        if (method === 'item/completed' && p.item?.type === 'contextCompaction') onEvent?.({ type: 'compacted' });
        if ((method === 'item/started' || method === 'item/completed') && p.item) codexStep(tools, p.item, method === 'item/completed');
        if (method === 'item/started' && p.item?.type === 'commandExecution' && p.item.processId) {
          const { id: item, processId } = p.item;
          tools.stoppable(item, stops.offer(item, async () => {
            stopped.add(item);
            const done = await proc.call('thread/backgroundTerminals/terminate', { threadId: proc.threadId, processId }).then((r) => r?.terminated, () => false);
            if (!done) stopped.delete(item);
            return done;
          }));
        }
        if (method === 'item/commandExecution/outputDelta' && typeof p.delta === 'string') tools.output(p.itemId, p.delta);
        if (method === 'item/completed' && p.item?.type === 'reasoning') {
          // a summary, when the model gives one; never its raw reasoning
          const thought = (p.item.summary ?? []).filter((x) => typeof x === 'string' && x.trim()).join('\n\n');
          if (thought) onEvent?.({ type: 'thinking', text: thought });
        }
        if (method === 'item/completed' && p.item?.type === 'agentMessage' && p.item.text) {
          text += (text ? '\n' : '') + p.item.text;
          onEvent?.({ type: 'text', text: p.item.text });
        }
        if (method === 'turn/completed') resolve(p.turn);
      };
    });
    const input = (opts.attachments ?? []).filter(a => a.image).map(a => ({ type: 'localImage', path: a.path }));
    input.push({ type: 'text', text: opts.prompt, text_elements: [] });
    // a new thread, or the fork the chat goes on in: the chat owns it from now
    if (proc.threadId !== vendorSessionId) onEvent?.({ type: 'session', id: proc.threadId });
    submitted = true;
    completed.catch(() => {});
    // a message you add goes into this turn; throws when Codex says no (`refused`) or is gone
    if (live) {
      live.steer = async (item) => {
        try { await Promise.race([started, completed]); } catch (e) { throw Object.assign(new Error(e.message), { unsent: true }); }
        if (proc.closed) throw Object.assign(new Error('Codex app-server closed'), { unsent: true });
        await proc.call('turn/steer', { threadId: proc.threadId, expectedTurnId: turnId ?? '', clientUserMessageId: String(item.id), input: [{ type: 'text', text: item.text, text_elements: [] }] });
      };
    }
    const summary = codexSummary(env);
    const [, turn] = await Promise.all([proc.call('turn/start', { threadId: proc.threadId, input,
      ...(settings.effort ? { effort: settings.effort } : {}), ...(summary ? { summary } : {}) }).then(r => { turnId = r.turn.id; began(); }), completed]);
    const halted = halt ? await halt : false;
    const ok = turn.status === 'completed' && !signal?.aborted;
    good = ok;
    // Last is one model call. Include intermediate calls without billing earlier turns again.
    const tokens = { ...firstUsage?.last };
    for (const key of ['inputTokens', 'cachedInputTokens', 'outputTokens']) {
      const diff = usage?.total?.[key] - firstUsage?.total?.[key];
      if (Number.isFinite(diff) && diff > 0) tokens[key] = (tokens[key] ?? 0) + diff;
    }
    // messages on their way in are answered before the process is put away
    await live?.settled?.();
    const max = config.keepWarm?.max ?? 2;
    const minutes = config.keepWarm?.idleMinutes ?? 5;
    const mark = stamp(proc.file);
    if ((ok || halted) && !proc.closed && Number.isInteger(max) && max > 0 && Number.isFinite(minutes) && minutes > 0 && mark) {
      const old = idle.get(proc.threadId);
      if (old) dispose(old);
      proc.key = key;
      proc.stamp = mark;
      proc.timer = setTimeout(() => dispose(proc, 'expired'), minutes * 60000);
      proc.timer.unref();
      hold(proc, false);
      idle.set(proc.threadId, proc);
      while (idle.size > max) dispose(idle.values().next().value, 'limit');
      parked = true;
    }
    return { ok, text, vendorSessionId: proc.threadId, usage, tokens, errText: turn.error?.message || turn.status, aborted: signal?.aborted, ...taken() };
  } catch (error) {
    if (!submitted && !signal?.aborted) return null;
    return { ok: false, text, vendorSessionId: proc?.threadId ?? vendorSessionId, errText: error.message, aborted: signal?.aborted, ...taken() };
  } finally {
    if (live) live.steer = null;
    stops.end();
    await halt;
    signal?.removeEventListener('abort', abort);
    desk?.end();
    tools.finish(good ? undefined : 'stopped');
    if (proc) {
      proc.notify = proc.failed = proc.request = null;
      if (!parked) dispose(proc);
    }
  }
}
