import { learningRequest, startLearning, snapshot as learningSnapshot } from '../learning/client.mjs';
import { Worker } from 'node:worker_threads';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { anyUnsaved, chatsDir, createChat, isBeside, isUnsaved, keepChat, keepChatTranscript, listChats, listTrash, loadChat, QUEUE_MAX, readChatTranscript, readQueue, restoreChat, saveChat, writeQueue } from '../chats.mjs';
import { BROWSER_MCP_NAME, setExtBrowsers, allBrowsers, browserMcp, browserPoint, profileContext, routeViaExtension, startBrowser, debugEndpoint } from '../chrome.mjs';
import { copyConfig, loadConfig, loadState, resolveRunSettings, saveConfig, saveState, permissionGuarantees, ceilingOf, heldBack } from '../config.mjs';
import { followPage, holdsBack } from './follower.mjs';
import { HELD, ensureDir } from '../fsx.mjs';
import { container } from '../contain.mjs';
import { TURN_BYTES_MAX, createTurnLog } from './turn-log.mjs';
import { HttpError, readBody, sendJson, str } from './http.mjs';
import { letBe, readyChats, waiting, waitsForQuota } from './quota-wait.mjs';
import { RESUME_SHOWN, followRun, recordCutChanges, recoverInterrupted, requestOf } from './recover.mjs';
import { isReadStep, stepNote } from '../step-ledger.mjs';

const LEDGER_DENIED = 'ACVX không ghi được trạng thái lượt xuống đĩa nên không cho chạy bước này (nếu ACVX tắt giữa chừng sẽ không biết bước đã chạy hay chưa). Kiểm tra dung lượng và quyền ghi thư mục dữ liệu của ACVX rồi thử lại.';
/** A turn that could not be taken back is not begun (F74): its request stays, for you to go on with. */
const UNDO_UNSTARTED = (why) => `Chưa chạy: ACVX không giữ được trạng thái thư mục trước lượt này để hoàn tác (${why}), nên chưa gọi agent. Yêu cầu vẫn được giữ và không tự gửi lại. Xử lý nguyên nhân rồi bấm "Tiếp tục lượt bị ngắt".`;
const LEDGER_UNSTARTED = 'Chưa chạy: ACVX không ghi được trạng thái lượt xuống đĩa nên chưa gọi agent (nếu ACVX tắt giữa chừng sẽ không biết agent đã làm gì). Kiểm tra dung lượng và quyền ghi thư mục dữ liệu của ACVX rồi gửi lại.';
import { isSending, isUnknown, markItem, readyItems, settleSending, turnMessage } from '../delivery.mjs';
import { createRemote } from './remote-view.mjs';
import { createChecks, followChecks } from './checks.mjs';
import { claimsOf, earlierRuns, followSteps, keepClaims, proofFor } from './claim-check.mjs';
import { movingNow, within } from '../path-map.mjs';
import { recoverMove } from '../relocate.mjs';
import { treesStopped } from '../proc-tree.mjs';
import { indexStats, recentSessions, searchMessages } from '../history/indexer.mjs';
import { normalizeTeam, reviewItems, runTeam, turnTeamMode, globalTeamMode } from '../team.mjs';
import { goesOn, tidyRuns } from '../team-run.mjs';
import { createTakeover } from './takeover.mjs';
import { listCopies } from '../team-copies.mjs';
import { createAcceptance } from '../acceptance.mjs';
import { RESOURCE_MODES, resourceMode, resourcesNow } from '../resources.mjs';
import { createCliUpdates } from '../cli-update.mjs';
import { createUpkeep } from '../storage.mjs';
import { createCopies } from '../chat-copies.mjs';
import { closeWarmCodex } from '../codex-server.mjs';
import { closeWarmClaude } from '../runners.mjs';
import { diagnostics } from '../diagnostics.mjs';
import { lazyStatus } from '../lazy-status.mjs';
import { exitView, setRecording } from '../exit-record.mjs';
import { usageStats } from '../stats.mjs';
import { clearTimings, countEvent, createTiming, saveTiming, timingStats, withTiming } from '../turn-timing.mjs';
import { STEP_SAYS, saveSteps, stepStats } from '../turn-steps.mjs';
import { saverModes } from '../token-saver.mjs';
import { describeSchedule, isDue, nextRun } from '../schedule.mjs';
import { watchTranscripts } from '../history/watch.mjs';
import { externalConfig } from '../history/sources.mjs';
import { activeNativeChats, nativeActivity, syncLinkedChats } from '../native-sync.mjs';
import { askedChange } from '../ask-change.mjs';
import { sessionIdFromFile } from '../history/parse.mjs';
import { claudeAppTitles } from '../claude-app.mjs';
import { applyLibrary, autoLibrary, scanLibrary, setLibraryAuto, undoLibrary, unignoreMcp } from '../library.mjs';
import { chatForSession, dropDuplicateChats, originalOf, normCwd, projectAccounts, projectCheck, projectPermission, repeatedCheck, sameFolder } from '../projects.mjs';
import { addPreset, DESKTOP, desktopMode, desktopRule, nameDesktopGrant, removeServer, syncAll } from '../mcp.mjs';
import { desktopMissing, isViewTool } from '../desktop-mcp.mjs';
import { createAwake } from '../awake.mjs';
import { historyOn, historyView, tidyHistory } from '../quota-history.mjs';
import { earliestRecovery, fmtTime, pickProfile, poolProfiles, refreshQuotas, sendMessage, titleFrom, unavailableReason } from '../orchestrator.mjs';
import { accountIdentity, hasApiKey, homeHasLogin, keysLeftInFiles, keyState, placeKeys, sealsKeys, securePrivateFiles, usesApiKey } from '../profiles.mjs';
import { listModels } from '../models.mjs';
import { attachmentNote, attachmentPath, resolveAttachments } from '../attachments.mjs';
import { neverRecorded, snapshot as cpSnapshot, snapshotAllowed, turnChanges } from '../checkpoint.mjs';
import { officePart } from '../office.mjs';
import { createBrowserLog } from '../browser-log.mjs';
import { createRelay } from '../cdp-relay.mjs';
import { createReviews } from '../review/service.mjs';
import { createNights } from '../night/service.mjs';
import { createExtHub, extensionDir, writeExtension } from '../ext-hub.mjs';
import { listTabs, newTab, setExtHub } from '../cdp.mjs';
import { apiAccounts } from './api-accounts.mjs';
import { apiBrowsers } from './api-browsers.mjs';
import { apiClis } from './api-clis.mjs';
import { apiStorage } from './api-storage.mjs';
import { createBrief } from './api-brief.mjs';
import { apiReviews } from './api-reviews.mjs';
import { apiNights } from './api-nights.mjs';
import { apiSafe, setApart } from './safe.mjs';
import { createTelegram } from './api-telegram.mjs';
import { verdict } from '../verify.mjs';
import { apiMobiles } from './api-mobiles.mjs';
import { apiTeams } from './api-teams.mjs';
import { apiProjects } from './api-projects.mjs';
import { apiChat } from './api-chat.mjs';
import { asked, createBoard } from './board.mjs';
import { createLogins, defaultSpawnLogin } from './logins.mjs';
import { createFlows } from './flows.mjs';
import { isOpen } from '../workflow.mjs';
import { rewindChat } from '../rewind.mjs';
import { resolveInside, sendFile } from './files.mjs';
import { BACKENDS, PROVIDERS, kindLabel, kindOf } from '../providers.mjs';
import { importSession, indexPath, openHubIndex } from '../sessions.mjs';
import { fixClaudeCosts } from '../cost-fix.mjs';
import { startMemoryTrim } from '../memtrim.mjs';
import { BRAND } from '../brand.mjs';
import { makePng } from '../icon.mjs';
import { ownBuildId } from '../build-id.mjs';
import { createDesk } from '../mobile/desk.mjs';

/*
 * Local web UI for acm. Same core as the terminal chat; this file only maps HTTP to it.
 *
 * Safety: the server listens on 127.0.0.1 only, accepts only Host 127.0.0.1/localhost (stops DNS
 * rebinding) and every /api call must carry the per-run token that is embedded in the page. Other
 * websites cannot read that page (no CORS), so they cannot drive the agents.
 */

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), 'public');
// Installable app: the title bar folds into the ACVX header (window-controls-overlay) once installed.
// id/start_url fixed to '/' so the installed app id stays stable (see appIdFor in app.mjs).
const APP_MANIFEST = {
  id: '/', start_url: '/', scope: '/', name: BRAND.name, short_name: BRAND.name, description: BRAND.taglineVi,
  display: 'standalone', display_override: ['window-controls-overlay'],
  background_color: BRAND.tile, theme_color: BRAND.tile,
  icons: [192, 512].map((n) => ({ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'any' })),
};
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };

export function createAcmServer({ env = process.env, token = randomBytes(24).toString('hex'), runTurn, spawnLogin = defaultSpawnLogin, ensure, historyHub, approvalMs = 30 * 60_000, mobileProc, fetchImpl, heldWaits = [50, 150, 400, 900, 1800], awake = null, safe = null } = {}) {
  const updateAbort = new Error("ACVX update");
  const running = new Map(); // chat id -> AbortController
  /* A turn belongs to the server, not to the page that started it: closing or reloading the window
   * does not stop it, and any page can attach again (GET /api/chats/<id>/stream) to replay what it
   * has streamed so far and follow the rest. Only the Stop button (or the app quitting) aborts. */
  const turns = new Map(); // chat id -> { id, log (turn-log.mjs), draft, pages: Set (follower.mjs), startedAt }
  const sendAfterStop = new Set(); // chat ids stopped by "send now": their queue goes out once the turn ends
  /* What a running agent was started with and cannot change mid-run: the chosen account, model /
   * effort / permission overrides, the chat's browser and Android. A message sent after one of these changed
   * must not go into the old run (it would ignore the change), it starts a new turn instead. */
  const runKey = (chat) => JSON.stringify({
    account: chat.pinned ? chat.current ?? null : null,
    overrides: chat.overrides ?? null,
    browser: chat.browser ?? null,
    mobile: chat.mobile ?? null,
  });
  const checks = createChecks({ cfg: () => cfg(), env, busy: (key) => [...turns.values()].some((t) => sameFolder(t.cwd, key)),
    onResult: (chat, cp, run) => happened(chat, { turn: cp.id, kind: 'check', revision: run.at, state: verdict([run]).state, tree: run.tree ?? null }) });
  // your list of what the work has to do, and what shows it (acceptance.mjs)
  const acceptance = createAcceptance({ cfg: () => cfg(), env, busy: (key) => [...turns.values()].some((t) => sameFolder(t.cwd, key)) || checks.at(key), review: (c, chat, items, signal) => reviewItems(c, chat, items, { signal, env, ...(runTurn ? { runTurn } : {}) }) });
  const EXT_WAIT_MS = 35_000; // an idle extension reconnects within its 30 s alarm
  const turnEndedAt = new Map(); // chat id -> when acm's own last turn ended (its writes are not "outside")
  const dueChecks = new Map(); // chat -> the change its project's own check is still to run on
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
  const mobiles = createDesk({ cfg: () => cfg(), env, proc: mobileProc }); // the Android emulators of the chats and the pane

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
    const { abs } = resolveInside(chat.cwd, rest.map(decodeURIComponent).join('/'), chat.moved);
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
    const mcp = /^mcp__(.+?)__(.*)$/.exec(tool);
    // the desktop: looking and control are allowed apart, so that "always" for a screenshot is no "always" for the mouse,
    // and each for this grant only
    if (mcp?.[1] === DESKTOP && desktopMode(cfg())) return desktopRule(cfg(), isViewTool(mcp[2]) ? 'view' : 'control');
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
  /** `own`: what a runner (codex-approvals.mjs) or the Android desk asks in this process, never a request from outside. */
  function requestApproval(turn, body, own = null, asked = null) {
    // Stop counts from the click: Claude takes up to 2 s to end, and must not be allowed anything in them
    const signal = asked ? AbortSignal.any([asked, turn.signal]) : turn.signal;
    const tool = str(body.tool_name, 200) || 'tool';
    const input = body.input && typeof body.input === 'object' ? body.input : {};
    const c = cfg();
    const chat = loadChat(c, turn.chatId);
    const rule = own ? own.rule ?? null : ruleKey(tool, input);
    const detail = asShown(own ? own.detail : approvalDetail(tool, input));
    const more = own ? { ...(own.outside ? { outside: true } : {}), ...(own.unsure ? { unsure: true } : {}), ...(own.ends ? { ends: true } : {}), ...(own.reason ? { reason: asShown(own.reason) } : {}), ...(own.where ? { where: asShown(own.where) } : {}) } : {};
    if (signal.aborted) return Promise.resolve({ allow: false, message: 'Lượt đã kết thúc.' });
    // ACVX runs this step only once it can write that the turn is at it: else, after a crash, it
    // could not tell that the step may have run, and might do it again by itself
    const readStep = isReadStep(tool, typeof input.command === 'string' ? input.command : typeof input.CommandLine === 'string' ? input.CommandLine : null);
    if (turn.run && !readStep && !turn.run.writable()) {
      turn.approval?.record?.({ type: 'approval', tool, detail, allow: false, note: LEDGER_DENIED });
      if (body.tool_use_id) turn.approval?.denied?.add(String(body.tool_use_id));
      turn.emit({ type: 'warn', text: LEDGER_DENIED });
      return Promise.resolve({ allow: false, message: LEDGER_DENIED });
    }
    const record = (d) => turn.approval?.record?.({ type: 'approval', tool, detail, ...(more.outside ? { outside: true } : {}), ...d }); // into the turn's saved steps
    // a workflow's step that only plans: what you allowed for the whole chat does not let it change anything
    if (rule && chat?.allowRules?.includes(rule) && (!(turn.approval?.looksOnly || turn.approval?.byHand) || readStep)) { record({ allow: true, auto: true }); return Promise.resolve({ allow: true, auto: true }); }
    // you allow what you see: the change itself, not only the name of the file
    const files = (own ? own.files : askedChange(tool, input, chat?.cwd ?? '.'))?.map((f) => (f.diff ? { ...f, diff: visible(f.diff) } : f));
    const id = randomBytes(6).toString('hex');
    return new Promise((done) => {
      let expired = false;
      const timer = setTimeout(() => { expired = true; finish({ allow: false, message: 'Hết thời gian chờ duyệt (30 phút).' }); }, approvalMs);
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
        if (chat) brief.record(chat, { turn: turns.get(turn.chatId)?.id ?? id, kind: 'approval', revision: id, state: expired ? 'expired' : d.allow ? 'allowed' : 'denied' });
      }
      const full = JSON.stringify({ ...input, ...(more.outside ? { outsideSandbox: true } : {}), ...(more.reason ? { reason: more.reason } : {}) });
      const ev = { type: 'approval', id, tool, detail, rule, ...more, ...(files ? { files } : { input: JSON.stringify(input).slice(0, 6000) }) };
      approvals.set(id, { chatId: turn.chatId, rule, finish, tool, input: full.slice(0, 6000), truncated: full.length > 6000, at: Date.now(), ev });
      remote.notify(chat, 'approval');
      telegram.asks(chat, turns.get(turn.chatId)?.id ?? id, [...(turns.get(turn.chatId)?.took ?? [])]);
      turn.emit(ev);
    });
  }
  const { agentKinds, logins, missingBins, startLogin } = createLogins({ env, spawnLogin, updating: () => clis.working()?.done });
  // The agents' own programs. By itself only when you turned it on, and not between two messages of yours.
  const clis = createCliUpdates({
    cfg: () => cfg(), env, busy: () => running.size > 0 || logins.size > 0,
    release: () => { closeWarmCodex(); closeWarmClaude(); },
    auto: () => cfg().ui?.cliAutoUpdate === true && Date.now() - Math.max(0, ...turnEndedAt.values()) > 5 * 60_000,
  });
  // The daily clearing of undo points, and giving a project another folder: never where a turn or a check is at work.
  const folderBusy = (key) => [...turns.values()].some((t) => sameFolder(t.cwd, key)) || checks.at(key) || acceptance.at(key);
  const upkeep = createUpkeep({ cfg: () => cfg(), env, keep: (c) => saveConfig(c, env), busy: (key) => (key ? folderBusy(key) : running.size > 0) });
  const copies = createCopies({ cfg: () => cfg() }); // a second copy of what was said, made beside the turns
  // version: bumped whenever the index gained or changed a session, so the page knows to refresh.
  const indexing = { running: false, lastAt: null, last: null, error: null, version: 0 };
  let queued = null; // files (Map) or 'all' waiting for the running pass to finish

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
      quota: ps.quota ? { ...ps.quota, who: undefined } : null,
      history: historyView(c, p, ps.quota, { env }),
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
      // what the next turn has: the ceiling of a chat that does a step of a workflow again, when that holds the account back
      permission: (next && heldBack(c, next, chat.overrides)) ?? chat.overrides?.permission ?? null,
      attachBase: `/fa/${fileKey(chat.id)}/`,
      projectAccounts: projectAccounts(c, chat.cwd),
      projectCheck: projectCheck(c, chat.cwd),
      allowRules: chat.allowRules ?? [],
      accept: chat.accept?.items?.length ?? 0, // how many; how they stand is asked for (acceptance.mjs)
      held: listCopies(c).filter((x) => x.chat === chat.id && x.why === 'approve' && !x.restored && !x.busy && !x.gone).map((x) => ({ name: x.name, outcome: x.outcome })),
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
      codeMode: c.codeMode?.on === true,
      claims: { on: c.claims?.on !== false, gate: c.claims?.gate === true },
      review: c.review?.on === true,
      safe: Boolean(safe?.on),
      quotaHistory: historyOn(c),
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
      // Settings offers the desktop presets where they can run (desktop-mcp.mjs), else says why not; on a Mac what macOS will ask
      desktopPreset: !desktopMissing(),
      desktopMissing: desktopMissing(),
      mac: process.platform === 'darwin',
      chrome: c.chrome,
      index: index ? { ...index, indexing: { ...indexing } } : { stats: [], indexing: { ...indexing } },
    };
  }

  /* ---------- routes ---------- */

  const flows = createFlows({ cfg, running, checks,
    start(id, { text, flow }) {
      const port = server.address()?.port;
      const c = cfg();
      streamTurn({ flow, acmBody: { text }, headers: { host: `127.0.0.1:${port}` }, socket: { localPort: port } }, null, c, loadChat(c, id))
        .catch((e) => flows.turnOver(id, flow, { ok: false, error: e.message })); // it did not start: the step waits for you
      return running.has(id);
    },
    resume: (id) => { const port = server.address()?.port; return resumeInterrupted(id, `127.0.0.1:${port}`, port); } });
  const board = createBoard({ cfg, turns, approvals, checkOf: checks.quick, flowOf: flows.view, reviewsOf: () => reviews.waiting() });
  const reviews = createReviews({ cfg, env, busy: (cwd) => [...turns.values()].some((t) => sameFolder(t.cwd, cwd)) });
  const nights = createNights({ cfg, env, quiet: () => Boolean(safe?.on), busy: (cwd) => [...turns.values()].some((t) => sameFolder(t.cwd, cwd)) });
  const telegram = createTelegram({ cfg, env, quiet: () => Boolean(safe?.on), approvals, running, enqueue, stopWaiting, port: () => server.address()?.port, fetchImpl });
  const brief = createBrief({ cfg, env, board: board.view, accounts: poolProfiles, made: telegram.brief });
  /** For the daily brief and the Telegram bot; both are off until you turn them on, and no chat depends on them. */
  function happened(chat, event, asks, took) { brief.record(chat, event); telegram.event(chat, event, asks, took); }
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
      const { mode, profile, model, nextSuggest, codeMode, claims } = await readBody(req);
      const c = cfg();
      c.tokenSaver ??= { mode: 'balanced' };
      if (nextSuggest !== undefined) {
        if (typeof nextSuggest !== 'boolean') throw new HttpError(400, 'Invalid nextSuggest');
        c.ui = { ...c.ui, nextSuggest };
      } else if (codeMode !== undefined) {
        if (typeof codeMode !== 'boolean') throw new HttpError(400, 'Invalid codeMode');
        c.codeMode = { ...c.codeMode, on: codeMode };
      } else if (claims !== undefined) {
        if (!claims || typeof claims !== 'object' || !['on', 'gate'].some((k) => Object.hasOwn(claims, k)) || Object.entries(claims).some(([k, v]) => !['on', 'gate'].includes(k) || typeof v !== 'boolean')) throw new HttpError(400, 'Invalid claims');
        c.claims = { ...c.claims, ...claims };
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
        // the desktop ones are added only with the word of what was confirmed (mcp.mjs addPreset): 409 without
        addPreset(c, String(body.name ?? ''), { env, confirm: typeof body.confirm === 'string' ? body.confirm : null });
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

    if (a === 'timings' && method === 'DELETE') { clearTimings(env, cfg()); return sendJson(res, 200, { ok: true }); }
    if (a === 'timings' && method === 'POST') { // what became of a suggested next message
      const { hint, measure } = await readBody(req);
      if (typeof measure === 'boolean') { const c = cfg(); c.ui = { ...(c.ui ?? {}), measure }; saveConfig(c, env); }
      else if (['shown', 'tab', 'sent', 'edited', 'dismissed', 'typed'].includes(hint)) { if (cfg().ui?.measure !== false) countEvent(`hint-${hint}`, { env }); }
      else throw new HttpError(400, 'hint?');
      return sendJson(res, 200, { ok: true });
    }
    if (a === 'timings' && method === 'GET') return sendJson(res, 200, { ...timingStats({ env, days: Math.min(365, Math.max(1, Number(url.searchParams.get('days')) || 30)) }), steps: stepStats(cfg()), on: cfg().ui?.measure !== false });
    if (a === 'mcp-wait' && method === 'GET') return sendJson(res, 200, await lazyStatus(cfg()));
    if (a === 'diagnostics' && method === 'GET') return sendJson(res, 200, diagnostics(cfg(), { env }));
    if (a === 'diagnostics' && method === 'POST') { // how the server ends is written down, on this computer only
      const { exits } = await readBody(req) ?? {};
      if (typeof exits !== 'boolean') throw new HttpError(400, 'exits?');
      setRecording(exits, env);
      return sendJson(res, 200, exitView(env));
    }
    if (a === 'unconfirmed' && method === 'GET') { // which chats have a message the agent may not have: for you, so not in what diagnostics saves
      const c = cfg();
      return sendJson(res, 200, { chats: listChats(c).filter((x) => readQueue(c, x.id).some((q) => q.state === 'unknown')).map((x) => ({ id: x.id, title: x.title || x.id.slice(0, 8) })) });
    }
    if (a === 'stats' && method === 'GET') {
      const days = Number(url.searchParams.get('days')) || 30;
      return sendJson(res, 200, usageStats(cfg(), { days: Math.min(365, Math.max(1, days)) }));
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
        const chat = createChat(c, { cwd, profile: null, permission: projectPermission(c, cwd) }); // as last picked in this project
        return sendJson(res, 200, chatView(c, chat));
      }
    }

    if (a === 'board' && !b && method === 'GET') return sendJson(res, 200, board.view());
    if (a === 'resources' && !b) { // how much ACVX takes, and how careful it is with it (resources.mjs)
      const c = cfg();
      if (method === 'PATCH') {
        const { mode } = await readBody(req);
        if (!RESOURCE_MODES.includes(mode)) throw new HttpError(400, 'Chế độ không hợp lệ');
        c.resources = { ...c.resources, mode };
        saveConfig(c, env);
      }
      return sendJson(res, 200, { mode: resourceMode(c), turns: running.size, ...resourcesNow() });
    }
    if (a === 'trash' && !b && method === 'GET') return sendJson(res, 200, listTrash(cfg()));
    if (a === 'trash' && b === 'restore' && method === 'POST') {
      const body = await readBody(req);
      const chat = restoreChat(cfg(), str(body.key, 80));
      return sendJson(res, 200, { chat: chatView(cfg(), chat) });
    }

    const at = { a, b, c2, parts, method, url };
    for (const route of routes) if (await route(req, res, at) !== false) return undefined;
    throw new HttpError(404, 'Không có API này');
  }

  /*
   * Recovery: while a turn runs its request is kept on the chat (pendingTurn). If acm stops
   * mid-turn (crash, restart, the computer shutting down), the next start turns it into
   * chat.interrupted and resumes it once by itself; the chat also offers "Tiếp tục" for it.
   */
  /** `you`: it was you who asked for it, on this computer or on your phone; else ACVX goes on by itself. */
  function resumeInterrupted(chatId, host, localPort, { you = false } = {}) {
    if (safe?.on && !you) return false; // opened safely: only you go on with it (safe.mjs)
    const c = cfg();
    let chat;
    try { chat = loadChat(c, chatId); } catch { return false; }
    const it = chat.interrupted;
    if (!it?.text || running.has(chatId)) return false;
    if (!you && (it.ask === 'undo' || (it.telegram && !telegram.may(chat.cwd, it.telegram)))) return false;
    try { flows.check(chatId, it.flow); } catch { return false; } // a workflow's step, and the workflow is elsewhere now
    const when = new Date(it.at).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
    const asked = requestOf(it);
    const why = it.why === 'quota' ? 'tài khoản hết quota' : it.why === 'auth' ? 'tài khoản mất đăng nhập' : 'acm đã tắt';
    // the steps with no result, by name only (their command lines are not kept on disk)
    const doubt = stepNote({ open: (it.steps ?? []).map((name) => ({ name })) });
    const kept = it.goes ? { goes: it.goes, ...(it.began ? { began: true } : {}) } : null;
    // no account had it yet: it goes as you sent it
    const unbegun = it.why === 'undo'; // your message is in the history already, with why it did not begin
    const whole = Boolean(kept && it.why === 'quota' && !it.began) || unbegun;
    const text = whole ? asked : `[acm] Lượt trước (gửi lúc ${when}) bị ngắt giữa chừng vì ${why}. Yêu cầu của lượt đó:\n\n${asked.slice(0, 190_000)}\n\n${doubt ? `${doubt}\n\n` : ''}Hãy kiểm tra những gì đã làm xong (file đã sửa, lệnh đã chạy) rồi làm tiếp phần còn lại, đừng làm lại từ đầu.`;
    const files = keptFiles(c, chatId, [...(it.attachments ?? []), ...(it.added ?? []).flatMap((m) => m.attachments ?? [])]).map((f) => f.id).slice(0, 20);
    const req = { acmBody: { text, attachments: files }, ...(it.flow ? { flow: it.flow } : {}), acmResume: { text: asked, auto: it.auto ?? 0, quota: Boolean(it.wait), kept: { ...kept, ...(it.waitSince && !you ? { waitSince: it.waitSince } : {}), ...(it.telegram && !you ? { telegram: it.telegram } : {}) }, ...(whole && !unbegun ? {} : { shown: RESUME_SHOWN }), took: [...(it.took ?? []), ...(it.added ?? []).map((m) => m.id)] }, you, headers: { host }, socket: { localPort } };
    streamTurn(req, null, c, chat).catch(() => {});
    return running.has(chatId); // it takes the chat before it first waits; not when nothing could be written
  }

  /** Desktop and paired phones go through the same queue and active-turn injection path. */
  function enqueue(c, chat, body, host, localPort, remoteInput = false, by = null) {
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    const ids = Array.isArray(body.attachments) ? body.attachments.filter((x) => typeof x === 'string').slice(0, 20) : [];
    let files;
    try { files = resolveAttachments(c, chat.id, ids); } catch (e) { throw new HttpError(400, e.message); }
    if (!text && !ids.length) throw new HttpError(400, 'Tin nhắn trống');
    const q = readQueue(c, chat.id);
    if (q.length >= QUEUE_MAX) throw new HttpError(429, `Hàng chờ đã đủ ${QUEUE_MAX} tin, đợi lượt này xong`);
    if (q.reduce((n, x) => n + x.text.length, 0) + text.length > 190_000) throw new HttpError(413, 'Hàng chờ quá dài');
    const item = { ...(remoteInput ? { remoteInput } : {}), ...(by ? { telegram: by } : {}), id: randomUUID(), text: text || 'Xem các tệp đính kèm.', at: new Date().toISOString(), ...(ids.length ? { attachments: ids } : {}) };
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
      if (item.state === 'held') continue;
      if (!allowed(chat, item)) { markItem(c, chat.id, item.id, 'held'); continue; }
      if (item.remoteInput && t.code) return; // from the phone: not into a turn with code mode, it is the next one
      // files go in as their paths (the agent reads them itself), like at the start of a turn;
      // the chat shows your text and the files, not that note
      const files = keptFiles(c, chat.id, item.attachments);
      const shown = files.length ? { text: item.text, attachments: files.map(({ id, name, mime, size, image, path, folder, files: count }) => ({ id, name, mime, size, image, path, ...(folder ? { folder, files: count } : {}) })) } : null;
      markItem(c, chat.id, item.id, 'sending');
      let taken = false;
      try { taken = t.inject.fn?.(files.length ? `${item.text}\n\n${attachmentNote(files)}` : item.text, item.id, shown); } catch { /* not given */ }
      if (!taken) { markItem(c, chat.id, item.id, 'queued'); return; } // and the ones after it wait too
      t.handed.add(item.id);
      if (item.telegram) t.telegram = item.telegram;
    }
  }

  /** A message written in Telegram goes to an agent only while its writer may give orders for this project: looked at when it goes, not when it came. */
  const allowed = (chat, item) => !item.telegram || telegram.may(chat.cwd, item.telegram);

  /** The attachments that are still there. */
  function keptFiles(c, chatId, ids = []) {
    return ids.flatMap((id) => { try { return resolveAttachments(c, chatId, [id]); } catch { return []; } });
  }

  /** You want an unknown message sent again: a new message in the same place. */
  function resendItem(chatId, id) {
    const c = cfg();
    const queue = readQueue(c, chatId);
    const at = queue.findIndex((x) => x.id === id && (isUnknown(x) || x.state === 'held'));
    if (at < 0) return false;
    const { state: _, telegram: __, apart: ___, ...item } = queue[at]; // it is you who sends it now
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

  /**
   * Send everything waiting in a chat's queue as one turn (your messages, in order). `flow`: they were for a
   * step of a workflow, which was stopped to send them: that step may do what it may, not what the chat may.
   */
  function flushQueue(chatId, host, localPort, flow = null) {
    if (running.has(chatId)) return false;
    try { flows.check(chatId, flow); } catch { return false; } // they wait for you
    const c = cfg();
    let chat;
    let items;
    try { chat = loadChat(c, chatId); items = readQueue(c, chatId); } catch { return false; }
    if (waitsForQuota(c, chat)) return false; // after the turn that waits, in your order
    if (safe?.on && safe.left?.includes(chatId)) return false; // it could not be set apart
    for (const x of items) if (x.state !== 'held' && !isUnknown(x) && !isSending(x) && !allowed(chat, x)) { x.state = 'held'; markItem(c, chatId, x.id, 'held'); }
    items = readyItems(items).filter((x) => x.state !== 'held');
    // one turn takes 20 files: the messages after that go out with the next one
    let files = 0;
    const full = items.findIndex((x) => (files += x.attachments?.length ?? 0) > 20);
    if (full > 0) items = items.slice(0, full);
    if (!items.length) return false;
    const ids = items.flatMap((x) => x.attachments ?? []);
    const kept = keptFiles(c, chatId, ids).map((f) => f.id);
    const text = items.map((x) => x.text).join('\n\n');
    const req = { ...(flow ? { flow } : {}), localLearning: items.every(x => !x.remoteInput), acmBody: { text, attachments: kept }, queueIds: items.map((x) => x.id), telegram: items.find((x) => x.telegram)?.telegram, lostFiles: ids.length - kept.length, headers: { host }, socket: { localPort } };
    streamTurn(req, null, c, chat).catch(() => { if (!running.has(chatId)) telegram.unsent(req.queueIds); }); // not started: they are still in the queue
    return true;
  }

  const takeover = createTakeover({ cfg: () => cfg(), env, running, turns, acceptance, externalOf, streamTurn: (...x) => streamTurn(...x) });
  async function streamTurn(req, res, c, chat) {
    const body = req.acmBody ?? await readBody(req);
    let text = typeof body.text === 'string' ? body.text.trim() : '';
    let attachments = [];
    try { attachments = resolveAttachments(c, chat.id, body.attachments); } catch (e) { throw new HttpError(400, e.message); }
    if (!text && !attachments.length) throw new HttpError(400, 'Tin nhắn trống');
    if (!text) text = 'Xem các tệp đính kèm.';
    if (text.length > 200_000) throw new HttpError(413, 'Tin nhắn quá dài');
    if (running.has(chat.id)) throw new HttpError(409, 'Chat này đang chạy một lượt khác');
    if (chat.placeAsk) throw new HttpError(409, 'Chưa rõ dự án của chat này đang ở thư mục nào. Mở lại chat và chọn thư mục rồi gửi.');
    // its project is on its way to another folder, and this chat has not got there yet
    const moving = movingNow(c.hub);
    if (moving && (!moving.from || within(chat.cwd, moving.from))) {
      recoverMove(c, { env }).catch(() => {});
      throw new HttpError(409, 'Dự án của chat này đang được chuyển sang thư mục khác và chưa xong. ACVX đang làm tiếp, chờ vài giây rồi gửi lại.');
    }
    const shownFiles = attachments.map(({ id, name, mime, size, image, folder, files }) => ({ id, name, mime, size, image, ...(folder ? { folder, files } : {}) }));

    // the step of a workflow it belongs to, with what that step may do
    // a turn that cannot be recorded does not start: your message stays where it is
    const notWritten = (e) => `Chưa gửi được: không ghi được vào thư mục dữ liệu của ACVX (${e.code ?? e.message}). Kiểm tra dung lượng ổ đĩa rồi gửi lại.`;
    // "Thử lại" / "Sửa" of one of your messages, as the Claude apps do it: in the chat itself. The chat goes back to just
    // before that message, and this turn sends it again, as it was or as you changed it (rewind.mjs). Only now that
    // nothing refuses the turn any more, and before anything of it is written.
    let rewound = null;
    if (body.rewind) {
      // a workflow under way goes by the turns of this chat: they are not taken from under it
      if (isOpen(flows.view(chat.id))) throw new HttpError(409, 'Chat này đang có một quy trình chưa xong');
      try { rewound = rewindChat(c, chat, { at: body.rewind.at, ts: body.rewind.ts }); } catch (e) {
        if (e.status) throw Object.assign(new HttpError(e.status, e.message), e.offer ? { offer: e.offer } : {});
        if (process.platform !== 'win32' || !HELD.includes(e.code)) throw new HttpError(507, notWritten(e));
        // Windows: the history is open somewhere, and a file that is open cannot be given its new file. Most often the
        // reader is ACVX's own second copy of this chat (chat-copies.mjs), begun when the last turn ended: it reads bit
        // by bit and lets go within a moment, but only while nothing here keeps it from going on. So this waits where
        // the rest can go on, `heldWaits` ms before each further attempt, and then begins again from the start:
        // whatever was asked of this chat meanwhile is seen (another turn has it, its project is being moved), and the
        // chat is read anew. Nothing of this turn was written yet, and the attempt changed nothing.
        const tried = req.acmHeld ?? 0;
        if (tried >= heldWaits.length) throw new HttpError(409, `Chưa gửi lại được: tệp lịch sử của chat này đang được mở ở nơi khác nên chưa thay được (${e.code}). Chờ vài giây rồi bấm lại.`);
        await new Promise((ok) => { setTimeout(ok, heldWaits[tried]); });
        return streamTurn(Object.assign(req, { acmBody: body, acmHeld: tried + 1 }), res, c, loadChat(c, chat.id));
      }
      // the card of a workflow that had ended, when its steps are among what left the chat
      const ended = flows.view(chat.id);
      if (ended && rewound.removed.some((e) => e.step?.run === ended.id)) try { flows.act(chat.id, 'close'); } catch { /* it stays: you can put it away */ }
    }
    try { saveChat(c, chat); } catch (e) { throw new HttpError(507, notWritten(e)); }
    const flow = flows.turn(chat.id, req.flow ?? null, Boolean(res || req.queueIds));
    browserLog.flush(chat.id); // your browser steps so far go before this message
    const controller = new AbortController();
    running.set(chat.id, controller);
    const inject = { fn: null }; // set by the active runner while it takes messages mid-turn
    const turnId = randomBytes(6).toString('hex');
    const turn = { id: turnId, inject, runKey: runKey(chat), log: createTurnLog([{ type: 'user', text: req.acmResume?.shown ?? text, ts: new Date().toISOString(), ...(shownFiles.length ? { attachments: shownFiles } : {}) }], undefined, { file: join(turnFiles(c), `${turnId}.ndjson`) }), draft: { no: 0, text: '' }, pages: new Set(), startedAt: Date.now() };
    turn.cwd = normCwd(chat.cwd);
    for (const other of turns.values()) {
      if (!sameFolder(other.cwd, turn.cwd)) continue;
      other.concurrent = turn.concurrent = true;
      try { other.keepPending?.((p) => { p.concurrent = true; }); } catch { /* chat gone */ }
    }
    turn.took = new Set(req.queueIds ?? req.acmResume?.took ?? []); // the queued messages it has: whoever sent one is told its reply
    turn.handed = new Set(); // messages the agent was given during this turn
    turn.stops = new Set(); // ids of the tasks of this turn that can be stopped
    turn.timing = createTiming();
    turns.set(chat.id, turn);
    const edits = board.follow(chat, turn);
    const pump = () => { for (const page of turn.pages) page.pump(); };
    // Keep one draft for reconnects. Only completed blocks belong in the replay log.
    const emit = (ev) => {
      if (turn.draft.text && ev.step === undefined && ['text', 'inject', 'status', 'done', 'tool', 'ask'].includes(ev.type)) turn.draft = { no: turn.draft.no + 1, text: '' };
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
      text: req.acmResume?.text ?? text, at: Date.now(), auto: req.acmResume ? (req.acmResume.auto ?? 0) + (req.acmResume.quota ? 0 : 1) : 0, ...(req.acmResume?.kept ?? {}),
      ...(Array.isArray(body.attachments) && body.attachments.length ? { attachments: body.attachments.slice(0, 20) } : {}),
      ...(req.queueIds ? { queueIds: req.queueIds } : {}), ...(req.telegram ? { telegram: req.telegram } : {}), ...(telegram.on() && turn.took.size ? { took: [...turn.took] } : {}), ...(flow ? { flow } : {}),
      turn: turn.id, ...(turn.concurrent ? { concurrent: true } : {}),
    };
    const before = chat.interrupted; // comes back when this turn cannot start
    delete chat.interrupted;
    /** Change what is kept for recovery, on disk and in the copy the turn saves. */
    const keepPending = (change, write = saveChat) => {
      const fresh = loadChat(c, chat.id);
      if (fresh.pendingTurn?.turn !== turn.id) return false;
      change(fresh.pendingTurn);
      write(c, fresh);
      if (chat.pendingTurn) change(chat.pendingTurn);
      return true;
    };
    // what the turn is doing could not be written: the chat's file says so, for the next start
    const run = followRun(c, chat.id, turn.id, { onBroken: () => keepPending((p) => { p.ledgerBroken = true; }, keepChat), again: repeatedCheck(c, chat.cwd) });
    if (run.broken) chat.pendingTurn.ledgerBroken = true;
    // not on disk that it began: after a crash nobody would know, so it does not begin
    try { saveChat(c, chat); } catch (e) {
      run.over();
      running.delete(chat.id);
      turns.delete(chat.id);
      throw new HttpError(507, notWritten(e));
    }
    turn.keepPending = keepPending;
    // you pressed Stop: should ACVX end before the turn does, it must not go on by itself
    controller.signal.addEventListener('abort', () => {
      const why = controller.signal.reason;
      turn.timing.stop();
      const mark = why?.name === 'AbortError' ? 'stopped' : why === updateAbort ? 'update' : null;
      if (mark) try { keepPending((p) => { p[mark] = true; }, keepChat); } catch { /* chat gone */ }
    }, { once: true });
    // out of the queue only now that the turn has them on disk
    if (req.queueIds) try { writeQueue(c, chat.id, readQueue(c, chat.id).filter((x) => !req.queueIds.includes(x.id))); } catch (e) {
      // they would go out again after this turn: it does not start, and they wait
      run.over();
      running.delete(chat.id);
      turns.delete(chat.id);
      try { const fresh = loadChat(c, chat.id); delete fresh.pendingTurn; keepChat(c, fresh); } catch { /* chat gone */ }
      throw e;
    }
    // another page that shows this chat still has the messages that left it
    if (rewound) emit({ type: 'rewound', at: body.rewind.at });
    if (req.lostFiles) emit({ type: 'warn', text: `${req.lostFiles} tệp đính kèm của tin chờ không còn nữa, nên tin đi mà không có chúng.` });
    if (req.acmResume) emit({ type: 'warn', text: req.acmResume.quota ? 'Đã có tài khoản dùng được: ACVX chạy tiếp lượt dừng vì hết quota.' : 'ACVX tự tiếp tục lượt bị ngắt lần trước (ACVX đã tắt giữa chừng).' });
    if (flow) emit({ type: 'flow', flow: flows.view(chat.id) });
    if (res) attachTurn(chat.id, res); // the page that sent it follows like any other (closing it does not abort)

    turn.open = run.open;
    const ui = {
      account: (name) => { turn.agent = name; }, // who has it, before the chat's file says so
      status: (t) => emit({ type: 'status', ...(typeof t === 'string' ? { text: t } : t) }), // words, or a step it waits for
      warn: (t) => emit({ type: 'warn', text: t }),
      event: (ev) => {
        if (ev?.type === 'delivery') {
          // the runner knows that the agent does not have it: it waits again
          try { markItem(c, chat.id, ev.id, ev.state); } catch { /* chat gone */ }
          return queueChanged(chat.id);
        }
        run.event(ev, controller.signal.aborted);
        watched?.event(ev);
        said.event(ev);
        emit(ev);
        if (teamAlone && ev?.type === 'team' && ev.phase === 'plan' && ['task', 'done'].includes(ev.status)) { // a team it is
          teamAlone = false;
          ui.warn('Các agent trong nhóm chưa dùng được Android của chat này, chỉ lượt một agent dùng được.');
        }
        if (ev?.type === 'inject') {
          turn.took.add(ev.id);
          // The runner took it in: it is part of this turn now, not waiting any more. The turn has
          // it on disk first, so it is not lost if ACVX ends before the history is written.
          try {
            const message = turnMessage({ id: ev.id, text: ev.text, attachments: ev.attachments?.map((f) => f.id) });
            keepPending((p) => { p.added = [...(p.added ?? []), message]; if (turn.telegram) p.telegram = turn.telegram; });
            markItem(c, chat.id, ev.id, null);
          } catch { /* chat gone */ }
          queueChanged(chat.id);
        }
      },
    };
    // what the turn waits for, once that takes a while; also when nothing is kept of it (Settings: Ngừng đo)
    const { timing } = turn;
    const waitsFor = (s) => ({ ...s, turnId: turn.id, text: STEP_SAYS[s.step] ?? '' });
    const live = timing.watch((s) => ui.status(waitsFor(s)));
    turn.waiting = (ev) => { const s = live.now(); return ev && ev.sequence !== s.sequence ? ev : { type: 'status', ...waitsFor(s), ...(ev?.seq ? { seq: ev.seq } : {}) }; };
    const flags = { browser: false }; // of this turn, for what is kept
    /** While `job` lasts the turn waits for `step`. */
    const during = async (step, job, more) => { const over = timing.open(step, more); try { return await job(); } finally { over(); } };
    let approveToken = approveTokens.get(chat.id);
    if (!approveToken) { approveToken = randomBytes(24).toString('hex'); approveTokens.set(chat.id, approveToken); }
    const approval = { url: `http://${req.headers.host}/api/approvals`, token: approveToken, record: null, denied: new Set(), looksOnly: (flow ? flow.permission : ceilingOf(chat.overrides)) === 'plan', byHand: Boolean(req.proof) }; // or a chat that does such a step again
    turnsByToken.set(approveToken, { chatId: chat.id, emit, approval, signal: controller.signal, run });
    approval.ask = (what, signal) => requestApproval({ chatId: chat.id, emit, approval, signal: controller.signal, run }, { tool_name: what.tool, input: what.input }, what, signal);
    let relayToken = null;
    let mobile = null; // the chat's Android emulator, for this turn
    let teamAlone = false; // it has one, but may be done by a team, which cannot use it
    // Checkpoint: the folder before the turn, so its changes can be shown and undone afterwards.
    let pre = null;
    let watched = null; // the tests and builds the agent runs (checks.mjs)
    const said = followSteps(); // every step, to hold what the agent says against (claims.mjs)
    let ranChecks = [];
    let seenAfter = false; // the folder was looked at before and after
    let treeAfter = null; // and how it was then
    let doubts = null; // what of the reply does not hold
    let changedBy = null; // the change this turn left
    let finished = false;
    let ended = { ok: false, error: '' }; // for the workflow this turn is a step of
    let waits = false; // no quota left: it goes on by itself later
    let unsure = false; // a team's own review could not tell
    const sayUnsaved = () => {
      if (!isUnsaved(c, chat.id) && isBeside(c, chat.id)) emit({ type: 'warn', text: 'Chưa nhập được lượt này vào lịch sử chat vì tệp khoá trong thư mục dữ liệu của ACVX không mở được. Lượt này đã nằm trong một tệp riêng cạnh lịch sử và ACVX sẽ nhập khi khoá dùng được. Đừng mở hai ACVX cùng lúc.' });
      if (isUnsaved(c, chat.id)) emit({ type: 'warn', text: 'Chưa ghi được lượt này vào thư mục dữ liệu của ACVX (ổ đĩa đầy hoặc tệp đang bị khoá). ACVX đang giữ nó trong bộ nhớ và sẽ ghi ngay khi ghi được. Hãy giải phóng dung lượng và đừng tắt ACVX lúc này.' }); };
    const recordCheckpoint = async (ok, outcome) => { // outcome: a team run's conclusion
      if (!pre) return;
      try {
        const post = await cpSnapshot(c, chat.cwd, `acm: sau lượt ở chat ${chat.id}`);
        if (!outcome) ranChecks = await watched.finish(post);
        const cp = await turnChanges(c, chat.cwd, pre, post, {
          ok: Boolean(ok), ...(outcome ? { outcome } : { checks: ranChecks }), idx: readChatTranscript(c, chat.id).length - 1, concurrent: Boolean(turn.concurrent),
        });
        seenAfter = true;
        treeAfter = post;
        if (!cp) return;
        const shared = board.sharedBy(chat, turn).filter((s) => cp.list?.some((f) => f.path === s.path));
        if (shared.length) cp.shared = shared.slice(0, 20);
        const fresh = loadChat(c, chat.id);
        fresh.checkpoints = [...(fresh.checkpoints ?? []), cp].slice(-50);
        keepChat(c, fresh);
        changedBy = cp;
        emit({ type: 'checkpoint', checkpoint: cp });
      } catch (e) {
        emit({ type: 'note', text: `Không ghi được thay đổi của lượt này: ${e.message}` });
      }
    };
    /** What the agent said it did, against what was seen: kept with the chat, in its log, and shown below the reply. */
    const recordClaims = async (over = true) => {
      try {
        const earlier = over ? await earlierRuns(c, loadChat(c, chat.id), pre) : [];
        const fresh = loadChat(c, chat.id);
        const record = claimsOf({ chat: fresh, entries: readChatTranscript(c, chat.id), steps: said.steps(), checks: ranChecks, cp: changedBy, seen: seenAfter, tree: treeAfter, earlier, concurrent: Boolean(turn.concurrent), startedAt: turn.startedAt, turn: turn.id, proof: Boolean(req.proof), over });
        if (!record) return;
        const { problem } = keepClaims(c, fresh, record);
        if (over) emit({ type: 'claims', claims: record });
        if (problem) emit({ type: 'note', text: `Không ghi được nhật ký đối chiếu của lượt này: ${problem}` });
        if (over && !asked(readChatTranscript(c, chat.id).at(-1) ?? {})) doubts = record; // it waits for an answer of yours: not the moment to ask it something
      } catch (e) {
        emit({ type: 'note', text: `Không đối chiếu được câu trả lời của lượt này: ${e.message}` });
      }
    };
    /** The turn does not begin, and nothing of it is lost: what it was to do waits for you, once, whoever asked for it. */
    const keepUnbegun = (why) => {
      if (req.proof) return; // ACVX's own question: the reply it is about stays marked as it is
      const fresh = loadChat(c, chat.id);
      const { wait, until, ...had } = before ?? {}; // what waited already: it does not go on by itself any more
      const waits = { ask: had.ask ?? 'undo', stoppedAt: Date.now() };
      if (req.acmResume) {
        if (before) fresh.interrupted = { ...had, ...waits };
      } else {
        const ts = new Date().toISOString();
        const files = attachments.map(({ id, name, mime, size, image, path, folder, files: count }) => ({ id, name, mime, size, image, path, ...(folder ? { folder, files: count } : {}) }));
        keepChatTranscript(c, chat.id, [{ ts, role: 'user', text, turn: turn.id, ...(flow ? { step: flow } : {}), ...(files.length ? { attachments: files } : {}) }, { ts, role: 'assistant', text: '', cut: 'failed', error: UNDO_UNSTARTED(why) }]);
        if (!flow) { // a step waits in its workflow's card
          const { session, turn: id, queueIds, update, pre: _, concurrent, ...rest } = fresh.pendingTurn ?? chat.pendingTurn ?? { text, at: Date.now() };
          fresh.interrupted = before?.text
            ? { ...had, ...waits, took: [...(had.took ?? []), ...(rest.took ?? [])], added: [...(had.added ?? []), { id, text, at: rest.at, ...(rest.attachments ? { attachments: rest.attachments } : {}) }, ...(rest.added ?? [])] }
            : { ...rest, why: 'undo', ...waits };
        }
      }
      fresh.title ??= titleFrom(text);
      keepChat(c, fresh);
    };
    /** Of a turn that was cut off: tests that failed in it still count for what a later one says. */
    const keepRuns = async () => { if (c.claims?.on !== false && controller.signal.reason !== updateAbort) await recordClaims(false); };
    try {
      const updating = clis.working();
      if (updating) {
        ui.status(`Đang cập nhật ${updating.label}. Lượt này chạy ngay khi xong.`);
        await during('update', () => Promise.race([updating.done, new Promise((stop) => { controller.signal.addEventListener('abort', stop, { once: true }); })]));
      }
      const accepting = acceptance.stopFolder(turn.cwd);
      if (accepting) { await during('check', () => accepting); const kept = loadChat(c, chat.id).accept; if (kept) chat.accept = kept; }
      const checking = checks.stopFolder(turn.cwd);
      if (checking) {
        await during('check', () => checking);
        chat.checkpoints = loadChat(c, chat.id).checkpoints; // how it ended was written meanwhile
      }
      // A turn that only reads needs no way back. Any other is not begun without one that is on the disk: should ACVX
      // end before the turn does, its changes can still be shown and undone. The agent has nothing yet.
      const reads = (flow?.permission ?? chat.overrides?.permission) === 'plan';
      if (c.checkpoints?.enabled !== false && !reads) {
        let why = null;
        if (snapshotAllowed(chat.cwd)) {
          // it is quick once the project was recorded; the first time can take minutes
          let over = null;
          try {
            const step = neverRecorded(c, chat.cwd) ? 'first' : 'snapshot';
            const taken = await cpSnapshot(c, chat.cwd, `acm: trước lượt ở chat ${chat.id}`, {
              signal: controller.signal,
              onStep: (at) => { over?.(); over = timing.open(at === 'lock' ? 'lock' : step); },
              onBroken: () => emit({ type: 'note', text: 'Mốc hoàn tác gần nhất của dự án này bị hỏng (có thể do mất điện). ACVX đã giữ nó riêng và ghi mốc mới; lượt này vẫn hoàn tác được.' }),
            });
            over();
            over = timing.open('record');
            if (!keepPending((p) => { p.pre = taken; })) throw new Error('chat không còn giữ lượt này');
            pre = taken;
          } catch (e) { why = e.message; } finally { over?.(); }
        } else if (res || req.you || req.queueIds || flow) {
          // a whole disk or your home folder is never recorded: you are there, and are told
          emit({ type: 'note', text: 'Không ghi trạng thái của thư mục này (ổ đĩa hoặc thư mục người dùng), nên không hoàn tác được những gì lượt này thay đổi.' });
        } else why = 'thư mục này là ổ đĩa hoặc thư mục người dùng, ACVX không ghi trạng thái của nó';
        if (pre) watched = followChecks(c, chat.cwd);
        else if (why !== null && !controller.signal.aborted) {
          keepUnbegun(why);
          throw new Error(UNDO_UNSTARTED(why));
        }
      }
      // The chat's browser: open it if needed and give the agent its tools for this turn.
      let browser = null;
      let browserIssue = null; // the chat's browser could not be reached this turn: the agent is told why
      let bid = chat.browser;
      let b = bid ? allBrowsers(c, env)[bid] : null;
      flags.browser = Boolean(b);
      const connected = b ? timing.open('browser') : null;
      try {
        if (b?.real && b.profile) {
          // that profile has acm's extension: go through it (no "Allow" prompt on every connection)
          try {
            const viaExt = await during('probe', () => routeViaExtension(b, hub, { probeBase: `http://${req.headers.host}/ext-probe`, env }), { quiet: true });
            const eb = viaExt ? allBrowsers(cfg(), env)[viaExt] : null;
            if (eb) { ui.status(`${b.name}: điều khiển qua extension ACVX`); bid = viaExt; b = { ...eb, name: b.name, profileName: b.profileName }; }
          } catch { /* keep Remote debugging */ }
        }
        if (b?.ext && !b.connected) {
          // the extension's service worker may be asleep (Chrome idles it): it reconnects by itself
          ui.status(`Đợi ${b.name} nối lại với ACVX…`);
          if (await during('wake', () => hub.waitFor(b.ext, EXT_WAIT_MS, controller.signal, { again: 2000 }), { quiet: true })) b = allBrowsers(cfg(), env)[bid] ?? b;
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
      } finally { connected?.(); }
      // one agent or a team: the chat's mode (or settings'), or /team, /solo at the start of this message
      const askedAll = req.acmResume?.text ?? text; // what you wrote, also when the turn goes on with one that was cut off
      // a team's run that was cut off goes on as a team, however it was asked for
      const how = req.acmResume && goesOn(c, chat, askedAll) ? { mode: 'team', text } : turnTeamMode(c, chat, text);
      /** The chat's Android, for a turn of one agent: the agents of a team cannot use it. */
      const withMobile = async () => {
        if (!chat.mobile) return {};
        const name = mobiles.list().find((m) => m.id === chat.mobile)?.name ?? chat.mobile.replace(/^avd:/, '');
        try {
          mobile = await during('mobile', () => mobiles.begin(chat, {
            url: `http://${req.headers.host}/api/mobile`, signal: controller.signal, ask: (what, signal) => approval.ask(what, signal), onStart: () => ui.status(`Đang mở ${name}…`),
          }));
          if (!mobile.already) ui.status(`Đã mở ${name}`);
          return { mobile };
        } catch (e) {
          if (!controller.signal.aborted) ui.warn(`Không mở được ${name}: ${e.message}. Lượt này chạy không có Android.`);
          return { mobileIssue: { name, reason: e.message } };
        }
      };
      const android = how.mode === 'solo' ? await withMobile() : {};
      // answers picked on a question card: saved with your message (strings only, bounded)
      const answers = Array.isArray(body.answers) ? body.answers.slice(0, 6).map((a) => (a && typeof a === 'object' ? {
        picks: (Array.isArray(a.picks) ? a.picks : []).filter((p) => typeof p === 'string').slice(0, 12).map((p) => p.slice(0, 300)),
        ...(typeof a.other === 'string' && a.other.trim() ? { other: a.other.trim().slice(0, 2000) } : {}),
      } : null)) : null;
      turn.pre = pre;
      turn.code = Boolean(res || req.localLearning) && c.codeMode?.on === true;
      const opts = { learning: Boolean(res || req.localLearning), ...(res || req.localLearning ? {} : { unattended: true }), ui, signal: controller.signal, env, approval, browser, browserIssue, ...android, answers, attachments, inject, ...(flow ? { permission: flow.permission } : {}), ...(req.proof ? { byHand: true } : {}), ...(req.acmResume?.shown ? { shownText: req.acmResume.shown } : {}), ...(runTurn ? { runTurn } : {}) };
      if (how.mode !== 'solo') keepPending((p) => { p.team = true; });
      teamAlone = how.mode !== 'solo' && Boolean(chat.mobile);
      // the agent is not called before it is on disk that it has been: else the record still says
      // "nothing yet", and after a crash the turn would go on by itself, whatever it had done
      // you ended the workflow while its step was getting ready: it is stopped before an agent has it
      try { flows.check(chat.id, flow); } catch (e) { if (!controller.signal.aborted) { ui.warn(e.message); controller.abort(); } }
      if (!run.started() && !controller.signal.aborted) {
        const fresh = loadChat(c, chat.id);
        if (before) fresh.interrupted = before; // still there to go on with
        else {
          const ts = new Date().toISOString();
          const files = attachments.map(({ id, name, mime, size, image, path, folder, files: count }) => ({ id, name, mime, size, image, path, ...(folder ? { folder, files: count } : {}) }));
          keepChatTranscript(c, chat.id, [{ ts, role: 'user', text, turn: turn.id, ...(flow ? { step: flow } : {}), ...(files.length ? { attachments: files } : {}) }, { ts, role: 'assistant', text: '', cut: 'failed', error: LEDGER_UNSTARTED }]);
        }
        fresh.title ??= titleFrom(text);
        keepChat(c, fresh);
        throw new Error(LEDGER_UNSTARTED);
      }
      ui.preview = (text) => {
        // longer than that, the rest shows when it is done
        if (turn.draft.text.length < TURN_BYTES_MAX / 16) turn.draft.text += text;
        pump();
      };
      let result;
      if (how.mode === 'solo') result = await withTiming(turn.timing, () => sendMessage(c, chat, how.text, opts));
      else {
        timing.hand();
        result = await during('plan', () => runTeam(c, chat, attachments.length ? `${how.text}\n\n${attachmentNote(attachments)}` : how.text, { ...opts, auto: how.mode === 'auto', asked: askedAll, again: Boolean(req.acmResume) }), { quiet: true });
        // auto: the planner found it small, so one agent does it like a normal turn
        if (result?.simple && !controller.signal.aborted) {
          ui.status('Việc nhỏ: một agent làm');
          Object.assign(opts, await withMobile());
          result = await withTiming(turn.timing, () => sendMessage(c, chat, how.text, opts));
        }
      }
      turn.timing.mark('over');
      if (controller.signal.reason !== updateAbort) {
        const ok = !controller.signal.aborted && Boolean(result?.executionOk ?? result?.ok); // how it ran, not what review said
        keepTiming(turn, { ok, team: how.mode !== 'solo' && !result?.simple && Boolean(result?.team), outcome: controller.signal.aborted ? 'stopped' : result?.team ? result.outcome : ok ? 'ok' : 'failed', flags });
      }
      finished = result?.ok || !controller.signal.aborted;
      ended = { ok: Boolean(result?.ok), error: result?.error?.message ?? '' };
      unsure = result?.outcome === 'unverified';
      if (result?.exhausted && !controller.signal.aborted) {
        const fresh = loadChat(c, chat.id);
        const wait = waiting({ cfg: cfg(), state: loadState(env), chat: fresh, pending: fresh.pendingTurn, before: req.acmResume ? null : before, began: result.began });
        if (wait) {
          fresh.interrupted = wait;
          fresh.title ??= titleFrom(text);
          keepChat(c, fresh);
          waits = true; waitCount += 1;
          emit({ type: 'warn', text: `Chờ quota: ACVX tự chạy tiếp lượt này khoảng ${fmtTime(wait.until)}. Hãy để ACVX và máy tính mở.` });
        }
      }
      await recordCheckpoint(result?.ok, result?.outcome);
      // a team has its own evidence and review; a turn that was cut off said nothing final
      if (result?.ok && !result.team && !controller.signal.aborted && c.claims?.on !== false) await recordClaims();
      else if (!result?.team) await keepRuns();
      sayUnsaved();
      emit({ type: 'done', result });
      if (!controller.signal.aborted && !waits) remote.notify(chat, result?.ok ? 'done' : result?.outcome === 'unverified' ? 'unverified' : 'failed');
    } catch (error) {
      finished = !controller.signal.aborted;
      ended = { ok: false, error: error.message };
      timing.mark('over');
      if (controller.signal.reason !== updateAbort) keepSteps(turn, { outcome: controller.signal.aborted ? 'stopped' : 'failed', flags });
      await recordCheckpoint(false);
      await keepRuns();
      sayUnsaved();
      emit({ type: 'done', result: { ok: false, error: { kind: 'error', message: error.message } } });
      if (!controller.signal.aborted) remote.notify(chat, 'failed');
    } finally {
      live.end();
      approval.ask = async () => ({ allow: false });
      turnsByToken.delete(approveToken);
      if (relayToken) {
        turnsByToken.delete(relayToken);
        relay.endTurn(relayToken);
      }
      mobile?.end();
      for (const a of [...approvals.values()]) if (a.chatId === chat.id) a.finish({ allow: false, message: 'Lượt đã kết thúc.' });
      // Startup recovery needs the saved request only for turns interrupted by the updater.
      if (finished || controller.signal.reason !== updateAbort) {
        try { const fresh = loadChat(c, chat.id); if (fresh.pendingTurn) { delete fresh.pendingTurn; keepChat(c, fresh); } } catch { /* chat deleted */ }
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
          if (flow && fresh.interrupted && !fresh.interrupted.flow) { fresh.interrupted.flow = flow; keepChat(c, fresh); }
          if (ended.ok) asks = asked(readChatTranscript(c, chat.id).at(-1) ?? {});
        } catch { /* chat deleted */ }
      }
      running.delete(chat.id);
      turns.delete(chat.id);
      turnEndedAt.set(chat.id, Date.now());
      // messages you sent meanwhile go out now (not after Stop: they wait for you to send or drop them)
      const sendNow = sendAfterStop.delete(chat.id);
      if (sendNow || !controller.signal.aborted) flushQueue(chat.id, String(req.headers?.host), req.socket?.localPort, sendNow ? flow : null);
      // the next step, unless a message of yours went first; closing for an update, it waits (flows.recover)
      if (controller.signal.reason !== updateAbort) flows.turnOver(chat.id, flow, { ...ended, stopped: controller.signal.aborted, asked: Boolean(asks), seen: Boolean(pre) });
      // The gate: once for a message of yours, and only when nothing else is going on in the chat. Its answer is not asked about again.
      const ask = doubts && !safe?.on && !req.proof && !flow && (res || req.localLearning) && !controller.signal.aborted && !running.has(chat.id) ? proofFor(cfg(), chat, doubts, { text, busy: isOpen(flows.view(chat.id)) || readQueue(cfg(), chat.id).length > 0, agent: cfg().profiles[loadChat(cfg(), chat.id).current]?.provider }) : null;
      // the project's own check, when you asked for one after each change; the gate's turn comes first and hands it on
      // to the next turn there is, also when you stop it or write something meanwhile
      const checkNow = () => {
        const due = dueChecks.get(chat.id);
        if (!due || running.has(chat.id)) return;
        dueChecks.delete(chat.id);
        if (!safe?.on) checks.auto(chat.id, due);
      };
      if (changedBy) { if (changedBy.ok && !controller.signal.aborted) dueChecks.set(chat.id, changedBy.id); else dueChecks.delete(chat.id); }
      if (ask) streamTurn({ proof: true, acmBody: { text: ask }, headers: { host: String(req.headers?.host) }, socket: { localPort: req.socket?.localPort } }, null, cfg(), loadChat(cfg(), chat.id)).catch(checkNow);
      else if (controller.signal.reason !== updateAbort) checkNow();
      // for the daily brief, now that the chat has it all; closing for an update, or waiting for quota, the turn is not over
      if (controller.signal.reason !== updateAbort && !waits) {
        let question = asks;
        if (!question && ended.ok && telegram.on()) try { question = asked(readChatTranscript(c, chat.id).at(-1) ?? {}); } catch { /* chat deleted */ }
        happened(chat, { turn: turn.id, kind: 'turn', state: controller.signal.aborted ? 'stopped' : unsure ? 'unverified' : ended.ok ? 'ok' : 'failed' }, Boolean(question), [...turn.took]);
        if (changedBy?.checks?.length) happened(chat, { turn: changedBy.id, kind: 'check', state: verdict(changedBy.checks).state, tree: changedBy.post ?? null });
      }
      turn.over = true;
      clis.tick(); // an update you asked for was waiting for this
      copies.touched(chat.id);
      for (const page of turn.pages) page.end(); // a slow one still gets the rest
      if (!turn.pages.size) turn.log.close();
    }
  }

  // The page says when the first words were on screen; in a very short turn that comes after its end.
  const unpainted = new Map(); // turn id -> save(ms since you sent the message)
  /** Where the turn waited (turn-steps.mjs), once: it may end twice, when something fails after the agent is done. */
  function keepSteps(turn, { outcome, painted = null, team = false, flags }) {
    if (turn.stepsKept || cfg().ui?.measure === false) return;
    turn.stepsKept = true;
    saveSteps(cfg(), turn.timing.steps({ outcome: ['ok', 'stopped'].includes(outcome) ? outcome : team && outcome === 'passed' ? 'ok' : 'failed', painted, team, flags }));
  }
  function keepTiming(turn, how) {
    const { id } = turn;
    if (cfg().ui?.measure === false) return;
    const save = (painted) => {
      clearTimeout(timer);
      if (unpainted.get(id) === save) unpainted.delete(id);
      saveTiming(turn.timing.result({ ...how, painted }), { env });
      keepSteps(turn, { ...how, painted });
    };
    const timer = setTimeout(save, 3000, null);
    timer.unref();
    if (turn.painted !== undefined || !turn.pages.size) return save(turn.painted ?? null);
    unpainted.set(id, save);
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

  const projectsApi = apiProjects({ cfg, env, externalOf, folderBusy, relay, runIndex, running });
  // the requests of each part of the page; what belongs to turns, the queue and starting up stays here
  const routes = [
    apiAccounts({ cfg, clis, ensure, env, logins, missingBins, overview, recheckQuota, running, startLogin, syncQuota }),
    apiBrowsers({ browserLog, cfg, env, EXT_WAIT_MS, hub }),
    apiMobiles({ mobiles }),
    apiClis({ cfg, clis, env }),
    apiStorage({ cfg, copies, upkeep, env }),
    brief.route,
    telegram.route,
    apiReviews({ cfg, env, reviews }),
    apiNights({ cfg, env, nights }),
    apiSafe({ cfg, env, safe, running }),
    apiTeams({ cfg, env, flows, overview, turns }),
    projectsApi,
    apiChat({
      acceptance, takeover, approvals, attachTurn, cfg, chatView, checks, enqueue, env, externalOf, fileUrl, flows, flushQueue, queueChanged,
      mobiles, recount: (schedule) => { scheduleCount = null; stuckSchedules.delete(schedule); }, relay, resendItem, resumeInterrupted, running, sendAfterStop, stopWaiting, streamTurn, turns, unpainted,
    }),
  ];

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
        if (url.pathname === '/api/mobile' && req.method === 'POST' && req.headers['x-acm-mobile-token']) {
          // an agent's step on the chat's Android (src/mobile-mcp.mjs)
          const body = await readBody(req);
          const gone = new AbortController();
          res.on('close', () => gone.abort());
          const answer = await mobiles.call(String(req.headers['x-acm-mobile-token']), str(body?.tool, 40), body?.args ?? {}, gone.signal);
          if (!answer) throw new HttpError(401, 'This turn is over.');
          return sendJson(res, 200, answer);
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
      sendJson(res, error.status ?? 500, { error: error.message, ...(error.offer ? { offer: error.offer } : {}) });
    }
  });
  /* ---------- scheduled messages ---------- */
  let scheduleCount = null; // switched-on schedules, counted on each tick (null: count again)
  const stuckSchedules = new Set(); // ids of those that wait for you and could not be marked so on disk
  /**
   * Start every due schedule whose chat is free. Called every 30 s by the app (and by tests). It never throws: a chat
   * that cannot be read or written has nothing started, and does not keep the others from their time.
   */
  function tickSchedules(now = Date.now()) {
    if (safe?.on) return [];
    let c; let chats;
    try { c = cfg(); chats = listChats(c); } catch { return []; } // the folder cannot be read right now: how many are on is what it was
    const port = server.address()?.port;
    const started = [];
    let count = 0;
    for (const meta of chats) {
      try {
        if (!Array.isArray(meta.schedules) || !meta.schedules.length) continue;
        count += meta.schedules.filter((s) => s?.enabled).length;
        const due = meta.schedules.find((s) => isDue(s, now) && !stuckSchedules.has(s.id));
        if (!due || running.has(meta.id) || !port) continue; // busy: next tick
        if (runSchedule(c, meta.id, due.id, now, port)) started.push({ chat: meta.id, schedule: due.id });
      } catch { /* this chat cannot be read now, or its schedule is damaged: nothing was started, next tick */ }
    }
    scheduleCount = count;
    return started;
  }
  /** Returns whether its turn began. Nothing begins before it is on disk that this run has had its time. */
  function runSchedule(c, id, which, now, port) {
    const chat = loadChat(c, id);
    const s = chat.schedules.find((x) => x.id === which);
    if (!s || !isDue(s, now)) return false;
    const held = chat.interrupted?.ask === 'undo'; // a request waits there for you: not one more behind it, over and over
    const text = `[Lịch hẹn · ${describeSchedule(s)}] ${s.prompt}`;
    const before = s.nextAt;
    // one run even when several slots were missed while acm was closed
    s.lastAt = new Date(now).toISOString();
    s.nextAt = nextRun(s, now);
    if (held) s.missedAt = s.lastAt; else delete s.missedAt;
    try { saveChat(c, chat); } catch {
      // not written for sure: it is still due, and nothing began. Else nobody knows what the next start would find: it waits for you
      let there = null;
      try { there = loadChat(c, id).schedules.find((x) => x.id === which); } catch { /* not known */ }
      if (there?.nextAt !== before) holdSchedule(c, id, which, now);
      return false;
    }
    if (held) return false;
    const req = { acmBody: { text }, headers: { host: `127.0.0.1:${port}` }, socket: { localPort: port } };
    let began = false;
    streamTurn(req, null, c, chat).catch(() => {
      if (began) return; // it ran: what became of it is in the chat
      try {
        const fresh = loadChat(c, id);
        const mine = fresh.schedules?.find((x) => x.id === which);
        if (mine) { mine.missedAt = new Date(now).toISOString(); keepChat(c, fresh); }
      } catch { /* the chat is gone */ }
    });
    began = running.has(id); // it takes the chat before it first waits
    return began;
  }
  /** It does not run again before you looked at it. */
  function holdSchedule(c, id, which, now) {
    stuckSchedules.add(which);
    try {
      const fresh = loadChat(c, id);
      const mine = fresh.schedules?.find((x) => x.id === which);
      if (mine) { mine.stuck = new Date(now).toISOString(); keepChat(c, fresh); }
    } catch { /* it is held here as long as this program runs */ }
  }
  /* ---------- turns that wait for quota (quota-wait.mjs) ---------- */
  let waitCount = 0;
  /** One turn at a time goes on, so that they do not all begin in the same second. Called every 30 s by the app. */
  function tickQuotaWait(now = Date.now()) {
    if (safe?.on) return null;
    let c; let got;
    try { c = cfg(); got = readyChats(c, loadState(env), { busy: (id) => running.has(id), now }); } catch { return null; }
    waitCount = got.count;
    for (const id of got.late) try { const chat = letBe(c, id); if (chat) saveChat(c, chat); } catch { /* with the next round */ }
    const port = server.address()?.port;
    // one that cannot go on now does not keep the next one from it
    const goesOn = (x) => { try { return resumeInterrupted(x, `127.0.0.1:${port}`, port); } catch { return false; } };
    const id = port ? got.ready.find(goesOn) ?? null : null;
    try { awake?.want(c.pool.autoContinue === true && c.pool.keepAwake !== false && (running.size > 0 || waitCount > 0)); } catch { /* the computer may go to sleep then */ }
    return id;
  }
  /** Its turn no longer waits; it stays there to go on with by hand. */
  function stopWaiting(id) {
    const c = cfg();
    const chat = running.has(id) ? null : letBe(c, id);
    if (chat) { saveChat(c, chat); waitCount = Math.max(0, waitCount - 1); }
    return Boolean(chat);
  }
  server.on('close', () => awake?.end());
  // attachments have no size limit: a multi-GB upload must not be cut by Node's 5-minute request
  // timeout (the server is on 127.0.0.1 only; headersTimeout still guards slow headers)
  server.requestTimeout = 0;
  // Node closes a connection after 5 idle seconds. On a busy computer that can meet the next request on
  // its way in, which then fails (ECONNRESET). Browsers let go after 5 minutes: let them be first
  server.keepAliveTimeout = 10 * 60_000;
  server.on('close', remote.close);
  server.on('close', checks.close);
  server.on('close', acceptance.close);
  server.on('close', brief.end);
  server.on('close', telegram.end);
  server.on('close', reviews.close);
  server.on('close', nights.close);
  const stopLearning=startLearning(() => { if (safe?.on) throw new Error('opened safely'); return {...cfg(),historyHub}; });
  server.on('close', stopLearning);
  const status = () => {
    // Paired devices and future schedules keep the server alive, but can survive a restart.
    // Scheduled and remote turns use the same running map as local turns.
    // each reason by its name, so that a wait can be explained: a sign-in under way, a CLI being replaced (here, or by
    // another ACVX on this computer), a chat that could not be written yet and would go with this process
    const cli = clis.working();
    const updateBlockedBy = [logins.size > 0 && 'login', nights.running() && 'queue', cli && (cli.theirs ? 'cli-elsewhere' : 'cli'), anyUnsaved() && 'unsaved'].filter(Boolean);
    const updateBlocked = updateBlockedBy.length > 0;
    return { lastSeen, turns: running.size, logins: logins.size, updateBlocked, updateBlockedBy,
      busy: running.size > 0 || updateBlocked || remote.active() || (scheduleCount ?? 0) > 0 || waitCount > 0 || nights.waits() };
  };
  /** Stop every running turn (quitting from the tray): resolves once they ended, or after waitMs. */
  // the desktop updater asks a running ACVX to quit after verifying the download
  let prepareUpdate = () => false;
  const onPrepareUpdate = (fn) => { prepareUpdate = fn; };
  async function stopAll(waitMs = 10_000, { forUpdate = false } = {}) {
    clis.close(); // the turns that end now must not start one
    checks.close();
    acceptance.close();
    reviews.end();
    nights.end();
    const tidied = Promise.all([upkeep.close(), copies.close()]);
    closeWarmCodex();
    closeWarmClaude();
    for (const ctl of running.values()) ctl.abort(forUpdate ? updateAbort : new Error('ACVX quits')); // not a Stop by you: nothing is kept
    const until = performance.now() + waitMs;
    while (running.size && performance.now() < until) await new Promise((r) => setTimeout(r, 100));
    await Promise.race([tidied, new Promise((r) => setTimeout(r, 5000).unref())]);
    brief.end(); // the turns that ended are in it
    telegram.end();
    await Promise.race([reviews.idle(), new Promise((r) => setTimeout(r, 5000).unref())]); // its copy goes with it
    await Promise.race([nights.idle(), new Promise((r) => setTimeout(r, 5000).unref())]);
    reviews.close();
    nights.close();
    await treesStopped(); // a few seconds at most
    const updating = clis.working();
    if (updating && !updating.theirs) await Promise.race([updating.done, new Promise((r) => setTimeout(r, 60_000).unref())]); // not half a program
    if (!forUpdate) await mobiles.quit(); // after an update the new ACVX goes on with them
  }
  /** Ask the providers for quota (rate-limit aware, see refreshQuotas) and save it. One at a time. */
  let quotaRun = null;
  /** Ask the provider for these accounts' quota now and merge it into the saved state (quiet). */
  async function recheckQuota(c, names) {
    try {
      const fresh = await refreshQuotas(c, loadState(env), { names, fetchImpl, force: true, env });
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
        const fresh = await refreshQuotas(cfg(), loadState(env), { fetchImpl, force, env });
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
  /** From the timer: look for new versions of the agents' programs (only when you turned that on), then start what is due. */
  function tickClis() {
    if (safe?.on) return;
    try { if (cfg().ui?.cliAutoUpdate === true) clis.check().catch(() => {}); } catch { /* the settings cannot be read right now */ }
    clis.tick();
  }
  return { server, token, status, stopAll, onPrepareUpdate, runIndex, syncNative, syncQuota, resumeInterrupted, recoverFlows: flows.recover, recoverClis: clis.recover, tickClis, tickSchedules, tickQuotaWait, tickBrief: brief.tick, tickTelegram: telegram.tick, tickUpkeep: () => { upkeep.tick(); try { tidyHistory(cfg()); } catch { /* the settings cannot be read right now */ } }, tickCopies: copies.tick, tickNights: nights.tick, goOnImport: projectsApi.goOnImport, remoteAutostart: () => (safe?.on ? undefined : remote.autostart()) };
}

/** What a resumed turn shows as your message: the request itself is already in the history. */

export { recordCutChanges, recoverInterrupted };

/** Throws EADDRINUSE when somebody has the port and keeps it for `ms`. */
async function portFree(port, ms = 2000) {
  for (const end = performance.now() + ms; port;) {
    const s = createNetServer();
    try {
      await new Promise((ok, no) => { s.once('error', no); s.listen(port, '127.0.0.1', ok); });
      await new Promise((ok) => { s.close(ok); });
      return;
    } catch (e) { if (e.code !== 'EADDRINUSE' || performance.now() >= end) throw e; }
    await new Promise((r) => { setTimeout(r, 200); });
  }
}

/** `safe`: { on: true, startedAt }: opened after its server ended by itself. Nothing begins by itself until you end that (safe.mjs). */
export async function startWebUi({ port = 4317, env = process.env, safe = null } = {}) {
  const contain = container({ env });
  /** `job` after `first` ms, once, and every `ms`: none of them can end the server, or keep the others from their time. */
  const every = (name, job, ms, first = null) => {
    const safe = contain(name, job);
    if (first !== null) setTimeout(safe, first).unref();
    if (ms) setInterval(safe, ms).unref();
    return safe;
  };
  ownBuildId(); // the code loaded now, before anything can patch it (see build-id.mjs)
  await portFree(port); // before anything looks at a chat: who has the port may be an ACVX with turns at work
  const { server, token, status, stopAll, onPrepareUpdate, runIndex, syncNative, syncQuota, resumeInterrupted, recoverFlows, recoverClis, tickClis, tickSchedules, tickQuotaWait, tickBrief, tickTelegram, tickUpkeep, tickCopies, tickNights, goOnImport, remoteAutostart } = createAcmServer({ env, awake: createAwake(), safe });
  try { const c = loadConfig(env); if (c) { securePrivateFiles(c, env); placeKeys(() => loadConfig(env)).catch(() => {}); } } catch { /* best effort */ }
  // A turn cannot outlive the app: clear "turn running" marks left by a previous run that was stopped
  // mid-turn, so the native-session mirror and the chat list are not held up by them. The request of
  // such a turn becomes chat.interrupted; recent ones are resumed once the server listens.
  let toResume = [];
  let failed = null;
  let cutShown = Promise.resolve();
  try {
    const c = loadConfig(env);
    if (c) {
      try { copyConfig(env); } catch { /* with the next change of a setting */ }
      try { nameDesktopGrant(c, env); } catch { /* until then every step on the desktop is asked */ }
      toResume = await recoverInterrupted(c);
      tidyRuns(c);
      if (safe?.on) { toResume = []; failed = 'apart'; safe.left = setApart(c, env).left; failed = null; }
      else try { await recoverMove(c, { env }); } catch { /* tried again when you send there, or change a folder */ }
      cutShown = recordCutChanges(c).catch(() => {}); // a big folder takes a while: the window does not wait for it
    }
  } catch (e) { if (failed) throw e; /* else nothing to clear */ }
  try { if (loadConfig(env)) recoverFlows(); } catch { /* asked about at the next start */ }
  // Claude turns saved by an older acm with the session's running total as their cost (once; backed up)
  try { const c = loadConfig(env); if (c) fixClaudeCosts(c); } catch { /* stats only */ }
  // chats an older acm made by importing another chat's own session (shown twice): to the trash
  if (!safe?.on) try { const c = loadConfig(env); if (c) dropDuplicateChats(c); } catch { /* best effort */ }
  // Live history: index a transcript as soon as any account/agent writes to it.
  let watcher = null;
  try { const c = loadConfig(env); if (c) watcher = watchTranscripts(c.hub, (files) => { contain('index', () => runIndex(files))(); contain('sync', () => syncNative(files))(); }, { external: externalConfig(env) }); } catch { /* periodic pass still runs */ }
  server.on('close', () => watcher?.close());
  // Share newly installed skills/MCP with every account and platform (unless turned off).
  const share = () => { try { const c = loadConfig(env); if (c) autoLibrary(c, { env }); } catch { /* reported in the UI scan */ } };
  if (!safe?.on) share();
  // Keep the shared history index current while the app runs: once at start, then every 5 minutes.
  every('index', () => runIndex(), 5 * 60_000, 1500);
  // Safety net when a file watch event is missed: check linked native sessions every 8 s (stat only
  // unless the file changed).
  every('sync', () => syncNative(), 8000);
  // Give back heap V8 kept after bursts (indexing, long transcripts): see memtrim.mjs
  const stopTrim = startMemoryTrim();
  server.on('close', stopTrim);
  // Quota: once a minute in the background, so the page only reads it (no request per page load).
  every('quota', () => syncQuota(), 60_000)();
  await new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', ok);
  });
  const actual = server.address().port;
  // The agents' own programs: put one back that was cut off, then look for new versions now and then. Only the ACVX that has the port
  const goOn = () => {
    try { if (loadConfig(env)) goOnImport(); } catch { /* the next import does it */ }
    recoverClis();
  };
  if (safe?.on) {
    // you ended the safe opening: what a start does by itself is done now. Turns that were cut off still wait for you
    safe.goOn = contain('safe', () => { goOn(); share(); recoverMove(loadConfig(env), { env }).catch(() => {}); if (env.ACM_LEARNING_PILOT !== '1') contain('phone', () => remoteAutostart())(); });
  } else goOn();
  every('programs', tickClis, 15_000);
  // scheduled messages: check every 30 s (a run missed while acm was closed goes now, once)
  every('schedules', () => tickSchedules(), 30_000, 5000);
  every('quota-wait', () => tickQuotaWait(), 30_000, 6000);
  every('nights', () => tickNights(), 60_000, 9000);
  // the daily brief: off, this does nothing; it starts no turn and does not keep ACVX open
  every('brief', tickBrief, 30_000)();
  every('telegram', tickTelegram, 30_000)();
  every('upkeep', tickUpkeep, 5 * 60_000)(); // no round this early: it settles what the setting is
  every('copies', tickCopies, 5 * 60_000, 60_000); // the first time every chat is read: not while the window opens
  // phone access left on before a reboot: bring the relay and its tunnel back (the address changes)
  if (env.ACM_LEARNING_PILOT !== '1') every('phone', () => remoteAutostart(), 0, 3000); // what went wrong is shown in Settings
  // only once what the cut-off turn changed is told apart from what comes next
  if (toResume.length) every('resume', async () => { await cutShown; for (const id of toResume) contain('resume', () => resumeInterrupted(id, `127.0.0.1:${actual}`, actual))(); }, 0, 2000);
  // keep an installed extension pointing at this acm (same folder: the browser reloads it)
  try { const c = loadConfig(env); if (c?.extension?.key && existsSync(extensionDir(env))) writeExtension(c, actual, env); } catch { /* shown in Settings */ }
  return { server, token, status, stopAll, onPrepareUpdate, url: `http://127.0.0.1:${actual}/` };
}
