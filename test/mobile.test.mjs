/* The Android emulators of ACVX: reading a screen, opening and closing one, and what an agent's step goes through. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { crc32, deflateSync, inflateSync } from 'node:zlib';

import { avdHome, createAndroid, findSdk, listMobiles, pidOf } from '../src/mobile/android.mjs';
import { createDesk } from '../src/mobile/desk.mjs';
import { emulatorApi, fields } from '../src/mobile/emulator-api.mjs';
import { onPanel, readState } from '../src/mobile/phone.mjs';
import { pngSize, shrinkPng } from '../src/mobile/png.mjs';
import { describe, named, readScreen } from '../src/mobile/screen.mjs';
import { TOOLS, badArgs, mcpTools } from '../src/mobile/tools.mjs';

import { fakeAndroid, node, screen } from './fake-android.mjs';
import { makeSandbox } from './helpers.mjs';

const { root } = makeSandbox();
const fake = fakeAndroid(root);
after(fake.end);
const { env, proc } = fake;
const desk = () => createDesk({ cfg: () => ({}), env, proc });
const until = async (ok, ms = 5000) => { for (const end = performance.now() + ms; performance.now() < end;) { if (await ok()) return; await new Promise((r) => setTimeout(r, 10)); } assert.fail(`timeout: ${ok}`); };

/* ---------- reading ---------- */

const LOGIN = screen(node([0, 0, 720, 1280], {}, node([0, 72, 720, 1200], { as: 'ScrollView', is: 'scrollable' },
  node([40, 100, 680, 160], { as: 'TextView', text: 'Đăng nhập &\nđăng ký' }),
  node([40, 200, 680, 280], { as: 'EditText', text: '', desc: 'Email', is: 'clickable focused' }),
  node([40, 300, 680, 380], { as: 'EditText', id: 'pass', is: 'clickable password' }),
  node([40, 400, 680, 520], { as: 'LinearLayout', is: 'clickable' }, // a row of a list: a title, a value, its switch
    node([60, 410, 400, 450], { as: 'TextView', text: 'Ghi nhớ' }), node([60, 460, 400, 500], { as: 'TextView', text: 'Trên máy này' }),
    node([560, 420, 660, 500], { as: 'Switch', is: 'checkable checked' })),
  node([40, 560, 680, 640], { as: 'Button', text: 'Vào', id: 'go', is: 'clickable disabled' }),
  node([600, 660, 680, 740], { as: 'ImageButton', id: 'help', is: 'clickable' }),
  node([0, 0, 0, 0], { as: 'Button', text: 'không thấy', is: 'clickable' }))));

test('a screen: one line for each thing you can use, with the texts and switches inside it', () => {
  const s = readScreen(LOGIN);
  assert.equal(describe(s), `App: com.demo, scrolls
- "Đăng nhập & đăng ký"
[1] "Email" input focused
[2] EditText #pass @360,340 password
[3] "Ghi nhớ · Trên máy này" on
[4] "Vào" disabled
[5] ImageButton #help @640,700`);
  assert.match(describe(s, 0.5), /\[5\] ImageButton #help @320,350/, 'places in the pixels of the picture the agent gets');
  assert.equal(describe({ ...s, keyboard: { y: 500 } }).split('\n')[0], 'App: com.demo, scrolls, keyboard open');
  // by its text: the same words first, then a part; what can be used before plain text
  assert.deepEqual(named(s.items, 'ghi nhớ').map((it) => it.n), [3]);
  assert.deepEqual(named(s.items, 'ĐĂNG').map((it) => it.kind), ['text']);
  assert.deepEqual(named(s.items, 'v').map((it) => it.n), [4]);
  assert.deepEqual(named(s.items, ' '), []);
  // a page that takes taps as a whole is not one button with all its texts
  const page = readScreen(screen(node([0, 0, 720, 1280], { is: 'clickable' }, node([0, 0, 720, 1000], { is: 'clickable' }, node([0, 0, 720, 90], { as: 'TextView', text: 'A' }), node([0, 90, 720, 180], { as: 'Button', text: 'B', is: 'clickable' })))));
  assert.deepEqual(page.items.map((it) => [it.n, it.label]), [[undefined, 'A'], [1, 'B']]);
  const many = readScreen(screen(node([0, 0, 720, 1280], {}, ...Array.from({ length: 200 }, (_, i) => node([0, i, 9, i + 1], { as: 'TextView', text: `d${i}` })))));
  assert.match(describe(many), /\n- "d149"\n\(50 more not listed/);
  assert.match(describe(readScreen(screen(node([0, 0, 720, 1280])))), /nothing readable here/);
  assert.throws(() => readScreen('ERROR: null root node returned by UiTestAutomationBridge.'), /not a uiautomator dump/);
  assert.equal(readScreen(screen(node([0, 0, 1280, 720]), 1)).turned, true);
});

test('the size, the turn, the app in front and the keyboard, as Android 15 prints them', () => {
  const out = `Physical size: 720x1280
mCurrentOrientation=0
  topResumedActivity=ActivityRecord{125058191 u0 com.google.android.settings.intelligence/.modules.search.SearchActivity t15}
      InsetsSource id=3 type=ime frame=[0,778][720,1280] visible=true flags= sideHint=NONE boundingRects=null
`;
  assert.deepEqual(readState(out), { w: 720, h: 1280, turn: 0, app: 'com.google.android.settings.intelligence', keyboard: { x: 0, y: 778, w: 720, h: 502 } });
  const turned = readState(`Physical size: 1080x2400\nOverride size: 720x1600\nmCurrentOrientation=1\n${out.split('\n')[2].replace('topResumedActivity=', 'mResumedActivity: ')}\nInsetsSource id=3 type=ime frame=[0,0][0,0] visible=false\n`);
  assert.deepEqual([turned.w, turned.h, turned.turn, turned.keyboard, turned.app], [1600, 720, 1, null, 'com.google.android.settings.intelligence']);
  assert.throws(() => readState('error: closed'), /did not answer: error: closed/);
  // a corner of the upright picture on the panel, which does not turn: measured on the emulator
  const at = (turn, w, h) => onPanel({ x: 0, y: 0 }, { w, h, turn });
  assert.deepEqual([at(0, 720, 1280), at(1, 1280, 720), at(2, 720, 1280), at(3, 1280, 720)], [{ x: 0, y: 0 }, { x: 720, y: 0 }, { x: 720, y: 1280 }, { x: 0, y: 1280 }]);
});

/** A PNG of any size, each line with the filter asked for. */
function pngOf(w, h, step, colour, filterOf) {
  const data = Buffer.alloc(w * h * step);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) data.set(colour(x, y).slice(0, step), (y * w + x) * step);
  const line = w * step;
  const raw = Buffer.alloc((line + 1) * h);
  for (let y = 0; y < h; y += 1) {
    const f = filterOf(y);
    raw[y * (line + 1)] = f;
    for (let x = 0; x < line; x += 1) {
      const [a, b, c] = [x >= step ? data[y * line + x - step] : 0, y ? data[(y - 1) * line + x] : 0, y && x >= step ? data[(y - 1) * line + x - step] : 0];
      const p = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)];
      const paeth = p[0] <= p[1] && p[0] <= p[2] ? a : p[1] <= p[2] ? b : c;
      raw[y * (line + 1) + 1 + x] = data[y * line + x] - [0, a, b, (a + b) >> 1, paeth][f];
    }
  }
  const chunk = (type, body) => { const b = Buffer.alloc(body.length + 12); b.writeUInt32BE(body.length); b.write(type, 4, 'latin1'); body.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + body.length)), 8 + body.length); return b; };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, step === 4 ? 6 : 2], 8);
  const z = deflateSync(raw);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', z.subarray(0, 9)), chunk('IDAT', z.subarray(9)), chunk('IEND', Buffer.alloc(0))]);
}

test('a picture that came over adb is made small enough for an agent', async () => {
  for (const step of [3, 4]) {
    // four colours in quarters, with every filter a PNG may have
    const png = pngOf(40, 80, step, (x, y) => [x < 20 ? 200 : 10, y < 40 ? 100 : 30, (x * 3) % 7, 255], (y) => y % 5);
    const small = await shrinkPng(png, 8);
    assert.deepEqual(pngSize(small), { width: 4, height: 8 });
    const at = small.indexOf('IDAT');
    const raw = inflateSync(small.subarray(at + 4, at + 4 + small.readUInt32BE(at - 4)));
    const colour = (x, y) => [...raw.subarray(y * 13 + 1 + x * 3, y * 13 + 3 + x * 3)];
    assert.deepEqual([colour(0, 0), colour(3, 0), colour(1, 7), colour(2, 4)], [[200, 100], [10, 100], [200, 30], [10, 30]]);
    assert.equal(await shrinkPng(png, 80), png, 'small enough already');
  }
});

test('what an agent sends with a tool is checked, and the answer says what is right', () => {
  const tool = (name) => TOOLS.find((t) => t.name === name);
  assert.equal(badArgs(tool('tap'), { label: 'Vào' }), null);
  assert.equal(badArgs(tool('tap'), { n: null, x: 1.5, y: 2 }), null);
  assert.match(badArgs(tool('tap'), { n: '3' }), /n must be of type integer/);
  assert.match(badArgs(tool('type'), {}), /text is missing/);
  assert.match(badArgs(tool('key'), { key: 'power' }), /one of: back, home/);
  assert.match(badArgs(tool('elements'), { all: true }), /There is no all\. It takes: nothing/);
  assert.match(badArgs(tool('elements'), 'x'), /There is no 0/);
  const listed = mcpTools();
  assert.deepEqual(listed.filter((t) => t.annotations.readOnlyHint).map((t) => t.name), ['elements', 'screenshot', 'wait_for']);
  for (const t of listed) assert.deepEqual([t.inputSchema.type, t.reads, t.props], ['object', undefined, undefined], t.name);
});

/* ---------- the emulators on this computer ---------- */

test('the emulators already here are found from their files, a broken one is left out', () => {
  const one = fake.add('Pixel_9', { name: 'Pixel 9 của tôi' });
  writeFileSync(join(env.ANDROID_AVD_HOME, 'gone.ini'), 'path=/nowhere/gone.avd\n');
  // moved to another folder with its home: only the relative path is still right
  const moved = fake.add('moved');
  writeFileSync(join(env.ANDROID_AVD_HOME, 'moved.ini'), 'path=/old/avd/moved.avd\npath.rel=avd/moved.avd\ntarget=android-34\n');
  assert.deepEqual(listMobiles(env), {
    'avd:Pixel_9': { id: 'avd:Pixel_9', avd: 'Pixel_9', name: 'Pixel 9 của tôi', dir: one.dir, api: 35, gpu: 'host' },
    'avd:moved': { id: 'avd:moved', avd: 'moved', name: 'moved', dir: moved.dir, api: 35, gpu: 'host' },
  });
  assert.equal(pidOf(one), null);
  assert.deepEqual(desk().list(), [{ id: 'avd:Pixel_9', name: 'Pixel 9 của tôi', api: 35, running: false, chat: null }, { id: 'avd:moved', name: 'moved', api: 35, running: false, chat: null }]);
  assert.equal(avdHome({ ANDROID_AVD_HOME: join(root, 'none'), ANDROID_USER_HOME: root }), join(root, 'avd'));
  // the SDK: your setting first, one without an emulator does not count
  assert.equal(findSdk({}, env), env.ANDROID_HOME);
  assert.equal(findSdk({ android: { sdk: root } }, env), env.ANDROID_HOME);
  assert.equal(findSdk({ android: { sdk: env.ANDROID_HOME } }, {}), env.ANDROID_HOME);
  for (const f of ['gone.ini', 'moved.ini', 'Pixel_9.ini']) rmSync(join(env.ANDROID_AVD_HOME, f));
});

const android = () => createAndroid({ cfg: () => ({}), env, proc });
const mob = (p) => listMobiles(env)[p.id];
const OFF = 'nohup svc power shutdown >/dev/null 2>&1 &';

test('open: started without a window, never from a saved state; two who ask at once get the same one', async () => {
  const p = fake.add('open_me', { up: false });
  const a = android();
  let told = 0;
  const both = Promise.all([a.open(mob(p), { onStart: () => { told += 1; } }), a.open(mob(p))]);
  await until(() => p.child);
  assert.equal(a.opening(p.id), true);
  assert.equal(mob(p) && pidOf(mob(p)), p.child.pid);
  p.up = true;
  const [x, y] = await both;
  assert.deepEqual([x, told, a.opening(p.id)], [y, 1, false]);
  assert.deepEqual(x, { pid: p.child.pid, serial: p.serial, api: { port: x.api.port, token: p.token }, ours: true });
  assert.equal(fake.started.length, 1);
  assert.deepEqual(fake.started[0], ['-avd', 'open_me', '-no-window', '-gpu', 'host', '-no-boot-anim', '-no-metrics', '-no-snapshot-load', '-grpc', String(x.api.port), '-grpc-use-token', '-idle-grpc-timeout', '1800']);
  assert.equal((await a.open(mob(p))).already, true);
  assert.equal((await android().open(mob(p))).already, true, 'an ACVX started later joins it');
  assert.equal(fake.started.length, 1);

  // closing: Android is switched off, so its apps write what they have, and the emulator ends by itself
  await a.close(mob(p));
  assert.deepEqual(p.did, [OFF]);
  assert.equal(pidOf(mob(p)), null);
  await a.close(mob(p));
  assert.equal(p.did.length, 1, 'it was closed already');
});

test('open: you stop waiting, and it goes on for the next one', async () => {
  const p = fake.add('slow', { up: false });
  const a = android();
  const stop = new AbortController();
  const waiting = a.open(mob(p), { signal: stop.signal });
  await until(() => p.child);
  stop.abort(new Error('dừng'));
  await assert.rejects(waiting, /dừng/);
  assert.equal(a.opening(p.id), true);
  await assert.rejects(a.open(mob(p), { signal: stop.signal }), /dừng/);
  p.up = true;
  assert.equal((await a.open(mob(p))).pid, p.child.pid);
  await a.close(mob(p));
});

test('open: one that ends at once tells why in its own words', async () => {
  const p = fake.add('broken', { refuses: '\u001b[31mINFO         | Android emulator version 36.3.10.0\nFATAL        | Not enough space to create userdata partition.' });
  const a = android();
  await assert.rejects(a.open(mob(p)), /^Error: Not enough space to create userdata partition\.$/);
  assert.ok(existsSync(join(env.ACM_HOME, 'android', 'broken.log')));
  p.refuses = null; // you made room
  assert.ok((await a.open(mob(p))).ours);
  await a.close(mob(p));
  await assert.rejects(createAndroid({ cfg: () => ({}), env: { ...env, ANDROID_HOME: root, ANDROID_SDK_ROOT: root, LOCALAPPDATA: root }, proc }).open(mob(p)), /Không thấy Android SDK/);
});

test('one that hangs: after five minutes it is ended, only if ACVX opened it and nothing answers', { timeout: 20_000 }, async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const late = async (p) => {
    const a = android();
    const job = a.open(mob(p));
    job.catch(() => {});
    await until(() => a.opening(p.id));
    t.mock.timers.tick(300_001);
    await assert.rejects(job, /chưa sẵn sàng sau 5 phút/);
    return pidOf(mob(p));
  };
  assert.equal(await late(fake.add('hung', { hangs: true })), null);
  const busy = fake.add('busy', { up: false });
  assert.equal(await late(busy), busy.child.pid, 'it does answer: still starting, left alone');
  const yours = fake.openElsewhere(fake.add('yours_hung', { hangs: true }));
  assert.equal(await late(yours), yours.child.pid);

  // an old Android that cannot switch itself off is closed as its window would; one that hangs is ended
  const close = async (p) => {
    const done = android().close(mob(p));
    await until(() => { t.mock.timers.tick(10_000); return !pidOf(mob(p)); });
    await done;
    return p.did.slice(-3);
  };
  busy.switchesOff = false;
  assert.deepEqual(await close(busy), [OFF, 'sync', 'emu kill']);
  const stuck = fake.add('stuck');
  await android().open(mob(stuck));
  stuck.hangs = true;
  assert.deepEqual(await close(stuck), []);
});

test('what one leaves behind when it ends names another program some day: that is let alone, and it opens again', async () => {
  const a = android();
  const beside = fake.add('beside');
  await a.open(mob(beside));
  const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1e6)'], { stdio: 'ignore', windowsHide: true });
  try {
    const p = fake.add('ended');
    const own = p.serial;
    p.serial = beside.serial; // another one has the port it had, too
    fake.left(p, other.pid);
    p.serial = own;
    assert.equal(pidOf(mob(p)), null);
    assert.equal(desk().list().find((m) => m.id === p.id).running, false);
    const run = await a.open(mob(p));
    assert.deepEqual([run.already, run.serial, run.pid], [undefined, own, p.child.pid]);
    await a.close(mob(p));
    assert.deepEqual([other.exitCode, other.signalCode, beside.child.exitCode, beside.did], [null, null, null, []]);

    // one you opened, under a number that an emulator of ACVX once had
    const yours = fake.openElsewhere(fake.add('mine_now'));
    fake.left(p, yours.child.pid);
    assert.equal(pidOf(mob(p)), null);
    assert.deepEqual(await a.running(mob(yours)), { pid: yours.child.pid, serial: yours.serial, api: null, ours: false });
  } finally { other.kill('SIGKILL'); }
  await a.close(mob(beside));
});

test('Off, and somebody wants it right after: it goes off first and is then opened again', async () => {
  const p = fake.add('again', { offMs: 400 });
  const d = desk();
  await d.open(p.id);
  const first = p.child;
  const off = d.close(p.id);
  await until(() => p.did.includes(OFF));
  assert.deepEqual(await d.shot(p.id, { long: 300 }), { running: false, starting: false });
  const opened = d.open(p.id);
  assert.deepEqual(await d.shot(p.id, { long: 300 }), { running: false, starting: true });
  await off;
  assert.deepEqual([await opened, p.did.filter((c) => c === OFF).length], [{ already: false }, 1]);
  assert.notEqual(p.child, first);
  assert.ok((await d.shot(p.id, { long: 300 })).running);
  await d.close(p.id);
});

test('ACVX quits: one that nobody waits for any more goes too, still starting or up', async () => {
  const p = fake.add('unwanted', { up: false });
  const d = desk();
  const stop = new AbortController();
  const begun = d.begin({ id: 'c-unwanted', mobile: p.id }, { url: 'u', signal: stop.signal });
  await until(() => p.child);
  await assert.rejects(d.close(p.id), /đang được một lượt chat dùng/, 'in use from the moment it is asked for');
  stop.abort(new Error('dừng'));
  await assert.rejects(begun, /dừng/);
  await assert.rejects(d.close(p.id), /đang khởi động/);
  await d.quit();
  assert.deepEqual([pidOf(mob(p)), p.did], [null, []], 'it could not switch itself off yet');

  for (const seenUp of [true, false]) { // also in the moment before it is found to be up
    Object.assign(p, { up: false, did: [] });
    const a = android();
    const waits = new AbortController();
    const job = a.open(mob(p), { signal: waits.signal });
    waits.abort(new Error('dừng'));
    await assert.rejects(job, /dừng/);
    await until(() => pidOf(mob(p)));
    p.up = true;
    if (seenUp) await until(() => !a.opening(p.id));
    await a.quit();
    await until(() => !pidOf(mob(p)));
    assert.deepEqual(p.did, [OFF]);
  }

  // so early that the emulator has not said its number yet; and one that was to be opened once it is off
  const early = fake.add('early', { up: false, nameless: true });
  const b = android();
  b.open(mob(early)).catch(() => {});
  await until(() => early.child);
  await b.quit();
  assert.notDeepEqual([early.child.exitCode, early.child.signalCode], [null, null]);
  const late = fake.add('too_late', { offMs: 300 });
  const c = android();
  await c.open(mob(late));
  const [first, off, opened] = [late.child, c.close(mob(late)), c.open(mob(late))];
  opened.catch(() => {});
  await c.quit();
  await off;
  await assert.rejects(opened, /vừa tắt/);
  assert.equal(late.child, first);
});

test('the control port: only with its token, again after it was gone, and never waiting for ever', { timeout: 20_000 }, async () => {
  const p = fake.add('port');
  const { api } = await android().open(mob(p));
  const good = emulatorApi(api);
  assert.equal((await good.picture(300, 200)).readUInt32BE(0), 0x89504e47);
  assert.deepEqual(p.size, [300, 200]);
  await good.touch(700, 1279.6, true);
  await good.touch(0, 0, false);
  assert.deepEqual(p.touches, [[700, 1280, 1], [0, 0, 0]]);
  const long = `Tiếng Việt có dấu 🙂 ${'x'.repeat(70_000)}`;
  await good.clipboard(long);
  assert.equal(p.clipboard, long);
  await assert.rejects(emulatorApi({ ...api, token: 'other' }).picture(9, 9), /getScreenshot: 16 no token/);
  for (const s of p.sessions) s.destroy(); // the connection went
  await until(() => good.picture(9, 9).then(Boolean, () => false)); // the next calls connect again
  p.mute = true;
  await assert.rejects(good.picture(9, 9), /getScreenshot: no answer/);
  p.mute = false;
  await android().close(mob(p));
  await until(() => good.picture(9, 9).then(() => false, () => true));
  assert.throws(() => fields(Buffer.from([0x0a, 9, 1])), /protobuf/);
});

/* ---------- an agent's turn ---------- */

const app = (label, more = []) => screen(node([0, 0, 720, 1280], {}, node([0, 100, 720, 1180], { as: 'ScrollView', is: 'scrollable' }, node([40, 200, 680, 280], { as: 'Button', text: label, is: 'clickable' }), ...more)));

/** A desk with one open emulator and a chat's turn on it; `ask` answers the cards. */
async function turnOn(p, { mode = 'ask', ask = () => ({ allow: true }), on = desk(), chat = { id: `c-${p.avd}`, title: 'Chat một', mobile: p.id } } = {}) {
  const cards = [];
  const stop = new AbortController();
  const turn = await on.begin(chat, { url: 'http://x/api/mobile', signal: stop.signal, ask: async (what, signal) => { cards.push(what); return ask(what, signal); } });
  turn.use(mode);
  const token = turn.mcp.args[2];
  const call = async (name, args = {}, gone = new AbortController().signal) => {
    const r = await on.call(token, name, args, gone);
    return r && { bad: Boolean(r.isError), text: r.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n'), pictures: r.content.filter((c) => c.type === 'image') };
  };
  return { on, turn, token, call, cards, stop };
}

test('a turn: looking is free, each step is asked about, and what comes back is the new screen', async () => {
  const p = fake.add('agent', { xml: app('Vào') });
  p.onDo = (cmd) => { if (cmd === 'input tap 360 240') p.xml = app('Xin chào'); };
  let allow = false;
  const { turn, call, cards } = await turnOn(p, { ask: () => ({ allow, message: allow ? undefined : 'không được' }) });
  assert.deepEqual([turn.name, turn.already, turn.serial, turn.mcpName, turn.mcp.command, turn.mcp.args.length], ['agent', false, p.serial, 'acm_mobile', process.execPath, 3]);
  assert.deepEqual(p.did, ['input keyevent 224; wm dismiss-keyguard'], 'the screen is on');
  p.did = [];
  assert.equal((await call('elements')).text, 'App: com.demo, scrolls\n[1] "Vào"');
  const shot = await call('screenshot');
  assert.deepEqual([shot.pictures[0].mimeType, shot.text, p.size], ['image/png', 'App: com.demo', [1200, 1200]]);
  assert.equal((await call('open_app')).text, 'com.android.settings\ncom.demo');
  assert.match((await call('wait_for', { text: 'Xin chào', seconds: 1 })).text, /^"Xin chào" is not there\./);
  assert.match((await call('wait_for', { text: 'vào' })).text, /"Vào"/);
  assert.deepEqual([cards, p.did], [[], []]);

  assert.deepEqual(await call('tap', { label: 'vào' }), { bad: true, text: 'không được', pictures: [] });
  assert.deepEqual(p.did, []);
  allow = true;
  assert.equal((await call('tap', { n: 1 })).text, 'App: com.demo, scrolls\n[1] "Xin chào"');
  assert.deepEqual(p.did, ['input tap 360 240']);
  assert.deepEqual(cards.map(({ input, ...c }) => c), Array(2).fill({ tool: 'mcp__acm_mobile__tap', detail: 'tap "Vào" · com.demo', rule: 'mcp:acm_mobile' }));

  // wrong calls ask nobody
  assert.match((await call('tap', { label: 'Vào' })).text, /"Vào" is not on the screen now:\nApp: com\.demo/);
  assert.match((await call('tap', { n: 7 })).text, /^Your list has no \[7\]:\nApp: com\.demo/);
  assert.match((await call('tap')).text, /Give n, label, or x and y/);
  assert.match((await call('fly')).text, /There is no tool fly/);
  assert.match((await call('type', { text: 5 })).text, /text must be of type string/);
  assert.match((await call('open_app', { app: 'com' })).text, /2 apps fit "com"/);
  assert.match((await call('open_app', { app: 'maps' })).text, /No apps fit "maps"\. The apps here are:/);
  assert.equal(cards.length, 2);

  // the rest of what it can do, as Android is told it
  p.did = [];
  const done = async (name, args) => { const from = [cards.length, p.did.length]; const r = await call(name, args); assert.equal(r.bad, false, r.text); return [cards[from[0]].detail, ...p.did.slice(from[1])]; };
  p.onDo = null;
  assert.deepEqual(await done('tap', { x: 100, y: 50, long: true }), ['long press 100,50 · com.demo', 'input swipe 107 53 107 53 900']); // 1200 of 1280
  assert.deepEqual(await done('tap', { n: 1, double: true }), ['double tap "Xin chào" · com.demo', 'input tap 360 240 && input tap 360 240']);
  assert.deepEqual(await done('scroll', { to: 'down' }), ['scroll down · com.demo', 'input swipe 360 964 360 316 600']);
  assert.deepEqual(await done('drag', { x: 75, y: 75, to_x: 150, to_y: 75, hold: true }), ['hold and drag 75,75 → 150,75 · com.demo', 'input draganddrop 80 80 160 80 1500']);
  assert.deepEqual(await done('key', { key: 'back' }), ['press back · com.demo', 'input keyevent 4']);
  assert.deepEqual(await done('open_app', { app: 'Settings' }), ['open com.android.settings', "am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -f 0x10200000 -n 'com.android.settings/.Settings'"]);
  assert.match((await call('scroll', { to: 'down' })).text, /^Nothing moved/);
  turn.end();
  assert.equal(await call('elements'), null, 'the turn is over');
  await desk().close(p.id);
});

test('typing: into the field you name, accents through the clipboard, what the keyboard covers is not touched', async () => {
  const field = (text = '', is = '') => app('Gửi', [node([40, 400, 680, 480], { as: 'EditText', text, id: 'name', is: `clickable ${is}` }), node([40, 900, 680, 980], { as: 'Button', text: 'Dưới', is: 'clickable' })]);
  const p = fake.add('typing', { xml: field() });
  const { on, turn, call, cards } = await turnOn(p);
  p.did = [];
  p.onDo = (cmd) => { if (cmd === 'input tap 360 440') { p.xml = field('cũ', 'focused'); p.keyboard = '[0,778][720,1280]'; } };
  assert.match((await call('tap', { n: 2 })).text, /^You have no list of this turn yet, so \[2\] says nothing\. The screen now:\nApp: com\.demo[^]*\[2\] EditText #name/);
  assert.match((await call('type', { n: 2, text: "it's 100%sure" })).text, /keyboard open\n[^]*\[2\] "cũ" input focused[^]*\[3\] "Dưới" under the keyboard/);
  assert.deepEqual(p.did, ['input tap 360 440', "input text 'it'\\''s 100%' && input text 'sure'"]);
  p.did = [];
  await call('type', { text: 'Tiếng Việt', clear: true, enter: true });
  assert.equal(p.clipboard, 'Tiếng Việt');
  assert.match(p.did[0], /^input keycombination 113 29 && input keyevent 67 \|\| /);
  assert.deepEqual(p.did.slice(1), ['input keyevent 279', 'input keyevent 66']);
  assert.deepEqual(cards.map((c) => c.detail), ['type "it\'s 100%sure" → [2] EditText #name · com.demo', 'clear, type "Tiếng Việt" → "cũ" + enter · com.demo']);
  assert.match((await call('tap', { label: 'Dưới' })).text, /under the keyboard\. Close the keyboard first/);
  turn.end();
  await on.close(p.id);
});

test('the mode of the chat: full never asks, plan only looks', async () => {
  const p = fake.add('modes', { xml: app('Vào') });
  const { on, turn, call, cards } = await turnOn(p, { mode: 'full' });
  p.did = [];
  await call('elements');
  assert.equal((await call('tap', { n: 1 })).bad, false);
  turn.use('plan'); // the turn went on with another account, with less rights
  assert.match((await call('tap', { n: 1 })).text, /plan mode: you can look at the screen but not act/);
  assert.equal((await call('elements')).bad, false);
  assert.deepEqual([cards, p.did], [[], ['input tap 360 240']]);
  turn.end();
  await on.close(p.id);
});

test('a card is about the screen as it is then, and your answer counts only while that screen stays', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const shop = (total, y = 200, more = '') => screen(node([0, 0, 720, 1280], {}, node([40, 40, 680, 90], { as: 'TextView', text: total }), more, node([40, y, 680, y + 80], { as: 'Button', text: 'Mua', is: 'clickable' })));
  const p = fake.add('late', { xml: shop('Tổng 45.000') });
  let meanwhile = null; // what happens while you make up your mind, for five seconds
  let answer = { allow: true };
  const { on, turn, call, cards } = await turnOn(p, { ask: () => { t.mock.timers.tick(5000); meanwhile?.(); return answer; } });
  const card = () => cards.at(-1).detail;
  const tried = async (name, args, then = null) => { p.did = []; meanwhile = then; const r = await call(name, args); return r.bad ? [p.did.length, r.text] : p.did; };
  const refused = ([did, text]) => { assert.equal(did, 0); assert.match(text, /^The user allowed it, but the screen had changed by then, so nothing was done\.\nApp: /); };

  // the first step of a turn: the card names the app, and what you type does not end up in another
  refused(await tried('type', { text: 'hello', enter: true }, () => { p.front = 'com.bank'; p.xml = shop('Tổng 45.000').replaceAll('com.demo', 'com.bank'); }));
  assert.equal(card(), 'type "hello" + enter · com.demo');
  p.front = 'com.demo';
  p.xml = shop('Tổng 45.000');
  t.mock.timers.tick(5000);

  // the next app is on its way while the old one can still be seen
  refused(await tried('key', { key: 'enter' }, () => { p.front = 'com.bank'; }));
  p.front = 'com.demo';
  t.mock.timers.tick(5000);

  // the same button under other words: a question that came up, another price
  refused(await tried('tap', { label: 'Mua' }, () => { p.xml = shop('Xoá tài khoản?'); }));
  p.xml = shop('Tổng 45.000');
  t.mock.timers.tick(5000);
  refused(await tried('tap', { label: 'Mua' }, () => { p.xml = shop('Tổng 90.000'); }));

  // what the card said is what is pressed, to the letter
  p.xml = shop('Rút tiền').replace('"Mua"', '"Rút 10%"');
  t.mock.timers.tick(5000);
  refused(await tried('tap', { label: 'Rút 10%' }, () => { p.xml = shop('Rút tiền').replace('"Mua"', '"Rút 90%"'); }));

  refused(await tried('tap', { x: 337.5, y: 225 }, () => { p.xml = shop('Rút tiền').replace('"Mua"', '"Rút 20%"'); }));

  // an age, a speed and a size go on by themselves: each look shows another one
  const live = (words, y) => { let i = 0; return () => shop(words(i++), y); };
  p.xml = shop('2 phút trước · 3.4 MB/s · 1,2 GB · 59 min');
  t.mock.timers.tick(5000);
  assert.deepEqual(await tried('tap', { label: 'Mua' }, () => { p.xml = live((i) => `3 phút trước · ${980 - i} KB/s · 1,3 GB · 1 h`); }), ['input tap 360 240']);
  // one that stands still did not go on: it may be something else, however alike. So a clock without seconds costs a
  // second try when its minute is over
  for (const [was, now] of [['Họp 10:00', 'Họp 14:00'], ['Giảm 10%', 'Giảm 90%'], ['2 phút trước', '1 phút trước']]) {
    p.xml = shop(was);
    t.mock.timers.tick(5000);
    refused(await tried('tap', { label: 'Mua' }, () => { p.xml = shop(now); }));
  }
  p.xml = shop('Gói 5M');
  t.mock.timers.tick(5000);
  refused(await tried('tap', { label: 'Mua' }, () => { p.xml = shop('Gói 9M'); }));

  // also when the agent goes by its number: the time beside it does not make it another button
  p.xml = shop('Đã chạy 10:31');
  await call('elements');
  p.xml = live((i) => `Đã chạy 10:${36 + i}`);
  t.mock.timers.tick(5000);
  assert.deepEqual(await tried('tap', { n: 1 }, () => { p.xml = live((i) => `Đã chạy 10:${43 + i}`); }), ['input tap 360 240']);

  // a clock goes on by itself, and the button is pressed where it is now
  p.xml = shop('Còn 10:31, 45%');
  t.mock.timers.tick(5000);
  assert.deepEqual(await tried('tap', { label: 'Mua' }, () => { p.xml = live((i) => `Còn 10:${26 - i}, 47%`, 600); }), ['input tap 360 640']);
  p.xml = shop('Còn 10:22, 47%', 600);
  t.mock.timers.tick(5000);
  // a point has no words to find it again: nothing may have moved. The card says what is there
  assert.deepEqual(await tried('tap', { x: 337.5, y: 600 }), ['input tap 360 640']);
  assert.equal(card(), 'tap "Mua" at 338,600 · com.demo');
  refused(await tried('tap', { x: 337.5, y: 600 }, () => { p.xml = shop('Còn 10:26, 47%', 640); }));

  // the numbers are those of the list the agent has: once the screen is another one it gets the new list, and you are not asked
  const chats = (...names) => screen(node([0, 0, 720, 1280], {}, ...names.map((text, i) => node([0, 100 + i * 100, 720, 200 + i * 100], { as: 'LinearLayout', id: 'row', text, is: 'clickable' }))));
  p.xml = chats('An', 'Bình', 'Chi');
  assert.match((await call('elements')).text, /\[2\] "Bình"/);
  p.xml = chats('Dũng', 'An', 'Bình', 'Chi');
  t.mock.timers.tick(5000);
  assert.match((await tried('tap', { n: 2 }))[1], /^The screen has changed, and it is not sure what your \[2\] is now\. .*:\nApp: com\.demo\n\[1\] "Dũng"\n\[2\] "An"\n\[3\] "Bình"/);
  answer = { allow: false, message: 'thôi' };
  assert.deepEqual(await tried('tap', { n: 3 }), [0, 'thôi']);
  answer = { allow: true };
  assert.deepEqual(await tried('tap', { n: 3 }), ['input tap 360 350']);
  assert.equal(card(), 'tap "Bình" · com.demo');
  // what is gone is not asked about
  p.xml = chats('Dũng');
  t.mock.timers.tick(5000);
  const asked = cards.length;
  assert.match((await tried('tap', { n: 3 }))[1], /^The screen has changed, and it is not sure what your \[3\] is now\. Choose again, by label if it keeps changing:\nApp: com\.demo\n\[1\] "Dũng"$/);
  assert.equal(cards.length, asked);

  // the same button in each row: the card says which, and a row that went does not hand its number to the next
  const calls = (...names) => screen(node([0, 0, 720, 1280], {}, ...names.flatMap((text, i) => [node([0, 100 + i * 100, 500, 200 + i * 100], { as: 'TextView', text }),
    node([500, 100 + i * 100, 720, 200 + i * 100], { as: 'Button', text: 'Xoá', is: 'clickable' })])));
  p.xml = calls('Mẹ · 10:42', 'Mẹ · 09:15', 'An · 08:00');
  await call('elements');
  answer = { allow: false, message: 'thôi' };
  await tried('tap', { n: 2 });
  assert.equal(card(), 'tap "Xoá" (2 of 3, after "Mẹ · 09:15") · com.demo');
  await tried('tap', { x: 580, y: 330 });
  assert.equal(card(), 'tap "Xoá" (3 of 3, after "An · 08:00") at 580,330 · com.demo');
  answer = { allow: true };
  p.xml = calls('Mẹ · 09:15', 'An · 08:00');
  t.mock.timers.tick(5000);
  const before = cards.length;
  assert.match((await tried('tap', { n: 2 }))[1], /^The screen has changed, and it is not sure what your \[2\] is now\. Choose again, by label if it keeps changing:\nApp/);
  const row = (...texts) => screen(node([0, 0, 720, 1280], {}, ...texts.map((text, i) => node([0, 100 + i * 50, 500, 150 + i * 50], { as: 'TextView', text })), node([500, 100, 720, 200], { as: 'Button', text: 'Xoá', is: 'clickable' })));
  const long = (...ends) => chats(...ends.map((end) => 'x'.repeat(170) + end));
  const box = (text) => screen(node([0, 0, 720, 1280], {}, node([0, 100, 100, 200], { as: 'CheckBox', id: 'pick', is: 'checkable clickable' }), node([100, 100, 720, 200], { as: 'TextView', text })));
  for (const [was, now, why] of [
    [chats('Mẹ · 10:42', 'Mẹ · 09:15'), chats('Mẹ · 09:15'), 'only its time tells it from the other one'],
    [calls('Mẹ · 10:42'), calls('An · 08:00'), 'the only one both times, but of another row'],
    [row('An', 'Đã gửi'), row('Bình', 'Đã gửi'), 'what tells them apart is two texts away'],
    [row('Họp 10:00'), row('Họp 14:00'), 'the time stands still, so it is another row'],
    [long('A', 'B'), long('B', 'A'), 'what tells them apart is not on the card nor in the list'],
    [box('Mẹ'), box('An'), 'what tells them apart comes after it'],
  ]) {
    p.xml = was;
    await call('elements');
    p.xml = now;
    t.mock.timers.tick(5000);
    assert.match((await tried('tap', { n: 1 }))[1], /^The screen has changed, and it is not sure what your \[1\] is now\. Choose again, by label if it keeps changing:\nApp/, why);
  }
  assert.equal(cards.length, before);
  await tried('tap', { x: 40, y: 140 });
  assert.equal(card(), 'tap [1] CheckBox #pick at 40,140 · com.demo');

  // allowed for the whole chat: no time is spent on looking twice
  answer = { allow: true, auto: true };
  await call('key', { key: 'back' });
  p.reads = 0;
  t.mock.timers.tick(5000);
  await call('key', { key: 'back' });
  assert.equal(p.reads, 1);
  turn.end();
  await on.close(p.id);
});

test('A04-03: another app, another button or another place, however soon after the look: nothing is done, you are asked again', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const page = (label, y = 200, more = '', w = 720) => screen(node([0, 0, w, 2000 - w], {}, more, node([40, y, 680, y + 80], { as: 'Button', text: label, is: 'clickable' })));
  const p = fake.add('soon', { xml: page('Mua') });
  let meanwhile = null;
  const { on, turn, call, cards } = await turnOn(p, { ask: () => { meanwhile?.(); return { allow: true }; } });
  const back = () => { p.front = 'com.demo'; p.xml = page('Mua'); p.w = 720; p.h = 1280; };
  for (const ms of [0, 100, 1000, 3000, 3999, 4000, 5000]) {
    for (const [what, args, change] of [
      ['another app', { label: 'Mua' }, () => { p.front = 'com.bank'; p.xml = page('Mua').replaceAll('com.demo', 'com.bank'); }],
      ['another app is coming up', { label: 'Mua' }, () => { p.front = 'com.bank'; }],
      ['another button in its place', { label: 'Mua' }, () => { p.xml = page('Xoá'); }],
      ['a question over it', { label: 'Mua' }, () => { p.xml = page('Mua', 200, node([40, 40, 680, 90], { as: 'TextView', text: 'Xoá tài khoản?' })); }],
      ['a point: the button went away from it', { x: 337, y: 225 }, () => { p.xml = page('Mua', 700); }],
      ['a number: another button', { n: 1 }, () => { p.xml = page('Xoá'); }],
    ]) {
      back();
      await call('elements');
      p.did = [];
      const asked = cards.length;
      meanwhile = () => { t.mock.timers.tick(ms); change(); };
      const r = await call('tap', args);
      assert.match(r.text, /^The user allowed it, but the screen had changed by then, so nothing was done\.\nApp: /, `${what} after ${ms} ms`);
      assert.deepEqual([p.did, cards.length - asked], [[], 1], `${what} after ${ms} ms`);
    }
    // nothing changed: done, once. It moved: done where it is now
    for (const [change, tap] of [[() => {}, 'input tap 360 240'], [() => { p.xml = page('Mua', 600); }, 'input tap 360 640']]) {
      back();
      await call('elements');
      p.did = [];
      meanwhile = () => { t.mock.timers.tick(ms); change(); };
      assert.equal((await call('tap', { label: 'Mua' })).bad, false);
      assert.deepEqual(p.did, [tap], `${ms} ms`);
    }
  }
  // the phone was turned while there was nothing on it to read: the point is another one
  back();
  p.xml = screen(node([0, 0, 720, 1280]));
  await call('elements');
  p.did = [];
  meanwhile = () => { p.w = 1280; p.h = 720; };
  assert.equal((await call('tap', { x: 300, y: 300 })).bad, true);
  assert.deepEqual(p.did, []);
  // the account changed to one that may only look, while you were asked
  back();
  await call('elements');
  meanwhile = () => turn.use('plan');
  assert.match((await call('tap', { label: 'Mua' })).text, /plan mode/);
  assert.deepEqual(p.did, []);
  turn.end();
  await on.close(p.id);
});

test('A04-04: typed only into the field you allowed, and not after Stop', async () => {
  const form = (focused, { second = 'pass', more = '', y = 400 } = {}) => screen(node([0, 0, 720, 1280], {},
    node([40, y, 680, y + 80], { as: 'EditText', id: 'name', is: `clickable ${focused === 1 ? 'focused' : ''}` }), node([40, y + 100, 680, y + 180], { as: 'EditText', id: second, is: `clickable ${focused === 2 ? 'focused' : ''}` }), more));
  const p = fake.add('cursor', { xml: form(0) });
  let meanwhile = null;
  const { on, turn, call, stop } = await turnOn(p, { ask: () => { meanwhile?.(); return { allow: true }; } });
  const start = async (xml) => { meanwhile = null; p.onDo = null; p.front = 'com.demo'; p.xml = xml; await call('elements'); p.did = []; };
  const typed = () => p.did.filter((c) => /input (text|keyevent|keycombination)/.test(c));

  // the cursor goes from one field to the other while you decide
  await start(form(1));
  meanwhile = () => { p.xml = form(2); };
  assert.match((await call('type', { text: 'bí mật' })).text, /the screen had changed by then/);
  assert.deepEqual(p.did, []);
  // the tap puts it elsewhere, nowhere, in another app; or the screen moves for ever
  for (const [change, why] of [
    [() => { p.xml = form(2); }, /the cursor is not in it, so nothing was typed\. Choose again:\n[^]*\[2\] EditText #pass @\d+,\d+ input focused/],
    [() => {}, /the cursor is not in it/],
    [() => { p.xml = form(1).replaceAll('com.demo', 'com.bank'); }, /the cursor is not in it/],
    [() => { p.xml = 'ERROR: could not get idle state.'; }, /does not come to rest[^]*nothing was typed/],
  ]) {
    await start(form(0));
    p.onDo = (cmd) => { if (cmd.startsWith('input tap')) change(); };
    assert.match((await call('type', { n: 1, text: 'abc', enter: true, clear: true })).text, why);
    assert.deepEqual([p.did.length, typed()], [1, []], String(why));
  }
  // the right one, moved up by the keyboard; also where fields have the same name, the same one of them
  for (const [second, n, ok] of [['pass', 1, true], ['name', 1, true], ['name', 2, false]]) {
    await start(form(0, { second }));
    p.onDo = (cmd) => { if (cmd.startsWith('input tap')) p.xml = form(1, { second, y: 100 }); };
    const r = await call('type', { n, text: 'abc', enter: true });
    assert.deepEqual([r.bad, typed()], [!ok, ok ? ["input text 'abc'", 'input keyevent 66'] : []], `${second} ${n}`);
  }
  // it goes on from there: the field that has the cursor now needs no tap
  await start(form(0));
  p.onDo = (cmd) => { if (cmd.startsWith('input tap')) p.xml = form(2); };
  await call('type', { n: 1, text: 'abc' });
  p.did = [];
  assert.equal((await call('type', { n: 2, text: 'abc' })).bad, false);
  assert.deepEqual(p.did, ["input text 'abc'"]);

  // Stop after you allowed it, and between the tap and the words
  await start(form(0));
  p.onDo = (cmd) => { if (cmd.startsWith('input tap')) { p.xml = form(1); stop.abort(); } };
  assert.equal((await call('type', { n: 1, text: 'abc', enter: true })).bad, true);
  assert.deepEqual(typed(), []);
  turn.end();
  const next = await turnOn(p, { on, ask: () => { meanwhile?.(); return { allow: true }; } });
  p.xml = form(1);
  p.onDo = null;
  await next.call('elements');
  p.did = [];
  meanwhile = () => next.stop.abort();
  for (const [name, args] of [['tap', { n: 1 }], ['type', { text: 'abc' }], ['key', { key: 'enter' }], ['open_app', { app: 'Settings' }]]) assert.equal((await next.call(name, args)).bad, true, name);
  next.turn.end();
  // the turn is over while its step is on the way: nothing is done to what is another turn's now
  const last = await turnOn(p, { on, ask: () => { last.turn.end(); return { allow: true }; } });
  assert.match((await last.call('key', { key: 'enter' })).text, /This turn is over/);
  assert.deepEqual(p.did, ['input keyevent 224; wm dismiss-keyguard']);
  await on.close(p.id);
});

test('one emulator, one turn at a time: another chat is told who has it, and gets it afterwards', async () => {
  const p = fake.add('shared', { xml: app('Vào') });
  const a = await turnOn(p);
  const b = await turnOn(p, { on: a.on, chat: { id: 'other', title: 'Chat hai', mobile: p.id } });
  assert.equal(b.turn.already, true);
  assert.notEqual(a.token, b.token);
  assert.equal((await a.call('elements')).bad, false);
  assert.match((await b.call('elements')).text, /The chat "Chat một" is using this emulator/);
  assert.equal(a.on.list().find((m) => m.id === p.id).chat, 'Chat một');
  await assert.rejects(a.on.close(p.id), /đang được một lượt chat dùng/);
  a.turn.end();
  assert.equal((await b.call('elements')).bad, false);
  assert.equal(await a.call('elements'), null);
  // the same chat's next turn has the same token: its warm Claude process keeps its servers
  const again = await turnOn(p, { on: a.on });
  assert.equal(again.token, a.token);
  again.turn.end();
  // closed under it: the agent is told, nothing is opened behind your back
  p.child.kill('SIGKILL');
  await until(() => !pidOf(mob(p)));
  assert.match((await b.call('elements')).text, /The emulator was closed/);
  b.turn.end();
});

test('Stop ends a step that waits for you, and one agent gave up on', async () => {
  const p = fake.add('stopped', { xml: app('Vào') });
  const { on, turn, call, stop } = await turnOn(p, { ask: (_, signal) => new Promise((r) => signal.addEventListener('abort', () => r({ allow: false, message: 'Lượt đã kết thúc.' }), { once: true })) });
  p.did = [];
  const gone = new AbortController();
  const waiting = call('tap', { n: 1 }, gone.signal);
  const next = call('elements');
  await new Promise((r) => setTimeout(r, 50));
  gone.abort();
  assert.deepEqual((await waiting).bad, true);
  assert.equal((await next).bad, false, 'the step after it is done');
  const last = call('tap', { n: 1 });
  await new Promise((r) => setTimeout(r, 50));
  stop.abort();
  assert.equal((await last).bad, true);
  assert.deepEqual(p.did, []);
  turn.end();
  await on.close(p.id);
});

test('a screen that never rests has no list, but can be seen and touched', async (t) => {
  const p = fake.add('video', { xml: 'ERROR: could not get idle state.' });
  let during = null;
  const { on, turn, call } = await turnOn(p, { mode: 'full', ask: () => { during?.(); return { allow: true }; } });
  p.did = [];
  const r = await call('elements');
  assert.equal(r.pictures.length, 1);
  assert.match(r.text, /does not come to rest/);
  assert.match((await call('tap', { label: 'Vào' })).text, /has no list of elements: give x and y/);
  assert.equal((await call('tap', { x: 75, y: 75 })).pictures.length, 1);
  assert.deepEqual(p.did, ['input tap 80 80']);
  // you are asked: only the app in front can be compared, and nobody waits for a list that does not come
  turn.use('ask');
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  t.mock.timers.tick(5000);
  p.reads = 0;
  during = () => t.mock.timers.tick(5000);
  assert.equal((await call('tap', { x: 75, y: 75 })).bad, false);
  assert.equal(p.reads, 1);
  during = () => { t.mock.timers.tick(5000); p.front = 'com.other'; };
  assert.match((await call('tap', { x: 75, y: 75 })).text, /the screen had changed by then, so nothing was done\.\nApp: com\.other/);
  assert.equal(p.did.length, 2);
  turn.end();
  await on.close(p.id);
});

/* ---------- the pane ---------- */

test('the pane: a finger on a turned screen, keys, text, and a picture only when it changed', async () => {
  const p = fake.add('pane', { turn: 1 }); // the panel is 720 wide, the upright picture 1280
  const d = desk();
  assert.deepEqual(await d.shot(p.id, { long: 900 }), { running: false, starting: false });
  await assert.rejects(d.act(p.id, { action: 'key', key: 'back' }), /Máy ảo chưa mở/);
  assert.deepEqual(await d.open(p.id), { already: false });
  p.did = [];
  const one = await d.shot(p.id, { long: 900 });
  assert.deepEqual([one.running, one.ours, one.slow, one.w, one.h, one.turn, p.size], [true, true, false, 1280, 720, 1, [900, 900]]);
  assert.ok(one.png);
  const { png, ...same } = one;
  assert.deepEqual(await d.shot(p.id, { long: 900, was: one.hash }), same);
  p.blind = true; // the port cannot take one: adb's is used, upright already
  const other = await d.shot(p.id, { long: 900 });
  assert.deepEqual([other.running, other.turn, Boolean(other.png)], [true, 0, true]);
  p.blind = false;
  p.did = [];

  await d.act(p.id, { action: 'finger', points: [{ x: 0, y: 0, t: 0 }, { x: 0.5, y: 0.5, t: 30 }, { x: 9, y: 'x', t: 1 }] });
  assert.deepEqual(p.touches, [[720, 0, 1], [360, 640, 1], [360, 640, 0]]);
  p.failsAt = 4; // something goes wrong on the way: the finger is lifted all the same
  await assert.rejects(d.act(p.id, { action: 'finger', points: [{ x: 0, y: 0, t: 0 }, { x: 0.5, y: 0.5, t: 10 }] }), /sendTouch: 13 not now/);
  assert.deepEqual(p.touches.slice(3), [[720, 0, 1], [360, 640, 0]]);
  await d.act(p.id, { action: 'key', key: 'delete', times: 3 });
  await d.act(p.id, { action: 'key', key: 'all' });
  await d.act(p.id, { action: 'text', text: 'chào' });
  assert.deepEqual([p.did, p.clipboard], [['input keyevent 67 67 67', 'input keycombination 113 29', 'input keyevent 279'], 'chào']);
  for (const bad of [{ action: 'key', key: 'power' }, { action: 'key', key: 'constructor' }, { action: 'shell', text: 'rm -rf /' }, {}]) await assert.rejects(d.act(p.id, bad), /Thao tác không hợp lệ/);
  await assert.rejects(d.act(p.id, { action: 'finger', points: 'x' }), /Thiếu điểm chạm/);
  await assert.rejects(d.act('avd:nope', { action: 'key', key: 'back' }), /Không còn máy ảo này/);
  await assert.rejects(d.open('avd:../../x'), /Không còn máy ảo này/);

  // ACVX quits: Android is switched off without waiting for it
  await d.quit();
  await until(() => !pidOf(mob(p)));
  assert.deepEqual(p.did.at(-1), OFF);
});

test('one you opened in Android Studio: joined over adb, never closed by ACVX', async () => {
  const p = fake.openElsewhere(fake.add('yours', { xml: app('Vào'), png: pngOf(72, 128, 4, () => [9, 9, 9, 255], () => 0) }));
  const { on, turn, call, cards } = await turnOn(p);
  assert.equal(turn.already, true);
  p.did = [];
  await call('elements');
  assert.equal((await call('tap', { n: 1 })).bad, false);
  assert.match((await call('type', { text: 'có dấu' })).text, /only plain English letters/);
  assert.equal(cards.length, 2);
  turn.end();
  const shot = await on.shot(p.id, { long: 64 });
  assert.deepEqual([shot.ours, shot.slow, shot.w, shot.h, pngSize(Buffer.from(shot.png, 'base64'))], [false, true, 72, 128, { width: 36, height: 64 }]);
  p.did = [];
  await on.act(p.id, { action: 'finger', points: [{ x: 0.5, y: 0.5, t: 0 }, { x: 0.5, y: 0.5, t: 60 }] });
  await on.act(p.id, { action: 'finger', points: [{ x: 0.5, y: 0.9, t: 0 }, { x: 0.5, y: 0.1, t: 300 }] });
  assert.deepEqual(p.did, ['input tap 360 640', 'input swipe 360 1152 360 128 300']);
  await assert.rejects(on.act(p.id, { action: 'text', text: 'ệ' }), /chỉ gõ được chữ không dấu/);
  await assert.rejects(on.close(p.id), /được mở ở ngoài ACVX/);
  await on.quit();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(pidOf(mob(p)), p.child.pid, 'still yours');
});
