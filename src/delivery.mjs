/*
 * A message you add while a turn runs, from your chat to the agent. It waits in the chat's queue file
 * with a state, so nothing is sent twice by itself and nothing gets lost without a trace:
 *
 *   (none)    waiting: the agent does not have it. It goes out by itself when its turn comes.
 *   sending   handed to the agent's program, no answer yet (written before it is handed over)
 *   unknown   nobody can say whether the agent has it: you decide, send again or leave it
 *
 * Accepted: it leaves the queue and is part of the turn. The same text twice is two messages; only
 * the message id counts. Messages after one that is unknown wait too, so the order stays yours.
 */
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

import { appendChatTranscript, loadChat, readChatTail, readQueue, saveChat, writeQueue } from './chats.mjs';
import { locateTranscript } from './sessions.mjs';

export const isUnknown = (item) => item.state === 'unknown';
/** Still with the agent: it cannot be taken back, and is not sent by the queue. */
export const isSending = (item) => item.state === 'sending' || (item.inject === true && !item.state); // before 1.4.32: inject only

/** The messages that may go out now, in order: up to the first one that is not simply waiting. */
export function readyItems(queue) {
  const end = queue.findIndex((x) => isUnknown(x) || isSending(x));
  return end < 0 ? queue : queue.slice(0, end);
}

/** Set one message's state: 'queued', 'sending' or 'unknown'; null takes it out. Returns the queue. */
export function markItem(cfg, chatId, id, state) {
  const queue = readQueue(cfg, chatId).flatMap((x) => {
    if (x.id !== id) return [x];
    if (state === null) return [];
    const { inject: _, state: __, ...item } = x;
    return [state === 'queued' ? item : state === 'sending' ? { ...item, inject: true, state } : { ...item, state }];
  });
  writeQueue(cfg, chatId, queue);
  return queue;
}

/** The message as the turn keeps it (for recovery), and as the history shows it. */
export const turnMessage = ({ id, text, attachments }, at = Date.now()) => ({ id, text: String(text ?? ''), at, ...(attachments?.length ? { attachments } : {}) });

/**
 * Does the agent's own saved session have the message with this id? 'accepted': a message of yours
 * in it carries the id. 'queued': it is certainly not there, which can only be said when the agent's
 * program has ended and the same session kept the id of the turn's first message (`known`).
 */
export async function findInSession(file, id, known = null) {
  if (!id) return 'unknown';
  let kept = false;
  let seen = false;
  const lines = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of lines) {
    const mine = line.includes(id);
    if (!mine && !(known && !kept && line.includes(known))) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    const ids = idsOf(o);
    if (ids.includes(id)) return 'accepted';
    if (known && ids.includes(known)) kept = true;
    if (mine) seen = true; // mentioned some other way, e.g. still in the program's own queue
  }
  return kept && !seen ? 'queued' : 'unknown';
}
/** Only fields that carry the id of one of your messages; never text, which an agent can write itself. */
function idsOf(o) {
  if (o?.type === 'user') return [o.uuid]; // claude
  if (o?.type === 'attachment') return [o.attachment?.source_uuid];
  const p = o?.payload ?? o;
  return ['user_message', 'userMessage'].includes(p?.type) ? [p.client_id, p.clientId, p.client_user_message_id] : []; // codex
}

/**
 * A turn is over (or ACVX is starting again): settle the messages that were still on their way.
 * `sure`: the agent's program has ended, so what its session does not have was not taken in.
 * Returns whether anything changed.
 */
export async function settleSending(cfg, chatId, { session = null, promptId = null, sure = false } = {}) {
  const left = readQueue(cfg, chatId).filter((x) => isSending(x) || isUnknown(x));
  for (const item of left) {
    let state = 'unknown';
    try {
      const found = session?.id ? locateTranscript(cfg, session.id) : null;
      if (found && found.provider === session.provider) state = await findInSession(found.file, item.id, sure && isSending(item) ? promptId : null);
    } catch { /* cannot be read: unknown */ }
    if (state === 'accepted') acceptedLate(cfg, chatId, item, session);
    markItem(cfg, chatId, item.id, state === 'accepted' ? null : state);
  }
  return left.length > 0;
}

/** The agent had it, and its answer is in the history already: your message is added after it. */
function acceptedLate(cfg, chatId, item, session) {
  const chat = loadChat(cfg, chatId);
  const { total } = readChatTail(cfg, chatId);
  appendChatTranscript(cfg, chatId, [{ ts: item.at ?? new Date().toISOString(), role: 'user', text: item.text, provider: session.provider, profile: session.profile ?? null, injected: true }]);
  const v = chat.vendors?.[session.provider];
  if (v && v.id === session.id && v.synced === total) { v.synced = total + 1; saveChat(cfg, chat); } // its session has it: not told again
}
