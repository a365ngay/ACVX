#!/usr/bin/env node
/*
 * acm desktop MCP: lets Claude / Codex (run by acm) see and drive the Windows desktop:
 * screenshots, window list and focus, mouse, keyboard. Windows only, no dependencies:
 * a hidden Windows PowerShell compiles src/desktop/host.cs once and does the Win32 calls.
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
 * Newline-delimited JSON-RPC 2.0 on stdin/stdout, like approve-mcp.mjs.
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { configFile } from './paths.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DENY = ['KeePass', 'KeePassXC', '1Password', 'Bitwarden', 'LastPass', 'Dashlane', 'consent', 'CredentialUIBroker'];
const MAX_TEXT = 5000;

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

/** "ctrl+shift+s enter" -> [[[0x11,0],[0x10,0],[0x53,0]], [[0x0d,0]]]: combos pressed one after another. */
export function parseKeys(spec) {
  const combos = String(spec ?? '').trim().split(/\s+/).filter(Boolean);
  if (!combos.length) throw new Error('Cần ít nhất một phím, ví dụ "ctrl+s" hoặc "enter"');
  if (combos.length > 20) throw new Error('Tối đa 20 tổ hợp phím một lần');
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

/** How to put text in: Vietnamese input methods (UniKey…) rewrite typed keys, so non-ASCII text is pasted. */
export function typeMethod(t, method = 'auto') {
  if (method === 'paste') return 'paste';
  if (method === 'keys') return 'type';
  return /[^\x00-\x7f]/.test(t) ? 'paste' : 'type';
}

export function denyList(env = process.env) {
  const v = env.ACM_DESKTOP_DENY;
  if (v === undefined || v === '') return DEFAULT_DENY.map((s) => s.toLowerCase());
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
 * or turned off: an agent that is still running stops here), or 'alone' (no ACVX settings on this computer: the server
 * was started by hand, and its own mode is all there is). Settings that cannot be read grant nothing.
 */
export function grantNow(env = process.env) {
  let cfg;
  try { cfg = JSON.parse(readFileSync(configFile(env), 'utf8')); } catch (e) { return e.code === 'ENOENT' ? 'alone' : 'none'; }
  const mine = Object.values(cfg?.mcp?.servers ?? {}).filter((s) => s && s.enabled !== false && [s.command, ...(Array.isArray(s.args) ? s.args : [])].some((a) => basename(String(a ?? '')) === 'desktop-mcp.mjs'));
  if (!mine.length) return 'none';
  return mine.every((s) => String(s.env?.ACM_DESKTOP_MODE ?? '').toLowerCase() === 'view') ? 'view' : 'control';
}

export function toolsFor(env = process.env) {
  const view = String(env.ACM_DESKTOP_MODE ?? '').toLowerCase() === 'view';
  return TOOLS.filter((t) => !view || t.view).map(({ view: _v, ...t }) => t);
}

/* ---------------- host process ---------------- */

const asciiJson = (o) => JSON.stringify(o).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

export function createHost({ spawnFn = spawn, timeoutMs = 30_000 } = {}) {
  let child = null;
  let ready = null;
  let seq = 0;
  const pending = new Map();
  const fail = (err) => { for (const p of pending.values()) p.reject(err); pending.clear(); };

  function start() {
    if (ready) return ready;
    ready = new Promise((resolve, reject) => {
      child = spawnFn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File',
        join(HERE, 'desktop', 'host.ps1'), '-Source', join(HERE, 'desktop', 'host.cs')], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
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
        if (msg.error) p.reject(Object.assign(new Error(msg.error), msg.detail ? { detail: msg.detail } : {})); else p.resolve(msg.result);
      });
      const gone = (why) => {
        clearTimeout(startTimer);
        const e = new Error(`Phần điều khiển desktop đã dừng${why}${err ? `: ${err.trim().split('\n').slice(-3).join(' ')}` : ''}`);
        reject(e); fail(e); ready = null; child = null;
      };
      child.on('error', (e) => gone(` (${e.message})`));
      child.on('exit', (code) => gone(code ? ` (mã ${code})` : ''));
    });
    return ready;
  }

  async function call(op, args = {}, ms = timeoutMs) {
    await start();
    const id = ++seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`"${op}" quá ${ms / 1000} giây`)); }, ms);
      pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
      child.stdin.write(`${asciiJson({ id, op, ...args })}\n`);
    });
  }

  return { call, stop: () => { try { child?.stdin.end(); child?.kill(); } catch { /* gone */ } } };
}

/* ---------------- tool calls ---------------- */

export function createDesktop({ host = createHost(), env = process.env, grant = () => grantNow(env) } = {}) {
  const deny = denyList(env);
  const allowed = new Set(toolsFor(env).map((t) => t.name));
  let frame = null;

  const blocked = (win) => win && deny.includes(String(win.process ?? '').toLowerCase());
  const guard = (win, what) => {
    if (blocked(win)) throw new Error(`Không ${what} vào cửa sổ của ${win.process} (nằm trong danh sách chặn ACM_DESKTOP_DENY).`);
  };
  const guardPoint = async (p, what) => guard(await host.call('at', p), what);
  const guardForeground = async (what) => guard(await host.call('foreground').catch(() => null), what);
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
      return text(w.foreground ? `Đã đưa "${w.title}" lên trước. Chụp lại màn hình trước khi bấm.` : `Windows không cho đưa "${w.title}" lên trước; thử bấm vào cửa sổ đó.`);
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
      await guardForeground('gõ');
      const how = typeMethod(t, a.method);
      const r = await host.call(how, { text: t });
      if (how !== 'paste') return text(`Đã gõ ${t.length} ký tự.`);
      return text(`Đã gõ ${t.length} ký tự (dán qua clipboard${r === 'ok' ? ', clipboard cũ đã được trả lại' : `; lưu ý: ${r}`}).`);
    },
    async key(a) {
      const combos = parseKeys(a.keys);
      await reclaim({ usesPoint: false });
      await guardForeground('bấm phím');
      for (const keys of combos) { await host.call('keys', { keys }); await new Promise((r) => setTimeout(r, 60)); }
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
      const now = grant();
      if (name !== 'done' && (now === 'none' || (now === 'view' && !isViewTool(name)))) {
        try { await host.call('release'); } catch { /* nothing was shown */ }
        frame = null;
        return { isError: true, ...text(now === 'none' ? 'Người dùng đã gỡ quyền desktop trong ACVX. Không thao tác hay chụp màn hình được nữa.' : `Người dùng đã đổi quyền desktop sang chỉ xem. Tool "${name}" không dùng được nữa.`) };
      }
      try { return withNotice(await run[name](args ?? {})); } catch (e) { notice = ''; return { isError: true, ...text(e.message) }; }
    },
    stop: () => host.stop?.(),
  };
}

/* ---------------- MCP stdio ---------------- */

function serve() {
  const send = (msg) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);
  if (process.platform !== 'win32') process.stderr.write('acm desktop: chỉ chạy trên Windows\n');
  const desk = createDesktop();
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('close', () => { desk.stop(); process.exit(0); });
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
        return send({ id: msg.id, result: await desk.call(msg.params?.name, msg.params?.arguments) });
      case 'ping':
        return send({ id: msg.id, result: {} });
      default:
        return send({ id: msg.id, error: { code: -32601, message: 'method not found' } });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) serve();
