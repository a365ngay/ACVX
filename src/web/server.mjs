import { learningRequest, startLearning, snapshot as learningSnapshot } from '../learning/client.mjs';
import { spawn } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { branchChat, chatPaths, chatsDir, createChat, deleteChat, listChats, listTrash, loadChat, QUEUE_MAX, readChatTranscript, readQueue, restoreChat, saveChat, writeQueue } from '../chats.mjs';
import { BROWSER_KINDS, BROWSER_MCP_NAME, REAL_BROWSERS, setExtBrowsers, addBrowser, allBrowsers, browserMcp, browserPoint, findBrowserExe, forgetContexts, profileContext, realProfiles, browserStatus, removeBrowser, routeViaExtension, startBrowser, startChrome, debugEndpoint } from '../chrome.mjs';
import { PERMISSION_MODES, loadConfig, loadState, resolveRunSettings, saveConfig, saveState, permissionGuarantees } from '../config.mjs';
import { followPage, holdsBack } from './follower.mjs';
import { ensureDir } from '../fsx.mjs';
import { TURN_BYTES_MAX, createTurnLog } from './turn-log.mjs';
import { HttpError, nullable, readBody, sendJson, str } from './http.mjs';
import { pickFolder, pickPackFile } from './pickers.mjs';
import { RESUME_SHOWN, followRun, recordCutChanges, recoverInterrupted, requestOf } from './recover.mjs';
import { isReadStep, stepNote } from '../step-ledger.mjs';

const LEDGER_DENIED = 'ACVX không ghi được trạng thái lượt xuống đĩa nên không cho chạy bước này (nếu ACVX tắt giữa chừng sẽ không biết bước đã chạy hay chưa). Kiểm tra dung lượng và quyền ghi thư mục dữ liệu của ACVX rồi thử lại.';
import { isSending, isUnknown, markItem, readyItems, settleSending, turnMessage } from '../delivery.mjs';
import { createRemote } from './remote-view.mjs';
import { createChecks, followChecks } from './checks.mjs';
import { suggestChecks } from '../verify.mjs';
import { learnUndone } from './undone.mjs';
import { suggestAgent } from '../suggest.mjs';
import { copyDiff, copyPath, deleteCopy, listCopies, restoreCopy, restorePlan } from '../team-copies.mjs';
import { treesStopped } from '../proc-tree.mjs';
import { indexStats, recentSessions, searchMessages } from '../history/indexer.mjs';
import { allExperiences, editExperience, forgetExperienceByKey, setExperienceMuted } from '../team-experience.mjs';
import { deleteTeamPreset, normalizeTeam, runTeam, saveTeamPreset, TEAM_MODES, teamPresets, turnTeamMode, globalTeamMode, updateTeamPreset } from '../team.mjs';
import { closeWarmCodex, consumeCodexResetCredit } from '../codex-server.mjs';
import { closeWarmClaude } from '../runners.mjs';
import { diagnostics } from '../diagnostics.mjs';
import { usageStats } from '../stats.mjs';
import { clearTimings, countEvent, createTiming, saveTiming, timingStats, withTiming } from '../turn-timing.mjs';
import { saverModes } from '../token-saver.mjs';
import { dropWorkflow, putWorkflow } from '../workflow.mjs';
import { MAX_SCHEDULES, describeSchedule, isDue, nextRun, normalizeSchedule } from '../schedule.mjs';
import { watchTranscripts } from '../history/watch.mjs';
import { externalConfig } from '../history/sources.mjs';
import { activeNativeChats, nativeActivity, syncChatFromNative, syncLinkedChats } from '../native-sync.mjs';
import { askedChange } from '../ask-change.mjs';
import { sessionIdFromFile } from '../history/parse.mjs';
import { claudeAppTitles } from '../claude-app.mjs';
import { applyLibrary, autoLibrary, scanLibrary, setLibraryAuto, undoLibrary, unignoreMcp } from '../library.mjs';
import { addProject, chatForSession, createFolder, deleteFolder, dropDuplicateChats, listFolders, listProjects, originalOf, normCwd, projectAccounts, projectCheck, projectItems, setFolderOrder, setHidden, setProjectAccounts, setProjectCheck, setProjectFolder, setProjectName, setProjectOrder, updateFolder } from '../projects.mjs';
import { presetServer, addServer, removeServer, syncAll } from '../mcp.mjs';
import { allLimits } from '../handoff.mjs';
import { earliestRecovery, handoffEntries, pickProfile, poolProfiles, refreshQuotas, resetProfiles, sendMessage, unavailableReason } from '../orchestrator.mjs';
import { accountIdentity, addProfileWithCli, checkApiKey, cleanBaseUrl, deleteApiKey, hasApiKey, homeHasLogin, keysLeftInFiles, keyState, placeKeys, removeProfile, renameProfile, saveApiKey, sealsKeys, securePrivateFiles, usesApiKey, validProfileName } from '../profiles.mjs';
import { listModels } from '../models.mjs';
import { readXlsx } from '../xlsx.mjs';
import { attachmentNote, attachmentPath, copyAttachments, linkAttachments, resolveAttachments, saveAttachmentStream, saveFolderFileStream, startFolder } from '../attachments.mjs';
import { changes as cpChanges, fileDiff as cpDiff, snapshot as cpSnapshot, snapshotAllowed, turnChanges, undo as cpUndo } from '../checkpoint.mjs';
import { officePart, readDocx, readPptx } from '../office.mjs';
import { cleanUrl, createBrowserLog } from '../browser-log.mjs';
import { createRelay } from '../cdp-relay.mjs';
import { createExtHub, extensionDir, writeExtension } from '../ext-hub.mjs';
import { act as browserAct, activateTab, closeTab, disconnect as disconnectCdp, listTabs, newTab, screenshot, setExtHub } from '../cdp.mjs';
import { asked, createBoard } from './board.mjs';
import { createFlows } from './flows.mjs';
import { describe, resolveInside, saveText, sendFile } from './files.mjs';
import { projectFiles, suggest } from './complete.mjs';
import { BACKENDS, PROVIDERS, agentKind, kindLabel, kindOf, normalizeEffort } from '../providers.mjs';
import { canAutoInstall } from '../cli-install.mjs';
import { forgetAgyStatus } from '../agy.mjs';
import { resolveBin } from '../spawnx.mjs';
import { importSession, indexPath, openHubIndex } from '../sessions.mjs';
import { fixClaudeCosts } from '../cost-fix.mjs';
import { startMemoryTrim } from '../memtrim.mjs';
import { stopTask } from '../task-stop.mjs';
import { exportPack, importPack, inspectPack, suggestMap } from '../transfer.mjs';
import { localPackageBin } from '../npx-local.mjs';
import { BRAND } from '../brand.mjs';
import { makePng } from '../icon.mjs';
import { ownBuildId } from '../build-id.mjs';

/*
 * Local web UI for acm. Same core as the terminal chat; this file only maps HTTP to it.
 *
 * Safety: the server listens on 127.0.0.1 only, accepts only Host 127.0.0.1/localhost (stops DNS
 * rebinding) and every /api call must carry the per-run token that is embedded in the page. Other
 * websites cannot read that page (no CORS), so they cannot drive the agents.
 */

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), 'public');
const GEMINI_KEY_ONLY = 'Gemini CLI chỉ chạy bằng API key từ Google AI Studio (Google đã ngừng cho tài khoản Google cá nhân). Nhập API key, hoặc thêm tài khoản loại Antigravity.';
const ACM_BIN = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'bin', 'acm.mjs');
// Installable app: the title bar folds into the ACVX header (window-controls-overlay) once installed.
// id/start_url fixed to '/' so the installed app id stays stable (see appIdFor in app.mjs).
const APP_MANIFEST = {
  id: '/', start_url: '/', scope: '/', name: BRAND.name, short_name: BRAND.name, description: BRAND.taglineVi,
  display: 'standalone', display_override: ['window-controls-overlay'],
  background_color: BRAND.tile, theme_color: BRAND.tile,
  icons: [192, 512].map((n) => ({ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'any' })),
};
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };

export function createAcmServer({ env = process.env, token = randomBytes(24).toString('hex'), runTurn, spawnLogin = defaultSpawnLogin, ensure, historyHub, approvalMs = 30 * 60_000 } = {}) {
  const updateAbort = new Error("ACVX update");
  const running = new Map(); // chat id -> AbortController
  /* A turn belongs to the server, not to the page that started it: closing or reloading the window
   * does not stop it, and any page can attach again (GET /api/chats/<id>/stream) to replay what it
   * has streamed so far and follow the rest. Only the Stop button (or the app quitting) aborts. */
  const turns = new Map(); // chat id -> { id, log (turn-log.mjs), draft, pages: Set (follower.mjs), startedAt }
  const sendAfterStop = new Set(); // chat ids stopped by "send now": their queue goes out once the turn ends
  /* What a running agent was started with and cannot change mid-run: the chosen account, model /
   * effort / permission overrides and the chat's browser. A message sent after one of these changed
   * must not go into the old run (it would ignore the change), it starts a new turn instead. */
  const runKey = (chat) => JSON.stringify({
    account: chat.pinned ? chat.current ?? null : null,
    overrides: chat.overrides ?? null,
    browser: chat.browser ?? null,
  });
  const checks = createChecks({ cfg: () => cfg(), env, busy: (key) => [...turns.values()].some((t) => t.cwd === key) });
  const EXT_WAIT_MS = 35_000; // an idle extension reconnects within its 30 s alarm
  const turnEndedAt = new Map(); // chat id -> when acm's own last turn ended (its writes are not "outside")
  /** A linked Claude/Codex session is being written outside acm right now (app, terminal). */
  const externalOf = (chatId) => {
    if (running.has(chatId)) return null;
    const a = nativeActivity(chatId);
    if (!a || a.at <= (turnEndedAt.get(chatId) ?? 0) + 3000) return null;
    return { provider: a.provider, at: new Date(a.at).toISOString() };
  };
  /** Where the oldest part of a very long turn waits (turn-log.mjs). What a killed ACVX left there goes after a day. */
  let turnDir = null;
  const turnFiles = (c) => {
    if (turnDir) return turnDir;
    turnDir = ensureDir(join(c.hub, 'turn-log'));
    try { for (const f of readdirSync(turnDir)) if (f.endsWith('.ndjson') && Date.now() - statSync(join(turnDir, f)).mtimeMs > 86_400_000) rmSync(join(turnDir, f), { force: true }); } catch { /* next time */ }
    return turnDir;
  };
  /** `resume`: a page that lost its connection to turn `id` and has its events up to `from`. */
  const attachTurn = (chatId, res, resume = null) => {
    let t = turns.get(chatId);
    if (resume && t?.id !== resume.id) t = null; // that turn is over: its reply is in the saved chat
    res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-accel-buffering': 'no', ...(t ? { 'x-acm-turn': t.id } : {}) });
    if (!t) { res.end(`${JSON.stringify({ type: 'idle' })}\n`); return; }
    const page = followPage(res, t, { from: resume?.from, nudge: holdsBack(res.req?.headers['user-agent']) });
    t.pages.add(page);
    res.on('close', () => { t.pages.delete(page); if (t.over && !t.pages.size) t.log.close(); });
  };
  // profiles of Chrome / Edge with acm's extension (connect to /ext; no port, no prompt)
  const hub = createExtHub({ cfg: () => cfg(), saveCfg: (c) => saveConfig(c, env) });
  setExtHub(hub);
  setExtBrowsers(() => { try { return hub.browsers(); } catch { return {}; } });
  const relay = createRelay({ hub }); // agents reach your everyday browser through acm's connection
  const browserLog = createBrowserLog(() => cfg(), { isRunning: (id) => running.has(id) }); // your own steps in the browser pane

  /* File viewer: /f/<key>/<path> serves files of one chat's folder. A key per chat, random,
   * kept in memory only, so <img>/<video>/<iframe> can load files without the API token. */
  const fileKeys = new Map(); // key -> chat id
  const keyOfChat = new Map(); // chat id -> key
  const fileKey = (chatId) => {
    let k = keyOfChat.get(chatId);
    if (!k) { k = randomBytes(16).toString('hex'); keyOfChat.set(chatId, k); fileKeys.set(k, chatId); }
    return k;
  };
  const fileUrl = (chatId, rel) => `/f/${fileKey(chatId)}/${rel.split('/').map(encodeURIComponent).join('/')}`;
  function serveChatFile(req, res, url) {
    const [, , key, ...rest] = url.pathname.split('/');
    const chatId = fileKeys.get(key);
    const chat = chatId ? loadChat(cfg(), chatId) : null;
    if (!chat) throw new HttpError(404, 'Liên kết file đã hết hạn, mở lại file trong ACVX');
    const { abs } = resolveInside(chat.cwd, rest.map(decodeURIComponent).join('/'));
    if (statSync(abs).isDirectory()) throw new HttpError(400, 'Đây là thư mục');
    const part = url.searchParams.get('part');
    if (part) {
      // a picture inside a Word / PowerPoint / Excel file
      const p = /\.(docx|pptx|xlsx)$/i.test(abs) ? officePart(readFileSync(abs), part) : null;
      if (!p) throw new HttpError(404, 'Không có ảnh này trong file');
      res.writeHead(200, { 'content-type': p.mime, 'cache-control': 'private, max-age=300', 'x-content-type-options': 'nosniff', 'content-security-policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'" });
      res.end(p.bytes);
      return;
    }
    sendFile(req, res, abs);
  }

  /* Pictures an agent read (/fi/<key>/<path>): shown as thumbnails beside its tool steps. Such a
   * picture often lies outside the project (temp frames, attachments), so only a path that this
   * chat's agent actually read with a tool, and only a raster image, is served. */
  const READ_IMAGE = /\.(png|jpe?g|gif|webp|bmp)$/i;
  const readImages = new Map(); // chat id -> { updatedAt, paths: Set<abs> }
  const readImagePath = (cwd, p) => resolve(cwd, String(p ?? ''));
  function agentReadImage(chat, abs) {
    const want = abs.toLowerCase();
    const hit = (d) => typeof d === 'string' && READ_IMAGE.test(d) && readImagePath(chat.cwd, d).toLowerCase() === want;
    if ((turns.get(chat.id)?.log.events ?? []).some(e => e.type === 'tool' && hit(e.detail))) return true;
    let known = readImages.get(chat.id);
    if (!known || known.updatedAt !== chat.updatedAt) {
      const paths = new Set();
      for (const e of readChatTranscript(cfg(), chat.id)) {
        for (const f of Array.isArray(e.flow) ? e.flow : []) {
          if (f?.k === 'tool' && typeof f.detail === 'string' && READ_IMAGE.test(f.detail)) paths.add(readImagePath(chat.cwd, f.detail).toLowerCase());
        }
      }
      known = { updatedAt: chat.updatedAt, paths };
      readImages.set(chat.id, known);
    }
    return known.paths.has(want);
  }
  function serveReadImage(req, res, url) {
    const [, , key, ...rest] = url.pathname.split('/');
    const chatId = fileKeys.get(key);
    const chat = chatId ? loadChat(cfg(), chatId) : null;
    if (!chat) throw new HttpError(404, 'Liên kết ảnh đã hết hạn, mở lại chat trong ACVX');
    const abs = readImagePath(chat.cwd, decodeURIComponent(rest.join('/')));
    if (!READ_IMAGE.test(abs) || !agentReadImage(chat, abs)) throw new HttpError(404, 'Không có ảnh này');
    let st;
    try { st = statSync(abs); } catch { throw new HttpError(404, 'Ảnh không còn trên máy'); }
    if (!st.isFile() || st.size > 30 * 1024 * 1024) throw new HttpError(404, 'Không có ảnh này');
    sendFile(req, res, abs);
  }

  /* Tool approvals: Claude's permission prompts arrive from approve-mcp.mjs (one secret per turn),
   * show as an Allow / Deny card in that chat's stream, and wait for your click. */
  const turnsByToken = new Map(); // approve token -> { chatId, emit }
  // one approve token per chat while acm runs: a warm Claude process (runners.mjs) keeps the approval
  // server it started with, so its next turn must answer to the same token
  const approveTokens = new Map(); // chat id -> token
  const approvals = new Map(); // id -> { chatId, finish(decision) }
  const ruleKey = (tool, input) => {
    // MCP tools: one rule per server (all tools of the chat's browser, say)
    const mcp = /^mcp__(.+?)__/.exec(tool);
    if (mcp) return `mcp:${mcp[1]}`;
    if (/^(Bash|PowerShell)$/.test(tool)) {
      const first = String(input?.command ?? '').trim().split(/\s+/)[0]?.replace(/^["']|["']$/g, '').split(/[\\/]/).pop()?.replace(/\.(exe|cmd|bat)$/i, '').toLowerCase();
      return first ? `${tool}:${first}` : tool;
    }
    return tool;
  };
  const approvalDetail = (tool, input) => {
    const v = input?.command ?? input?.file_path ?? input?.path ?? input?.url ?? input?.pattern ?? input?.query ?? null;
    return String(v ?? JSON.stringify(input ?? {}));
  };
  // characters that hide or reorder text are written out, and a cut says so: you allow what you see
  const visible = (text) => text.replace(/[\x00-\x08\x0b-\x1f\x7f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, (c) => (c === '\r' ? '' : `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`));
  const asShown = (text) => {
    const s = visible(text);
    return s.length > 4000 ? `${s.slice(0, 4000)}\n… (còn ${s.length - 4000} ký tự không hiện)` : s;
  };
  /** `own`: set by a runner in this process (codex-approvals.mjs), never by a request from outside. */
  function requestApproval(turn, body, own = null, asked = null) {
    // Stop counts from the click: Claude takes up to 2 s to end, and must not be allowed anything in them
    const signal = asked ? AbortSignal.any([asked, turn.signal]) : turn.signal;
    const tool = str(body.tool_name, 200) || 'tool';
    const input = body.input && typeof body.input === 'object' ? body.input : {};
    const c = cfg();
    const chat = loadChat(c, turn.chatId);
    const rule = own ? null : ruleKey(tool, input);
    const detail = asShown(own ? own.detail : approvalDetail(tool, input));
    const more = own ? { ...(own.outside ? { outside: true } : {}), ...(own.unsure ? { unsure: true } : {}), ...(own.ends ? { ends: true } : {}), ...(own.reason ? { reason: asShown(own.reason) } : {}), ...(own.where ? { where: asShown(own.where) } : {}) } : {};
    if (signal.aborted) return Promise.resolve({ allow: false, message: 'Lượt đã kết thúc.' });
    // ACVX runs this step only once it can write that the turn is at it: else, after a crash, it
    // could not tell that the step may have run, and might do it again by itself
    if (turn.run && !isReadStep(tool, typeof input.command === 'string' ? input.command : typeof input.CommandLine === 'string' ? input.CommandLine : null) && !turn.run.writable()) {
      turn.approval?.record?.({ type: 'approval', tool, detail, allow: false, note: LEDGER_DENIED });
      if (body.tool_use_id) turn.approval?.denied?.add(String(body.tool_use_id));
      turn.emit({ type: 'warn', text: LEDGER_DENIED });
      return Promise.resolve({ allow: false, message: LEDGER_DENIED });
    }
    const record = (d) => turn.approval?.record?.({ type: 'approval', tool, detail, ...(more.outside ? { outside: true } : {}), ...d }); // into the turn's saved steps
    if (rule && chat?.allowRules?.includes(rule)) { record({ allow: true, auto: true }); return Promise.resolve({ allow: true, auto: true }); }
    // you allow what you see: the change itself, not only the name of the file
    const files = (own ? own.files : askedChange(tool, input, chat?.cwd ?? '.'))?.map((f) => (f.diff ? { ...f, diff: visible(f.diff) } : f));
    const id = randomBytes(6).toString('hex');
    return new Promise((done) => {
      const timer = setTimeout(() => finish({ allow: false, message: 'Hết thời gian chờ duyệt (30 phút).' }), approvalMs);
      const gone = () => finish({ allow: false, message: 'Lượt đã kết thúc.' });
      signal.addEventListener('abort', gone, { once: true });
      function finish(d) {
        if (!approvals.has(id)) return;
        clearTimeout(timer);
        signal.removeEventListener('abort', gone);
        approvals.delete(id);
        record({ allow: !!d.allow, always: d.always || undefined, note: d.byUser ? undefined : d.message });
        if (!d.allow && body.tool_use_id) turn.approval?.denied?.add(String(body.tool_use_id)); // its step was refused, it did not fail
        turn.emit({ type: 'approval-done', id, allow: !!d.allow });
        done(d);
      }
      const full = JSON.stringify({ ...input, ...(more.outside ? { outsideSandbox: true } : {}), ...(more.reason ? { reason: more.reason } : {}) });
      const ev = { type: 'approval', id, tool, detail, rule, ...more, ...(files ? { files } : { input: JSON.stringify(input).slice(0, 6000) }) };
      approvals.set(id, { chatId: turn.chatId, rule, finish, tool, input: full.slice(0, 6000), truncated: full.length > 6000, at: Date.now(), ev });
      remote.notify(chat, 'approval');
      turn.emit(ev);
    });
  }
  const logins = new Map(); // profile name -> started at
  const redeeming = new Set(); // Codex accounts spending a limit-reset pass right now
  // version: bumped whenever the index gained or changed a session, so the page knows to refresh.
  const indexing = { running: false, lastAt: null, last: null, error: null, version: 0 };
  let queued = null; // files (Map) or 'all' waiting for the running pass to finish
  // Export / import to another machine: one job at a time, followed by the page through polling.
  const transfer = { kind: null, running: false, file: null, progress: null, result: null, error: null, startedAt: null, finishedAt: null };
  function startTransfer(kind, file, job) {
    if (transfer.running) throw new HttpError(409, transfer.kind === 'export' ? 'Đang xuất dữ liệu, chờ xong đã' : 'Đang nhập dữ liệu, chờ xong đã');
    Object.assign(transfer, { kind, running: true, file, progress: null, result: null, error: null, startedAt: Date.now(), finishedAt: null });
    const onProgress = (p) => { transfer.progress = { ...p }; };
    job(onProgress).then((r) => { transfer.result = r; }, (e) => { transfer.error = e.message; }).finally(() => {
      transfer.running = false;
      transfer.finishedAt = Date.now();
      if (kind === 'import' && !transfer.error) runIndex(); // new history: index it now, not in 5 minutes
    });
  }

  /**
   * Incremental re-index (only new/changed transcript files are read). `files` limits it to those
   * files (from the live watcher); without it every transcript of every account is checked.
   */
  async function runIndex(files) {
    if (indexing.running) {
      if (!files || queued === 'all') queued = 'all';
      else { queued ??= new Map(); for (const f of files) queued.set(f.file, f); }
      return indexing;
    }
    indexing.running = true;
    try {
      const c = cfg();
      // Worker thread: scanning ~10k transcript files would otherwise freeze the UI for seconds.
      const msg = await new Promise((ok, fail) => {
        const w = new Worker(new URL('../history/index-worker.mjs', import.meta.url), { workerData: { dbPath: indexPath(c), hub: c.hub, files: files ?? null, external: externalConfig(env) } });
        w.once('message', ok);
        w.once('error', fail);
        w.once('exit', (code) => { if (code !== 0) fail(new Error(`index worker thoát mã ${code}`)); });
      });
      if (!msg.ok) throw new Error(msg.error);
      indexing.last = msg.stats;
      indexing.error = null;
      if (msg.stats.indexed > 0) indexing.version += 1;
    } catch (error) {
      indexing.error = error.message;
    } finally {
      indexing.running = false;
      indexing.lastAt = Date.now();
    }
    if (queued) {
      const next = queued === 'all' ? undefined : [...queued.values()];
      queued = null;
      return runIndex(next);
    }
    return indexing;
  }
  /** Changes when an acm chat is created/updated (atomic writes re-create the file in the folder). */
  const chatsVersion = () => { try { return statSync(chatsDir(cfg())).mtimeMs; } catch { return 0; } };
  let lastSeen = Date.now();
  const cfg = () => {
    const c = loadConfig(env);
    if (!c) throw new HttpError(409, 'Chưa khởi tạo. Chạy: acm init');
    return c;
  };

  /* ---------- views ---------- */

  function profileView(c, state, p, chat) {
    const ps = state.profiles?.[p.name] ?? {};
    const s = resolveRunSettings(c, p, chat?.overrides);
    return {
      name: p.name,
      provider: p.provider,
      kind: kindOf(p),
      kindLabel: kindLabel(p),
      // signs in with an API key only (GLM, DeepSeek…); Gemini may use either
      apiKey: usesApiKey(p),
      hasKey: p.provider === 'gemini' || p.backend ? hasApiKey(p) : false,
      ...(p.provider === 'gemini' || p.backend ? { keyState: keyState(p) } : {}),
      ...(p.backend ? { baseUrl: p.baseUrl ?? BACKENDS[p.backend]?.baseUrl ?? null } : {}),
      enabled: p.enabled !== false,
      base: Boolean(p.base),
      priority: p.priority ?? 0,
      model: p.model ?? null,
      effort: p.effort ?? null,
      effective: { model: s.model, effort: s.effort },
      loggedIn: homeHasLogin(p),
      identity: accountIdentity(p, env),
      loggingIn: logins.has(p.name),
      unavailable: unavailableReason(c, state, p),
      cooldownUntil: ps.cooldownUntil || null,
      cooldownReason: ps.cooldownReason ?? null,
      needsLogin: Boolean(ps.needsLogin),
      lastUsedAt: ps.lastUsedAt ?? null,
      quota: ps.quota ?? null,
    };
  }

  function chatView(c, chat) {
    const state = loadState(env);
    const next = pickProfile(c, state, chat);
    const settings = next ? resolveRunSettings(c, next, chat.overrides) : null;
    return {
      ...chat,
      team: normalizeTeam(chat.team, c),
      running: running.has(chat.id),
      runningSince: turns.get(chat.id)?.startedAt ?? null,
      queued: readQueue(c, chat.id),
      flow: flows.view(chat.id),
      external: externalOf(chat.id),
      next: next ? { name: next.name, provider: next.provider, model: settings.model, effort: settings.effort } : null,
      permission: chat.overrides?.permission ?? null,
      attachBase: `/fa/${fileKey(chat.id)}/`,
      projectAccounts: projectAccounts(c, chat.cwd),
      projectCheck: projectCheck(c, chat.cwd),
      allowRules: chat.allowRules ?? [],
      recovery: next ? null : earliestRecovery(c, state),
    };
  }

  function overview() {
    const c = cfg();
    const state = loadState(env);
    const all = Object.entries(c.profiles).map(([name, p]) => ({ name, ...p }));
    const order = poolProfiles(c).map((p) => p.name);
    let index = null;
    if (existsSync(indexPath(c))) {
      const db = openHubIndex(c);
      try {
        index = { stats: indexStats(db), size: statSync(indexPath(c)).size };
      } finally {
        db.close();
      }
    }
    return {
      hub: c.hub,
      tokenSaver: c.tokenSaver ?? { mode: 'balanced' },
      nextSuggest: c.ui?.nextSuggest !== false,
      secretStore: sealsKeys(c),
      keysInFiles: keysLeftInFiles(c),
      learningWeek: learningSnapshot(c)?.weekly,
      providers: Object.fromEntries(Object.entries(PROVIDERS).map(([id, p]) => [id, {
        ...(id === 'codex' ? { askApproval: c.providers.codex?.askApproval === true } : {}),
        guarantees: permissionGuarantees(id, c.providers[id]),
        label: p.label, efforts: p.efforts, model: c.providers[id]?.model ?? null, effort: c.providers[id]?.effort ?? null,
      }])),
      profiles: all.sort((a, b) => {
        const ia = order.indexOf(a.name);
        const ib = order.indexOf(b.name);
        return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
      }).map((p) => profileView(c, state, p)),
      pool: c.pool,
      team: { mode: globalTeamMode(c), preset: c.team?.preset ?? 'default' },
      models: listModels(c, env),
      kinds: agentKinds(c),
      // env / headers may hold secrets: never sent to the page
      mcp: Object.entries(c.mcp.servers).map(([name, s]) => ({ name, url: s.url, command: s.command, args: s.args, targets: s.targets, enabled: s.enabled, imported: !!s.imported, origin: s.origin })),
      chrome: c.chrome,
      index: index ? { ...index, indexing: { ...indexing } } : { stats: [], indexing: { ...indexing } },
    };
  }

  /* ---------- routes ---------- */

  const flows = createFlows({ cfg, running, checks,
    start(id, { text, flow }) {
      const port = server.address()?.port;
      const c = cfg();
      streamTurn({ flow, acmBody: { text }, headers: { host: `127.0.0.1:${port}` }, socket: { localPort: port } }, null, c, loadChat(c, id)).catch(() => {});
      return running.has(id);
    },
    resume: (id) => { const port = server.address()?.port; return resumeInterrupted(id, `127.0.0.1:${port}`, port); } });
  const board = createBoard({ cfg, turns, approvals, checkOf: checks.quick, flowOf: flows.view });
  const remote = createRemote({ env, cfg, running, turns, sendAfterStop, approvals, enqueue, queueChanged, flushQueue, resendItem, resumeInterrupted, checkOf: checks.quick, port: () => server.address().port });

  async function api(req, res, url) {
    const parts = url.pathname.split('/').filter(Boolean).slice(1) // drop "api"
      .map((x) => { try { return decodeURIComponent(x); } catch { throw new HttpError(400, 'Đường dẫn không hợp lệ'); } });
    const method = req.method;
    const [a, b, c2] = parts;
    if (env.ACM_LEARNING_PILOT === '1' && method !== 'GET' &&
        ['profiles','library','mcp','transfer','remote'].includes(a)) {
      throw new HttpError(403, 'Manage shared profiles in the main ACM instance.');
    }

    if (a === 'team-experience') {
      // agent-team lessons per project (team-experience.mjs); local only, like learning
      if (!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
          req.headers['x-forwarded-for'] || req.headers.forwarded) throw new HttpError(403, 'Local only');
      const c = cfg();
      if (parts.length === 1 && method === 'GET') return sendJson(res, 200, { projects: allExperiences(c) });
      if (parts.length === 3 && method === 'DELETE') {
        const removed = forgetExperienceByKey(c, b, c2);
        if (!removed) throw new HttpError(404, 'Unknown experience');
        return sendJson(res, 200, { removed, projects: allExperiences(c) });
      }
      if (parts.length === 4 && method === 'POST' && ['mute', 'unmute'].includes(parts[3])) {
        if (!setExperienceMuted(c, b, c2, parts[3] === 'mute')) throw new HttpError(404, 'Unknown experience');
        return sendJson(res, 200, { projects: allExperiences(c) });
      }
      if (parts.length === 3 && method === 'PATCH') {
        const { lesson } = await readBody(req);
        let done;
        try { done = editExperience(c, b, c2, lesson); } catch (error) { throw new HttpError(422, error.message); }
        if (!done) throw new HttpError(404, 'Unknown experience');
        return sendJson(res, 200, { projects: allExperiences(c) });
      }
      throw new HttpError(404, 'Unknown team-experience action');
    }
    if (a === 'learning') {
      if (!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
          req.headers['x-forwarded-for'] || req.headers.forwarded) throw new HttpError(403, 'Local only');
      const routes = { status:'GET', settings:'PATCH', decisions:'POST', remember:'POST', forget:'POST', restore:'POST',
        previewHistory:'POST', importHistory:'POST', controlHistory:'POST' };
      if (parts.length !== 2 || routes[b] !== method) throw new HttpError(404, 'Unknown learning action');
      const c = cfg();
      const op=b==='status' && url.searchParams.has('progress')?'progress':b;
      const result = await learningRequest({...c,historyHub}, op, method === 'GET' ? {} : await readBody(req));
      if (result.error) throw new HttpError(result.error, result.error === 409 ? 'Refresh and retry' : 'Learning request failed');
      if (result.settings?.batchAt && ['controlHistory','importHistory'].includes(b)) void stopLearning.wake();
      return sendJson(res, 200, { ...result, hasMainHistory:!!historyHub, profiles:Object.keys(c.profiles) });
    }
    if (a === 'remote') {
      if (!b && method === 'GET') return sendJson(res, 200, remote.state());
      if (b && method === 'POST') {
        const body = await readBody(req);
        try { return sendJson(res, 200, await remote.command(b, body)); }
        catch (error) { throw new HttpError(400, error.message); }
      }
      throw new HttpError(404, 'Không có API này');
    }
    if (a === 'overview' && method === 'GET') return sendJson(res, 200, overview());
    if (a === 'token-saver' && method === 'PUT') {
      const { mode, profile, model, nextSuggest } = await readBody(req);
      const c = cfg();
      c.tokenSaver ??= { mode: 'balanced' };
      if (nextSuggest !== undefined) {
        if (typeof nextSuggest !== 'boolean') throw new HttpError(400, 'Invalid nextSuggest');
        c.ui = { ...c.ui, nextSuggest };
      } else if (profile !== undefined) {
        if (typeof profile !== 'string' || !Object.hasOwn(c.profiles, profile) ||
            (model !== null && (typeof model !== 'string' || !/^[a-z0-9][a-z0-9_./:@[\]-]{0,159}$/i.test(model)))) throw new HttpError(400, 'Invalid profile or model');
        const models = { ...c.tokenSaver.models, [profile]: model };
        if (model === null) delete models[profile];
        c.tokenSaver.models = models;
      } else {
        if (!saverModes.includes(mode)) throw new HttpError(400, 'Invalid token mode');
        c.tokenSaver.mode = mode;
      }
      saveConfig(c, env);
      return sendJson(res, 200, c.tokenSaver);
    }

    // API keys in the system's secret store or in files; turning it on is all of them or none
    if (a === 'secret-store' && method === 'PUT') {
      const { on } = await readBody(req);
      if (typeof on !== 'boolean') throw new HttpError(400, 'on?');
      const was = cfg().secretStore;
      const set = (value) => { const c = cfg(); if (value) c.secretStore = value; else delete c.secretStore; saveConfig(c, env); };
      const told = (list) => list.map((p) => `${p.name}: ${p.message}`).join('; ');
      set(on ? 'os' : null);
      const problems = await placeKeys(cfg);
      if (problems.length && on) {
        set(was);
        const stuck = await placeKeys(cfg);
        throw new HttpError(409, stuck.length ? `${told(problems)}. Đã tắt lại, nhưng chưa lấy ra được: ${told(stuck)}` : `${told(problems)}. Giữ nguyên như cũ, không mất key nào.`);
      }
      // off is off: a key the store does not give back stays there, and is used again once it does
      return sendJson(res, 200, { ...overview(), ...(problems.length ? { keyProblems: told(problems) } : {}) });
    }

    if (a === 'quota' && b === 'refresh' && method === 'POST') {
      await syncQuota({ force: true });
      return sendJson(res, 200, overview());
    }

    if (a === 'reset' && method === 'POST') {
      const c = cfg();
      const body = await readBody(req);
      const names = Array.isArray(body.names) && body.names.length ? body.names.filter((n) => c.profiles[n]) : poolProfiles(c).map((p) => p.name);
      const st = loadState(env);
      resetProfiles(st, names);
      saveState(st, env);
      // Re-ask the provider right away: otherwise the next background poll silently puts an account
      // that is really at its limit back to "tạm nghỉ" and Reset looks like it did nothing.
      await recheckQuota(c, names);
      return sendJson(res, 200, overview());
    }

    if (a === 'profiles' && !b && method === 'POST') {
      const c = cfg();
      const body = await readBody(req);
      const name = str(body.name, 41);
      if (!validProfileName(name)) throw new HttpError(400, 'Tên chỉ gồm chữ, số, . _ - (tối đa 41 ký tự)');
      const kindId = str(body.kind ?? body.provider, 20);
      let kind;
      try { kind = agentKind(kindId); } catch (error) { throw new HttpError(400, error.message); }
      const apiKey = body.apiKey == null ? '' : String(body.apiKey).trim();
      if (kind.backend && !apiKey) throw new HttpError(400, `${BACKENDS[kind.backend].label} cần API key`);
      if (kind.provider === 'gemini' && !apiKey) throw new HttpError(400, GEMINI_KEY_ONLY);
      if (kind.backend === 'custom' && !str(body.model, 100)) throw new HttpError(400, 'Dịch vụ tuỳ chỉnh cần tên model');
      const wantsLogin = Boolean(body.login && !kind.backend && !apiKey);
      try {
        await addProfileWithCli(c, { name, kind: kindId, apiKey: apiKey || undefined, baseUrl: str(body.baseUrl, 300) || undefined, model: kind.backend ? str(body.model, 100) || undefined : undefined }, { env, ensure, log: () => {} });
        missingBins.delete(c.providers[kind.provider]?.bin || PROVIDERS[kind.provider].bin);
      } catch (error) { throw new HttpError(400, error.message); }
      autoLibrary(cfg(), { env }); // skills + MCP already installed work for the new account at once
      if (wantsLogin) startLogin(name);
      return sendJson(res, 200, overview());
    }

    if (a === 'profiles' && b && c2 === 'key' && method === 'POST') {
      const c = cfg();
      const p = c.profiles[b];
      if (!p) throw new HttpError(404, `Không có tài khoản ${b}`);
      if (!p.backend && p.provider !== 'gemini') throw new HttpError(400, `${b} đăng nhập qua trình duyệt, không dùng API key`);
      const body = await readBody(req);
      try { checkApiKey(body.apiKey); } catch (error) { throw new HttpError(400, error.message); }
      const had = hasApiKey(p);
      try { await saveApiKey({ name: b, ...p }, body.apiKey, cfg); } catch (error) {
        throw new HttpError(409, `${error.message}. Chưa lưu key mới${had ? ', key cũ vẫn dùng được' : ''}. Thử lại, hoặc tắt kho bí mật trong Cài đặt rồi lưu.`);
      }
      const st = loadState(env);
      resetProfiles(st, [b]); // a new key: the old "needs login" / cooldown no longer applies
      saveState(st, env);
      return sendJson(res, 200, overview());
    }

    if (a === 'profiles' && b && c2 === 'reset-credit' && method === 'POST') {
      const c = cfg();
      const p = c.profiles[b];
      if (!p) throw new HttpError(404, `Không có tài khoản ${b}`);
      if (p.provider !== 'codex' || p.backend) throw new HttpError(400, `${b} không có lượt đặt lại giới hạn (chỉ tài khoản ChatGPT/Codex có)`);
      const body = await readBody(req);
      const idempotencyKey = str(body.idempotencyKey, 100);
      if (!/^[A-Za-z0-9-]{8,100}$/.test(idempotencyKey)) throw new HttpError(400, 'Thiếu mã idempotencyKey hợp lệ');
      if (redeeming.has(b)) throw new HttpError(409, `${b} đang dùng lượt đặt lại, chờ chút`);
      redeeming.add(b);
      let outcome;
      try {
        outcome = await consumeCodexResetCredit(c, { name: b, ...p }, { idempotencyKey });
      } catch (error) {
        throw new HttpError(502, `Codex không dùng được lượt đặt lại: ${error.message}`);
      } finally { redeeming.delete(b); }
      if (outcome === 'reset' || outcome === 'alreadyRedeemed') {
        const st = loadState(env);
        resetProfiles(st, [b]); // the provider cleared the limit: drop acm's own pause too
        saveState(st, env);
      }
      await recheckQuota(c, [b]);
      return sendJson(res, 200, { outcome, overview: overview() });
    }

    if (a === 'profiles' && b && c2 === 'login' && method === 'POST') {
      const c = cfg();
      if (!c.profiles[b]) throw new HttpError(404, `Không có tài khoản ${b}`);
      if (c.profiles[b].provider === 'gemini' && !hasApiKey(c.profiles[b])) throw new HttpError(400, GEMINI_KEY_ONLY);
      startLogin(b);
      return sendJson(res, 200, overview());
    }

    if (a === 'profiles' && b && c2 === 'rename' && method === 'POST') {
      const c = cfg();
      if (!c.profiles[b]) throw new HttpError(404, `Không có tài khoản ${b}`);
      if (logins.has(b)) throw new HttpError(409, `${b} đang đăng nhập, đổi tên sau khi xong`);
      const busy = [...running.keys()].some((id) => { try { return loadChat(c, id).current === b; } catch { return false; } });
      if (busy) throw new HttpError(409, `${b} đang chạy một lượt chat, đổi tên sau khi xong`);
      const body = await readBody(req);
      try { renameProfile(c, b, str(body.name, 41), { env }); } catch (error) { throw new HttpError(400, error.message); }
      return sendJson(res, 200, overview());
    }

    if (a === 'profiles' && b && !c2 && method === 'DELETE') {
      const c = cfg();
      if (!c.profiles[b]) throw new HttpError(404, `Không có tài khoản ${b}`);
      const gone = { name: b, ...c.profiles[b] };
      try { removeProfile(c, b, { env }); } catch (error) { throw new HttpError(400, error.message); }
      // only when you said so: without it the key stays, to be used again if the account comes back
      if (url.searchParams.get('key') === 'delete') await deleteApiKey(c, gone);
      return sendJson(res, 200, overview());
    }

    if (a === 'profiles' && b && method === 'PATCH') {
      const c = cfg();
      const p = c.profiles[b];
      if (!p) throw new HttpError(404, `Không có tài khoản ${b}`);
      const body = await readBody(req);
      if ('enabled' in body) p.enabled = Boolean(body.enabled);
      if ('model' in body) p.model = nullable(str(body.model, 100));
      if ('effort' in body) p.effort = nullable(body.effort) && normalizeEffort(p.provider, String(body.effort));
      if ('priority' in body && Number.isFinite(Number(body.priority))) p.priority = Number(body.priority);
      if ('baseUrl' in body && p.backend) {
        const url = cleanBaseUrl(body.baseUrl || BACKENDS[p.backend]?.baseUrl);
        if (!url) throw new HttpError(400, 'Địa chỉ API phải là https://…');
        p.baseUrl = url;
      }
      saveConfig(c, env);
      return sendJson(res, 200, overview());
    }

    if (a === 'providers' && b && method === 'PATCH') {
      const c = cfg();
      if (!c.providers[b]) throw new HttpError(404, `Không có nền tảng ${b}`);
      const body = await readBody(req);
      if ('model' in body) c.providers[b].model = nullable(str(body.model, 100));
      if ('effort' in body) c.providers[b].effort = nullable(body.effort) && normalizeEffort(b, String(body.effort));
      if (b === 'codex' && 'askApproval' in body) c.providers[b].askApproval = body.askApproval === true;
      saveConfig(c, env);
      return sendJson(res, 200, overview());
    }

    if (a === 'pool' && method === 'PATCH') {
      const c = cfg();
      const body = await readBody(req);
      if (Array.isArray(body.order)) c.pool.order = body.order.filter((n) => c.profiles[n]);
      if (['priority', 'least-used', 'reset-soon'].includes(body.strategy)) c.pool.strategy = body.strategy;
      for (const k of ['preferSameProvider', 'crossProvider']) if (k in body) c.pool[k] = Boolean(body[k]);
      if ('switchAtPercent' in body) c.pool.switchAtPercent = Math.min(100, Math.max(1, Number(body.switchAtPercent) || 98));
      if ('defaultCooldownMinutes' in body) c.pool.defaultCooldownMinutes = Math.max(1, Number(body.defaultCooldownMinutes) || 60);
      saveConfig(c, env);
      return sendJson(res, 200, overview());
    }

    if (a === 'team' && !b && method === 'PATCH') {
      // when chats run as a team (off | auto | always) and the template new chats start from
      const c = cfg();
      const body = await readBody(req);
      c.team = { ...(c.team ?? {}) };
      if ('mode' in body) {
        if (!TEAM_MODES.includes(body.mode)) throw new HttpError(400, 'Chế độ phải là off, auto hoặc always');
        c.team.mode = body.mode;
      }
      if ('preset' in body) {
        if (!teamPresets(c).some((p) => p.id === body.preset)) throw new HttpError(400, 'Không có mẫu nhóm này');
        c.team.preset = body.preset;
      }
      saveConfig(c, env);
      return sendJson(res, 200, overview());
    }

    if (a === 'library') {
      if (!b && method === 'GET') return sendJson(res, 200, scanLibrary(cfg(), env));
      const body = method === 'POST' ? await readBody(req) : {};
      if (b === 'apply' && method === 'POST') {
        const r = applyLibrary(cfg(), { env });
        return sendJson(res, 200, { skills: r.skills, mcp: r.mcp, failed: r.failed, warnings: r.warnings, report: r.report });
      }
      if (b === 'undo' && method === 'POST') return sendJson(res, 200, { ...undoLibrary(cfg(), { env }), report: scanLibrary(cfg(), env) });
      if (b === 'unignore' && method === 'POST') { unignoreMcp(cfg(), str(body.name, 100), env); return sendJson(res, 200, scanLibrary(cfg(), env)); }
      if (b === 'auto' && method === 'POST') return sendJson(res, 200, { auto: setLibraryAuto(cfg(), !!body.on, env) });
    }
    if (a === 'mcp') {
      const c = cfg();
      if (b === 'preset' && method === 'POST') {
        const body = await readBody(req);
        const s = presetServer(String(body.name ?? ''), c);
        addServer(c, s, env);
        syncAll(c);
        return sendJson(res, 200, overview());
      }
      if (b === 'sync' && method === 'POST') {
        syncAll(c);
        return sendJson(res, 200, overview());
      }
      if (b && method === 'DELETE') {
        removeServer(c, b, env);
        syncAll(c);
        return sendJson(res, 200, overview());
      }
    }

    if (a === 'browsers' && !b && method === 'GET') {
      return sendJson(res, 200, {
        browsers: await browserStatus(cfg(), env),
        kinds: Object.fromEntries(Object.entries(BROWSER_KINDS).map(([k, v]) => [k, v.label])),
        // profiles of your everyday Chrome / Edge, to name one (folder + display name only)
        profiles: Object.fromEntries(Object.entries(REAL_BROWSERS).filter(([, r]) => findBrowserExe(r.kind, env)).map(([k, r]) => [k, { label: r.name, list: realProfiles(r, env) }])),
      });
    }
    if (a === 'browsers' && !b && method === 'POST') {
      const body = await readBody(req);
      const c = cfg();
      let id;
      try { id = addBrowser(c, { name: body.name, kind: body.kind, profile: body.profile }, env); } catch (e) { throw new HttpError(400, e.message); }
      saveConfig(c, env);
      return sendJson(res, 200, { id, browsers: await browserStatus(c, env) });
    }
    if (a === 'browsers' && b?.startsWith('ext:') && !c2 && method === 'DELETE') {
      try { hub.forget(b.slice(4)); } catch (e) { throw new HttpError(404, e.message); }
      return sendJson(res, 200, { browsers: await browserStatus(cfg(), env) });
    }
    if (a === 'browsers' && b?.startsWith('ext:') && !c2 && method === 'PATCH') {
      const body = await readBody(req);
      try { hub.rename(b.slice(4), str(body.name ?? '', 60)); } catch (e) { throw new HttpError(404, e.message); }
      return sendJson(res, 200, { browsers: await browserStatus(cfg(), env) });
    }
    if (a === 'extension' && !b && method === 'POST') {
      // (re)write the extension folder and show it, plus the browser's extensions page
      const c = cfg();
      const dir = writeExtension(c, req.socket.localPort, env);
      saveConfig(c, env);
      const kind = str((await readBody(req)).kind ?? 'chrome', 10) === 'edge' ? 'edge' : 'chrome';
      const exe = findBrowserExe(kind, env);
      if (exe) spawn(exe, [kind === 'edge' ? 'edge://extensions' : 'chrome://extensions'], { detached: true, stdio: 'ignore' }).unref();
      if (process.platform === 'win32') spawn('explorer.exe', [dir], { detached: true, stdio: 'ignore' }).unref();
      return sendJson(res, 200, { dir });
    }
    if (a === 'extension' && !b && method === 'GET') return sendJson(res, 200, { dir: extensionDir(env) });
    if (a === 'browsers' && b && !c2 && method === 'DELETE') {
      const c = cfg();
      try { removeBrowser(c, b); } catch (e) { throw new HttpError(404, e.message); }
      saveConfig(c, env);
      return sendJson(res, 200, { browsers: await browserStatus(c, env) });
    }
    // acm driving a browser itself (the browser pane): tabs, screenshot, click / type / scroll
    if (a === 'browsers' && b && ['tabs', 'shot', 'act'].includes(c2)) {
      let br = allBrowsers(cfg(), env)[b];
      if (!br) throw new HttpError(404, 'Không có trình duyệt này');
      // a profile already linked to its extension goes through it (no prompt; no probe tab here)
      const viaExt = br.real && br.profile ? await routeViaExtension(br, hub, { probe: false, env }).catch(() => null) : null;
      const eb = viaExt ? allBrowsers(cfg(), env)[viaExt] : null;
      if (eb) br = { ...eb, name: br.name };
      let pt = browserPoint(br, env); // port, or { ws } for your everyday browser
      const up = br.real || br.ext ? Boolean(pt) : Boolean(await debugEndpoint(br.port));
      const off = () => new HttpError(409, br.ext ? `${br.name} chưa nối: mở trình duyệt / profile đó` : br.real ? `${br.name} chưa bật Remote debugging: bấm "Mở" rồi bật trong trang ${br.inspect}` : `${br.name} chưa mở`);
      try {
        // one profile of your everyday browser: only its tabs, new tabs open in it
        const ctx = up && br.profile ? (await profileContext(br, () => listTabs(pt, { all: true }), env)).context : null;
        const tabsOf = async () => (await listTabs(pt)).filter((t) => !ctx || t.context === ctx).map(({ ws, context, ...t }) => t);
        if (c2 === 'tabs' && method === 'GET') return sendJson(res, 200, { running: up, real: Boolean(br.real), ext: Boolean(br.ext), tabs: up ? await tabsOf() : [] });
        if (c2 === 'tabs' && method === 'POST') {
          const body = await readBody(req);
          if (!up) {
            if (br.real || br.ext) throw off();
            const r = await startBrowser(cfg(), b, env);
            if (!r.browser) throw new HttpError(502, r.warning ?? 'Trình duyệt chưa sẵn sàng');
          }
          const url = str(body.url ?? '', 4000);
          const tab = await newTab(pt, /^(https?:|about:blank$)/i.test(url) ? url : 'about:blank', { context: ctx });
          browserLog.add(str(body.chat, 40), br.name, { a: 'newtab', url: cleanUrl(tab.url || url) });
          return sendJson(res, 200, { tab });
        }
        if (!up) throw off();
        if (c2 === 'shot' && method === 'GET') return sendJson(res, 200, await screenshot(pt, str(url.searchParams.get('tab'), 100)));
        if (c2 === 'act' && method === 'POST') {
          const body = await readBody(req);
          const tab = str(body.tab, 100);
          const chatId = str(body.chat, 40);
          const pageOf = async () => {
            const t = (await listTabs(pt).catch(() => [])).find((x) => x.id === tab);
            return t ? { title: String(t.title ?? '').slice(0, 80) || undefined, url: cleanUrl(t.url) || undefined } : {};
          };
          if (body.action === 'close') {
            const ok = await closeTab(pt, tab);
            browserLog.add(chatId, br.name, { a: 'close' });
            return sendJson(res, 200, { ok });
          }
          if (body.action === 'activate') {
            const ok = await activateTab(pt, tab);
            browserLog.add(chatId, br.name, { a: 'activate', ...(await pageOf()) });
            return sendJson(res, 200, { ok });
          }
          const r = await browserAct(pt, tab, body);
          if (chatId) {
            const a = body.action;
            const step = a === 'navigate' ? { a, url: cleanUrl(r.url) }
              : a === 'type' ? { a, n: String(body.text ?? '').length }
                : a === 'key' ? { a, key: str(body.key, 20), ...(Array.isArray(body.mods) && body.mods.length ? { mods: body.mods.filter((m) => typeof m === 'string').slice(0, 4) } : {}) }
                  : a === 'click' ? { a, ...(Number(body.count) > 1 ? { count: 2 } : {}), ...(await pageOf()) }
                    : a === 'scroll' ? { a, ...(await pageOf()) }
                      : { a };
            browserLog.add(chatId, br.name, step);
          }
          return sendJson(res, 200, r);
        }
      } catch (e) {
        if (e instanceof HttpError) throw e;
        throw new HttpError(400, e.message);
      }
    }
    if (a === 'browsers' && b && c2 === 'disconnect' && method === 'POST') {
      // drop acm's link to your everyday browser; the next use connects (and asks you) again
      const br = allBrowsers(cfg(), env)[b];
      if (!br?.real) throw new HttpError(400, 'Chỉ dùng cho trình duyệt hằng ngày');
      const pt = browserPoint(br, env);
      if (pt) disconnectCdp(pt);
      forgetContexts(br.parent ?? br.id);
      return sendJson(res, 200, { ok: true });
    }
    if (a === 'browsers' && b && c2 === 'test' && method === 'POST') {
      // "Kiểm tra": connect now and count the tabs (an everyday browser asks you to allow)
      let br = allBrowsers(cfg(), env)[b];
      if (!br) throw new HttpError(404, 'Không có trình duyệt này');
      // the agent's browser tool: already on this machine, or fetched by npx on its first run
      const tool = localPackageBin('chrome-devtools-mcp@latest', { env }) ? 'ready' : 'download';
      if (br.ext && !br.connected) {
        // asleep or just started: give the extension the time it takes to reconnect by itself
        if (!(await hub.waitFor(br.ext, EXT_WAIT_MS))) throw new HttpError(409, `${br.name} chưa nối với ACVX sau ${EXT_WAIT_MS / 1000} giây: mở trình duyệt / profile đó và kiểm tra extension ACVX đang bật`);
        br = allBrowsers(cfg(), env)[b] ?? br;
      }
      const pt = browserPoint(br, env);
      if (!pt) throw new HttpError(409, br.real ? `${br.name} chưa bật Remote debugging (trang ${br.inspect})` : `${br.name} chưa nối với ACVX`);
      if (!br.real && !br.ext && !(await debugEndpoint(pt))) throw new HttpError(409, `${br.name} chưa mở: bấm "Mở"`);
      try { return sendJson(res, 200, { ok: true, tabs: (await listTabs(pt)).length, tool }); } catch (e) { throw new HttpError(502, e.message); }
    }
    if (a === 'browsers' && b && c2 === 'open' && method === 'POST') {
      try { return sendJson(res, 200, await startBrowser(cfg(), b, env)); } catch (e) { throw new HttpError(400, e.message); }
    }
    if (a === 'chrome' && method === 'POST') {
      const c = cfg();
      const r = await startChrome(c, env);
      return sendJson(res, 200, r);
    }
    if (a === 'chrome' && method === 'GET') {
      const info = await debugEndpoint(cfg().chrome?.port ?? 9222);
      return sendJson(res, 200, { running: Boolean(info), browser: info?.Browser ?? null });
    }

    if (a === 'history') {
      const c = cfg();
      if (!existsSync(indexPath(c))) return sendJson(res, 200, { indexed: false, rows: [] });
      const db = openHubIndex(c);
      try {
        const q = url.searchParams.get('q')?.trim();
        const provider = url.searchParams.get('provider') || undefined;
        const rows = q ? searchMessages(db, q, { provider, limit: 40, marks: ['\u0001', '\u0002'] }) : recentSessions(db, { provider, limit: 40 });
        const titles = claudeAppTitles(env);
        for (const r of rows) { const t = r.provider === 'claude' ? titles.get(r.id) : null; if (t) r.title = t.title; }
        return sendJson(res, 200, { indexed: true, rows });
      } finally {
        db.close();
      }
    }

    if (a === 'timings' && method === 'DELETE') { clearTimings(env); return sendJson(res, 200, { ok: true }); }
    if (a === 'timings' && method === 'POST') { // what became of a suggested next message
      const { hint, measure } = await readBody(req);
      if (typeof measure === 'boolean') { const c = cfg(); c.ui = { ...(c.ui ?? {}), measure }; saveConfig(c, env); }
      else if (['shown', 'tab', 'sent', 'edited', 'dismissed', 'typed'].includes(hint)) { if (cfg().ui?.measure !== false) countEvent(`hint-${hint}`, { env }); }
      else throw new HttpError(400, 'hint?');
      return sendJson(res, 200, { ok: true });
    }
    if (a === 'timings' && method === 'GET') return sendJson(res, 200, { ...timingStats({ env, days: Math.min(365, Math.max(1, Number(url.searchParams.get('days')) || 30)) }), on: cfg().ui?.measure !== false });
    if (a === 'diagnostics' && method === 'GET') return sendJson(res, 200, diagnostics(cfg(), { env }));
    if (a === 'unconfirmed' && method === 'GET') { // which chats have a message the agent may not have: for you, so not in what diagnostics saves
      const c = cfg();
      return sendJson(res, 200, { chats: listChats(c).filter((x) => readQueue(c, x.id).some((q) => q.state === 'unknown')).map((x) => ({ id: x.id, title: x.title || x.id.slice(0, 8) })) });
    }
    if (a === 'stats' && method === 'GET') {
      const days = Number(url.searchParams.get('days')) || 30;
      return sendJson(res, 200, usageStats(cfg(), { days: Math.min(365, Math.max(1, days)) }));
    }
    if (a === 'team-copies') {
      // copies of a project a team left behind (team-copies.mjs): only listed, shown, or deleted one by one
      const c = cfg();
      if (!b && method === 'GET') return sendJson(res, 200, { copies: listCopies(c) });
      if (!copyPath(c, b)) throw new HttpError(404, 'Không còn bản sao này');
      if (c2 === 'diff' && method === 'GET') return sendJson(res, 200, await copyDiff(c, b, { env }));
      if (c2 === 'restore' && method === 'GET') return sendJson(res, 200, await restorePlan(c, b, { env }));
      if (c2 === 'restore' && method === 'POST') {
        const { files } = await readBody(req);
        const { project, chat: of } = await restorePlan(c, b, { env });
        const free = () => { if ([...turns.values()].some((t) => t.cwd === normCwd(project))) throw new HttpError(409, 'Đang có lượt chạy trong thư mục dự án. Chờ xong rồi đưa vào.'); };
        free();
        // a change like a turn's: shown in the chat it came from, and undone from there
        let owner = null;
        try { const found = of ? loadChat(c, of) : null; if (found && normCwd(found.cwd) === normCwd(project)) owner = found; } catch { /* that chat is gone */ }
        const pre = owner && c.checkpoints?.enabled !== false && snapshotAllowed(project) ? await cpSnapshot(c, project, `acm: trước khi đưa bản sao ${b} vào`, { env }).catch(() => null) : null;
        free(); // the snapshot took a moment
        const done = await restoreCopy(c, b, { env, files });
        let undo = false;
        if (pre) {
          try {
            const post = await cpSnapshot(c, project, `acm: sau khi đưa bản sao ${b} vào`, { env });
            const cp = await turnChanges(c, project, pre, post, { ok: true, copy: b, idx: readChatTranscript(c, of).length - 1 });
            const fresh = loadChat(c, of);
            if (cp) { fresh.checkpoints = [...(fresh.checkpoints ?? []), cp].slice(-50); saveChat(c, fresh); undo = true; }
          } catch { /* the files are in; only the way back is missing, which the answer says */ }
        }
        return sendJson(res, 200, { ...done, undo, copies: listCopies(c) });
      }
      if (!c2 && method === 'DELETE') {
        const gone = await deleteCopy(c, b, { env, files: Number(url.searchParams.get('files') ?? 0) }); // none told: only one without changes goes
        return sendJson(res, 200, { copies: listCopies(c), saved: gone.saved ?? null });
      }
      throw new HttpError(404, 'Không có thao tác này');
    }
    if (a === 'team-presets') {
      // workflow templates for agent teams: built-in ones and yours (acm.json teamPresets)
      const c = cfg();
      if (!b && method === 'GET') return sendJson(res, 200, { presets: teamPresets(c) });
      if (!b && method === 'POST') {
        const body = await readBody(req);
        let preset;
        try { preset = saveTeamPreset(c, body.name, body.team); } catch (e) { throw new HttpError(400, e.message); }
        saveConfig(c, env);
        return sendJson(res, 200, { preset, presets: teamPresets(c) });
      }
      if (b && method === 'PUT') {
        const body = await readBody(req);
        let preset;
        try { preset = updateTeamPreset(c, b, { name: body.name, team: body.team }); } catch (e) { throw new HttpError(400, e.message); }
        saveConfig(c, env);
        return sendJson(res, 200, { preset, presets: teamPresets(c) });
      }
      if (b && method === 'DELETE') {
        try { deleteTeamPreset(c, b); } catch (e) { throw new HttpError(400, e.message); }
        saveConfig(c, env);
        return sendJson(res, 200, { presets: teamPresets(c) });
      }
    }
    if (a === 'workflows') {
      const c = cfg();
      const lang = str(url.searchParams.get('lang') ?? '', 5) || 'vi';
      if (method !== 'GET') {
        try {
          if (method === 'POST' && !b) putWorkflow(c, await readBody(req));
          else if (method === 'PUT' && b) putWorkflow(c, await readBody(req), b);
          else if (method === 'DELETE' && b) dropWorkflow(c, b);
          else throw new HttpError(404, 'Thao tác không hỗ trợ');
        } catch (e) { throw e instanceof HttpError ? e : new HttpError(400, e.message); }
        saveConfig(c, env);
      }
      return sendJson(res, 200, { workflows: flows.list(lang) });
    }
    if (a === 'projects' && !b && method === 'GET') {
      return sendJson(res, 200, listProjects(cfg(), { includeTemp: url.searchParams.get('temp') === '1', includeHidden: url.searchParams.get('hidden') === '1' }));
    }
    // the project's own check command, and those its files suggest (nothing is run)
    if (a === 'projects' && b === 'check' && method === 'GET') {
      const cwd = str(url.searchParams.get('cwd'), 1000);
      if (!cwd) throw new HttpError(400, 'Thiếu thư mục');
      return sendJson(res, 200, { check: projectCheck(cfg(), cwd), suggest: suggestChecks(cwd) });
    }
    // the user's own tree of nhóm (cha › con › …) that project folders are filed under
    if (a === 'projects' && b === 'folders') {
      const id = c2 ? str(c2, 40) : null;
      const bad = (fn) => { try { return fn(); } catch (e) { throw new HttpError(400, e.message); } };
      if (!id && method === 'GET') return sendJson(res, 200, { folders: listFolders(cfg()) });
      if (!id && method === 'POST') {
        const body = await readBody(req);
        return sendJson(res, 200, bad(() => createFolder(cfg(), { name: str(body.name, 200) ?? '', parent: body.parent ? str(body.parent, 40) : null })));
      }
      if (!id && method === 'PATCH') {
        const body = await readBody(req);
        if (!Array.isArray(body.order)) throw new HttpError(400, 'Thiếu thứ tự nhóm');
        return sendJson(res, 200, { order: setFolderOrder(cfg(), body.order.slice(0, 1000).map((x) => str(x, 40))) });
      }
      if (id && method === 'PATCH') {
        const body = await readBody(req);
        const patch = {};
        if ('name' in body) patch.name = str(body.name, 200) ?? '';
        if ('parent' in body) patch.parent = body.parent ? str(body.parent, 40) : null;
        return sendJson(res, 200, bad(() => updateFolder(cfg(), id, patch)));
      }
      if (id && method === 'DELETE') return sendJson(res, 200, bad(() => deleteFolder(cfg(), id)));
    }
    if (a === 'projects' && !b && method === 'PATCH') {
      const body = await readBody(req);
      if ('hidden' in body && (body.cwd || body.session)) {
        const c = cfg();
        let removed = 0;
        // hiding a group can also delete its acm chats (moved to the trash, restorable)
        if (body.cwd && body.hidden && body.deleteChats) {
          const key = normCwd(str(body.cwd, 1000));
          for (const ch of listChats(c).filter((x) => normCwd(x.cwd) === key)) {
            if (running.has(ch.id)) continue;
            deleteChat(c, ch.id);
            relay.forget(ch.id);
            removed++;
          }
        }
        return sendJson(res, 200, { hidden: setHidden(c, { cwd: body.cwd ? str(body.cwd, 1000) : null, session: body.session ? str(body.session, 100) : null, hidden: !!body.hidden }), removed });
      }
      if (Array.isArray(body.order)) return sendJson(res, 200, { order: setProjectOrder(cfg(), body.order.slice(0, 2000).map((x) => str(x, 1000))) });
      const cwd = str(body.cwd, 1000);
      if (!cwd) throw new HttpError(400, 'Thiếu thư mục');
      if ('folder' in body) {
        try { return sendJson(res, 200, { folder: setProjectFolder(cfg(), cwd, body.folder ? str(body.folder, 40) : null) }); } catch (e) { throw new HttpError(400, e.message); }
      }
      if (body.accounts && typeof body.accounts === 'object') {
        const use = Array.isArray(body.accounts.use) ? body.accounts.use.map((n) => str(n, 100)) : [];
        return sendJson(res, 200, { accounts: setProjectAccounts(cfg(), cwd, { use, only: !!body.accounts.only }) });
      }
      if ('check' in body) {
        const k = body.check && typeof body.check === 'object' ? body.check : null;
        try { return sendJson(res, 200, { check: setProjectCheck(cfg(), cwd, k) }); } catch (e) { throw new HttpError(400, e.message); }
      }
      return sendJson(res, 200, { name: setProjectName(cfg(), cwd, body.name ?? '') });
    }
    if (a === 'projects' && !b && method === 'POST') {
      const body = await readBody(req);
      return sendJson(res, 200, addProject(cfg(), str(body.cwd, 1000), body.name ?? ''));
    }
    if (a === 'transfer') {
      if (!b && method === 'GET') return sendJson(res, 200, transfer);
      if (b === 'pick' && method === 'POST') {
        const body = await readBody(req);
        return sendJson(res, 200, { path: await pickPackFile({ save: Boolean(body.save), name: str(body.name ?? '', 200) ?? '' }) });
      }
      if (b === 'export' && method === 'POST') {
        const body = await readBody(req);
        const path = str(body.path, 1000);
        if (!path || !isAbsolute(path)) throw new HttpError(400, 'Cần đường dẫn đầy đủ của file sẽ lưu');
        const c = cfg();
        startTransfer('export', path, (onProgress) => exportPack(c, path, { native: Boolean(body.native), overwrite: Boolean(body.overwrite), onProgress }));
        return sendJson(res, 202, transfer);
      }
      if (b === 'inspect' && method === 'POST') {
        const body = await readBody(req);
        const path = str(body.path, 1000);
        if (!path || !isAbsolute(path)) throw new HttpError(400, 'Cần đường dẫn đầy đủ của file');
        const man = await inspectPack(path).catch((e) => { throw new HttpError(400, e.message); });
        const c = cfg();
        const profiles = (man.profiles ?? []).map((p) => {
          if (c.profiles[p.name]) return { name: p.name, provider: p.provider, action: 'same' };
          const base = p.base ? Object.entries(c.profiles).find(([, x]) => x.provider === p.provider && x.base) : null;
          return base ? { name: p.name, provider: p.provider, action: 'map', to: base[0] } : { name: p.name, provider: p.provider, action: 'create' };
        });
        const { claudeDirs, roots, ...rest } = man;
        return sendJson(res, 200, { ...rest, profiles, map: suggestMap(man) });
      }
      if (b === 'import' && method === 'POST') {
        const body = await readBody(req);
        const path = str(body.path, 1000);
        if (!path || !isAbsolute(path)) throw new HttpError(400, 'Cần đường dẫn đầy đủ của file');
        const map = (Array.isArray(body.map) ? body.map : []).slice(0, 200).map((m) => ({ from: str(m?.from, 1000) ?? '', to: str(m?.to, 1000) ?? '' }));
        const c = cfg();
        startTransfer('import', path, (onProgress) => importPack(c, path, { map, native: body.native !== false, env, onProgress }));
        return sendJson(res, 202, transfer);
      }
    }
    if (a === 'pick-folder' && method === 'POST') {
      const body = await readBody(req);
      return sendJson(res, 200, { path: await pickFolder(str(body.start ?? '', 1000)) });
    }
    if (a === 'projects' && b === 'items' && method === 'GET') {
      const cwd = url.searchParams.get('cwd');
      if (!cwd) throw new HttpError(400, 'Thiếu thư mục');
      const lim = Number.parseInt(url.searchParams.get('limit') ?? '', 10);
      const r = projectItems(cfg(), cwd, { includeHidden: url.searchParams.get('hidden') === '1', ...(lim > 0 ? { limit: Math.min(lim, 300) } : {}) });
      for (const it of r.items) if (it.type === 'chat') { it.running = running.has(it.id); it.external = externalOf(it.id); }
      return sendJson(res, 200, r);
    }
    if (a === 'index' && b === 'status' && method === 'GET') {
      // cheap: the page polls this every few seconds to follow history live
      return sendJson(res, 200, { version: indexing.version, running: indexing.running, lastAt: indexing.lastAt, chats: chatsVersion(),
        waiting: approvals.size, // steps that wait for your answer, in any chat
        // which chats run now (here or outside acm): the page refreshes its lists when this changes
        live: [...[...running.keys()].map((id) => `r:${id}`), ...activeNativeChats().filter((id) => externalOf(id)).map((id) => `x:${id}`)].sort().join(',') });
    }
    if (a === 'index' && method === 'POST') {
      const body = await readBody(req);
      if (body.wait) await runIndex(); else runIndex();
      return sendJson(res, 200, { ...indexing });
    }

    if (a === 'import' && method === 'POST') {
      const body = await readBody(req);
      const id = str(body.id, 80);
      if (!id) throw new HttpError(400, 'Thiếu id phiên');
      const existing = chatForSession(cfg(), id);
      if (existing) return sendJson(res, 200, { chat: chatView(cfg(), existing), messages: 0, existing: true });
      // a Codex copy of a Claude session: open the original (full history, resumes natively)
      const r = await importSession(cfg(), originalOf(cfg(), id) ?? id);
      return sendJson(res, 200, { chat: chatView(cfg(), r.chat), messages: r.messages });
    }

    if (a === 'chats' && !b) {
      const c = cfg();
      if (method === 'GET') return sendJson(res, 200, listChats(c).map((x) => ({ id: x.id, title: x.title, branch: Boolean(x.branchOf), cwd: x.cwd, current: x.current, updatedAt: x.updatedAt, running: running.has(x.id), external: externalOf(x.id) })));
      if (method === 'POST') {
        const body = await readBody(req);
        const cwd = resolve(str(body.cwd, 1000) || process.cwd());
        if (!existsSync(cwd)) throw new HttpError(400, `Thư mục không tồn tại: ${cwd}`);
        const chat = createChat(c, { cwd, profile: null });
        return sendJson(res, 200, chatView(c, chat));
      }
    }

    if (a === 'board' && !b && method === 'GET') return sendJson(res, 200, board.view());
    if (a === 'trash' && !b && method === 'GET') return sendJson(res, 200, listTrash(cfg()));
    if (a === 'trash' && b === 'restore' && method === 'POST') {
      const body = await readBody(req);
      const chat = restoreChat(cfg(), str(body.key, 80));
      return sendJson(res, 200, { chat: chatView(cfg(), chat) });
    }
    if (a === 'chats' && b) {
      const c = cfg();
      const chat = loadChat(c, b);
      if (!c2 && method === 'GET') {
        if (!running.has(chat.id)) await syncChatFromNative(c, chat).catch(() => 0); // latest native messages
        return sendJson(res, 200, { chat: chatView(c, chat), transcript: readChatTranscript(c, chat.id) });
      }
      if (c2 === 'handoff' && method === 'GET') {
        const all = readChatTranscript(c, chat.id);
        const { text, missing } = handoffEntries(c, chat, all);
        return sendJson(res, 200, { text, missing, limits: allLimits(all, chat.keep), own: Boolean(chat.keep) });
      }
      if (c2 === 'suggest' && method === 'GET') return sendJson(res, 200, { suggestion: suggestAgent(c, loadState(env), chat) });
      if (!c2 && method === 'PATCH') {
        const body = await readBody(req);
        if ('title' in body) chat.title = nullable(str(body.title, 120));
        // your own list of limits for an agent that takes over; null: found in your messages again
        if ('keep' in body) {
          if (typeof body.keep === 'string') chat.keep = { text: body.keep.trim().slice(0, 4000), at: Date.now() }; else delete chat.keep;
        }
        if ('saver' in body) {
          if (body.saver === null) delete chat.overrides.saver;
          else if (saverModes.includes(body.saver)) chat.overrides.saver = body.saver;
          else throw new HttpError(400, 'Invalid token mode');
        }
        if ('tokenBudget' in body) {
          if (!Number.isSafeInteger(body.tokenBudget) || body.tokenBudget < 0) throw new HttpError(400, 'Invalid token budget');
          chat.overrides.tokenBudget = body.tokenBudget;
        }
        if ('profile' in body) {
          if (body.profile && !c.profiles[body.profile]) throw new HttpError(400, `Không có tài khoản ${body.profile}`);
          chat.pinned = Boolean(body.profile);
          if (body.profile) chat.current = body.profile;
        }
        if ('permission' in body) {
          if (PERMISSION_MODES[body.permission]) chat.overrides.permission = body.permission; else delete chat.overrides.permission;
        }
        if ('browser' in body) {
          const had = chat.browser;
          if (body.browser && allBrowsers(c, env)[body.browser]) chat.browser = body.browser; else delete chat.browser;
          if (chat.browser !== had) relay.forget(chat.id);
        }
        if (Array.isArray(body.allowRules)) chat.allowRules = body.allowRules.map((r) => str(r, 200)).filter(Boolean).slice(0, 100);
        if (body.team && typeof body.team === 'object') {
          if ('mode' in body.team && !['inherit', ...TEAM_MODES].includes(body.team.mode)) throw new HttpError(400, 'Chế độ nhóm không hợp lệ');
          if ('preset' in body.team) {
            // a chat picks a team by name; its setup lives in settings. null: settings' default team
            const id = body.team.preset || null;
            if (id && !teamPresets(c).some((p) => p.id === id)) throw new HttpError(400, 'Không có nhóm này');
            chat.team = { mode: body.team.mode ?? 'inherit', ...(id ? { preset: id } : {}) };
          } else {
            // saved without what is worked out from settings (effective, enabled): those follow settings
            const { effective, enabled, custom, preset, ...t } = normalizeTeam({ ...normalizeTeam(chat.team, c), ...body.team }, c);
            chat.team = preset ? { mode: t.mode, preset } : t;
          }
        }
        if (body.overrides && typeof body.overrides === 'object') {
          for (const [prov, o] of Object.entries(body.overrides)) {
            if (!PROVIDERS[prov] || !o || typeof o !== 'object') continue;
            const cur = (chat.overrides.byProvider[prov] ??= {});
            if ('model' in o) { const m = nullable(str(o.model, 100)); if (m) cur.model = m; else delete cur.model; }
            if ('effort' in o) { if (nullable(o.effort)) cur.effort = normalizeEffort(prov, String(o.effort)); else delete cur.effort; }
          }
        }
        saveChat(c, chat);
        return sendJson(res, 200, { chat: chatView(c, chat) });
      }
      if (!c2 && method === 'DELETE') {
        if (url.searchParams.has('ifEmpty')) {
          // Recheck the original revision synchronously before moving anything to trash.
          const paths = chatPaths(c, chat.id);
          if (chat.id !== b || chat.updatedAt !== url.searchParams.get('ifEmpty') ||
              running.has(chat.id) || externalOf(chat.id) || chat.title || chat.imported ||
              chat.current || chat.schedules?.length || Object.keys(chat.vendors ?? {}).length ||
              existsSync(paths.transcript) || existsSync(paths.queue)) {
            return sendJson(res, 200, { skipped: true });
          }
        }
        if (running.has(chat.id)) throw new HttpError(409, 'Chat đang chạy, dừng nó trước');
        relay.forget(chat.id);
        return sendJson(res, 200, deleteChat(c, chat.id));
      }
      if (c2 === 'branch' && method === 'POST') {
        // Rẽ nhánh / Thử lại / Sửa tin: a new chat with the messages before (or up to the end of the reply
        // to) one of your messages. `at` and `ts` name that message, so a list that changed since is refused.
        const body = await readBody(req);
        const entries = readChatTranscript(c, chat.id);
        const at = Number(body.at);
        const e = Number.isSafeInteger(at) ? entries[at] : null;
        if (!e || e.role !== 'user' || e.ts !== body.ts) throw new HttpError(409, 'Tin này đã đổi, mở lại chat rồi thử lại');
        let upto = at;
        if (body.keep === 'reply') for (upto = at + 1; upto < entries.length && entries[upto].role !== 'user'; upto += 1) { /* through the reply */ }
        const branch = branchChat(c, chat, upto);
        const ids = entries.slice(0, Math.max(upto, at + 1)).flatMap((x) => (Array.isArray(x.attachments) ? x.attachments.map((a) => a?.id) : []));
        copyAttachments(c, chat.id, branch.id, ids);
        return sendJson(res, 200, { chat: chatView(c, branch), message: { text: e.text, attachments: e.attachments ?? [] } });
      }
      if (c2 === 'painted' && method === 'POST') {
        const { ms, turn: of } = await readBody(req);
        if (!Number.isFinite(ms) || ms < 0 || ms > 86_400_000) throw new HttpError(400, 'ms?');
        const turn = turns.get(chat.id);
        // only for the very turn the page means: the next one may be running already
        if (unpainted.has(of)) unpainted.get(of)(ms); else if (turn && turn.id === of) turn.painted ??= ms;
        return sendJson(res, 200, { ok: true });
      }
      if (c2 === 'approval' && method === 'POST') {
        const body = await readBody(req);
        const a = approvals.get(str(body.id, 40));
        if (!a || a.chatId !== chat.id) throw new HttpError(404, 'Yêu cầu duyệt này đã hết hạn');
        if (body.allow && body.always && a.rule) {
          const fresh = loadChat(c, chat.id);
          fresh.allowRules = [...new Set([...(fresh.allowRules ?? []), a.rule])].slice(0, 100);
          saveChat(c, fresh);
        }
        a.finish(body.allow ? { allow: true, always: Boolean(body.always && a.rule), byUser: true } : { allow: false, byUser: true, message: str(body.message ?? '', 500) || 'Người dùng đã từ chối thao tác này.' });
        return sendJson(res, 200, { ok: true });
      }
      if (c2 === 'fs' && method === 'GET') {
        const d = describe(chat.cwd, url.searchParams.get('path') ?? '');
        return sendJson(res, 200, { ...d, root: chat.cwd, url: d.dir ? null : fileUrl(chat.id, d.rel) });
      }
      if (c2 === 'sheet' && method === 'GET') {
        const { abs } = resolveInside(chat.cwd, url.searchParams.get('path') ?? '');
        if (statSync(abs).size > 40 * 1024 * 1024) throw new HttpError(413, 'File Excel quá lớn để xem trước (trên 40 MB)');
        try { return sendJson(res, 200, { sheets: readXlsx(readFileSync(abs)) }); } catch (e) { throw new HttpError(422, `Không đọc được file Excel: ${e.message}`); }
      }
      if (c2 === 'file' && method === 'PUT') {
        // the viewer's editor (and "Add instructions"): text files inside the project only
        if (running.has(chat.id)) throw new HttpError(409, 'Agent đang chạy trong chat này, đợi xong rồi sửa');
        const body = await readBody(req);
        return sendJson(res, 200, saveText(chat.cwd, str(body.path, 1000) ?? '', body.text, { mtime: body.mtime ?? null, create: Boolean(body.create) }));
      }
      if (c2 === 'env' && method === 'GET') {
        // the "Environment" box: instruction files, Claude memory, files the agents wrote
        const has = (p) => { try { return existsSync(join(chat.cwd, p)); } catch { return false; } };
        const instructions = ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md', '.claude/CLAUDE.md'].map((name) => ({ name, exists: has(name) })).filter((x, i) => x.exists || i < 2);
        const memDir = join(c.hub, 'claude', 'projects', String(chat.cwd ?? '').replace(/[^A-Za-z0-9]/g, '-'), 'memory');
        let memory = [];
        try { memory = readdirSync(memDir).filter((f) => f.endsWith('.md')); } catch { /* none */ }
        const seen = new Map();
        for (const e of readChatTranscript(c, chat.id)) {
          for (const f of e.flow ?? []) {
            if (f.k !== 'tool' || !f.detail || !/^(Write|Edit|MultiEdit|NotebookEdit|edit)$/.test(f.name)) continue;
            for (const p of (f.name === 'edit' ? f.detail.split(', ') : [f.detail])) {
              if (!p || p.endsWith('…')) continue;
              seen.delete(p);
              seen.set(p, { path: p, tool: f.name, at: e.ts });
            }
          }
        }
        return sendJson(res, 200, { instructions, memory: { count: memory.length, dir: memDir }, outputs: [...seen.values()].reverse().slice(0, 100) });
      }
      if (c2 === 'memory' && method === 'GET') {
        const memDir = join(c.hub, 'claude', 'projects', String(chat.cwd ?? '').replace(/[^A-Za-z0-9]/g, '-'), 'memory');
        let files = [];
        try {
          const names = readdirSync(memDir).filter((f) => f.endsWith('.md'));
          names.sort((a, b) => (a === 'MEMORY.md' ? -1 : b === 'MEMORY.md' ? 1 : a.localeCompare(b)));
          files = names.slice(0, 100).map((name) => ({ name, text: readFileSync(join(memDir, name), 'utf8').slice(0, 20_000) }));
        } catch { /* none */ }
        return sendJson(res, 200, { files });
      }
      if (c2 === 'office' && method === 'GET') {
        const { abs, rel } = resolveInside(chat.cwd, url.searchParams.get('path') ?? '');
        if (statSync(abs).size > 80 * 1024 * 1024) throw new HttpError(413, 'File quá lớn để xem trước (trên 80 MB)');
        const imgUrl = (part) => `${fileUrl(chat.id, rel)}?part=${encodeURIComponent(part)}`;
        try {
          const buf = readFileSync(abs);
          return sendJson(res, 200, /\.pptx$/i.test(abs) ? readPptx(buf, { imgUrl }) : readDocx(buf, { imgUrl }));
        } catch (e) { throw new HttpError(422, `Không đọc được file: ${e.message}`); }
      }
      if (c2 === 'open' && method === 'POST') {
        const body = await readBody(req);
        const { abs } = resolveInside(chat.cwd, body.path);
        // Open with the default app (documents and media only, never programs), or show it in Explorer.
        const isDir = statSync(abs).isDirectory();
        if (!body.reveal && !isDir && !/\.(docx?|xlsx?|xlsm|pptx?|pdf|odt|ods|odp|rtf|csv|txt|md|png|jpe?g|gif|webp|bmp|svg|mp4|webm|mov|mkv|avi|mp3|wav|m4a|flac|html?)$/i.test(abs)) {
          throw new HttpError(400, 'Chỉ mở được tài liệu, ảnh và video bằng ứng dụng ngoài');
        }
        const args = body.reveal && !isDir ? [`/select,${abs}`] : [abs];
        spawn('explorer.exe', args, { detached: true, stdio: 'ignore', windowsHide: false }).unref();
        return sendJson(res, 200, { ok: true });
      }
      if (c2 === 'schedules') {
        // scheduled messages of this chat: POST adds, PATCH <id> changes or switches, DELETE <id> removes
        const fresh = loadChat(c, chat.id);
        const list = Array.isArray(fresh.schedules) ? fresh.schedules : [];
        const body = method === 'POST' || method === 'PATCH' ? await readBody(req) : {};
        try {
          if (method === 'POST' && !parts[3]) {
            if (list.length >= MAX_SCHEDULES) throw new Error(`Tối đa ${MAX_SCHEDULES} lịch mỗi chat`);
            list.push(normalizeSchedule(body));
          } else if (method === 'PATCH' && parts[3]) {
            const i = list.findIndex((s) => s.id === parts[3]);
            if (i < 0) throw new HttpError(404, 'Không còn lịch này');
            list[i] = normalizeSchedule({ ...list[i], ...body }, list[i]);
          } else if (method === 'DELETE' && parts[3]) {
            const i = list.findIndex((s) => s.id === parts[3]);
            if (i < 0) throw new HttpError(404, 'Không còn lịch này');
            list.splice(i, 1);
          } else throw new HttpError(405, 'Method không hỗ trợ');
        } catch (e) { throw e instanceof HttpError ? e : new HttpError(400, e.message); }
        fresh.schedules = list;
        saveChat(c, fresh);
        scheduleCount = null; // recount for the idle check
        return sendJson(res, 200, { chat: chatView(c, fresh) });
      }
      if (c2 === 'complete' && method === 'GET') {
        // suggestions for the message box: "@" project files, "/" skills
        const q = str(url.searchParams.get('q') ?? '', 200);
        if (url.searchParams.get('kind') === 'skill') {
          if (!skillCache || Date.now() - skillCache.at > 60_000) {
            const items = scanLibrary(c, env).skills.map((s) => ({ name: s.name, description: String(s.description ?? '').slice(0, 200) }));
            skillCache = { at: Date.now(), items };
          }
          return sendJson(res, 200, { items: suggest(skillCache.items, q, (s) => s.name, 20) });
        }
        if (!chat.cwd || !existsSync(chat.cwd)) return sendJson(res, 200, { items: [] });
        return sendJson(res, 200, { items: suggest(projectFiles(chat.cwd), q).map((path) => ({ path })) });
      }
      if (c2 === 'attachments' && parts[3] === 'link' && method === 'POST') {
        // desktop app: files and folders by their real path (nothing copied, see attachments.mjs)
        const body = await readBody(req);
        try {
          return sendJson(res, 200, { items: linkAttachments(c, chat.id, body.paths).map(({ id, name, path, size, image, folder, files, linked }) => ({ id, name, path, size, image, ...(folder ? { folder, files } : {}), linked })) });
        } catch (e) { throw new HttpError(400, e.message); }
      }
      if (c2 === 'attachments' && parts[3] === 'folder' && method === 'POST') {
        // a dropped folder: make its directory first, then its files come in one by one (below)
        const body = await readBody(req);
        try { return sendJson(res, 200, startFolder(c, chat.id, str(body.name, 200) ?? 'thu-muc')); } catch (e) { throw new HttpError(400, e.message); }
      }
      if (c2 === 'attachments' && method === 'POST') {
        // no size limit: the body is streamed to disk (see attachments.mjs)
        const header = (k, d) => { try { return decodeURIComponent(String(req.headers[k] ?? d)); } catch { return d; } };
        const folder = req.headers['x-folder'] ? header('x-folder', '') : null;
        try {
          if (folder) return sendJson(res, 200, await saveFolderFileStream(c, chat.id, folder, header('x-rel-path', ''), req));
          return sendJson(res, 200, await saveAttachmentStream(c, chat.id, header('x-file-name', 'tep'), req));
        } catch (e) {
          throw new HttpError(/lớn hơn|quá \d+ tệp/.test(e.message) ? 413 : 400, e.message);
        }
      }
      if (c2 === 'checkpoints' && parts[3]) {
        const turn = turns.get(chat.id);
        if (parts[3] === 'preview' && method === 'POST') {
          if (!turn?.pre) throw new HttpError(409, 'Chưa có mốc đầu lượt');
          const post = await cpSnapshot(c, chat.cwd, 'acm: preview');
          const list = await cpChanges(c, chat.cwd, turn.pre, post);
          turn.previewCp = { id: 'live-' + randomBytes(6).toString('hex'), pre: turn.pre, post,
            live: true, concurrent: turn.concurrent, files: list.length, list: list.slice(0, 200),
            add: list.reduce((n, f) => n + f.add, 0), del: list.reduce((n, f) => n + f.del, 0) };
          return sendJson(res, 200, turn.previewCp);
        }
        const cp = turn?.previewCp?.id === parts[3] ? turn.previewCp : (chat.checkpoints ?? []).find((x) => x.id === parts[3]);
        if (!cp) throw new HttpError(404, 'Không còn mốc này');
        if (parts[4] === 'check') {
          if (method === 'POST') { try { checks.start(chat.id, cp.id); } catch (e) { throw new HttpError(409, e.message); } }
          else if (method === 'DELETE') checks.stop(chat.id, cp.id);
          return sendJson(res, 200, await checks.view(chat.id, cp.id));
        }
        const hasFile = async path => typeof path === 'string' && path && (cp.list.some(f => f.path === path) ||
          (cp.files > cp.list.length && (await cpChanges(c, chat.cwd, cp.pre, cp.post)).some(f => f.path === path)));
        if (parts[4] === 'vscode' && method === 'POST') {
          const { path } = await readBody(req);
          if (!await hasFile(path)) throw new HttpError(400, 'Invalid checkpoint file');
          const { abs } = resolveInside(chat.cwd, path);
          const exe = [env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs'), env.ProgramFiles]
            .filter(Boolean).map(dir => join(dir, 'Microsoft VS Code', 'Code.exe')).find(path => existsSync(path));
          if (!exe || !statSync(abs).isFile()) throw new HttpError(404, 'Không tìm thấy VS Code hoặc tệp');
          await new Promise((done, fail) => {
            const child = spawn(exe, ['--reuse-window', abs], { detached: true, stdio: 'ignore', windowsHide: true });
            child.once('error', fail).once('spawn', () => { child.unref(); done(); });
          });
          return sendJson(res, 200, { ok: true });
        }
        if (parts[4] === 'diff' && method === 'GET') {
          const path = url.searchParams.get('path');
          if (!path) return sendJson(res, 200, { files: await cpChanges(c, chat.cwd, cp.pre, cp.post) });
          return sendJson(res, 200, await cpDiff(c, chat.cwd, cp.pre, cp.post, path));
        }
        if (['undo', 'undo-file'].includes(parts[4]) && method === 'POST') {
          const single = parts[4] === 'undo-file';
          const onlyPath = single ? (await readBody(req))?.path : null;
          if (single && !await hasFile(onlyPath)) throw new HttpError(400, 'Invalid checkpoint file');
          if (cp.live || cp.undone || cp.reverted?.includes(onlyPath) || cp.concurrent || [...turns.values()].some(t => t.cwd === normCwd(chat.cwd))) {
            throw new HttpError(409, 'Mốc đã hoàn tác hoặc có lượt chạy cùng thư mục');
          }
          const r = await cpUndo(c, chat.cwd, cp.pre, cp.post, { onlyPath, skip: cp.reverted });
          const fresh = loadChat(c, chat.id);
          const mine = (fresh.checkpoints ?? []).find((x) => x.id === cp.id);
          if (mine && single && !r.conflicts.length) (mine.reverted ??= []).push(onlyPath);
          if (mine && (!single || mine.reverted?.length === mine.files)) mine.undone = { at: new Date().toISOString(), restored: r.restored.length + r.removed.length, conflicts: r.conflicts };
          saveChat(c, fresh);
          learnUndone(c, fresh, mine);
          return sendJson(res, 200, { ...r, chat: chatView(c, fresh) });
        }
      }
      if (c2 === 'resume' && method === 'POST') {
        if (running.has(chat.id)) throw new HttpError(409, 'Chat này đang chạy một lượt khác');
        if (!chat.interrupted?.text) throw new HttpError(404, 'Không có lượt bị ngắt để tiếp tục');
        resumeInterrupted(chat.id, String(req.headers.host), req.socket.localPort);
        return sendJson(res, 200, { ok: true });
      }
      if (c2 === 'flow' && (method === 'GET' || method === 'POST')) {
        const body = method === 'POST' ? await readBody(req) : null;
        try {
          if (body?.start) flows.begin(chat.id, { id: str(body.start, 40), input: body.input, lang: str(body.lang ?? 'vi', 5) });
          else if (body) flows.act(chat.id, str(body.do, 10));
        } catch (e) { throw new HttpError(e.status ?? 400, e.message); }
        return sendJson(res, 200, { flow: flows.view(chat.id), running: running.has(chat.id) });
      }
      if (c2 === 'abort' && method === 'POST') {
        if (running.has(chat.id)) turns.get(chat.id)?.emit?.({ type: 'stopping' }); // ending the CLI can take 2 s
        running.get(chat.id)?.abort();
        return sendJson(res, 200, { ok: true });
      }
      // one command or subagent of the running turn; the turn goes on
      if (c2 === 'task-stop' && method === 'POST') {
        const id = str((await readBody(req)).stop, 60);
        if (!id || !turns.get(chat.id)?.stops.has(id)) throw new HttpError(404, 'Tác vụ này không còn chạy');
        return sendJson(res, 200, { ok: await stopTask(id) });
      }
      if (c2 === 'send' && method === 'POST') return streamTurn(req, res, c, chat);
      // Sent while a turn runs: wait in the queue, go out as the next turn when this one ends.
      if (c2 === 'queue' && method === 'POST') {
        const body = await readBody(req);
        return sendJson(res, 200, enqueue(c, chat, body, String(req.headers.host), req.socket.localPort));
      }
      if (c2 === 'queue' && method === 'DELETE') {
        const id = str(url.searchParams.get('id'), 40);
        // what the running agent has been given cannot be taken back
        writeQueue(c, chat.id, readQueue(c, chat.id).filter((x) => (running.has(chat.id) && isSending(x)) || (id !== 'all' && x.id !== id)));
        queueChanged(chat.id);
        return sendJson(res, 200, { queued: readQueue(c, chat.id) });
      }
      // change a waiting message in place (same id, same place, same files); what the agent has been given cannot be changed
      if (c2 === 'queue' && method === 'PATCH') {
        const body = await readBody(req);
        const id = str(body.id, 40);
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (!text) throw new HttpError(400, 'Tin nhắn trống');
        const q = readQueue(c, chat.id);
        const item = q.find((x) => x.id === id);
        if (!item || isUnknown(item) || (running.has(chat.id) && isSending(item))) throw new HttpError(404, 'Tin này không còn chờ gửi');
        if (q.reduce((n, x) => n + (x === item ? 0 : x.text.length), 0) + text.length > 190_000) throw new HttpError(413, 'Hàng chờ quá dài');
        writeQueue(c, chat.id, q.map((x) => (x === item ? { ...x, text } : x)));
        queueChanged(chat.id);
        return sendJson(res, 200, { queued: readQueue(c, chat.id) });
      }
      // left in the queue (you stopped the turn, or acm restarted): send it now
      if (c2 === 'queue-send' && method === 'POST') {
        if (running.has(chat.id)) {
          // ?stop=1: stop the running turn and send the queue as soon as it has ended
          if (url.searchParams.get('stop') !== '1') throw new HttpError(409, 'Chat đang chạy: hàng chờ sẽ tự gửi khi lượt này xong');
          if (!readQueue(c, chat.id).length) throw new HttpError(404, 'Hàng chờ trống');
          sendAfterStop.add(chat.id);
          running.get(chat.id).abort();
          return sendJson(res, 200, { ok: true, stopping: true });
        }
        if (!flushQueue(chat.id, String(req.headers.host), req.socket.localPort)) {
          if (readQueue(c, chat.id).some(isUnknown)) throw new HttpError(409, 'Có tin chưa rõ agent đã nhận chưa: chọn Gửi lại hoặc Bỏ qua cho tin đó trước');
          throw new HttpError(404, 'Hàng chờ trống');
        }
        return sendJson(res, 200, { ok: true });
      }
      // a message nobody can say the agent has: you want it sent (again)
      if (c2 === 'queue-resend' && method === 'POST') {
        const id = str((await readBody(req)).id, 40);
        if (!resendItem(chat.id, id)) throw new HttpError(404, 'Tin này không còn chờ xác nhận');
        const started = flushQueue(chat.id, String(req.headers.host), req.socket.localPort);
        return sendJson(res, 200, { ok: true, started, queued: readQueue(c, chat.id) });
      }
      if (c2 === 'stream' && method === 'GET') {
        const id = url.searchParams.get('turn');
        return attachTurn(chat.id, res, id ? { id, from: Math.max(0, Number.parseInt(url.searchParams.get('from'), 10) || 0) } : null);
      }
    }

    throw new HttpError(404, 'Không có API này');
  }

  /*
   * Recovery: while a turn runs its request is kept on the chat (pendingTurn). If acm stops
   * mid-turn (crash, restart, the computer shutting down), the next start turns it into
   * chat.interrupted and resumes it once by itself; the chat also offers "Tiếp tục" for it.
   */
  function resumeInterrupted(chatId, host, localPort) {
    const c = cfg();
    let chat;
    try { chat = loadChat(c, chatId); } catch { return false; }
    const it = chat.interrupted;
    if (!it?.text || running.has(chatId)) return false;
    const when = new Date(it.at).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
    const asked = requestOf(it);
    const why = it.why === 'quota' ? 'tài khoản hết quota' : it.why === 'auth' ? 'tài khoản mất đăng nhập' : 'acm đã tắt';
    // the steps with no result, by name only (their command lines are not kept on disk)
    const doubt = stepNote({ open: (it.steps ?? []).map((name) => ({ name })) });
    const text = `[acm] Lượt trước (gửi lúc ${when}) bị ngắt giữa chừng vì ${why}. Yêu cầu của lượt đó:\n\n${asked.slice(0, 190_000)}\n\n${doubt ? `${doubt}\n\n` : ''}Hãy kiểm tra những gì đã làm xong (file đã sửa, lệnh đã chạy) rồi làm tiếp phần còn lại, đừng làm lại từ đầu.`;
    const files = keptFiles(c, chatId, [...(it.attachments ?? []), ...(it.added ?? []).flatMap((m) => m.attachments ?? [])]).map((f) => f.id).slice(0, 20);
    const req = { acmBody: { text, attachments: files }, ...(it.flow ? { flow: it.flow } : {}), acmResume: { text: asked, auto: it.auto ?? 0, shown: RESUME_SHOWN }, headers: { host }, socket: { localPort } };
    streamTurn(req, null, c, chat).catch(() => {});
    return true;
  }

  /** Desktop and paired phones go through the same queue and active-turn injection path. */
  function enqueue(c, chat, body, host, localPort, remoteInput = false) {
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    const ids = Array.isArray(body.attachments) ? body.attachments.filter((x) => typeof x === 'string').slice(0, 20) : [];
    let files;
    try { files = resolveAttachments(c, chat.id, ids); } catch (e) { throw new HttpError(400, e.message); }
    if (!text && !ids.length) throw new HttpError(400, 'Tin nhắn trống');
    const q = readQueue(c, chat.id);
    if (q.length >= QUEUE_MAX) throw new HttpError(429, `Hàng chờ đã đủ ${QUEUE_MAX} tin, đợi lượt này xong`);
    if (q.reduce((n, x) => n + x.text.length, 0) + text.length > 190_000) throw new HttpError(413, 'Hàng chờ quá dài');
    const item = { ...(remoteInput ? { remoteInput } : {}), id: randomUUID(), text: text || 'Xem các tệp đính kèm.', at: new Date().toISOString(), ...(ids.length ? { attachments: ids } : {}) };
    writeQueue(c, chat.id, [...q, item]);
    // Hand text to the active runner. It stays in
    // the queue, marked, until the runner takes it in; if it never does, it goes out next turn.
    const t = turns.get(chat.id);
    if (remoteInput && t) t.inject.skipLearning = true;
    if (t?.inject?.fn && t.runKey !== runKey(chat) && running.has(chat.id)) {
      // account / model / browser changed since this run started: stop it (like Enter would cut
      // its step) and send the queue as a new turn, which starts with the new settings
      t.emit?.({ type: 'status', text: 'Đã đổi agent, model hoặc trình duyệt: dừng bước đang chạy, gửi tin này ở lượt mới với thiết lập mới' });
      sendAfterStop.add(chat.id);
      running.get(chat.id).abort();
    } else handOver(c, chat);
    queueChanged(chat.id);
    // the turn ended meanwhile: send it now
    const started = !running.has(chat.id) && flushQueue(chat.id, host, localPort);
    const queued = readQueue(c, chat.id);
    return { item: queued.find((x) => x.id === item.id) ?? { ...item, ...(t?.handed.has(item.id) ? { inject: true } : {}) }, started, queued };
  }

  /**
   * Give the running agent what waits, in your order, up to a message that is unknown. The state is
   * on disk before the agent has it: if ACVX ends in between, the message is unknown, not sent twice.
   */
  function handOver(c, chat) {
    const t = turns.get(chat.id);
    if (!t?.inject?.fn || !running.has(chat.id)) return;
    for (const item of readQueue(c, chat.id)) {
      if (isUnknown(item)) return;
      if (isSending(item)) continue;
      // files go in as their paths (the agent reads them itself), like at the start of a turn;
      // the chat shows your text and the files, not that note
      const files = keptFiles(c, chat.id, item.attachments);
      const shown = files.length ? { text: item.text, attachments: files.map(({ id, name, mime, size, image, path, folder, files: count }) => ({ id, name, mime, size, image, path, ...(folder ? { folder, files: count } : {}) })) } : null;
      markItem(c, chat.id, item.id, 'sending');
      let taken = false;
      try { taken = t.inject.fn?.(files.length ? `${item.text}\n\n${attachmentNote(files)}` : item.text, item.id, shown); } catch { /* not given */ }
      if (!taken) { markItem(c, chat.id, item.id, 'queued'); return; } // and the ones after it wait too
      t.handed.add(item.id);
    }
  }

  /** The attachments that are still there. */
  function keptFiles(c, chatId, ids = []) {
    return ids.flatMap((id) => { try { return resolveAttachments(c, chatId, [id]); } catch { return []; } });
  }

  /** You want an unknown message sent again: a new message in the same place. */
  function resendItem(chatId, id) {
    const c = cfg();
    const queue = readQueue(c, chatId);
    const at = queue.findIndex((x) => x.id === id && isUnknown(x));
    if (at < 0) return false;
    const { state: _, ...item } = queue[at];
    queue[at] = { ...item, id: randomUUID() }; // a new id: what is heard about the old one is not about this
    writeQueue(c, chatId, queue);
    handOver(c, loadChat(c, chatId));
    queueChanged(chatId);
    return true;
  }

  /** Tell the pages following this chat's turn that its queue changed. */
  function queueChanged(chatId) {
    const t = turns.get(chatId);
    if (!t) return;
    let queued = [];
    try { queued = readQueue(cfg(), chatId); } catch { /* chat gone */ }
    t.emit?.({ type: 'queue', queued });
  }

  /** Send everything waiting in a chat's queue as one turn (your messages, in order). */
  function flushQueue(chatId, host, localPort) {
    if (running.has(chatId)) return false;
    const c = cfg();
    let chat;
    let items;
    try { chat = loadChat(c, chatId); items = readQueue(c, chatId); } catch { return false; }
    items = readyItems(items);
    // one turn takes 20 files: the messages after that go out with the next one
    let files = 0;
    const full = items.findIndex((x) => (files += x.attachments?.length ?? 0) > 20);
    if (full > 0) items = items.slice(0, full);
    if (!items.length) return false;
    const ids = items.flatMap((x) => x.attachments ?? []);
    const kept = keptFiles(c, chatId, ids).map((f) => f.id);
    const text = items.map((x) => x.text).join('\n\n');
    const req = { localLearning: items.every(x => !x.remoteInput), acmBody: { text, attachments: kept }, queueIds: items.map((x) => x.id), lostFiles: ids.length - kept.length, headers: { host }, socket: { localPort } };
    streamTurn(req, null, c, chat).catch(() => {}); // not started: they are still in the queue
    return true;
  }

  let skillCache = null; // skills for "/" suggestions, refreshed each minute

  async function streamTurn(req, res, c, chat) {
    const body = req.acmBody ?? await readBody(req);
    let text = typeof body.text === 'string' ? body.text.trim() : '';
    let attachments = [];
    try { attachments = resolveAttachments(c, chat.id, body.attachments); } catch (e) { throw new HttpError(400, e.message); }
    if (!text && !attachments.length) throw new HttpError(400, 'Tin nhắn trống');
    if (!text) text = 'Xem các tệp đính kèm.';
    if (text.length > 200_000) throw new HttpError(413, 'Tin nhắn quá dài');
    if (running.has(chat.id)) throw new HttpError(409, 'Chat này đang chạy một lượt khác');
    const shownFiles = attachments.map(({ id, name, mime, size, image, folder, files }) => ({ id, name, mime, size, image, ...(folder ? { folder, files } : {}) }));

    // the step of a workflow it belongs to, with what that step may do
    const flow = flows.turn(chat.id, req.flow ?? null, Boolean(res || req.queueIds));
    browserLog.flush(chat.id); // your browser steps so far go before this message
    const controller = new AbortController();
    running.set(chat.id, controller);
    const inject = { fn: null }; // set by the active runner while it takes messages mid-turn
    const turnId = randomBytes(6).toString('hex');
    const turn = { id: turnId, inject, runKey: runKey(chat), log: createTurnLog([{ type: 'user', text: req.acmResume?.shown ?? text, ts: new Date().toISOString(), ...(shownFiles.length ? { attachments: shownFiles } : {}) }], undefined, { file: join(turnFiles(c), `${turnId}.ndjson`) }), draft: { no: 0, text: '' }, pages: new Set(), startedAt: Date.now() };
    turn.cwd = normCwd(chat.cwd);
    for (const other of turns.values()) {
      if (other.cwd !== turn.cwd) continue;
      other.concurrent = turn.concurrent = true;
      try { other.keepPending?.((p) => { p.concurrent = true; }); } catch { /* chat gone */ }
    }
    turn.handed = new Set(); // messages the agent was given during this turn
    turn.stops = new Set(); // ids of the tasks of this turn that can be stopped
    turn.timing = createTiming();
    turns.set(chat.id, turn);
    const edits = board.follow(chat, turn);
    const pump = () => { for (const page of turn.pages) page.pump(); };
    // Keep one draft for reconnects. Only completed blocks belong in the replay log.
    const emit = (ev) => {
      if (turn.draft.text && ['text', 'inject', 'status', 'done', 'tool', 'ask'].includes(ev.type)) turn.draft = { no: turn.draft.no + 1, text: '' };
      if (ev.type === 'tool-stop') turn.stops.add(ev.stop);
      if (ev.type === 'background') for (const t of ev.tasks ?? []) if (t.stop) turn.stops.add(t.stop);
      if (ev.type === 'tool') turn.now = { name: ev.name, detail: String(ev.detail ?? '').slice(0, 200) }; // for the board
      if (ev.type === 'todos' && !ev.task && Array.isArray(ev.todos)) turn.todos = { done: ev.todos.filter((t) => t.status === 'completed').length, all: ev.todos.length };
      // when it began: a page that opens later shows how long it has been running
      turn.log.add(ev.type === 'tool' || ev.type === 'background' ? { ...ev, at: Date.now() } : ev);
      pump();
      edits(ev);
    };
    turn.emit = emit;
    // kept until the turn ends, so a turn cut off by acm stopping can be resumed on the next start
    chat.pendingTurn = {
      text: req.acmResume?.text ?? text, at: Date.now(), auto: req.acmResume ? (req.acmResume.auto ?? 0) + 1 : 0,
      ...(Array.isArray(body.attachments) && body.attachments.length ? { attachments: body.attachments.slice(0, 20) } : {}),
      ...(req.queueIds ? { queueIds: req.queueIds } : {}), ...(flow ? { flow } : {}),
      turn: turn.id, ...(turn.concurrent ? { concurrent: true } : {}),
    };
    delete chat.interrupted;
    // what the turn is doing could not be written: the chat's file says so, for the next start
    const run = followRun(c, chat.id, turn.id, { onBroken: () => keepPending((p) => { p.ledgerBroken = true; }) });
    try { saveChat(c, chat); } catch { /* recovery only */ }
    /** Change what is kept for recovery, on disk and in the copy the turn saves. */
    const keepPending = (change) => {
      const fresh = loadChat(c, chat.id);
      if (fresh.pendingTurn?.turn !== turn.id) return;
      change(fresh.pendingTurn);
      saveChat(c, fresh);
      if (chat.pendingTurn) change(chat.pendingTurn);
    };
    turn.keepPending = keepPending;
    // you pressed Stop: should ACVX end before the turn does, it must not go on by itself
    controller.signal.addEventListener('abort', () => {
      const why = controller.signal.reason;
      turn.timing.stop();
      const mark = why?.name === 'AbortError' ? 'stopped' : why === updateAbort ? 'update' : null;
      if (mark) try { keepPending((p) => { p[mark] = true; }); } catch { /* chat gone */ }
    }, { once: true });
    // out of the queue only now that the turn has them on disk
    if (req.queueIds) writeQueue(c, chat.id, readQueue(c, chat.id).filter((x) => !req.queueIds.includes(x.id)));
    if (req.lostFiles) emit({ type: 'warn', text: `${req.lostFiles} tệp đính kèm của tin chờ không còn nữa, nên tin đi mà không có chúng.` });
    if (req.acmResume) emit({ type: 'warn', text: 'ACVX tự tiếp tục lượt bị ngắt lần trước (ACVX đã tắt giữa chừng).' });
    if (flow) emit({ type: 'flow', flow: flows.view(chat.id) });
    if (res) attachTurn(chat.id, res); // the page that sent it follows like any other (closing it does not abort)

    const ui = {
      status: (t) => emit({ type: 'status', text: t }),
      warn: (t) => emit({ type: 'warn', text: t }),
      event: (ev) => {
        if (ev?.type === 'delivery') {
          // the runner knows that the agent does not have it: it waits again
          try { markItem(c, chat.id, ev.id, ev.state); } catch { /* chat gone */ }
          return queueChanged(chat.id);
        }
        run.event(ev, controller.signal.aborted);
        watched?.event(ev);
        emit(ev);
        if (ev?.type === 'inject') {
          // The runner took it in: it is part of this turn now, not waiting any more. The turn has
          // it on disk first, so it is not lost if ACVX ends before the history is written.
          try {
            const message = turnMessage({ id: ev.id, text: ev.text, attachments: ev.attachments?.map((f) => f.id) });
            keepPending((p) => { p.added = [...(p.added ?? []), message]; });
            markItem(c, chat.id, ev.id, null);
          } catch { /* chat gone */ }
          queueChanged(chat.id);
        }
      },
    };
    let approveToken = approveTokens.get(chat.id);
    if (!approveToken) { approveToken = randomBytes(24).toString('hex'); approveTokens.set(chat.id, approveToken); }
    const approval = { url: `http://${req.headers.host}/api/approvals`, token: approveToken, record: null, denied: new Set() };
    turnsByToken.set(approveToken, { chatId: chat.id, emit, approval, signal: controller.signal, run });
    approval.ask = (what, signal) => requestApproval({ chatId: chat.id, emit, approval, signal: controller.signal, run }, { tool_name: what.tool, input: what.input }, what, signal);
    let relayToken = null;
    // Checkpoint: the folder before the turn, so its changes can be shown and undone afterwards.
    let pre = null;
    let watched = null; // the tests and builds the agent runs (checks.mjs)
    let changedBy = null; // the change this turn left
    let finished = false;
    let ended = { ok: false, error: '' }; // for the workflow this turn is a step of
    const recordCheckpoint = async (ok, outcome) => { // outcome: a team run's conclusion
      if (!pre) return;
      try {
        const post = await cpSnapshot(c, chat.cwd, `acm: sau lượt ở chat ${chat.id}`);
        const cp = await turnChanges(c, chat.cwd, pre, post, {
          ok: Boolean(ok), ...(outcome ? { outcome } : { checks: await watched.finish(post) }), idx: readChatTranscript(c, chat.id).length - 1, concurrent: Boolean(turn.concurrent),
        });
        if (!cp) return;
        const shared = board.sharedBy(chat, turn).filter((s) => cp.list?.some((f) => f.path === s.path));
        if (shared.length) cp.shared = shared.slice(0, 20);
        const fresh = loadChat(c, chat.id);
        fresh.checkpoints = [...(fresh.checkpoints ?? []), cp].slice(-50);
        saveChat(c, fresh);
        changedBy = cp;
        emit({ type: 'checkpoint', checkpoint: cp });
      } catch (e) {
        emit({ type: 'note', text: `Không ghi được thay đổi của lượt này: ${e.message}` });
      }
    };
    try {
      const checking = checks.stopFolder(turn.cwd);
      if (checking) {
        await checking;
        chat.checkpoints = loadChat(c, chat.id).checkpoints; // how it ended was written meanwhile
      }
      if (c.checkpoints?.enabled !== false && (flow?.permission ?? chat.overrides?.permission) !== 'plan' && snapshotAllowed(chat.cwd)) {
        pre = await cpSnapshot(c, chat.cwd, `acm: trước lượt ở chat ${chat.id}`).catch((e) => {
          emit({ type: 'note', text: `Không chụp được trạng thái thư mục (sẽ không hoàn tác được lượt này): ${e.message}` });
          return null;
        });
        // should ACVX end before the turn does, its changes can still be shown and undone
        if (pre) try { keepPending((p) => { p.pre = pre; }); } catch { /* chat gone */ }
        if (pre) watched = followChecks(c, chat.cwd);
      }
      // The chat's browser: open it if needed and give the agent its tools for this turn.
      let browser = null;
      let browserIssue = null; // the chat's browser could not be reached this turn: the agent is told why
      let bid = chat.browser;
      let b = bid ? allBrowsers(c, env)[bid] : null;
      if (b?.real && b.profile) {
        // that profile has acm's extension: go through it (no "Allow" prompt on every connection)
        try {
          const viaExt = await routeViaExtension(b, hub, { probeBase: `http://${req.headers.host}/ext-probe`, env });
          const eb = viaExt ? allBrowsers(cfg(), env)[viaExt] : null;
          if (eb) { ui.status(`${b.name}: điều khiển qua extension ACVX`); bid = viaExt; b = { ...eb, name: b.name, profileName: b.profileName }; }
        } catch { /* keep Remote debugging */ }
      }
      if (b?.ext && !b.connected) {
        // the extension's service worker may be asleep (Chrome idles it): it reconnects by itself
        ui.status(`Đợi ${b.name} nối lại với ACVX…`);
        if (await hub.waitFor(b.ext, EXT_WAIT_MS, controller.signal)) b = allBrowsers(cfg(), env)[bid] ?? b;
      }
      if (b) {
        try {
          const r = await startBrowser(cfg(), bid, env);
          const pt = browserPoint(b, env);
          if (b.real && !pt) throw new Error(`chưa bật Remote debugging (trang ${b.inspect} vừa được mở để bạn bật)`);
          if (r.warning) ui.warn(r.warning); else if (!r.already) ui.status(`Đã mở ${b.name}`);
          let workTab = null;
          let agentPoint = pt;
          if (b.ext && !pt) throw new Error('profile có extension ACVX chưa nối (mở trình duyệt đó)');
          if (b.real || b.ext) {
            // acm's one allowed connection carries the agent too: the browser asks you once
            await listTabs(pt); // connects now (first time: the browser asks you to allow)
            // the chat's own tab, kept by its id across turns (its address changes as the agent works)
            const listT = () => listTabs(pt, { all: true });
            const found = b.profile ? await profileContext(b, listT, env) : { context: null };
            const all = await listT();
            const saved = chat.browserTab?.browser === bid ? all.find((t) => t.id === chat.browserTab.id) : null;
            let tab = saved;
            if (!tab && found.tab) tab = all.find((t) => t.id === found.tab); // the "New tab" acm just opened in that profile
            if (!tab) { const n = await newTab(pt, 'about:blank', { context: found.context }); tab = { id: n.id, url: 'about:blank', title: '' }; }
            const fresh = loadChat(c, chat.id);
            fresh.browserTab = { browser: bid, id: tab.id };
            saveChat(c, fresh);
            chat.browserTab = fresh.browserTab;
            workTab = { url: tab.url || 'about:blank', title: tab.title || '' };
            relayToken = relay.open(pt, { key: chat.id, workTab: b.ext ? { tabId: Number(tab.id), url: tab.url || 'about:blank', title: tab.title || '' } : null });
            agentPoint = { ws: `ws://127.0.0.1:${req.socket.localPort}/cdp/${relayToken}` };
          } else if (typeof pt === 'number') {
            // an acm profile: through the relay too, so its pages show what the agent does
            const v = await debugEndpoint(pt);
            if (v?.webSocketDebuggerUrl && /^ws:\/\/(127\.0\.0\.1|localhost):\d+\/devtools\/browser\/[\w-]+$/.test(v.webSocketDebuggerUrl)) {
              relayToken = relay.open({ ws: v.webSocketDebuggerUrl }, { key: chat.id });
              agentPoint = { ws: `ws://127.0.0.1:${req.socket.localPort}/cdp/${relayToken}` };
            }
          }
          browser = { id: chat.browser, name: b.name, port: b.port ?? null, real: Boolean(b.real || b.ext), profileName: b.profileName ?? null, workTab, mcpName: BROWSER_MCP_NAME, mcp: browserMcp(agentPoint) };
          // The Codex browser bridge only gets the relay's capability (none between turns).
          if (relayToken) {
            const t = relayToken;
            browser.approvalRelay = true;
            browser.lease = { keep: (p) => relay.keep(t, p), release: (p) => relay.release(t, p) };
            turnsByToken.set(relayToken, { chatId: chat.id, emit, approval, signal: controller.signal, run, browserOnly: true });
          }
        } catch (e) {
          ui.warn(`Không mở được ${b.name}: ${e.message}. Lượt này chạy không có trình duyệt.`);
          browser = null;
          browserIssue = { name: b.name, reason: e.message };
        }
      }
      // answers picked on a question card: saved with your message (strings only, bounded)
      const answers = Array.isArray(body.answers) ? body.answers.slice(0, 6).map((a) => (a && typeof a === 'object' ? {
        picks: (Array.isArray(a.picks) ? a.picks : []).filter((p) => typeof p === 'string').slice(0, 12).map((p) => p.slice(0, 300)),
        ...(typeof a.other === 'string' && a.other.trim() ? { other: a.other.trim().slice(0, 2000) } : {}),
      } : null)) : null;
      turn.pre = pre;
      const opts = { learning: Boolean(res || req.localLearning), ui, signal: controller.signal, env, approval, browser, browserIssue, answers, attachments, inject, ...(flow ? { permission: flow.permission } : {}), ...(req.acmResume?.shown ? { shownText: req.acmResume.shown } : {}), ...(runTurn ? { runTurn } : {}) };
      // one agent or a team: the chat's mode (or settings'), or /team, /solo at the start of this message
      const how = turnTeamMode(c, chat, text);
      if (how.mode !== 'solo') keepPending((p) => { p.team = true; });
      run.started();
      ui.preview = (text) => {
        // longer than that, the rest shows when it is done
        if (turn.draft.text.length < TURN_BYTES_MAX / 16) turn.draft.text += text;
        pump();
      };
      let result;
      if (how.mode === 'solo') result = await withTiming(turn.timing, () => sendMessage(c, chat, how.text, opts));
      else {
        result = await runTeam(c, chat, attachments.length ? `${how.text}\n\n${attachmentNote(attachments)}` : how.text, { ...opts, auto: how.mode === 'auto' });
        // auto: the planner found it small, so one agent does it like a normal turn
        if (result?.simple && !controller.signal.aborted) {
          ui.status('Việc nhỏ: một agent làm');
          result = await withTiming(turn.timing, () => sendMessage(c, chat, how.text, opts));
        }
      }
      turn.timing.mark('over');
      if (controller.signal.reason !== updateAbort) {
        const ok = !controller.signal.aborted && Boolean(result?.executionOk ?? result?.ok); // how it ran, not what review said
        keepTiming(turn, { ok, team: how.mode !== 'solo' && !result?.simple && Boolean(result?.team), outcome: controller.signal.aborted ? 'stopped' : result?.team ? result.outcome : ok ? 'ok' : 'failed' });
      }
      finished = result?.ok || !controller.signal.aborted;
      ended = { ok: Boolean(result?.ok), error: result?.error?.message ?? '' };
      await recordCheckpoint(result?.ok, result?.outcome);
      emit({ type: 'done', result });
      if (!controller.signal.aborted) remote.notify(chat, result?.ok ? 'done' : result?.outcome === 'unverified' ? 'unverified' : 'failed');
    } catch (error) {
      finished = !controller.signal.aborted;
      ended = { ok: false, error: error.message };
      await recordCheckpoint(false);
      emit({ type: 'done', result: { ok: false, error: { kind: 'error', message: error.message } } });
      if (!controller.signal.aborted) remote.notify(chat, 'failed');
    } finally {
      approval.ask = async () => ({ allow: false });
      turnsByToken.delete(approveToken);
      if (relayToken) {
        turnsByToken.delete(relayToken);
        relay.endTurn(relayToken);
      }
      for (const a of [...approvals.values()]) if (a.chatId === chat.id) a.finish({ allow: false, message: 'Lượt đã kết thúc.' });
      // Startup recovery needs the saved request only for turns interrupted by the updater.
      if (finished || controller.signal.reason !== updateAbort) {
        try { const fresh = loadChat(c, chat.id); if (fresh.pendingTurn) { delete fresh.pendingTurn; saveChat(c, fresh); } } catch { /* chat deleted */ }
        run.over();
      }
      // given to the agent, never confirmed: its saved session may tell, else you decide
      try {
        if (await settleSending(c, chat.id, { session: chat.pendingTurn?.session, promptId: inject.promptId, sure: true })) {
          queueChanged(chat.id);
          if (cfg().ui?.measure !== false) for (const x of readQueue(c, chat.id)) if (x.state === 'unknown' && x.at >= new Date(turn.startedAt).toISOString()) countEvent('delivery-unknown', { env });
        }
      } catch { /* chat deleted */ }
      let asks = null;
      if (flow || flows.view(chat.id)?.state === 'running') {
        try {
          const fresh = loadChat(c, chat.id);
          // stopped with a step in doubt (no quota left): it goes on as this step, with what it may do
          if (flow && fresh.interrupted && !fresh.interrupted.flow) { fresh.interrupted.flow = flow; saveChat(c, fresh); }
          if (ended.ok) asks = asked(readChatTranscript(c, chat.id).at(-1) ?? {});
        } catch { /* chat deleted */ }
      }
      running.delete(chat.id);
      turns.delete(chat.id);
      turnEndedAt.set(chat.id, Date.now());
      // messages you sent meanwhile go out now (not after Stop: they wait for you to send or drop them)
      if (sendAfterStop.delete(chat.id) || !controller.signal.aborted) flushQueue(chat.id, String(req.headers?.host), req.socket?.localPort);
      // the next step, unless a message of yours went first; closing for an update, it waits (flows.recover)
      if (controller.signal.reason !== updateAbort) flows.turnOver(chat.id, flow, { ...ended, stopped: controller.signal.aborted, asked: Boolean(asks), seen: Boolean(pre) });
      if (changedBy?.ok && !controller.signal.aborted && !running.has(chat.id)) checks.auto(chat.id, changedBy.id);
      turn.over = true;
      for (const page of turn.pages) page.end(); // a slow one still gets the rest
      if (!turn.pages.size) turn.log.close();
    }
  }

  // The page says when the first words were on screen; in a very short turn that comes after its end.
  const unpainted = new Map(); // turn id -> save(ms since you sent the message)
  function keepTiming(turn, how) {
    const { id } = turn;
    if (cfg().ui?.measure === false) return;
    const save = (painted) => {
      clearTimeout(timer);
      if (unpainted.get(id) === save) unpainted.delete(id);
      saveTiming(turn.timing.result({ ...how, painted }), { env });
    };
    const timer = setTimeout(save, 3000, null);
    timer.unref();
    if (turn.painted !== undefined || !turn.pages.size) return save(turn.painted ?? null);
    unpainted.set(id, save);
  }

  /** What can be added as an account, and how each signs in (overview.kinds). */
  function agentKinds(c) {
    const cli = (id) => installed(c.providers[id]?.bin || PROVIDERS[id].bin);
    return [
      { id: 'claude', label: 'Claude', provider: 'claude', auth: 'login', installed: cli('claude'), autoInstall: canAutoInstall('claude', env) },
      { id: 'codex', label: 'Codex', provider: 'codex', auth: 'login', installed: cli('codex'), autoInstall: canAutoInstall('codex', env) },
      { id: 'gemini', label: 'Gemini', provider: 'gemini', auth: 'key', installed: cli('gemini'), install: 'npm install -g @google/gemini-cli', autoInstall: canAutoInstall('gemini', env), keyUrl: 'https://aistudio.google.com/apikey', keyHint: 'Gemini CLI chỉ chạy bằng API key từ Google AI Studio (Google đã ngừng cho tài khoản Google cá nhân). Tài khoản Google cá nhân: chọn loại Antigravity.' },
      { id: 'zcli', label: 'ZCode', provider: 'zcli', auth: 'login', single: true, installed: cli('zcli'), autoInstall: canAutoInstall('zcli', env), keyHint: 'Chạy agent của ứng dụng ZCode bằng đăng nhập Z.ai (gói GLM Coding Plan), không cần API key. Dùng chung đăng nhập với ứng dụng ZCode; máy này chỉ giữ một tài khoản ZCode.' },
      { id: 'agy', label: 'Antigravity', provider: 'agy', auth: 'login', single: true, installed: cli('agy'), install: 'winget install Google.AntigravityCLI', autoInstall: canAutoInstall('agy', env), keyHint: 'Antigravity CLI của Google, thay cho Gemini CLI: dùng được tài khoản Google cá nhân. Máy này chỉ giữ một tài khoản Antigravity.' },
      ...Object.values(BACKENDS).map((b) => ({
        id: b.id, label: b.short, title: b.label, provider: 'claude', backend: b.id, auth: 'key', installed: cli('claude'), autoInstall: canAutoInstall('claude', env),
        keyUrl: b.keyUrl, keyHint: b.keyHint, baseUrl: b.baseUrl, altBaseUrls: b.altBaseUrls, needsBaseUrl: !b.baseUrl, needsModel: !b.models.length,
      })),
    ];
  }

  // Is a CLI on PATH? Found is cached by resolveBin; not found is asked again at most every 20 s.
  const missingBins = new Map();
  function installed(bin) {
    const t = missingBins.get(bin);
    if (t && Date.now() - t < 20_000) return false;
    try { resolveBin(bin, env); missingBins.delete(bin); return true; } catch { missingBins.set(bin, Date.now()); return false; }
  }

  /** Throws 409 when the platform's CLI is missing, so a login window cannot open. */
  function checkLoginCli(providerId, c) {
    // (a login window given by the caller, as in tests, needs no CLI on this machine)
    if (spawnLogin !== defaultSpawnLogin || !PROVIDERS[providerId]) return;
    if (installed(c?.providers?.[providerId]?.bin || PROVIDERS[providerId].bin)) return;
    // the login window installs it first (npm / winget), then signs in
    if (canAutoInstall(providerId, env)) return;
    throw new HttpError(409, `Chưa cài ${PROVIDERS[providerId].label} trên máy này${providerId === 'gemini' ? ': chạy npm install -g @google/gemini-cli rồi thử lại' : providerId === 'zcli' ? ': cài ứng dụng ZCode từ z.ai rồi thử lại' : ''}`);
  }

  function startLogin(name) {
    const p = loadConfig(env)?.profiles?.[name];
    if (p?.backend) throw new HttpError(400, `${name} đăng nhập bằng API key: nhập key thay vì mở cửa sổ đăng nhập`);
    if (p) checkLoginCli(p.provider, loadConfig(env));
    if (logins.has(name)) return;
    logins.set(name, Date.now());
    spawnLogin(name, env, () => { logins.delete(name); forgetAgyStatus(); });
  }

  function serveStatic(res, pathname) {
    const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
    const file = resolve(PUBLIC, rel);
    if (!file.startsWith(PUBLIC) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end('Not found');
      return;
    }
    let body = readFileSync(file);
    if (rel === 'index.html') body = Buffer.from(body.toString('utf8').replace('__ACM_TOKEN__', token));
    res.writeHead(200, {
      'content-type': MIME[extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https:; media-src 'self' https:; frame-src 'self'; connect-src 'self'; frame-ancestors 'none'",
    });
    res.end(body);
  }

  const tokenBuf = Buffer.from(token);
  const tokenOk = (v) => {
    const got = Buffer.from(String(v ?? ''));
    return got.length === tokenBuf.length && timingSafeEqual(got, tokenBuf);
  };

  const server = createServer(async (req, res) => {
    try {
      const host = String(req.headers.host ?? '').replace(/:\d+$/, '');
      if (!['127.0.0.1', 'localhost', '[::1]'].includes(host)) throw new HttpError(403, 'Host không được phép');
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname === '/healthz') return sendJson(res, 200, { app: 'acm', build: ownBuildId(), pid: process.pid });
      if (url.pathname === '/manifest.webmanifest') {
        res.writeHead(200, { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'no-store' });
        res.end(JSON.stringify(APP_MANIFEST));
        return;
      }
      const icon = /^\/icon-(192|512)\.png$/.exec(url.pathname);
      if (icon) {
        res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'max-age=86400', 'x-content-type-options': 'nosniff' });
        res.end(makePng(Number(icon[1])));
        return;
      }
      if (url.pathname === '/ext-probe' && req.method === 'GET') {
        // the marked tab acm opens to learn which extension lives in a browser profile (closed by acm)
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        res.end('<!doctype html><meta charset="utf-8"><title>acm</title><p style="font:14px system-ui;margin:2em">acm đang nhận diện profile này để điều khiển qua extension. Tab sẽ tự đóng; nếu không, bạn có thể đóng nó.</p>');
        return;
      }
      if (url.pathname.startsWith('/api/')) {
        lastSeen = Date.now();
        if (url.pathname === '/api/approvals' && req.method === 'POST' && req.headers['x-acm-approve-token']) {
          const turn = turnsByToken.get(String(req.headers['x-acm-approve-token']));
          if (!turn) throw new HttpError(401, 'Lượt này đã kết thúc');
          const body = await readBody(req);
          if (turn.browserOnly && !/^mcp__acm_browser__[a-z_]+$/.test(body?.tool_name)) {
            throw new HttpError(403, 'Invalid browser tool');
          }
          return sendJson(res, 200, await requestApproval(turn, body));
        }
        if (!tokenOk(req.headers['x-acm-token'])) throw new HttpError(401, 'Sai token');
        // the update installer replaces runtime/node.exe: this ACVX must exit first
        if (url.pathname === '/api/app/prepare-update' && req.method === 'POST') return sendJson(res, 200, { ok: prepareUpdate() });
        await api(req, res, url);
      } else if (url.pathname.startsWith('/fa/') && (req.method === 'GET' || req.method === 'HEAD')) {
        // an attachment of a chat (shown in your message); same per-chat key as /f/
        const [, , key, id] = url.pathname.split('/');
        const chatId = fileKeys.get(key);
        const p = chatId ? attachmentPath(cfg(), chatId, decodeURIComponent(id ?? '')) : null;
        if (!p) throw new HttpError(404, 'Không có tệp đính kèm này');
        sendFile(req, res, p);
      } else if (url.pathname.startsWith('/f/') && (req.method === 'GET' || req.method === 'HEAD')) {
        serveChatFile(req, res, url);
      } else if (url.pathname.startsWith('/fi/') && (req.method === 'GET' || req.method === 'HEAD')) {
        serveReadImage(req, res, url);
      } else if (req.method === 'GET') {
        serveStatic(res, url.pathname);
      } else {
        throw new HttpError(405, 'Method không hỗ trợ');
      }
    } catch (error) {
      if (res.headersSent) {
        res.end();
        return;
      }
      sendJson(res, error.status ?? 500, { error: error.message });
    }
  });
  /* ---------- scheduled messages ---------- */
  let scheduleCount = null; // switched-on schedules, counted on each tick (null: count again)
  /** Start every due schedule whose chat is free. Called every 30 s by the app (and by tests). */
  function tickSchedules(now = Date.now()) {
    let c;
    try { c = cfg(); } catch { return []; }
    const port = server.address()?.port;
    const started = [];
    let count = 0;
    for (const meta of listChats(c)) {
      if (!Array.isArray(meta.schedules) || !meta.schedules.length) continue;
      count += meta.schedules.filter((s) => s.enabled).length;
      const due = meta.schedules.filter((s) => isDue(s, now));
      if (!due.length || running.has(meta.id) || !port) continue; // busy: next tick
      const chat = loadChat(c, meta.id);
      const s = chat.schedules.find((x) => x.id === due[0].id);
      if (!s) continue;
      // one run even when several slots were missed while acm was closed
      s.lastAt = new Date(now).toISOString();
      s.nextAt = nextRun(s, now);
      saveChat(c, chat);
      const req = { acmBody: { text: `[Lịch hẹn · ${describeSchedule(s)}] ${s.prompt}` }, headers: { host: `127.0.0.1:${port}` }, socket: { localPort: port } };
      streamTurn(req, null, c, chat).catch(() => {});
      started.push({ chat: chat.id, schedule: s.id });
    }
    scheduleCount = count;
    return started;
  }
  // attachments have no size limit: a multi-GB upload must not be cut by Node's 5-minute request
  // timeout (the server is on 127.0.0.1 only; headersTimeout still guards slow headers)
  server.requestTimeout = 0;
  // Node closes a connection after 5 idle seconds. On a busy computer that can meet the next request on
  // its way in, which then fails (ECONNRESET). Browsers let go after 5 minutes: let them be first
  server.keepAliveTimeout = 10 * 60_000;
  server.on('close', remote.close);
  server.on('close', checks.close);
  const stopLearning=startLearning(() => ({...cfg(),historyHub}));
  server.on('close', stopLearning);
  const status = () => {
    // Paired devices and future schedules keep the server alive, but can survive a restart.
    // Scheduled and remote turns use the same running map as local turns.
    const updateBlocked = logins.size > 0;
    return { lastSeen, turns: running.size, logins: logins.size, updateBlocked,
      busy: running.size > 0 || updateBlocked || remote.active() || (scheduleCount ?? 0) > 0 };
  };
  /** Stop every running turn (quitting from the tray): resolves once they ended, or after waitMs. */
  // the desktop updater asks a running ACVX to quit after verifying the download
  let prepareUpdate = () => false;
  const onPrepareUpdate = (fn) => { prepareUpdate = fn; };
  async function stopAll(waitMs = 10_000, { forUpdate = false } = {}) {
    checks.close();
    closeWarmCodex();
    closeWarmClaude();
    for (const ctl of running.values()) ctl.abort(forUpdate ? updateAbort : new Error('ACVX quits')); // not a Stop by you: nothing is kept
    const until = Date.now() + waitMs;
    while (running.size && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
    await treesStopped(); // a few seconds at most
  }
  /** Ask the providers for quota (rate-limit aware, see refreshQuotas) and save it. One at a time. */
  let quotaRun = null;
  /** Ask the provider for these accounts' quota now and merge it into the saved state (quiet). */
  async function recheckQuota(c, names) {
    try {
      const fresh = await refreshQuotas(c, loadState(env), { names, force: true });
      const now = loadState(env); // merge: a turn may have saved state meanwhile
      for (const name of names) {
        const ps = fresh.profiles?.[name];
        if (!ps) continue;
        now.profiles[name] = { ...(now.profiles[name] ?? {}), quota: ps.quota, quotaPause: ps.quotaPause };
        if (!ps.quotaPause) delete now.profiles[name].quotaPause;
      }
      saveState(now, env);
    } catch { /* quota is fetched on the next round */ }
  }

  function syncQuota({ force = false } = {}) {
    quotaRun ??= (async () => {
      try {
        const fresh = await refreshQuotas(cfg(), loadState(env), { force });
        const st = loadState(env); // merge: a turn may have saved state meanwhile
        for (const [name, ps] of Object.entries(fresh.profiles)) {
          st.profiles[name] = { ...(st.profiles[name] ?? {}), quota: ps.quota, quotaPause: ps.quotaPause };
          if (!ps.quotaPause) delete st.profiles[name].quotaPause;
        }
        saveState(st, env);
      } catch { /* next round */ } finally { quotaRun = null; }
    })();
    return quotaRun;
  }

  /** Mirror native sessions into their acm chats (all, or those touched by these transcript files). */
  async function syncNative(files) {
    // a change that names a whole source (ZCode's or Cursor's database), not one session: check every
    // linked chat (cheap when unchanged)
    let ids = files ? files.map((f) => sessionIdFromFile(f.provider, f.file)) : null;
    if (ids?.some((id) => !id)) ids = null;
    try { return await syncLinkedChats(cfg(), { sessionIds: ids, skip: new Set(running.keys()) }); } catch { return []; }
  }

  // the agent side of the browser relay: ws://127.0.0.1:<port>/cdp/<token>
  server.on('upgrade', (req, socket) => {
    socket.on('error', () => {}); // Node leaves it to us from here on
    const host = String(req.headers.host ?? '').replace(/:\d+$/, '');
    if (new URL(req.url, 'http://127.0.0.1').pathname === '/ext') {
      // acm's extension in one of your browser profiles (it proves itself with its key)
      if (!['127.0.0.1', 'localhost'].includes(host) || !/^chrome-extension:\/\/[a-p]{32}$/.test(String(req.headers.origin ?? ''))) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
      hub.handle(req, socket);
      return;
    }
    const m = /^\/cdp\/([0-9a-f]{48})$/.exec(new URL(req.url, 'http://127.0.0.1').pathname);
    if (!['127.0.0.1', 'localhost'].includes(host) || !m || req.headers.origin) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
    relay.handle(req, socket, m[1]).catch(() => socket.destroy());
  });
  return { server, token, status, stopAll, onPrepareUpdate, runIndex, syncNative, syncQuota, resumeInterrupted, recoverFlows: flows.recover, tickSchedules, remoteAutostart: () => remote.autostart() };
}

/**
 * Sign-in runs in its own console window (the CLIs open the browser and may ask to paste a code),
 * through "start /wait" so the server learns when it finished.
 */
function defaultSpawnLogin(name, env, onExit) {
  if (!validProfileName(name)) throw new Error('Tên tài khoản không hợp lệ');
  const cmd = process.platform === 'win32'
    ? spawn('cmd.exe', ['/d', '/s', '/c', `start "acm login ${name}" /wait "${process.execPath}" "${ACM_BIN}" login ${name} --pause`], { env, windowsVerbatimArguments: true, stdio: 'ignore' })
    : spawn(process.execPath, [ACM_BIN, 'login', name], { env, stdio: 'inherit' });
  cmd.on('exit', onExit);
  cmd.on('error', onExit);
}

/** What a resumed turn shows as your message: the request itself is already in the history. */

export { recordCutChanges, recoverInterrupted };

export async function startWebUi({ port = 4317, env = process.env } = {}) {
  ownBuildId(); // the code loaded now, before anything can patch it (see build-id.mjs)
  const { server, token, status, stopAll, onPrepareUpdate, runIndex, syncNative, syncQuota, resumeInterrupted, recoverFlows, tickSchedules, remoteAutostart } = createAcmServer({ env });
  try { const c = loadConfig(env); if (c) { securePrivateFiles(c, env); placeKeys(() => loadConfig(env)).catch(() => {}); } } catch { /* best effort */ }
  // A turn cannot outlive the app: clear "turn running" marks left by a previous run that was stopped
  // mid-turn, so the native-session mirror and the chat list are not held up by them. The request of
  // such a turn becomes chat.interrupted; recent ones are resumed once the server listens.
  let toResume = [];
  let cutShown = Promise.resolve();
  try {
    const c = loadConfig(env);
    if (c) {
      toResume = await recoverInterrupted(c);
      cutShown = recordCutChanges(c).catch(() => {}); // a big folder takes a while: the window does not wait for it
    }
  } catch { /* nothing to clear */ }
  try { if (loadConfig(env)) recoverFlows(); } catch { /* asked about at the next start */ }
  // Claude turns saved by an older acm with the session's running total as their cost (once; backed up)
  try { const c = loadConfig(env); if (c) fixClaudeCosts(c); } catch { /* stats only */ }
  // chats an older acm made by importing another chat's own session (shown twice): to the trash
  try { const c = loadConfig(env); if (c) dropDuplicateChats(c); } catch { /* best effort */ }
  // Live history: index a transcript as soon as any account/agent writes to it.
  let watcher = null;
  try { const c = loadConfig(env); if (c) watcher = watchTranscripts(c.hub, (files) => { runIndex(files); syncNative(files); }, { external: externalConfig(env) }); } catch { /* periodic pass still runs */ }
  server.on('close', () => watcher?.close());
  // Share newly installed skills/MCP with every account and platform (unless turned off).
  try { const c = loadConfig(env); if (c) autoLibrary(c, { env }); } catch { /* reported in the UI scan */ }
  // Keep the shared history index current while the app runs: once at start, then every 5 minutes.
  setTimeout(() => runIndex(), 1500).unref();
  setInterval(() => runIndex(), 5 * 60_000).unref();
  // Safety net when a file watch event is missed: check linked native sessions every 8 s (stat only
  // unless the file changed).
  setInterval(() => syncNative(), 8000).unref();
  // Give back heap V8 kept after bursts (indexing, long transcripts): see memtrim.mjs
  const stopTrim = startMemoryTrim();
  server.on('close', stopTrim);
  // Quota: once a minute in the background, so the page only reads it (no request per page load).
  syncQuota();
  setInterval(() => syncQuota(), 60_000).unref();
  await new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', ok);
  });
  const actual = server.address().port;
  // scheduled messages: check every 30 s (a run missed while acm was closed goes now, once)
  setTimeout(() => tickSchedules(), 5000).unref();
  setInterval(() => tickSchedules(), 30_000).unref();
  // phone access left on before a reboot: bring the relay and its tunnel back (the address changes)
  if (env.ACM_LEARNING_PILOT !== '1') setTimeout(() => { try { remoteAutostart(); } catch { /* shown in Settings */ } }, 3000).unref();
  // only once what the cut-off turn changed is told apart from what comes next
  if (toResume.length) setTimeout(async () => { await cutShown; for (const id of toResume) resumeInterrupted(id, `127.0.0.1:${actual}`, actual); }, 2000).unref();
  // keep an installed extension pointing at this acm (same folder: the browser reloads it)
  try { const c = loadConfig(env); if (c?.extension?.key && existsSync(extensionDir(env))) writeExtension(c, actual, env); } catch { /* shown in Settings */ }
  return { server, token, status, stopAll, onPrepareUpdate, url: `http://127.0.0.1:${actual}/` };
}
