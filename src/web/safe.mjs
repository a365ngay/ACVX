/*
 * ACVX opened safely after its server ended by itself (U4): nothing goes on by itself until you say so. What waited is
 * set apart on disk in words an older ACVX knows too (2.3.4: a queued message that is `held`, a turn that no longer waits
 * for quota), so going back to one does not send it either. A copy of it is made first.
 */
import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { keepChat, listChats, loadChat, readQueue, writeQueue } from '../chats.mjs';
import { PRIVATE, writeJsonAtomic } from '../fsx.mjs';
import { clearSafe, recoveryDir, setButton, tellLang } from '../reopen.mjs';
import { isDue, nextRun } from '../schedule.mjs';
import { HttpError, readBody, sendJson } from './http.mjs';

const COPIES = 3;
const SHOWN_MS = 7 * 86_400_000;

/**
 * Sets apart what would go out by itself. Throws when its copy cannot be written: nothing was changed then.
 * One chat that cannot be read or written is told of (`left`), and the gate of the server still holds it back.
 * `only`: these chats, not all.
 */
export function setApart(c, env, { now = Date.now(), only = null } = {}) {
  const waits = [];
  const left = [];
  for (const { id } of listChats(c)) {
    if (only && !only.includes(id)) continue;
    try {
      const { interrupted } = loadChat(c, id);
      const queue = readQueue(c, id);
      if (interrupted || queue.length) waits.push({ chat: id, ...(interrupted ? { interrupted } : {}), ...(queue.length ? { queue } : {}) });
    } catch { left.push(id); }
  }
  if (!waits.length) return { waits: 0, left };
  const dir = recoveryDir(env);
  writeJsonAtomic(join(dir, `copy-${now}.json`), { v: 1, at: now, waits }, { mode: PRIVATE });
  for (const old of readdirSync(dir).filter((f) => /^copy-\d+\.json$/.test(f)).sort().slice(0, -COPIES)) rmSync(join(dir, old), { force: true });
  for (const { chat: id, queue, interrupted } of waits) {
    try {
      if (queue) writeQueue(c, id, queue.map(({ inject: _, ...x }) => (x.state === 'unknown' ? x : { ...x, state: 'held', apart: true })));
      if (interrupted?.wait) { const chat = loadChat(c, id); delete chat.interrupted.wait; keepChat(c, chat); }
    } catch { left.push(id); }
  }
  return { waits: waits.length, left };
}

/** A time that passed meanwhile is not caught up on: it is said, and the next one counts. */
export function skipDue(c, now = Date.now()) {
  let n = 0;
  for (const meta of listChats(c)) {
    if (!meta.schedules?.some?.((s) => isDue(s, now))) continue;
    try {
      const chat = loadChat(c, meta.id);
      for (const s of chat.schedules) if (isDue(s, now)) { s.missedAt = new Date(now).toISOString(); s.nextAt = nextRun(s, now); n += 1; }
      keepChat(c, chat);
    } catch { throw new HttpError(507, 'Chưa thoát được chế độ mở an toàn: không ghi được lịch hẹn của một chat. Kiểm tra dung lượng ổ đĩa rồi thử lại.'); }
  }
  return n;
}

/** What was cut off, for you to look at. `ran`: 'no' the agent had nothing yet, 'maybe' it may have done something, 'unknown'. */
export function cutOff(c, now = Date.now()) {
  const out = [];
  for (const meta of listChats(c)) {
    const it = meta.interrupted;
    if (!it?.text || !(it.stoppedAt > now - SHOWN_MS)) continue;
    let queued = null; let change = null;
    try {
      queued = readQueue(c, meta.id).length;
      const chat = loadChat(c, meta.id);
      const cp = chat.checkpoints?.at(-1);
      change = chat.cutTurn ? { looking: true } : cp?.cut ? { id: cp.id, files: cp.files, list: (cp.list ?? []).slice(0, 5).map((f) => f.path ?? f), concurrent: Boolean(cp.concurrent) } : null;
    } catch { /* said as not known */ }
    out.push({ chat: meta.id, title: meta.title ?? null, cwd: meta.cwd, at: Number(it.at) || null, stoppedAt: it.stoppedAt,
      ran: ['no', 'maybe'].includes(it.ran) ? it.ran : 'unknown', steps: (it.steps ?? []).slice(0, 5), queued, change });
  }
  return out.sort((a, b) => b.stoppedAt - a.stoppedAt);
}

/** `safe`: { on, startedAt, left, goOn() } or null. */
export function apiSafe({ cfg, env, safe, running }) {
  return async function route(req, res, { a, b, method, url }) {
    if (a !== 'recovery') return false;
    const view = () => ({ safe: Boolean(safe?.on), startedAt: safe?.startedAt ?? null, left: safe?.left?.length ?? 0, items: cutOff(cfg()).map((x) => ({ ...x, running: running.has(x.chat) })) });
    if (!b && method === 'GET') { tellLang(url.searchParams.get('lang'), env); return sendJson(res, 200, view()); }
    if (b === 'button' && method === 'POST') {
      const { on } = await readBody(req) ?? {};
      if (typeof on !== 'boolean') throw new HttpError(400, 'Invalid on');
      setButton(on, env);
      return sendJson(res, 200, { on });
    }
    if (b === 'end' && method === 'POST') {
      await readBody(req);
      if (!safe?.on) return sendJson(res, 200, view());
      if (safe.left.length) { // what could not be set apart at the start; not the messages you queued since
        safe.left = setApart(cfg(), env, { only: safe.left }).left;
        if (safe.left.length) throw new HttpError(507, 'Chưa thoát được chế độ mở an toàn: có chat chưa đọc hoặc ghi được, nên chưa giữ lại được việc đang chờ của nó.');
      }
      const skipped = skipDue(cfg());
      try { clearSafe(env); } catch { throw new HttpError(507, 'Chưa thoát được chế độ mở an toàn: không ghi được vào thư mục dữ liệu của ACVX.'); }
      safe.on = false;
      safe.goOn?.();
      return sendJson(res, 200, { ...view(), skipped });
    }
    return false;
  };
}
