import { existsSync } from 'node:fs';

import { keepChat, keepChatTranscript, listChats, readChatTranscript } from './chats.mjs';
import { readTranscript, transcriptExists, transcriptStamp } from './history/parse.mjs';
import { indexPath, locateTranscript, openHubIndex } from './sessions.mjs';

/*
 * Keep an acm chat in step with the native Claude/Codex sessions it is linked to. When you go on
 * talking in one of those sessions outside acm (Claude app, Codex app, terminal), the new messages
 * are appended to the acm chat, so it always shows the latest conversation and every other agent
 * is caught up with them.
 *
 * chat.native[sessionId] = number of native messages already in the acm chat, or 'rebase' after
 * acm itself ran a turn there (those messages are in the chat already; just re-count).
 * chat.turnAt is set while acm runs a turn, so a turn in progress is never mirrored twice.
 */

const TURN_GRACE_MS = 30 * 60_000;
const fileStamp = new Map(); // file -> "size:mtime" last synced
const activity = new Map(); // chat id -> { at, provider }: last write to a linked native transcript

/** A linked native session written to within this window is shown as "running outside acm". */
export const EXTERNAL_ACTIVE_MS = 2 * 60_000;

/** Chats whose linked native session was written recently. */
export function activeNativeChats(now = Date.now()) {
  return [...activity.keys()].filter((id) => nativeActivity(id, now));
}

/** When a native session linked to this chat was last written (by the Claude/Codex app or a terminal). */
export function nativeActivity(chatId, now = Date.now()) {
  const a = activity.get(chatId);
  return a && now - a.at < EXTERNAL_ACTIVE_MS ? a : null;
}

function links(chat) {
  const out = new Map();
  for (const [provider, v] of Object.entries(chat.vendors ?? {})) {
    // agy and ZCode keep conversations in their own SQLite files, not transcripts: nothing to pull in
    if (v?.id && provider !== 'agy' && provider !== 'zcli') out.set(v.id, { provider, id: v.id });
  }
  if (chat.imported?.id) out.set(chat.imported.id, { provider: chat.imported.provider, id: chat.imported.id, file: chat.imported.file });
  return [...out.values()];
}

export function linkedSessionIds(chat) {
  return links(chat).map((l) => l.id);
}

/** Pull new native messages into one chat. Returns how many were added. `index`, `scan`: see locateTranscript; index is () -> the open index, or null. */
export async function syncChatFromNative(cfg, chat, { force = false, index = () => null, scan = true } = {}) {
  if (chat.turnAt && Date.now() - chat.turnAt < TURN_GRACE_MS) return 0;
  let added = 0;
  let changed = false;
  chat.native ??= {};
  for (const link of links(chat)) {
    let file = link.file;
    if (link.provider === 'gemini' && file?.endsWith('.json') && existsSync(file + 'l')) file += 'l';
    if (!transcriptExists(link.provider, file)) file = locateTranscript(cfg, link.id, { index: index(), scan })?.file;
    if (!file) continue;
    let stamp;
    let at;
    try { ({ stamp, at } = transcriptStamp(link.provider, file)); } catch { continue; }
    if (at > (activity.get(chat.id)?.at ?? 0)) activity.set(chat.id, { at, provider: link.provider });
    if (!force && fileStamp.get(file) === stamp && chat.native[link.id] !== 'rebase' && chat.native[link.id] !== undefined) continue;
    const t = await readTranscript(link.provider, file);
    fileStamp.set(file, stamp);
    let known = chat.native[link.id];
    if (known === undefined) {
      // first time: an imported session starts from what the import copied; others from now
      known = chat.imported?.id === link.id ? (chat.imported.count ?? readChatTranscript(cfg, chat.id).filter((e) => e.imported).length) : t.messages.length;
    }
    if (known === 'rebase') known = t.messages.length;
    if (t.messages.length > known) {
      const before = readChatTranscript(cfg, chat.id).length;
      const fresh = t.messages.slice(known).map((m) => ({ ts: m.ts, role: m.role, text: m.text, provider: link.provider, profile: null, external: true }));
      keepChatTranscript(cfg, chat.id, fresh);
      added += fresh.length;
      // the session's own agent already has these messages: keep it caught up
      const v = chat.vendors?.[link.provider];
      if (v?.id === link.id && v.synced === before) v.synced = before + fresh.length;
    }
    if (chat.native[link.id] !== t.messages.length) { chat.native[link.id] = t.messages.length; changed = true; }
  }
  if (added || changed) keepChat(cfg, chat);
  return added;
}

/** Sync every chat linked to one of these native session ids (or all linked chats). */
export async function syncLinkedChats(cfg, { sessionIds = null, skip = new Set() } = {}) {
  const want = sessionIds ? new Set(sessionIds) : null;
  const result = [];
  // The round over all chats does not search the disk for a session the index has no file for: one such
  // session cost a scan of every folder each time, 56 of them kept the app from answering at all.
  // opened once for the whole round: this runs every few seconds, and opening it for each chat held up the app
  let db = null;
  const index = () => (db ??= existsSync(indexPath(cfg)) ? openHubIndex(cfg) : null);
  try {
    for (const chat of listChats(cfg)) {
      if (skip.has(chat.id)) continue;
      const ids = linkedSessionIds(chat);
      if (!ids.length || (want && !ids.some((id) => want.has(id)))) continue;
      try {
        const n = await syncChatFromNative(cfg, chat, { index, scan: Boolean(want) });
        if (n) result.push({ chat: chat.id, added: n });
      } catch { /* unreadable transcript: next round */ }
    }
  } finally {
    db?.close();
  }
  return result;
}
