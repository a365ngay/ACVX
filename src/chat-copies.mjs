/*
 * A second copy of what was said in each chat, for when the chat's own file gets damaged or lost: a line cut short is
 * skipped when it is read (chats.mjs), but a file that is gone, emptied or full of zeros cannot be read at all.
 *
 *   <hub>/chat-copies/<chat id>/manifest.json     what is copied: which bytes, how many messages, their checksums
 *                               <from>-<sha>.gz   some of the chat's bytes, whole lines, never changed once written
 *
 * The chat's own .jsonl stays as it is, and is only read here. After a turn the bytes that are new are copied: into
 * the last piece while that is small (a new file, then the manifest, then the old file goes), else into another one.
 * A chat that is not what was copied any more (rewritten, cut short, replaced) begins a new generation, which shares
 * the pieces that still hold. The one before stays for a while, and as long as you like when it holds more messages.
 *
 * Two things are told apart. That a copy is whole: its pieces have the checksums they were given (checkCopy). That it is
 * what the chat says now: the file is the very one that was compared (`seen`: which file, its size and times), or only
 * ACVX added to it since (chats.mjs follows its own writing). Otherwise every piece is compared with the chat again,
 * and that at least once a day for a chat that is in use: a time stamp is not proof enough for ever.
 * A comparison counts only once the copy it led to is written down (`rule` in the manifest says so): up to 2.1.0 a
 * copy that could not be written (no room, an error) still left the chat as "compared", and the next copy then took the
 * old pieces for the new bytes. A manifest without `rule` is therefore compared whole once, whatever it says.
 *
 * Nothing here is ever put back by itself. You restore a copy into a new chat, and what is there stays as it is. A chat
 * you deleted keeps its copy while it lies in the trash, and loses it once it is gone from there.
 *
 * It is on the same disk: it does not replace a backup somewhere else.
 */
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { open, readFile, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';

import { beginCompare, chatPaths, chatsDir, chatVersion, comparingHolds, endCompare, loadChat, onlyAddedTo, setCompared, trashedMark } from './chats.mjs';
import { copyOf, ensureDir, makePrivate, PRIVATE, readJsonOr, writeFileAtomic, writeJsonAtomic } from './fsx.mjs';
import { movesOf, remapPath } from './path-map.mjs';
import { aloneIn, isBusy } from './store-lock.mjs';

const [zip, unzip] = [promisify(gzip), promisify(gunzip)];
const PIECE = 256 * 1024; // of the chat's bytes; a longer line has a piece of its own
const DAY = 86_400_000;
const KEEP_OLD = 30 * DAY; // a generation that holds nothing the next one does not have
const KEEP_CHANGED = 3; // of those before somebody else than ACVX wrote in the chat's file: the last ones stay until you say so
const LOW_DISK = 1e9; // free bytes that are left to everything else
const ID = /^[0-9a-f]{8}$/;
const RULE = 2; // see above: what a manifest says it has seen counts from this one on
/** May what this manifest says it has seen be taken for true? */
const trusted = (m) => m?.rule >= RULE;
export const COPY_LIMITS = [250e6, 1e9, 5e9];

/** Only for who turned it on: it takes room on your disk. What was copied before can be looked at and restored either way. */
export const copySettings = (cfg) => ({ on: cfg.chatCopies?.on === true, max: COPY_LIMITS.includes(cfg.chatCopies?.max) ? cfg.chatCopies.max : 1e9 });
export const copiesDir = (cfg) => join(cfg.hub, 'chat-copies');

const dirOf = (cfg, id) => join(copiesDir(cfg), id);
const manifestOf = (cfg, id) => join(dirOf(cfg, id), 'manifest.json');
const sha = (data) => createHash('sha256').update(data).digest('hex');
const sum = (list, of) => list.reduce((n, x) => n + of(x), 0);
const good = (gen) => gen.pieces.filter((p) => !p.bad);
const messages = (gen) => sum(good(gen), (p) => p.lines);
const fileOf = (p) => `${p.from}-${p.sha.slice(0, 16)}.gz`;

/** The messages in these bytes: lines that can be read, as chats.mjs counts them. */
function count(data) {
  let n = 0;
  for (let at = 0; at < data.length;) {
    const nl = data.indexOf(10, at);
    const end = nl < 0 ? data.length : nl;
    if (end > at) try { JSON.parse(data.toString('utf8', at, end)); n += 1; } catch { /* cut short, or zeros */ }
    at = end + 1;
  }
  return n;
}

/** What is known of a chat's copy; null when there is none. A manifest that says nonsense counts as none, and its files stay. */
export function readManifest(cfg, id) {
  const m = readJsonOr(manifestOf(cfg, id));
  const sound = m?.v === 1 && Array.isArray(m.gens) && m.gens.length && m.gens.every((g) => Array.isArray(g.pieces)
    && g.pieces.every((p, i) => /^[0-9a-f]{64}$/.test(p?.sha) && p.from === (g.pieces[i - 1]?.to ?? 0) && Number.isSafeInteger(p.to) && p.to > p.from));
  return sound ? m : null;
}

/** The whole lines from `at` on, about PIECE bytes of them: { data, full }; full: more follows. null when there is not one whole line. */
async function readPiece(fh, at, size) {
  let data = Buffer.alloc(0);
  for (let want = PIECE; ; want *= 2) {
    const chunk = Buffer.alloc(Math.min(want, size - at) - data.length);
    let got = 0;
    while (got < chunk.length) {
      const { bytesRead } = await fh.read(chunk, got, chunk.length - got, at + data.length + got);
      if (!bytesRead) break;
      got += bytesRead;
    }
    data = Buffer.concat([data, chunk.subarray(0, got)]);
    const end = data.lastIndexOf(10) + 1;
    const all = at + data.length >= size || got < chunk.length;
    if (end) return { data: data.subarray(0, end), full: !all };
    if (all) return null;
  }
}
async function readRange(fh, from, to) {
  const data = Buffer.alloc(to - from);
  for (let got = 0; got < data.length;) {
    const { bytesRead } = await fh.read(data, got, data.length - got, from + got);
    if (!bytesRead) return data.subarray(0, got);
    got += bytesRead;
  }
  return data;
}

/** One piece, as it was in the chat; null when its file is not what it should be. */
async function loadPiece(cfg, id, p) {
  try {
    const data = await unzip(await readFile(join(dirOf(cfg, id), fileOf(p))));
    return data.length === p.to - p.from && sha(data) === p.sha ? data : null;
  } catch { return null; }
}

/** What is in the folder and in no generation: a piece or a list of an update that was cut off, or one that was replaced. */
function sweep(cfg, id, m) {
  const used = new Set(m.gens.flatMap((g) => g.pieces.map(fileOf)));
  for (const f of readdirSync(dirOf(cfg, id))) if (!['manifest.json', 'manifest.json.bak'].includes(f) && !used.has(f)) rmSync(join(dirOf(cfg, id), f), { force: true });
}

const room = (code, text) => Object.assign(new Error(text), { room: code });
const noCopy = (id) => Object.assign(new Error(`Không có bản sao của chat "${id}"`), { status: 404 });

/**
 * Copies what is new in this chat. `space(bytes)`: throws when that many more may not be written.
 * `at(step)`: for tests. `all`: every piece is compared with the chat, whatever is known. Returns the manifest, or
 * null when the chat holds nothing yet.
 */
export async function copyChat(cfg, id, { space = async () => {}, at = () => {}, now = Date.now, wrote = () => {}, all = false } = {}) {
  const file = chatPaths(cfg, id).transcript;
  let fh;
  let comparing = false; // a comparison was begun here
  let written = false; // and what it found is written down
  try { fh = await open(file, 'r'); } catch (e) { if (e.code === 'ENOENT') return readManifest(cfg, id); throw e; }
  try {
    const st = chatVersion(cfg, id);
    const opened = await fh.stat({ bigint: true });
    if (!st || String(opened.ino) !== st.ino) return readManifest(cfg, id); // replaced this very moment: next time
    const m = readManifest(cfg, id);
    const last = m?.gens.at(-1) ?? null;
    const whole = Boolean(last?.pieces.length) && !last.pieces.some((p) => p.bad);
    const sure = !all && whole && trusted(m);
    if (sure && m.seen === st.key) { setCompared(cfg, id, st.key); sweep(cfg, id, m); return m; } // the very file that was compared
    // is what was copied still there? All of it is compared, unless only ACVX added to the file since that was done
    let kept = 0; // pieces that still hold
    const known = sure && last.pieces.at(-1).to <= st.size && now() - (m.verified ?? 0) < DAY && onlyAddedTo(cfg, id);
    if (known) kept = last.pieces.length;
    else {
      // from here on: what ACVX adds meanwhile is behind what is compared. What is found counts once it is written down
      beginCompare(cfg, id, st.key);
      comparing = true;
      at('compare');
      const holds = async (p) => p.to <= st.size && sha(await readRange(fh, p.from, p.to)) === p.sha;
      while (last && kept < last.pieces.length && await holds(last.pieces[kept])) kept += 1;
    }
    if (last && kept === 0 && !st.size) return m; // emptied: the copy is all there is
    const same = last && kept === last.pieces.length;
    const pieces = last ? last.pieces.slice(0, kept) : [];
    // the last piece grows until it is full
    const open_ = same && pieces.length && !pieces.at(-1).full ? pieces.pop() : null;
    const fresh = [];
    for (let from = open_?.from ?? pieces.at(-1)?.to ?? 0; ;) {
      const piece = await readPiece(fh, from, st.size);
      if (!piece) break;
      const p = { from, to: from + piece.data.length, sha: sha(piece.data), lines: count(piece.data), ...(piece.full ? { full: true } : {}) };
      from = p.to;
      const had = last?.pieces.find((x) => x.from === p.from && x.sha === p.sha && !x.bad); // also one behind what was changed
      if (had) { fresh.push(had); continue; }
      const data = await zip(piece.data);
      await space(data.length);
      p.size = data.length;
      at('piece <');
      ensureDir(dirOf(cfg, id));
      writeFileAtomic(join(dirOf(cfg, id), fileOf(p)), data, { mode: PRIVATE });
      wrote(data.length);
      at('piece >');
      fresh.push(p);
    }
    for (const [i, p] of pieces.entries()) if (p.bad) { // the chat still has these bytes: written once more
      const data = await zip(await readRange(fh, p.from, p.to));
      await space(data.length);
      writeFileAtomic(join(dirOf(cfg, id), fileOf(p)), data, { mode: PRIVATE });
      wrote(data.length);
      const { bad, ...whole } = p;
      pieces[i] = whole;
    }
    // somebody else wrote there while it was read: what was read may be half of the one and half of the other
    if (!(known ? onlyAddedTo(cfg, id) : comparingHolds(cfg, id))) { setCompared(cfg, id, null); return m; }
    let chat = null;
    try { chat = loadChat(cfg, id); } catch { /* gone, or damaged: what was known of it stays */ }
    const about = chat ? { title: chat.title ?? null, cwd: chat.cwd ?? null } : { title: m?.title ?? null, cwd: m?.cwd ?? null };
    const gen = { at: now(), pieces: [...pieces, ...fresh] };
    if (!gen.pieces.length) return m;
    const next = { v: 1, rule: RULE, id, ...about, ino: st.ino, size: st.size, seen: st.key, verified: known ? m.verified : now(), at: now(), checked: m?.checked ?? null, gens: [] };
    if (!last) next.gens = [gen];
    else if (same) next.gens = [...m.gens.slice(0, -1), { ...last, ...gen, since: last.since ?? last.at }];
    else {
      const less = messages(last) - messages(gen);
      next.gens = [...m.gens.slice(0, -1), { ...last, until: now(), ...(less > 0 ? { more: less } : {}), ...(m.ino === st.ino ? { changed: true } : {}) }, gen]; // ACVX itself never writes in the middle of the file: it makes a new one
    }
    // an older one goes once it holds nothing more than the next, some weeks later
    const changed = next.gens.filter((g) => g.changed).slice(-KEEP_CHANGED);
    next.gens = next.gens.filter((g, i) => i === next.gens.length - 1 || g.more || changed.includes(g) || now() - g.until < KEEP_OLD);
    save(cfg, id, next, at);
    written = true;
    wrote(JSON.stringify(next).length);
    return next;
  } finally {
    if (comparing) endCompare(cfg, id, written); // not written down: nothing is known of this chat, and the next look compares it all
    await fh.close();
  }
}

function save(cfg, id, m, at = () => {}) {
  at('manifest <');
  writeJsonAtomic(manifestOf(cfg, id), m, { mode: PRIVATE, copy: true });
  makePrivate(copyOf(manifestOf(cfg, id)));
  at('manifest >');
  sweep(cfg, id, m);
  at('swept');
}

/** Reads every piece again. What does not hold is marked, so that nobody counts on it. Returns { manifest, bad }. */
export async function checkCopy(cfg, id, { now = Date.now } = {}) {
  const m = readManifest(cfg, id);
  if (!m) return null;
  let bad = 0;
  const seen = new Map();
  for (const g of m.gens) for (const p of g.pieces) {
    if (!seen.has(fileOf(p))) seen.set(fileOf(p), Boolean(await loadPiece(cfg, id, p)));
    if (seen.get(fileOf(p))) delete p.bad; else { p.bad = true; bad += 1; }
  }
  m.checked = now();
  save(cfg, id, m);
  return { manifest: m, bad };
}

/**
 * Is the copy what the chat says now? Another question than whether it is whole (checkCopy), and asked of the chat's own
 * bytes, whatever anybody remembers: { pieces, differ, beyond }; differ: pieces of the newest generation the chat does
 * not have like that any more; beyond: bytes the chat holds after what was copied. null: no copy, or no chat to compare.
 */
export async function compareCopy(cfg, id) {
  const gen = readManifest(cfg, id)?.gens.at(-1);
  if (!gen) return null;
  let fh;
  try { fh = await open(chatPaths(cfg, id).transcript, 'r'); } catch { return null; }
  try {
    const size = Number((await fh.stat()).size);
    let differ = 0;
    for (const p of gen.pieces) if (!(p.to <= size && sha(await readRange(fh, p.from, p.to)) === p.sha)) differ += 1;
    return { pieces: gen.pieces.length, differ, beyond: Math.max(0, size - (gen.pieces.at(-1)?.to ?? 0)) };
  } finally { await fh.close(); }
}

/** What a generation holds: { data, messages, missing }; missing: how many messages were in pieces that do not hold any more. */
export async function readCopy(cfg, id, n = -1) {
  const gen = readManifest(cfg, id)?.gens.at(n);
  if (!gen) return null;
  const parts = [];
  let missing = 0;
  let fh = null;
  try { fh = await open(chatPaths(cfg, id).transcript, 'r'); } catch { /* that is why you are here */ }
  try {
    for (const p of gen.pieces) {
      let data = await loadPiece(cfg, id, p);
      if (!data && fh) { const own = await readRange(fh, p.from, p.to); if (sha(own) === p.sha) data = own; } // the chat may still have it
      if (data) parts.push(data); else missing += p.lines;
    }
  } finally { await fh?.close(); }
  const data = Buffer.concat(parts);
  return { data, messages: count(data), missing };
}

/** A new chat with what the copy holds. The chat it is of stays as it is. Returns { id, messages, missing }. */
export async function restoreCopy(cfg, id, n = -1, { now = () => new Date() } = {}) {
  const m = readManifest(cfg, id);
  const got = m && await readCopy(cfg, id, n);
  if (!got?.messages) throw new Error('Bản sao này không còn tin nào đọc được');
  let old = null;
  try { old = loadChat(cfg, id); } catch { /* lost with the rest */ }
  const at = now().toISOString();
  let fresh; // never one that is there already
  do fresh = randomUUID().slice(0, 8); while (Object.values(chatPaths(cfg, fresh)).some(existsSync));
  const since = new Date(m.at).toISOString(); // its project may have got another folder since, in the same millisecond too
  const chat = {
    id: fresh, title: old?.title ?? m.title, cwd: old?.cwd ?? movesOf(cfg.hub).filter((x) => since <= x.at).reduce((p, x) => remapPath(p, [x]), m.cwd), createdAt: at, updatedAt: at,
    current: null, pinned: false, vendors: {}, overrides: { byProvider: {} }, imported: null,
  };
  // as a branch has them (branchChat); a chat whose own file is gone gets what a new one has
  if (old) for (const k of ['current', 'pinned', 'overrides', 'permission', 'team', 'allowRules', 'browser', 'mobile', 'moved']) if (old[k] !== undefined) chat[k] = structuredClone(old[k]);
  chat.copyOf = { id, at: m.gens.at(n).at, messages: got.messages };
  const p = chatPaths(cfg, chat.id);
  writeFileAtomic(p.transcript, got.data); // what was said first: a chat without it would look like an empty one
  writeJsonAtomic(p.meta, chat, { copy: true });
  return { id: chat.id, messages: got.messages, missing: got.missing };
}

/** The copy of this chat goes, for good: all of it, or (`n`) one older generation. */
export function dropCopy(cfg, id, n = null) {
  if (!ID.test(id)) throw noCopy(id);
  const m = n === null ? null : readManifest(cfg, id);
  if (n === null) { rmSync(dirOf(cfg, id), { recursive: true, force: true }); return; }
  if (!m || n < 0 || n >= m.gens.length - 1) throw noCopy(id);
  m.gens.splice(n, 1);
  save(cfg, id, m);
}

const sizeOfCopy = (m) => sum([...new Map(m.gens.flatMap((g) => g.pieces).map((p) => [fileOf(p), p.size ?? 0])).values()], (x) => x);

/** Messages in the chat after what was copied, how many it has less than its copy, and whether what was copied may have changed since: { waiting, less, unsure }. */
async function compared(cfg, id, m) {
  const file = chatPaths(cfg, id).transcript;
  const st = chatVersion(cfg, id);
  const gen = m?.gens.at(-1);
  const to = gen?.pieces.at(-1)?.to ?? 0;
  if (!st) return { waiting: 0, less: gen ? messages(gen) : 0, unsure: false };
  const bad = gen ? sum(gen.pieces, (p) => (p.bad ? p.lines : 0)) : 0;
  const unsure = Boolean(gen) && !(trusted(m) && m.seen === st.key) && !onlyAddedTo(cfg, id);
  if (st.size >= to) {
    if (st.size === to) return { waiting: bad, less: 0, unsure };
    const fh = await open(file, 'r');
    try { return { waiting: bad + count(await readRange(fh, to, st.size)), less: 0, unsure }; } finally { await fh.close(); }
  }
  return { waiting: 0, less: Math.max(0, messages(gen) - count(await readFile(file))), unsure };
}

/**
 * Keeps the copies current: `touched(id)` after a turn, `tick()` now and then for what that missed. One chat after the
 * other, one ACVX at a time, never in the way of a turn: it works on files nobody waits for.
 */
export function createCopies({ cfg, now = Date.now, freeOn = async (dir) => { const s = await statfs(dir); return s.bavail * s.bsize; } }) {
  const known = new Map(); // id -> { seen, bytes }: chats that need no look
  let total = null; // bytes of all copies
  let short = null; // 'quota' | 'disk': what is new was not copied
  let error = null;
  let wrote = 0;
  let closed = false;
  let chain = Promise.resolve();
  const alone = (c, job, wait = 200) => aloneIn(join(ensureDir(copiesDir(c)), 'lock'), job, { wait });
  const ASKED = 10_000; // you are waiting for it: another ACVX at it is waited for
  const ids = (c) => { try { return readdirSync(copiesDir(c)).filter((n) => ID.test(n)); } catch { return []; } };
  const marks = (c) => { try { return readdirSync(copiesDir(c)).filter((n) => n.endsWith('.trashed')).map((n) => n.slice(0, 8)); } catch { return []; } };
  const queue = (job) => { const p = chain.then(job); chain = p.catch(() => {}); return p; };

  function counted(c) {
    if (total !== null) return;
    total = 0;
    for (const id of ids(c)) {
      const m = readManifest(c, id);
      if (!m) continue;
      const bytes = sizeOfCopy(m);
      total += bytes;
      known.set(id, { seen: !trusted(m) || m.gens.at(-1).pieces.some((p) => p.bad) ? null : m.seen, bytes });
    }
  }

  async function one(c, id, { all = false } = {}) {
    const st = chatVersion(c, id);
    const k = known.get(id);
    if (!st || (!all && k?.seen && k.seen === st.key)) return;
    const { max } = copySettings(c);
    const space = async (bytes) => {
      if (await freeOn(c.hub) < LOW_DISK) throw room('disk');
      if (total + bytes > max) throw room('quota');
    };
    try {
      known.delete(id); // nothing is known of it until this ends well
      const m = await copyChat(c, id, { space, now, all, wrote: (n) => { wrote += n; } });
      if (!m) return;
      const bytes = sizeOfCopy(m);
      total += bytes - (k?.bytes ?? 0);
      known.set(id, { seen: trusted(m) ? m.seen : null, bytes });
    } catch (e) {
      if (k) known.set(id, { seen: null, bytes: k.bytes });
      if (e.room) short = e.room;
      else if (['ENOSPC', 'EDQUOT'].includes(e.code)) short = 'disk';
      else error = e.message;
      // what an update that failed left goes with the next one that works
    }
  }

  /** The copies of chats that are not in the list: in the trash they stay, gone from there they go. */
  function follow(c) {
    const here = new Set(readdirSync(chatsDir(c)).map((f) => f.slice(0, 8)));
    const inTrash = new Set(listTrashIds(c));
    const marked = new Set(marks(c));
    for (const id of new Set([...ids(c), ...marked])) {
      if (here.has(id)) { if (marked.has(id)) rmSync(trashedMark(c, id), { force: true }); }
      else if (inTrash.has(id)) { if (!marked.has(id)) writeFileAtomic(trashedMark(c, id), ''); }
      else if (marked.has(id) || readManifest(c, id)?.trashed) {
        total -= known.get(id)?.bytes ?? 0;
        known.delete(id);
        dropCopy(c, id);
        rmSync(trashedMark(c, id), { force: true }); // last: cut off before, it is done again
      }
    }
  }

  async function round(list) {
    const c = cfg();
    const { on } = copySettings(c);
    if (closed || (!on && (list || !existsSync(copiesDir(c))))) return;
    try {
      await alone(c, async () => {
        counted(c);
        [short, error] = [null, null];
        if (!list) follow(c);
        if (!on) return; // turned off: a chat that is deleted for good still takes its copy along
        for (const id of list ?? readdirSync(chatsDir(c)).filter((f) => /^[0-9a-f]{8}\.jsonl$/.test(f)).map((f) => f.slice(0, 8))) {
          if (closed) return;
          await one(c, id);
        }
      });
    } catch (e) { if (!isBusy(e)) error = e.message; }
  }

  return {
    touched: (id) => queue(() => round([id])),
    tick: () => queue(() => round(null)),
    async close() { closed = true; await chain; },
    /** For the page. `all`: with every chat, else only those something is the matter with. */
    async view({ all = false } = {}) {
      const c = cfg();
      const set = copySettings(c);
      const chats = [];
      const out = { ...set, chats, count: 0, messages: 0, waiting: 0, unsure: 0, none: 0, bytes: 0, at: null, short, error, wrote };
      const trashed = new Set([...marks(c), ...listTrashIds(c)]);
      const lists = new Set(readdirSync(chatsDir(c)).filter((f) => /^[0-9a-f]{8}\.json$/.test(f)).map((f) => f.slice(0, 8)));
      for (const id of new Set([...ids(c), ...lists])) {
        const m = readManifest(c, id);
        if (!m && !lists.has(id)) continue;
        if (!m) out.none += 1;
        if (!m && !set.on) continue; // nothing is copied: not every chat is read to count that
        const { waiting, less, unsure } = await compared(c, id, m).catch(() => ({ waiting: 0, less: 0, unsure: Boolean(m) }));
        if (m) {
          out.count += 1;
          out.messages += messages(m.gens.at(-1));
          out.bytes += sizeOfCopy(m);
          out.at = Math.max(out.at ?? 0, m.at);
        }
        out.waiting += waiting;
        out.unsure += unsure ? 1 : 0;
        if (m?.trashed || (!lists.has(id) && trashed.has(id))) continue;
        const gone = !lists.has(id);
        const older = (m?.gens ?? []).slice(0, -1).map((g, n) => ({ n, at: g.at, messages: messages(g), more: g.more ?? 0, ...(g.changed ? { changed: true } : {}) })).filter((g) => g.more || g.changed);
        if (!all && !gone && !less && !older.length) continue;
        if (!m) continue;
        chats.push({ id, title: m.title, cwd: m.cwd, at: m.at, checked: m.checked, messages: messages(m.gens.at(-1)), waiting, less, unsure, gone, older });
      }
      chats.sort((a, b) => Number(b.gone || b.less > 0 || b.older.length > 0) - Number(a.gone || a.less > 0 || a.older.length > 0) || b.at - a.at);
      return out;
    },
    /**
     * Two answers. Is the copy whole: { bad, left }, pieces that did not hold, and those the chat could not give again.
     * Is it what the chat says now: { differed, differs }, pieces the chat did not have like that, and those it still
     * does not after copying again (copies turned off, no room, or a chat that lost what its copy holds).
     */
    check: (id) => queue(() => alone(cfg(), async () => {
      const c = cfg();
      const r = await checkCopy(c, id, { now });
      if (!r) throw noCopy(id);
      const differed = (await compareCopy(c, id))?.differ ?? 0;
      // from the chat, where it still has those bytes; what differs only while copies are on: turned off, nothing more is written
      if (r.bad || (differed && copySettings(c).on)) { total = null; counted(c); await one(c, id, { all: true }); }
      const m = readManifest(c, id);
      return { bad: r.bad, left: sum(m.gens, (g) => g.pieces.filter((p) => p.bad).length), differed, differs: (await compareCopy(c, id))?.differ ?? 0 };
    }, ASKED)),
    // not while another ACVX changes that copy; where locks do not work nobody does
    restore: (id, n) => queue(() => alone(cfg(), () => restoreCopy(cfg(), id, n), ASKED).catch((e) => { if (e.code !== 'STORE_LOCK') throw e; return restoreCopy(cfg(), id, n); })),
    drop: (id, n = null) => queue(() => alone(cfg(), () => { dropCopy(cfg(), id, n); known.delete(id); total = null; }, ASKED)),
  };
}

const listTrashIds = (c) => { const dir = join(c.hub, 'trash', 'chats'); return existsSync(dir) ? readdirSync(dir).map((f) => /-([0-9a-f]{8})\.json$/.exec(f)?.[1]).filter(Boolean) : []; };
