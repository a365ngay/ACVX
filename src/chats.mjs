import { blockSource, dropTurnsFrom, recordTurn } from './learning/client.mjs';
import { randomUUID } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { copyOf, ensureDir, readJsonOr, renameOver, writeFileAtomic, writeJsonAtomic } from './fsx.mjs';
import { addLines, decideDoubt, doubts, keepOld, leaveBeside, leftIds, readDoubt, settle, stateOf, unsettled, waiting, withdraw } from './history-journal.mjs';
import { movesOf, movesSince, remapPath, seenMoves } from './path-map.mjs';
import { aloneSync } from './store-lock.mjs';
import { dropRun } from './team-run.mjs';

/**
 * An acm chat is the one conversation you talk to. It owns its own transcript (the shared history
 * every agent can be caught up from) and remembers the native session id each platform used, so a
 * platform that comes back resumes its own conversation instead of starting over.
 */
export function chatsDir(cfg) {
  return ensureDir(join(cfg.hub, 'chats'));
}

export function chatPaths(cfg, id) {
  const dir = chatsDir(cfg);
  return { meta: join(dir, `${id}.json`), transcript: join(dir, `${id}.jsonl`), queue: join(dir, `${id}.queue`), run: join(dir, `${id}.run`), flow: join(dir, `${id}.flow`), rewound: join(dir, `${id}.rewound`), claims: join(dir, `${id}.claims`) };
}

/*
 * Messages you send while a turn is running wait in the chat's queue and go out as the next turn
 * when it ends. Kept in their own file (not the chat's .json): the running turn saves its own copy
 * of the chat when it ends and would drop anything added to that file meanwhile.
 */
export const QUEUE_MAX = 20;

export function readQueue(cfg, id) {
  const q = readJsonOr(chatPaths(cfg, id).queue);
  return Array.isArray(q) ? q : [];
}

export function writeQueue(cfg, id, items) {
  const file = chatPaths(cfg, id).queue;
  if (items.length) writeJsonAtomic(file, items.slice(0, QUEUE_MAX));
  else rmSync(file, { force: true });
}

export function createChat(cfg, { cwd, title = null, profile = null, permission = null }) {
  const id = randomUUID().slice(0, 8);
  const now = new Date().toISOString();
  const chat = {
    id, title, cwd, createdAt: now, updatedAt: now,
    current: profile, pinned: Boolean(profile),
    vendors: {},
    overrides: { byProvider: {}, ...(permission ? { permission } : {}) },
    imported: null,
  };
  saveChat(cfg, chat, { copy: true });
  return chat;
}

/**
 * A new chat holding the first `upto` messages of another (Rẽ nhánh, Thử lại, Sửa tin). The old chat
 * is left as it was. The branch has no agent session of its own: its next turn starts a new one and is
 * given these messages as context, for every agent alike.
 */
export function branchChat(cfg, chat, upto, { title = null } = {}) {
  const entries = readChatTranscript(cfg, chat.id).slice(0, Math.max(0, upto));
  const branch = createChat(cfg, { cwd: chat.cwd, title: title ?? chat.title });
  for (const k of ['current', 'pinned', 'overrides', 'permission', 'team', 'allowRules', 'browser', 'mobile', 'moved']) if (chat[k] !== undefined) branch[k] = structuredClone(chat[k]);
  branch.branchOf = { id: chat.id, upto: entries.length };
  saveChat(cfg, branch);
  // no `imported`/`vendors` link either: a native session is not followed into the branch
  if (entries.length) appendChatTranscript(cfg, branch.id, entries);
  return branch;
}

/**
 * Takes away, in every chat, what was allowed "always" and matches `gone(rule)`: the thing it was allowed for is not
 * there any more, or is another thing now. The chats keep their place in the list (no new time). Returns how many chats.
 */
export function dropAllowRules(cfg, gone) {
  let n = 0;
  for (const f of readdirSync(chatsDir(cfg)).filter((x) => /^[0-9a-f]{8}\.json$/.test(x))) {
    const file = join(chatsDir(cfg), f);
    if (unsaved.has(file)) continue; // what is on the disk is behind what the turn holds: it asks again anyway
    let chat = null;
    try { chat = readJsonOr(file); } catch { continue; }
    if (!Array.isArray(chat?.allowRules) || !chat.allowRules.some(gone)) continue;
    chat.allowRules = chat.allowRules.filter((r) => !gone(r));
    writeJsonAtomic(file, chat, { copy: true });
    n += 1;
  }
  return n;
}

export function saveChat(cfg, chat, { copy = false } = {}) {
  chat.updatedAt = new Date().toISOString();
  const { meta } = chatPaths(cfg, chat.id);
  writeJsonAtomic(meta, chat, { copy });
  unsaved.delete(meta); // it is in this one: what is kept is what loadChat gave
}

/*
 * The data folder can stop taking writes while a turn runs: the disk is full, or another program holds
 * the file. What the turn leaves then is kept here, is what ACVX shows and goes on with, and is written
 * as soon as that works again. Only what a turn leaves: a change you make yourself fails, and says so.
 */
const unsaved = new Map(); // file → { chat } (a chat's .json) or { lines: [{ cfg, entries, learning }] } (its .jsonl)
let retry = null;

function keep(file, what) {
  unsaved.set(file, what);
  if (retry) return;
  process.once('exit', keepForNext);
  retry = setInterval(writeUnsaved, 3000);
  retry.unref();
}

/** Write what is kept. The history goes before the chat's own file, which counts its lines. */
export function writeUnsaved() {
  for (const [file, { lines }] of [...unsaved]) {
    if (!lines) continue;
    try {
      while (lines.length) { appendLines(file, lines[0]); lines.shift(); }
      unsaved.delete(file);
    } catch { /* next time */ }
  }
  for (const [file, { chat }] of [...unsaved]) {
    if (!chat || unsaved.has(file.replace(/json$/, 'jsonl'))) continue;
    try { writeJsonAtomic(file, chat, { copy: true }); unsaved.delete(file); } catch { /* next time */ }
  }
  if (unsaved.size) return;
  clearInterval(retry);
  retry = null;
  process.off('exit', keepForNext);
}

/** This program ends. What still cannot go into a history is left beside it, for whoever writes or reads there next (settle). */
function keepForNext() {
  writeUnsaved();
  for (const [file, { lines }] of [...unsaved]) {
    if (!lines) continue;
    try { putBeside(file, lines); unsaved.delete(file); } catch { /* nothing can be written there at all */ }
  }
  writeUnsaved(); // the chats' own files, now that their history is safe
}

/** Is part of this chat (of any chat) only in memory? */
export const isUnsaved = (cfg, id) => { const p = chatPaths(cfg, id); return unsaved.has(p.meta) || unsaved.has(p.transcript); };
export const anyUnsaved = () => unsaved.size > 0;

/**
 * For who is about to take the chat away: what is only in memory goes to the disk first. Throws when it cannot, before
 * anything is changed: this program is the only place that has it, so the chat stays, and it is tried again.
 */
export function mustBeSaved(cfg, id) {
  if (isUnsaved(cfg, id)) writeUnsaved();
  if (isUnsaved(cfg, id)) throw Object.assign(new Error(`Chat ${id} còn tin chưa ghi được xuống đĩa nên chưa xoá. Tin đó vẫn được giữ. Giải phóng dung lượng ổ đĩa rồi thử lại`), { status: 409 });
}

/** saveChat for what a turn leaves. Not before its history: until then the disk says the turn is not over. */
export function keepChat(cfg, chat) {
  const p = chatPaths(cfg, chat.id);
  if (!unsaved.has(p.transcript)) try { return saveChat(cfg, chat, { copy: true }); } catch (error) { if (!error.code) throw error; }
  keep(p.meta, { chat: structuredClone(chat) });
}

/** appendChatTranscript for what a turn leaves. */
export function keepChatTranscript(cfg, id, entries, learning = null) {
  const file = chatPaths(cfg, id).transcript;
  try { appendChatTranscript(cfg, id, entries, learning); } catch (error) {
    if (!error.code) throw error;
    keep(file, { lines: [...(unsaved.get(file)?.lines ?? []), { cfg, entries: structuredClone(entries), learning }] });
  }
}

export function loadChat(cfg, idOrPrefix) {
  const dir = chatsDir(cfg);
  const exact = join(dir, `${idOrPrefix}.json`);
  if (unsaved.has(exact)) return structuredClone(unsaved.get(exact).chat);
  if (existsSync(exact)) return readMeta(exact);
  const hits = readdirSync(dir).filter((f) => f.endsWith('.json') && f.startsWith(idOrPrefix));
  if (hits.length === 1) return readMeta(join(dir, hits[0]));
  if (hits.length > 1) throw new Error(`Id chat "${idOrPrefix}" khớp nhiều chat`);
  throw new Error(`Không có chat "${idOrPrefix}"`);
}

/** A chat's own file; damaged, as it was after the last turn (its history is another file). */
function readMeta(file) {
  const chat = readJsonOr(file);
  if (!chat) throw new Error(`Tệp của chat bị hỏng: ${file}`);
  return chat;
}

export function listChats(cfg) {
  return chatFiles(cfg).map((c) => c.own()).filter(Boolean).sort(newestFirst);
}

/** listChats for who only looks: the same objects every time, frozen, so asking again costs next to nothing. */
export function viewChats(cfg) {
  return chatFiles(cfg).map((c) => c.shared()).filter(Boolean).sort(newestFirst);
}

const newestFirst = (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt));
const freeze = (o) => { if (o && typeof o === 'object') Object.values(Object.freeze(o)).forEach(freeze); return o; };

/*
 * The window asks for the list of chats several times whenever an agent writes. A chat's file is read again only when it
 * is another one than was read (`version`): every save puts a new file in its place, whichever program saves.
 */
const metas = new Map(); // folder → Map(file name → { key, text, chat })

function chatFiles(cfg) {
  const dir = chatsDir(cfg);
  const before = metas.get(dir);
  const now = new Map(); // a chat that is gone is not kept
  metas.set(dir, now);
  return readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => {
    const file = join(dir, f);
    const waiting = unsaved.get(file)?.chat;
    if (waiting) return { own: () => structuredClone(waiting), shared: () => freeze(structuredClone(waiting)) };
    const key = version(file)?.key; // before it is read: one that is replaced meanwhile is read again next time
    let hit = before?.get(f);
    if (!key || hit?.key !== key) {
      hit = null;
      try { const text = readFileSync(file, 'utf8'); hit = { key, text, chat: freeze(JSON.parse(text)) }; } catch { /* gone, damaged or held: as below */ }
    }
    if (!hit) { const chat = readJsonOr(file); return { own: () => chat, shared: () => freeze(chat) }; } // one damaged file does not hide the others
    if (key) now.set(f, hit);
    return { own: () => JSON.parse(hit.text), shared: () => hit.chat };
  });
}

/**
 * Delete an acm chat: its two files move to <hub>/trash/chats (restore by moving them back).
 * The native Claude/Codex sessions it used are left alone: they belong to those agents' history.
 */
export function deleteChat(cfg, id) {
  const chat = loadChat(cfg, id);
  mustBeSaved(cfg, chat.id); // before the first thing that changes: refused, all is as it was
  blockSource(cfg, chat.id);
  const trash = ensureDir(join(cfg.hub, 'trash', 'chats'));
  const p = chatPaths(cfg, chat.id);
  // a cut that was broken off may have left the history a second name: a deleted chat keeps none
  bringIn(cfg, chat.id);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  // which moves of project folders it has been through: no clock tells that for sure (restoreChat)
  try { writeJsonAtomic(join(trash, `${stamp}-${chat.id}.moves`), seenMoves(cfg.hub)); } catch { /* no room: it goes by the time then */ }
  for (const f of [p.meta, p.transcript, p.rewound, p.claims]) { // what Thử lại / Sửa took out of it goes along
    if (existsSync(f)) renameSync(f, join(trash, `${stamp}-${f.split(/[\\/]/).pop()}`));
  }
  if (existsSync(join(cfg.hub, 'chat-copies'))) try { writeFileSync(trashedMark(cfg, chat.id), ''); } catch { /* the next look at the copies finds it in the trash */ }
  rmSync(copyOf(p.meta), { force: true });
  rmSync(p.run, { force: true });
  rmSync(p.queue, { force: true }); // unsent messages are not kept with a deleted chat
  rmSync(p.flow, { force: true }); // nor where its workflow was (flows.mjs)
  try { dropRun(cfg, chat.id); } catch { /* in use: it goes after 30 days (tidyRuns) */ } // nor what its team said
  return { id: chat.id, trash };
}

function trashDir(cfg) {
  return join(cfg.hub, 'trash', 'chats');
}

/** The stamp of a deleted chat was made from an ISO time with : and . replaced by - */
const trashedAt = (stamp) => stamp.replace(/^(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, '$1:$2:$3.$4Z');

/** Deleted chats, newest first: { key, id, title, cwd, deletedAt, messages }. */
export function listTrash(cfg) {
  const dir = trashDir(cfg);
  if (!existsSync(dir)) return [];
  const out = [];
  for (const f of readdirSync(dir)) {
    const m = /^(.+)-([0-9a-f]{8})\.json$/.exec(f);
    if (!m) continue;
    const meta = readJsonOr(join(dir, f)) ?? {};
    const tr = join(dir, `${m[1]}-${m[2]}.jsonl`);
    const messages = existsSync(tr) ? readFileSync(tr, 'utf8').split('\n').filter(Boolean).length : 0;
    out.push({ key: `${m[1]}-${m[2]}`, id: m[2], title: meta.title ?? null, cwd: meta.cwd ?? null, deletedAt: trashedAt(m[1]), messages });
  }
  return out.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)));
}

/** Move a deleted chat back. Refuses when a chat with the same id exists again. */
export function restoreChat(cfg, key) {
  if (!/^[0-9TZ-]+-[0-9a-f]{8}$/.test(String(key))) throw new Error('Mục thùng rác không hợp lệ');
  const dir = trashDir(cfg);
  const id = key.slice(-8);
  const src = { meta: join(dir, `${key}.json`), transcript: join(dir, `${key}.jsonl`) };
  if (!existsSync(src.meta)) throw new Error('Không còn mục này trong thùng rác');
  const dst = chatPaths(cfg, id);
  if (existsSync(dst.meta)) throw new Error(`Đã có chat ${id}, không khôi phục đè lên được`);
  renameSync(src.meta, dst.meta);
  if (existsSync(src.transcript)) renameSync(src.transcript, dst.transcript);
  try { renameSync(join(dir, `${key}.rewound`), dst.rewound); } catch { /* it has none, or it stays in the trash: the chat is back either way */ }
  try { renameSync(join(dir, `${key}.claims`), dst.claims); } catch { /* the same: its log then says that it is gone (claim-log.mjs) */ }
  rmSync(trashedMark(cfg, id), { force: true });
  const chat = loadChat(cfg, id);
  // its project got another folder while it lay in the trash
  const seen = join(dir, `${key}.moves`);
  const { moves, sure } = movesSince(cfg.hub, readJsonOr(seen), trashedAt(key.slice(0, -9)), chat);
  const follow = (list) => list.reduce((p, m) => remapPath(p, [m]), chat.cwd);
  if (!sure) {
    // the folder it had then, and where each move there could have taken it: you say which (placeChat)
    const all = movesOf(cfg.hub);
    const places = [...new Set([chat.cwd, ...all.map((_, i) => follow(all.slice(i)))])];
    if (places.length > 1) { chat.placeAsk = places; writeJsonAtomic(dst.meta, chat, { copy: true }); }
  } else for (const m of moves) {
    const to = remapPath(chat.cwd, [m]);
    if (to === chat.cwd) continue;
    goTo(chat, to, m.at);
    writeJsonAtomic(dst.meta, chat, { copy: true });
  }
  rmSync(seen, { force: true });
  return chat;
}

function goTo(chat, to, at) {
  chat.moved = [...(chat.moved ?? []), { from: chat.cwd, to, at }];
  for (const v of Object.values(chat.vendors ?? {})) if (v?.id) v.from ??= chat.cwd;
  chat.cwd = to;
}

/** You said where a restored chat works now, one of its `placeAsk`. Until then nothing is sent in it. */
export function placeChat(cfg, id, cwd) {
  const chat = loadChat(cfg, id);
  if (!chat.placeAsk?.includes(cwd)) throw Object.assign(new Error('Thư mục này không phải một trong những thư mục của chat'), { status: 400 });
  delete chat.placeAsk;
  if (cwd !== chat.cwd) goTo(chat, cwd, new Date().toISOString());
  saveChat(cfg, chat, { copy: true });
  return chat;
}

export function readChatTranscript(cfg, id) {
  return readChatTail(cfg, id).entries;
}

/** A chat that lies in the trash, for its second copy (chat-copies.mjs): gone from the trash too, the copy goes. */
export const trashedMark = (cfg, id) => join(cfg.hub, 'chat-copies', `${id}.trashed`);

/*
 * What chat-copies.mjs has compared whole holds for as long as only ACVX adds to the file: which file, and how it was then.
 * An append carries that along when the file was still so right before it; anybody else who writes there ends it.
 * Two things, kept apart. `compared`: the copy that is written down holds what the file said then; set only once that
 * copy is on the disk. `comparing`: somebody is reading the file to find out; it says nothing of the copy, and is only
 * there to see whether anybody but ACVX wrote meanwhile. A comparison that ends badly (no room, an error) leaves neither.
 */
const compared = new Map();
const comparing = new Map();
/** How this chat's file is now: { key, size, ino }; null when there is none. The key changes with every write. */
export function chatVersion(cfg, id) {
  const v = version(chatPaths(cfg, id).transcript);
  return v ? { key: v.key, size: Number(v.size), ino: v.key.split(':')[0] } : null;
}
export function setCompared(cfg, id, key) {
  const file = chatPaths(cfg, id).transcript;
  if (key) compared.set(file, key); else compared.delete(file);
}
export function onlyAddedTo(cfg, id) {
  const file = chatPaths(cfg, id).transcript;
  return compared.has(file) && compared.get(file) === version(file)?.key;
}
/** A comparison of this chat's file begins: what was known of it does not count any more until it ends well. */
export function beginCompare(cfg, id, key) {
  const file = chatPaths(cfg, id).transcript;
  compared.delete(file);
  comparing.set(file, key);
}
/** Has only ACVX added to the file since the comparison began? */
export function comparingHolds(cfg, id) {
  const file = chatPaths(cfg, id).transcript;
  return comparing.has(file) && comparing.get(file) === version(file)?.key;
}
/** The comparison is over. `ok`: its result is written down, so from here on the file counts as compared, as it is now. */
export function endCompare(cfg, id, ok) {
  const file = chatPaths(cfg, id).transcript;
  const holds = ok && comparingHolds(cfg, id);
  if (holds) compared.set(file, comparing.get(file));
  comparing.delete(file);
  return holds;
}

// Keep only counts, never message content. External edits invalidate the cursor.
const cursors = new Map();
function version(file) {
  const s = statSync(file, { bigint: true, throwIfNoEntry: false });
  return s && { key: [s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':'), size: s.size };
}

/** Whether a file is still the one that was read: unlike `version`, not changed by what leaves its content alone (its rights, a second name). */
function contentOf(file) {
  const s = statSync(file, { bigint: true, throwIfNoEntry: false });
  return s && [s.ino, s.size, s.mtimeNs].join(':');
}

function remember(file, stamp, total) {
  cursors.delete(file);
  cursors.set(file, { stamp: stamp.key, total });
  if (cursors.size > 128) cursors.delete(cursors.keys().next().value);
}

export function readChatTail(cfg, id, synced = 0) {
  const file = chatPaths(cfg, id).transcript;
  const { beside, entries, total } = settleNow(file) ? readWithBeside(file, synced) : { beside: [], ...readTail(file, synced) };
  const kept = [...beside, ...(unsaved.get(file)?.lines ?? []).flatMap((l) => l.entries)];
  return kept.length ? { entries: [...entries, ...structuredClone(kept.slice(Math.max(0, synced - total)))], total: total + kept.length } : { entries, total };
}

/** What the entries of one turn are: from your message, which has the turn's mark, until your next one (one you added while it ran is not that). */
function ofTurn(all, turn) {
  const at = all.findIndex((e) => e?.turn === turn);
  if (at < 0) return [];
  const next = all.findIndex((e, i) => i > at && e && (e.turn ? e.turn !== turn : e.role !== 'assistant' && !e.injected));
  return all.slice(at, next < 0 ? undefined : next);
}

/**
 * What the history has of a turn, wherever it is: { entries, whole }. Each turn ends with a reply, also one that failed
 * or was stopped. Not whole: there is none, or a line that was cut short comes after the last one. An ACVX up to 2.1.5
 * wrote a turn straight into the history and could end in the middle of that. `added`: how many messages the agent
 * took in meanwhile; each is in a whole turn, with a reply after it. `cut`: a line cut short is
 * where the turn would begin (or just before what was said of it at an earlier start): it may have been its first.
 */
export function turnInHistory(cfg, id, turn, added = 0) {
  const entries = ofTurn(readChatTranscript(cfg, id), turn);
  let raw = '';
  try { raw = readFileSync(chatPaths(cfg, id).transcript, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  // null: a line cut short
  const all = raw.split('\n').filter(Boolean).map((line) => { try { return JSON.parse(line); } catch { return null; } });
  if (!entries.length) return { entries, whole: false, cut: all.length > 0 && all.at(-1) === null };
  const first = all.findIndex((e) => e?.turn === turn);
  const lines = ofTurn(all, turn);
  // not in the file yet: it is beside the history or in memory, where it is whole
  const last = (lines.length ? lines : entries).findLast((e) => !e?.imported && !e?.external);
  return { entries, whole: last?.role === 'assistant' && entries.filter((e) => e.injected).length >= added, cut: first > 0 && all[first - 1] === null };
}

function readTail(file, synced) {
  const stamp = version(file);
  if (!stamp) return { entries: [], total: 0 };
  const prior = cursors.get(file);
  if (prior?.stamp === stamp.key && synced >= prior.total) return { entries: [], total: prior.total };
  const data = readFileSync(file);
  const entries = [];
  let total = 0;
  for (let start = 0; start < data.length;) {
    const newline = data.indexOf(10, start);
    const end = newline < 0 ? data.length : newline;
    if (end > start) {
      // a line cut short (acm stopped while writing it) is skipped, not the whole history lost
      let e;
      try { e = JSON.parse(data.toString('utf8', start, end)); } catch { e = undefined; }
      if (e !== undefined && total++ >= synced) entries.push(e);
    }
    start = end + 1;
  }
  remember(file, stamp, total);
  return { entries, total };
}

/*
 * Thử lại / Sửa (rewind.mjs): the history goes back to just before message number `at`. What came from there on is
 * taken out and kept, in the order it was taken out, in a file beside the history (<id>.rewound, one line each time):
 * it still counts in what was used (stats.mjs), and nothing you or an agent wrote is gone for good.
 * The history becomes a new file with the same first bytes, never one written in the middle: its second copy
 * (chat-copies.mjs) then begins a new generation and keeps the one before. `check(entry)` throws when that message is
 * not the one that was meant; `more` is kept with what is taken out. Returns { removed }.
 * Windows: a history that is open somewhere cannot be given its new file (EPERM and the like, fsx.mjs HELD). That is
 * tried once, not over and over: the reader is most often this very program (the second copy, read bit by bit right
 * after a turn), and it lets go only when it can go on. Nothing is changed then, and who asked waits and asks again
 * (web/server.mjs, streamTurn).
 * Another ACVX, or anything else, may write to that file meanwhile. No message that was written may be lost by that:
 *   - Nobody writes through ACVX without the history's lock, and nothing is cut without it (alone, below).
 *   - One cut at a time in a chat, by a lock of its own: two at once would each keep what left in .rewound, and the
 *     one that is refused could not take its line back from behind the other's.
 *   - Right before the new file takes the old one's place the history is looked at once more: was anything written
 *     since it was read, nothing is cut, and it throws with `status` 409.
 *   - Between that look and the rename no system lets a file be held. So the old file keeps a second name (keepOld),
 *     and the history's lock is let go for the rename: whoever writes then does so with the lock. Once it is taken
 *     again, all of them are done, and what they put into the old file goes into the new one (settle). Should this
 *     program die or be held up before that, the next one that writes or reads here does it.
 * Where the old file cannot have a second name (exFAT, some network drives) the last point cannot be kept: whoever writes
 * without the lock between the look and the rename would write into a file that is gone. So nothing is cut there. It throws
 * with `offer` 'branch': a branch from before that message does the same and leaves this history alone.
 */
export function cutChatTranscript(cfg, id, at, { check = () => {}, more = {} } = {}) {
  const p = chatPaths(cfg, id);
  if (unsaved.has(p.transcript)) writeUnsaved();
  // part of it is only in memory: what is on the disk is not the history yet
  if (unsaved.has(p.transcript)) throw Object.assign(new Error('The history of this chat is not on the disk yet'), { code: 'EUNSAVED' });
  return alone(p.transcript, (held) => {
    mustHold(held);
    return cutNow(cfg, id, p, at, check, more);
  }, { of: 'cut' });
}

const changedElsewhere = () => Object.assign(new Error('Lịch sử chat này vừa được ghi thêm ở nơi khác nên chưa lùi lại. Mở lại chat rồi thử lại'), { status: 409 });

const noSafeCut = () => Object.assign(new Error('Ổ đĩa chứa dữ liệu của ACVX không cho giữ bản cũ trong lúc lùi lại, nên ACVX không lùi chat này để tránh mất tin. Chưa có gì thay đổi. Hãy rẽ nhánh từ trước tin này rồi gửi ở chat mới'), { status: 409, offer: 'branch' });

const mustHold = (held) => {
  if (held === false) throw changedElsewhere();
  if (!held) throw Object.assign(new Error('Không khoá được lịch sử chat này nên chưa lùi lại: tệp khoá trong thư mục dữ liệu của ACVX không mở được. Chưa có gì thay đổi'), { status: 409 });
};

/** One at a time at a chat's history, over all processes. The locks are a few for all chats, so none has to be cleared away. */
const alone = (transcript, job, { of = 'history', wait = 1000 } = {}) => aloneSync(join(dirname(dirname(transcript)), 'locks', `${of}-${basename(transcript)[0]}.lock`), job, { wait });

/**
 * For who only reads: when there is something beside the history and nobody has it, it goes in (history-journal.mjs).
 * Returns whether something may still be there: another has the lock for long (several chats share it), locks do not
 * work there, or the history cannot be written. It is shown all the same (readWithBeside).
 */
function settleNow(transcript) {
  try {
    if (!unsettled(transcript)) return false;
    alone(transcript, (held) => { if (held) settle(transcript); }, { wait: 250 });
    return unsettled(transcript);
  } catch { return true; } // it stays where it is, for the next one
}

/** The history and what is beside it, read without the lock: at one moment, when nobody moved anything from the one to the other. */
function readWithBeside(transcript, synced) {
  for (let tries = 0; tries < 20; tries += 1) {
    if (tries) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    try {
      const was = stateOf(transcript);
      const read = { beside: waiting(transcript), ...readTail(transcript, synced) };
      if (stateOf(transcript) === was) return read;
    } catch { /* a file that is just being taken away */ }
  }
  return { beside: [], ...readTail(transcript, synced) }; // it is on the disk, and there at the next look
}

/** Whatever can go in goes in, and a cut that was broken off leaves no second name: for who takes the history away or gives it another file. */
export function bringIn(cfg, id) {
  const file = chatPaths(cfg, id).transcript;
  try { alone(file, (cutting) => { if (cutting) alone(file, (held) => { if (held) settle(file, { cutting: true }); }); }, { of: 'cut' }); } catch { /* it stays beside the chats */ }
}

/** Is part of this chat's history beside it, as it cannot be brought in? */
export const isBeside = (cfg, id) => { try { return unsettled(chatPaths(cfg, id).transcript); } catch { return false; } };

const textOf = (entries) => entries.map((e) => `${JSON.stringify(e)}\n`).join('');
/** Leaves these lines beside the history, one after another over all processes. */
const putBeside = (file, lines) => alone(file, () => leaveBeside(file, textOf(lines.flatMap((l) => l.entries))), { of: 'left' });

/* What nobody can be sure of was in a history already (history-journal.mjs): you look, and say. Nothing goes in by itself. */
const sameMessage = (m) => JSON.stringify([m.role, m.text]);
/** [{ name, sha, broken, messages: [{ role, text, ts, there }] }]. `there`: the history has one with the same words, which may be another. */
export function chatDoubts(cfg, id) {
  const { transcript } = chatPaths(cfg, id);
  const mine = doubts(cfg.hub).filter((d) => d.id === id).map((d) => ({ name: d.name, ...readDoubt(transcript, d.name) })).filter((d) => d.sha);
  if (!mine.length) return [];
  const has = new Set(readChatTranscript(cfg, id).map(sameMessage));
  return mine.map(({ entries, ...d }) => ({ ...d, messages: entries.map((m) => ({ role: m.role, text: String(m.text ?? '').slice(0, 4000), ts: m.ts ?? null, there: has.has(sameMessage(m)) })) }));
}
/** `sha`: of what you saw. `back`: to the end of the history; else it is kept aside and not asked about again. */
export function decideChatDoubt(cfg, id, name, { sha, back }) {
  const { transcript } = chatPaths(cfg, id);
  alone(transcript, (held) => {
    if (!held) throw Object.assign(new Error('Lịch sử chat này đang được một ACVX khác dùng hoặc không khoá được. Chưa có gì thay đổi, thử lại sau giây lát'), { status: 409 });
    const now = readDoubt(transcript, name);
    if (!now || now.sha !== sha) throw Object.assign(new Error('Phần này vừa được xử lý ở nơi khác. Mở lại để xem'), { status: 409 });
    if (back && !now.entries.length) throw Object.assign(new Error('Phần này không có tin nào đọc được nên không đưa lại vào chat'), { status: 409 });
    if (back) settle(transcript); // what waited before goes before
    decideDoubt(transcript, name, back);
    if (back) try { settle(transcript); } catch { /* it lies beside the history, is shown from there and goes in later */ }
  });
}

/*
 * A pack for another computer (transfer.mjs, project-pack.mjs) has whole chats or is not made: what is only in memory or
 * lies beside a history goes in first, and each chat is copied while nobody can write to it.
 */
const notWhole = (id, cause) => Object.assign(new Error(`Chat ${id} còn tin chưa ghi được vào lịch sử nên chưa đóng gói. Đóng ACVX khác đang mở, kiểm tra ổ đĩa rồi thử lại`, { cause }), { status: 409 });

/** Brings in what is beside the histories of these chats. Throws when one is not whole then. */
export function wholeForPack(cfg, ids, { all = false } = {}) {
  for (const id of ids) {
    const file = chatPaths(cfg, id).transcript;
    if (isUnsaved(cfg, id)) writeUnsaved();
    if (isUnsaved(cfg, id)) throw notWhole(id);
    try {
      if (unsettled(file)) alone(file, (held) => { if (held) settle(file); });
      if (!unsettled(file)) continue;
    } catch (error) { throw notWhole(id, error); }
    throw notWhole(id);
  }
  // one that lies in the trash: what is beside it goes in only once it is back
  if (all) for (const id of leftIds(cfg.hub)) if (!ids.includes(id) && listTrash(cfg).some((t) => t.id === id)) throw Object.assign(new Error(`Chat ${id} trong thùng rác còn tin chưa ghi được vào lịch sử nên chưa đóng gói. Khôi phục chat đó rồi xuất lại`), { status: 409 });
}

/**
 * How everything of these chats is now, for a pack that has them all as they were at one moment (transfer.mjs): it changes
 * with every write to one of them, also one that leaves the size as it was, with what lies beside them and what is only
 * in memory. `ids` null: all there are, so also with a chat that comes or goes.
 */
export function stateForPack(cfg, ids = null) {
  const dir = chatsDir(cfg);
  const mine = (name) => !ids || ids.includes(name.slice(0, 8));
  const list = (d) => { try { return readdirSync(d).filter(mine).sort(); } catch (error) { if (error.code !== 'ENOENT') throw error; return []; } };
  const files = list(dir).filter((f) => /^[0-9a-f]{8}\.jsonl?$/.test(f));
  const left = join(cfg.hub, 'chat-left');
  return JSON.stringify([
    files.map((f) => [f, version(join(dir, f))?.key]),
    [left, join(left, 'put'), join(left, 'doubt')].map((d) => list(d).filter((n) => /^[0-9a-f]{8}\./.test(n))),
    [...unsaved.keys()].map((f) => basename(f)).filter(mine).sort(),
  ]);
}

/** Copies a chat's two files into `dir`, as they are at one moment. Returns their paths there: { json, jsonl } (jsonl null: it has no history). */
export function copyForPack(cfg, id, dir) {
  const p = chatPaths(cfg, id);
  for (let tries = 0; ; tries += 1) {
    wholeForPack(cfg, [id]);
    const done = alone(p.transcript, (held) => {
      if (!held || unsettled(p.transcript)) return null;
      const was = [contentOf(p.meta), contentOf(p.transcript)];
      if (!was[0]) throw Object.assign(new Error(`Chat ${id} vừa bị xoá trong lúc đóng gói. Xuất lại để có đúng những chat đang có`), { status: 409 });
      const out = { json: join(dir, `${id}.json`), jsonl: was[1] ? join(dir, `${id}.jsonl`) : null };
      copyFileSync(p.meta, out.json);
      if (out.jsonl) copyFileSync(p.transcript, out.jsonl);
      // written by something that takes no lock
      return was[0] === contentOf(p.meta) && was[1] === contentOf(p.transcript) ? out : null;
    });
    if (done) return done;
    if (tries >= 4) throw notWhole(id);
  }
}

function cutNow(cfg, id, p, at, check, more) {
  const alongside = (job) => alone(p.transcript, (held) => { mustHold(held); return job(); });
  let put; // gives the history its new file; false: it was written to meanwhile
  let undo;
  let done = false;
  let removed;
  let cut;
  let data; // what was read of the history
  let old = null; // the name it keeps meanwhile
  let changed = false; // somebody wrote over a part of it that was read, between the last look and the new file
  try {
    alongside(() => {
      settle(p.transcript, { cutting: true });
      ({ put, undo, removed, cut, data } = prepareCut(p, id, at, check, more));
      old = keepOld(p.transcript, data);
      if (!old) throw noSafeCut();
    });
    done = put();
    changed = done && !beginsWith(old, data);
  } finally {
    if (undo) try {
      alongside(() => {
        // it is put back as it is now, unless something was written to the new file already
        if (changed && existsSync(old) && beginsWith(p.transcript, data.subarray(0, cut), true)) { renameOver(old, p.transcript, { tries: 1 }); done = false; }
        // what was written to the old file meanwhile; not now: whoever comes next does it
        settle(p.transcript, { cutting: true });
      });
    } catch { /* the old file is still there */ }
    if (!done) undo?.();
  }
  if (done) {
    cursors.delete(p.transcript);
    dropTurnsFrom(cfg, id, cut); // what was still to be learned from the turns that left: their place is another's now
  }
  if (!done || changed) throw changedElsewhere();
  return { removed };
}

/** `whole`: and has nothing more. A file that is gone has nothing. */
function beginsWith(file, data, whole = false) {
  let now;
  try { now = readFileSync(file); } catch (error) { if (error.code !== 'ENOENT') throw error; now = Buffer.alloc(0); }
  return whole ? now.equals(data) : now.length >= data.length && now.subarray(0, data.length).equals(data);
}

function prepareCut(p, id, at, check, more) {
  let data;
  try { data = readFileSync(p.transcript); } catch (error) { if (error.code !== 'ENOENT') throw error; data = Buffer.alloc(0); }
  const entries = [];
  let cut = -1; // where message number `at` begins
  for (let start = 0; start < data.length;) {
    const newline = data.indexOf(10, start);
    const end = newline < 0 ? data.length : newline;
    if (end > start) {
      // counted as readTail counts them: a line cut short is no message
      let e;
      try { e = JSON.parse(data.toString('utf8', start, end)); } catch { e = undefined; }
      if (e !== undefined) {
        if (entries.length === at) cut = start;
        entries.push(e);
      }
    }
    start = end + 1;
  }
  check(cut < 0 ? undefined : entries[at]);
  if (cut < 0) throw new Error(`No message ${at} in chat ${id}`);
  const removed = entries.slice(at);
  const before = statSync(p.rewound, { throwIfNoEntry: false })?.size ?? 0;
  const line = Buffer.from(`${JSON.stringify({ at: new Date().toISOString(), from: at, entries: removed, ...more })}\n`);
  appendFileSync(p.rewound, line, { flush: true });
  // the bytes themselves: a file can be written over and have its size and its time as before
  const put = () => writeFileAtomic(p.transcript, data.subarray(0, cut), { tries: 1, still: () => beginsWith(p.transcript, data, true) });
  // the history is as it was: what was just kept of it would be there twice. Only that line goes, never another's
  const undo = () => { try { if (statSync(p.rewound).size === before + line.length) truncateSync(p.rewound, before); } catch { /* counted twice at worst */ } };
  return { put, undo, removed, cut, data };
}

/** What Thử lại / Sửa took out of this chat, oldest first: [{ at, from, entries, … }]. A line cut short is left out. */
export function readRewound(cfg, id) {
  let text;
  try { text = readFileSync(chatPaths(cfg, id).rewound, 'utf8'); } catch { return []; }
  const out = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    try { const x = JSON.parse(line); if (Array.isArray(x?.entries)) out.push(x); } catch { /* cut short */ }
  }
  return out;
}

export function appendChatTranscript(cfg, id, entries, learning = null) {
  const file = chatPaths(cfg, id).transcript;
  const kept = unsaved.get(file)?.lines;
  while (kept?.length) { appendLines(file, kept[0]); kept.shift(); } // what came before goes before
  unsaved.delete(file);
  appendLines(file, { cfg, entries, learning });
}

/*
 * Never while another has the history (cutChatTranscript): it throws then, and what a turn leaves is kept and tried
 * again (keepChatTranscript). Where the lock cannot be opened at all it is not written there either: two at once would
 * write into each other. It goes into a file of its own beside the history, is shown from there, and goes in once the
 * lock works. Nor is anything written behind what is beside the history and cannot go in: it would stand before it.
 */
function appendLines(file, what) {
  alone(file, (held) => {
    if (held === false) throw Object.assign(new Error('Lịch sử chat này đang được một ACVX khác dùng nên chưa ghi được. Thử lại sau giây lát'), { code: 'EHISTORYBUSY', status: 409 });
    if (!held) { putBeside(file, [what]); return; }
    try { settle(file); } catch (error) {
      throw Object.assign(new Error('Còn tin cũ chưa ghi được vào lịch sử chat này nên chưa ghi tiếp. Tin đó vẫn được giữ. Kiểm tra dung lượng ổ đĩa rồi thử lại', { cause: error }), { code: error.code ?? 'EHISTORYLEFT', status: 409 });
    }
    appendNow(file, what);
  });
}

/**
 * A turn goes in whole, wherever this program ends: its lines lie beside the history first, in one file that is there
 * whole or not at all, and are brought in from there (settle). A turn whose first line is in the history is then over,
 * which is what the next start goes by (recover.mjs). Returns how many bytes went in; null: they could not go in now
 * and could not be taken back either, so they stay beside it, are shown from there and go in later.
 */
function appendTurn(file, entries, size) {
  const name = putBeside(file, [{ entries }]);
  try { settle(file); } catch (error) {
    if (withdraw(file, name, size)) throw error; // nothing of it anywhere: who asked keeps it, as before
    return null;
  }
  return Number(version(file).size - size);
}

function appendNow(file, { cfg, entries, learning }) {
  const prior = cursors.get(file);
  const before = version(file); // null: there was none
  const size = before?.size ?? 0n;
  const bytes = entries.some((e) => e.turn) ? appendTurn(file, entries, size) : addLines(file, textOf(entries), size);
  if (bytes === null) return;
  if (learning) recordTurn(cfg, learning, Number(before?.size ?? 0), bytes);
  const carried = before && compared.get(file) === before.key;
  const followed = before && comparing.get(file) === before.key;
  if (!before || carried || followed || prior?.stamp === before.key) {
    const after = version(file);
    const expected = (before?.size ?? 0n) + BigInt(bytes);
    if (carried && after?.size === expected) compared.set(file, after.key);
    if (followed && after?.size === expected) comparing.set(file, after.key);
    if ((!before || prior?.stamp === before.key) && after?.size === expected) remember(file, after, (before ? prior.total : 0) + entries.length);
  }
}
