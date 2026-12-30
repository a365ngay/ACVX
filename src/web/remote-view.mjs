/*
 * What a paired phone may see and do, on top of the same chats as the page. It gets a narrow
 * projection of one chat; what it asks for goes through the same queue, turns and approvals.
 */

import { randomBytes } from 'node:crypto';
import { closeSync, existsSync, openSync, readSync, statSync, unlinkSync } from 'node:fs';
import { extname } from 'node:path';
import { desktopRemote } from '../../remote/desktop.mjs';
import { createChat, loadChat, readChatTranscript, readQueue, saveChat, writeQueue } from '../chats.mjs';
import { loadState, resolveRunSettings } from '../config.mjs';
import { sameFolder } from '../projects.mjs';
import { pickProfile } from '../orchestrator.mjs';
import { listModels } from '../models.mjs';
import { MAX_REMOTE_ATTACHMENT, attachmentPath, resolveAttachments, saveAttachment, startAttachment } from '../attachments.mjs';
import { fileDiff as cpDiff, undo as cpUndo } from '../checkpoint.mjs';
import { resolveInside } from './files.mjs';
import { PROVIDERS, normalizeEffort } from '../providers.mjs';
import { learnUndone } from './undone.mjs';
import { leftOpen } from './public/todos.js';
import { STATES, WHYS } from './public/verdict.js';
import { alarms } from '../claims.mjs';

// Remote phones: inline pictures and videos only, sent in chunks that fit the Relay's 2 MB frame
// limit after base64 and encryption (and stay under its 3 MB/s per-connection budget).
const REMOTE_PICTURE = /\.(png|jpe?g|webp|gif)$/i;
const REMOTE_VIDEO = /\.(mp4|webm|m4v|ogv)$/i;
const REMOTE_MEDIA = /\.(png|jpe?g|webp|gif|mp4|webm|m4v|ogv)$/i;
const REMOTE_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg' };
const REMOTE_CHUNK = 384 * 1024;

/** How a change was checked, in words the phone translates. The command stays on the PC. */
const checkWords = (x) => (x ? { state: x.state, label: STATES[x.state], ...(x.why ? { why: WHYS[x.why] } : {}) } : undefined);

export function createRemote({ env, cfg, running, turns, sendAfterStop, approvals, enqueue, queueChanged, flushQueue, resendItem, resumeInterrupted = () => false, checkOf = null, port }) {
  // Remote devices receive a narrow projection of one chat. Never forward
  // HTTP requests, file handles, account settings or raw tool/approval events.
  const recent = new WeakMap();
  function remoteHistory(c, chat, record) {
    let history = recent.get(record);
    if (!history || history.updatedAt !== chat.updatedAt) {
      const all = readChatTranscript(c, chat.id);
      const start = Math.max(0, all.length - 61);
      const entries = all.slice(start).map((e, i) => ({ role: e.role, text: String(e.text ?? '').slice(-32001), attachments: e.attachments, flow: e.flow, idx: start + i, todosOpen: leftOpen(all, start + i) })).reverse();
      history = { updatedAt: chat.updatedAt, entries };
      recent.set(record, history);
    }
    return history;
  }
  // Tool steps, thinking and task lists of a reply, trimmed for the phone (names and short details only).
  function remoteSteps(flow, todosOpen) {
    const out = [];
    for (const f of Array.isArray(flow) ? flow : []) {
      if (f?.k === 'tool') out.push({ k: 'tool', name: String(f.name ?? '').slice(0, 60), detail: String(f.detail ?? '').slice(0, 160), ...(f.sub ? { sub: true } : {}) });
      else if (f?.k === 'think' && f.text) out.push({ k: 'think', text: String(f.text).slice(0, 1500) });
      else if (f?.k === 'todos' && Array.isArray(f.todos)) {
        const todos = f.todos.slice(0, 30).map(t => ({ text: String(t?.text ?? '').slice(0, 200), status: String(t?.status ?? '') }));
        const prev = out.findLast(x => x.k === 'todos');
        if (prev) prev.todos = todos; else out.push({ k: 'todos', todos, ...(todosOpen ? { ended: true } : {}) });
      }
    }
    return out.slice(-60);
  }
  // Agent, model and effort choices for phones allowed to control the chat. No e-mail, key or quota.
  let modelCache = { at: 0, list: null };
  function remoteOptions(c, chat) {
    if (Date.now() - modelCache.at > 60000) modelCache = { at: Date.now(), list: listModels(c, env) };
    const profiles = Object.entries(c.profiles).filter(([, p]) => p.enabled !== false).map(([name, p]) => ({ name, provider: p.provider }));
    const ids = [...new Set(profiles.map(p => p.provider))].filter(id => PROVIDERS[id]);
    const next = pickProfile(c, loadState(env), chat);
    const settings = next ? resolveRunSettings(c, next, chat.overrides) : null;
    return {
      pinned: Boolean(chat.pinned), current: chat.current ?? null, profiles: profiles.slice(0, 40),
      next: next ? { name: next.name, provider: next.provider, model: settings.model ?? null, effort: settings.effort ?? null } : null,
      providers: Object.fromEntries(ids.map(id => [id, {
        label: PROVIDERS[id].label, efforts: PROVIDERS[id].efforts ?? [], model: c.providers[id]?.model ?? null,
        models: (modelCache.list?.[id] ?? []).filter(m => m.needs === undefined).slice(0, 40).map(m => ({ id: m.id, label: m.label ?? m.id, ...(m.efforts?.length ? { efforts: m.efforts } : {}) })),
      }])),
      overrides: Object.fromEntries(ids.map(id => [id, { model: chat.overrides?.byProvider?.[id]?.model ?? null, effort: chat.overrides?.byProvider?.[id]?.effort ?? null }])),
    };
  }
  // Files a phone uploads in chunks (any type, like the desktop's paperclip), appended to a file on disk until complete.
  const uploads = new Map();
  const dropUpload = (u) => { uploads.delete(u.id); u.file.abort(); };
  function remoteUpload(c, chat, r) {
    for (const u of uploads.values()) if (Date.now() - u.at > 300000) dropUpload(u);
    if (typeof r.data !== 'string' || r.data.length > 524288 || !/^[\w-]+$/.test(r.data)) throw Error();
    const bytes = Buffer.from(r.data, 'base64url');
    let u;
    if (r.offset === 0 && r.uploadId == null) {
      if (typeof r.name !== 'string' || !r.name.trim() || r.name.length > 200) throw Error();
      if (!Number.isSafeInteger(r.size) || r.size < 1 || r.size > MAX_REMOTE_ATTACHMENT || uploads.size >= 8) throw Error();
      u = { id: randomBytes(8).toString('hex'), chat: chat.id, size: r.size, got: 0, file: startAttachment(c, chat.id, r.name, { max: MAX_REMOTE_ATTACHMENT }) };
      uploads.set(u.id, u);
    } else {
      u = uploads.get(r.uploadId);
      if (!u || u.chat !== chat.id || r.offset !== u.got) throw Error();
    }
    u.at = Date.now();
    if (!bytes.length || u.got + bytes.length > u.size) { dropUpload(u); throw Error(); }
    try { u.file.append(bytes); } catch (e) { dropUpload(u); throw e; }
    u.got += bytes.length;
    if (u.got < u.size) return { upload: { uploadId: u.id, got: u.got } };
    uploads.delete(u.id);
    const saved = u.file.finish();
    return { upload: { got: u.got, attachment: { id: saved.id, name: saved.name, size: saved.size, image: saved.image } } };
  }
  return desktopRemote({
    // A new chat in the project of a chat the phone already controls.
    create(record) {
      const c = cfg();
      const from = loadChat(c, record.chat);
      if (from.id !== record.chat || record.createdAt !== from.createdAt || !existsSync(from.cwd)) throw Error();
      const chat = createChat(c, { cwd: from.cwd, profile: null });
      return { chat: chat.id, title: String(chat.title || 'Chat mới').slice(0, 100), createdAt: chat.createdAt };
    },
    // One chunk of a picture or video the phone shows inline: a picture attached to this chat, or a
    // project file a recent message embeds as ![…](path). Nothing else in the project is reachable.
    media(record, request) {
      const c = cfg();
      const chat = loadChat(c, record.chat);
      if (chat.id !== record.chat || record.createdAt !== chat.createdAt) throw Error();
      const offset = request.offset ?? 0;
      if (!Number.isSafeInteger(offset) || offset < 0) throw Error();
      let abs;
      if (typeof request.attachment === 'string') {
        if (!REMOTE_PICTURE.test(request.attachment)) throw Error();
        abs = attachmentPath(c, chat.id, request.attachment);
      } else if (typeof request.path === 'string' && request.path.length <= 500 && REMOTE_MEDIA.test(request.path)) {
        const ref = [`](${request.path})`, `](<${request.path}>)`];
        const texts = [...(turns.get(chat.id)?.log.recent(100) ?? []).map(e => e.text), ...remoteHistory(c, chat, record).entries.map(e => e.text)];
        if (texts.some(t => typeof t === 'string' && ref.some(r => t.includes(r)))) abs = resolveInside(chat.cwd, request.path, chat.moved).abs;
      }
      if (!abs || !REMOTE_MEDIA.test(abs)) throw Error();
      const info = statSync(abs);
      if (!info.isFile()) throw Error();
      const limit = REMOTE_VIDEO.test(abs) ? 40 * 1024 * 1024 : 20 * 1024 * 1024;
      if (info.size > limit) return { size: info.size, tooLarge: true };
      if (offset > info.size) throw Error();
      const chunk = Buffer.alloc(Math.min(REMOTE_CHUNK, info.size - offset));
      const fd = openSync(abs, 'r');
      try { readSync(fd, chunk, 0, chunk.length, offset); } finally { closeSync(fd); }
      return { size: info.size, offset, mime: REMOTE_MIME[extname(abs).slice(1).toLowerCase()], data: chunk.toString('base64url') };
    },
    env,
    activity: (chat, canApprove) => {
      let title;
      try { title = String(loadChat(cfg(), chat).title || '').slice(0, 100) || undefined; } catch { /* keep the saved title */ }
      return { ...(title ? { title } : {}), running: running.has(chat), waiting: !!canApprove && [...approvals.values()].some(a => a.chatId === chat) };
    },
    describe(record, known, pairing, canApprove, control) {
      if (!/^[0-9a-f]{8}$/.test(record.chat)) throw Error('Chọn một chat trên PC trước khi ghép nối');
      const c = cfg();
      const chat = loadChat(c, record.chat);
      if (chat.id !== record.chat) throw Error('Chat không tồn tại');
      const title = String(chat.title || chat.id).slice(0, 100);
      if (pairing) return { chat: chat.id, title, createdAt: chat.createdAt };
      if (record.createdAt !== chat.createdAt) throw Error();
      const turn = turns.get(chat.id);
      const queue = readQueue(c, chat.id);
      const pending = canApprove && [...approvals.entries()].find(([, a]) => a.chatId === chat.id);
      const approval = pending ? { id: pending[0], tool: pending[1].tool, input: pending[1].input, truncated: pending[1].truncated } : null;
      // the newest change is looked at against the files as they are, so its word can change by itself
      const last = chat.checkpoints?.at(-1);
      const lastCheck = last?.checks ? checkOf?.(c, chat, last) : null;
      const version = [chat.id, chat.updatedAt, lastCheck ? lastCheck.state + (lastCheck.why ?? '') : '', chat.interrupted?.at, turn?.startedAt, turn?.log.count, approval?.id, queue.map(q => q.id + (q.inject ? '+' : q.state ? '?' : '')).join(','), control ? 'c' : ''].join('/');
      if (known === version) return { version };
      const messages = [];
      let left = 32000, stepsLeft = 24000;
      // What each turn changed in the project, shown under its reply like the desktop's checkpoint card.
      const changed = new Map();
      for (const cp of (chat.checkpoints ?? []).slice(-20)) {
        const card = { id: cp.id, files: cp.files, add: cp.add ?? 0, del: cp.del ?? 0, ok: cp.ok !== false, ...(cp.outcome ? { outcome: cp.outcome } : {}),
          ...(cp.undone ? { undone: { conflicts: cp.undone.conflicts?.length ?? 0, ...(cp.undone.large ? { large: cp.undone.large } : {}) } } : {}),
          ...(cp.checks && !cp.undone ? { check: checkWords(cp === last ? lastCheck : checkOf?.(c, chat, cp)) } : {}),
          list: (cp.list ?? []).slice(0, 30).map(f => ({ path: String(f.path).slice(-200), status: f.status, add: f.add, del: f.del, ...(f.binary ? { binary: true } : {}), ...(f.large ? { large: true } : {}) })) };
        changed.set(cp.idx, [...(changed.get(cp.idx) ?? []), card]);
      }
      // how many things of a reply do not hold (claims.mjs); the list itself is on the computer
      const doubts = new Map((chat.claims ?? []).slice(-20).map((x) => [x.idx, alarms(x).length]));
      function add(role, text, attachments, flow, idx, todosOpen) {
        // Only ids of this chat's own picture attachments; names and paths stay on the PC.
        const ids = role === 'user' && Array.isArray(attachments) ? attachments.map(a => (typeof a === 'string' ? a : a?.id))
          .filter(id => typeof id === 'string' && attachmentPath(c, chat.id, id)) : [];
        const files = ids.filter(id => REMOTE_PICTURE.test(id)).slice(0, 8);
        // Other files: their names only (as uploaded), never their contents or paths.
        const docs = ids.filter(id => !REMOTE_PICTURE.test(id)).slice(0, 10).map(id => id.replace(/^\d{14}-[0-9a-f]{6}-/, '').slice(-80));
        let steps = role === 'assistant' && stepsLeft > 0 ? remoteSteps(flow, todosOpen) : [];
        if (steps.length) {
          const size = JSON.stringify(steps).length;
          if (size > stepsLeft) steps = [];
          else stepsLeft -= size;
        }
        const checkpoints = changed.get(idx) ?? [];
        if (!['user', 'assistant'].includes(role) || typeof text !== 'string' || (!text && !files.length && !docs.length && !steps.length && !checkpoints.length) || !left || messages.length >= 60) return;
        const part = text.slice(-left);
        messages.unshift({ role, text: part.length < text.length ? '…' + part : part, ...(files.length ? { files } : {}), ...(docs.length ? { docs } : {}), ...(steps.length ? { steps } : {}), ...(checkpoints.length ? { checkpoints } : {}), ...(role === 'assistant' && doubts.get(idx) ? { doubts: doubts.get(idx) } : {}) });
        left -= part.length;
      }
      // The running turn, grouped like the desktop: each message you sent, then one reply with its steps.
      const live = [];
      let status = null, waits = null, background = [];
      for (const e of turn?.log.recent(500) ?? []) {
        if (e.type === 'user' || e.type === 'inject') { live.push({ role: 'user', text: e.text, attachments: e.attachments }); continue; }
        if (e.type === 'status' && 'step' in e) waits = e.step ? String(e.text ?? '').slice(0, 160) : null;
        else if (e.type === 'status' || e.type === 'warn') status = String(e.text ?? '').slice(0, 160);
        if (e.type === 'background' && Array.isArray(e.tasks)) background = e.tasks.slice(0, 10).map(t => String(t?.label || t?.id || '').slice(0, 120));
        if (!['text', 'tool', 'thinking', 'todos'].includes(e.type)) continue;
        let reply = live.at(-1);
        if (reply?.role !== 'assistant') live.push(reply = { role: 'assistant', text: '', flow: [] });
        if (e.type === 'text') reply.text += (reply.text ? '\n\n' : '') + String(e.text ?? '');
        else if (e.type === 'tool') reply.flow.push({ k: 'tool', name: e.name, detail: e.detail, sub: e.sub });
        else if (e.type === 'thinking') reply.flow.push({ k: 'think', text: e.text });
        else reply.flow.push({ k: 'todos', todos: e.todos });
      }
      for (const m of live.reverse()) add(m.role, m.text, m.attachments, m.flow);
      const history = remoteHistory(c, chat, record);
      for (const e of history.entries) add(e.role, e.text, e.attachments, e.flow, e.idx, e.todosOpen);
      return { version, title, messages, approval, queued: queue.length, turn: turn?.startedAt ?? null,
        agent: chat.current || 'Tự chọn', partial: !left || messages.length >= 60 || history.entries.length > 60,
        ...(turn ? { live: { status: waits ?? status, background } } : {}),
        // a cut-off turn the PC offers to go on with: why it waits and the steps in doubt, by name only
        ...(control && chat.interrupted?.text && !running.has(chat.id) ? { interrupted: {
          at: chat.interrupted.at ?? null, ...(chat.interrupted.ask ? { ask: String(chat.interrupted.ask) } : {}),
          steps: (chat.interrupted.steps ?? []).slice(0, 10).map(s => String(s).slice(0, 80)) } } : {}),
        ...(control ? {
          queue: queue.slice(0, 20).map(q => ({ id: q.id, text: String(q.text ?? '').slice(0, 300), inject: Boolean(q.inject), ...(q.state === 'unknown' ? { unknown: true } : q.state === 'held' ? { held: true } : {}), files: q.attachments?.length ?? 0 })),
          options: remoteOptions(c, chat),
        } : {}) };
    },
    act(record, request, image) {
      const c = cfg();
      const chat = loadChat(c, record.chat);
      if (chat.id !== record.chat || record.createdAt !== chat.createdAt) throw Error();
      if (request.op === 'approve') {
        const pending = approvals.get(request.approvalId);
        if (!pending || pending.chatId !== chat.id || (request.allow && pending.truncated) ||
            !request.turn || turns.get(chat.id)?.startedAt !== request.turn || running.get(chat.id)?.signal.aborted) throw Error();
        pending.finish(request.allow ? { allow: true, byUser: true } :
          { allow: false, byUser: true, message: 'Người dùng từ chối từ điện thoại.' });
        return;
      }
      if (request.op === 'stop') {
        if (!request.turn || turns.get(chat.id)?.startedAt !== request.turn) throw Error();
        running.get(chat.id)?.abort();
        return;
      }
      if (request.op === 'resume') {
        // the same as "Tiếp tục lượt bị ngắt" on the PC
        if (running.has(chat.id) || !chat.interrupted?.text || !resumeInterrupted(chat.id, `127.0.0.1:${port()}`, port(), { you: true })) throw Error();
        return;
      }
      if (request.op === 'settings') {
        // Same fields as the chat's agent picker on the PC. Permission mode stays a PC-only choice.
        if (typeof request.profile === 'string') {
          if (request.profile && c.profiles[request.profile]?.enabled === false) throw Error();
          if (request.profile && !c.profiles[request.profile]) throw Error();
          chat.pinned = Boolean(request.profile);
          if (request.profile) chat.current = request.profile;
        }
        if (typeof request.provider === 'string') {
          if (!PROVIDERS[request.provider]) throw Error();
          const cur = (chat.overrides.byProvider[request.provider] ??= {});
          if ('model' in request) {
            if (request.model !== null && (typeof request.model !== 'string' || !/^[\w.:@/[\]-]{1,100}$/.test(request.model))) throw Error();
            if (request.model) cur.model = request.model; else delete cur.model;
          }
          if ('effort' in request) {
            if (request.effort !== null && !(PROVIDERS[request.provider].efforts ?? []).includes(request.effort)) throw Error();
            if (request.effort) cur.effort = normalizeEffort(request.provider, request.effort); else delete cur.effort;
          }
        }
        saveChat(c, chat);
        return;
      }
      if (request.op === 'unqueue') {
        if (typeof request.queueId !== 'string' || request.queueId.length > 40) throw Error();
        const queue = readQueue(c, chat.id);
        if (request.queueId !== 'all' && !queue.some(q => q.id === request.queueId && !(q.inject && running.has(chat.id)))) throw Error();
        // Messages already handed to the running agent cannot be taken back.
        writeQueue(c, chat.id, request.queueId === 'all' ? queue.filter(q => q.inject && running.has(chat.id)) : queue.filter(q => q.id !== request.queueId));
        queueChanged(chat.id);
        return;
      }
      if (request.op === 'resend') {
        if (typeof request.queueId !== 'string' || !resendItem(chat.id, request.queueId)) throw Error();
        flushQueue(chat.id, `127.0.0.1:${port()}`, port());
        return;
      }
      if (request.op === 'flush') {
        if (!readQueue(c, chat.id).length) throw Error();
        if (running.has(chat.id)) {
          if (request.turn !== turns.get(chat.id)?.startedAt) throw Error();
          sendAfterStop.add(chat.id);
          running.get(chat.id).abort();
        } else if (!flushQueue(chat.id, '127.0.0.1:' + port(), port())) throw Error();
        return;
      }
      if (request.op === 'upload') return remoteUpload(c, chat, request);
      if (request.op === 'diff' || request.op === 'undo') {
        const cp = (chat.checkpoints ?? []).find(x => x.id === request.checkpointId);
        if (!cp) throw Error();
        if (request.op === 'diff') {
          const file = typeof request.path === 'string' && (cp.list ?? []).find(f => f.path === request.path);
          if (!file || file.binary) throw Error();
          return cpDiff(c, chat.cwd, cp.pre, cp.post, file.path).then(d => ({
            diff: { checkpointId: cp.id, path: file.path, text: d.text.slice(0, 120000), cut: d.cut || d.text.length > 120000 } }));
        }
        // Same rules as the desktop: never while a turn runs; files edited again since are kept.
        if (cp.undone || cp.concurrent || [...turns.values()].some(t => sameFolder(t.cwd, chat.cwd))) throw Error();
        return cpUndo(c, chat.cwd, cp.pre, cp.post, { skip: cp.reverted }).then(r => {
          const fresh = loadChat(c, chat.id);
          const mine = (fresh.checkpoints ?? []).find(x => x.id === cp.id);
          if (mine && !r.held.length) mine.undone = { at: new Date().toISOString(), restored: r.restored.length + r.removed.length, conflicts: r.conflicts, ...(r.large.length ? { large: r.large.length } : {}) };
          saveChat(c, fresh);
          learnUndone(c, fresh, mine);
          return { undo: { files: r.restored.length + r.removed.length, ...(r.large.length ? { large: r.large.length } : {}), ...(r.held.length ? { held: r.held.length } : {}), conflicts: r.conflicts.slice(0, 10).map(x => String(x).slice(-200)) } };
        });
      }
      const ids = request.attachments ?? [];
      if (!Array.isArray(ids) || ids.length > 10 || ids.some(id => typeof id !== 'string')) throw Error();
      resolveAttachments(c, chat.id, ids);
      if (request.op !== 'send' || typeof request.text !== 'string' || (!image && !ids.length && !request.text.trim()) || request.text.length > 8000) throw Error();
      const at = port();
      if (!running.has(chat.id) && readQueue(c, chat.id).length) throw Error();
      const saved = image && saveAttachment(c, chat.id, 'mobile.jpg', image);
      try {
        enqueue(c, chat, { text: request.text, attachments: [...ids, ...(saved ? [saved.id] : [])] }, '127.0.0.1:' + at, at, true);
      } catch (error) {
        if (saved && !readQueue(c, chat.id).some(q => q.attachments?.includes(saved.id))) {
          const file = attachmentPath(c, chat.id, saved.id);
          if (file) unlinkSync(file);
        }
        throw error;
      }
    },
  });
}
