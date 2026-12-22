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
import { accessSync, closeSync, constants, existsSync, openSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';

import { findNpm } from './cli-install.mjs';
import { readJson, writeJsonAtomic } from './fsx.mjs';
import { acmHome, defaultProviderHome } from './paths.mjs';
import { signalTree } from './proc-tree.mjs';
import { PROVIDERS, provider } from './providers.mjs';
import { forgetBins, resolveBin } from './spawnx.mjs';

const isWin = process.platform === 'win32';
const HOUR = 3_600_000;
const CHECK_EVERY = 6 * HOUR;
const VERSION = /^\d+\.\d+\.\d+$/;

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
    const version = readJson(join(dir, 'package.json'), null)?.version;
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

const writable = (dir) => { try { accessSync(dir, constants.W_OK); return true; } catch { return false; } };

/** Run a program to its end: { code, out }. Never rejects; code null when it did not start or took too long. */
function run(command, args, { env, timeout }) {
  return new Promise((done) => {
    const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: !isWin });
    let out = '';
    const keep = (d) => { out = (out + d).slice(-8000); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    let late = false;
    const timer = setTimeout(() => { late = true; signalTree(child.pid); }, timeout);
    child.on('error', (e) => { clearTimeout(timer); done({ code: null, out: e.message }); });
    child.on('close', (code) => { clearTimeout(timer); done({ code: late ? null : code, out: late ? 'quá thời gian' : out }); });
  });
}

/** npm on this computer: `npm(['view', …])`. Its own node goes first on PATH: a package's install step needs one. */
export function npmRunner(env = process.env) {
  return async (args, timeout) => {
    const npm = findNpm(env);
    if (!npm) return { code: null, out: 'không tìm thấy npm' };
    const path = [dirname(npm.command), env.PATH ?? env.Path ?? ''].join(delimiter);
    const clean = Object.fromEntries(Object.entries(env).filter(([k]) => k.toLowerCase() !== 'path'));
    return run(npm.command, [...npm.prefix, ...args], { env: { ...clean, PATH: path }, timeout });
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

  const binOf = (id) => cfg()?.providers?.[id]?.bin || PROVIDERS[id].bin;
  const copyOf = (id) => npmCopy(id, binOf(id), env);
  // the channel you gave Claude Code counts here too
  const tagOf = (id) => (id === 'claude' && readJson(join(defaultProviderHome('claude', env), 'settings.json'), null)?.autoUpdatesChannel === 'stable' ? 'stable' : 'latest');

  const works = async (id, version) => {
    forgetBins();
    try {
      const { command, prefix } = resolveBin(binOf(id), env);
      const r = await run(command, [...prefix, '--version'], { env, timeout: 60_000 });
      return r.code === 0 && r.out.includes(version);
    } catch { return false; }
  };

  const put = (id, prefix, version) => npm(['install', '-g', '--prefix', prefix, '--no-audit', '--no-fund', `${PROVIDERS[id].npmPackage}@${version}`], 10 * 60_000);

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
    writeJsonAtomic(marker, { id, prefix: copy.prefix, from: copy.version });
    const r = await put(id, copy.prefix, to);
    if (r.code === 0 && await works(id, to)) over(null);
    else {
      const back = await put(id, copy.prefix, copy.version);
      over(back.code === 0 && await works(id, copy.version) ? 'bản mới không chạy được, đã trả lại bản cũ' : 'không cài lại được bản cũ, hãy cài bằng npm');
    }
    rmSync(marker, { force: true });
  }

  const start = (id, work) => {
    seen.get(id).copy = copyOf(id); // its folder is being written: this is what the page shows meanwhile
    const done = work().catch((e) => { const s = seen.get(id); s.wanted = false; s.last = { at: Date.now(), error: e.message }; })
      .finally(() => { forgetBins(); current = null; });
    current = { id, done };
    return done;
  };

  /** Start the next update there is, if nothing is running. Returns its promise, or null. */
  function tick() {
    if (current || busy()) return null;
    for (const id of ids) {
      const s = seen.get(id);
      const copy = s.latest && (s.wanted || (auto() && s.failed !== s.latest)) ? copyOf(id) : null;
      if (!copy || Date.now() < s.notBefore) continue;
      if (!newer(s.latest, copy.version) || !writable(copy.dir)) { s.wanted = false; continue; }
      return start(id, () => update(id, s.latest));
    }
    return null;
  }

  return {
    check, tick,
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
    /** ACVX ended while one was being replaced: put back what was there unless the command runs. */
    recover() {
      const left = readJson(marker, null);
      if (!left || !seen.has(left.id) || !VERSION.test(left.from ?? '') || typeof left.prefix !== 'string') return null;
      return start(left.id, async () => {
        if (!await works(left.id, '')) await put(left.id, left.prefix, left.from);
        rmSync(marker, { force: true });
      });
    },
    list: () => ids.flatMap((id) => {
      const s = seen.get(id);
      const copy = current?.id === id ? s.copy : copyOf(id);
      let installed = Boolean(copy);
      if (!copy) try { resolveBin(binOf(id), env); installed = true; } catch { /* not here */ }
      if (!installed) return [];
      return [{
        id, label: PROVIDERS[id].label, version: copy?.version ?? null, npm: Boolean(copy), locked: Boolean(copy) && !writable(copy.dir),
        newer: copy && newer(s.latest, copy.version) ? s.latest : null, checked: Boolean(s.latest),
        state: current?.id === id ? 'updating' : s.wanted ? 'waiting' : null, last: s.last,
      }];
    }),
  };
}
