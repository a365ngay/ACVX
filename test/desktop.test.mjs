import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { test } from 'node:test';

import { createDesktop, createHost, denyList, desktopMissing, desktopSupported, macHost, parseKeys, toScreen, toolsFor, typeMethod } from '../src/desktop-mcp.mjs';
import { presetServer } from '../src/mcp.mjs';

const SERVER = fileURLToPath(new URL('../src/desktop-mcp.mjs', import.meta.url));

/** A fake host: records calls, answers like host.cs would. */
function fakeHost({ foreground = 'notepad', at = 'notepad', reclaim = { interrupted: false } } = {}) {
  const calls = [];
  const answers = {
    screen: { left: -1920, top: 0, width: 3840, height: 1080 },
    shot: (a) => ({ data: 'AAAA', left: a.left ?? -1920, top: a.top ?? 0, width: 1280, height: 360, scale: 1 / 3 }),
    shotwin: () => ({ data: 'BBBB', left: 0, top: 0, width: 800, height: 600, scale: 1 }),
    windows: [{ hwnd: 11, title: 'Untitled - Notepad', process: 'notepad' }, { hwnd: 22, title: 'Vault - KeePass', process: 'KeePass' }],
    window: (a) => ({ hwnd: a.hwnd, title: a.hwnd === 22 ? 'Vault - KeePass' : 'Untitled - Notepad', process: a.hwnd === 22 ? 'KeePass' : 'notepad', left: 0, top: 0, width: 800, height: 600, minimized: false }),
    focus: (a) => ({ hwnd: a.hwnd, title: 'Untitled - Notepad', process: 'notepad', foreground: true }),
    foreground: { process: foreground },
    at: { process: at },
    reclaim: () => (Array.isArray(reclaim) ? reclaim.shift() ?? { interrupted: false } : reclaim),
  };
  return {
    calls,
    async call(op, args = {}) { calls.push({ op, ...args }); const a = answers[op]; return typeof a === 'function' ? a(args) : (a ?? 'ok'); },
  };
}

test('desktop keys: combos and sequences map to virtual keys, arrows get the extended flag', () => {
  assert.deepEqual(parseKeys('ctrl+s'), [[[0x11, 0], [0x53, 0]]]);
  assert.deepEqual(parseKeys('ctrl+a backspace'), [[[0x11, 0], [0x41, 0]], [[0x08, 0]]]);
  assert.deepEqual(parseKeys('win+r'), [[[0x5b, 1], [0x52, 0]]]);
  assert.deepEqual(parseKeys('shift+Left F5'), [[[0x10, 0], [0x25, 1]], [[0x74, 0]]]);
  assert.deepEqual(parseKeys('ctrl++'), [[[0x11, 0], [0xbb, 0]]]);
  assert.throws(() => parseKeys('ctrl+nope'), /Không biết phím/);
  assert.throws(() => parseKeys('  '), /ít nhất một phím/);
});

test('desktop coordinates: screenshot pixels map back to the screen, outside the picture is refused', () => {
  const f = { left: -1920, top: 0, scale: 1 / 3, width: 1280, height: 360 };
  assert.deepEqual(toScreen(f, 640, 180), { x: 0, y: 540 });
  assert.deepEqual(toScreen(f, 0, 0), { x: -1920, y: 0 });
  assert.throws(() => toScreen(f, 1281, 10), /ngoài ảnh/);
  assert.throws(() => toScreen(null, 1, 1), /screenshot trước/);
});

test('desktop modes: view offers only looking tools; deny list defaults to password managers', () => {
  const full = toolsFor({}).map((t) => t.name);
  assert.ok(['screenshot', 'click', 'type', 'key', 'focus_window'].every((n) => full.includes(n)));
  assert.deepEqual(toolsFor({ ACM_DESKTOP_MODE: 'view' }).map((t) => t.name), ['screenshot', 'list_windows', 'done', 'wait']);
  assert.ok(denyList({}).includes('keepass'));
  assert.deepEqual(denyList({ ACM_DESKTOP_DENY: 'none' }), []);
  assert.deepEqual(denyList({ ACM_DESKTOP_DENY: 'Foo, bar' }), ['foo', 'bar']);
});

test('desktop calls: click needs a screenshot, maps coordinates, and never touches a denied window', async () => {
  const host = fakeHost();
  const d = createDesktop({ host, env: {} });
  const early = await d.call('click', { x: 1, y: 1 });
  assert.equal(early.isError, true);
  assert.match(early.content[0].text, /screenshot trước/);

  const shot = await d.call('screenshot', {});
  assert.equal(shot.content[0].type, 'image');
  await d.call('click', { x: 640, y: 180, double: true });
  assert.deepEqual(host.calls.at(-1), { op: 'click', x: 0, y: 540, button: 'left', count: 2 });

  const locked = createDesktop({ host: fakeHost({ at: 'KeePass', foreground: 'KeePass' }), env: {} });
  await locked.call('screenshot', {});
  assert.match((await locked.call('click', { x: 5, y: 5 })).content[0].text, /danh sách chặn/);
  assert.match((await locked.call('type', { text: 'secret' })).content[0].text, /danh sách chặn/);
  assert.match((await d.call('focus_window', { title: 'keepass' })).content[0].text, /danh sách chặn/);

  const view = createDesktop({ host: fakeHost(), env: { ACM_DESKTOP_MODE: 'view' } });
  assert.match((await view.call('type', { text: 'x' })).content[0].text, /không có/);
});

test('desktop calls: window screenshot draws that window itself, focus by title finds one window', async () => {
  const host = fakeHost();
  const d = createDesktop({ host, env: {} });
  const shot = await d.call('screenshot', { hwnd: 11 });
  assert.deepEqual(host.calls.find((c) => c.op === 'shotwin'), { op: 'shotwin', hwnd: 11, maxWidth: 1280, quality: 70 });
  assert.match(shot.content[1].text, /focus_window trước/, 'not in front: told to focus before acting');
  await d.call('click', { x: 400, y: 300 });
  assert.deepEqual(host.calls.at(-1), { op: 'click', x: 400, y: 300, button: 'left', count: 1 });
  const r = await d.call('focus_window', { title: 'notepad' });
  assert.match(r.content[0].text, /Đã đưa "Untitled - Notepad" lên trước/);
  assert.equal((await d.call('key', { keys: 'ctrl+s' })).isError, undefined);
});

test('desktop preset: one server; control for Claude, where each step is asked, looking for Claude and Codex; view variant sets the mode', { skip: !desktopSupported() && 'no desktop control on this computer' }, () => {
  const s = presetServer('desktop', {});
  assert.equal(s.name, 'desktop');
  assert.deepEqual([s.targets, presetServer('desktop-view', {}).targets], [['claude'], ['claude', 'codex']]);
  assert.ok(s.args[0].endsWith('desktop-mcp.mjs'));
  assert.equal(presetServer('desktop-view', {}).env.ACM_DESKTOP_MODE, 'view');
});

test('desktop MCP over stdio: initialize and tools/list answer without starting PowerShell', async () => {
  const child = spawn(process.execPath, [SERVER], { stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, ACM_DESKTOP_MODE: 'view' } });
  const lines = createInterface({ input: child.stdout });
  const next = () => new Promise((r) => lines.once('line', (l) => r(JSON.parse(l))));
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })}\n`);
  assert.equal((await next()).result.serverInfo.name, 'acm-desktop');
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`);
  assert.deepEqual((await next()).result.tools.map((t) => t.name), ['screenshot', 'list_windows', 'done', 'wait']);
  child.stdin.end();
  await new Promise((r) => child.on('exit', r));
});

test('desktop typing: text with accents is pasted (input methods like UniKey rewrite typed keys)', () => {
  assert.equal(typeMethod('hello world'), 'type');
  assert.equal(typeMethod('gõ tiếng Việt'), 'paste');
  assert.equal(typeMethod('gõ', 'keys'), 'type');
  assert.equal(typeMethod('abc', 'paste'), 'paste');
});

test('desktop take-over: the agent is told, waits, gets its window back; stale coordinates are refused', async () => {
  const host = fakeHost({ reclaim: [{ interrupted: true, mouseMoved: true, input: true, waitedMs: 1600, refocused: 'Notepad' }] });
  const d = createDesktop({ host, env: {} });
  await d.call('screenshot', {});
  const r = await d.call('click', { x: 10, y: 10 });
  assert.match(r.content[0].text, /Người dùng vừa giành quyền \(di chuột\).*1\.6 giây.*đưa lại "Notepad" lên trước, trả chuột về chỗ cũ/);
  assert.match(r.content[1].text, /Đã bấm/);
  assert.equal((await d.call('click', { x: 10, y: 10 })).content.length, 1, 'told once');

  const focusOnly = createDesktop({ host: fakeHost({ reclaim: [{ interrupted: true, to: 'Popup', refocused: 'Notepad', waitedMs: 0 }] }), env: {} });
  assert.match((await focusOnly.call('key', { keys: 'enter' })).content[0].text, /Một cửa sổ khác vừa giành focus \(chuyển sang cửa sổ "Popup"\)\. acm đã lấy lại quyền/);

  const moved = createDesktop({ host: fakeHost({ reclaim: [{ interrupted: true, mouseMoved: true, windowMoved: true }] }), env: {} });
  await moved.call('screenshot', {});
  const m = await moved.call('click', { x: 10, y: 10 });
  assert.equal(m.isError, true);
  assert.match(m.content[0].text, /screenshot lại/);
  assert.match((await moved.call('click', { x: 10, y: 10 })).content[0].text, /screenshot trước/, 'old picture dropped');

  const busy = createDesktop({ host: fakeHost({ reclaim: { interrupted: true, input: true, gaveUp: true } }), env: {} });
  const b = await busy.call('type', { text: 'x' });
  assert.equal(b.isError, true);
  assert.match(b.content[0].text, /chưa dừng sau 30 giây/);
});

test('desktop done: hands the machine back (overlay off) and drops the old picture', async () => {
  const host = fakeHost();
  const d = createDesktop({ host, env: {} });
  await d.call('screenshot', {});
  assert.match((await d.call('done')).content[0].text, /trả máy/);
  assert.equal(host.calls.at(-1).op, 'release');
  assert.match((await d.call('click', { x: 1, y: 1 })).content[0].text, /screenshot trước/);
});

test('desktop glide: you grabbing the mouse mid-move is reported, the agent takes it back and retries once', async () => {
  const host = fakeHost({ reclaim: [{ interrupted: true, mouseMoved: true, input: true, waitedMs: 1500 }] });
  let fails = 1;
  const call = host.call.bind(host);
  host.call = async (op, a) => { if (op === 'click' && fails-- > 0) { host.calls.push({ op: 'click-failed' }); throw new Error('USER_MOUSE'); } return call(op, a); };
  const d = createDesktop({ host, env: {} });
  await d.call('screenshot', {});
  const r = await d.call('click', { x: 10, y: 10 });
  assert.match(r.content[0].text, /giành quyền \(di chuột\)/);
  assert.match(r.content[1].text, /Đã bấm/);
  assert.deepEqual(host.calls.filter((c) => c.op.startsWith('click')).map((c) => c.op), ['click-failed', 'click']);
});

/* ---------------- macOS: the same server, another host ---------------- */

test('desktop on a Mac: keys by number where every keyboard has them, by character elsewhere; ctrl stays ctrl', () => {
  const mac = (s) => parseKeys(s, 'darwin');
  assert.deepEqual(mac('cmd+s'), [[{ mod: 'cmd' }, { char: 's' }]]);
  assert.deepEqual(mac('ctrl+shift+Left enter'), [[{ mod: 'ctrl' }, { mod: 'shift' }, { key: 123 }], [{ key: 36 }]]);
  assert.deepEqual(mac('win+A option+f5'), [[{ mod: 'cmd' }, { char: 'a' }], [{ mod: 'alt' }, { key: 96 }]]);
  assert.deepEqual(mac('cmd++ cmd+plus cmd+-'), [[{ mod: 'cmd' }, { char: '+' }], [{ mod: 'cmd' }, { char: '+' }], [{ mod: 'cmd' }, { char: '-' }]]);
  assert.throws(() => mac('cmd+nope'), /Không biết phím "nope"/);
  assert.throws(() => mac('cmd+ấ'), /Không biết phím/);
});

test('desktop on a Mac: all text is pasted, for an input method rewrites plain letters too; "keys" still types', () => {
  assert.deepEqual([typeMethod('as', 'auto', 'darwin'), typeMethod('as', 'keys', 'darwin'), typeMethod('as')], ['paste', 'type', 'type']);
  const said = (p) => toolsFor({}, p).find((t) => t.name === 'key').description;
  assert.match(said('darwin'), /cmd\+s/);
  assert.match(said('win32'), /ctrl\+s/);
});

test('desktop on a Mac: a kept-away app is known by any of its names, also when it only lies over the window', async () => {
  assert.ok(['securityagent', 'passwords', 'usernotificationcenter', '1password'].every((n) => denyList({}, 'darwin').includes(n)));
  assert.ok(!denyList({}, 'win32').includes('securityagent'));
  const host = fakeHost();
  const at = { process: 'Mật khẩu', names: ['Passwords', 'com.apple.Passwords', 'Mật khẩu'] };
  const front = { process: 'TextEdit', names: ['TextEdit', '1Password'] }; // the panel of a password manager takes the keys
  const call = host.call.bind(host);
  host.call = async (op, a) => (op === 'at' ? at : op === 'foreground' ? front : call(op, a));
  const d = createDesktop({ host, env: {}, platform: 'darwin', grant: () => 'control' });
  await d.call('screenshot', {});
  assert.match((await d.call('click', { x: 5, y: 5 })).content[0].text, /Không bấm vào cửa sổ của Mật khẩu/);
  assert.match((await d.call('type', { text: 'x' })).content[0].text, /danh sách chặn/);
  assert.match((await d.call('key', { keys: 'enter' })).content[0].text, /danh sách chặn/);
  assert.deepEqual(host.calls.filter((c) => ['click', 'type', 'paste', 'keys'].includes(c.op)), []);
});

test('desktop on a Mac: offered only where there is a host; one that macOS has to let look again is started anew', async () => {
  assert.deepEqual([desktopSupported('win32', () => false), desktopSupported('darwin', () => false), desktopSupported('darwin', () => true), desktopSupported('freebsd', () => true)], [true, false, true, false]);
  assert.match(macHost(() => true), /src.desktop.acm-desktop$/, 'the one the app carries comes first');
  await assert.rejects(createHost({ platform: 'freebsd' }).call('ping'), /chỉ chạy trên Windows, macOS và Linux X11/);

  // a stand-in for the host: the first one started is refused the screen, the next one is not
  const { EventEmitter } = await import('node:events');
  const { PassThrough } = await import('node:stream');
  let started = 0;
  const spawnFn = () => {
    const n = ++started;
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: () => setImmediate(() => child.emit('exit', 0)) });
    child.stdout.write('{"ready":true}\n');
    createInterface({ input: child.stdin }).on('line', (l) => {
      const { id, op } = JSON.parse(l);
      child.stdout.write(`${JSON.stringify(op === 'shot' && n === 1 ? { id, error: 'macOS chưa cho', code: 'RESTART' } : { id, result: op })}\n`);
    });
    return child;
  };
  const host = createHost({ spawnFn, platform: 'win32' });
  assert.equal(await host.call('ping'), 'ping');
  await assert.rejects(host.call('shot'), /macOS chưa cho/);
  assert.equal(await host.call('shot'), 'shot');
  await new Promise((r) => setTimeout(r, 20)); // the end of the first one is not taken for the end of the second
  assert.equal(await host.call('ping'), 'ping');
  assert.equal(started, 2);
  host.stop();
});

/* ---------------- Linux ---------------- */

test('desktop on Linux: on an X11 session only; under Wayland it says what to do', () => {
  const why = (env) => desktopMissing('linux', undefined, env);
  assert.equal(why({ DISPLAY: ':0', XDG_SESSION_TYPE: 'x11' }), null);
  assert.equal(why({ DISPLAY: ':1' }), null);
  // the X server Wayland has for old programs shows neither the other windows nor the screen
  assert.match(why({ DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-0' }), /chọn phiên Xorg\/X11/);
  assert.match(why({ DISPLAY: ':0', XDG_SESSION_TYPE: 'wayland' }), /Wayland/);
  for (const env of [{}, { DISPLAY: '' }, { DISPLAY: 'localhost:10.0' }]) assert.match(why(env), /không thấy màn hình X11/);
});

test('desktop on Linux: keys by their X names, all text pasted, password prompts and screen locks kept away from', () => {
  assert.deepEqual(parseKeys('ctrl+shift+Left enter', 'linux'), [[{ mod: 'ctrl' }, { mod: 'shift' }, { sym: 0xff51 }], [{ sym: 0xff0d }]]);
  assert.deepEqual(parseKeys('win+A super f5 ctrl++', 'linux'), [[{ mod: 'super' }, { char: 'a' }], [{ mod: 'super' }], [{ sym: 0xffc2 }], [{ mod: 'ctrl' }, { char: '+' }]]);
  assert.throws(() => parseKeys('ctrl+ấ', 'linux'), /Không biết phím/);
  assert.deepEqual([typeMethod('as', 'auto', 'linux'), typeMethod('as', 'keys', 'linux')], ['paste', 'type']);
  assert.ok(['keepassxc', '1password', 'pinentry-gtk-2', 'gcr-prompter', 'i3lock'].every((n) => denyList({}, 'linux').includes(n)));
  assert.ok(!denyList({}, 'win32').includes('i3lock'));
  assert.match(toolsFor({}, 'linux').find((t) => t.name === 'key').description, /máy Linux/);
});
