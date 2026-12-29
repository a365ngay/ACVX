import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';

import { keepChat, keepChatTranscript, listChats, loadChat, readChatTranscript } from './chats.mjs';
import { onDisk, readTranscript, READS, transcriptExists, transcriptStamp } from './history/parse.mjs';
import { PROVIDERS } from './providers.mjs';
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
 * chat.nativeSum[sessionId] = how many those are and their sum, as they were read (written when the chat is). A session whose beginning is another one by
 * now (rewritten, taken back) is not simply gone on with from that number: what stands there may be anything. The chat
 * says so in one message, and goes on from the session's end.
 */

const TURN_GRACE_MS = 30 * 60_000;
const synced = new Map(); // "chat session" -> { stamp, file, sum, read }: as each chat has it, for two can follow one file. `read`: when
const linkKey = (chat, link) => `${chat.id} ${link.id}`;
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

const inTurn = (chat) => Boolean(chat.turnAt && Date.now() - chat.turnAt < TURN_GRACE_MS);
/** Of a session that only grows, all of it stays as it is; another app may still be writing the last message of its own. */
const settled = (provider, messages) => (['claude', 'codex'].includes(provider) ? messages : messages.slice(0, -1));
const about = (count) => `${READS}:${count}:`;
const sumOf = (provider, messages) => about(messages.length) + createHash('sha256').update(JSON.stringify(settled(provider, messages).map((m) => [m.role, m.text]))).digest('hex').slice(0, 32);

const lines = new Map(); // chat id -> the sync that has it: one after another, as the count is read, then written
/**
 * Pull new native messages into one chat. Returns how many were added. `index`, `scan`: see locateTranscript; index is
 * () -> the open index, or null. `force`: read them even when nothing seems to have changed; `dirty`: only these sessions.
 */
export function syncChatFromNative(cfg, chat, options = {}) {
  const mine = (lines.get(chat.id) ?? Promise.resolve()).catch(() => {}).then(() => syncOne(cfg, chat, options));
  lines.set(chat.id, mine);
  const over = () => { if (lines.get(chat.id) === mine) lines.delete(chat.id); };
  mine.then(over, over);
  return mine;
}

async function syncOne(cfg, chat, { force = false, dirty = null, index = () => null, scan = true }) {
  if (inTurn(chat)) return 0;
  const read = [];
  for (const link of links(chat)) {
    let file = link.file;
    if (link.provider === 'gemini' && file?.endsWith('.json') && existsSync(file + 'l')) file += 'l';
    if (!transcriptExists(link.provider, file)) file = locateTranscript(cfg, link.id, { index: index(), scan })?.file;
    if (!file) continue;
    let stamp;
    let at;
    try { ({ stamp, at } = transcriptStamp(link.provider, file)); } catch { continue; }
    if (at > (activity.get(chat.id)?.at ?? 0)) activity.set(chat.id, { at, provider: link.provider });
    const known = chat.native?.[link.id];
    if (!force && !dirty?.has(link.id) && synced.get(linkKey(chat, link))?.stamp === stamp && known !== 'rebase' && known !== undefined) continue;
    read.push({ link, stamp, file, t: await readTranscript(link.provider, file) });
  }
  return read.length ? takeIn(cfg, chat, read) : 0;
}

/** What was read goes into the chat as it is now: a turn may have begun, or you may have changed it, while it was read. */
function takeIn(cfg, given, read) {
  const chat = loadChat(cfg, given.id);
  if (inTurn(chat)) return 0; // read again after it
  let added = 0;
  let changed = false;
  chat.native ??= {};
  const now = new Set(links(chat).map((l) => l.id));
  for (const { link, stamp, file, t } of read) {
    if (!now.has(link.id)) continue;
    let known = chat.native[link.id];
    // the one of this very number of messages, else nothing is known of them
    const before = Number.isInteger(known) && t.messages.length >= known
      ? [synced.get(linkKey(chat, link))?.sum, chat.nativeSum?.[link.id]].find((s) => typeof s === 'string' && s.startsWith(about(known))) : null;
    const differs = Boolean(before) && before !== sumOf(link.provider, t.messages.slice(0, known));
    const sum = sumOf(link.provider, t.messages);
    synced.set(linkKey(chat, link), { stamp, file, sum, read: performance.now() });
    if (known === undefined) {
      // first time: an imported session starts from what the import copied; others from now
      known = chat.imported?.id === link.id ? (chat.imported.count ?? readChatTranscript(cfg, chat.id).filter((e) => e.imported).length) : t.messages.length;
    }
    if (known === 'rebase') known = t.messages.length;
    if (differs) {
      const more = t.messages.length - known;
      if (more) {
        keepChatTranscript(cfg, chat.id, [{ ts: new Date().toISOString(), role: 'assistant', provider: link.provider, profile: null, external: true, text: `Phiên gốc (${PROVIDERS[link.provider]?.label ?? link.provider}) đã bị thay đổi ở phần ACVX đã chép, nên ACVX không nối ${more} tin phía sau vào đây. Mở phiên gốc để xem đủ. Từ giờ tin mới của phiên đó vẫn được nối tiếp.` }]);
        added += 1;
      }
    } else if (t.messages.length > known) {
      const before = readChatTranscript(cfg, chat.id).length;
      const fresh = t.messages.slice(known).map((m) => ({ ts: m.ts, role: m.role, text: m.text, provider: link.provider, profile: null, external: true }));
      keepChatTranscript(cfg, chat.id, fresh);
      added += fresh.length;
      // the session's own agent already has these messages: keep it caught up
      const v = chat.vendors?.[link.provider];
      if (v?.id === link.id && v.synced === before) v.synced = before + fresh.length;
    }
    if (chat.native[link.id] !== t.messages.length) { chat.native[link.id] = t.messages.length; changed = true; }
    chat.nativeSum = { ...chat.nativeSum, [link.id]: sum }; // not a reason to write the chat: that puts it on top of the list
  }
  if (added || changed) keepChat(cfg, chat);
  for (const k of Object.keys(given)) if (!(k in chat)) delete given[k];
  Object.assign(given, chat); // who asked shows this one
  return added;
}

/*
 * An event of the watcher can be lost on a disk whose times tell nothing. So now and then one session that seems
 * unchanged is read all the same: one in a minute, the one not read for the longest, none that takes long to read.
 */
const ANEW_MS = 60_000;
const ANEW_MAX = 4 * 1024 * 1024;
const ANEW_AFTER = 10 * 60_000;
let anewAt = performance.now();
function readAnew(chats) {
  const t = performance.now();
  if (t - anewAt < ANEW_MS) return null;
  anewAt = t;
  let first = null;
  for (const chat of chats) {
    for (const link of links(chat)) {
      const s = synced.get(linkKey(chat, link));
      if (!s || t - s.read < ANEW_AFTER || (first && first.s.read <= s.read)) continue;
      const file = onDisk(s.file); // null: a chat in another app's database, which has its own stamp
      try { if (!file || statSync(file).size > ANEW_MAX) { s.read = t; continue; } } catch { continue; }
      first = { chat, link, s };
    }
  }
  if (!first) return null;
  first.s.read = t; // also when it cannot be read: the others have their turn
  return first;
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
  const chats = listChats(cfg);
  if (!want) { // of chats and links that are gone, nothing is kept
    const there = new Set(chats.flatMap((c) => links(c).map((l) => linkKey(c, l))));
    for (const key of synced.keys()) if (!there.has(key)) synced.delete(key);
  }
  const anew = want ? null : readAnew(chats.filter((c) => !skip.has(c.id)));
  try {
    for (const chat of chats) {
      if (skip.has(chat.id)) continue;
      const ids = linkedSessionIds(chat);
      if (!ids.length || (want && !ids.some((id) => want.has(id)))) continue;
      try {
        // the watcher said that it was written to: read, whatever its stamp says
        const n = await syncChatFromNative(cfg, chat, { index, scan: Boolean(want), dirty: want ?? (anew?.chat === chat ? new Set([anew.link.id]) : null) });
        if (n) result.push({ chat: chat.id, added: n });
      } catch { /* unreadable transcript: next round */ }
    }
  } finally {
    db?.close();
  }
  return result;
}
