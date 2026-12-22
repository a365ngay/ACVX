/*
 * Android emulators for the tests. `emulator` and `adb` are answered here (createDesk and createAndroid take them
 * as `proc`), the control port is a small HTTP/2 server, and each emulator's process is a real one that does
 * nothing, so that one closing is seen the way the real one is. The texts are what emulator 36 with Android 15
 * printed.
 */
import { spawn } from 'node:child_process';
import { closeSync, constants, mkdirSync, openSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http2';
import { join } from 'node:path';

import { fields } from '../src/mobile/emulator-api.mjs';
import { makePng } from '../src/icon.mjs';

import { pidsToEnd } from './helpers.mjs';

const EXE = process.platform === 'win32' ? '.exe' : '';
const FLAGS = ['checkable', 'checked', 'clickable', 'enabled', 'focusable', 'focused', 'scrollable', 'long-clickable', 'password', 'selected'];
const xml = (s) => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('\n', '&#10;');

/** One box of a screen as uiautomator prints it. `is`: its flags, as 'clickable checked'. */
export function node([x, y, x2, y2], { as = 'FrameLayout', text = '', desc = '', id = '', app = 'com.demo', is = '' } = {}, ...inside) {
  const on = new Set(is.split(' '));
  const flags = FLAGS.map((f) => `${f}="${f === 'enabled' ? !on.has('disabled') : on.has(f)}"`).join(' ');
  const head = `<node index="0" text="${xml(text)}" resource-id="${id && `${app}:id/${id}`}" class="android.widget.${as}" package="${app}" content-desc="${xml(desc)}" ${flags} bounds="[${x},${y}][${x2},${y2}]"`;
  return inside.length ? `${head}>${inside.join('')}</node>` : `${head} />`;
}
export const screen = (nodes, rotation = 0) => `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="${rotation}">${[nodes].flat().join('')}</hierarchy>`;

export function fakeAndroid(root) {
  const sdk = join(root, 'sdk');
  const avds = join(root, 'avd');
  const notes = join(root, ...(process.platform === 'darwin' ? ['Library', 'Caches', 'TemporaryItems'] : ['local', 'Temp']), 'avd', 'running');
  for (const d of [join(sdk, 'emulator'), join(sdk, 'platform-tools'), avds, notes]) mkdirSync(d, { recursive: true });
  for (const f of [`emulator/emulator${EXE}`, `platform-tools/adb${EXE}`]) writeFileSync(join(sdk, f), '');
  if (process.platform === 'darwin') process.env.HOME = root; // where the emulator's notes are looked for there
  const env = { ...process.env, ANDROID_HOME: sdk, ANDROID_AVD_HOME: avds, LOCALAPPDATA: join(root, 'local'), XDG_RUNTIME_DIR: join(root, 'local', 'Temp') };
  const phones = new Map(); // avd -> phone
  const started = []; // the command lines `emulator` was called with
  const pids = pidsToEnd();
  const servers = new Map(); // control port -> its connections

  /** A new emulator on this computer, closed. */
  function add(avd, { name = avd.replaceAll('_', ' '), ...more } = {}) {
    const dir = join(avds, `${avd}.avd`);
    mkdirSync(join(dir, 'hardware-qemu.ini.lock'), { recursive: true });
    writeFileSync(join(avds, `${avd}.ini`), `avd.ini.encoding=UTF-8\r\npath=${dir}\r\npath.rel=avd\\${avd}.avd\r\ntarget=android-35\r\n`);
    writeFileSync(join(dir, 'config.ini'), `AvdId=${avd}\navd.ini.displayname = ${name}\nhw.gpu.mode = host\nimage.sysdir.1 = system-images\\android-35\\google_apis\\x86_64\\\n`);
    const p = {
      id: `avd:${avd}`, avd, dir, serial: `emulator-${5554 + phones.size * 2}`, token: `t0ken-${avd}`, child: null,
      w: 720, h: 1280, turn: 0, keyboard: null, front: 'com.demo', xml: screen(node([0, 0, 720, 1280])), apps: ['com.demo/.Main', 'com.android.settings/.Settings'],
      up: true, hangs: false, refuses: null, switchesOff: true, offMs: 0, nameless: false, // `up`: Android has started; `hangs`: nothing answers; `refuses`: what it says instead of starting; `nameless`: its number is not written yet
      did: [], touches: [], clipboard: null, asked: 0, onDo: null, ...more,
    };
    phones.set(avd, p);
    return p;
  }

  function run(p, stdio) {
    p.child = spawn(process.execPath, ['-e', p.refuses ? `console.log(${JSON.stringify(p.refuses)})` : 'setInterval(() => {}, 1e6)', 'qemu-system-fake', '-avd', p.avd], { stdio, windowsHide: true });
    if (p.refuses) return p.child;
    pids.add(p.child.pid);
    p.letGo?.();
    if (EXE) { // a file it keeps to itself while it runs
      let fd = openSync(join(p.dir, 'multiinstance.lock'), constants.O_RDWR | constants.O_CREAT | 0x10000000);
      p.letGo = () => { if (fd !== null) closeSync(fd); fd = null; };
      p.child.on('exit', p.letGo);
    }
    if (!p.nameless) writeFileSync(join(p.dir, 'hardware-qemu.ini.lock', 'pid'), String(p.child.pid)); // stays when it ends
    return p.child;
  }
  /** What it wrote for those who want to talk to it: cleared away when it ends in good order. */
  const note = (p, pid, args, port = 1) => writeFileSync(join(notes, `pid_${pid}.ini`),
    `port.serial=${p.serial.slice(9)}\nport.adb=${Number(p.serial.slice(9)) + 1}\navd.name=${p.avd}\navd.id=${p.avd}\navd.dir=${p.dir}\ncmdline=${['qemu', ...args].map((a) => `"${a}"`).join(' ')}\ngrpc.port=${port}\ngrpc.token=${p.token}\n`);
  /** It ended the hard way once, as ACVX had it open: what it left names `pid`, which another program has got since. */
  function left(p, pid) {
    p.letGo?.(); // it has ended, whether this process has heard of it yet or not
    writeFileSync(join(p.dir, 'hardware-qemu.ini.lock', 'pid'), String(pid));
    note(p, pid, ['-idle-grpc-timeout', '1800']);
  }

  /** Its control port: pictures, touches, the clipboard, for whoever has its token. */
  function controlPort(p, port) {
    const srv = createServer();
    const sessions = p.sessions = new Set(); // of this run alone: the next one may be up before the end of this one is heard of
    servers.set(srv, sessions);
    srv.on('session', (s) => sessions.add(s));
    srv.on('stream', (s, h) => {
      const got = [];
      s.on('error', () => {});
      s.on('data', (d) => got.push(d)).on('end', () => {
        const method = h[':path'].split('/').pop();
        if (p.hangs || p.mute) return;
        if (h.authorization !== `Bearer ${p.token}`) { s.respond({ ':status': 200, 'grpc-status': '16', 'grpc-message': 'no token' }, { endStream: true }); return; }
        const m = fields(Buffer.concat(got).subarray(5));
        let out = Buffer.alloc(0);
        if (method === 'getScreenshot') { p.asked += 1; p.size = [m[3]?.[0], m[4]?.[0]]; if (!p.blind) out = message(4, p.png ?? makePng(16)); }
        if (method === 'sendTouch' && p.touches.length === p.failsAt) { p.failsAt = null; s.respond({ ':status': 200, 'grpc-status': '13', 'grpc-message': 'not now' }, { endStream: true }); return; }
        if (method === 'sendTouch') { const t = fields(m[1][0]); p.touches.push([t[1]?.[0] ?? 0, t[2]?.[0] ?? 0, t[4]?.[0] ?? 0]); }
        if (method === 'setClipboard') p.clipboard = m[1][0].toString('utf8');
        s.respond({ ':status': 200, 'content-type': 'application/grpc' }, { waitForTrailers: true });
        s.on('wantTrailers', () => s.sendTrailers({ 'grpc-status': '0' }));
        const head = Buffer.alloc(5);
        head.writeUInt32BE(out.length, 1);
        s.end(Buffer.concat([head, out]));
      });
    });
    srv.listen(port, '127.0.0.1');
    p.child.on('exit', () => { for (const s of sessions) s.destroy(); srv.close(); servers.delete(srv); });
  }

  /** You opened it in Android Studio: no control port, no note about it. */
  function openElsewhere(p) { run(p, 'ignore').unref(); return p; }

  const state = (p) => [`Physical size: ${p.w}x${p.h}`, `mCurrentOrientation=${p.turn}`, `    topResumedActivity=ActivityRecord{38307d u0 ${p.front}/.Main t12}`,
    `      InsetsSource id=3 type=ime frame=${p.keyboard ?? '[0,0][0,0]'} visible=${Boolean(p.keyboard)} flags= sideHint=NONE boundingRects=null`, ''].join('\n');

  const proc = {
    spawn(file, args, opts) {
      started.push(args);
      const p = phones.get(args[args.indexOf('-avd') + 1]);
      const child = run(p, opts.stdio);
      const port = args[args.indexOf('-grpc') + 1];
      if (!p.refuses) {
        controlPort(p, Number(port));
        note(p, child.pid, args, port);
      }
      return child;
    },
    execFile(file, args, { signal, encoding }, done) {
      const say = (out) => setImmediate(() => done(null, encoding === 'buffer' ? Buffer.from(out) : String(out), ''));
      const fail = (why, more) => setImmediate(() => done(Object.assign(new Error(`Command failed: adb ${args.join(' ')}`), more), '', why));
      if (signal?.aborted) return fail('', { name: 'AbortError' });
      const live = [...phones.values()].filter((p) => p.child && p.child.exitCode === null && p.child.signalCode === null);
      if (args[0] === 'devices') return say(`List of devices attached\r\n${live.map((p) => `${p.serial}\tdevice\r\n`).join('')}\r\n`);
      const p = live.find((x) => x.serial === args[1]);
      if (!p) return fail(`adb: device '${args[1]}' not found\n`);
      if (p.hangs) return fail('', { killed: true, signal: 'SIGTERM' });
      const cmd = args.slice(2).join(' ');
      if (cmd === 'emu avd path') return say(`${p.dir}\r\nOK\r\n`);
      if (cmd === 'shell getprop sys.boot_completed') return say(p.up ? '1\n' : '\n');
      if (cmd.startsWith('shell wm size')) return say(state(p));
      if (cmd.includes('uiautomator dump')) { p.reads = (p.reads ?? 0) + 1; return say(`${typeof p.xml === 'function' ? p.xml(p) : p.xml}\n${state(p)}`); }
      if (cmd === 'exec-out screencap -p') return say(p.png ?? makePng(16));
      if (cmd.startsWith('shell cmd package query-activities')) return say(`${p.apps.length} activities found:\n${p.apps.map((a) => `  Activity #0:\n    priority=0 preferredOrder=0 match=0x108000 specificIndex=-1 isDefault=false\n    ${a}\n`).join('')}`);
      p.did.push(cmd.replace(/^shell /, ''));
      if (cmd === 'emu kill') p.child.kill('SIGKILL');
      if (cmd.includes('svc power shutdown') && p.switchesOff) setTimeout(() => p.child.kill('SIGKILL'), p.offMs);
      return say(p.onDo?.(p.did.at(-1), p) ?? '');
    },
  };

  /** Ends what is still open. */
  const end = () => { pids.end(); for (const [srv, sessions] of servers) { for (const s of sessions) s.destroy(); srv.close(); } };
  return { add, end, env, left, openElsewhere, phones, proc, started };
}

const message = (field, body) => {
  const size = [];
  let n = body.length;
  for (; n > 127; n >>= 7) size.push((n & 127) | 128);
  return Buffer.concat([Buffer.from([field * 8 + 2, ...size, n]), body]);
};
