/*
 * The Telegram bot (channels/bot.mjs) for this computer's own page, and what ACVX tells it. The phone has no such
 * request (remote-view.mjs). The token goes in here once and never comes back out.
 */
import { MAX_PER_MESSAGE, saveAttachment } from '../attachments.mjs';
import { createBot } from '../channels/bot.mjs';
import { normalizeTelegram } from '../channels/notify.mjs';
import { createChat, listChats, loadChat, readChatTranscript, readQueue, saveChat, writeQueue } from '../chats.mjs';
import { saveConfig } from '../config.mjs';
import { amongProjects, projectFolders } from './api-brief.mjs';
import { HttpError, readBody, sendJson } from './http.mjs';
import { waitsForQuota } from './quota-wait.mjs';

const OF_TURN = { ok: 'done', failed: 'failed', unverified: 'unverified' };

/** `approvals`: those that wait now. `enqueue`: into a chat's queue, as from the phone. */
/** `quiet()`: nothing goes out or comes in now (ACVX was opened safely). */
export function createTelegram({ cfg, env, quiet = () => false, approvals, running, enqueue, stopWaiting = () => false, port, fetchImpl, ...more }) {
  const brief = (c) => ({ id: c.id, title: c.title ?? null, cwd: c.cwd, at: Date.parse(c.updatedAt) || 0, running: running.has(c.id), waits: !running.has(c.id) && waitsForQuota(cfg(), c) ? c.interrupted.until : null });
  const settings = () => normalizeTelegram({}, cfg().telegram);
  const bot = createBot({
    hub: () => cfg().hub, settings, fetchImpl,
    save: (s) => { const c = cfg(); c.telegram = s; saveConfig(c, env); },
    chatOf: (id) => { try { return loadChat(cfg(), id); } catch { return null; } },
    asks: (chat) => [...approvals.values()].some((a) => a.chatId === chat),
    among: (projects) => amongProjects(cfg(), projects),
    chats: {
      list: () => listChats(cfg()).map(brief).sort((a, b) => b.at - a.at),
      find: (id) => { try { const c = loadChat(cfg(), id); return c.id === id ? brief(c) : null; } catch { return null; } },
      entries: (id) => { try { return readChatTranscript(cfg(), id); } catch { return []; } },
      /** Beside another chat, with its agent and what it may do: never more than that one. What you allowed there "always" stays there. */
      create(id) {
        const c = cfg();
        const from = loadChat(c, id);
        const chat = createChat(c, { cwd: from.cwd });
        for (const k of ['current', 'pinned', 'overrides', 'permission']) if (from[k] !== undefined) chat[k] = structuredClone(from[k]);
        saveChat(c, chat);
        return brief(chat);
      },
      perMessage: MAX_PER_MESSAGE,
      keep: (id, name, bytes) => saveAttachment(cfg(), loadChat(cfg(), id).id, name, bytes),
      changes: (id) => { try { const cp = loadChat(cfg(), id).checkpoints?.at(-1); return cp ? { files: cp.files, add: cp.add, del: cp.del, list: cp.list ?? [] } : null; } catch { return null; } },
      stop(id) { const r = running.get(id); r?.abort(); return Boolean(r) || stopWaiting(id); },
      send(id, text, files = [], by = null) {
        const c = cfg();
        // something waits there for you to decide, a message ACVX is not sure about for one: not past it
        const behind = !running.has(id) && waitsForQuota(c, loadChat(c, id));
        if (!running.has(id) && !behind && readQueue(c, id).length) return { how: 'held' };
        const was = running.has(id);
        const { started, item } = enqueue(c, loadChat(c, id), { text, attachments: files }, `127.0.0.1:${port()}`, port(), true, by);
        if (behind) return { how: 'waits', item: item.id };
        // it can say that a turn began and that turn be refused at once: the project is on its way to another folder
        if (was || (started && running.has(id))) return { how: was ? 'running' : 'started', item: item.id };
        writeQueue(c, id, readQueue(c, id).filter((q) => q.id !== item.id)); // it does not go out: not left behind, you are told
        return { how: 'held' };
      },
    },
    ...more,
  });
  const on = () => { try { return !quiet() && settings().on; } catch { return false; } };

  return {
    on, unsent: bot.unsent, may: bot.may, tick: () => (quiet() ? undefined : bot.tick()), end: bot.end, idle: bot.idle,
    /** What the daily brief is told as well (api-brief.mjs): { turn, kind, state, tree }. `asked`: the reply ends with a question. `took`: the queued messages it had. */
    event(chat, { turn, kind, state, tree }, asked = false, took = []) {
      if (quiet()) return;
      const what = kind === 'turn' ? (state === 'ok' && asked ? 'ask' : OF_TURN[state]) : kind === 'check' && state === 'failed' ? 'check' : null;
      // a turn that you stopped is only told when it was the bot you gave it to
      if (what || kind === 'turn') bot.tell({ key: `${kind}:${chat.id}:${kind === 'check' ? tree ?? turn : turn}`, kind: what, chat: chat.id, cwd: chat.cwd, ...(kind === 'turn' ? { turn, state, took } : {}) });
    },
    /** A step waits for you: once in a turn. */
    asks(chat, turn, took = []) { if (chat && !quiet()) bot.tell({ key: `approval:${chat.id}:${turn}`, kind: 'approval', chat: chat.id, cwd: chat.cwd, turn, took, waits: true }); },
    brief(day, counts) { if (!quiet()) bot.tell({ key: `brief:${day}`, kind: 'brief', note: { waiting: counts.waiting, failed: counts.failed, done: counts.done } }); },
    async route(req, res, { a, b, method }) {
      if (a !== 'telegram') return false;
      const view = () => sendJson(res, 200, { ...bot.view(), folders: projectFolders(cfg(), settings().projects ?? []) });
      if (!b && method === 'GET') return view();
      if (quiet()) throw new HttpError(409, 'ACVX đang mở an toàn: Telegram tạm khóa. Thoát chế độ mở an toàn trước.');
      if (method !== 'POST') return false;
      const body = await readBody(req) ?? {};
      try {
        if (b === 'token') await bot.setToken(body.token);
        else if (b === 'pair') await bot.pair();
        else if (b === 'unpair') await bot.unpair();
        else if (b === 'confirm') await bot.confirm(String(body.user ?? ''));
        else if (b === 'settings') await bot.change(body);
        else if (b === 'test') await bot.test();
        else if (b === 'revoke') await bot.revoke();
        else return false;
      } catch (e) { throw e.code ? e : new HttpError(e.status ?? 400, e.message); }
      return view();
    },
  };
}
