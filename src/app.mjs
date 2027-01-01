import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { findChrome } from './chrome.mjs';
import { loadConfig } from './config.mjs';
import { appLog, container } from './contain.mjs';
import { noteQuit } from './exit-record.mjs';
import { ensureDir } from './fsx.mjs';
import { makeIco } from './icon.mjs';
import { leave } from './leave.mjs';
import { ownBuildId } from './build-id.mjs';
import { acmHome } from './paths.mjs';
import { initAcm } from './profiles.mjs';
import { backendHolder, markSafe, safeMark, takeBackend } from './reopen.mjs';
import { startTray } from './tray.mjs';
import { startWebUi } from './web/server.mjs';

/*
 * "acm as a Windows app": no Electron. The local server runs hidden in the background and the UI
 * opens in an Edge/Chrome app window (own window, own taskbar entry, no tabs or address bar).
 * When the window has been closed for a while and no agent turn or login is running, the server
 * exits by itself. While it runs, an icon in the Windows notification area opens the window or quits
 * acm (see tray.mjs). A Desktop + Start Menu shortcut starts it through a tiny hidden VBScript.
 */

export const APP_PORT = 4317;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BIN = join(ROOT, 'bin', 'acm.mjs');

export async function isAcmRunning(port = APP_PORT) {
  return Boolean(await acmHealth(port));
}

/**
 * What the ACVX on this port reports ({ app, build, pid }), or null when none answers. A port nobody listens on
 * refuses at once: no answer in time is a busy computer, so that is asked once more with more time.
 */
export async function acmHealth(port = APP_PORT, waitMs = 800) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/healthz`, { signal: AbortSignal.timeout(waitMs) });
    const data = await res.json();
    return data?.app === 'acm' ? data : null;
  } catch (e) {
    return e?.name === 'TimeoutError' && waitMs < 4000 ? acmHealth(port, 4000) : null;
  }
}

const STOP_MS = 120_000; // more than the limits in stopAll (web/server.mjs) add up to

/*
 * The running backend leaves its API token in ~/.acm/app-control.json (same folder as the accounts'
 * credentials, so nothing new is exposed) so a newer ACVX started later can ask it to quit.
 */
const controlFile = (env) => join(acmHome(env), 'app-control.json');

function writeControl(env, info) {
  try { writeFileSync(join(ensureDir(acmHome(env)), 'app-control.json'), JSON.stringify(info), { mode: 0o600 }); } catch { /* no take-over, reuse still works */ }
}

function dropControl(env, pid = process.pid) {
  try {
    const info = JSON.parse(readFileSync(controlFile(env), 'utf8'));
    if (info?.pid === pid) rmSync(controlFile(env), { force: true });
  } catch { /* already gone */ }
}

/**
 * Replace a backend that runs older code: ask it to quit the way an update does (running turns are
 * saved and resumed by the new one), then wait for the port to free. false = keep using it (it runs
 * this code, refused because a login is in progress, or predates this mechanism).
 */
export async function replaceStale(port = APP_PORT, { env = process.env, log = () => {}, build = ownBuildId(), health, waitMs = 25_000, fetchImpl = fetch } = {}) {
  health ??= await acmHealth(port);
  if (!health || health.build === build) return false;
  let info = null;
  try { info = JSON.parse(readFileSync(controlFile(env), 'utf8')); } catch { /* an older backend: it wrote none */ }
  if (!info?.token || info.port !== port || (health.pid && info.pid !== health.pid)) {
    log(`acm app: backend on port ${port} runs older code but cannot be asked to quit; reusing it`);
    return false;
  }
  try {
    const res = await fetchImpl(`http://127.0.0.1:${port}/api/app/prepare-update`, {
      method: 'POST', headers: { 'x-acm-token': info.token }, signal: AbortSignal.timeout(5000),
    });
    if (!(await res.json())?.ok) {
      log('acm app: older backend is busy with a login; reusing it');
      return false;
    }
  } catch {
    waitMs = Math.min(waitMs, 5000); // it may have quit before its answer was out: see whether it goes
  }
  const end = performance.now() + waitMs;
  while (performance.now() < end) {
    if (!(await acmHealth(port))) {
      log(`acm app: replaced backend ${health.build ?? '?'} with ${build}`);
      return true;
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

function appBrowser(env = process.env) {
  const pf86 = env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
  const pf = env.ProgramFiles ?? 'C:\\Program Files';
  const edge = [join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe')]
    .find((p) => existsSync(p));
  if (edge) return edge;
  const cfg = loadConfig(env);
  return cfg ? findChrome(cfg, env) : null;
}

/**
 * The id of ACVX installed as a web app (in-app "Cài ứng dụng") in the app-window profile, or null.
 * Edge neither derives the id the way Chromium documents nor keeps the profile to ACVX alone (a
 * signed-in profile syncs in the account's other web apps), so read it back from Edge's web-app
 * store: the newest record whose start URL is this origin, if its files still exist (an uninstall
 * removes them). Anything unexpected → null, and the caller opens a plain app window.
 */
export function installedAppId(profileDir, url) {
  const origin = new URL('/', url).href;
  const store = join(profileDir, 'Default', 'Sync Data', 'LevelDB');
  let found = null;
  try {
    const files = readdirSync(store).filter((f) => /\.(ldb|log)$/.test(f)).sort(); // oldest first
    for (const f of files) {
      let text;
      try { text = readFileSync(join(store, f)).toString('latin1'); } catch { continue; }
      for (const m of text.matchAll(/web_apps-dt-([a-p]{32})/g)) {
        if (text.slice(m.index, m.index + 400).includes(origin)) found = m[1];
      }
    }
  } catch {
    return null;
  }
  return found && existsSync(join(profileDir, 'Default', 'Web Applications', 'Manifest Resources', found)) ? found : null;
}

/**
 * Open the UI in its own app window (Edge, else Chrome). Falls back to the default browser.
 * Once installed as a web app it opens that instead: its title bar folds into the ACVX header.
 */
export function openAppWindow(url, env = process.env) {
  const exe = appBrowser(env);
  if (exe) {
    const profileDir = ensureDir(join(acmHome(env), 'app-window'));
    const appId = installedAppId(profileDir, url);
    const target = appId ? ['--profile-directory=Default', `--app-id=${appId}`] : [`--app=${url}`, '--window-size=1440,900'];
    spawn(exe, [...target, `--user-data-dir=${profileDir}`, '--no-first-run', '--no-default-browser-check'], {
      detached: true, stdio: 'ignore',
    }).unref();
    return exe;
  }
  spawn('explorer.exe', [url], { detached: true, stdio: 'ignore' }).unref();
  return null;
}

/**
 * Start (or reuse) the background server and open the window.
 * idleExitMs: exit after the UI has been gone this long with nothing running.
 * safe: the number of this start: open so that nothing goes on by itself (web/safe.mjs). It stays so over further starts until you end it.
 */
export async function runApp({ port = APP_PORT, idleExitMs = 90_000, env = process.env, log = console.log, window = true, desktopHost = false, safe = null } = {}) {
  const url = `http://127.0.0.1:${port}/`;
  const show = () => { if (window) openAppWindow(url, env); };
  const running = await acmHealth(port);
  // a backend left from before an update or a patch keeps running old code: replace it
  if (running && (safe || !(await replaceStale(port, { env, log, health: running })))) {
    show();
    return { reused: true, url };
  }
  // keep the launcher and the acvx:// link current (older installs get them on their next start)
  if (!desktopHost && process.platform === 'win32' && port === APP_PORT) {
    try { writeLauncher(env); registerProtocol(env); } catch { /* the shortcut still works */ }
  }
  if (!loadConfig(env)) initAcm({ env, log });
  let started;
  try {
    started = await openBackend({ port, env, safe });
    if (started.other) {
      const there = `http://127.0.0.1:${started.other}/`;
      // the window of the desktop app knows one address only
      if (desktopHost && started.other !== port) throw new Error(`ACVX đang mở dữ liệu này ở ${there} (acm ui hoặc acm app --port). Đóng nó rồi mở lại ACVX.`);
      if (window) openAppWindow(there, env);
      return { reused: true, url: there };
    }
  } catch (error) {
    // the previous ACVX is still closing (or busy and slow to answer): wait for it instead of failing
    if (error?.code === 'EADDRINUSE' && await waitForAcm(port, 20_000)) {
      show();
      return { reused: true, url };
    }
    const why = error?.code === 'EADDRINUSE'
      ? `Cổng ${port} đang bị chương trình khác giữ. Tắt chương trình đó (hoặc node.exe của ACVX cũ đang treo, trong Task Manager) rồi mở lại.`
      : error?.message ?? String(error);
    appLog(env, `start failed: ${error?.stack ?? why}`);
    alertBox(`ACVX không khởi động được.\n\n${why}\n\nChi tiết: ${join(acmHome(env), 'app.log')}`);
    throw error;
  }
  const { server, status, stopAll, onPrepareUpdate, token, held } = started;
  if (port === APP_PORT) writeControl(env, { pid: process.pid, port, token, build: ownBuildId() });
  log(`acm app: ${url}`);
  show();
  let tray = null;
  let quitting = false;
  const quit = async (forUpdate = false, why = forUpdate ? 'update' : 'quit') => {
    if (quitting) return;
    quitting = true;
    noteQuit(why);
    clearInterval(timer);
    clearInterval(trayTimer);
    tray?.close();
    dropControl(env);
    held.note('closing');
    server.close();
    // who asked gets the answer first. Each part of stopAll has a limit of its own; should one hang all the same, it ends here
    const stopped = (async () => stopAll(undefined, { forUpdate }))().catch((e) => { appLog(env, `stop failed: ${e?.stack ?? e}`); });
    await Promise.all([Promise.race([stopped, new Promise((ok) => setTimeout(() => { appLog(env, 'stop took too long: ended without it'); ok(); }, STOP_MS).unref())]), new Promise((ok) => setTimeout(ok, 150))]);
    leave(0);
  };
  // notification-area icon: shows acm is running, opens the window, quits it
  if (!desktopHost) try {
    const ico = join(ensureDir(acmHome(env)), 'acm.ico');
    writeFileSync(ico, makeIco());
    tray = startTray({ ico, url, env, log, onOpen: () => openAppWindow(url, env), onQuit: () => { quit(); } });
  } catch (error) {
    log(`acm tray: ${error.message}`); // the app works without it
  }
  const contain = container({ env });
  const trayTimer = setInterval(contain('tray', () => tray?.update(status())), 3000);
  const timer = setInterval(contain('idle', () => {
    const s = status(); // when it cannot tell, ACVX stays open
    if (s.busy) return;
    if (Date.now() - s.lastSeen > idleExitMs) return quit(false, 'idle');
  }), 15_000);
  const quitForUpdate = () => {
    if (quitting || status().updateBlocked) return false;
    void quit(true);
    return true;
  };
  onPrepareUpdate?.(quitForUpdate);
  return { reused: false, url, server, quitForUpdate };
}

export { makeIco };

/**
 * Every way to start a server of ACVX (the app, `acm app`, `acm ui`): only one is at work on this data, and it stays
 * safe until you end that. { other: the port of the one that is there }, or what startWebUi gives, with `held`.
 * `safe`: the number of a safe start. `waits`: how long, for the tests.
 */
export async function openBackend({ port = APP_PORT, env = process.env, safe = null, waits } = {}) {
  const held = await onlyOne(port, env, safe, waits);
  if (held.other) return held;
  try {
    // written down before anything looks at a chat, so that a start after this one waits for you too
    const mark = safe ? markSafe(safe, env) : safeMark(env);
    const started = await startWebUi({ port, env, safe: mark ? { on: true, startedAt: mark.startedAt ?? Date.now(), left: [] } : null });
    held.note('up', started.server.address().port);
    return { ...started, held };
  } catch (e) { held.release(); throw e; }
}

/**
 * Two starts at once, or one while the last server still ends: only one goes on to the chats. { other }: one that
 * answers is there. One that does not answer may have turns at work: nothing is started beside it. Only one that said
 * it is closing, and takes long over it, is not waited for to its end, as ever; a safe start waits for that one too.
 */
async function onlyOne(port, env, safe, { ms = 20_000, startingMs = 45_000 } = {}) {
  const began = performance.now();
  for (;;) {
    let got;
    try { got = takeBackend(port, env); } catch (e) {
      if (safe) throw e;
      appLog(env, `backend lock not taken: ${e.code ?? e.name}`);
      return { note() {}, release() {} };
    }
    if (got !== 'held') return got;
    const by = backendHolder(env);
    const there = by && await acmHealth(by.port);
    if (there && there.pid === by.pid) return { other: by.port };
    if (performance.now() - began >= (by?.state === 'starting' && !safe ? startingMs : ms)) {
      if (by?.state === 'closing' && !safe) { appLog(env, 'the last server is still closing: started all the same'); return takeLater(port, env); }
      throw new Error(`Máy chủ ACVX đang mở dữ liệu này không trả lời, nên không mở thêm máy chủ thứ hai. Kết thúc tiến trình node của ACVX${by?.pid ? ` (số ${by.pid})` : ''} trong trình quản lý tác vụ của máy rồi mở lại.`);
    }
    await new Promise((r) => setTimeout(r, 300));
  }
}
/** The lock as soon as the one that is closing has gone. */
function takeLater(port, env) {
  let got = null;
  let said = ['starting', port];
  const timer = setInterval(() => {
    try {
      const x = takeBackend(port, env);
      if (x === 'held') return;
      got = x;
      got.note(...said);
    } catch { /* nobody can tell */ }
    clearInterval(timer);
  }, 1000);
  timer.unref();
  return { note(...x) { said = x; got?.note(...x); }, release() { clearInterval(timer); got?.release(); } };
}

/** Wait until an ACVX on this port answers (a previous one still closing, or busy). */
export async function waitForAcm(port = APP_PORT, ms = 20_000) {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    if (await isAcmRunning(port)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

/** The launcher runs hidden: say why ACVX did not start in a Windows message box. */
function alertBox(text) {
  if (process.platform !== 'win32') return;
  const lit = (x) => `'${String(x).replace(/'/g, "''")}'`;
  try {
    spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command',
      `Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.MessageBox]::Show(${lit(text)}, 'ACVX', 'OK', 'Error')`],
    { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } catch { /* logged in app.log */ }
}

/**
 * The hidden launcher (~/.acm/acm-app.vbs). With an argument (the acvx:// link passes one) it only
 * starts the server: the installed app window that asked is open already and reloads by itself.
 */
export function writeLauncher(env = process.env) {
  const vbs = join(ensureDir(acmHome(env)), 'acm-app.vbs');
  const q = (x) => x.replace(/"/g, '""');
  const text = [
    "' acm launcher: starts the local server hidden and opens the app window",
    'Set sh = CreateObject("WScript.Shell")',
    `sh.CurrentDirectory = "${q(ROOT)}"`,
    'extra = ""',
    'If WScript.Arguments.Count > 0 Then extra = " --no-window"',
    `sh.Run """${q(process.execPath)}"" ""${q(BIN)}"" app" & extra, 0, False`,
    '',
  ].join('\r\n');
  let old = null;
  try { old = readFileSync(vbs, 'utf8'); } catch { /* new */ }
  if (old !== text) writeFileSync(vbs, text, 'utf8');
  return vbs;
}

/**
 * acvx://start for the current user (HKCU, no admin): the page the installed app shows while the
 * server is not running links to it, so the app's own icon can start ACVX.
 */
export function registerProtocol(env = process.env) {
  const vbs = join(acmHome(env), 'acm-app.vbs');
  const wscript = join(env.WINDIR ?? 'C:\\Windows', 'System32', 'wscript.exe');
  const key = 'HKCU\\Software\\Classes\\acvx';
  for (const args of [
    ['add', key, '/ve', '/d', 'URL:ACVX', '/f'],
    ['add', key, '/v', 'URL Protocol', '/d', '', '/f'],
    ['add', `${key}\\shell\\open\\command`, '/ve', '/d', `"${wscript}" "${vbs}" start`, '/f'],
  ]) spawn('reg.exe', args, { stdio: 'ignore', windowsHide: true }).on('error', () => {});
}

/* ---------------- shortcuts ---------------- */

/**
 * Windows only: write the hidden launcher + icon into ~/.acm and create "acm" shortcuts on the
 * Desktop and in the Start Menu. Run it from a normal terminal so the shortcuts land in the real
 * user profile.
 */
export async function installApp({ env = process.env, log = console.log, desktop = true } = {}) {
  if (process.platform !== 'win32') throw new Error('install-app chỉ dành cho Windows');
  const home = ensureDir(acmHome(env));
  const ico = join(home, 'acm.ico');
  writeFileSync(ico, makeIco());
  const vbs = writeLauncher(env);
  registerProtocol(env);
  const ps1 = join(home, 'make-shortcuts.ps1');
  const lit = (s) => `'${s.replace(/'/g, "''")}'`;
  writeFileSync(ps1, '\ufeff' + [ // BOM: Windows PowerShell 5.1 reads BOM-less scripts as ANSI
    '$ErrorActionPreference = "Stop"',
    '$sh = New-Object -ComObject WScript.Shell',
    `$targets = @([Environment]::GetFolderPath('Programs'))`,
    desktop ? `$targets += [Environment]::GetFolderPath('Desktop')` : '',
    'foreach ($dir in $targets) {',
    '  $old = Join-Path $dir "acm.lnk"; if (Test-Path $old) { Remove-Item $old -Force }',
    '  $lnk = $sh.CreateShortcut((Join-Path $dir "ACVX.lnk"))',
    `  $lnk.TargetPath = Join-Path $env:WINDIR "System32\\wscript.exe"`,
    `  $lnk.Arguments = '"' + ${lit(vbs)} + '"'`,
    `  $lnk.WorkingDirectory = ${lit(ROOT)}`,
    `  $lnk.IconLocation = ${lit(ico)} + ',0'`,
    `  $lnk.Description = 'ACVX - Claude + Codex, nhiều tài khoản, chung lịch sử'`,
    '  $lnk.Save()',
    '  Write-Output (Join-Path $dir "ACVX.lnk")',
    '}',
    '',
  ].join('\r\n'), 'utf8');
  const out = await new Promise((ok, fail) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1], { stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    let err = '';
    child.stdout.on('data', (d) => { text += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', fail);
    child.on('exit', (code) => (code === 0 ? ok(text) : fail(new Error(err.trim() || `powershell thoát mã ${code}`))));
  });
  const links = out.split(/\r?\n/).filter(Boolean);
  for (const l of links) log(`  ✓ ${l}`);
  return { links, vbs, ico };
}
