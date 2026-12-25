#!/usr/bin/env node
/*
 * acm desktop MCP: lets Claude / Codex (run by acm) see and drive the desktop:
 * screenshots, window list and focus, mouse, keyboard. What does it is a host process of the system's own:
 *   Windows  a hidden Windows PowerShell compiles src/desktop/host.cs once and does the Win32 calls
 *   macOS    acm-desktop, built from native/desktop-mac (the ACVX app carries it). macOS itself asks you for two
 *            permissions, Screen Recording and Accessibility
 *   Linux    src/desktop/x11-host.mjs, which talks to the X server itself. X11 only: under Wayland a program can neither
 *            see nor touch the windows of others
 * They take the same requests and give the same answers, so all below is one for the three, but for the keys.
 *
 * Coordinates are pixels of the last screenshot; acm maps them back to the screen, so take a
 * screenshot first and again after anything that moves windows.
 * While the agent works the screen shows it (frame, status pill, the agent's pointer); that stays
 * until the agent calls `done` or its session ends, never on a timer.
 *
 * Env:
 *  ACM_DESKTOP_MODE  full (default) | view: view only offers screenshot / list_windows
 *  ACM_DESKTOP_DENY  comma list of process names acm never types or clicks into
 *                    (default: common password managers); "none" turns it off
 *  ACM_DESKTOP_GRANT which grant of ACVX this server was started under (mcp.mjs addPreset). With it, or once ACVX's
 *                    settings were seen, a server without those settings may do nothing
 * Newline-delimited JSON-RPC 2.0 on stdin/stdout, like approve-mcp.mjs.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { x11KeyOf } from './desktop/x11-input.mjs';
import { displayNumber } from './desktop/x11.mjs';
import { openRequests } from './leave.mjs';
import { configFile } from './paths.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DENY = ['KeePass', 'KeePassXC', '1Password', 'Bitwarden', 'LastPass', 'Dashlane', 'consent', 'CredentialUIBroker'];
// the names of the program files and what macOS puts up itself: a password, a fingerprint, a permission
const DENY_MAC = ['Passwords', 'Keychain Access', 'SecurityAgent', 'coreautha', 'UserNotificationCenter', 'universalAccessAuthWarn', 'Strongbox', 'MacPass', 'Enpass', 'Proton Pass', 'NordPass'];
// Linux: other builds and names of the same, the keyrings, and the programs that ask for a password or lock the screen
const DENY_LINUX = ['keepass2', 'KeePassDX', 'bitwarden-app', 'bitwarden-desktop', 'Enpass', 'NordPass', 'Proton Pass', 'proton-pass', 'seahorse', 'org.gnome.seahorse.Application', 'org.gnome.World.Secrets',
  'kwalletmanager', 'kwalletmanager5', 'kwalletd5', 'kwalletd6', 'gcr-prompter', 'gcr4-ssh-askpass', 'pinentry', 'pinentry-gnome3', 'pinentry-gtk', 'pinentry-gtk-2', 'pinentry-qt', 'pinentry-qt4', 'pinentry-qt5', 'pinentry-x11',
  'ssh-askpass', 'x11-ssh-askpass', 'gnome-ssh-askpass', 'ksshaskpass', 'lxqt-openssh-askpass', 'polkit-gnome-authentication-agent-1', 'polkit-kde-authentication-agent-1', 'polkit-mate-authentication-agent-1', 'lxqt-policykit-agent', 'lxpolkit',
  'xfce-polkit', 'gksudo', 'gksu', 'kdesu', 'kdesudo', 'lxqt-sudo', 'i3lock', 'slock', 'xsecurelock', 'xscreensaver', 'xscreensaver-auth', 'xfce4-screensaver', 'xfce4-screensaver-dialog', 'mate-screensaver', 'mate-screensaver-dialog',
  'cinnamon-screensaver', 'light-locker', 'kscreenlocker_greet'];
const MAX_TEXT = 5000;

/** The macOS host: the one the app carries, else one built here (native/README.md). null: there is none. */
export function macHost(has = existsSync) {
  return [join(HERE, 'desktop', 'acm-desktop'), join(HERE, '..', 'native', 'desktop-mac', 'target', 'release', 'acm-desktop')].find((p) => has(p)) ?? null;
}
/** What the X11 host has to be told about the session. Codex gives a server only the variables that are named to it. */
export const X11_ENV = ['DISPLAY', 'XAUTHORITY', 'WAYLAND_DISPLAY', 'XDG_SESSION_TYPE', 'XDG_SESSION_ID'];
/** Why this computer has no desktop control; null: it has. */
export function desktopMissing(platform = process.platform, has = existsSync, env = process.env) {
  if (platform === 'win32') return null;
  if (platform === 'darwin') return macHost(has) ? null : 'Bản ACVX này không có phần điều khiển desktop cho macOS (acm-desktop).';
  if (platform !== 'linux') return 'Điều khiển desktop chỉ chạy trên Windows, macOS và Linux X11.';
  if (env.WAYLAND_DISPLAY || env.XDG_SESSION_TYPE === 'wayland') return 'Điều khiển desktop trên Linux cần phiên X11. Phiên này chạy Wayland: chọn phiên Xorg/X11 ở màn hình đăng nhập rồi mở lại ACVX.';
  return displayNumber(env.DISPLAY) === null ? 'Điều khiển desktop trên Linux cần phiên X11. ACVX không thấy màn hình X11 nào (biến DISPLAY).' : null;
}
/** Whether this computer can have desktop control: Settings and the command line offer it only then. */
export const desktopSupported = (platform, has, env) => desktopMissing(platform, has, env) === null;

/* ---------------- keys ---------------- */

const NAMED = {
  ctrl: 0x11, control: 0x11, shift: 0x10, alt: 0x12, win: 0x5b, windows: 0x5b, meta: 0x5b, cmd: 0x5b,
  enter: 0x0d, return: 0x0d, esc: 0x1b, escape: 0x1b, tab: 0x09, space: 0x20, backspace: 0x08,
  delete: 0x2e, del: 0x2e, insert: 0x2d, ins: 0x2d, home: 0x24, end: 0x23, pageup: 0x21, pgup: 0x21,
  pagedown: 0x22, pgdn: 0x22, up: 0x26, down: 0x28, left: 0x25, right: 0x27, capslock: 0x14,
  printscreen: 0x2c, prtsc: 0x2c, menu: 0x5d, apps: 0x5d,
  ';': 0xba, '=': 0xbb, ',': 0xbc, '-': 0xbd, '.': 0xbe, '/': 0xbf, '`': 0xc0, '[': 0xdb, '\\': 0xdc, ']': 0xdd, "'": 0xde,
  plus: 0xbb, '+': 0xbb, minus: 0xbd,
};
// keys that need the extended flag, or Windows reads them as the numpad ones
const EXTENDED = new Set([0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2d, 0x2e, 0x5b, 0x5d, 0x2c]);

function vkOf(name) {
  const k = name.toLowerCase();
  if (k in NAMED) return NAMED[k];
  if (/^[a-z0-9]$/.test(k)) return k.toUpperCase().charCodeAt(0);
  const f = /^f([1-9]|1\d|2[0-4])$/.exec(k);
  if (f) return 0x6f + Number(f[1]);
  throw new Error(`Không biết phím "${name}"`);
}

/*
 * macOS: the keys that are the same on every keyboard by their number, the others by their character, which the host
 * looks up in the layout in use. Ctrl is Ctrl there; "win" and "meta" are Command.
 */
const MAC_MOD = { cmd: 'cmd', command: 'cmd', win: 'cmd', windows: 'cmd', meta: 'cmd', ctrl: 'ctrl', control: 'ctrl', shift: 'shift', alt: 'alt', option: 'alt', opt: 'alt' };
const MAC_KEY = {
  enter: 36, return: 36, tab: 48, space: 49, backspace: 51, delete: 117, del: 117, esc: 53, escape: 53, home: 115, end: 119,
  pageup: 116, pgup: 116, pagedown: 121, pgdn: 121, left: 123, right: 124, down: 125, up: 126, capslock: 57, insert: 114, ins: 114,
  f1: 122, f2: 120, f3: 99, f4: 118, f5: 96, f6: 97, f7: 98, f8: 100, f9: 101, f10: 109, f11: 103, f12: 111,
  f13: 105, f14: 107, f15: 113, f16: 106, f17: 64, f18: 79, f19: 80, f20: 90,
};
function macKeyOf(name) {
  const k = name.toLowerCase();
  if (k in MAC_MOD) return { mod: MAC_MOD[k] };
  if (k in MAC_KEY) return { key: MAC_KEY[k] };
  if (k === 'plus') return { char: '+' };
  if (k === 'minus') return { char: '-' };
  if (/^[\x21-\x7e]$/.test(k)) return { char: k };
  throw new Error(`Không biết phím "${name}"`);
}

/**
 * "ctrl+shift+s enter" -> [[[0x11,0],[0x10,0],[0x53,0]], [[0x0d,0]]]: combos pressed one after another.
 * On macOS "cmd+s" -> [[{mod:'cmd'},{char:'s'}]], on Linux "enter" -> [[{sym:0xff0d}]].
 */
export function parseKeys(spec, platform = 'win32') {
  const combos = String(spec ?? '').trim().split(/\s+/).filter(Boolean);
  if (!combos.length) throw new Error('Cần ít nhất một phím, ví dụ "ctrl+s" hoặc "enter"');
  if (combos.length > 20) throw new Error('Tối đa 20 tổ hợp phím một lần');
  if (platform !== 'win32') return combos.map((c) => c.split(/\+(?!$)/).map(platform === 'darwin' ? macKeyOf : x11KeyOf));
  return combos.map((c) => c.split(/\+(?!$)/).map((n) => { const vk = vkOf(n); return [vk, EXTENDED.has(vk) ? 1 : 0]; }));
}

/* ---------------- coordinates ---------------- */

/** A point on the last screenshot -> a point on the screen. */
export function toScreen(frame, x, y) {
  if (!frame) throw new Error('Chưa có ảnh màn hình: gọi screenshot trước rồi dùng toạ độ trên ảnh đó.');
  const nx = Number(x), ny = Number(y);
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) throw new Error('x, y phải là số');
  if (nx < 0 || ny < 0 || nx > frame.width || ny > frame.height) throw new Error(`(${nx}, ${ny}) nằm ngoài ảnh ${frame.width}×${frame.height}`);
  return { x: Math.round(frame.left + nx / frame.scale), y: Math.round(frame.top + ny / frame.scale) };
}

/**
 * How to put text in: Vietnamese input methods (UniKey…) rewrite typed keys, so non-ASCII text is pasted. On macOS and
 * Linux they rewrite plain letters the agent types as well ("as" becomes "á"), so all text is.
 */
export function typeMethod(t, method = 'auto', platform = 'win32') {
  if (method === 'paste') return 'paste';
  if (method === 'keys') return 'type';
  return platform !== 'win32' || /[^\x00-\x7f]/.test(t) ? 'paste' : 'type';
}

export function denyList(env = process.env, platform = process.platform) {
  const v = env.ACM_DESKTOP_DENY;
  if (v === undefined || v === '') return [...DEFAULT_DENY, ...({ darwin: DENY_MAC, linux: DENY_LINUX }[platform] ?? [])].map((s) => s.toLowerCase());
  if (v.trim().toLowerCase() === 'none') return [];
  return v.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
}

/* ---------------- tools ---------------- */

const pt = { x: { type: 'number', description: 'x trên ảnh screenshot gần nhất' }, y: { type: 'number', description: 'y trên ảnh screenshot gần nhất' } };
const TOOLS = [
  { name: 'screenshot', view: true, description: 'Chụp màn hình (mọi màn hình) hoặc một cửa sổ. Trả về ảnh; toạ độ cho click/scroll/drag là pixel trên ảnh này. Chụp lại sau mỗi thao tác làm giao diện đổi.',
    inputSchema: { type: 'object', properties: { hwnd: { type: 'number', description: 'Chỉ chụp cửa sổ này (hwnd từ list_windows)' }, max_width: { type: 'number', description: 'Chiều rộng ảnh tối đa, mặc định 1280' } } } },
  { name: 'list_windows', view: true, description: 'Liệt kê cửa sổ đang mở: hwnd, tiêu đề, tiến trình, vị trí, có đang ở trước không.',
    inputSchema: { type: 'object', properties: {} } },
  { name: 'focus_window', description: 'Đưa một cửa sổ lên trước (mở lại nếu đang thu nhỏ). Chọn bằng hwnd hoặc một phần tiêu đề.',
    inputSchema: { type: 'object', properties: { hwnd: { type: 'number' }, title: { type: 'string', description: 'Một phần tiêu đề, không phân biệt hoa thường' } } } },
  { name: 'click', description: 'Bấm chuột tại một điểm trên ảnh screenshot gần nhất.',
    inputSchema: { type: 'object', properties: { ...pt, button: { type: 'string', enum: ['left', 'right', 'middle'] }, double: { type: 'boolean' } }, required: ['x', 'y'] } },
  { name: 'move', description: 'Di chuột tới một điểm (để hiện tooltip, menu khi rê chuột).',
    inputSchema: { type: 'object', properties: pt, required: ['x', 'y'] } },
  { name: 'drag', description: 'Kéo thả bằng chuột trái từ (x, y) tới (x2, y2).',
    inputSchema: { type: 'object', properties: { ...pt, x2: { type: 'number' }, y2: { type: 'number' } }, required: ['x', 'y', 'x2', 'y2'] } },
  { name: 'scroll', description: 'Cuộn tại một điểm. dy > 0 cuộn xuống, dx > 0 cuộn sang phải; đơn vị là nấc chuột.',
    inputSchema: { type: 'object', properties: { ...pt, dy: { type: 'number' }, dx: { type: 'number' } }, required: ['x', 'y'] } },
  { name: 'type', description: 'Gõ chữ (Unicode, có tiếng Việt) vào cửa sổ đang ở trước. Mặc định chữ có dấu được dán qua clipboard (bộ gõ như UniKey làm sai dấu khi gõ phím), clipboard của người dùng được trả lại ngay. method="keys" để gõ từng phím (ô không cho dán).',
    inputSchema: { type: 'object', properties: { text: { type: 'string' }, method: { type: 'string', enum: ['auto', 'paste', 'keys'] } }, required: ['text'] } },
  { name: 'key', description: 'Bấm phím hoặc tổ hợp phím vào cửa sổ đang ở trước, cách nhau bằng dấu cách: "ctrl+s", "alt+tab", "ctrl+a backspace", "enter", "win+r".',
    inputSchema: { type: 'object', properties: { keys: { type: 'string' } }, required: ['keys'] } },
  { name: 'done', view: true, description: 'Gọi khi đã xong việc trên desktop: tắt viền/thanh "ACVX đang điều khiển máy tính" và trả máy cho người dùng. Lần thao tác sau sẽ hiện lại.',
    inputSchema: { type: 'object', properties: {} } },
  { name: 'wait', view: true, description: 'Chờ vài giây (tối đa 10) cho ứng dụng tải xong.',
    inputSchema: { type: 'object', properties: { seconds: { type: 'number' } }, required: ['seconds'] } },
];

/** The tools that only look. Everything else moves the mouse, types, or brings a window to the front. */
export const isViewTool = (name) => TOOLS.some((t) => t.name === name && t.view);

/**
 * What ACVX's settings grant at this moment, read before every step: 'control', 'view', 'none' (the server was removed
 * or turned off: an agent that is still running stops here), or 'alone' (no ACVX settings on this computer). 'alone'
 * lets only a server go on that was started by hand, where its own mode is all there is: createDesktop tells the two
 * apart. Settings that cannot be read grant nothing.
 */
export const grantNow = (env = process.env) => readGrant(env).now;

/** The same, with the ids of the grants it is from (mcp.mjs newGrant; null for one without). */
function readGrant(env) {
  let cfg;
  try { cfg = JSON.parse(readFileSync(configFile(env), 'utf8')); } catch (e) { return { now: e.code === 'ENOENT' ? 'alone' : 'none' }; }
  const mine = Object.values(cfg?.mcp?.servers ?? {}).filter((s) => s && s.enabled !== false && [s.command, ...(Array.isArray(s.args) ? s.args : [])].some((a) => basename(String(a ?? '')) === 'desktop-mcp.mjs'));
  if (!mine.length) return { now: 'none' };
  return { now: mine.every((s) => String(s.env?.ACM_DESKTOP_MODE ?? '').toLowerCase() === 'view') ? 'view' : 'control', ids: mine.map((s) => s.env?.ACM_DESKTOP_GRANT ?? null) };
}

// what is said otherwise on macOS and Linux
const PASTED = 'Gõ chữ (Unicode, có tiếng Việt) vào cửa sổ đang ở trước. Mặc định dán qua clipboard (bộ gõ tiếng Việt làm sai chữ khi gõ phím), clipboard của người dùng được trả lại ngay. method="keys" để gõ từng phím (ô không cho dán).';
const ON_LINUX = {
  type: PASTED,
  key: 'Bấm phím hoặc tổ hợp phím vào cửa sổ đang ở trước, cách nhau bằng dấu cách. Đây là máy Linux: "ctrl+s", "alt+tab", "ctrl+a backspace", "enter", "super". Trong terminal, chép là "ctrl+shift+c".',
};
const ON_MAC = {
  type: PASTED,
  key: 'Bấm phím hoặc tổ hợp phím vào cửa sổ đang ở trước, cách nhau bằng dấu cách. Đây là máy Mac, phím tắt dùng cmd: "cmd+s", "cmd+tab", "cmd+a backspace", "enter", "cmd+space".',
};
export function toolsFor(env = process.env, platform = process.platform) {
  const view = String(env.ACM_DESKTOP_MODE ?? '').toLowerCase() === 'view';
  const here = { darwin: ON_MAC, linux: ON_LINUX }[platform] ?? {};
  return TOOLS.filter((t) => !view || t.view).map(({ view: _v, ...t }) => (here[t.name] ? { ...t, description: here[t.name] } : t));
}

/* ---------------- host process ---------------- */

const asciiJson = (o) => JSON.stringify(o).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

function hostCommand(platform) {
  if (platform === 'win32') return ['powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(HERE, 'desktop', 'host.ps1'), '-Source', join(HERE, 'desktop', 'host.cs')]];
  const missing = desktopMissing(platform);
  if (missing) throw new Error(missing);
  return platform === 'darwin' ? [macHost(), []] : [process.execPath, [join(HERE, 'desktop', 'x11-host.mjs')]];
}

const STOPPED = 'Phần điều khiển desktop đã dừng';

export function createHost({ spawnFn = spawn, timeoutMs = 30_000, platform = process.platform } = {}) {
  let child = null;
  let ready = null;
  let seq = 0;
  let over = false; // stopped for good: a step that is still under way does not start another host
  const pending = new Map();
  const fail = (err) => { for (const p of pending.values()) p.reject(err); pending.clear(); };

  function start() {
    if (over) return Promise.reject(new Error(STOPPED));
    if (ready) return ready;
    const [command, args] = hostCommand(platform);
    ready = new Promise((resolve, reject) => {
      const mine = spawnFn(command, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      child = mine;
      let err = '';
      child.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
      const startTimer = setTimeout(() => reject(new Error('Không khởi động được phần điều khiển desktop (quá 60 giây)')), 60_000);
      createInterface({ input: child.stdout }).on('line', (line) => {
        let msg;
        try { msg = JSON.parse(line.replace(/^﻿/, '')); } catch { return; }
        if (msg.ready) { clearTimeout(startTimer); return resolve(); }
        const p = pending.get(msg.id);
        if (!p) return;
        pending.delete(msg.id);
        if (msg.error) p.reject(Object.assign(new Error(msg.error), msg.detail ? { detail: msg.detail } : {}, msg.code ? { code: msg.code } : {})); else p.resolve(msg.result);
      });
      const gone = (why) => {
        clearTimeout(startTimer);
        const e = new Error(`Phần điều khiển desktop đã dừng${why}${err ? `: ${err.trim().split('\n').slice(-3).join(' ')}` : ''}`);
        reject(e);
        if (child !== mine) return; // stopped on purpose: another may have taken its place
        fail(e); ready = null; child = null;
      };
      child.on('error', (e) => gone(` (${e.message})`));
      child.on('exit', (code) => gone(code ? ` (mã ${code})` : ''));
    });
    return ready;
  }

  const end = () => {
    const c = child; child = null; ready = null;
    fail(new Error(STOPPED));
    // on X11 it still holds what you had copied, and ends by itself once that is handed over (x11-clip.mjs leave)
    try { c?.stdin.end(); if (platform !== 'linux') c?.kill(); } catch { /* gone */ }
  };

  async function call(op, args = {}, ms = timeoutMs) {
    try { return await ask(op, args, ms); } catch (e) {
      if (e.code === 'RESTART') end(); // macOS lets a process know of a permission given meanwhile only when it starts
      throw e;
    }
  }
  async function ask(op, args, ms) {
    await start();
    if (!child) throw new Error(STOPPED); // while it started
    const id = ++seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`"${op}" quá ${ms / 1000} giây`)); }, ms);
      pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
      child.stdin.write(`${asciiJson({ id, op, ...args })}\n`);
    });
  }

  // `interrupt`: what it is in the middle of ends; the next request starts another
  return { call, stop: () => { over = true; end(); }, interrupt: end };
}

/* ---------------- tool calls ---------------- */

const UNNAMED_MS = 250;

export function createDesktop({ platform = process.platform, host: driver = createHost({ platform }), env = process.env, grant = () => readGrant(env) } = {}) {
  const deny = denyList(env, platform);
  const allowed = new Set(toolsFor(env, platform).map((t) => t.name));
  let frame = null;

  // ACVX's own server is never taken for one started by hand, also when the settings go away while it runs
  let managed = Boolean(env.ACM_DESKTOP_GRANT);
  /*
   * It is good for the grant it was started under and for no later one: taken back and given again, the new grant is
   * for the server that is started with it. A server that was not told its grant (by hand, or by an ACVX up to 2.1.0)
   * goes by the one it first saw; after another it may at most look, where looking is what was granted.
   */
  let own = env.ACM_DESKTOP_GRANT || undefined;
  const granted = () => {
    const said = grant();
    const { now, ids } = typeof said === 'string' ? { now: said } : said;
    if (now !== 'alone') managed = true;
    if (now === 'alone') return managed ? 'lost' : now;
    // two grants without an id look the same: once it was seen taken back, no later one is taken for it
    if (now === 'none' && own === null) lapsed = true;
    if (!ids) return now;
    if (own === undefined) [own] = ids;
    if (lapsed) return 'over';
    if (ids.includes(own)) return now;
    return now === 'view' && !env.ACM_DESKTOP_GRANT ? now : 'over';
  };
  let lapsed = false;
  granted();
  // without an id it has to be seen, also between two steps: only settings an ACVX up to 2.1.0 wrote have none
  const watch = own === null ? setInterval(granted, UNNAMED_MS).unref() : null;
  let ending = false; // nobody will ask anything more: what only looks is finished, nothing is done to the desktop
  const refusal = (name) => (ending && !isViewTool(name) ? 'Phiên này đã kết thúc nên không thao tác tiếp.' : null) ?? ({
    none: 'Người dùng đã gỡ quyền desktop trong ACVX. Không thao tác hay chụp màn hình được nữa.',
    over: 'Quyền desktop đã được cấp lại hoặc thay đổi sau khi phiên này bắt đầu, nên phiên này không dùng được nữa. Hãy báo người dùng gửi tin nhắn mới để bắt đầu phiên với quyền hiện tại.',
    lost: 'Không thấy tệp cài đặt của ACVX nên không xác minh được quyền desktop. Không thao tác hay chụp màn hình được; hãy báo người dùng.',
    ...(isViewTool(name) ? {} : {
      view: `Người dùng đã đổi quyền desktop sang chỉ xem. Tool "${name}" không dùng được nữa.`,
    }),
  })[granted()] ?? null;

  /*
   * All that goes to the host goes through here, one request at a time, so nothing waits in the host itself: what it was
   * given is being done and cannot be taken back, all else can. Whether it is still allowed is asked right before each
   * request is handed over, whatever was waited for until then, and again before what was seen is given to the agent.
   * The host may wait long for the user's hands to rest (reclaim) and then act: that is watched, and ended with the grant.
   */
  const TOOL_OF = { focus: 'focus_window', keys: 'key', paste: 'type', shot: 'screenshot', shotwin: 'screenshot', windows: 'list_windows', window: 'list_windows', at: 'list_windows', foreground: 'list_windows', reclaim: 'click' };
  const allow = (op) => { const no = refusal(TOOL_OF[op] ?? op); if (no) throw Object.assign(new Error(no), { refused: true }); };
  let line = Promise.resolve();
  const inLine = (job) => { const mine = line.then(job); line = mine.catch(() => {}); return mine; };
  const host = {
    call: (op, args, ms) => inLine(async () => {
      if (op === 'release') return driver.call(op);
      allow(op);
      const sent = driver.call(op, args, ms);
      if (op !== 'reclaim') { const r = await sent; if (isViewTool(TOOL_OF[op])) allow(op); return r; }
      let watch;
      const gone = new Promise((_, no) => { watch = setInterval(() => { try { allow(op); } catch (e) { no(e); driver.interrupt?.(); } }, 200); });
      try { return await Promise.race([sent, gone]); } finally { clearInterval(watch); sent.catch?.(() => {}); }
    }),
  };

  // `names` (macOS, Linux): every name of the app, and of what else would get the click or the keys there
  const blocked = (win) => win && [win.process, ...(win.names ?? [])].some((n) => deny.includes(String(n ?? '').toLowerCase()));
  const guard = (win, what) => {
    if (blocked(win)) throw new Error(`Không ${what} vào cửa sổ của ${win.process} (nằm trong danh sách chặn ACM_DESKTOP_DENY).`);
  };
  const known = (win) => Boolean(win) && [win.process, ...(win.names ?? [])].some((n) => n && n !== '?');
  const guardPoint = async (p, what) => {
    const win = await host.call('at', p);
    // nothing there at all (the bare screen) is no window of anybody's
    if (win?.hwnd && !known(win)) throw new Error(`Không ${what}: không xác định được cửa sổ ở chỗ đó là của ứng dụng nào.`);
    guard(win, what);
  };
  /*
   * Whoever would get the keys now. Not known: nothing is typed, for it could be one of the kept-away. Between two
   * windows there is none for a moment, so it is asked again before it is given up. The window goes along with the
   * request (`into`): the host looks again right before the keys, for a paste first saves the clipboard, which can take seconds.
   */
  const guardForeground = async (what) => {
    for (const until = performance.now() + 400; ;) {
      const win = await host.call('foreground').catch((e) => { if (e.refused) throw e; return null; });
      if (known(win)) { guard(win, what); return { hwnd: win.hwnd ?? 0, names: win.names ?? [] }; }
      if (performance.now() >= until) throw new Error(`Không ${what}: chưa xác định được cửa sổ đang nhận bàn phím. Dùng focus_window để đưa cửa sổ cần làm lên trước rồi thử lại.`);
      await new Promise((r) => setTimeout(r, 80));
    }
  };
  /**
   * Several inputs in a row: who gets them, and whether it is still allowed, is asked before each one. `did(n)`: what to
   * say of the n that went in when it ends half way. `one`: they are all for the window that got the first.
   */
  async function each(parts, what, send, did, { one = false } = {}) {
    let first = null;
    for (const [n, part] of parts.entries()) {
      try {
        const into = await guardForeground(what);
        first ??= into;
        if (one && into.hwnd !== first.hwnd) throw new Error('Một cửa sổ khác vừa lên trước nên phần còn lại không được gõ.');
        await send(part, into);
      } catch (e) { throw n ? Object.assign(new Error(`${e.message} ${did(n)}`), { refused: e.refused }) : e; }
    }
  }
  const text = (t) => ({ content: [{ type: 'text', text: t }] });
  let notice = ''; // what happened when the user took over, added to the action's reply

  /*
   * Before every mouse / keyboard action: if the user used the mouse or keyboard, or switched window,
   * since the agent's last action, wait until they stop, put the agent's window back in front and
   * the mouse where it was, and tell the agent (it should tell the user).
   */
  async function reclaim({ usesPoint }) {
    const r = await host.call('reclaim', { idleMs: Number(env.ACM_DESKTOP_IDLE_MS) || 1500, maxWaitMs: 30_000 }, 45_000);
    if (!r?.interrupted) return;
    const what = [r.mouseMoved && 'di chuột', r.input && !r.mouseMoved && 'dùng chuột/bàn phím', r.to !== undefined && `chuyển sang cửa sổ "${r.to}"`].filter(Boolean).join(', ') || 'thao tác';
    if (r.gaveUp) throw new Error(`Người dùng đang dùng máy (${what}) và chưa dừng sau 30 giây. Dừng lại, báo người dùng và hỏi có cho làm tiếp không.`);
    const back = [r.refocused && `đưa lại "${r.refocused}" lên trước`, 'trả chuột về chỗ cũ'].filter(Boolean).join(', ');
    const who = r.input || r.mouseMoved ? `Người dùng vừa giành quyền (${what})` : `Một cửa sổ khác vừa giành focus (${what})`;
    const waited = (r.waitedMs ?? 0) >= 200 ? `acm đã chờ ${Math.round(r.waitedMs / 100) / 10} giây cho người dùng ngừng tay rồi lấy lại quyền` : 'acm đã lấy lại quyền';
    notice = `⚠ ${who}. ${waited}: ${back}. Hãy báo cho người dùng biết.`;
    if (r.windowClosed) { frame = null; throw new Error(`${notice} Cửa sổ đang làm đã bị đóng: screenshot lại rồi quyết định tiếp.`); }
    if (r.windowMoved && usesPoint) { frame = null; throw new Error(`${notice} Cửa sổ đã đổi vị trí/kích thước nên toạ độ cũ không còn đúng: screenshot lại rồi làm tiếp.`); }
  }
  // a mouse action: if you grab the mouse while the agent glides it, wait for you, take it back, try once more
  async function mouse(op, args) {
    try { return await host.call(op, args); } catch (e) {
      if (e.message !== 'USER_MOUSE') throw e;
      await reclaim({ usesPoint: true });
      if (!notice) notice = '⚠ Người dùng vừa giành chuột trong lúc agent đang di chuột. ACVX đã lấy lại quyền. Hãy báo cho người dùng biết.';
      try { return await host.call(op, args); } catch (e2) {
        if (e2.message === 'USER_MOUSE') throw new Error(`${notice} Người dùng lại giành chuột lần nữa: dừng, hỏi người dùng có cho làm tiếp không.`);
        throw e2;
      }
    }
  }
  const withNotice = (res) => {
    if (!notice) return res;
    const n = notice; notice = '';
    return { ...res, content: [{ type: 'text', text: n }, ...res.content] };
  };

  const run = {
    async screenshot(a) {
      const maxWidth = Math.min(Math.max(Number(a.max_width) || 1280, 320), 2560);
      const region = {};
      let label = 'toàn màn hình';
      if (a.hwnd) {
        const w = await host.call('window', { hwnd: a.hwnd });
        if (w.minimized) throw new Error('Cửa sổ đang thu nhỏ: focus_window trước rồi chụp.');
        label = `cửa sổ "${w.title}" (${w.process})${w.foreground ? '' : '. Cửa sổ này đang bị che hoặc không ở trước: focus_window trước khi bấm/gõ'}`;
      }
      const shot = a.hwnd ? await host.call('shotwin', { hwnd: a.hwnd, maxWidth, quality: 70 }) : await host.call('shot', { ...region, maxWidth, quality: 70 });
      frame = { left: shot.left, top: shot.top, scale: shot.scale, width: shot.width, height: shot.height };
      return { content: [
        { type: 'image', data: shot.data, mimeType: 'image/jpeg' },
        { type: 'text', text: `Ảnh ${label}, ${shot.width}×${shot.height}. Dùng toạ độ trên ảnh này cho click/move/drag/scroll.` },
      ] };
    },
    async list_windows() {
      const wins = await host.call('windows');
      if (!wins.length) return text('Không có cửa sổ nào đang mở.');
      return text(wins.map((w) => `${w.foreground ? '▶ ' : ''}hwnd=${w.hwnd} · ${w.process} · "${w.title}"${w.minimized ? ' · thu nhỏ' : ` · ${w.width}×${w.height} tại (${w.left}, ${w.top})`}`).join('\n'));
    },
    async focus_window(a) {
      let hwnd = Number(a.hwnd) || 0;
      if (!hwnd) {
        const q = String(a.title ?? '').toLowerCase().trim();
        if (!q) throw new Error('Cần hwnd hoặc title');
        const hit = (await host.call('windows')).filter((w) => w.title.toLowerCase().includes(q));
        if (!hit.length) throw new Error(`Không có cửa sổ nào có tiêu đề chứa "${a.title}"`);
        if (hit.length > 1) return text(`Có ${hit.length} cửa sổ khớp, chọn lại bằng hwnd:\n${hit.map((w) => `hwnd=${w.hwnd} · ${w.process} · "${w.title}"`).join('\n')}`);
        hwnd = hit[0].hwnd;
      }
      guard(await host.call('window', { hwnd }), 'đưa lên');
      const w = await host.call('focus', { hwnd });
      return text(w.foreground ? `Đã đưa "${w.title}" lên trước. Chụp lại màn hình trước khi bấm.` : `${{ darwin: 'macOS', linux: 'Trình quản lý cửa sổ' }[platform] ?? 'Windows'} không cho đưa "${w.title}" lên trước; thử bấm vào cửa sổ đó.`);
    },
    async click(a) {
      toScreen(frame, a.x, a.y);
      await reclaim({ usesPoint: true });
      const p = toScreen(frame, a.x, a.y);
      await guardPoint(p, 'bấm');
      await mouse('click', { ...p, button: ['right', 'middle'].includes(a.button) ? a.button : 'left', count: a.double ? 2 : 1 });
      return text(`Đã bấm ${a.double ? 'đúp ' : ''}${a.button ?? 'left'} tại (${a.x}, ${a.y}).`);
    },
    async move(a) {
      toScreen(frame, a.x, a.y);
      await reclaim({ usesPoint: true });
      await mouse('move', toScreen(frame, a.x, a.y));
      return text(`Đã di chuột tới (${a.x}, ${a.y}).`);
    },
    async drag(a) {
      toScreen(frame, a.x, a.y); toScreen(frame, a.x2, a.y2);
      await reclaim({ usesPoint: true });
      const p = toScreen(frame, a.x, a.y), q = toScreen(frame, a.x2, a.y2);
      await guardPoint(p, 'kéo');
      await guardPoint(q, 'thả');
      await mouse('drag', { x: p.x, y: p.y, x2: q.x, y2: q.y });
      return text(`Đã kéo từ (${a.x}, ${a.y}) tới (${a.x2}, ${a.y2}).`);
    },
    async scroll(a) {
      toScreen(frame, a.x, a.y);
      await reclaim({ usesPoint: true });
      const p = toScreen(frame, a.x, a.y);
      const clamp = (v) => Math.max(-50, Math.min(50, Math.round(Number(v) || 0)));
      await guardPoint(p, 'cuộn');
      await mouse('scroll', { ...p, dx: clamp(a.dx), dy: clamp(a.dy) });
      return text('Đã cuộn.');
    },
    async type(a) {
      const t = String(a.text ?? '');
      if (!t) throw new Error('text trống');
      if (t.length > MAX_TEXT) throw new Error(`Tối đa ${MAX_TEXT} ký tự một lần`);
      await reclaim({ usesPoint: false });
      const how = typeMethod(t, a.method, platform);
      if (how !== 'paste') {
        // a long text takes seconds: in pieces, with a look at the window before each
        // (one Enter for \r\n, which must not be cut in two)
        const all = t.replace(/\r\n?/g, '\n'), parts = all.match(/[^]{1,50}/gu);
        await each(parts, 'gõ', (part, into) => host.call(how, { text: part, into }), (n) => `Đã gõ ${parts.slice(0, n).join('').length}/${all.length} ký tự rồi dừng.`, { one: true });
        return text(`Đã gõ ${t.length} ký tự.`);
      }
      const r = await host.call(how, { text: t, into: await guardForeground('gõ') });
      return text(`Đã gõ ${t.length} ký tự (dán qua clipboard${r === 'ok' ? ', clipboard cũ đã được trả lại' : `; lưu ý: ${r}`}).`);
    },
    async key(a) {
      const combos = parseKeys(a.keys, platform);
      await reclaim({ usesPoint: false });
      await each(combos, 'bấm phím', async (keys, into) => { await host.call('keys', { keys, into }); await new Promise((r) => setTimeout(r, 60)); }, (n) => `Đã bấm ${n}/${combos.length} tổ hợp phím rồi dừng.`);
      return text(`Đã bấm ${a.keys}.`);
    },
    async done() {
      await host.call('release');
      frame = null;
      return text('Đã trả máy cho người dùng (tắt chỉ báo điều khiển).');
    },
    async wait(a) {
      const s = Math.max(0, Math.min(10, Number(a.seconds) || 0));
      await new Promise((r) => setTimeout(r, s * 1000));
      return text(`Đã chờ ${s} giây.`);
    },
  };

  return {
    async call(name, args = {}) {
      if (!allowed.has(name)) return { isError: true, ...text(`Tool "${name}" không có (chế độ ACM_DESKTOP_MODE=${env.ACM_DESKTOP_MODE ?? 'full'}).`) };
      // what was granted when this server started may have been taken back since: asked again before every step
      const no = name === 'done' ? null : refusal(name);
      const refused = async (why) => {
        try { await host.call('release'); } catch { /* nothing was shown */ }
        frame = null;
        return { isError: true, ...text(why) };
      };
      if (no) return refused(no);
      try { return withNotice(await run[name](args ?? {})); } catch (e) { notice = ''; return e.refused ? refused(e.message) : { isError: true, ...text(e.message) }; }
    },
    /** Nothing more is asked: no further step is begun. */
    end() { ending = true; },
    stop: () => { clearInterval(watch); driver.stop?.(); },
  };
}

/* ---------------- MCP stdio ---------------- */

function serve() {
  const send = (msg) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);
  if (desktopMissing()) process.stderr.write(`acm desktop: ${desktopMissing()}\n`);
  const desk = createDesktop();
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const asked = openRequests(send);
  rl.on('close', () => { desk.end(); asked.end({ stop: () => desk.stop() }); });
  rl.on('line', async (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.id === undefined || msg.id === null) return; // notifications
    switch (msg.method) {
      case 'initialize':
        return send({ id: msg.id, result: { protocolVersion: msg.params?.protocolVersion ?? '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'acm-desktop', version: '1.0.0' } } });
      case 'tools/list':
        return send({ id: msg.id, result: { tools: toolsFor() } });
      case 'tools/call':
        return asked.answer(msg.id, () => desk.call(msg.params?.name, msg.params?.arguments));
      case 'ping':
        return send({ id: msg.id, result: {} });
      default:
        return send({ id: msg.id, error: { code: -32601, message: 'method not found' } });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) serve();
