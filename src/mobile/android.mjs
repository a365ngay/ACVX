/*
 * The Android emulators already on this computer (AVDs, made in Android Studio): find them, open one, join
 * one that runs, close it. They hold your apps and sign-ins, so ACVX never makes, wipes or kills one. One it
 * opens shows no window of its own: its screen is in ACVX.
 */
import { execFile, spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { ensureDir } from '../fsx.mjs';
import { acmHome } from '../paths.mjs';
import { killTree } from '../spawnx.mjs';

const EXE = process.platform === 'win32' ? '.exe' : '';
const OPEN_MS = 300_000; // a slow computer, an Android that was never started before
const OFF_MS = 40_000; // Android needs some 6 s to switch off
const IDLE_S = 1800; // one ACVX opened closes itself when nothing uses it, even if ACVX is gone

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (...p) => readFileSync(join(...p), 'utf8');
const ini = (s) => Object.fromEntries([...s.matchAll(/^[ \t]*([^#;=\s][^=\r\n]*?)[ \t]*=[ \t]*(.*?)[ \t]*\r?$/gm)].map((m) => [m[1], m[2]]));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

/** The Android SDK: your setting (acm config set android.sdk), the usual variables, or where Android Studio puts it. */
export function findSdk(cfg, env = process.env) {
  const usual = process.platform === 'win32' ? env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Android', 'Sdk')
    : join(homedir(), ...(process.platform === 'darwin' ? ['Library', 'Android', 'sdk'] : ['Android', 'Sdk']));
  return [cfg?.android?.sdk, env.ANDROID_HOME, env.ANDROID_SDK_ROOT, usual].filter(Boolean)
    .find((d) => existsSync(join(d, 'emulator', `emulator${EXE}`)) && existsSync(join(d, 'platform-tools', `adb${EXE}`))) ?? null;
}

/** The folder the emulators are in, looked for in the emulator's own order. */
export function avdHome(env = process.env) {
  return [env.ANDROID_AVD_HOME, env.ANDROID_USER_HOME && join(env.ANDROID_USER_HOME, 'avd'), join(homedir(), '.android', 'avd')]
    .filter(Boolean).find((d) => existsSync(d)) ?? null;
}

/** The emulators on this computer, id -> { id, avd, name, dir, api, gpu }. Files only: nothing is started. */
export function listMobiles(env = process.env) {
  const home = avdHome(env);
  const out = {};
  for (const f of home ? readdirSync(home).filter((n) => n.endsWith('.ini')).sort() : []) {
    try {
      const avd = f.slice(0, -4);
      const at = ini(text(home, f));
      const dir = [at.path, at['path.rel'] && join(home, '..', at['path.rel'])].find((d) => d && existsSync(join(d, 'config.ini')));
      const c = ini(text(dir, 'config.ini'));
      const api = Number(/android-(\d+)/.exec(`${c['image.sysdir.1']} ${at.target}`)?.[1]) || null;
      out[`avd:${avd}`] = { id: `avd:${avd}`, avd, name: (c['avd.ini.displayname'] || avd).replaceAll('_', ' '), dir, api, gpu: c['hw.gpu.mode'] || null };
    } catch { /* its folder is gone: it cannot be opened */ }
  }
  return out;
}

/**
 * Whether that process is this emulator. Its number stays in the lock after it closed, and the system gives it to
 * another program some day. On Windows an emulator keeps a file to itself while it runs, elsewhere its command line tells.
 */
function isIts(pid, { avd, dir }) {
  if (process.platform === 'win32') {
    try { closeSync(openSync(join(dir, 'multiinstance.lock'))); return false; } catch (e) { return e.code === 'EBUSY'; }
  }
  const line = process.platform === 'linux' ? text('/proc', String(pid), 'cmdline')
    : spawnSync('/bin/ps', ['-ww', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8', timeout: 5000 }).stdout ?? '';
  return line.includes('qemu-system') && line.split(/[\0\s]+/).some((w) => w === avd || w === `@${avd}`);
}

/** The process that has it open, by the lock the emulator keeps beside its disk; null when it is closed. */
export function pidOf(m) {
  for (const p of [['hardware-qemu.ini.lock', 'pid'], ['hardware-qemu.ini.lock']]) {
    try { const pid = parseInt(text(m.dir, ...p), 10); if (pid > 0 && alive(pid) && isIts(pid, m)) return pid; } catch { /* the other system's way, or never opened */ }
  }
  return null;
}

/** What a running one wrote about its control port, if it has that port. */
function noteOf(pid, { avd }, env) {
  const base = process.platform === 'win32' ? env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Temp')
    : process.platform === 'darwin' ? join(homedir(), 'Library', 'Caches', 'TemporaryItems') : env.XDG_RUNTIME_DIR;
  for (const f of [`pid_${pid}.ini`, `pid_${pid}_info.ini`]) {
    try {
      const note = ini(text(base, 'avd', 'running', f));
      if ((note['avd.name'] ?? avd).toLowerCase() === avd.toLowerCase()) return note; // not one that another emulator left
    } catch { /* the other name, or none */ }
  }
  return {};
}

/** `proc`: how programs are started (tests give their own). */
export function createAndroid({ cfg, env = process.env, proc = { execFile, spawn } }) {
  const opening = new Map(); // id -> the start under way (the pane and a turn may ask at once)
  const closing = new Map(); // id -> the end under way
  const started = new Map(); // id -> { m, child }: those this ACVX started and that did not end yet
  let quitting = false; // ACVX quits: nothing is opened any more

  const sdk = () => {
    const d = findSdk(cfg(), env);
    if (!d) throw new Error('Không thấy Android SDK trên máy. Cài Android Studio, hoặc chỉ chỗ: acm config set android.sdk "C:\\...\\Sdk"');
    return d;
  };
  const adbPath = () => join(sdk(), 'platform-tools', `adb${EXE}`);
  const adb = (args, { timeout = 15_000, encoding = 'utf8', signal } = {}) => new Promise((ok, fail) => {
    proc.execFile(adbPath(), args, { timeout, encoding, signal, windowsHide: true, maxBuffer: 64 << 20 }, (e, out, err) => {
      if (!e) return ok(out);
      fail(signal?.aborted ? signal.reason : new Error(e.killed ? 'the emulator does not answer' : String(err || e.message).trim().slice(0, 300)));
    });
  });

  /**
   * { pid, serial, api, ours } of a running one, null when it is closed. `serial` is null while it is starting;
   * `ours`: ACVX opened it (this one or an ACVX before it), so it has no window.
   */
  async function running(m) {
    const pid = pidOf(m);
    if (!pid) return null;
    const note = noteOf(pid, m, env);
    const api = note['grpc.port'] && note['grpc.token'] ? { port: Number(note['grpc.port']), token: note['grpc.token'] } : null;
    const ours = Boolean(api) && new RegExp(`-idle-grpc-timeout\\W+${IDLE_S}\\b`).test(note.cmdline ?? '');
    if (note['port.serial']) return { pid, serial: `emulator-${note['port.serial']}`, api, ours };
    // opened elsewhere without that port: ask each running emulator which one it is
    const plain = (p) => p.replace(/[\\/]+/g, '/').toLowerCase();
    for (const [, serial] of (await adb(['devices'])).matchAll(/^(emulator-\d+)\s/gm)) {
      const at = await adb(['-s', serial, 'emu', 'avd', 'path'], { timeout: 4000 }).catch(() => '');
      if (plain(at).includes(plain(m.dir))) return { pid, serial, api: null, ours: false };
    }
    return { pid, serial: null, api: null, ours: false };
  }

  /** true once Android is up, false while it starts, null when nothing answers. */
  const booted = (serial) => adb(['-s', serial, 'shell', 'getprop sys.boot_completed'], { timeout: 5000 }).then((s) => s.trim() === '1', () => null);
  const freePort = () => new Promise((ok, fail) => {
    const s = createServer().on('error', fail).listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
  });
  const logFile = (m) => join(ensureDir(join(acmHome(env), 'android')), `${m.avd}.log`);

  /**
   * Start it in the background; resolves when Android is up. Always a fresh start, as when a phone is switched off
   * and on: apps, sign-ins and files are on its disk. A saved state would be quicker but is never loaded: Android
   * hung after one start in six, and a state older than the disk puts your data back to that time.
   */
  async function start(m) {
    const args = ['-avd', m.avd, '-no-window', ...(m.gpu && m.gpu !== 'auto' ? ['-gpu', m.gpu] : []), '-no-boot-anim', '-no-metrics', '-no-snapshot-load',
      '-grpc', String(await freePort()), '-grpc-use-token', '-idle-grpc-timeout', String(IDLE_S)];
    if (quitting) throw new Error('máy ảo vừa tắt');
    const log = openSync(logFile(m), 'w');
    const dir = sdk();
    const child = proc.spawn(join(dir, 'emulator', `emulator${EXE}`), args, {
      env: { ...env, ANDROID_HOME: dir, ANDROID_SDK_ROOT: dir }, detached: true, windowsHide: true, stdio: ['ignore', log, log],
    });
    let ended = false;
    const over = () => { ended = true; if (started.get(m.id)?.child === child) started.delete(m.id); };
    child.on('error', over).on('exit', over).unref();
    started.set(m.id, { m, child });
    closeSync(log);
    return ready(m, () => ended && whyNot(m));
  }

  /** Waits until Android is up. `why`: says why it closed, once it has. */
  async function ready(m, why) {
    for (const until = Date.now() + OPEN_MS; ; await sleep(500)) {
      const run = await running(m).catch(() => null);
      const up = run?.serial ? await booted(run.serial) : null;
      if (up) return run;
      if (!pidOf(m) && why()) throw new Error(why());
      if (Date.now() < until) continue;
      if (run?.ours && up === null) await end(m, run.pid); // it hangs, and there is no window to close it with
      throw new Error(`chưa sẵn sàng sau ${OPEN_MS / 60_000} phút`);
    }
  }

  /** The emulator's own last complaint. */
  function whyNot(m) {
    const lines = text(logFile(m)).replace(/\x1b\[[0-9;]*m/g, '').split(/\r?\n/);
    const bad = lines.filter((l) => /^\s*(FATAL|ERROR|PANIC)\b/.test(l)).at(-1) ?? lines.filter((l) => l.trim()).at(-1);
    return bad ? bad.replace(/^\s*(FATAL|ERROR|PANIC)\s*[|:]?\s*/, '').trim().slice(0, 300) : 'máy ảo tắt ngay khi vừa mở';
  }

  /** Join it, or open it. `signal`: stop waiting (one that is starting goes on, the next one joins it). */
  async function open(m, { signal, onStart } = {}) {
    if (!opening.has(m.id) && !closing.has(m.id)) {
      const run = await running(m);
      if (run?.serial && await booted(run.serial) && !closing.has(m.id)) return { ...run, already: true };
    }
    let job = opening.get(m.id);
    if (!job) {
      job = (async () => {
        await closing.get(m.id)?.catch(() => {}); // it goes off first
        return pidOf(m) ? { ...await ready(m, () => 'máy ảo vừa tắt'), already: true } : start(m); // you may have opened it a moment ago
      })();
      opening.set(m.id, job);
      job.catch(() => {}).finally(() => opening.delete(m.id));
    }
    onStart?.();
    if (!signal) return job;
    signal.throwIfAborted();
    let stop;
    const stopped = new Promise((_, fail) => { stop = () => fail(signal.reason); signal.addEventListener('abort', stop, { once: true }); });
    try { return await Promise.race([job, stopped]); } finally { signal.removeEventListener('abort', stop); }
  }

  const say = (serial, ...how) => adb(['-s', serial, ...how], { timeout: 5000 }).catch(() => {});
  const switchOff = (serial) => say(serial, 'shell', 'nohup svc power shutdown >/dev/null 2>&1 &');
  /** true once that process is gone. */
  async function gone(m, pid, ms) {
    for (const until = Date.now() + ms; pidOf(m) === pid; await sleep(200)) if (Date.now() > until) return false;
    return true;
  }
  /** Only if that process still is this emulator. */
  async function end(m, pid) {
    if (pidOf(m) !== pid) return;
    try { process.kill(pid, 'SIGKILL'); } catch { /* gone, or not yours to end */ }
    await gone(m, pid, 5000);
  }

  /**
   * Switch Android off, as with the phone's own button: every app writes what it has, and the emulator then ends by
   * itself and keeps no saved state, so in Android Studio too it starts fresh. An Android that cannot do that is
   * closed as its window would close it, and one that hangs is ended.
   */
  async function off(m) {
    const starting = opening.has(m.id); // asked for before this; one asked for after it waits until it is off
    const run = await running(m);
    if (!run) return;
    if (!run.serial || starting) throw new Error('máy ảo đang khởi động, đợi nó lên rồi tắt');
    await switchOff(run.serial);
    if (await gone(m, run.pid, OFF_MS)) return;
    await say(run.serial, 'shell', 'sync');
    await say(run.serial, 'emu', 'kill');
    if (!await gone(m, run.pid, OFF_MS)) await end(m, run.pid);
  }
  function close(m) {
    if (!closing.has(m.id)) closing.set(m.id, off(m).finally(() => closing.delete(m.id)));
    return closing.get(m.id);
  }

  /**
   * ACVX quits: those it started have no window, so they go too, and `more` (started by an ACVX before this one).
   * They are told to switch off and not waited for. One that is still starting cannot do that yet: it is ended.
   */
  async function quit(more = []) {
    quitting = true;
    await Promise.all([...new Map([...more.map((m) => [m.id, { m }]), ...started]).values()].map(async ({ m, child }) => {
      if (closing.has(m.id)) return; // on its way already
      const run = await running(m).catch(() => null);
      if (run?.serial && await booted(run.serial)) { await switchOff(run.serial); return; }
      if (!child) return;
      await new Promise((r) => {
        const late = setTimeout(r, 5000);
        child.once('exit', () => { clearTimeout(late); r(); });
        killTree(child); // its own process, whatever the lock says by now
      });
    }));
  }

  return { adb, adbPath, booted, close, closing: (id) => closing.has(id), open, opening: (id) => opening.has(id), quit, running };
}
