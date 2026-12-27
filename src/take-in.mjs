/*
 * Taking in what exportPack and packProject wrote (transfer.mjs, project-pack.mjs): history from another computer, put
 * next to what is here.
 *
 *  1. The whole pack is read into a folder of its own, <hub>/_import/<id>/, and checked. Nothing else is touched: a pack
 *     that is cut off, damaged or too large leaves nothing behind.
 *  2. What is to be done is worked out and written to journal.json there, on the disk itself.
 *  3. It is done, one chat or file at a time. Cut off here, the next start (recoverImports) or the next import does the
 *     rest: every step looks at what is there now, so doing it again changes nothing more.
 *
 * A chat that is both here and in the pack is judged by what was said in it, never by its date:
 *  - the pack has the same, or less: nothing to do;
 *  - the pack goes on from what is here: the rest is added to it. What you set for the chat here stays;
 *  - each went its own way, or the chat is at work now: the pack's becomes a chat of its own beside yours (`twin`).
 * Files that differ are never written over: the pack's go to <hub>/_conflicts/import-<time>/.
 *
 * What is written is what ACVX always kept: an older version reads it, with or without the folder of step 1.
 */
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import {
  appendFileSync, closeSync, copyFileSync, createWriteStream, existsSync, fstatSync, fsyncSync, linkSync, lstatSync, openSync, readdirSync, readFileSync, readSync,
  realpathSync, rmSync, statfsSync, statSync, writeFileSync, writeSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { StringDecoder } from 'node:string_decoder';

import { ATTACHMENT_ID } from './attachments.mjs';
import { bringIn, isBeside, isUnsaved, listChats } from './chats.mjs';
import { ceilingOf, listProfiles, saveConfig } from './config.mjs';
import { ensureDir, readJson, readJsonOr, renameOver, writeJsonAtomic } from './fsx.mjs';
import { DOUBT } from './history-journal.mjs';
import { readTranscript, sessionIdFromFile } from './history/parse.mjs';
import { claudeDirName, claudePlace, foldersBefore, movedPath, movesOf, movingNow, normalizeMap, remapPath, textRemapper, within } from './path-map.mjs';
import { addProfile, keyState } from './profiles.mjs';
import { normCwd, readMeta } from './projects.mjs';
import { aloneIn } from './store-lock.mjs';
import { readTarGz } from './tar.mjs';
import { CARRIED, MANIFEST, claudeDirCwds, inspectPack, knownFolders } from './transfer.mjs';
import { SECRET } from './web/files.mjs';

const DIR = '_import';
const JOURNAL = 'journal.json';
const CHAT_ID = /^[0-9a-zA-Z-]{1,40}$/;
const CREDENTIALS = /^(\.credentials\.json|auth\.json|\.claude\.json)$/i;
const DEVICE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i; // Windows: not a file, whatever comes after the name
const MB = 1 << 20;
const DOC = 64 * MB; // what is read as a whole: the data of a chat, the projects
const SPARE = 200 * MB; // left free on the disk
/** A pack you chose yourself may hold everything you have; one that lay in a project's folder is of one project, and may be anybody's. */
const LIMITS = { yours: { files: 3_000_000, bytes: 2e12 }, project: { files: 300_000, bytes: 100e9 } };

const err = (text) => new Error(text);
const mb = (n) => `${Math.max(1, Math.round(n / MB)).toLocaleString('vi-VN')} MB`;

/* ---------------- small helpers ---------------- */

/** Entry name -> safe relative parts, or null (absolute, '..', drive letters, credentials, what Windows takes for another name). */
function safeParts(name) {
  const parts = String(name).split('/');
  if (parts.some((p) => !p || p === '.' || p === '..' || /[\\:\0-\x1f]/.test(p))) return null;
  if (process.platform === 'win32' && parts.some((p) => /[. ]$/.test(p) || /[<>"|?*]/.test(p) || DEVICE.test(p))) return null;
  const base = parts.at(-1);
  if (SECRET.test(base) || CREDENTIALS.test(base)) return null;
  return parts;
}

function inside(root, parts) {
  const r = resolve(root);
  const p = resolve(r, ...parts);
  return p.startsWith(`${r}${sep}`) ? p : null;
}

const fileSize = (p) => statSync(p, { throwIfNoEntry: false })?.size ?? -1;

/**
 * Puts `from` at `to`, where nothing is: made, never put over another, so of two that do it only one can. False:
 * somebody's file is there by now, and nothing was done.
 * By a hard link, which is there whole or not at all. Not on Windows: of the files that got their place by a link and
 * lost their first name right after, the system itself (process 4) keeps some open for 20 seconds to over a minute,
 * and nothing can be put in the place of such a file until then (EPERM). Measured on a busy PC: 31 of 9,589 files made
 * so, none of 22,223 made the two other ways. An import that was cut off and went on at once failed by it.
 * There, and on a disk without links, the place is taken first, empty, which only one can do; then that file gives way,
 * as long as it is still empty. Cut off in between, it stays, empty: `decide` and `settle` know it by that.
 */
function makeFile(from, to) {
  if (process.platform !== 'win32') try { linkSync(from, to); rmSync(from, { force: true }); return true; } catch (error) {
    if (error.code === 'EEXIST') return false;
    if (error.code === 'EXDEV') throw error; // on another disk: moveFile takes it there first
  }
  let mine;
  try {
    const fd = openSync(to, 'wx');
    try { mine = fstatSync(fd, { bigint: true }).ino; } finally { closeSync(fd); }
  } catch (error) { if (error.code === 'EEXIST') return false; throw error; }
  const empty = () => { const s = statSync(to, { bigint: true, throwIfNoEntry: false }); return s?.ino === mine && s.size === 0n; };
  try { return renameOver(from, to, { still: empty }); } catch (error) {
    try { if (empty()) rmSync(to, { force: true }); } catch { /* it is taken as not there */ }
    throw error;
  }
}

/**
 * Moves a file, also to another disk: in its place it is whole, or not there. `still()`: what is in its place is what
 * the caller looked at; asked before every attempt (fsx renameOver). `fresh`: nothing was there, so it is made (makeFile).
 * False: something else is there now, and nothing was done.
 */
function moveFile(src, dst, { still = null, fresh = false } = {}) {
  ensureDir(dirname(dst));
  const put = (from) => (fresh ? makeFile(from, dst) : renameOver(from, dst, { still }));
  try { return put(src); } catch (error) {
    if (error.code !== 'EXDEV') throw error;
    const tmp = `${dst}.acm-import`;
    copyFileSync(src, tmp);
    let done = false;
    try { done = put(tmp); } finally { if (!done) rmSync(tmp, { force: true }); }
    if (done) rmSync(src, { force: true });
    return done;
  }
}

/** A sink that writes to `file`, line by line through `remap` when given (JSON text files). On the disk itself when it ends. */
function fileSink(file, remap) {
  ensureDir(dirname(file));
  const ws = createWriteStream(file, { flush: true });
  const failed = once(ws, 'error').then(([e]) => { throw e; });
  failed.catch(() => {});
  const put = async (data) => { if (!ws.write(data)) await Promise.race([once(ws, 'drain'), failed]); };
  const decoder = remap ? new StringDecoder('utf8') : null;
  let carry = '';
  return {
    async write(chunk) {
      if (!remap) return put(Buffer.from(chunk));
      const s = carry + decoder.write(chunk);
      const i = s.lastIndexOf('\n');
      if (i === -1) { carry = s; return undefined; }
      carry = s.slice(i + 1);
      return put(remap(s.slice(0, i + 1)));
    },
    async end() {
      if (remap) { const s = carry + decoder.end(); if (s) await put(remap(s)); }
      ws.end();
      await Promise.race([once(ws, 'close'), failed]);
    },
    stop: () => new Promise((ok) => { ws.destroy(); if (ws.closed) ok(); else ws.once('close', ok); }),
  };
}

/** Same bytes? (only called for two files of the same size) */
function sameContent(a, b) {
  const fa = openSync(a, 'r');
  const fb = openSync(b, 'r');
  try {
    const ba = Buffer.alloc(MB);
    const bb = Buffer.alloc(MB);
    for (let pos = 0; ; ) {
      const na = readSync(fa, ba, 0, ba.length, pos);
      const nb = readSync(fb, bb, 0, bb.length, pos);
      if (na !== nb) return false;
      if (na === 0) return true;
      if (!ba.subarray(0, na).equals(bb.subarray(0, nb))) return false;
      pos += na;
    }
  } finally {
    closeSync(fa);
    closeSync(fb);
  }
}

/** The lines of a file that say something, one at a time. None when there is no file. */
function* linesOf(file) {
  if (!file || !existsSync(file)) return;
  const fd = openSync(file, 'r');
  try {
    let parts = [];
    const line = () => { const s = Buffer.concat(parts).toString('utf8').replace(/\r$/, ''); parts = []; return s; };
    for (;;) {
      const buf = Buffer.allocUnsafe(MB);
      const n = readSync(fd, buf, 0, MB, null);
      if (!n) break;
      let from = 0;
      for (let i = buf.indexOf(10); i >= 0 && i < n; i = buf.indexOf(10, from)) {
        parts.push(buf.subarray(from, i));
        from = i + 1;
        const s = line();
        if (/[^\s\0]/.test(s)) yield s;
      }
      if (from < n) parts.push(buf.subarray(from, n));
    }
    const s = line();
    if (/[^\s\0]/.test(s)) yield s;
  } finally { closeSync(fd); }
}

const isJson = (s) => { try { JSON.parse(s); return true; } catch { return false; } };

/**
 * How two histories stand to each other, line by line: { common, endA, endB, fromB }. endA: all of A is in B from its
 * start; endB: all of B is in A; both: they say the same. fromB: the line of B that goes on from A. A line that was cut
 * short while it was written says nothing: readers skip it, and so does this.
 */
export function relation(a, b, fold = (s) => s) {
  const x = linesOf(a);
  const y = linesOf(b);
  let common = 0;
  let fromB = 0;
  try {
    for (let p = x.next(), q = y.next(); ;) {
      if (p.done || q.done) {
        while (!p.done && !isJson(p.value)) p = x.next();
        while (!q.done && !isJson(q.value)) { q = y.next(); fromB += 1; }
        return { common, endA: Boolean(p.done), endB: Boolean(q.done), fromB };
      }
      if (p.value === q.value || fold(p.value) === fold(q.value)) { common += 1; fromB += 1; p = x.next(); q = y.next(); continue; }
      if (!isJson(p.value)) { p = x.next(); continue; }
      if (!isJson(q.value)) { q = y.next(); fromB += 1; continue; }
      return { common, endA: false, endB: false, fromB };
    }
  } finally { x.return(); y.return(); }
}

/** A Gemini session kept as one document: the same in its messages. */
function geminiRelation(a, b, fold) {
  try {
    if (Math.max(fileSize(a), fileSize(b)) > DOC) return null;
    const of = (f) => { const m = JSON.parse(readFileSync(f, 'utf8')).messages; return Array.isArray(m) ? m.map((x) => fold(JSON.stringify(x))) : null; };
    const [x, y] = [of(a), of(b)];
    if (!x || !y || x.slice(0, y.length).some((m, i) => m !== y[i])) return null;
    return { endA: x.length <= y.length, endB: y.length <= x.length };
  } catch { return null; }
}

/** What a comparison leaves out: the folder names a pack was given on its way, and which chat's folder an attachment is in. */
const folder = (...remaps) => (s) => remaps.reduce((t, f) => (f ? f(t) : t), s).replace(/(attachments(?:\\\\|\\|\/)+)[0-9a-zA-Z-]{1,40}(?=[\\/])/g, '$1*');

/* ---------------- what of a chat is taken in ---------------- */

const session = (x) => (typeof x === 'string' && /^[a-z0-9][\w-]{5,99}$/i.test(x) ? x : null);
const count = (x) => (Number.isSafeInteger(x) && x >= 0 ? x : 0);
const known = (x) => Object.entries(x && typeof x === 'object' ? x : {}).filter(([p, v]) => /^[a-z]{2,12}$/.test(p) && v && typeof v === 'object');
const vendorsOf = (x) => Object.fromEntries(known(x).filter(([, v]) => session(v.id)).map(([p, v]) => [p, { id: v.id, synced: count(v.synced) }]));
const nativeOf = (x) => Object.fromEntries(Object.entries(x && typeof x === 'object' ? x : {}).filter(([k, v]) => session(k) && (v === 'rebase' || Number.isSafeInteger(v))));
const branchFrom = (x) => (CHAT_ID.test(x?.id ?? '') ? { branchOf: { id: x.id, upto: count(x.upto) } } : {});
const time = (x) => { const t = typeof x === 'string' ? Date.parse(x) : NaN; return Number.isNaN(t) ? null : new Date(t).toISOString(); };
/** When it was last used, by the clock of another computer: one that runs ahead does not keep the chat on top of the list for good. */
const past = (x) => { const t = time(x); const now = new Date().toISOString(); return t && t < now ? t : now; };

/** A chat from a pack that lay in a project's folder: what was said there, and with which agent. Every value is looked at: an id or a model goes to an agent's command line. */
function plainChat(chat, id) {
  const text = (x, max = 500) => (typeof x === 'string' ? x.slice(0, max) : undefined);
  const { imported: im } = chat;
  return {
    pinned: false, id, title: text(chat.title) ?? null, cwd: text(chat.cwd, 1000), createdAt: time(chat.createdAt) ?? past(), updatedAt: past(chat.updatedAt),
    current: text(chat.current, 100) ?? null,
    vendors: vendorsOf(chat.vendors),
    overrides: { byProvider: Object.fromEntries(known(chat.overrides?.byProvider).map(([p, o]) => [p, {
      ...(/^[a-z0-9][\w.:/[\]-]{1,99}$/i.test(o.model ?? '') ? { model: o.model } : {}), ...(/^[a-z]{2,12}$/.test(o.effort ?? '') ? { effort: o.effort } : {}) }])),
      ...(ceilingOf(chat.overrides) ? { ceiling: ceilingOf(chat.overrides) } : {}) }, // it can only hold back: kept
    imported: session(im?.id) && /^[a-z]{2,12}$/.test(im.provider ?? '') ? { provider: im.provider, id: im.id, count: count(im.count) } : null,
    ownSessions: (Array.isArray(chat.ownSessions) ? chat.ownSessions : []).filter(session).slice(-100),
    native: nativeOf(chat.native),
    ...branchFrom(chat.branchOf),
  };
}

/**
 * A chat from a pack you chose yourself: all of it, except what agents may do, which is picked on this computer, and
 * what would start by itself here: a turn that was running when the pack was made, a schedule (kept, switched off).
 */
function carriedChat(chat, id) {
  const { pendingTurn, turnAt, cutTurn, permission, allowRules, browser, browserTab, mobile, twin, claims, claimLog, ...kept } = chat; // the log of its claims stayed there
  const { permission: full, byProvider, ...overrides } = chat.overrides && typeof chat.overrides === 'object' ? chat.overrides : {};
  const arg = (x) => typeof x === 'string' && /^[^\s-][^\s\0-\x1f]{0,199}$/.test(x);
  const hash = (x) => x == null || /^[0-9a-f]{40,64}$/.test(x);
  const schedules = Array.isArray(chat.schedules) ? chat.schedules.filter((s) => s && typeof s === 'object') : [];
  const out = {
    ...kept, id, vendors: vendorsOf(chat.vendors), native: nativeOf(chat.native),
    updatedAt: past(chat.updatedAt),
    overrides: { ...overrides, byProvider: Object.fromEntries(known(byProvider).map(([p, o]) => [p, { ...(arg(o.model) ? { model: o.model } : {}), ...(arg(o.effort) ? { effort: o.effort } : {}) }])) },
    ownSessions: (Array.isArray(chat.ownSessions) ? chat.ownSessions : []).filter(session),
    imported: session(chat.imported?.id) ? chat.imported : null,
    ...(Array.isArray(chat.checkpoints) ? { checkpoints: chat.checkpoints.filter((x) => x && typeof x === 'object' && hash(x.pre) && hash(x.post)) } : {}),
    ...(schedules.length ? { schedules: schedules.map((s) => ({ ...s, enabled: false })) } : {}),
  };
  const asks = (full && full !== 'ask') || (permission && permission !== 'ask') || allowRules?.length || browser || mobile || schedules.some((s) => s.enabled);
  return [out, Boolean(asks)];
}

/* ---------------- 1. reading it in ---------------- */

const stageRoot = (cfg) => join(cfg.hub, DIR);
const fileIn = (stage, n) => join(stage, String(Math.floor(Number.parseInt(n, 10) / 1000)), n); // not all in one folder

/** What an entry is, or null: not something a pack brings. */
function kindOf(name, parts, only) {
  const [top, kind] = parts;
  const text = /\.jsonl?$/.test(name);
  if (name === 'acm/projects.json') return { kind: 'projects', doc: DOC };
  if (top === 'acm' && kind === 'chats' && parts.length === 3) {
    const m = /^(.+)\.(json|jsonl)$/.exec(parts[2]);
    return m && CHAT_ID.test(m[1]) ? { kind: m[2] === 'json' ? 'chat' : 'said', id: m[1], text, ...(m[2] === 'json' ? { doc: DOC } : {}) } : null;
  }
  if (top === 'acm' && kind === 'attachments' && parts.length >= 4 && CHAT_ID.test(parts[2])) {
    if (parts.length === 4 && parts[3] === '.links.json') return { kind: 'links', id: parts[2], doc: DOC };
    // an attachment's name begins with its time: one with a dot is ACVX's own (an upload cut off), or the list of links
    // under a name that Windows or macOS takes for the same file (capitals, characters nobody sees)
    if (/^\p{Default_Ignorable_Code_Point}*\./u.test(parts[3].normalize('NFKC'))) return null;
    return { kind: 'file', id: parts[2], rel: parts.slice(3) };
  }
  // kept apart, as it was there, and never put into a chat (history-journal.mjs)
  if (top === 'acm' && kind === 'chat-left' && parts[2] === 'doubt' && parts.length === 4) return DOUBT.test(parts[3]) ? { kind: 'doubt', id: DOUBT.exec(parts[3])[1], rel: parts[3] } : null;
  if (!only && top === 'acm' && kind === 'trash' && parts[2] === 'chats' && parts.length === 4) return { kind: 'trash', rel: parts[3], text, ...(name.endsWith('.json') ? { doc: DOC } : {}) };
  if (top !== 'native') return null;
  if (kind === 'claude' && parts[2] === 'projects' && parts.length >= 5) return !only || CARRIED.test(name) ? { kind: 'claude', rel: parts.slice(3), text } : null;
  if (kind === 'gemini' && parts[2] === 'tmp' && parts.length === 6 && parts[4] === 'chats' && /^session-.*\.jsonl?$/.test(parts[5])) return { kind: 'gemini', rel: parts.slice(1), text };
  if (kind === 'gemini' && parts[2] === 'tmp' && parts.length === 5 && parts[4] === '.project_root') return { kind: 'marker', dir: parts[3], rel: parts.slice(1) };
  if (kind === 'codex' && (parts[2] === 'sessions' || parts[2] === 'archived_sessions') && parts.length >= 4 && (!only || /^rollout-.*\.jsonl$/.test(parts.at(-1)))) return { kind: 'codex', rel: parts.slice(1), text };
  if (kind === 'codex' && parts.length === 3 && (parts[2] === 'session_index.jsonl' || (parts[2] === 'history.jsonl' && !only))) return { kind: 'lines', rel: parts[2], text };
  return null;
}

async function readIn(stage, manifest, { remap, only, native, limits, free, onProgress }) {
  const got = [];
  const seen = new Set();
  const progress = { files: 0, totalFiles: manifest.files ?? 0, bytes: 0, totalBytes: manifest.bytes ?? 0, file: null };
  let skipped = 0;
  let looked = 0;
  let open = null;
  const large = () => err('Gói lịch sử này lớn hơn mức ACVX nhận');
  const room = () => { const left = free(); if (left < SPARE) throw err(`Không đủ chỗ trống trên ổ đĩa để nhập: còn ${mb(left)}`); };
  const declared = Number(manifest.bytes);
  if (declared > 0 && free() < declared + SPARE) throw err(`Không đủ chỗ trống trên ổ đĩa để nhập: cần ${mb(declared + SPARE)}, còn ${mb(free())}`);
  room();
  try {
    await readTarGz(manifest.file, ({ name, size }) => {
      if (seen.has(name)) throw err(`Gói lịch sử bị hỏng: có hai tệp cùng tên ${name.slice(0, 200)}`);
      seen.add(name);
      if (name === MANIFEST) return null;
      progress.files += 1;
      progress.file = name;
      onProgress(progress);
      if (progress.files > limits.files) throw large();
      const parts = safeParts(name);
      if (!native && parts?.[0] === 'native') return null;
      const k = parts && kindOf(name, parts, only);
      if (!k) { skipped += 1; return null; }
      if (k.doc && size > k.doc) throw large();
      const n = `${got.length}${/\.jsonl?$/.exec(name)?.[0] ?? ''}`;
      got.push({ ...k, n });
      open = fileSink(fileIn(stage, n), k.text ? remap : null);
      return { write: open.write, end: async () => { await open.end(); open = null; } };
    }, {
      onOther: () => { skipped += 1; },
      onBytes: (n) => {
        progress.bytes += n;
        if (progress.bytes > limits.bytes) throw large();
        if (progress.bytes - looked >= 64 * MB) { looked = progress.bytes; room(); }
        onProgress(progress);
      },
    });
  } catch (error) {
    await open?.stop(); // else its file cannot be removed on Windows
    if (error.code === 'Z_BUF_ERROR') throw err('File nén bị cụt (chưa tải/chép xong?)');
    if (/^Z_/.test(error.code ?? '')) throw err('File nén bị hỏng');
    throw error;
  }
  if (progress.files < Number(manifest.files)) throw err(`Gói lịch sử thiếu tệp: có ${progress.files} trong ${manifest.files}`);
  return { got, skipped };
}

/* ---------------- 2. what is to be done ---------------- */

/** Of these sessions, those that are here and belong to another project. A chat that goes on in one would bring that project's talk into this one. */
async function elsewhere(cfg, ids, here) {
  const out = new Set();
  const left = new Set(ids);
  if (!left.size) return out;
  const moves = movesOf(cfg.hub);
  const db = join(cfg.hub, 'index.sqlite');
  if (existsSync(db)) {
    try {
      const d = new DatabaseSync(db, { readOnly: true });
      try {
        const q = d.prepare('SELECT cwd, first_ts FROM sessions WHERE id = ?');
        for (const id of ids) for (const r of q.all(id)) { left.delete(id); if (r.cwd && !here(movedPath(moves, r.cwd, r.first_ts))) out.add(id); }
      } finally { d.close(); }
    } catch { /* busy or missing: the files themselves are looked at */ }
  }
  if (!left.size) return out;
  const look = async (provider, file) => {
    const id = sessionIdFromFile(provider, file);
    if (!left.has(id)) return;
    try { const { cwd, firstTs } = await readTranscript(provider, file, { maxMessages: 1 }); if (cwd && !here(movedPath(moves, cwd, firstTs))) out.add(id); } catch { out.add(id); }
  };
  const list = (dir) => { try { return readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
  const claude = join(cfg.hub, 'claude', 'projects');
  for (const d of list(claude)) if (d.isDirectory()) for (const f of list(join(claude, d.name))) if (f.name.endsWith('.jsonl')) await look('claude', join(claude, d.name, f.name));
  const deep = async (dir) => { for (const f of list(dir)) { if (f.isDirectory()) await deep(join(dir, f.name)); else if (f.name.endsWith('.jsonl')) await look('codex', join(dir, f.name)); } };
  for (const d of ['sessions', 'archived_sessions']) await deep(join(cfg.hub, 'codex', d));
  return out;
}

/** The account a name in the pack stands for here, and those to make. */
function accountsFor(cfg, manifest, only) {
  const rename = {};
  const create = [];
  const mapped = {};
  for (const p of Array.isArray(manifest.profiles) ? manifest.profiles : []) {
    if (typeof p?.name !== 'string' || Object.hasOwn(cfg.profiles, p.name)) continue;
    const mine = listProfiles(cfg).filter((x) => x.provider === p.provider);
    if (only) { rename[p.name] = mine.sort((a, b) => Number(Boolean(b.base)) - Number(Boolean(a.base)))[0]?.name ?? null; continue; }
    const base = p.base ? mine.find((x) => x.base) : null;
    if (base) rename[p.name] = mapped[p.name] = base.name;
    else create.push({ enabled: p.enabled !== false, input: { name: p.name, ...(p.backend ? { kind: p.backend, baseUrl: p.baseUrl ?? undefined } : { providerId: p.provider }), model: p.model ?? undefined, effort: p.effort ?? undefined, priority: p.priority ?? undefined } });
  }
  return { rename, create, mapped, names: only ? [] : (manifest.profiles ?? []).map((p) => p?.name).filter((n) => typeof n === 'string'), order: only || !Array.isArray(manifest.poolOrder) ? [] : manifest.poolOrder.filter((n) => typeof n === 'string') };
}
const accountOf = (cfg, { only, accounts: { rename } }) => (n) => {
  if (typeof n !== 'string') return null;
  const to = Object.hasOwn(rename, n) ? rename[n] : undefined;
  return only ? (Object.hasOwn(cfg.profiles, n) ? n : to ?? null) : to ?? n;
};

async function plan(cfg, stage, manifest, { got, skipped }, { pairs, only, native, taken }) {
  const hub = cfg.hub;
  const file = (n) => fileIn(stage, n);
  const doc = (e) => { try { return JSON.parse(readFileSync(file(e.n), 'utf8')); } catch { return null; } };
  const object = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : null);
  const save = (e, value) => { writeFileSync(file(e.n), JSON.stringify(value), { flush: true }); return e.n; };
  const here = (p) => typeof p === 'string' && /^([a-z]:[\\/]|\/)/i.test(p) && within(resolve(p), resolve(only)); // `only`: however it is written
  const j = {
    version: 1, at: new Date().toISOString(), file: manifest.file, pairs, only, taken, accounts: accountsFor(cfg, manifest, only),
    native: { included: Boolean(manifest.native), imported: Boolean(manifest.native && native) },
    chats: [], loose: [], trash: [], doubts: [], markers: [], sessions: [], lines: [], projects: null, skipped, incomplete: 0, tamed: 0,
  };
  const acct = accountOf(cfg, j);
  const all = (kind) => got.filter((e) => e.kind === kind);

  // ---- chats
  const said = new Map(all('said').map((e) => [e.id, e.n]));
  const links = new Map(all('links').map((e) => [e.id, e]));
  const files = new Map();
  for (const e of all('file')) files.set(e.id, [...(files.get(e.id) ?? []), { n: e.n, rel: e.rel }]);
  const chats = [];
  for (const e of all('chat')) {
    const had = object(doc(e)); // it was given its new paths while it was read
    const at = join(hub, 'chats', `${e.id}.json`);
    const local = readJsonOr(at);
    const mine = !only || (had && here(had.cwd) && (local ? here(local.cwd) : !existsSync(at)));
    if (!had || !mine) { j.skipped += 1; said.delete(e.id); continue; }
    const [chat, tamed] = only ? [plainChat(had, e.id), false] : carriedChat(had, e.id);
    const lines = said.get(e.id) ?? null;
    said.delete(e.id);
    // an agent was told of messages the pack does not have: it was made badly, and says less than it seems to
    if (relation(null, lines && file(lines)).endB && Object.values(chat.vendors).some((v) => v.synced > 0)) { j.incomplete += 1; continue; }
    if (tamed) j.tamed += 1;
    if (chat.current) chat.current = acct(chat.current);
    if (chat.context?.profile) chat.context.profile = acct(chat.context.profile);
    const own = links.has(e.id) ? object(doc(links.get(e.id))) : null;
    const linked = Object.entries(own ?? {}).filter(([k, p]) => ATTACHMENT_ID.test(k) && typeof p === 'string').map(([k, p]) => [k, remapPath(p, pairs)]).filter(([, p]) => p.length < 4000 && isAbsolute(p) && (!only || here(p)));
    chats.push({ e, chat, op: { id: e.id, meta: e.n, lines, files: files.get(e.id) ?? [], links: Object.fromEntries(linked) } });
    files.delete(e.id);
  }
  j.skipped += said.size; // a history without its chat
  for (const [id, list] of files) if (only) j.skipped += list.length; else j.loose.push(...list.map((f) => ({ n: f.n, rel: [id, ...f.rel] })));
  // one that branched off another comes after it: it is told which chat that one became
  const ids = new Set(chats.map((c) => c.op.id));
  const placed = new Set();
  for (let rest = chats; rest.length;) {
    const ready = rest.filter((c) => !ids.has(c.chat.branchOf?.id) || placed.has(c.chat.branchOf.id));
    const next = ready.length ? ready : rest;
    for (const c of next) { placed.add(c.op.id); j.chats.push(c.op); }
    rest = rest.filter((c) => !next.includes(c));
  }

  for (const e of all('doubt')) if (!only || ids.has(e.id)) j.doubts.push({ n: e.n, id: e.id, rel: e.rel }); else j.skipped += 1;

  for (const e of all('trash')) {
    if (!e.rel.endsWith('.json')) { j.trash.push({ n: e.n, rel: e.rel }); continue; }
    const had = object(doc(e));
    const id = /([0-9a-f]{8})\.json$/.exec(e.rel)?.[1] ?? had?.id;
    if (had && CHAT_ID.test(id ?? '')) j.trash.push({ n: save(e, carriedChat(had, id)[0]), rel: e.rel }); else j.skipped += 1;
  }

  // ---- what the agents recorded themselves
  const moves = movesOf(hub);
  const belongs = async (provider, f, since = []) => {
    const { cwd, firstTs } = await readTranscript(provider, f, { maxMessages: 1 });
    return cwd ? here(movedPath(since, cwd, firstTs)) : provider === 'claude';
  };
  // Claude Code gives D:\a\b and D:\a-b the same history folder: it may be that of another project here
  const claudeNames = new Map();
  const beside = (name) => { // the folders next to this one, for what claims to be of a folder in it
    if (name === claudeDirName(resolve(only))) return [];
    try { return readdirSync(dirname(resolve(only))).map((n) => join(dirname(resolve(only)), n)); } catch { return []; }
  };
  const claudeHere = (name) => {
    const same = (x) => x.toLowerCase() === name.toLowerCase();
    if (!claudeNames.has(name)) {
      const cwd = Object.values(claudeDirCwds(join(hub, 'claude', 'projects'), same))[0];
      claudeNames.set(name, cwd ? here(claudePlace(moves, name, cwd)) : !knownFolders(cfg, {}).concat(beside(name)).some((f) => same(claudeDirName(f)) && !here(f)));
    }
    return claudeNames.get(name);
  };
  const claudeDir = (dir) => {
    const cwd = Object.hasOwn(manifest.claudeDirs ?? {}, dir) ? manifest.claudeDirs[dir] : null;
    const moved = remapPath(cwd, pairs);
    if (only) return here(moved) && claudeHere(claudeDirName(resolve(moved))) ? claudeDirName(resolve(moved)) : null;
    return !cwd || typeof moved !== 'string' || moved === cwd ? dir : claudeDirName(moved);
  };
  // Gemini names a project's folder after the project: another one of that name may be here
  const markers = new Map();
  for (const e of all('marker')) {
    const text = fileSize(file(e.n)) > 8192 ? '' : readFileSync(file(e.n), 'utf8').trim();
    const root = /^(?:[a-z]:[\\/]|\/)/i.test(text) ? remapPath(text, pairs) : null;
    if (root && (!only || here(root))) markers.set(e.dir, { rel: e.rel, text: root });
  }
  const geminiHere = (dir) => {
    if (!only) return true;
    const root = join(hub, 'gemini', 'tmp', dir);
    if (!existsSync(root)) return markers.has(dir); // a new one: when the pack says it is of this project
    try { return here(readFileSync(join(root, '.project_root'), 'utf8').trim()); } catch { return false; } // nobody knows whose it is
  };
  j.markers = [...markers].filter(([dir]) => !existsSync(only ? join(hub, 'gemini', 'tmp', dir) : join(hub, 'gemini', 'tmp', dir, '.project_root'))).map(([, m]) => m);
  const codexIds = new Set();
  const brought = new Set();
  for (const e of got.filter((x) => ['claude', 'codex', 'gemini'].includes(x.kind))) {
    let rel = null;
    if (e.kind === 'claude') { const dir = claudeDir(e.rel[0]); if (dir) rel = ['claude', 'projects', dir, ...e.rel.slice(1)]; } else if (e.kind === 'codex' || geminiHere(e.rel[2])) rel = e.rel;
    const dest = rel && inside(hub, rel);
    // the sessions themselves; what lies beside one of Claude Code's is not listed anywhere
    const isSession = e.kind === 'gemini' || (e.n.endsWith('.jsonl') && (e.kind === 'codex' || e.rel.length === 2));
    if (!dest || (only && isSession && e.kind !== 'gemini' && (!await belongs(e.kind, file(e.n)) || (e.kind === 'codex' && existsSync(dest) && !await belongs('codex', dest, moves))))) { j.skipped += 1; continue; }
    let sid = null;
    if (isSession) try { sid = e.kind === 'gemini' ? sessionIdFromFile('gemini', file(e.n)) : sessionIdFromFile(e.kind, dest); } catch { /* no id: nothing goes on from it */ }
    if (sid) brought.add(sid);
    if (e.kind === 'codex' && sid) codexIds.add(sid);
    j.sessions.push({ n: e.n, rel, ...(sid ? { sid } : {}) });
  }
  for (const e of all('lines')) {
    if (only) {
      const mine = (l) => { try { return codexIds.has(JSON.parse(l).id); } catch { return false; } };
      writeFileSync(file(e.n), [...linesOf(file(e.n))].filter(mine).map((l) => `${l}\n`).join(''), { flush: true });
    }
    j.lines.push({ n: e.n, rel: e.rel });
  }

  const idsOf = (chat) => [...Object.values(chat.vendors).map((v) => v.id), ...chat.ownSessions, ...Object.keys(chat.native), chat.imported?.id].filter(Boolean);
  const foreign = only ? await elsewhere(cfg, new Set(chats.flatMap((c) => idsOf(c.chat)).filter((id) => !brought.has(id))), here) : new Set();
  for (const { e, chat } of chats) {
    if (foreign.size) {
      chat.vendors = Object.fromEntries(Object.entries(chat.vendors).filter(([, v]) => !foreign.has(v.id)));
      chat.native = Object.fromEntries(Object.entries(chat.native).filter(([k]) => !foreign.has(k)));
      chat.ownSessions = chat.ownSessions.filter((id) => !foreign.has(id));
      if (foreign.has(chat.imported?.id)) chat.imported = null;
    }
    save(e, chat);
  }

  // ---- the projects
  const p = all('projects')[0];
  const incoming = p && object(doc(p));
  if (incoming) {
    const mine = (x) => typeof x === 'string' && here(remapPath(x, pairs));
    j.projects = save(p, !only ? incoming : {
      groups: Object.fromEntries(Object.entries(object(incoming.groups) ?? {}).filter(([k, g]) => mine(k) && (!g?.cwd || mine(g.cwd)))
        .map(([k, g]) => [k, { ...(typeof g?.name === 'string' ? { name: g.name.slice(0, 80) } : {}), ...(g?.cwd ? { added: true, cwd: g.cwd } : {}) }])),
    });
  }
  return j;
}

/* ---------------- 3. doing it ---------------- */

const tick = () => new Promise((ok) => { setImmediate(ok); });

/** Is this place in the data folder itself, not behind a link that leads elsewhere? `depth`: how much of it may be a link (the agents' own folders are). */
function placeCheck(hub, only) {
  const seen = new Map();
  return (rel, depth) => {
    const dest = inside(hub, rel);
    if (!dest) return null;
    const dir = dirname(dest);
    if (!seen.has(dir)) {
      let ok = true;
      const base = join(hub, ...rel.slice(0, depth));
      for (let i = depth + 1; ok && i < rel.length; i += 1) {
        const at = join(hub, ...rel.slice(0, i));
        const st = lstatSync(at, { throwIfNoEntry: false });
        if (!st) break;
        if (st.isSymbolicLink()) try { ok = !only && within(realpathSync(at), realpathSync(base)); } catch { ok = false; } else ok = st.isDirectory();
      }
      seen.set(dir, ok);
    }
    if (!seen.get(dir)) return null;
    const st = lstatSync(dest, { throwIfNoEntry: false });
    return !st || st.isFile() ? dest : null;
  };
}

/** What has been decided so far, one line each, written before it is done: an import that goes on tells the same as one that was never cut off. */
function openLog(stage) {
  const file = join(stage, 'done.jsonl');
  const was = new Map();
  for (const l of linesOf(file)) try { const x = JSON.parse(l); was.set(x.k, x); } catch { /* cut short: not begun */ }
  return { was, note: (k, x, flush = false) => { was.set(k, { k, ...x }); appendFileSync(file, `\n${JSON.stringify({ k, ...x })}`, { flush }); } };
}

async function commit(cfg, stage, { env = process.env, busy = () => false, at = () => {} } = {}) {
  const j = readJson(join(stage, JOURNAL));
  const hub = cfg.hub;
  const { only, pairs } = j;
  const { was, note } = openLog(stage);
  const file = (n) => fileIn(stage, n);
  const conflicts = join(hub, '_conflicts', `import-${j.at.replace(/[:.]/g, '-')}`);
  const report = {
    file: j.file, map: pairs, conflictsDir: null,
    chats: { added: 0, updated: 0, same: 0, both: 0, incomplete: j.incomplete, tamed: j.tamed }, twins: [],
    attachments: { added: 0, same: 0, keptAside: 0 }, trash: { added: 0, same: 0 }, doubts: { added: 0, same: 0, keptAside: 0 },
    native: { ...j.native, added: 0, updated: 0, same: 0, keptAside: 0, merged: 0 },
    profiles: { created: [], mapped: j.accounts.mapped, skipped: [], needsKey: [] }, projects: { added: 0, merged: 0 }, skipped: j.skipped,
  };
  const step = (what, job) => { at(`${what} <`); const r = job(); at(`${what} >`); return r; };
  const place = placeCheck(hub, only);

  // ---- accounts: the others are made empty (sign in to use them). Logins never travel
  for (const p of j.accounts.create) {
    const { name } = p.input;
    const there = Object.hasOwn(cfg.profiles, name);
    if (there && !was.has(`account ${name}`)) continue;
    try {
      note(`account ${name}`, {}, true);
      if (!there) step(`account ${name}`, () => addProfile(cfg, p.input, { env, log: () => {} }));
      if (!p.enabled) cfg.profiles[name].enabled = false;
      report.profiles.created.push(name);
    } catch (error) { if (['ENOSPC', 'EDQUOT', 'EIO'].includes(error.code)) throw error; report.profiles.skipped.push(name); }
  }
  const acct = accountOf(cfg, j);
  if (!only) {
    // a key never travels: these have to be given one here; the others sign in with their own CLI
    report.profiles.needsKey = j.accounts.names.map(acct).filter((n) => {
      const p = Object.hasOwn(cfg.profiles, n) ? cfg.profiles[n] : null;
      return p && (p.backend || p.provider === 'gemini') && ['absent', 'reentry'].includes(keyState({ name: n, ...p }));
    });
    if (!cfg.pool.order.length && j.accounts.order.length) cfg.pool.order = [...new Set(j.accounts.order.map(acct))].filter((n) => Object.hasOwn(cfg.profiles, n));
    step('config', () => saveConfig(cfg, env));
  }

  /** What is here may still name the folder the project had before; the pack never does. A chat may also have been taken in before without its folders moved. */
  const renamed = only ? textRemapper(normalizeMap(foldersBefore(movesOf(hub), resolve(only)))) : null;
  const fold = folder(textRemapper(pairs), renamed);
  const foldOwn = folder(renamed); // a session of an agent for another folder is another one
  const aside = (n, rel) => { moveFile(file(n), join(conflicts, ...rel)); report.conflictsDir = conflicts; };
  const asides = (() => { try { return readdirSync(join(hub, '_conflicts')).filter((d) => d.startsWith('import-')); } catch { return []; } })();
  /** Was this very file put aside by an import before? */
  const parked = (n, rel) => asides.some((d) => { const f = join(hub, '_conflicts', d, ...rel); return fileSize(f) === fileSize(file(n)) && sameContent(f, file(n)); });

  /** One file, by what is there now. `relate`: how a longer copy of the same history is known. */
  const settle = (k, n, rel, depth, relate = null) => {
    const had = was.get(k)?.how;
    if (!existsSync(file(n))) { if (had === 'aside') report.conflictsDir = conflicts; return had ?? 'same'; } // done before it was cut off
    const dest = place(rel, depth);
    if (!dest) return 'skipped';
    for (let tries = 0; ; tries += 1) {
      const seen = version(dest); // before it is read: whatever is written there from here on is seen when the pack's file is put there
      let how = 'aside';
      if (seen === null || (had === 'added' && fileSize(dest) === 0)) how = 'added'; // empty: the place this import had taken for it when it was cut off (makeFile)
      else if (fileSize(dest) === fileSize(file(n)) && sameContent(dest, file(n))) how = 'same';
      else { const r = relate?.(dest, file(n)); if (r?.endB) how = 'same'; else if (r?.endA) how = 'updated'; }
      if (how === 'aside' && parked(n, rel)) return 'parked';
      if (how === 'same') return had ?? how;
      note(k, { how });
      try {
        const put = step(k, () => (how === 'aside' ? (aside(n, rel), true) : moveFile(file(n), dest, { still: () => version(dest) === seen, fresh: seen === null })));
        if (put) return how;
        if (tries < 5) continue; // it was written meanwhile: decided anew, by what is there now
      } catch (error) {
        if (['ENAMETOOLONG', 'EINVAL', 'ENOTDIR', 'EISDIR'].includes(error.code)) return 'skipped'; // no such name on this computer
        if (how !== 'updated' || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
      }
      note(k, { how: 'aside' }); // a program has it open, or keeps writing it: what it writes there is not to be lost
      aside(n, rel);
      return 'aside';
    }
  };
  const tell = (part, how) => { if (how === 'skipped') report.skipped += 1; else report[part][how === 'aside' ? 'keptAside' : how === 'parked' ? 'same' : how] += 1; };

  // ---- what the agents recorded: before the chats that go on from it
  for (const m of j.markers) {
    const dest = place(m.rel, 2);
    if (dest && !existsSync(dest)) step('marker', () => { ensureDir(dirname(dest)); writeFileSync(dest, m.text, { flag: 'wx' }); });
  }
  const fresh = new Set(); // sessions that hold here what they hold in the pack
  for (const [i, x] of j.sessions.entries()) {
    const how = settle(`session ${x.n}`, x.n, x.rel, 2, x.rel.at(-1).endsWith('.jsonl') ? (a, b) => relation(a, b, foldOwn) : x.rel[0] === 'gemini' ? (a, b) => geminiRelation(a, b, foldOwn) : null);
    tell('native', how);
    if (x.sid && ['added', 'updated', 'same'].includes(how)) fresh.add(x.sid);
    if (i % 50 === 49) await tick();
  }
  // Codex index files are hard-linked to the account: append the lines this machine lacks
  for (const x of j.lines) {
    const dest = join(hub, 'codex', x.rel);
    ensureDir(dirname(dest));
    const have = new Set(linesOf(dest));
    const add = [...linesOf(file(x.n))].filter((l) => !have.has(l));
    if (add.length) step(`lines ${x.rel}`, () => { appendFileSync(dest, `${endsLine(dest) ? '' : '\n'}${add.join('\n')}\n`, { flush: true }); report.native.merged += add.length; });
  }

  // ---- chats
  const chatFile = (id, ext) => join(hub, 'chats', `${id}.${ext}`);
  const inUse = (chat) => Boolean(chat.turnAt || chat.pendingTurn || isUnsaved(cfg, chat.id) || isBeside(cfg, chat.id) || busy(chat.id));
  const twins = listChats(cfg).filter((c) => c.twin?.of);
  const became = new Map();
  ensureDir(join(hub, 'chats'));
  /** Which chat the pack's is here, and what that one lacks. */
  const decide = (c, meta) => {
    const lines = c.lines && file(c.lines);
    const compare = (id) => relation(chatFile(id, 'jsonl'), lines, fold);
    const there = existsSync(chatFile(c.id, 'json'));
    const local = there ? readJsonOr(chatFile(c.id, 'json')) : null;
    const r = compare(c.id);
    // an empty history without a chat's data holds nothing: the place an import took and did not get to fill (makeFile)
    if (!there && (fileSize(chatFile(c.id, 'jsonl')) <= 0 || (r.endA && r.endB))) return { how: 'added', to: c.id };
    if (local && r.endB) return { how: 'same', to: c.id };
    if (local && r.endA && time(local.createdAt) === time(meta.createdAt) && !inUse(local)) return { how: 'updated', to: c.id, from: r.fromB, updatedAt: local.updatedAt };
    for (const t of twins.filter((x) => x.twin.of === c.id && existsSync(chatFile(x.id, 'json')))) {
      const s = compare(t.id);
      if (s.endB) return { how: 'same', to: t.id };
      if (s.endA && !inUse(t)) return { how: 'updated', to: t.id, from: s.fromB, updatedAt: readJsonOr(chatFile(t.id, 'json'))?.updatedAt };
    }
    // its id comes from what it holds: the same pack never makes a second one
    const sum = createHash('sha256');
    for (const l of linesOf(lines)) sum.update(fold(l)).update('\n');
    const content = sum.digest('hex');
    for (let i = 0; ; i += 1) {
      const id = createHash('sha256').update(`${c.id}\n${i}\n${content}`).digest('hex').slice(0, 8);
      if (existsSync(chatFile(id, 'json'))) continue;
      if (fileSize(chatFile(id, 'jsonl')) > 0) { const s = compare(id); if (!s.endA || !s.endB) continue; } // an empty one: as above
      return { how: 'both', to: id, common: local ? r.common : 0 };
    }
  };
  const writeLines = (c, to, from, base) => {
    const dest = chatFile(to, 'jsonl');
    if (!c.lines) return true;
    const own = to === c.id ? (s) => s : (s) => s.replace(new RegExp(`(attachments(?:\\\\\\\\|\\\\|/)+)${c.id}(?=[\\\\/])`, 'g'), `$1${to}`);
    const tmp = join(stage, `${to}.new`);
    const before = version(dest);
    if (base && before) copyFileSync(dest, tmp); else writeFileSync(tmp, '');
    const fd = openSync(tmp, 'a');
    try {
      let some = fstatSync(fd).size && !endsLine(tmp) ? '\n' : '';
      let i = 0;
      for (const l of linesOf(file(c.lines))) {
        if ((i += 1) <= from) continue;
        some += `${own(l)}\n`;
        if (some.length > MB) { writeSync(fd, some); some = ''; }
      }
      if (some) writeSync(fd, some);
      fsyncSync(fd);
    } finally { closeSync(fd); }
    // looked at in the very step that puts it there, as late as can be: whoever wrote there meanwhile is seen, and it is decided anew
    return step(`chat ${c.id} said`, () => {
      if (before !== null) return renameOver(tmp, dest, { still: () => version(dest) === before }); // looked at again before every attempt
      return makeFile(tmp, dest);
    });
  };
  const settleChat = (c) => {
    const k = `chat ${c.id}`;
    const meta = readJson(file(c.meta));
    bringIn(cfg, c.id); // what is beside its history belongs before what the pack adds
    if (became.has(meta.branchOf?.id)) meta.branchOf.id = became.get(meta.branchOf.id);
    for (let tries = 0; ; tries += 1) {
      const prior = was.get(k);
      const d = decide(c, meta);
      // the pack's messages were added, but not yet told in the chat's own data
      const half = d.how === 'same' && prior?.how === 'updated' && prior.to === d.to && readJsonOr(chatFile(d.to, 'json'))?.updatedAt === prior.updatedAt;
      if (d.how !== 'same') note(k, d, true);
      const { to } = d;
      // what was said goes first, in every case: nothing else of the chat is put there, and nothing is told as done, while that is not in
      const wrote = d.how === 'updated' ? writeLines(c, to, d.from, true) : d.how === 'added' || d.how === 'both' ? writeLines(c, to, 0, false) : true;
      if (!wrote) { if (tries < 5) continue; throw err(`Chat ${to} đang được một chương trình khác ghi`); }
      for (const f of c.files) tell('attachments', settle(`file ${f.n}`, f.n, ['attachments', to, ...f.rel], 1));
      if (Object.keys(c.links).length) addLinks(place(['attachments', to, '.links.json'], 1), c.links, (job) => step(`${k} links`, job));
      if (d.how === 'updated' || half) step(`${k} data`, () => writeJsonAtomic(chatFile(to, 'json'), wentOn(readJson(chatFile(to, 'json')), meta, fresh), { copy: true }));
      if (d.how === 'added' || d.how === 'both') {
        const chat = d.how === 'added' ? meta : {
          ...meta, id: to, title: meta.title ? `${meta.title} (2)` : null, twin: { of: c.id }, // a session of its agent goes with yours: this one starts anew, and is told what was said
          vendors: {}, native: {}, ownSessions: [], imported: null, ...(d.common ? { branchOf: { id: c.id, upto: d.common } } : {}) };
        if (d.how === 'both') { delete chat.context; twins.push(chat); }
        step(`${k} data`, () => writeJsonAtomic(chatFile(to, 'json'), chat, { copy: true }));
      }
      became.set(c.id, to);
      const how = d.how === 'same' ? prior?.how ?? 'same' : d.how;
      report.chats[how] += 1;
      if (how === 'both') report.twins.push({ id: to, of: c.id, title: meta.title ?? null });
      return;
    }
  };
  for (const c of j.chats) { settleChat(c); await tick(); }
  for (const f of j.loose) tell('attachments', settle(`file ${f.n}`, f.n, ['attachments', ...f.rel], 1));
  // to the chat the pack's became here. One that differs from what is there goes aside, like any other file (none in a journal of 2.1.5)
  for (const d of j.doubts ?? []) tell('doubts', settle(`doubt ${d.n}`, d.n, ['chat-left', 'doubt', `${became.get(d.id) ?? d.id}${d.rel.slice(d.id.length)}`], 1));
  for (const t of j.trash) {
    const k = `trash ${t.n}`;
    const dest = place(['trash', 'chats', t.rel], 2);
    if (!dest || (existsSync(file(t.n)) && existsSync(dest))) { if (dest) report.trash.same += 1; continue; }
    if (existsSync(file(t.n))) { note(k, { how: 'added' }); step(k, () => moveFile(file(t.n), dest)); }
    if (t.rel.endsWith('.json')) report.trash.added += 1;
  }

  // ---- the projects, and that this pack was taken in
  if (j.projects) {
    const before = was.get('projects');
    const r = mergeProjects(cfg, readJson(file(j.projects)), pairs, acct);
    if (!before) note('projects', r.told);
    step('projects', () => writeJsonAtomic(join(hub, 'projects.json'), r.meta));
    const { added, merged } = before ?? r.told;
    report.projects = { added, merged };
  }
  if (j.taken && !j.incomplete) step('taken', () => markPack(cfg, j.taken.folder, j.taken.at));
  step('finish', () => renameOver(join(stage, JOURNAL), join(stage, 'finished.json'))); // from here on there is nothing left to do
  rmSync(stage, { recursive: true, force: true, maxRetries: 3 });
  return report;
}

const version = (f) => { const s = statSync(f, { bigint: true, throwIfNoEntry: false }); return s ? `${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}` : null; };

function endsLine(f) {
  const size = fileSize(f);
  if (size <= 0) return true;
  const fd = openSync(f, 'r');
  try { const b = Buffer.alloc(1); readSync(fd, b, 0, 1, size - 1); return b[0] === 10; } finally { closeSync(fd); }
}

/** Files of this computer that a chat names by their path; what it has here stays. */
function addLinks(dest, links, step) {
  if (!dest) return;
  const have = readJsonOr(dest, {}) ?? {};
  if (Object.keys(links).every((k) => Object.hasOwn(have, k))) return;
  step(() => writeJsonAtomic(dest, { ...links, ...have }));
}

/**
 * The data of a chat that was gone on with elsewhere: yours, with the sessions that go with what was added. An agent whose
 * session here lacks the new messages keeps the count it had: it is told them with your next message.
 */
function wentOn(mine, theirs, fresh) {
  const later = [time(mine.updatedAt), theirs.updatedAt].filter(Boolean).sort().at(-1);
  const inFresh = (list) => (list ?? []).filter((id) => fresh.has(id));
  return {
    ...mine, title: mine.title ?? theirs.title ?? null, updatedAt: later,
    vendors: { ...mine.vendors, ...Object.fromEntries(Object.entries(theirs.vendors).filter(([, v]) => fresh.has(v.id))) },
    native: { ...mine.native, ...Object.fromEntries(Object.entries(theirs.native).filter(([id]) => fresh.has(id))) },
    ownSessions: [...new Set([...(mine.ownSessions ?? []), ...inFresh(theirs.ownSessions)])],
  };
}

/** The packs this computer made or took in: not offered again. */
export function markPack(cfg, folder, at) {
  const meta = readMeta(cfg);
  const key = normCwd(folder);
  meta.groups[key] = { ...(meta.groups[key] ?? {}), pack: at };
  writeJsonAtomic(join(cfg.hub, 'projects.json'), meta, { copy: true });
}

/* ---------------- the whole of it ---------------- */

/** One at a time, over all ACVX on this data; also for what else moves history around. */
export const aloneWithHistory = (cfg, job, wait = 2000) => aloneIn(join(cfg.hub, 'locks', 'history.lock'), job, { wait, text: 'Một ACVX khác đang nhập hoặc chuyển lịch sử. Chờ xong rồi thử lại.' });

const left = (cfg) => { try { return readdirSync(stageRoot(cfg)).filter((n) => /^\d{8}T\d+Z-[0-9a-f]{8}$/.test(n)).sort(); } catch { return []; } };

/** Did an import end halfway? */
export const importsLeft = (cfg) => left(cfg).some((n) => existsSync(join(stageRoot(cfg), n, JOURNAL)));

async function goOn(cfg, options) {
  const reports = [];
  for (const n of left(cfg)) {
    const stage = join(stageRoot(cfg), n);
    if (existsSync(join(stage, JOURNAL))) reports.push(await finish(cfg, stage, options));
    else rmSync(stage, { recursive: true, force: true, maxRetries: 3 }); // it had not begun, or it was over
  }
  return reports;
}

async function finish(cfg, stage, options) {
  try { return await commit(cfg, stage, options); } catch (error) {
    throw Object.assign(err(`Nhập chưa xong: ${error.message}. Dữ liệu cũ còn nguyên. ACVX sẽ làm tiếp phần còn lại khi mở lại hoặc khi bạn nhập lần nữa.`), { code: error.code, cause: error });
  }
}

/** What an import that was cut off still had to do. The report of the last one, null when there was none. */
export const recoverImports = (cfg, options = {}) => aloneWithHistory(cfg, async () => (await goOn(cfg, options)).at(-1) ?? null);

/**
 * Import a pack into this machine.
 *   map: [{from, to}] folder roots to move; native: also import the Claude/Codex history in it.
 *   only: a folder of this machine; the pack lay in it (project-pack.mjs) and may be anybody's. Nothing outside that
 *     project is touched, no account is made, and a chat brings what was said and with which agent: not what an agent
 *     may do, and nothing that would start by itself (schedules, a turn to go on with).
 *   taken: { folder, at }: once it is all in, the project is marked with it.
 *   busy(id): is this chat at work now? It is not added to then.
 * Returns a report of what was added / updated / skipped / kept aside.
 */
export async function importPack(cfg, file, { map = [], native = true, only = null, taken = null, env = process.env, onProgress = () => {}, busy, at, limits = LIMITS[only ? 'project' : 'yours'], free = () => freeOn(cfg.hub) } = {}) {
  const manifest = await inspectPack(file);
  return aloneWithHistory(cfg, async () => {
    if (movingNow(cfg.hub)) throw err('Một dự án đang đổi thư mục chưa xong. Mở lại ACVX để làm tiếp phần đó, rồi hãy nhập.');
    await goOn(cfg, { env, busy, at });
    const pairs = normalizeMap(map);
    const remap = textRemapper(pairs);
    const stage = join(stageRoot(cfg), `${new Date().toISOString().replace(/[-:.]/g, '')}-${randomBytes(4).toString('hex')}`);
    ensureDir(stage);
    try {
      const got = await readIn(stage, manifest, { remap, only, native, limits, free, onProgress });
      const j = await plan(cfg, stage, manifest, got, { pairs, only, native, taken });
      // the histories of the chats are written once more, next to those that are here
      const need = j.chats.reduce((s, c) => s + (c.lines ? fileSize(fileIn(stage, c.lines)) : 0) + Math.max(0, fileSize(join(cfg.hub, 'chats', `${c.id}.jsonl`))), 0);
      if (free() < need + SPARE) throw err(`Không đủ chỗ trống trên ổ đĩa để nhập: cần ${mb(need + SPARE)}, còn ${mb(free())}`);
      at?.('journal <');
      writeJsonAtomic(join(stage, JOURNAL), j);
      at?.('journal >');
    } catch (error) {
      rmSync(stage, { recursive: true, force: true, maxRetries: 3 });
      throw error;
    }
    return finish(cfg, stage, { env, busy, at });
  });
}

function freeOn(dir) {
  try { const s = statfsSync(dir); return Number(s.bavail) * Number(s.bsize); } catch { return Infinity; } // not told there: it is written until it no longer can
}

/** The moves of project folders a projects.json tells of, with the paths of this machine. */
const movesIn = (raw, pairs) => (Array.isArray(raw?.moved) ? raw.moved : [])
  .filter((m) => typeof m?.from === 'string' && typeof m.to === 'string' && Date.parse(m.at) <= Date.now())
  .map((m) => ({ from: remapPath(m.from, pairs), to: remapPath(m.to, pairs), at: m.at, brought: true }))
  .filter((m) => normCwd(m.from) !== normCwd(m.to) && !existsSync(m.from)); // a folder that is here is a project of its own

/** The projects as they would be with those of the pack: { meta, told: { added, merged } }. Nothing is written. */
function mergeProjects(cfg, incoming, pairs, acct) {
  const told = { added: 0, merged: 0 };
  const raw = incoming ?? {};
  const inc = raw.groups || raw.order || raw.hidden || raw.folders
    ? { groups: raw.groups ?? {}, order: raw.order ?? [], hidden: { groups: raw.hidden?.groups ?? [], sessions: raw.hidden?.sessions ?? [] } }
    : { groups: raw, order: [], hidden: { groups: [], sessions: [] } };
  const key = (k) => normCwd(remapPath(k, pairs));
  const meta = readMeta(cfg);
  for (const [k, g] of Object.entries(inc.groups)) {
    const nk = key(k);
    if (!nk || !g || typeof g !== 'object') continue;
    const next = { ...g };
    if (next.cwd) next.cwd = remapPath(next.cwd, pairs);
    if (Array.isArray(next.accounts?.use)) next.accounts = { ...next.accounts, use: [...new Set(next.accounts.use.map(acct))].filter((n) => cfg.profiles[n]) };
    if (next.accounts && !next.accounts.use?.length) delete next.accounts;
    delete next.permission; // what agents may do here is picked on this machine, not brought in by a pack
    if (next.check) next.check = { ...next.check, auto: false }; // nor what ACVX runs here by itself
    if (!meta.groups[nk]) { meta.groups[nk] = next; told.added += 1; } else {
      // this machine's own choices win; fill in only what it has not set
      meta.groups[nk] = { ...next, ...meta.groups[nk] };
      told.merged += 1;
    }
  }
  // projects that had another folder before, over there: their older sessions name that one (applyMoves)
  const moves = movesIn(raw, pairs).filter((m) => !meta.moved?.some((x) => x.at === m.at));
  if (moves.length) meta.moved = [...(meta.moved ?? []), ...moves].sort((a, b) => a.at.localeCompare(b.at));
  const order = (Array.isArray(inc.order) ? inc.order : []).map(key).filter(Boolean);
  if (order.length) meta.order = [...new Set([...meta.order, ...order])];
  meta.hidden.groups = [...new Set([...meta.hidden.groups, ...inc.hidden.groups.map(key).filter(Boolean)])];
  meta.hidden.sessions = [...new Set([...meta.hidden.sessions, ...inc.hidden.sessions.map(String)])];
  // the tree of nhóm: folders this machine does not have yet are added; its own ones win
  const incFolders = raw.folders && typeof raw.folders === 'object' && !Array.isArray(raw.folders) ? raw.folders : {};
  for (const [id, f] of Object.entries(incFolders)) {
    if (!f || typeof f !== 'object' || meta.folders[id]) continue;
    meta.folders[id] = { name: String(f.name ?? '').slice(0, 80) || id, parent: f.parent ? String(f.parent) : null };
  }
  for (const f of Object.values(meta.folders)) if (f.parent && !meta.folders[f.parent]) f.parent = null;
  meta.folderOrder = [...new Set([...meta.folderOrder, ...(Array.isArray(raw.folderOrder) ? raw.folderOrder : []), ...Object.keys(meta.folders)])].filter((id) => meta.folders[id]);
  for (const g of Object.values(meta.groups)) if (g?.folder && !meta.folders[g.folder]) delete g.folder;
  return { meta, told };
}
