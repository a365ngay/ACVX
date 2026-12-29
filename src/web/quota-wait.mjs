/*
 * No account has quota left: the turn waits and goes on by itself once one may be used again. Off until you turn it on.
 *
 * What waits is on the chat's own file (chat.interrupted with `wait`), so it survives a restart. A step whose result is
 * not known never comes here: that turn waits for you (orchestrator.mjs). Teams and the steps of a workflow neither.
 */
import { listChats, loadChat } from '../chats.mjs';
import { earliestRecovery, pickProfile, projectPool } from '../orchestrator.mjs';

const LONGEST = 24 * 3_600_000; // from the first wait, however many follow: later the work may be over, so you are asked
export const MOST = 20; // times one request goes on by itself

/** When this chat may go on: the first of its accounts to have quota again. null: not within a day, or nobody knows. */
export function backAt(cfg, state, chat, now = Date.now()) {
  const provider = !cfg.pool.crossProvider && chat.current ? cfg.profiles[chat.current]?.provider : null;
  const mine = projectPool(cfg, chat.cwd).filter((p) => !provider || p.provider === provider);
  const at = earliestRecovery(cfg, state, now, mine)?.at;
  return at && at - now <= LONGEST ? at : null;
}

/**
 * What the chat keeps of a turn that ended for lack of quota, or null: it does not wait.
 * `pending`: the request as it was kept while the turn ran. `before`: what waited already when you sent this one.
 */
export function waiting({ cfg, state, chat, pending, before, began, now = Date.now() }) {
  if (cfg.pool.autoContinue !== true || !pending?.text || pending.flow) return null;
  const until = backAt(cfg, state, chat, now);
  const goes = (pending.goes ?? 0) + 1;
  const waitSince = Math.min(pending.waitSince ?? now, before?.wait ? sinceOf(before) : now);
  if (!until || goes > MOST || until > waitSince + LONGEST) return null;
  const telegram = pending.telegram ?? before?.telegram; // who wrote it there (channels/bot.mjs)
  if (before?.wait) {
    // another message while one waits: both go, in your order
    const { id, text, attachments } = { id: pending.turn, ...pending };
    return { ...before, until, waitSince, ...(telegram ? { telegram } : {}), took: [...(before.took ?? []), ...(pending.took ?? [])], added: [...(before.added ?? []), { id, text, ...(attachments ? { attachments } : {}) }, ...(pending.added ?? [])] };
  }
  const { session, turn, queueIds, update, pre, concurrent, ...rest } = pending;
  return { ...rest, goes, why: 'quota', wait: true, until, waitSince, stoppedAt: now, ...(began || pending.began ? { began: true } : {}) };
}

/** When the first wait of this request began. */
const sinceOf = (it) => it.waitSince ?? it.stoppedAt ?? it.at;

/** Those that may go on now, longest waiting first; `count`: all that wait; `late`: a day is over, they wait for you. */
export function readyChats(cfg, state, { busy, now = Date.now() }) {
  if (cfg.pool.autoContinue !== true) return { count: 0, ready: [], late: [] };
  const waits = listChats(cfg).filter((c) => c.interrupted?.wait);
  const isLate = (c) => now >= sinceOf(c.interrupted) + LONGEST;
  const all = waits.filter((c) => !isLate(c));
  // the time it was told is kept to, so an account whose quota is not known yet is not tried at once
  return { count: all.length, late: waits.filter((c) => isLate(c) && !busy(c.id)).map((c) => c.id), ready: all.filter((c) => !busy(c.id) && pickProfile(cfg, state, c, { now })).sort((a, b) => a.interrupted.at - b.interrupted.at).map((c) => c.id) };
}

/** Is a chat waiting for quota, so that its queue waits too? */
export function waitsForQuota(cfg, chat) { return cfg.pool.autoContinue === true && Boolean(chat?.interrupted?.wait); }

/** You do not want it to go on by itself: it stays as a turn you can go on with. Returns the chat to save, or null. */
export function letBe(cfg, id) {
  const chat = loadChat(cfg, id);
  if (!chat.interrupted?.wait) return null;
  delete chat.interrupted.wait;
  return chat;
}
