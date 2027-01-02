/*
 * One chat: reading and changing it, its messages, files, changes, checks and schedules.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { copyAttachments, linkAttachments, saveAttachmentStream, saveFolderFileStream, startFolder } from '../attachments.mjs';
import { verifyLog } from '../claim-log.mjs';
import { branchChat, chatDoubts, chatPaths, decideChatDoubt, deleteChat, loadChat, placeChat, readChatTranscript, readQueue, saveChat, writeQueue } from '../chats.mjs';
import { changes as cpChanges, fileDiff as cpDiff, readAhead, snapshot as cpSnapshot, undo as cpUndo } from '../checkpoint.mjs';
import { allBrowsers } from '../chrome.mjs';
import { PERMISSION_MODES, ceilingWith, loadState, narrower, widestMode } from '../config.mjs';
import { isSending, isUnknown } from '../delivery.mjs';
import { allLimits } from '../handoff.mjs';
import { scanLibrary } from '../library.mjs';
import { syncChatFromNative } from '../native-sync.mjs';
import { readDocx, readPptx } from '../office.mjs';
import { handoffEntries } from '../orchestrator.mjs';
import { normCwd, sameFolder, setProjectPermission } from '../projects.mjs';
import { PROVIDERS, normalizeEffort } from '../providers.mjs';
import { MAX_SCHEDULES, normalizeSchedule } from '../schedule.mjs';
import { suggestAgent } from '../suggest.mjs';
import { isEco } from '../resources.mjs';
import { stopTask } from '../task-stop.mjs';
import { readRun, tasksOf } from '../team-run.mjs';
import { TEAM_MODES, normalizeTeam, teamPresets } from '../team.mjs';
import { saverModes } from '../token-saver.mjs';
import { readXlsx } from '../xlsx.mjs';
import { projectFiles, suggest } from './complete.mjs';
import { describe, resolveInside, saveText } from './files.mjs';
import { HttpError, nullable, readBody, sendJson, str } from './http.mjs';
import { learnUndone } from './undone.mjs';

/** `route(req, res, at)`: false when the request is not one of these. */
export function apiChat({
  acceptance, takeover, approvals, attachTurn, cfg, chatView, checks, enqueue, env, externalOf, fileUrl, flows, flushQueue, mobiles, queueChanged, recount,
  relay, resendItem, resumeInterrupted, running, sendAfterStop, stopWaiting, streamTurn, turns, unpainted,
}) {
  let skillCache = null; // skills for "/" suggestions, refreshed each minute
  /** You are about to write here: what the turn's snapshot has to read is read now. */
  const soon = (c, chat) => { if (!isEco(c) && c.checkpoints?.enabled !== false && chat.overrides?.permission !== 'plan' && !running.has(chat.id)) void readAhead(c, chat.cwd, { env }); };
  return async function route(req, res, { a, b, c2, parts, method, url }) {
    if (a === 'chats' && b) {
      const c = cfg();
      const chat = loadChat(c, b);
      if (!c2 && method === 'GET') {
        soon(c, chat);
        if (!running.has(chat.id)) await syncChatFromNative(c, chat).catch(() => 0); // latest native messages
        return sendJson(res, 200, { chat: chatView(c, chat), transcript: readChatTranscript(c, chat.id) });
      }
      if (c2 === 'place' && method === 'POST') { // a restored chat: which folder its project has now
        if (running.has(chat.id)) throw new HttpError(409, 'Chat đang chạy, dừng nó trước');
        return sendJson(res, 200, { chat: chatView(c, placeChat(c, chat.id, str((await readBody(req)).cwd, 1000))) });
      }
      if (c2 === 'accept') { // what the work has to do before it is done, and what shows that (acceptance.mjs)
        const what = parts[3];
        const known = (e) => { throw e.status ? new HttpError(e.status, e.message) : e; };
        if (method !== 'GET') {
          const body = method === 'DELETE' ? {} : await readBody(req);
          try {
            if (method === 'PUT' && !what) acceptance.save(chat.id, body.items);
            else if (method === 'POST' && what === 'run') acceptance.run(chat.id, Array.isArray(body.ids) ? body.ids : null);
            else if (method === 'POST' && what === 'read') acceptance.read(chat.id);
            else if (method === 'POST' && what === 'tick' && [true, false, null].includes(body.ok)) await acceptance.tick(chat.id, body.id, body.ok);
            else if (method === 'DELETE' && what === 'run') acceptance.stop(chat.id);
            else throw new HttpError(404, 'Không có thao tác này');
          } catch (e) { known(e); }
        }
        return sendJson(res, 200, await acceptance.view(chat.id));
      }
      if (c2 === 'team-run' && method === 'GET') {
        const r = readRun(c, chat.id);
        return sendJson(res, 200, { run: r && { summary: r.plan.summary, tasks: tasksOf(r, { live: !r.over && running.has(chat.id) }), outcome: r.outcome ?? null } });
      }
      if (c2 === 'takeover') { // to another account or agent, while it is at work (takeover.mjs)
        if (method === 'GET') return sendJson(res, 200, await takeover.preview(chat.id));
        if (method === 'POST') return sendJson(res, 200, await takeover.start(chat.id, await readBody(req), { host: String(req.headers.host), localPort: req.socket.localPort }));
      }
      if (c2 === 'handoff' && method === 'GET') {
        const all = readChatTranscript(c, chat.id);
        const { text, missing } = handoffEntries(c, chat, all);
        return sendJson(res, 200, { text, missing, limits: allLimits(all, chat.keep), own: Boolean(chat.keep) });
      }
      if (c2 === 'suggest' && method === 'GET') { soon(c, chat); return sendJson(res, 200, { suggestion: suggestAgent(c, loadState(env), chat) }); }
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
          delete chat.overrides.ceiling; // you chose it yourself: what a step of a workflow might do holds this chat no longer
          setProjectPermission(c, chat.cwd, chat.overrides.permission ?? null); // the project's next new chat starts with it
        }
        if ('browser' in body) {
          const had = chat.browser;
          if (body.browser && allBrowsers(c, env)[body.browser]) chat.browser = body.browser; else delete chat.browser;
          if (chat.browser !== had) relay.forget(chat.id);
        }
        if ('mobile' in body) {
          if (mobiles.list().some((m) => m.id === body.mobile)) chat.mobile = body.mobile; else delete chat.mobile;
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
        const gone = deleteChat(c, chat.id); // refused while part of it is only in memory: the chat stays as it is
        relay.forget(chat.id);
        return sendJson(res, 200, gone);
      }
      if (c2 === 'doubts') {
        if (method === 'POST') {
          const { name, sha, back } = await readBody(req) ?? {};
          if (typeof name !== 'string' || typeof sha !== 'string' || typeof back !== 'boolean') throw new HttpError(400, 'Quyết định không hợp lệ');
          if (running.has(chat.id)) throw new HttpError(409, 'Chat đang chạy, dừng nó trước');
          decideChatDoubt(c, chat.id, name, { sha, back });
        }
        return sendJson(res, 200, { parts: chatDoubts(c, chat.id) });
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
        // Thử lại / Sửa tin of a workflow's step: the new chat may do what that step might, not more. Its mode goes by
        // what your accounts are set to today; the ceiling is kept whatever they are, for they may be set to more tomorrow.
        // Rẽ nhánh, which keeps the step's reply, is a chat of your own from there on: it has the old chat's settings.
        const step = body.keep === 'reply' ? null : e.step?.permission;
        if (PERMISSION_MODES[step]) {
          const may = narrower(branch.overrides?.permission, step, widestMode(c, branch.overrides));
          branch.overrides = { ...branch.overrides, ...(may ? { permission: may } : {}), ceiling: ceilingWith(branch.overrides, step) };
          saveChat(c, branch);
        }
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
        const d = describe(chat.cwd, url.searchParams.get('path') ?? '', chat.moved);
        return sendJson(res, 200, { ...d, root: chat.cwd, url: d.dir ? null : fileUrl(chat.id, d.rel) });
      }
      if (c2 === 'sheet' && method === 'GET') {
        const { abs } = resolveInside(chat.cwd, url.searchParams.get('path') ?? '', chat.moved);
        if (statSync(abs).size > 40 * 1024 * 1024) throw new HttpError(413, 'File Excel quá lớn để xem trước (trên 40 MB)');
        try { return sendJson(res, 200, { sheets: readXlsx(readFileSync(abs)) }); } catch (e) { throw new HttpError(422, `Không đọc được file Excel: ${e.message}`); }
      }
      if (c2 === 'file' && method === 'PUT') {
        // the viewer's editor (and "Add instructions"): text files inside the project only
        if (running.has(chat.id)) throw new HttpError(409, 'Agent đang chạy trong chat này, đợi xong rồi sửa');
        const body = await readBody(req);
        return sendJson(res, 200, saveText(chat.cwd, str(body.path, 1000) ?? '', body.text, { mtime: body.mtime ?? null, create: Boolean(body.create), moved: chat.moved }));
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
        const { abs, rel } = resolveInside(chat.cwd, url.searchParams.get('path') ?? '', chat.moved);
        if (statSync(abs).size > 80 * 1024 * 1024) throw new HttpError(413, 'File quá lớn để xem trước (trên 80 MB)');
        const imgUrl = (part) => `${fileUrl(chat.id, rel)}?part=${encodeURIComponent(part)}`;
        try {
          const buf = readFileSync(abs);
          return sendJson(res, 200, /\.pptx$/i.test(abs) ? readPptx(buf, { imgUrl }) : readDocx(buf, { imgUrl }));
        } catch (e) { throw new HttpError(422, `Không đọc được file: ${e.message}`); }
      }
      if (c2 === 'open' && method === 'POST') {
        const body = await readBody(req);
        const { abs } = resolveInside(chat.cwd, body.path, chat.moved);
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
        recount(parts[3]); // for the idle check; one that waited for you to look at it goes on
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
      if (c2 === 'claims' && method === 'GET') return sendJson(res, 200, verifyLog(c, chat));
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
          if (cp.live || cp.undone || cp.reverted?.includes(onlyPath) || cp.concurrent || [...turns.values()].some(t => sameFolder(t.cwd, chat.cwd))) {
            throw new HttpError(409, 'Mốc đã hoàn tác hoặc có lượt chạy cùng thư mục');
          }
          const r = await cpUndo(c, chat.cwd, cp.pre, cp.post, { onlyPath, skip: cp.reverted });
          const fresh = loadChat(c, chat.id);
          const mine = (fresh.checkpoints ?? []).find((x) => x.id === cp.id);
          // one that another program holds open is not back yet: the turn can be undone again for it
          if (mine && single && !r.conflicts.length && !r.large.length && !r.held.length) (mine.reverted ??= []).push(onlyPath);
          if (mine && !r.held.length && (!single || mine.reverted?.length === mine.files)) mine.undone = { at: new Date().toISOString(), restored: r.restored.length + r.removed.length, conflicts: r.conflicts, ...(r.large.length ? { large: r.large.length } : {}) };
          saveChat(c, fresh);
          learnUndone(c, fresh, mine);
          return sendJson(res, 200, { ...r, chat: chatView(c, fresh) });
        }
      }
      if (c2 === 'resume' && method === 'POST') {
        if (running.has(chat.id)) throw new HttpError(409, 'Chat này đang chạy một lượt khác');
        if (!chat.interrupted?.text) throw new HttpError(404, 'Không có lượt bị ngắt để tiếp tục');
        try { flows.check(chat.id, chat.interrupted.flow); } catch (e) { throw new HttpError(e.status ?? 409, e.message); }
        // false: its start could not be written to disk; the turn is still there to go on with
        if (!resumeInterrupted(chat.id, String(req.headers.host), req.socket.localPort, { you: true })) throw new HttpError(507, 'Chưa tiếp tục được: không ghi được vào thư mục dữ liệu của ACVX. Kiểm tra dung lượng ổ đĩa rồi bấm lại.');
        return sendJson(res, 200, { ok: true });
      }
      if (c2 === 'no-wait' && method === 'POST') return sendJson(res, 200, { ok: stopWaiting(chat.id) });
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
    return false;
  };
}
