#!/usr/bin/env node
/*
 * Desktop control on a real Mac: the host (native/desktop-mac) sees the screen, finds, raises, clicks and types into a
 * TextEdit window of its own, and leaves the clipboard as it was. It moves the mouse of the computer it runs on: for a
 * test computer (.github/workflows/mac-desktop.yml), or a Mac you are not using for the minute it takes.
 *   node tools/mac-desktop-check.mjs [--host <acm-desktop>] [--shots <folder>]
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

import { createDesktop, createHost, macHost } from '../src/desktop-mcp.mjs';

const flag = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : null; };
const bin = resolve(flag('host') ?? macHost() ?? 'native/desktop-mac/target/release/acm-desktop');
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'acm-mac-')));
const shots = flag('shots') ? resolve(flag('shots')) : dir;
mkdirSync(shots, { recursive: true });

const lines = [];
let bad = 0;
const note = (s) => { lines.push(s); console.log(s); };
const check = (ok, what, more = '') => { if (!ok) bad += 1; note(`${ok ? 'ok  ' : 'FAIL'} ${what}${more !== '' && !ok ? `: ${typeof more === 'string' ? more : JSON.stringify(more)}` : ''}`); return ok; };
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 10_000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await nap(200); } };
const said = (r) => r.content.filter((c) => c.type === 'text').map((c) => c.text).join(' | ');
/** The colour of one pixel of a picture, by way of an uncompressed copy. */
const pixel = (file, x, y) => {
  const bmp = join(dir, `${basename(file)}.bmp`);
  execFileSync('sips', ['-s', 'format', 'bmp', file, '--out', bmp], { stdio: 'ignore' });
  const b = readFileSync(bmp);
  const [at, w, h, bits] = [b.readUInt32LE(10), b.readInt32LE(18), b.readInt32LE(22), b.readUInt16LE(28)];
  const row = Math.ceil((w * bits) / 32) * 4;
  const o = at + (h > 0 ? h - 1 - y : y) * row + x * (bits / 8);
  return [b[o + 2], b[o + 1], b[o]];
};
const orange = ([r, g, b]) => Math.abs(r - 217) < 45 && Math.abs(g - 119) < 45 && Math.abs(b - 87) < 45;

// a TextEdit you have open is yours: it is not ended, and the window of the check stays in it
const mineToClose = spawnSync('pgrep', ['-x', 'TextEdit']).status !== 0;

let stderr = '';
const host = createHost({ platform: 'win32', spawnFn: () => { const c = spawn(bin, [], { stdio: ['pipe', 'pipe', 'pipe'] }); c.stderr.on('data', (d) => { stderr += d; }); return c; } });
const env = { ACM_DESKTOP_IDLE_MS: '500' };
const desk = createDesktop({ host, env, platform: 'darwin', grant: () => 'control' });
const save = (r, name) => { const i = r.content.find((c) => c.type === 'image'); const f = join(shots, `${name}.jpg`); if (i) writeFileSync(f, Buffer.from(i.data, 'base64')); return i ? f : null; };

async function main() {
  note(`macOS ${execFileSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim()} · ${basename(resolve(bin, '..'))}`);
  const may = await host.call('access');
  note(`permissions: ${JSON.stringify(may)}`);

  let r = await desk.call('screenshot', {});
  const first = save(r, '1-screen');
  check(first && readFileSync(first).length > 5000, 'a picture of the screen', said(r));

  const name = `acm-check-${process.pid}`;
  const file = join(dir, `${name}.txt`);
  writeFileSync(file, '');
  // -F: without the windows TextEdit had open when it last ended
  spawnSync('open', [...(mineToClose ? ['-F'] : []), '-a', 'TextEdit', file]);
  const win = await until(async () => (await host.call('windows')).find((w) => w.title.startsWith(name)), 20_000);
  check(win, 'the TextEdit window is in the list, by its title', (await host.call('windows')).map((w) => `${w.process}: ${w.title}`));
  if (!win) return;
  check(win.names.includes('com.apple.TextEdit'), 'the app is known by its bundle id', win.names);
  r = await desk.call('screenshot', { hwnd: win.hwnd });
  check(save(r, '2-window'), 'a picture of one window', said(r));
  if (!may.control) { note('no Accessibility permission here: the mouse and keyboard were not tried'); return; }

  spawnSync('open', ['-a', 'Finder']);
  await nap(700);
  r = await desk.call('focus_window', { title: name });
  const front = await host.call('foreground');
  check(front.hwnd === win.hwnd, 'focus_window brings it back to the front', [said(r), front]);

  const before = await host.call('human');
  r = await desk.call('screenshot', { max_width: 1000 });
  const scale = Number(/(\d+)×/.exec(said(r))[1]);
  const now = await host.call('window', { hwnd: win.hwnd });
  const main = JSON.parse(execFileSync('osascript', ['-l', 'JavaScript', '-e', 'ObjC.import("AppKit"); const f = $.NSScreen.screens.js[0].frame; JSON.stringify([f.size.width, f.size.height])'], { encoding: 'utf8' }));
  const k = scale / main[0];
  const mid = { x: now.left + now.width / 2, y: now.top + now.height / 2 };
  r = await desk.call('click', { x: mid.x * k, y: mid.y * k });
  const after = await host.call('human');
  check(!r.isError && Math.abs(after.x - mid.x) < 3 && Math.abs(after.y - mid.y) < 3, 'the click lands where the picture says', [said(r), after, mid]);
  check(after.idle >= before.idle, 'the agent\'s own mouse is not taken for your hand', [before, after]);

  const shown = await host.call('overlay');
  check(shown.running && shown.screens >= 1 && /ACVX đang điều khiển/.test(shown.says), 'the frame and the line of text are shown', shown);
  const seen = join(shots, '3-as-you-see-it.png');
  spawnSync('screencapture', ['-x', seen]);
  r = await desk.call('screenshot', { max_width: 2560 });
  const own = save(r, '4-as-the-agent-sees-it');
  check(orange(pixel(seen, 4, 400)), 'you see the frame', pixel(seen, 4, 400));
  check(!orange(pixel(own, 2, 400)), 'the agent does not', pixel(own, 2, 400));

  execFileSync('pbcopy', { input: 'của bạn', env: { ...process.env, LANG: 'en_US.UTF-8' } });
  const text = 'Xin chào, gõ tiếng Việt: as dd ươ\nhàng hai';
  r = await desk.call('type', { text });
  check(!r.isError, 'type', said(r));
  await desk.call('key', { keys: 'enter' });
  await desk.call('type', { text: '12 by key', method: 'keys' });
  r = await desk.call('key', { keys: 'cmd+s' });
  const kept = await until(() => { const t = readFileSync(file, 'utf8'); return t.includes('12 by key') && t; }, 5000);
  check(kept === `${text}\n12 by key`, 'typed, pasted and saved with cmd+s', [said(r), readFileSync(file, 'utf8')]);
  const typed = await host.call('human');
  check(typed.idle >= before.idle, 'nor are the keys it presses', [before, typed]);
  const clip = execFileSync('pbpaste', { encoding: 'utf8', env: { ...process.env, LANG: 'en_US.UTF-8' } });
  check(clip === 'của bạn', 'the clipboard is as it was', clip);
  const was = readFileSync(file, 'utf8');
  r = await host.call('paste', { text: 'NHẦM', into: { hwnd: 1, names: [] } }).then(() => 'pasted', (e) => e.message);
  await desk.call('key', { keys: 'cmd+s' });
  await nap(700);
  check(/vừa đổi/.test(r) && readFileSync(file, 'utf8') === was, 'a paste meant for another window than the one in front does not go in', [r, readFileSync(file, 'utf8')]);
  const back = execFileSync('pbpaste', { encoding: 'utf8', env: { ...process.env, LANG: 'en_US.UTF-8' } });
  check(back === 'của bạn', 'and what you had copied is back', back);
  await desk.call('key', { keys: 'cmd+a backspace' });
  await desk.call('type', { text: 'mới' });
  await desk.call('key', { keys: 'cmd+s' });
  check(await until(() => readFileSync(file, 'utf8') === 'mới', 5000), 'cmd+a and backspace', readFileSync(file, 'utf8'));

  await desk.call('screenshot', { max_width: 1000 });
  r = await desk.call('drag', { x: (now.left + 80) * k, y: (now.top + 12) * k, x2: (now.left + 140) * k, y2: (now.top + 52) * k });
  const moved = await host.call('window', { hwnd: win.hwnd });
  check(moved.left - now.left > 40 && moved.top - now.top > 20, 'dragging the title bar moves the window', [said(r), now, moved]);
  await desk.call('screenshot', { max_width: 1000 });
  r = await desk.call('scroll', { x: mid.x * k, y: mid.y * k, dy: 2 });
  check(!r.isError, 'scroll', said(r));

  spawnSync('open', ['-a', 'Finder']);
  await nap(700);
  r = await desk.call('key', { keys: 'right' });
  check(/giành focus/.test(said(r)) && (await host.call('foreground')).hwnd === win.hwnd, 'another app came to the front: noticed, and taken back', said(r));

  spawnSync('open', ['-a', 'Finder']);
  await nap(700);
  await desk.call('screenshot', {});
  r = await desk.call('key', { keys: 'right' });
  check(!/giành/.test(said(r)), 'another app came to the front and the agent has seen it: no take-over', said(r));

  await desk.call('focus_window', { title: name });
  const kept_away = createDesktop({ host, env: { ...env, ACM_DESKTOP_DENY: 'com.apple.TextEdit' }, platform: 'darwin', grant: () => 'control' });
  r = await kept_away.call('type', { text: 'x' });
  check(/danh sách chặn/.test(said(r)), 'nothing is typed into an app on the list', said(r));

  await desk.call('done');
  check(!(await host.call('overlay')).running, 'done takes the frame away');
}

const over = setTimeout(() => { check(false, 'finished in 90 seconds'); finish(); }, 90_000);
function finish() {
  clearTimeout(over);
  if (stderr.trim()) note(`stderr: ${stderr.trim().slice(-600)}`);
  // what GitHub shows of a run without signing in
  if (process.env.GITHUB_ACTIONS) console.log(`::${bad ? 'error' : 'notice'} title=Mac desktop (${basename(resolve(bin, '..'))})::${lines.join('\n').replace(/%/g, '%25').replace(/\r?\n/g, '%0A').slice(0, 3800)}`);
  host.stop();
  if (mineToClose) spawnSync('pkill', ['-x', 'TextEdit']);
  process.exit(bad ? 1 : 0);
}
try { await main(); } catch (e) { check(false, 'the check itself', e.stack); }
finish();
