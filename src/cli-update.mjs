/*
 * Keep the agents' own programs (Claude Code, Codex, Gemini CLI) current. They update themselves only when
 * someone opens them in a terminal; ACVX runs them without one, so the copy it uses would stay as old as the
 * day it was installed, and newer models ask for a newer program.
 *
 * Only a copy npm installed is touched, in the place ACVX runs it from, and only while no turn runs: Windows
 * does not replace a program in use, and nobody wants half of one. What was there comes back if the new one
 * does not start. winget, pnpm, Homebrew and the vendors' own installers keep their copies themselves.
 */
import { spawn } from 'node:child_process';
import { closeSync, existsSync, openSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';

import { findNpm, writable } from './cli-install.mjs';
import { readJson, writeJsonAtomic } from './fsx.mjs';
import { acmHome, defaultProviderHome } from './paths.mjs';
import { stopTree } from './proc-tree.mjs';
import { PROVIDERS, provider } from './providers.mjs';
import { forgetBins, resolveBin } from './spawnx.mjs';

const isWin = process.platform === 'win32';
const HOUR = 3_600_000;
const CHECK_EVERY = 6 * HOUR;
const VERSION = /^\d+\.\d+\.\d+$/;
const INSTALL_MS = 10 * 60_000;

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

function stop(child) {
  if (!isWin) stopTree(child.pid).catch(() => {});
  else spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).on('error', () => child.kill());
}

/** Run a program to its end: { code, out }. Never rejects; code null when it did not start or took too long. */
export function run(command, args, { env, timeout, started = () => {} }) {
  return new Promise((done) => {
    const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: !isWin });
    let out = '';
    const keep = (d) => { out = (out + d).slice(-8000); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      stop(child);
      setTimeout(() => done({ code: null, out: 'quá thời gian' }), 10_000).unref(); // also when something keeps its output open
    }, timeout);
    if (child.pid) started(child.pid);
    child.on('error', (e) => { clearTimeout(timer); done({ code: null, out: e.message }); });
    child.on('close', (code) => { clearTimeout(timer); done({ code: late ? null : code, out: late ? 'quá thời gian' : out }); });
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

/**
 * The updates of one ACVX. `busy()`: a turn or a sign-in is on. `release()`: end the idle agents kept for the
 * next message, which hold their program. `auto()`: update without being asked.
 */
export function createCliUpdates({ cfg, env = process.env, busy, release = () => {}, auto = () => false, npm = npmRunner(env), wait = (ms) => new Promise((r) => { setTimeout(r, ms); }) }) {
  const ids = Object.keys(PROVIDERS).filter((id) => PROVIDERS[id].npmPackage);
  const seen = new Map(ids.map((id) => [id, { latest: null, at: 0, wanted: false, failed: null, last: null, notBefore: 0 }]));
  const marker = join(acmHome(env), 'cli-update.json'); // there only while one is being replaced
  let current = null; // { id, done }
  let checking = null;
  let owed = 0; // when to look again at a program that was left broken; 0: there is none
  let closed = false;

  const binOf = (id) => cfg()?.providers?.[id]?.bin || PROVIDERS[id].bin;
  const copyOf = (id) => npmCopy(id, binOf(id), env);
  // the channel you gave Claude Code counts here too
  const tagOf = (id) => (id === 'claude' && read(join(defaultProviderHome('claude', env), 'settings.json'))?.autoUpdatesChannel === 'stable' ? 'stable' : 'latest');

  /** Does its command answer with this version (null: with any)? Its word counts, not its exit: Linux and macOS run an empty file as a script that succeeds. */
  const works = async (id, version) => {
    forgetBins();
    try {
      const { command, prefix } = resolveBin(binOf(id), env);
      const r = await run(command, [...prefix, '--version'], { env, timeout: 60_000 });
      return r.code === 0 && (version ? r.out.includes(version) : /\d+\.\d+\.\d+/.test(r.out));
    } catch { return false; }
  };

  /** Install that version; `from`: the one to go back to. The marker says who is at it, for an ACVX that starts meanwhile. */
  const put = (id, prefix, version, from) => {
    const mark = (pid) => writeJsonAtomic(marker, { id, prefix, from, at: Date.now(), owner: process.pid, npm: pid });
    mark(null);
    return npm(['install', '-g', '--prefix', prefix, '--no-audit', '--no-fund', `${PROVIDERS[id].npmPackage}@${version}`], INSTALL_MS, (pid) => { try { mark(pid); } catch { /* the first one is there */ } });
  };
  const settled = () => { rmSync(marker, { force: true }); owed = 0; };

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

  async function update(id, to) {
    const s = seen.get(id);
    const copy = copyOf(id);
    const over = (error) => { s.wanted = false; if (error) s.failed = to; s.last = { from: copy.version, to, at: Date.now(), ...(error ? { error } : {}) }; };
    release();
    for (let i = 0; inUse(copy.dir); i += 1) {
      // a terminal or an editor has it open: messages must not wait for that, so it is tried again later
      if (i === 10) {
        s.notBefore = Date.now() + 10 * 60_000;
        s.last = { from: copy.version, to, at: Date.now(), error: 'đang được một cửa sổ khác dùng' };
        return;
      }
      await wait(500);
    }
    const r = await put(id, copy.prefix, to, copy.version);
    if (r.code === 0 && await works(id, to)) { over(null); return settled(); }
    if (r.code !== 0 && await works(id, copy.version)) { // no network, or npm put things back itself: nothing is broken, and later it may do
      over('không cài được bản mới, bản cũ vẫn dùng được');
      s.failed = null;
      s.notBefore = Date.now() + HOUR;
      return settled();
    }
    await put(id, copy.prefix, copy.version, copy.version);
    if (await works(id, copy.version)) { over('bản mới không chạy được, đã trả lại bản cũ'); return settled(); }
    over('không cài lại được bản cũ, hãy cài bằng npm');
    owed = Date.now() + 10 * 60_000; // the marker stays: tried again then, and when ACVX starts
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
   * ACVX ended while one was being replaced: put back what was there unless the command runs. Another ACVX on the
   * same data may be the one at it, or its npm may still be going: then only once they are done.
   */
  function recover() {
    const left = read(marker);
    owed = 0;
    if (!left || !seen.has(left.id) || !VERSION.test(left.from ?? '') || typeof left.prefix !== 'string') return null;
    const fresh = () => Date.now() - (left.at ?? 0) < 2 * INSTALL_MS + 5 * 60_000;
    if (left.owner && left.owner !== process.pid && fresh() && alive(left.owner)) { owed = Date.now() + 60_000; return null; }
    return start(left.id, async () => {
      while (left.npm && fresh() && alive(left.npm)) await wait(1000);
      if (!await works(left.id, null)) await put(left.id, left.prefix, left.from, left.from);
      if (await works(left.id, null)) return settled();
      seen.get(left.id).last = { from: left.from, to: left.from, at: Date.now(), error: 'không cài lại được bản cũ, hãy cài bằng npm' };
      owed = Date.now() + 10 * 60_000;
    });
  }

  return {
    check, tick, recover,
    /** ACVX is quitting: nothing more is started. */
    close() { closed = true; },
    /** The update going on, as a promise a new turn waits for; null when there is none. */
    working: () => (current ? { id: current.id, label: PROVIDERS[current.id].label, done: current.done } : null),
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
