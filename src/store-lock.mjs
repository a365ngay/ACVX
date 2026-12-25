/*
 * One ACVX at a time in a store of undo points (checkpoint.mjs), whichever process it is: two backends on the same
 * data, the terminal's and the app's, one that is ending while the next one starts.
 *
 * The lock is one the system holds for a process (SQLite's, on an empty file beside the stores, not in them): it is
 * let go by whoever took it, or by the system once that process is dead. So nothing here ever takes a lock over, and
 * none is left behind, however long it is held and however its holder ended.
 *
 * What a dead holder can leave is its git, still at work without it. The note next to the lock says that somebody
 * was at it; when it is found with the lock free, that one died, and the store is used again only once no git works
 * there any more. If that cannot be told, only what adds to the store may go on, never what clears it, and what that
 * git holds stays held. Nobody is ever ended here: which program a number is for cannot be proven.
 */
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { accessSync, closeSync, constants, existsSync, openSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { uptime } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { ensureDir, sameFile, writeJsonAtomic } from './fsx.mjs';

const BUSY = 5; // SQLITE_BUSY
// Every wait here goes by performance.now(): the computer's clock can be set back meanwhile, and aloneSync holds up the whole program.
const POLL_MS = 60;
const WANTED_MS = 5000; // a request to make way counts for as long as somebody keeps asking
const ORPHAN_MS = 30_000; // a git that works on without its ACVX may finish in this time
const LIST_MS = 20_000;

/** Beside the stores: the same file by whatever path the data folder is reached. */
const lockFile = (gitDir) => join(ensureDir(join(dirname(gitDir), 'locks')), `${basename(gitDir).toLowerCase()}.lock`);

export const isBusy = (e) => e?.code === 'STORE_BUSY';
const busy = (text = 'Kho hoàn tác đang được một ACVX khác dùng') => Object.assign(new Error(text), { code: 'STORE_BUSY' });

/** Why there is no lock to be had, told apart from 'another has it': { code: 'STORE_LOCK', why }. */
function noLock(file, e) {
  const sql = e.errcode ?? 0;
  const denied = (x) => ['EACCES', 'EPERM', 'EROFS'].includes(x);
  let code = e.code;
  if ((sql & 0xff) === 14) try { canWrite(existsSync(file) ? file : dirname(file)); } catch (x) { code = x.code; } // SQLite only says that it cannot open it
  const why = denied(code) || [3, 8, 23].includes(sql & 0xff) ? 'denied'
    : ['ENOSPC', 'EDQUOT'].includes(code) || (sql & 0xff) === 13 ? 'full'
      : [15, 22].includes(sql & 0xff) || [2058, 2314, 3594, 3850].includes(sql) || ['ENOLCK', 'ENOTSUP', 'EOPNOTSUPP'].includes(code) ? 'unsupported' : 'io';
  const text = {
    denied: `ACVX không có quyền ghi tệp khoá ${file}`,
    full: 'Ổ đĩa chứa thư mục dữ liệu của ACVX đã đầy',
    unsupported: 'Ổ đĩa chứa thư mục dữ liệu của ACVX không hỗ trợ khoá tệp',
    io: `Không mở được tệp khoá ${file} (${denied(code) || !code || sql ? e.message : code})`,
  }[why];
  return Object.assign(new Error(text, { cause: e }), { code: 'STORE_LOCK', why });
}

/** Throws when it cannot be written. Elsewhere than on Windows a file is not opened for it: closing it would let go of the locks this process has on it. */
function canWrite(path) {
  if (process.platform === 'win32' && statSync(path).isFile()) closeSync(openSync(path, 'r+'));
  else accessSync(path, constants.W_OK);
}

/** The lock (a connection that holds it), null when another has it. Throws noLock() when locks do not work in that folder. */
function take(file) {
  let db = null;
  try {
    db = new DatabaseSync(file);
    canWrite(file); // SQLite takes a file it may only read for one nobody writes, and says 'exclusive' to everybody
    db.exec('BEGIN EXCLUSIVE');
    return db;
  } catch (e) {
    db?.close();
    if ((e.errcode & 0xff) === BUSY) return null;
    throw noLock(file, e);
  }
}

const sleep = (ms) => new Promise((ok) => { setTimeout(ok, ms); });

/** Does somebody hold this lock file right now? It is taken for a moment to see. */
export function isHeld(file) {
  if (!existsSync(file)) return false;
  try { const db = take(file); db?.close(); return !db; } catch { return false; } // locks do not work there: aloneIn says so
}

/** Runs `job` as the only one that holds this lock file, over all processes: for work that leaves no program of its own behind. Rejects with isBusy() after `wait` ms. */
export async function aloneIn(file, job, { wait = 0, text } = {}) {
  ensureDir(dirname(file));
  const until = performance.now() + wait;
  let db;
  while (!(db = take(file))) {
    if (performance.now() >= until) throw busy(text);
    await sleep(POLL_MS);
  }
  try { return await job(); } finally { db.close(); }
}

/**
 * The same for a short job that does not wait for anything itself, and holds up this program meanwhile. `job(held)`:
 * false when another still has the lock after `wait` ms, null when locks do not work there. It is run either way: who
 * calls decides what may be done without.
 */
export function aloneSync(file, job, { wait = 0 } = {}) {
  let db = null;
  let works = false;
  try {
    ensureDir(dirname(file));
    for (const until = performance.now() + wait; !(db = take(file)) && performance.now() < until;) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    works = true;
  } catch { /* no lock to be had there */ }
  try { return job(works ? Boolean(db) : null); } finally { db?.close(); }
}

/** Does this argument of a git name that very store? One of a store with a similar name, or of the same name elsewhere, does not. */
const names = (arg, gitDir) => basename(arg.replaceAll('\\', '/')).toLowerCase() === basename(gitDir).toLowerCase() && (arg === gitDir || sameFile(arg, gitDir));

/** The same for a whole command line, where a path is in quotes or ends at a blank (Windows, macOS). */
export function namesStore(line, gitDir) {
  const name = basename(gitDir).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...line.matchAll(new RegExp(`(?:^|[\\s"])--git-dir=(.*?[\\\\/]${name})(?=["\\s]|$)`, 'gi'))].some((m) => names(m[1], gitDir));
}

/** The gits at work in this store, by their command line: [pid]. null: the system would not tell. */
export async function gitsIn(gitDir) {
  if (process.platform === 'linux') {
    try {
      return readdirSync('/proc').filter((n) => /^\d+$/.test(n)).filter((n) => {
        try {
          const args = readFileSync(`/proc/${n}/cmdline`, 'utf8').split('\0');
          return /(^|\/)git$/.test(args[0]) && args.some((a) => a.startsWith('--git-dir=') && names(a.slice(10), gitDir));
        } catch { return false; }
      }).map(Number);
    } catch { return null; }
  }
  const [file, args] = process.platform === 'win32'
    ? [join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command',
      "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process -Filter \"Name='git.exe'\" -Property ProcessId,CommandLine -ErrorAction Stop | ForEach-Object { '{0} git {1}' -f $_.ProcessId, $_.CommandLine }; 'end'"]]
    : ['/bin/sh', ['-c', '/bin/ps -A -ww -o pid=,command= && echo end']];
  const text = await new Promise((ok) => { execFile(file, args, { windowsHide: true, timeout: LIST_MS, maxBuffer: 16e6 }, (e, out) => ok(e ? null : out)); });
  if (!text || !/(^|\n)end\s*$/.test(text)) return null;
  return [...text.matchAll(/^\s*(\d+)\s+(\S+)(.*)$/gm)].filter((m) => /(^|\/)git$/.test(m[2]) && namesStore(m[3], gitDir)).map((m) => Number(m[1]));
}

/**
 * The one who held this lock before died at it. `clears`: the caller will remove things from the store, so it must be
 * sure; for one who only adds and reads, it is enough that nothing removes them meanwhile. `locked`: git's own locks are there.
 * `what` 'unknown': no note says who it was. It may be an ACVX up to 2.0.0, which takes no lock, still alive.
 * Its git is waited for, never ended. True: it is over, so what it left half done may be cleared away; false: that
 * cannot be told, and the caller may go on beside it.
 */
async function afterDead(gitDir, left, clears, locked, list, signal) {
  const until = performance.now() + ORPHAN_MS;
  for (;;) {
    if (signal?.aborted) throw new Error('đã dừng');
    const at = await list(gitDir);
    if (at === null) {
      if (left.at + 60_000 < Date.now() - uptime() * 1000) return true; // the computer was started since: no program of then is there
      // what a snapshot's git still does only adds; a tidying's may remove, so that waits for long
      if (!clears && !locked && (left.what !== 'tidy' || Date.now() - left.at > 2 * 3_600_000)) return false;
      throw busy('Chưa rõ tiến trình git của lần trước đã dừng chưa, nên chưa dùng kho hoàn tác này. Khởi động lại máy rồi thử lại.');
    }
    if (!at.length) return true;
    if (performance.now() > until) throw busy('Tiến trình git của lần trước còn chạy trong kho hoàn tác này');
    await sleep(200);
  }
}

/**
 * Runs `job({ left })` as the only one in this store, over all processes.
 * `what`: 'snapshot', 'undo', 'tidy', 'move'. `wait`: how long to wait for another (ms); `clears`: it removes things.
 * `yields`: called once when another process wants the store (a turn is about to start there).
 * `doubt()`: since when the store looks as if somebody is, or ended, halfway in it without a note of that (a power
 * cut, an older ACVX); 0 when it does not.
 * `left`: the one before died at it, and nothing of it runs any more: what it left half done may be cleared away.
 * Rejects with isBusy() when the store cannot be had, and with the reason (noLock) when locks do not work there:
 * `unlocked` then lets one who only adds go on without (`alone` false), as ACVX did before it had them.
 */
export async function inStore(gitDir, what, job, { wait = 0, clears = false, signal = null, yields = null, unlocked = false, doubt = () => 0, list = gitsIn } = {}) {
  const file = lockFile(gitDir);
  const note = `${file}.json`;
  const want = `${file}.want`;
  const id = randomUUID();
  const until = performance.now() + wait;
  let db = null;
  let asked = false;
  try {
    for (;;) {
      if (signal?.aborted) throw new Error('đã dừng');
      try { db = take(file); } catch (e) { if (unlocked) return await job({ left: false, alone: false }); throw e; }
      if (db) break;
      if (performance.now() >= until) throw busy();
      try { if (asked) utimesSync(want, new Date(), new Date()); else writeFileSync(want, id); asked = true; } catch { /* then it waits its turn */ }
      await sleep(POLL_MS * (0.5 + Math.random()));
    }
  } finally {
    // several may be asking: only its own request is taken back
    if (asked) try { if (readFileSync(want, 'utf8') === id) rmSync(want, { force: true }); } catch { /* another's now */ }
  }
  let watch = null;
  let mine = false; // the note there is this one's: the one of somebody who died stays until what they left is dealt with
  let before = null; // somebody died here and may have left a git at work: the next one has to know too
  const done = () => { if (before) writeJsonAtomic(note, before, { flush: false }); else rmSync(note, { force: true }); };
  try {
    let left = null;
    const held = doubt();
    if (existsSync(note)) {
      try { left = JSON.parse(readFileSync(note, 'utf8')); } catch { left = { what: 'tidy', at: statSync(note, { throwIfNoEntry: false })?.mtimeMs ?? Date.now() }; }
    } else if (held) left = { what: 'unknown', at: held };
    const over = left ? await afterDead(gitDir, left, clears, held > 0, list, signal) : true;
    if (!over) before = left;
    mine = true;
    writeJsonAtomic(note, { id, pid: process.pid, what: before?.what === 'tidy' ? 'tidy' : what, at: Date.now() }, { flush: false });
    if (yields) {
      watch = setInterval(() => {
        const st = statSync(want, { throwIfNoEntry: false });
        if (st && Date.now() - st.mtimeMs < WANTED_MS) { clearInterval(watch); yields(); }
      }, 100);
      watch.unref();
    }
    const out = await job({ left: Boolean(left) && over, alone: true });
    done();
    return out;
  } catch (e) {
    // over, though not well: every git of it has ended before it rejects, except one that would not end (`running`)
    if (mine && !isBusy(e) && !e.running) try { done(); } catch { /* the next one looks for itself */ }
    throw e;
  } finally {
    clearInterval(watch);
    db.close();
  }
}
