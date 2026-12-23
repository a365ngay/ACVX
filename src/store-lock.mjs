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
 * there any more. If that cannot be told, only what adds to the store may go on, never what clears it.
 */
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { ensureDir, writeJsonAtomic } from './fsx.mjs';

const BUSY = 5; // SQLITE_BUSY
const POLL_MS = 60;
const WANTED_MS = 5000; // a request to make way counts for as long as somebody keeps asking
const ORPHAN_MS = 2000; // a git that works on without its ACVX may finish in this time
const UNDO_MS = 30_000;
const LIST_MS = 20_000;

/** Beside the stores: the same file by whatever path the data folder is reached. */
const lockFile = (gitDir) => join(ensureDir(join(dirname(gitDir), 'locks')), `${basename(gitDir).toLowerCase()}.lock`);

export const isBusy = (e) => e?.code === 'STORE_BUSY';
const busy = (text = 'Kho hoàn tác đang được một ACVX khác dùng') => Object.assign(new Error(text), { code: 'STORE_BUSY' });

/** The lock (a connection that holds it), null when another has it. Throws when locks do not work in that folder. */
function take(file) {
  const db = new DatabaseSync(file);
  try { db.exec('BEGIN EXCLUSIVE'); return db; } catch (e) {
    db.close();
    if ((e.errcode & 0xff) === BUSY) return null;
    throw e;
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
  const until = Date.now() + wait;
  let db;
  while (!(db = take(file))) {
    if (Date.now() >= until) throw busy(text);
    await sleep(POLL_MS);
  }
  try { return await job(); } finally { db.close(); }
}

/** The gits at work in this store, by their command line: [pid]. null: the system would not tell. */
export async function gitsIn(gitDir) {
  const mine = (line) => line.replaceAll('\\', '/').toLowerCase().includes(`--git-dir=${gitDir.replaceAll('\\', '/').toLowerCase()}`);
  if (process.platform === 'linux') {
    try {
      return readdirSync('/proc').filter((n) => /^\d+$/.test(n)).filter((n) => {
        try { const args = readFileSync(`/proc/${n}/cmdline`, 'utf8').split('\0'); return /(^|\/)git$/.test(args[0]) && mine(args.join(' ')); } catch { return false; }
      }).map(Number);
    } catch { return null; }
  }
  const [file, args] = process.platform === 'win32'
    ? [join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command',
      "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process -Filter \"Name='git.exe'\" -Property ProcessId,CommandLine -ErrorAction Stop | ForEach-Object { '{0} git {1}' -f $_.ProcessId, $_.CommandLine }; 'end'"]]
    : ['/bin/sh', ['-c', '/bin/ps -A -ww -o pid=,command= && echo end']];
  const text = await new Promise((ok) => { execFile(file, args, { windowsHide: true, timeout: LIST_MS, maxBuffer: 16e6 }, (e, out) => ok(e ? null : out)); });
  if (!text || !/(^|\n)end\s*$/.test(text)) return null;
  return [...text.matchAll(/^\s*(\d+)\s+(\S+)(.*)$/gm)].filter((m) => /(^|\/)git$/.test(m[2]) && mine(m[3])).map((m) => Number(m[1]));
}

/**
 * The one who held this lock before died at it. `clears`: the caller will remove things from the store, so it must be
 * sure; for one who only adds and reads, it is enough that nothing removes them meanwhile.
 * 'unknown': no note says who it was. It may be an ACVX up to 2.0.0, which takes no lock, still alive and in the
 * middle of an undo: its git is waited for, never ended, and what it holds is not cleared away unless it is old.
 */
async function afterDead(gitDir, left, clears, list, signal) {
  const files = left.what === 'undo' || left.what === 'unknown'; // its git may be writing your files
  const until = Date.now() + (files ? UNDO_MS : ORPHAN_MS);
  for (;;) {
    if (signal?.aborted) throw new Error('đã dừng');
    const at = await list(gitDir);
    if (at === null) {
      // it cannot be told. What a snapshot's git still does only adds; a tidying's may remove, so that waits for long
      if (!clears && (!['tidy', 'unknown'].includes(left.what) || Date.now() - left.at > 2 * 3_600_000)) return;
      throw busy('Chưa rõ tiến trình git của lần trước đã dừng chưa, nên chưa dùng kho hoàn tác này');
    }
    if (!at.length) return;
    if (Date.now() > until) {
      // an undo's git writes your files: it is left to finish them, never ended
      if (clears || files) throw busy('Tiến trình git của lần trước còn chạy trong kho hoàn tác này');
      // ACVX's own (it names this very store, and its ACVX is dead): the store loses nothing when it is ended
      for (const pid of at) try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ }
    }
    await sleep(200);
  }
}

/**
 * Runs `job({ left })` as the only one in this store, over all processes.
 * `what`: 'snapshot', 'undo', 'tidy', 'move'. `wait`: how long to wait for another (ms); `clears`: it removes things.
 * `yields`: called once when another process wants the store (a turn is about to start there).
 * `doubt()`: since when the store looks as if somebody is, or ended, halfway in it without a note of that (a power
 * cut, an older ACVX); 0 when it does not.
 * `left`: the one before died at it: what it left half done may be cleared away.
 * Rejects with isBusy() when the store cannot be had, and with any other error when locks do not work there:
 * `unlocked` then lets one who only adds go on without, as ACVX did before it had them.
 */
export async function inStore(gitDir, what, job, { wait = 0, clears = false, signal = null, yields = null, unlocked = false, doubt = () => 0, list = gitsIn } = {}) {
  const file = lockFile(gitDir);
  const note = `${file}.json`;
  const want = `${file}.want`;
  const id = randomUUID();
  const until = Date.now() + wait;
  let db = null;
  let asked = false;
  try {
    for (;;) {
      if (signal?.aborted) throw new Error('đã dừng');
      try { db = take(file); } catch (e) { if (unlocked) return await job({ left: false, alone: false }); throw e; }
      if (db) break;
      if (Date.now() >= until) throw busy();
      try { if (asked) utimesSync(want, new Date(), new Date()); else writeFileSync(want, id); asked = true; } catch { /* then it waits its turn */ }
      await sleep(POLL_MS * (0.5 + Math.random()));
    }
  } finally {
    // several may be asking: only its own request is taken back
    if (asked) try { if (readFileSync(want, 'utf8') === id) rmSync(want, { force: true }); } catch { /* another's now */ }
  }
  let watch = null;
  let mine = false; // the note there is this one's: the one of somebody who died stays until what they left is dealt with
  try {
    let left = null;
    if (existsSync(note)) {
      try { left = JSON.parse(readFileSync(note, 'utf8')); } catch { left = { what: 'tidy', at: statSync(note, { throwIfNoEntry: false })?.mtimeMs ?? Date.now() }; }
    } else { const at = doubt(); if (at) left = { what: 'unknown', at }; }
    if (left) await afterDead(gitDir, left, clears, list, signal);
    mine = true;
    writeJsonAtomic(note, { id, pid: process.pid, what, at: Date.now() }, { flush: false });
    if (yields) {
      watch = setInterval(() => {
        const st = statSync(want, { throwIfNoEntry: false });
        if (st && Date.now() - st.mtimeMs < WANTED_MS) { clearInterval(watch); yields(); }
      }, 100);
      watch.unref();
    }
    const out = await job({ left: Boolean(left), alone: true });
    rmSync(note, { force: true });
    return out;
  } catch (e) {
    // over, though not well: every git of it has ended before it rejects, except one that would not end (`running`)
    if (mine && !isBusy(e) && !e.running) try { rmSync(note, { force: true }); } catch { /* the next one looks for itself */ }
    throw e;
  } finally {
    clearInterval(watch);
    db.close();
  }
}
