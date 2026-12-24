#!/usr/bin/env node
/*
 * Desktop control on a real X server: the host (src/desktop/x11-host.mjs) sees the screen, finds, raises, clicks and
 * types into a Mousepad and an xterm window of its own, and leaves the clipboard as it was. xdotool plays your hand. It
 * moves the mouse of the screen it runs on: for a test computer or a screen of its own, with a window manager:
 *   xvfb-run -a -s "-screen 0 1280x800x24" bash -c 'openbox & node tools/x11-desktop-check.mjs --shots shots'
 * Needs mousepad, xterm, xclip, xdotool and ImageMagick.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { createDesktop, createHost, desktopMissing } from '../src/desktop-mcp.mjs';

const flag = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : null; };
const dir = mkdtempSync(join(tmpdir(), 'acm-x11-'));
const shots = resolve(flag('shots') ?? dir);
mkdirSync(shots, { recursive: true });

const lines = [], started = [];
let bad = 0, label = 'X11';
const note = (s) => { lines.push(s); console.log(s); };
const check = (ok, what, more = '') => { if (!ok) bad += 1; note(`${ok ? 'ok  ' : 'FAIL'} ${what}${more !== '' && !ok ? `: ${typeof more === 'string' ? more : JSON.stringify(more)}` : ''}`); return ok; };
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await nap(150); } };
const said = (r) => r.content.filter((c) => c.type === 'text').map((c) => c.text).join(' | ');
const start = (cmd, args) => { const c = spawn(cmd, args, { stdio: 'ignore' }); started.push(c); return c; };
const hand = (...args) => spawnSync('xdotool', args.map(String), { encoding: 'utf8' }).stdout.trim();
const copy = (text, where = 'clipboard') => spawnSync('xclip', ['-selection', where, '-i'], { input: text, stdio: ['pipe', 'ignore', 'ignore'] });
const copied = (where = 'clipboard') => spawnSync('xclip', ['-selection', where, '-o'], { encoding: 'utf8', timeout: 3000 }).stdout;
const screen = (name) => { const f = join(shots, `${name}.png`); execFileSync('import', ['-window', 'root', f]); return f; };
const pixel = (file, x, y) => execFileSync('convert', [file, '-format', `%[fx:round(255*p{${x},${y}}.r)] %[fx:round(255*p{${x},${y}}.g)] %[fx:round(255*p{${x},${y}}.b)]`, 'info:'], { encoding: 'utf8' }).split(' ').map(Number);
const orange = ([r, g, b]) => Math.abs(r - 217) < 45 && Math.abs(g - 119) < 45 && Math.abs(b - 87) < 45;
const text = (f) => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };

const host = createHost({ platform: 'linux' });
const env = { ACM_DESKTOP_IDLE_MS: '500' };
const desk = createDesktop({ host, env, platform: 'linux', grant: () => 'control' });
const save = (r, name) => { const i = r.content.find((c) => c.type === 'image'); const f = join(shots, `${name}.jpg`); if (i) writeFileSync(f, Buffer.from(i.data, 'base64')); return i ? f : null; };
const open = async (cmd, args, title) => { start(cmd, args); return until(async () => (await host.call('windows')).find((w) => w.title.includes(title)), 15_000); };

async function main() {
  check(desktopMissing() === null, 'offered here', desktopMissing());
  const wm = spawnSync('xprop', ['-root', '_NET_SUPPORTING_WM_CHECK'], { encoding: 'utf8' }).stdout.match(/0x[0-9a-f]+/)?.[0];
  label = wm ? (spawnSync('xprop', ['-id', wm, '_NET_WM_NAME'], { encoding: 'utf8' }).stdout.match(/"(.*)"/)?.[1] ?? 'a window manager') : 'no window manager';
  note(`window manager: ${label}`);
  copy('của bạn');
  copy('bôi đen', 'primary');

  const name = `acm-check-${process.pid}`, file = join(dir, `${name}.txt`);
  writeFileSync(file, '');
  const win = await open('mousepad', [file], name);
  check(win, 'the editor\'s window is in the list, by its title', (await host.call('windows')).map((w) => `${w.process}: ${w.title}`));
  if (!win) return;
  check(win.names.includes('mousepad') && win.pid > 1, 'the program is known by its file', win);
  let r = await desk.call('screenshot', {});
  check(readFileSync(save(r, '1-screen')).length > 5000, 'a picture of the screen', said(r));
  r = await desk.call('screenshot', { hwnd: win.hwnd });
  check(save(r, '2-window'), 'a picture of one window', said(r));

  const log = join(dir, 'typed.txt');
  const term = await open('xterm', ['-u8', '-T', `${name}-term`, '-geometry', '60x10+700+500', '-e', 'bash', '-c', `IFS= read -r a; printf %s "$a" > ${log}; sleep 60`], `${name}-term`);
  check(term, 'a terminal beside it');
  r = await desk.call('focus_window', { title: `${name}.txt` });
  check((await host.call('foreground')).hwnd === win.hwnd, 'focus_window brings the editor back to the front', said(r));
  hand('windowminimize', win.hwnd);
  await nap(500);
  check((await host.call('window', { hwnd: win.hwnd })).minimized, 'minimized is seen');
  await desk.call('focus_window', { hwnd: win.hwnd });
  check(!(await host.call('foreground')).minimized && (await host.call('foreground')).hwnd === win.hwnd, 'and brought back', await host.call('foreground'));

  const before = await host.call('human');
  r = await desk.call('screenshot', { max_width: 1000 });
  const k = 1000 / Number(hand('getdisplaygeometry').split(' ')[0]);
  const now = await host.call('window', { hwnd: win.hwnd });
  const mid = { x: now.left + now.width / 2, y: now.top + now.height / 2 };
  r = await desk.call('click', { x: mid.x * k, y: mid.y * k });
  const after = await host.call('human');
  check(!r.isError && Math.abs(after.x - mid.x) < 3 && Math.abs(after.y - mid.y) < 3, 'the click lands where the picture says', [said(r), after, mid]);
  check(before.watching && after.idle >= before.idle, 'the agent\'s own mouse is not taken for your hand', [before, after]);

  const shown = await host.call('overlay');
  check(shown.running && /ACVX đang điều khiển/.test(shown.says), 'the frame and the line of text are shown', shown);
  await nap(300);
  const seen = pixel(screen('3-as-you-see-it'), 2, 400);
  const own = pixel(save(await desk.call('screenshot', { max_width: 2560 }), '4-as-the-agent-sees-it'), 2, 400);
  check(orange(seen), 'you see the frame', seen);
  check(!orange(own), 'the agent does not', own);
  check(orange(pixel(screen('5-after-the-picture'), 2, 400)), 'it is back after the picture');

  const want = 'Xin chào, gõ tiếng Việt: as dd ươ\nhàng hai';
  r = await desk.call('type', { text: want });
  check(/clipboard cũ đã được trả lại/.test(said(r)), 'type', said(r));
  await desk.call('key', { keys: 'enter' });
  r = await desk.call('type', { text: '12 By key ơ!', method: 'keys' });
  check(!r.isError, 'type by keys', said(r));
  await desk.call('key', { keys: 'ctrl+s' });
  const kept = await until(() => text(file).includes('!') && text(file), 5000);
  check(kept && kept.trimEnd() === `${want}\n12 By key ơ!`, 'typed, pasted and saved with ctrl+s', text(file));
  check((await host.call('human')).idle >= before.idle, 'nor are the keys it presses');
  check(copied() === 'của bạn', 'the clipboard is as it was', copied());
  check(copied('primary') === 'bôi đen', 'and what was selected', copied('primary'));
  await desk.call('key', { keys: 'ctrl+a backspace' });
  await desk.call('type', { text: 'mới' });
  await desk.call('key', { keys: 'ctrl+s' });
  check(await until(() => text(file).trimEnd() === 'mới', 5000), 'ctrl+a and backspace', text(file));

  await desk.call('screenshot', { max_width: 1000 });
  r = await desk.call('drag', { x: (now.left + 120) * k, y: (now.top + 10) * k, x2: (now.left + 180) * k, y2: (now.top + 60) * k });
  const moved = await host.call('window', { hwnd: win.hwnd });
  check(moved.left - now.left > 40 && moved.top - now.top > 20, 'dragging the title bar moves the window', [said(r), now, moved]);
  await desk.call('screenshot', { max_width: 1000 });
  r = await desk.call('scroll', { x: mid.x * k, y: mid.y * k, dy: 2 });
  check(!r.isError, 'scroll', said(r));

  hand('windowactivate', '--sync', term.hwnd);
  await nap(400);
  r = await desk.call('key', { keys: 'right' });
  check(/giành focus/.test(said(r)) && (await host.call('foreground')).hwnd === win.hwnd, 'another window came to the front: noticed, and taken back', said(r));
  hand('windowactivate', '--sync', term.hwnd);
  await nap(400);
  await desk.call('screenshot', {});
  r = await desk.call('type', { text: 'vào terminal: ăn ưa' });
  check(!/giành/.test(said(r)), 'another one came to the front and the agent has seen it: no take-over', said(r));
  await desk.call('key', { keys: 'enter' });
  check(await until(() => text(log), 3000) === 'vào terminal: ăn ưa', 'pasted into a terminal', text(log));

  hand('mousemove', 30, 300);
  r = await desk.call('key', { keys: 'right' });
  check(/giành quyền \(di chuột\)/.test(said(r)), 'your hand on the mouse is noticed, though sent the way the agent sends its own', said(r));
  const hold = setTimeout(() => hand('mousemove', 500, 60), 150);
  await desk.call('screenshot', { max_width: 1000 });
  r = await desk.call('move', { x: 900, y: 500 });
  clearTimeout(hold);
  check(!r.isError, 'you take it half way: waits, then goes on', said(r));

  await desk.call('focus_window', { hwnd: win.hwnd });
  const away = createDesktop({ host, env: { ...env, ACM_DESKTOP_DENY: 'mousepad' }, platform: 'linux', grant: () => 'control' });
  r = await away.call('type', { text: 'x' });
  check(/danh sách chặn/.test(said(r)), 'nothing is typed into a program on the list', said(r));
  await away.call('screenshot', { max_width: 1000 });
  const at = await host.call('window', { hwnd: win.hwnd });
  r = await away.call('click', { x: (at.left + 60) * k, y: (at.top + at.height - 40) * k });
  check(/danh sách chặn/.test(said(r)), 'nor clicked', said(r));

  await desk.call('done');
  await nap(200);
  check(!orange(pixel(screen('6-done'), 2, 400)), 'done takes the frame away');

  // what you had copied outlives the host, which ends once you copy something else
  const running = () => spawnSync('pgrep', ['-f', 'x11-host.mjs']).status === 0;
  host.stop();
  await nap(500);
  check(copied() === 'của bạn', 'what you had copied is there after the host was stopped', copied());
  copy('khác');
  check(await until(() => !running(), 6000), 'and then it ends');
}

const over = setTimeout(() => { check(false, 'finished in 100 seconds'); finish(); }, 100_000);
function finish() {
  clearTimeout(over);
  // what GitHub shows of a run without signing in
  if (process.env.GITHUB_ACTIONS) console.log(`::${bad ? 'error' : 'notice'} title=X11 desktop (${label})::${lines.join('\n').replace(/%/g, '%25').replace(/\r?\n/g, '%0A').slice(0, 3800)}`);
  host.stop();
  for (const c of started) c.kill();
  process.exit(bad ? 1 : 0);
}
try { await main(); } catch (e) { check(false, 'the check itself', e.stack); }
finish();
