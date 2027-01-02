/*
 * Keep the agents' own programs (Claude Code, Codex, Gemini CLI) current. They update themselves only when
 * someone opens them in a terminal; ACVX runs them without one, so the copy it uses would stay as old as the
 * day it was installed, and newer models ask for a newer program.
 *
 * Only a copy npm installed is touched, in the place ACVX runs it from, and only while no turn runs: Windows
 * does not replace a program in use, and nobody wants half of one. What was there comes back if the new one
 * does not start. winget, pnpm, Homebrew and the vendors' own installers keep their copies themselves.
 *
 * npm keeps what it installs for the whole user in one folder (its prefix), and two of them at work there spoil it.
 * So one ACVX at a time is at it, whatever data it runs on: ~/.acm/npm/<prefix>.lock, a lock the system lets go of
 * when that ACVX ends, however it ends. Beside it lies a note while something is being replaced: what, from which
 * version, by whom, with which npm. An ACVX that ends in the middle can leave its npm at work, or on Windows, where
 * npm ends with it, the install script npm had begun: whoever finds the note with the lock free waits for them first,
 * and then puts the program right. Only who wrote a note, or who has put right what it was about, takes it away.
 *
 * A program that is put there for the first time (cli-install.mjs) is at work in the same folder: it takes the same
 * lock and writes a note of the same kind, without a version to go back to. What is left of it is only waited for.
 *
 * Nothing is ended for its number alone: Windows gives the number of a program that ended to the next one within
 * seconds. The npm of a note is told by the moment it began, as the system said it while it was this ACVX's own child.
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, openSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';

import { findNpm, npmLock, npmLocks, writable } from './cli-install.mjs';
import { readJson, writeJsonAtomic } from './fsx.mjs';
import { acmHome, defaultProviderHome } from './paths.mjs';
import { hasArg, identify, processesBelow, stopTree } from './proc-tree.mjs';
import { PROVIDERS, provider } from './providers.mjs';
import { forgetBins, resolveBin } from './spawnx.mjs';
import { aloneIn, isBusy, isHeld } from './store-lock.mjs';

const isWin = process.platform === 'win32';
const HOUR = 3_600_000;
const CHECK_EVERY = 6 * HOUR;
const VERSION = /^\d+\.\d+\.\d+$/;
const INSTALL_MS = 10 * 60_000;
const GONE_MS = 10_000; // what was ended is gone in this time
const QUIET_MS = 5000; // nobody writes in a folder that stays the same this long

/** A file that may be cut short, or be written right now: then it says nothing. */
const read = (file) => { try { return readJson(file, null); } catch { return null; } };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

/** Is version a newer than b? Plain x.y.z only: a preview is never offered. */
export function newer(a, b) {
  if (!VERSION.test(a ?? '') || !VERSION.test(b ?? '')) return false;
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}

/** The versions in what a program writes about itself, each whole: '1.2.30' is not '1.2.3', and neither is '1.2.3-beta-1'. What follows a '+' says how it was built, not which one it is. */
export const versionsIn = (text) => [...(text ?? '').matchAll(/(?<![\d.])\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]*[0-9A-Za-z])?(?!\.?\d)/g)].map((m) => m[0]);

/** The npm copy a platform's command runs from, { dir, prefix, version }; null when something else installed it. */
export function npmCopy(id, bin, env = process.env) {
  const { npmPackage, bin: name } = provider(id);
  if (!npmPackage) return null;
  let found;
  try { found = resolveBin(bin || name, env); } catch { return null; }
  for (const file of [...found.prefix, found.command]) {
    let real = file;
    try { real = realpathSync(file); } catch { /* an app alias */ }
    const at = real.replaceAll('\\', '/').indexOf(`/node_modules/${npmPackage}/`);
    if (at < 0) continue;
    const modules = real.slice(0, at + '/node_modules'.length);
    const prefix = isWin ? dirname(modules) : dirname(dirname(modules));
    // a global copy has its command beside it; one inside some project is that project's business
    if (!existsSync(isWin ? join(prefix, `${name}.cmd`) : join(prefix, 'bin', name))) continue;
    const dir = join(modules, npmPackage);
    const version = read(join(dir, 'package.json'))?.version;
    if (version) return { dir, prefix, version };
  }
  return null;
}

/** Windows keeps the file of a running program locked: another window, editor or terminal may be using it. */
function inUse(dir) {
  if (!isWin) return false;
  for (const f of readdirSync(dir, { recursive: true })) {
    if (!/\.exe$/i.test(f)) continue;
    try { closeSync(openSync(join(dir, f), 'r+')); } catch (e) { if (e.code === 'EBUSY') return true; }
  }
  return false;
}

/**
 * Ends a program with what it started: the very ones that were there at the first look, each told by its number and the
 * moment it began. `ours`: it is this ACVX's own child and has not ended, so its number is its own even when the
 * processes cannot be listed. False: some of it is still there after a while, or whose that number is cannot be told.
 */
async function stop(pid, wait, { ours = () => false, who = identify } = {}) {
  const look = async (pids) => { try { return await who(pids); } catch { return null; } };
  const began = new Map();
  const first = await look([pid]);
  if (!first && !ours()) return false;
  if (first && !first.has(pid)) return true;
  if (first) began.set(pid, first.get(pid).start);
  let below = new Map();
  if (!isWin) await stopTree(pid).catch(() => {});
  else {
    below = await processesBelow(pid).catch(() => below); // taskkill finds only those whose parent is still there
    for (const [p, v] of below) began.set(p, v.start);
    await new Promise((ok) => { spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).on('error', ok).on('close', ok); });
  }
  for (const until = Date.now() + GONE_MS; ; await wait(200)) {
    const left = [pid, ...below.keys()].filter(alive);
    if (!left.length) return true;
    const now = await look(left);
    // a number that is another program's by now is left alone
    const same = new Set(now ? left.filter((p) => began.has(p) && now.get(p)?.start === began.get(p)) : []);
    if (ours()) same.add(pid);
    if (now && !same.size) return true;
    for (const p of same) try { process.kill(p, 'SIGKILL'); } catch { /* gone */ }
    if (Date.now() > until) return false;
  }
}
const sleep = (ms) => new Promise((ok) => { setTimeout(ok, ms); });

/** The moment a child of this ACVX began, as the system has it; null when that is not to be had. Read while it runs: then the number is surely its own. */
async function beganAt(pid, running, who) {
  try {
    const p = (await who([pid])).get(pid);
    return p && running() ? p.id : null;
  } catch { return null; }
}

/**
 * Run a program to its end: { code, out, said }. Never rejects; code null when it did not start or took too long.
 * said: what it wrote to its output, without its warnings. running: it took too long and could not be ended.
 * started(pid, running): it has begun; running() says whether it still is.
 */
export function run(command, args, { env, timeout, started = () => {} }) {
  return new Promise((done) => {
    const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: !isWin });
    const running = () => child.exitCode === null && child.signalCode === null;
    let [out, said] = ['', ''];
    const keep = (d) => { out = (out + d).slice(-8000); };
    child.stdout.on('data', (d) => { keep(d); said = (said + d).slice(0, 8000); });
    child.stderr.on('data', keep);
    let late = false;
    const timer = setTimeout(async () => {
      late = true; // over only when all of it is gone, not when it closes its output
      if (child.exitCode !== null) { // it has ended, and something it started keeps its output open: its number may be another's by now
        for (const pipe of [child.stdout, child.stderr]) pipe.destroy();
        return done({ code: child.exitCode, out, said });
      }
      const gone = await stop(child.pid, sleep, { ours: running }).catch(() => false);
      return done({ code: null, out: 'quá thời gian', said: '', ...(gone ? {} : { running: true }) });
    }, timeout);
    if (child.pid) started(child.pid, running);
    child.on('error', (e) => { clearTimeout(timer); if (!late) done({ code: null, out: e.message, said: '' }); });
    child.on('close', (code) => { clearTimeout(timer); if (!late) done({ code, out, said }); });
  });
}

/** npm on this computer: `npm(['view', …])`. Its own node goes first on PATH: a package's install step needs one. */
export function npmRunner(env = process.env) {
  return async (args, timeout, started) => {
    const npm = findNpm(env);
    if (!npm) return { code: null, out: 'không tìm thấy npm' };
    const path = [dirname(npm.command), env.PATH ?? env.Path ?? ''].join(delimiter);
    const clean = Object.fromEntries(Object.entries(env).filter(([k]) => k.toLowerCase() !== 'path'));
    return run(npm.command, [...npm.prefix, ...args], { env: { ...clean, PATH: path }, timeout, started });
  };
}

/* ---------------- what an ACVX that ended may have left at work ---------------- */

const markerOf = (env) => join(acmHome(env), 'cli-update.json'); // the note as versions up to 2.0.0 know it: one for all, on this data
const noteOf = (prefix) => npmLock(prefix).replace(/lock$/, 'json');
/** A program that is put there for the first time has a note of its own: it is not about the one that is being replaced there. */
const installNoteOf = (prefix, id) => npmLock(prefix).replace(/lock$/, `install-${id}.json`);
const fileOf = (note) => (note.install ? installNoteOf(note.prefix, note.id) : noteOf(note.prefix));
const same = (a, b) => npmLock(a) === npmLock(b);
const valid = (m) => m && PROVIDERS[m.id]?.npmPackage && (m.install === true || VERSION.test(m.from ?? '')) && typeof m.prefix === 'string';
const about = (m) => (m.install === true ? m.id : '');
/** What is being replaced or installed, or was when an ACVX ended: the notes beside the locks, and the one an older version left. */
function notesOf(env) {
  let names = [];
  try { names = readdirSync(npmLocks()).filter((n) => n.endsWith('.json')); } catch { /* none yet */ }
  const all = [...names.map((n) => read(join(npmLocks(), n))), read(markerOf(env))].filter(valid);
  return all.filter((m, i) => all.findIndex((x) => same(x.prefix, m.prefix) && about(x) === about(m)) === i);
}
/** That is over: the note goes, unless it is another's by now. */
function drop(note) {
  const file = fileOf(note);
  const there = read(file);
  if (there && there.token === note.token && same(there.prefix, note.prefix)) rmSync(file, { force: true });
}
/** Versions up to 2.0.0 take no lock: their note counts while the one who wrote it is there. */
const oldOwner = (m) => m.v !== 2 && m.owner && m.owner !== process.pid && Date.now() - (m.at ?? 0) < 2 * INSTALL_MS + 5 * 60_000 && alive(m.owner);

/** Is that process an npm that installs into the note's folder, by its command line? null: that cannot be read. */
function npmOf(p, note) {
  const [a, b] = [hasArg(p, 'install'), hasArg(p, note.prefix)];
  return a === null || b === null ? null : a && b;
}

/**
 * The npm of an ACVX that ended: is it gone? It is waited for as long as an install may take, then ended, and that only
 * when it is proven to be that npm: by the moment it began (note.npmStart), or, where that could not be read then, by its
 * command line together with the time. A time that is near enough proves nothing, and with no list of processes that
 * number may be anybody's: then it is left alone, and false says that nothing may be installed there yet.
 */
async function npmGone(note, ms, wait, who = identify) {
  const until = (note.at ?? 0) + ms;
  for (;;) {
    if (!note.npm || !alive(note.npm)) return true;
    if (note.npmStart || note.npmAt) {
      let p; // undefined: nobody can say which programs run
      try { p = (await who([note.npm])).get(note.npm) ?? null; } catch { /* not known */ }
      if (p === null) return true;
      // the system has given its number to another program since
      if (p && (note.npmStart ? p.id !== note.npmStart : Math.abs(p.at - note.npmAt) > 10_000)) return true;
      if (Date.now() > until) return p && (note.npmStart || npmOf(p, note) === true) ? stop(note.npm, wait, { who }) : false;
    } else if (Date.now() > until + ms) return true; // an older version's note, too old to be about this process
    await wait(1000);
  }
}

/**
 * The note of an ACVX that ended before it wrote down its npm. One may have begun all the same: the note is written
 * right before npm is started, and its number right after. Nobody can find that npm (there is no number, and a command
 * line alone is anybody's), so it is never ended. The folder is left alone for as long as an install may take, counted
 * from the note, and must have been quiet since. `left`: how long is still to wait, for who cannot wait here.
 */
const unwritten = (note) => note.v === 2 && !note.npm && !(note.owner === process.pid);
const unwrittenLeft = (note, ms) => (unwritten(note) ? Math.max(0, (note.at ?? 0) + ms - Date.now()) : 0);
async function unwrittenGone(note, ms, wait) {
  if (!unwritten(note)) return true;
  while (unwrittenLeft(note, ms) > 0) await wait(Math.min(1000, unwrittenLeft(note, ms)));
  return quiet(note, ms, wait);
}

/** Nobody writes in the program's folder any more: a script of an npm that is gone cannot be told by its number. */
async function quiet(note, ms, wait) {
  const at = join(note.prefix, ...(isWin ? [] : ['lib']), 'node_modules', PROVIDERS[note.id].npmPackage, '..'); // npm puts the new one beside it first
  const look = () => {
    const files = [];
    try { for (const f of readdirSync(at, { recursive: true })) { const st = statSync(join(at, f), { throwIfNoEntry: false }); files.push(`${f} ${st?.size} ${st?.mtimeMs}`); } } catch { /* it changes, or is not there */ }
    return files.join('\n');
  };
  let [seenAt, since] = [look(), Date.now()];
  for (const until = Date.now() + ms; Date.now() - since < QUIET_MS;) {
    if (Date.now() > until) return false;
    await wait(500);
    const now = look();
    if (now !== seenAt) [seenAt, since] = [now, Date.now()];
  }
  return true;
}

/**
 * For whoever installs into that folder in another way (cli-install.mjs), with its lock: is what an ACVX left at work
 * there over? The note stays: the next update looks whether the program is whole.
 */
export async function leftOver(prefix, env = process.env, { ms = INSTALL_MS, wait = sleep, who = identify } = {}) {
  for (const note of notesOf(env).filter((m) => same(m.prefix, prefix))) {
    if (oldOwner(note) || !await npmGone(note, ms, wait, who) || !await unwrittenGone(note, ms, wait) || (note.npm && !await quiet(note, ms, wait))) return false;
    if (note.install) drop(note); // nothing was there before it, so there is nothing to put back
  }
  return true;
}

/**
 * For cli-install.mjs, with the lock of that folder, right before its npm: the note of an install. An ACVX that ends in
 * the middle leaves it, and whoever comes next waits for that npm instead of starting one beside it.
 * started(pid, running): npm has begun. over(): npm has ended, however: nothing of it is at work any more.
 */
export function installing(id, prefix, { who = identify } = {}) {
  const note = { v: 2, install: true, token: randomUUID(), id, prefix, from: null, at: Date.now(), owner: process.pid, npm: null, npmAt: null, npmStart: null };
  const file = fileOf(note);
  let over = false;
  writeJsonAtomic(file, note);
  const save = () => { try { if (!over) writeJsonAtomic(file, note); } catch { /* the first one is there */ } };
  return {
    started(pid, running = () => false) {
      Object.assign(note, { npm: pid, npmAt: Date.now() });
      save();
      beganAt(pid, running, who).then((at) => { if (at) { note.npmStart = at; save(); } });
    },
    over() { over = true; drop(note); },
  };
}

/**
 * The updates of one ACVX. `busy()`: a turn or a sign-in is on. `release()`: end the idle agents kept for the
 * next message, which hold their program. `auto()`: update without being asked.
 */
export function createCliUpdates({ cfg, env = process.env, busy, release = () => {}, auto = () => false, npm = npmRunner(env), wait = sleep, installMs = INSTALL_MS, who = identify }) {
  const ids = Object.keys(PROVIDERS).filter((id) => PROVIDERS[id].npmPackage);
  const seen = new Map(ids.map((id) => [id, { latest: null, at: 0, wanted: false, failed: null, last: null, notBefore: 0 }]));
  const marker = markerOf(env);
  const notes = () => notesOf(env);
  let current = null; // { id, done }
  let checking = null;
  let owed = 0; // when to look again at a program that was left broken; 0: there is none
  let closed = false;

  const binOf = (id) => cfg()?.providers?.[id]?.bin || PROVIDERS[id].bin;
  const copyOf = (id) => npmCopy(id, binOf(id), env);
  // the channel you gave Claude Code counts here too
  const tagOf = (id) => (id === 'claude' && read(join(defaultProviderHome('claude', env), 'settings.json'))?.autoUpdatesChannel === 'stable' ? 'stable' : 'latest');

  /**
   * Is it whole: does its command run, and does it say the version npm put there (`version`: that one)? What it says
   * counts, not that it ends well: Linux and macOS run an empty file as a script that succeeds. A copy that something
   * else installed meanwhile only has to run.
   */
  const whole = async (id, version = null) => {
    forgetBins();
    let said = [];
    try {
      const { command, prefix } = resolveBin(binOf(id), env);
      const r = await run(command, [...prefix, '--version'], { env, timeout: 60_000 });
      if (r.code === 0) said = versionsIn(r.said);
    } catch { /* not there */ }
    const has = copyOf(id)?.version ?? null;
    return has === null ? version === null && said.length > 0 : said.includes(has) && (version === null || has === version);
  };

  const notesFor = (prefix) => notes().filter((m) => same(m.prefix, prefix));
  const write = (note) => {
    writeJsonAtomic(fileOf(note), note);
    if (note.install) return; // versions up to 2.0.0 know nothing of it
    const old = read(marker);
    if (!valid(old) || same(old.prefix, note.prefix)) writeJsonAtomic(marker, note); // else it is about another folder
  };
  /** That is over: its note goes, and no other. */
  const settled = (note) => {
    drop(note);
    const there = read(marker);
    if (!note.install && there && there.token === note.token && same(there.prefix, note.prefix)) rmSync(marker, { force: true });
    owed = 0;
  };

  /** Install that version. The note says who is at it, for an ACVX that starts meanwhile. Only with the lock of that folder. */
  const mark = (note, more) => { Object.assign(note, { v: 2, at: Date.now(), owner: process.pid, npm: null, npmAt: null, npmStart: null }, more); write(note); };
  const put = (note, version) => {
    mark(note);
    return npm(['install', '-g', '--prefix', note.prefix, '--no-audit', '--no-fund', `${PROVIDERS[note.id].npmPackage}@${version}`], installMs, (pid, running = () => false) => {
      try { mark(note, { npm: pid, npmAt: Date.now() }); } catch { /* the first one is there */ }
      // while it runs it is this ACVX's child: nothing is settled before it has ended
      beganAt(pid, running, who).then((at) => { if (at && note.npm === pid) { note.npmStart = at; try { write(note); } catch { /* the time is there */ } } });
    });
  };

  const later = (ms) => { owed = Date.now() + ms; };
  /** Somebody ended while they were at it: put the program right. True: it is, and the note is gone. Only with the lock. */
  async function repair(note) {
    const s = seen.get(note.id);
    const fail = (error, ms) => { s.last = { from: note.from, to: note.from, at: Date.now(), error }; later(ms); return false; };
    if (!await npmGone(note, installMs, wait, who)) return fail('npm của lần cập nhật trước chưa dừng, ACVX sẽ thử lại sau', 10 * 60_000);
    // ended between starting npm and writing its number down: it is looked at again once an install's time is over
    if (unwrittenLeft(note, installMs) > 0) return fail('npm của lần cập nhật trước chưa dừng, ACVX sẽ thử lại sau', unwrittenLeft(note, installMs) + 1000);
    if (unwritten(note) && !await quiet(note, installMs, wait)) return fail('npm của lần cập nhật trước chưa dừng, ACVX sẽ thử lại sau', 10 * 60_000);
    if (note.install) { // nothing was there before it: its npm is waited for, and that is all
      if (note.npm && !await quiet(note, installMs, wait)) return fail('npm của lần cập nhật trước chưa dừng, ACVX sẽ thử lại sau', 10 * 60_000);
      settled(note);
      return true;
    }
    note.token ??= randomUUID();
    let fine = await whole(note.id);
    if (!fine && note.npm) {
      if (!await quiet(note, installMs, wait)) return fail('npm của lần cập nhật trước chưa dừng, ACVX sẽ thử lại sau', 10 * 60_000);
      fine = await whole(note.id); // it may just have been finished
    }
    if (!fine) {
      const r = await put(note, note.from);
      if (r.running) return fail('npm của lần cập nhật trước chưa dừng, ACVX sẽ thử lại sau', 10 * 60_000);
      if (!await whole(note.id)) return fail('không cài lại được bản cũ, hãy cài bằng npm', 10 * 60_000);
    } else write(note); // so that it is ours to take away
    settled(note);
    return true;
  }

  /** Ask npm for the newest versions; `force` also when it was asked not long ago. */
  function check(force = false) {
    checking ??= Promise.all(ids.map(async (id) => {
      const s = seen.get(id);
      if (!copyOf(id) || Date.now() - s.at < (force ? 60_000 : CHECK_EVERY)) return;
      const r = await npm(['view', `${PROVIDERS[id].npmPackage}@${tagOf(id)}`, 'version'], 60_000);
      const latest = r.code === 0 ? r.out.trim().split('\n').at(-1).trim() : null;
      if (VERSION.test(latest ?? '')) Object.assign(s, { latest, at: Date.now() });
      else s.at = Date.now() - CHECK_EVERY + HOUR; // offline: again in an hour
    })).finally(() => { checking = null; });
    return checking;
  }

  const alone = (prefix, job) => aloneIn(npmLock(prefix), job, { wait: 300 });

  async function update(id, to) {
    const s = seen.get(id);
    try { await alone(copyOf(id).prefix, () => updateAlone(id, to)); } catch (e) {
      if (!isBusy(e)) throw e;
      s.notBefore = Date.now() + 30_000; // it may well be there once that one is done
    }
  }

  async function updateAlone(id, to) {
    const s = seen.get(id);
    // looked at again now that nobody else is at it
    let copy = copyOf(id);
    const left = notesFor(copy.prefix);
    for (const note of left) if (oldOwner(note) || !await repair(note)) { s.notBefore = Date.now() + 10 * 60_000; return; }
    if (left.length) copy = copyOf(id);
    const over = (error) => { s.wanted = false; if (error) s.failed = to; s.last = { from: copy.version, to, at: Date.now(), ...(error ? { error } : {}) }; };
    if (!newer(to, copy.version)) return over(null); // another ACVX has done it
    // the note first, then a look at the turns: one that begins now, in whichever ACVX, sees it and waits
    const note = { token: randomUUID(), id, prefix: copy.prefix, from: copy.version, to };
    mark(note);
    if (busy()) { s.notBefore = Date.now() + 60_000; return settled(note); }
    release();
    for (let i = 0; inUse(copy.dir); i += 1) {
      // a terminal or an editor has it open: messages must not wait for that, so it is tried again later
      if (i === 10) {
        s.notBefore = Date.now() + 10 * 60_000;
        s.last = { from: copy.version, to, at: Date.now(), error: 'đang được một cửa sổ khác dùng' };
        return settled(note);
      }
      await wait(500);
    }
    const stuck = () => { over('npm chưa dừng hẳn, ACVX sẽ thử lại sau'); s.failed = null; later(10 * 60_000); }; // nothing is installed over it; the note stays
    const r = await put(note, to);
    if (r.running) return stuck();
    if (r.code === 0 && await whole(id, to)) { over(null); return settled(note); }
    if (r.code !== 0 && await whole(id, copy.version)) { // no network, or npm put things back itself: nothing is broken, and later it may do
      over('không cài được bản mới, bản cũ vẫn dùng được');
      s.failed = null;
      s.notBefore = Date.now() + HOUR;
      return settled(note);
    }
    const back = await put(note, copy.version);
    if (back.running) return stuck();
    if (await whole(id, copy.version)) { over('bản mới không chạy được, đã trả lại bản cũ'); return settled(note); }
    over('không cài lại được bản cũ, hãy cài bằng npm');
    later(10 * 60_000); // the note stays: tried again then, and when ACVX starts
  }

  const start = (id, work) => {
    let copy = null;
    try { copy = copyOf(id); } catch { /* the settings cannot be read right now */ }
    seen.get(id).copy = copy; // its folder is being written: this is what the page shows meanwhile
    const done = work().catch((e) => { const s = seen.get(id); s.wanted = false; s.last = { at: Date.now(), error: e.message }; })
      .finally(() => { forgetBins(); current = null; });
    current = { id, done };
    return done;
  };

  /** Start the next update there is, if nothing is running. Returns its promise, or null. */
  function tick() {
    // it runs from a timer and at the end of every turn: what cannot be read now must not end either
    try { return next(); } catch { return null; }
  }
  function next() {
    if (closed || current || busy()) return null;
    if (owed && Date.now() >= owed) return recover();
    for (const id of ids) {
      const s = seen.get(id);
      const copy = s.latest && (s.wanted || (auto() && s.failed !== s.latest)) ? copyOf(id) : null;
      if (!copy || Date.now() < s.notBefore) continue;
      if (!newer(s.latest, copy.version) || !writable(dirname(copy.dir))) { s.wanted = false; continue; }
      return start(id, () => update(id, s.latest));
    }
    return null;
  }

  /**
   * ACVX ended while one was being replaced: put back what was there unless the program is whole. Another ACVX may be
   * the one at it, or the npm of one that ended may still be going: then only once they are done.
   */
  function recover() {
    owed = 0;
    const left = notes();
    if (!left.length) return null;
    const at = left.find((m) => !isHeld(npmLock(m.prefix)) && !oldOwner(m));
    if (!at) { later(60_000); return null; }
    return start(at.id, async () => {
      try {
        await alone(at.prefix, async () => {
          for (const note of notesFor(at.prefix)) if (!await repair(note)) return; // another may have done it while this one waited
          if (notes().length) later(1000);
        });
      } catch (e) { if (!isBusy(e)) throw e; later(60_000); }
    });
  }
  /** Another ACVX replaces one right now: messages wait for that as they do for this one's. */
  let theirs = null;
  function elsewhere() {
    if (theirs) return theirs;
    const at = notes().find((m) => m.v === 2 && !m.install && isHeld(npmLock(m.prefix))); // a program that is put there for the first time is in nobody's way
    if (!at) return null;
    const over = async () => { for (const until = Date.now() + 2 * installMs; isHeld(npmLock(at.prefix)) && Date.now() < until;) await wait(500); };
    theirs = { theirs: true, id: at.id, label: PROVIDERS[at.id].label, done: over().finally(() => { theirs = null; forgetBins(); }) };
    return theirs;
  }

  return {
    check, tick, recover,
    /** ACVX is quitting: nothing more is started. */
    close() { closed = true; },
    /** The update going on, as a promise a new turn waits for; null when there is none. `theirs`: another ACVX is at it. */
    working: () => (current ? { id: current.id, label: PROVIDERS[current.id].label, done: current.done } : elsewhere()),
    /** You asked for this one: at once, or as soon as nothing runs. */
    want(id) {
      const s = seen.get(id);
      if (!s) return false;
      s.wanted = true;
      s.failed = null;
      s.notBefore = 0;
      tick();
      return true;
    },
    list: () => ids.flatMap((id) => {
      const s = seen.get(id);
      const copy = current?.id === id ? s.copy : copyOf(id);
      let installed = Boolean(copy);
      if (!copy) try { resolveBin(binOf(id), env); installed = true; } catch { /* not here */ }
      if (!installed) return [];
      return [{
        id, label: PROVIDERS[id].label, version: copy?.version ?? null, npm: Boolean(copy), locked: Boolean(copy) && current?.id !== id && !writable(dirname(copy.dir)), // npm puts the new one beside it
        newer: copy && newer(s.latest, copy.version) ? s.latest : null, checked: Boolean(s.latest),
        state: current?.id === id ? 'updating' : s.wanted ? 'waiting' : null, last: s.last,
      }];
    }),
  };
}
