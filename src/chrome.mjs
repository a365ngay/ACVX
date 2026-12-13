import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { connect as netConnect } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { ensureDir } from './fsx.mjs';
import { npxCommand } from './npx-local.mjs';
import { acmHome } from './paths.mjs';

function candidates(env) {
  if (process.platform === 'win32') {
    const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean);
    return [
      ...roots.map((r) => join(r, 'Google', 'Chrome', 'Application', 'chrome.exe')),
      ...roots.map((r) => join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe')),
    ];
  }
  if (process.platform === 'darwin') return ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  return ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
}

export function findChrome(cfg, env = process.env) {
  if (cfg.chrome?.path) return cfg.chrome.path;
  return candidates(env).find((p) => existsSync(p)) ?? null;
}

export async function debugEndpoint(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/**
 * Chrome with a remote-debugging port, on its own profile folder (Chrome refuses remote debugging
 * on the default profile). Sign in to sites once in this window; the profile keeps them.
 * The chrome-devtools / playwright MCP presets attach to it, for Claude and Codex alike.
 */
export async function startChrome(cfg, env = process.env) {
  const port = cfg.chrome?.port ?? 9222;
  const running = await debugEndpoint(port);
  if (running) return { already: true, port, browser: running.Browser };
  const exe = findChrome(cfg, env);
  if (!exe) throw new Error('Không tìm thấy Chrome/Edge. Đặt đường dẫn: acm config set chrome.path "C:\\...\\chrome.exe"');
  const userDataDir = ensureDir(join(acmHome(env), 'chrome-profile'));
  const child = spawn(exe, [`--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--no-first-run', '--no-default-browser-check'], {
    detached: true, stdio: 'ignore',
  });
  child.unref();
  for (let i = 0; i < 20; i += 1) {
    await new Promise((r) => setTimeout(r, 300));
    const info = await debugEndpoint(port);
    if (info) return { already: false, port, browser: info.Browser, userDataDir };
  }
  return { already: false, port, browser: null, userDataDir, warning: 'Chrome đã mở nhưng cổng debug chưa phản hồi' };
}

/* ---------------- several browsers (Chrome / Edge, each with its own profile) ---------------- */

/**
 * Browsers acm can drive, each its own window with a remote-debugging port and its own profile
 * folder under ~/.acm/browsers (Chrome and Edge refuse remote debugging on your everyday
 * profile, so sign in to sites once in each). A chat picks one; its agent gets that browser's
 * tools (chrome-devtools MCP, named acm_browser) for the turn.
 */
export const BROWSER_KINDS = {
  chrome: { label: 'Chrome', exe: ['Google', 'Chrome', 'Application', 'chrome.exe'], mac: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', linux: ['/usr/bin/google-chrome', '/usr/bin/chromium'] },
  edge: { label: 'Edge', exe: ['Microsoft', 'Edge', 'Application', 'msedge.exe'], mac: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', linux: ['/usr/bin/microsoft-edge'] },
  brave: { label: 'Brave', exe: ['BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'], mac: '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', linux: ['/usr/bin/brave-browser'] },
};

export function findBrowserExe(kind, env = process.env) {
  const k = BROWSER_KINDS[kind];
  if (!k) return null;
  let list;
  if (process.platform === 'win32') list = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean).map((r) => join(r, ...k.exe));
  else if (process.platform === 'darwin') list = [k.mac];
  else list = k.linux;
  return list.find((p) => existsSync(p)) ?? null;
}

/** The configured browsers; the first run gets Chrome (the old single one) and Edge. */
export function listBrowsers(cfg) {
  if (cfg.browsers && Object.keys(cfg.browsers).length) return cfg.browsers;
  return {
    chrome: { name: 'Chrome', kind: 'chrome', port: cfg.chrome?.port ?? 9222, dir: 'chrome-profile', path: cfg.chrome?.path ?? null },
    edge: { name: 'Edge', kind: 'edge', port: 9223, dir: join('browsers', 'edge') },
  };
}

/*
 * Your everyday Chrome / Edge (your own profile, sign-ins and extensions). They cannot be started
 * with a debugging port; instead you turn on "Remote debugging" once in chrome://inspect (or
 * edge://inspect) and the browser asks you to allow each connection. The browser then writes the
 * port to DevToolsActivePort in its data folder (only the port and a path: nothing else is read).
 */
export const REAL_BROWSERS = {
  'real-chrome': { name: 'Chrome của bạn', kind: 'chrome', real: true, inspect: 'chrome://inspect/#remote-debugging', data: { win: ['Google', 'Chrome', 'User Data'], mac: 'Library/Application Support/Google/Chrome', linux: '.config/google-chrome' } },
  'real-edge': { name: 'Edge của bạn', kind: 'edge', real: true, inspect: 'edge://inspect/#remote-debugging', data: { win: ['Microsoft', 'Edge', 'User Data'], mac: 'Library/Application Support/Microsoft Edge', linux: '.config/microsoft-edge' } },
};

function realDataDir(b, env = process.env) {
  if (process.platform === 'win32') return env.LOCALAPPDATA ? join(env.LOCALAPPDATA, ...b.data.win) : null;
  return join(env.HOME || homedir(), process.platform === 'darwin' ? b.data.mac : b.data.linux);
}

/** ws url of your everyday browser's debugging server, or null when it is off. */
export function realEndpoint(b, env = process.env) {
  const dir = realDataDir(b, env);
  if (!dir) return null;
  try {
    const [port, path] = readFileSync(join(dir, 'DevToolsActivePort'), 'utf8').split(/\r?\n/);
    if (!/^\d{2,5}$/.test(port?.trim() ?? '') || !/^\/devtools\/browser\/[\w-]+$/.test(path?.trim() ?? '')) return null;
    return `ws://127.0.0.1:${port.trim()}${path.trim()}`;
  } catch { return null; }
}

/**
 * The profiles of your everyday browser: folder and display name only, from Local State's
 * profile list (nothing else in that file is kept or sent anywhere).
 */
export function realProfiles(b, env = process.env) {
  const dir = realDataDir(b, env);
  if (!dir) return [];
  try {
    const info = JSON.parse(readFileSync(join(dir, 'Local State'), 'utf8'))?.profile?.info_cache ?? {};
    return Object.entries(info)
      .filter(([folder]) => /^(Default|Profile \d+)$/.test(folder))
      .map(([folder, p]) => ({ dir: folder, name: String(p?.name ?? folder).slice(0, 60) }))
      .sort((x, y) => x.name.localeCompare(y.name, 'vi'));
  } catch { return []; }
}

/**
 * acm profiles plus your everyday Chrome / Edge when installed: one entry for the browser
 * (whichever profile you use) and one per profile ("real-chrome:Profile 14").
 */
/** Profiles with acm's extension ("ext:<id>"), given by the running app (none in the CLI). */
let extSource = () => ({});
export function setExtBrowsers(f) { extSource = f; }

export function allBrowsers(cfg, env = process.env) {
  const real = {};
  for (const [id, b] of Object.entries(REAL_BROWSERS)) {
    if (!findBrowserExe(b.kind, env)) continue;
    real[id] = { ...b, id };
    for (const p of realProfiles(b, env)) {
      real[`${id}:${p.dir}`] = { ...b, id: `${id}:${p.dir}`, parent: id, profile: p.dir, profileName: p.name, name: `${BROWSER_KINDS[b.kind].label} · ${p.name}` };
    }
  }
  // your named profiles ("Chrome công việc" = Chrome, Profile 14)
  const own = {};
  for (const [id, b] of Object.entries(listBrowsers(cfg))) {
    if (!b.real) { own[id] = b; continue; }
    const base = REAL_BROWSERS[b.realOf];
    if (!base) continue;
    const prof = realProfiles(base, env).find((p) => p.dir === b.profile);
    own[id] = { ...base, id, name: b.name, real: true, named: true, parent: b.realOf, profile: b.profile, profileName: prof?.name ?? b.profile };
  }
  const ext = {};
  for (const [id, b] of Object.entries(extSource())) ext[id] = { ...b, id };
  return { ...ext, ...real, ...own };
}

/**
 * Make sure a profile of your everyday browser is open and find its browser context (CDP has no
 * profile names): open a marked blank tab in that profile with the browser's own command line,
 * then look for it. Returns { context, tab }, the marked tab being a tab to work in.
 */
const contexts = new Map(); // "real-chrome:Profile 14" -> browserContextId
/** Forget the profiles found so far (after a reconnect they are looked up again). */
export function forgetContexts(parent) { for (const k of [...contexts.keys()]) if (k.startsWith(`${parent}:`)) contexts.delete(k); }

/** Is something listening there (a DevToolsActivePort left behind by a closed browser is not)? */
function portOpen(ws) {
  const port = Number(new URL(ws).port);
  return new Promise((resolve) => {
    const s = netConnect({ host: '127.0.0.1', port });
    const done = (v) => { s.destroy(); resolve(v); };
    s.setTimeout(800, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}
export async function profileContext(b, listTargets, env = process.env) {
  const key = `${b.parent}:${b.profile}`;
  const known = contexts.get(key);
  const targets = await listTargets();
  if (known && targets.some((t) => t.context === known)) return { context: known };
  const exe = findBrowserExe(b.kind, env);
  if (!exe) throw new Error(`Không tìm thấy ${BROWSER_KINDS[b.kind].label}`);
  // the browser opens a new tab in that profile (a "New tab" page: it ignores about: URLs given
  // on its command line); the tab that was not there before tells which context is the profile
  const before = new Set(targets.map((t) => t.id));
  spawn(exe, [`--profile-directory=${b.profile}`], { detached: true, stdio: 'ignore' }).unref();
  for (let i = 0; i < 30; i += 1) {
    await new Promise((r) => setTimeout(r, 300));
    const t = (await listTargets()).find((x) => !before.has(x.id) && x.context);
    if (t) { contexts.set(key, t.context); return { context: t.context, tab: t.id }; }
  }
  throw new Error(`Không mở được profile "${b.profileName}" (trình duyệt đã bật kết nối chưa?)`);
}

/**
 * A profile of your everyday browser that also has acm's extension is driven through the
 * extension: no "Allow remote debugging?" prompt on every connection. Returns the extension's
 * browser id ("ext:<id>") or null (no extension there: keep using Remote debugging).
 * probe: false only uses a link found before (no tab is opened to find it).
 */
export async function routeViaExtension(b, hub, { probeBase, probe = true, env = process.env } = {}) {
  if (!b?.real || !b.profile || !b.parent || !hub) return null;
  const key = `${b.parent}:${b.profile}`;
  const exe = findBrowserExe(b.kind, env);
  const openProfile = (...extra) => { if (exe) spawn(exe, [`--profile-directory=${b.profile}`, ...extra], { detached: true, stdio: 'ignore' }).unref(); };
  let id = hub.linkedTo(key);
  if (id) {
    if (!hub.connected(id)) {
      if (!probe) return null;
      openProfile(); // the profile's window starts its extension
      await hub.waitFor(id, 15_000);
    }
    return hub.connected(id) ? `ext:${id}` : null;
  }
  if (!probe || !exe || !probeBase) return null;
  id = await hub.identify(key, b.kind, probeBase, (url) => openProfile(url));
  return id ? `ext:${id}` : null;
}

/** How acm's CDP code reaches a browser: its port (acm profile) or { ws } (everyday browser). */
export function browserPoint(b, env = process.env) {
  if (b.ext) return b.connected ? { ext: b.ext } : null;
  if (!b.real) return b.port;
  const ws = realEndpoint(b, env);
  return ws ? { ws } : null;
}

export function addBrowser(cfg, { name, kind, profile }, env = process.env) {
  const real = REAL_BROWSERS[kind];
  if (!BROWSER_KINDS[kind] && !real) throw new Error('Loại trình duyệt không hỗ trợ');
  let prof = null;
  if (real) {
    prof = realProfiles(real, env).find((p) => p.dir === profile);
    if (!prof) throw new Error('Chọn một profile có sẵn của trình duyệt');
  }
  const label = String(name ?? '').trim().slice(0, 60) || (prof ? `${BROWSER_KINDS[real.kind].label} · ${prof.name}` : BROWSER_KINDS[kind].label);
  const all = { ...listBrowsers(cfg) };
  const base = label.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || kind;
  let id = base;
  for (let i = 2; all[id] || REAL_BROWSERS[id]; i += 1) id = `${base}-${i}`;
  if (real) {
    // a name for one profile of your everyday browser: nothing to start, no folder of acm's
    all[id] = { name: label, kind: real.kind, real: true, realOf: kind, profile: prof.dir };
    cfg.browsers = all;
    return id;
  }
  const used = new Set(Object.values(all).map((b) => b.port).filter(Boolean));
  let port = 9222;
  while (used.has(port)) port += 1;
  all[id] = { name: label, kind, port, dir: join('browsers', id) };
  cfg.browsers = all;
  return id;
}

export function removeBrowser(cfg, id) {
  const all = { ...listBrowsers(cfg) };
  if (!all[id]) throw new Error('Không có trình duyệt này');
  if (REAL_BROWSERS[id]) throw new Error('Trình duyệt hằng ngày của bạn không xoá được khỏi danh sách');
  delete all[id]; // its profile folder is kept: sign-ins come back if you add it again
  cfg.browsers = all;
}

export async function browserStatus(cfg, env = process.env) {
  const all = allBrowsers(cfg, env);
  return Promise.all(Object.entries(all).map(async ([id, b]) => {
    if (b.ext) return { id, name: b.name, kind: b.kind, ext: true, installed: true, running: b.connected, enabled: b.connected, version: b.version };
    if (b.real) {
      const ws = realEndpoint(b, env);
      const on = Boolean(ws) && await portOpen(ws);
      return { id, name: b.name, kind: b.kind, real: true, named: Boolean(b.named), parent: b.parent ?? null, profile: b.profile ?? null, profileName: b.profileName ?? null, installed: true, running: on, enabled: on, inspect: b.inspect, version: null };
    }
    const info = await debugEndpoint(b.port);
    return { id, name: b.name, kind: b.kind, port: b.port, installed: Boolean(b.path || findBrowserExe(b.kind, env)), running: Boolean(info), version: info?.Browser ?? null };
  }));
}

export async function startBrowser(cfg, id, env = process.env) {
  const b = allBrowsers(cfg, env)[id];
  if (!b) throw new Error('Không có trình duyệt này');
  if (b.ext) {
    if (b.connected) return { already: true, ext: true };
    throw new Error(`${b.name} chưa nối: mở trình duyệt / profile có extension ACVX`);
  }
  if (b.real) {
    if (b.parent) return startBrowser(cfg, b.parent, env);
    // already on: nothing to start. Off: open its inspect page so you can turn it on.
    if (realEndpoint(b, env)) return { already: true, real: true };
    const exe = findBrowserExe(b.kind, env);
    if (exe) spawn(exe, [b.inspect], { detached: true, stdio: 'ignore' }).unref();
    return { already: false, real: true, needsEnable: true, inspect: b.inspect };
  }
  const running = await debugEndpoint(b.port);
  if (running) return { already: true, port: b.port, browser: running.Browser };
  const exe = b.path || findBrowserExe(b.kind, env);
  if (!exe) throw new Error(`Không tìm thấy ${BROWSER_KINDS[b.kind]?.label ?? b.kind} trên máy`);
  const userDataDir = ensureDir(join(acmHome(env), b.dir ?? join('browsers', id)));
  spawn(exe, [`--remote-debugging-port=${b.port}`, `--user-data-dir=${userDataDir}`, '--no-first-run', '--no-default-browser-check'], { detached: true, stdio: 'ignore' }).unref();
  for (let i = 0; i < 25; i += 1) {
    await new Promise((r) => setTimeout(r, 300));
    const info = await debugEndpoint(b.port);
    if (info) return { already: false, port: b.port, browser: info.Browser };
  }
  return { already: false, port: b.port, browser: null, warning: `${b.name} đã mở nhưng cổng debug ${b.port} chưa phản hồi` };
}

/** MCP server giving an agent control of one browser (for one turn). */
export function browserMcp(pt) {
  // your everyday browser: straight to its socket (it asks you to allow the connection)
  const target = typeof pt === 'object' && pt?.ws ? `--wsEndpoint=${pt.ws}` : `--browser-url=http://127.0.0.1:${pt}`;
  return npxCommand('chrome-devtools-mcp@latest', [target]); // the local copy when there is one (npx-local.mjs)
}
export const BROWSER_MCP_NAME = 'acm_browser';
