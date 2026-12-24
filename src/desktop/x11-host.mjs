#!/usr/bin/env node
/*
 * Sees and drives the desktop on Linux with X11, for desktop-mcp.mjs: one request a line in, one reply a line out, the
 * same as host.cs on Windows and native/desktop-mac on macOS. It talks to the X server itself (x11.mjs): nothing to
 * build or install. Under Wayland it refuses: programs there may neither see nor touch one another's windows, and the X
 * server that is there for old programs knows of those only.
 */
import { execFile } from 'node:child_process';
import { readFileSync, readlinkSync } from 'node:fs';
import { basename } from 'node:path';
import { createInterface } from 'node:readline';

import { leave } from '../leave.mjs';
import { jpeg, toRgb } from './jpeg.mjs';
import { Clip } from './x11-clip.mjs';
import { Input, nap } from './x11-input.mjs';
import { DOING, Overlay } from './x11-overlay.mjs';
import { pack, X11, XError } from './x11.mjs';

const GONE = 'Không thấy cửa sổ này (đã đóng?)';
const SHIFT_INSERT = [{ mod: 'shift' }, { sym: 0xff63 }];
const wayland = () => { throw new Error('Phiên này chạy Wayland: các ứng dụng không được nhìn hay chạm vào cửa sổ của nhau. Chọn phiên Xorg/X11 ở màn hình đăng nhập rồi mở lại ACVX.'); };

let x, overlay, input, clip, randr, res;

/* ---------- who a window belongs to ---------- */

// these run a program that is not themselves
const RUNS_OTHERS = /^(python|perl|ruby|node|mono|java|wine|electron|gjs|bash$|sh$|dash$)/;
const read = (file) => { try { return readFileSync(file, 'utf8'); } catch { return ''; } };
/** Every name a process goes by: the file that runs, what it calls itself, the script it runs. */
export function processNames(pid, proc = '/proc') {
  if (!pid) return [];
  let exe = '';
  try { exe = basename(readlinkSync(`${proc}/${pid}/exe`).replace(/ \(deleted\)$/, '')); } catch { /* another user's */ }
  const args = read(`${proc}/${pid}/cmdline`).split('\0').filter(Boolean);
  const script = RUNS_OTHERS.test(exe) ? args.slice(1).find((a) => !a.startsWith('-')) : null;
  const names = [exe, read(`${proc}/${pid}/comm`).trim(), args[0] && basename(args[0]), script && basename(script)].filter(Boolean);
  return [...new Set(names.flatMap((n) => [n, n.replace(/\.(exe|py|js|jar|bin|AppImage)$/i, '')]))];
}

/** The process that made this window, as the X server knows it: what a window says of itself may be of a container's own numbering. */
async function pidsOf(id) {
  const said = (await x.numbers(id, '_NET_WM_PID'))[0];
  const pids = new Set(said ? [said] : []);
  if (res) {
    const r = await x.ask(res.op, 4, pack('III', 1, id, 2)).catch((e) => { if (e instanceof XError) return null; throw e; });
    if (r?.readUInt32LE(8) && r.readUInt32LE(40) >= 4) return [r.readUInt32LE(44), ...pids];
  }
  return [...pids];
}

/* ---------- windows ---------- */

const clients = async () => { const l = await x.numbers(x.root, '_NET_CLIENT_LIST_STACKING'); return l.length ? l : x.numbers(x.root, '_NET_CLIENT_LIST'); };
/** Without a window manager that keeps a list: what is on the screen. */
async function top() {
  const list = await clients();
  if (list.length) return list;
  const { list: all } = await x.children(x.root);
  const shown = await Promise.all(all.map(async (id) => { const p = await x.place(id).catch(() => null); return p?.shown && p.drawn && !p.free && id; }));
  return shown.filter(Boolean);
}

async function focused() { const w = (await x.ask(43, 0)).readUInt32LE(8); return w > 1 && w !== x.root ? w : 0; }
/** The window of the list this one is, or is in. */
async function clientOf(id, list) {
  for (let w = id; w && w !== x.root;) { if (list.includes(w)) return w; w = (await x.children(w).catch(() => null))?.parent ?? 0; }
  return 0;
}
async function frontId() {
  const [active] = await x.numbers(x.root, '_NET_ACTIVE_WINDOW');
  if (active) return active;
  const f = await focused();
  return f ? clientOf(f, await top()) : 0;
}

/** The window with its frame, without the shadow that some programs draw round themselves. */
async function box(id) {
  const [p, frame, shadow] = await Promise.all([x.place(id), x.numbers(id, '_NET_FRAME_EXTENTS'), x.numbers(id, '_GTK_FRAME_EXTENTS')]);
  const [l, r, t, b] = [0, 1, 2, 3].map((i) => (frame[i] ?? 0) - (shadow[i] ?? 0));
  return { ...p, client: p, left: p.left - l, top: p.top - t, width: p.width + l + r, height: p.height + t + b };
}
async function describe(id, front) {
  const b = await box(id).catch((e) => { throw e instanceof XError ? new Error(GONE) : e; });
  const [name, old, cls, state, pids] = await Promise.all([x.words(id, '_NET_WM_NAME'), x.words(id, 'WM_NAME'), x.words(id, 'WM_CLASS'), x.numbers(id, '_NET_WM_STATE'), pidsOf(id)]);
  const names = [...cls.split('\0').filter(Boolean), ...pids.flatMap((p) => processNames(p))];
  const process = cls.split('\0')[1] || names[0] || '?';
  return { hwnd: id, title: (name || old).replace(/\0+$/, '') || process, process, names: [...new Set(names)], pid: pids[0] ?? 0,
    left: b.left, top: b.top, width: b.width, height: b.height, minimized: !b.shown || state.includes(await x.atom('_NET_WM_STATE_HIDDEN')), foreground: id === front };
}
async function list() {
  const front = await frontId(), aside = await Promise.all(['_NET_WM_WINDOW_TYPE_DOCK', '_NET_WM_WINDOW_TYPE_DESKTOP'].map((n) => x.atom(n)));
  const all = await Promise.all((await top()).reverse().map(async (id) => ((await x.numbers(id, '_NET_WM_WINDOW_TYPE')).some((t) => aside.includes(t)) ? null : describe(id, front).catch(() => null))));
  return all.filter(Boolean);
}

/** The window directly on the screen that gets a click here, by the server's own reckoning (shapes, windows that let clicks through). */
const hit = async (from, into, px, py) => (await x.ask(40, 0, pack('IIhh', from, into, px, py))).readUInt32LE(8);
async function at(px, py) {
  const outer = await hit(x.root, x.root, px, py);
  const none = { hwnd: 0, title: '', process: '', names: [], pid: 0, left: 0, top: 0, width: 0, height: 0, minimized: false, foreground: false };
  if (!outer) return none;
  const known = await top();
  for (let w = outer, deep = 0; w && deep < 8; deep += 1) {
    if (known.includes(w)) return describe(w, await frontId());
    w = await hit(x.root, w, px, py).catch(() => 0);
  }
  return describe(outer, 0).catch(() => none); // a menu, a list that dropped down, a screen lock
}

/** Who gets the keys: the window in front, and whoever has the keyboard, or lies over the whole screen, besides. */
async function foreground() {
  const front = await frontId(), f = await focused();
  const win = front ? await describe(front, front).catch(() => null) : null;
  const names = new Set(win?.names ?? []);
  for (const pid of f ? await pidsOf(f) : []) processNames(pid).forEach((n) => names.add(n));
  const [m] = await monitors(), over = await at(m.left + Math.round(m.width / 2), m.top + Math.round(m.height / 2));
  if (over.hwnd && over.width >= m.width && over.height >= m.height && !(await top()).includes(over.hwnd)) over.names.forEach((n) => names.add(n));
  if (!win && !f && !names.size) throw new Error('Không có cửa sổ nào ở trước');
  return { ...(win ?? { hwnd: f, title: '', process: [...names][0] ?? '', pid: 0, foreground: true }), names: [...names] };
}

/** Right before the keys: is it still the window that was looked at (desktop-mcp.mjs, guardForeground), with nobody new at the keyboard? */
async function still(into) {
  if (!into) return;
  const now = await foreground().catch(() => null);
  if (now?.hwnd !== into.hwnd || now.names.some((n) => !into.names.includes(n))) throw new Error('Chưa gửi phím: cửa sổ nhận bàn phím vừa đổi. Chụp lại màn hình rồi quyết định tiếp.');
}

async function focus(id) {
  await describe(id, 0);
  const managed = (await x.numbers(x.root, '_NET_SUPPORTING_WM_CHECK')).length > 0;
  for (let i = 0; i < 2; i += 1) {
    // 2: asked for by you, not by the program itself, so the window manager does not hold it back
    if (managed) await x.request(id, '_NET_ACTIVE_WINDOW', 2, 0, 0);
    else { x.tell(12, 0, pack('IHxxI', id, 0x40, 0)); x.tell(42, 2, pack('II', id, 0)); }
    for (let n = 0; n < 15; n += 1) { await nap(50); if (await frontId() === id && (await x.place(id).catch(() => null))?.shown) { await nap(120); return describe(id, id); } }
  }
  return describe(id, await frontId());
}

/* ---------- pictures ---------- */

async function monitors() {
  const whole = [{ left: 0, top: 0, width: x.width, height: x.height, primary: true }];
  if (!randr) return whole;
  const r = await x.ask(randr.op, 42, pack('IBxxx', x.root, 1));
  const all = [];
  let o = 32;
  for (let n = r.readUInt32LE(12); n > 0; n -= 1) {
    const m = { name: r.readUInt32LE(o), primary: !!r[o + 4], left: r.readInt16LE(o + 8), top: r.readInt16LE(o + 10), width: r.readUInt16LE(o + 12), height: r.readUInt16LE(o + 14) };
    if (m.width && m.height) all.push(m);
    o += 24 + r.readUInt16LE(o + 6) * 4;
  }
  return all.length ? all.sort((p, q) => q.primary - p.primary) : whole;
}

async function picture(window, area, origin, { maxWidth, quality }) {
  const image = await x.image(window, area.left - origin.left, area.top - origin.top, area.width, area.height);
  const p = toRgb(image, x.colours, maxWidth > 0 ? Math.min(maxWidth, area.width) : area.width);
  return { data: jpeg(p.rgb, p.width, p.height, quality || 70).toString('base64'), left: area.left, top: area.top, width: p.width, height: p.height, scale: p.width / area.width };
}
/** The part of it that is on the screen: the server gives no other. */
async function onScreen(a) {
  const g = await x.ask(14, 0, pack('I', x.root)); // it may have another size than at the start
  const left = Math.max(0, a.left), topmost = Math.max(0, a.top);
  const width = Math.min(g.readUInt16LE(16), a.left + a.width) - left, height = Math.min(g.readUInt16LE(18), a.top + a.height) - topmost;
  if (width < 1 || height < 1) throw new Error('Cửa sổ nằm ngoài màn hình');
  return { left, top: topmost, width, height };
}
async function shot(a) {
  const all = await monitors(), left = Math.min(...all.map((m) => m.left)), upper = Math.min(...all.map((m) => m.top));
  const area = { left, top: upper, width: Math.max(...all.map((m) => m.left + m.width)) - left, height: Math.max(...all.map((m) => m.top + m.height)) - upper };
  return picture(x.root, await onScreen(area), { left: 0, top: 0 }, a);
}
async function shotWindow(a) {
  const b = await box(a.hwnd).catch(() => { throw new Error(GONE); });
  if (!b.shown) throw new Error('Cửa sổ đang thu nhỏ hoặc ở màn hình làm việc khác: focus_window trước rồi chụp.');
  // one that is covered: its own content, which a server with a compositor keeps
  if (await frontId() !== a.hwnd && await composited()) return picture(a.hwnd, await onScreen(b.client), b.client, a);
  return picture(x.root, await onScreen(b), { left: 0, top: 0 }, a);
}
const composited = async () => (await x.ask(23, 0, pack('I', await x.atom('_NET_WM_CM_S0')))).readUInt32LE(8) !== 0;

/* ---------- you taking over: notice it, wait, take the window and the mouse back. As Reclaim in host.cs ---------- */

let left = null;
const frontWindow = async () => { const id = await frontId(); return id ? describe(id, id).catch(() => null) : null; };
async function mark() {
  await nap(30); // let the programs take in what was just sent
  await input.settled();
  left = { when: Date.now(), cursor: await x.pointer(), window: await frontWindow() };
}
/** The agent has just looked: what it saw in front is what it goes on with. A program it started comes up a moment later. */
async function seen() { if (left && input.idle() >= Date.now() - left.when) left.window = await frontWindow(); }

async function reclaim({ idleMs, maxWaitMs }) {
  if (!left) return { interrupted: false };
  const was = left.window, passed = Date.now() - left.when, now = await x.pointer(), front = await frontWindow();
  const hands = input.idle() < passed;
  let moved = Math.abs(now.x - left.cursor.x) > 3 || Math.abs(now.y - left.cursor.y) > 3;
  // it moved but no hand touched the mouse (some other program): just put it back
  if (moved && input.mouseIdle() >= passed) { input.place(left.cursor.x, left.cursor.y); moved = false; }
  const switched = (front?.hwnd ?? 0) !== (was?.hwnd ?? 0);
  if (!hands && !moved && !switched) return { interrupted: false };
  const r = { interrupted: true, mouseMoved: moved, input: hands, ...(switched ? { from: was?.title ?? '', to: front?.title ?? '' } : {}) };
  const start = Date.now();
  overlay.paused(true);
  try {
    while (input.idle() < (idleMs || 1500)) {
      if (input.stopped) throw new Error('STOPPED');
      if (Date.now() - start > (maxWaitMs || 30_000)) return { ...r, gaveUp: true };
      await nap(100);
    }
  } finally { overlay.paused(false); }
  r.waitedMs = Date.now() - start;
  if (was) {
    let is = await describe(was.hwnd, 0).catch(() => null);
    if (!is) r.windowClosed = true;
    else {
      if (await frontId() !== was.hwnd) { is = await focus(was.hwnd); r.refocused = was.title; }
      r.windowMoved = ['left', 'top', 'width', 'height'].some((k) => is[k] !== was[k]);
    }
  }
  input.place(left.cursor.x, left.cursor.y);
  await mark();
  return r;
}

/* ---------- requests ---------- */

let lock = { at: 0, on: false };
/** A locked screen, as the session's own manager knows it. */
async function unlocked() {
  if (Date.now() - lock.at > 2000) {
    const out = await new Promise((ok) => execFile('loginctl', ['show-session', process.env.XDG_SESSION_ID || 'auto', '-p', 'LockedHint', '--value'], { timeout: 1500 }, (e, s) => ok(e ? '' : s)));
    lock = { at: Date.now(), on: out.trim() === 'yes' };
  }
  if (lock.on) throw new Error('Màn hình đang khoá: chờ người dùng mở khoá.');
}

const STEPS = {
  focus: (a) => focus(a.hwnd),
  move: (a) => input.glide(a.x, a.y),
  click: (a) => input.click(a.x, a.y, a.button, a.count),
  drag: (a) => input.drag(a.x, a.y, a.x2, a.y2),
  scroll: (a) => input.scroll(a.x, a.y, a.dx || 0, a.dy || 0),
  type: async (a) => { await still(a.into); return input.type(String(a.text)); },
  paste: async (a) => clip.paste(String(a.text), async () => { await still(a.into); await input.press(SHIFT_INSERT); }, await focused() || await frontId()),
  keys: async (a) => { await still(a.into); return input.press(a.keys ?? []); },
};
const LOOKS = { windows: list, window: async (a) => describe(a.hwnd, await frontId()), foreground, at: (a) => at(a.x, a.y), reclaim };

async function answer(op, a) {
  if (op === 'ping') return 'pong';
  if (op === 'access') return { screen: true, control: true, composited: await composited() };
  if (op === 'overlay') return { running: overlay.shown, says: overlay.says, windows: [...overlay.own] };
  if (op === 'human') return input.state();
  if (op === 'release') { overlay.hide(); await x.sync(); left = null; return 'ok'; }
  await unlocked();
  if (Object.hasOwn(LOOKS, op)) return LOOKS[op](a);
  if (op === 'shot' || op === 'shotwin') {
    await overlay.aside();
    try { return await (op === 'shot' ? shot(a) : shotWindow(a)); } finally {
      await overlay.activity(DOING[op]);
      overlay.back();
      if (op === 'shot') await seen();
    }
  }
  if (!Object.hasOwn(STEPS, op)) throw new Error(`unknown op ${op}`);
  await overlay.activity(DOING[op]);
  let taken = false;
  try { return (await STEPS[op](a)) ?? 'ok'; } catch (e) { taken = e.message === 'USER_MOUSE'; throw e; } finally {
    // where the agent left things, also after a step that failed half way: the next one compares with it
    if (!taken) await mark();
  }
}

/** Not an X server with the whole desktop on it but the one Wayland has for old programs. */
async function forOldPrograms() {
  if (process.env.WAYLAND_DISPLAY || process.env.XDG_SESSION_TYPE === 'wayland' || await x.extension('XWAYLAND')) return true;
  if (!randr) return false;
  return (await Promise.all((await monitors()).map((m) => (m.name ? x.atomName(m.name) : '')))).some((n) => /^XWAYLAND/i.test(n));
}

async function main() {
  x = await X11.open();
  x.onEnd = (e) => { process.stderr.write(`${e.message}\n`); leave(1); };
  [randr, res] = [await x.extension('RANDR'), await x.extension('X-Resource')];
  if (randr) { const v = await x.ask(randr.op, 0, pack('II', 1, 5)); if (v.readUInt32LE(8) === 1 && v.readUInt32LE(12) < 5) randr = null; }
  if (res) { const v = await x.ask(res.op, 0, pack('BBxx', 1, 2)); if (v.readUInt16LE(8) === 1 && v.readUInt16LE(10) < 2) res = null; }
  if (await forOldPrograms()) wayland();
  overlay = await Overlay.start(x, monitors);
  overlay.settle = await composited() ? 120 : 60;
  input = await Input.start(x, overlay);
  clip = await Clip.start(x);
  x.onEvent = (kind, m) => { if (kind === 35) { if (m[1] === input.xi?.op) input.event(m); } else clip.event(kind, m); };
  await x.sync();

  const say = (v) => process.stdout.write(`${JSON.stringify(v)}\n`);
  let last = Promise.resolve(); // one after another, in the order they came
  const lines = createInterface({ input: process.stdin });
  lines.on('line', (line) => {
    let q;
    try { q = JSON.parse(line); } catch { return; }
    last = last.then(async () => { try { say({ id: q.id, result: await answer(q.op, q) }); } catch (e) { say({ id: q.id, error: e.message }); } });
  });
  lines.on('close', () => {
    input.stopped = true; // you stopped the agent: what it is in the middle of ends here too
    last.then(async () => { overlay.hide(); await x.sync(); process.stdout.destroy(); await clip.leave(); leave(0); });
  });
  say({ ready: true });
}

if (process.argv[1] && basename(process.argv[1]) === 'x11-host.mjs') main().catch((e) => { process.stderr.write(`${e.message}\n`); process.exitCode = 1; x?.close(); leave(1); });
