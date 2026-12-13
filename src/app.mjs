import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { BRAND, MARK } from './brand.mjs';
import { findChrome } from './chrome.mjs';
import { loadConfig } from './config.mjs';
import { ensureDir } from './fsx.mjs';
import { acmHome } from './paths.mjs';
import { initAcm } from './profiles.mjs';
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
  try {
    const res = await fetch(`http://127.0.0.1:${port}/healthz`, { signal: AbortSignal.timeout(800) });
    const data = await res.json();
    return data?.app === 'acm';
  } catch {
    return false;
  }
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

/** Open the UI in its own app window (Edge, else Chrome). Falls back to the default browser. */
export function openAppWindow(url, env = process.env) {
  const exe = appBrowser(env);
  if (exe) {
    const profileDir = ensureDir(join(acmHome(env), 'app-window'));
    spawn(exe, [`--app=${url}`, `--user-data-dir=${profileDir}`, '--window-size=1440,900', '--no-first-run', '--no-default-browser-check'], {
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
 */
export async function runApp({ port = APP_PORT, idleExitMs = 90_000, env = process.env, log = console.log } = {}) {
  const url = `http://127.0.0.1:${port}/`;
  if (await isAcmRunning(port)) {
    openAppWindow(url, env);
    return { reused: true, url };
  }
  if (!loadConfig(env)) initAcm({ env, log });
  const { server, status, stopAll } = await startWebUi({ port, env });
  log(`acm app: ${url}`);
  openAppWindow(url, env);
  let tray = null;
  let quitting = false;
  const quit = async () => {
    if (quitting) return;
    quitting = true;
    clearInterval(timer);
    clearInterval(trayTimer);
    tray?.close();
    await stopAll().catch(() => {});
    server.close();
    process.exit(0);
  };
  // notification-area icon: shows acm is running, opens the window, quits it
  try {
    const ico = join(ensureDir(acmHome(env)), 'acm.ico');
    writeFileSync(ico, makeIco());
    tray = startTray({ ico, url, env, log, onOpen: () => openAppWindow(url, env), onQuit: () => { quit(); } });
  } catch (error) {
    log(`acm tray: ${error.message}`); // the app works without it
  }
  const trayTimer = setInterval(() => tray?.update(status()), 3000);
  const timer = setInterval(() => {
    const s = status();
    if (s.busy) return;
    if (Date.now() - s.lastSeen > idleExitMs) quit();
  }, 15_000);
  return { reused: false, url, server };
}

/* ---------------- icon + shortcuts ---------------- */

/** Paint one square RGBA image of the ACVX tile (bottom-up BGRA rows, as a .ico BMP wants). */
function paintIcon(S) {
  const px = Buffer.alloc(S * S * 4);
  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const layers = [
    { rgb: hex(BRAND.tile), inside: (x, y) => { // rounded square, radius 22%
      const r = 14, cx = Math.max(r, Math.min(64 - r, x)), cy = Math.max(r, Math.min(64 - r, y));
      return Math.hypot(x - cx, y - cy) <= r;
    } },
    // the mark at 80%, centred on the tile
    ...MARK.map((p) => ({ rgb: hex(p.color), inside: (x, y) => inPoly((x - 6.4) / 0.8, (y - 6.4) / 0.8, p.points) })),
  ];
  const N = 4; // 4x4 supersampling for smooth edges at 16 px
  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      let r = 0, g = 0, bl = 0, a = 0;
      for (let sy = 0; sy < N; sy += 1) {
        for (let sx = 0; sx < N; sx += 1) {
          const gx = ((x + (sx + 0.5) / N) / S) * 64, gy = ((y + (sy + 0.5) / N) / S) * 64;
          let hit = null;
          for (const l of layers) if (l.inside(gx, gy)) hit = l.rgb;
          if (hit) { r += hit[0]; g += hit[1]; bl += hit[2]; a += 1; }
        }
      }
      const i = ((S - 1 - y) * S + x) * 4;
      if (a) { px[i] = Math.round(bl / a); px[i + 1] = Math.round(g / a); px[i + 2] = Math.round(r / a); }
      px[i + 3] = Math.round((255 * a) / (N * N));
    }
  }
  return px;
}

function inPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The ACVX app icon as a .ico with 16/24/32/48/64/256 px 32-bit BMP images (tray, taskbar, shortcuts). */
export function makeIco(sizes = [16, 24, 32, 48, 64, 256]) {
  const images = sizes.map((S) => {
    const info = Buffer.alloc(40);
    info.writeUInt32LE(40, 0); info.writeInt32LE(S, 4); info.writeInt32LE(S * 2, 8);
    info.writeUInt16LE(1, 12); info.writeUInt16LE(32, 14);
    const mask = Buffer.alloc(Math.ceil(S / 32) * 4 * S); // all opaque, alpha channel decides
    return { S, data: Buffer.concat([info, paintIcon(S), mask]) };
  });
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ S, data }, k) => {
    const e = 6 + 16 * k;
    header.writeUInt8(S >= 256 ? 0 : S, e); header.writeUInt8(S >= 256 ? 0 : S, e + 1);
    header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(data.length, e + 8); header.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map((i) => i.data)]);
}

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
  const vbs = join(home, 'acm-app.vbs');
  const q = (s) => s.replace(/"/g, '""');
  writeFileSync(vbs, [
    "' acm launcher: starts the local server hidden and opens the app window",
    'Set sh = CreateObject("WScript.Shell")',
    `sh.CurrentDirectory = "${q(ROOT)}"`,
    `sh.Run """${q(process.execPath)}"" ""${q(BIN)}"" app", 0, False`,
    '',
  ].join('\r\n'), 'utf8');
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
