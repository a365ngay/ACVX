/*
 * Review 3, R3-01 to R3-05 (R3-03 through the server is in desktop-grant.test.mjs): a message that was written is never
 * lost by a chat that goes back, and an agent types only where it is known to be allowed. No real desktop is touched.
 */
import './zz-timers.mjs';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';

import { appendChatTranscript, chatPaths, createChat, cutChatTranscript, readChatTranscript, readRewound } from '../src/chats.mjs';
import { loadConfig, saveConfig } from '../src/config.mjs';
import { createDesktop, createHost } from '../src/desktop-mcp.mjs';
import { Clip } from '../src/desktop/x11-clip.mjs';
import { configFile } from '../src/paths.mjs';
import { initAcm } from '../src/profiles.mjs';
import { makeSandbox, silent } from './helpers.mjs';

const { env, root } = makeSandbox();
initAcm({ log: silent });
const cfg = loadConfig();
const CHATS = new URL('../src/chats.mjs', import.meta.url).href;
const CONFIG = new URL('../src/config.mjs', import.meta.url).href;

/* ---------- R3-01 ---------- */

const say = (n, role) => ({ ts: `2026-12-24T10:00:0${n}.000Z`, role, text: `tin ${n}` });
const chatOf3 = () => {
  const chat = createChat(cfg, { cwd: root });
  appendChatTranscript(cfg, chat.id, [say(0, 'user'), say(1, 'assistant'), say(2, 'user')]);
  return chat;
};
/** Runs `then` once the part that leaves was written to .rewound and before the history gets its new file: that is where the cut takes the first bytes of what it read. */
const AT_THE_POINT = `(then) => {
  const was = Buffer.prototype.subarray;
  Buffer.prototype.subarray = function (...a) {
    if (a[0] === 0 && this.includes('tin 2')) { Buffer.prototype.subarray = was; then(); }
    return was.apply(this, a);
  };
}`;
const atThePoint = eval(AT_THE_POINT); // the same text goes into a process of its own below
const child = (code, ...args) => ['--no-warnings', '--input-type=module', '-e', `import { appendFileSync } from 'node:fs';
  import { appendChatTranscript, chatPaths, cutChatTranscript, readChatTranscript } from ${JSON.stringify(CHATS)};
  import { loadConfig } from ${JSON.stringify(CONFIG)};
  const cfg = loadConfig(); const [id, ...args] = process.argv.slice(1);
  ${code}`, ...args];

for (const [how, code] of [
  ['by ACVX', "appendChatTranscript(cfg, id, [{ ts: 'x', role: 'user', text: 'của B' }]);"],
  ['by anything else', "appendFileSync(chatPaths(cfg, id).transcript, JSON.stringify({ ts: 'x', role: 'user', text: 'của B' }) + '\\n');"],
]) test(`R3-01: a message another process writes while the chat goes back stays (${how}), and nothing is cut`, () => {
  const chat = chatOf3();
  let ran = null;
  atThePoint(() => { ran = spawnSync(process.execPath, child(code, chat.id), { env, encoding: 'utf8' }); });
  assert.throws(() => cutChatTranscript(cfg, chat.id, 2), (e) => e.status === 409 && /vừa được ghi thêm/.test(e.message));
  assert.equal(ran?.status, 0, ran?.stderr);
  assert.deepEqual(readChatTranscript(cfg, chat.id).map((e) => e.text), ['tin 0', 'tin 1', 'tin 2', 'của B']);
  assert.deepEqual(readRewound(cfg, chat.id), [], 'what was not cut is not kept as cut');
  // asked again it is done, and what left is kept, the message of the other one too
  cutChatTranscript(cfg, chat.id, 2);
  assert.deepEqual(readChatTranscript(cfg, chat.id).map((e) => e.text), ['tin 0', 'tin 1']);
  assert.deepEqual(readRewound(cfg, chat.id).flatMap((r) => r.entries.map((e) => e.text)), ['tin 2', 'của B']);
});

test('R3-01: two go back at once and one takes long: the other does not cut without the lock, and what leaves is kept once', () => {
  const chat = chatOf3();
  let ran = null;
  atThePoint(() => { ran = spawnSync(process.execPath, child("try { cutChatTranscript(cfg, id, 1); console.log('cut'); } catch (e) { console.log(e.status); }", chat.id), { env, encoding: 'utf8' }); });
  try { cutChatTranscript(cfg, chat.id, 2); } catch (e) { assert.equal(e.status, 409); }
  assert.equal(ran?.status, 0, ran?.stderr);
  const kept = [...readChatTranscript(cfg, chat.id), ...readRewound(cfg, chat.id).flatMap((r) => r.entries)].map((e) => e.text).sort();
  assert.deepEqual(kept, ['tin 0', 'tin 1', 'tin 2'], 'each once');
  assert.equal(ran.stdout.trim(), '409', 'nothing was changed, and who asked is told');
  assert.deepEqual(readChatTranscript(cfg, chat.id).map((e) => e.text), ['tin 0', 'tin 1'], 'the one that has the lock did it');
});

test('R3-01: a process that dies in the middle of it leaves the history whole and no lock behind', () => {
  const chat = chatOf3();
  const was = readFileSync(chatPaths(cfg, chat.id).transcript);
  const r = spawnSync(process.execPath, child(`(${AT_THE_POINT})(() => process.kill(process.pid, 'SIGKILL')); cutChatTranscript(cfg, id, 2); console.log('cut');`, chat.id), { env, encoding: 'utf8' });
  assert.ok(r.status !== 0 && !r.stdout.includes('cut'), r.stderr);
  assert.deepEqual(readFileSync(chatPaths(cfg, chat.id).transcript), was);
  const at = Date.now();
  appendChatTranscript(cfg, chat.id, [say(3, 'assistant')]);
  assert.ok(Date.now() - at < 900, 'the next one does not wait for a dead one');
  cutChatTranscript(cfg, chat.id, 2);
  assert.deepEqual(readChatTranscript(cfg, chat.id).map((e) => e.text), ['tin 0', 'tin 1']);
});

test('R3-01: two processes take the chat back over and over while two others write: every message is somewhere', { timeout: 120_000 }, async () => {
  const chat = chatOf3();
  const N = 60;
  // refused while another has the lock for long: then it is not in, and is written again, as the app does
  const write = `for (let i = 0; i < ${N}; i += 1) for (let tries = 0; ; tries += 1) {
      try { appendChatTranscript(cfg, id, [{ ts: 'x', role: 'user', text: args[0] + i }]); break; } catch (e) { if (e.code !== 'EHISTORYBUSY' || tries > 20) throw e; }
    }`;
  const cut = `let done = 0;
    for (const until = Date.now() + 60_000; done < 25 && Date.now() < until;) {
      const n = readChatTranscript(cfg, id).length;
      if (n < 4) { await new Promise((ok) => setTimeout(ok, 5)); if (args[0] === 'stop' || (args[1] = (args[1] ?? 0) + 1) > 400) break; continue; }
      try { cutChatTranscript(cfg, id, n - 1); done += 1; } catch (e) { if (e.status !== 409 && !['EPERM', 'EBUSY', 'EACCES'].includes(e.code) && !/^No message/.test(e.message)) throw e; }
    }
    console.log(done);`;
  const run = (code, ...args) => new Promise((ok) => {
    const p = spawn(process.execPath, child(code, chat.id, ...args), { env });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
    p.on('close', (status) => ok({ status, out, err }));
  });
  const all = await Promise.all([run(write, 'a'), run(write, 'b'), run(cut), run(cut)]);
  for (const r of all) assert.equal(r.status, 0, r.err);
  assert.ok(Number(all[2].out) + Number(all[3].out) > 0, 'the chat did go back meanwhile');
  const texts = [...readChatTranscript(cfg, chat.id), ...readRewound(cfg, chat.id).flatMap((r) => r.entries)].map((e) => e.text).sort();
  const want = ['tin 0', 'tin 1', 'tin 2', ...['a', 'b'].flatMap((w) => Array.from({ length: N }, (_, i) => w + i))].sort();
  assert.deepEqual(texts, want, 'each once');
});

/* ---------- R3-02, R3-04 ---------- */

const fakeHost = (over = {}) => {
  const calls = [];
  const answers = { shot: { data: 'AAAA', left: 0, top: 0, width: 1280, height: 720, scale: 1 }, foreground: { hwnd: 1, process: 'notepad' }, at: { hwnd: 1, process: 'notepad' }, reclaim: { interrupted: false }, windows: [], ...over };
  return { calls, sent: () => calls.filter((c) => ['keys', 'type', 'paste', 'click'].includes(c)).length, async call(op, a) { calls.push(op); const v = answers[op]; return typeof v === 'function' ? v(a) : v ?? 'ok'; } };
};
const said = (r) => (r.isError ? r.content.at(-1).text : 'ok');

test('R3-02: ACVX\'s settings go away while its desktop server runs: nothing more is done; a server started by hand goes on', async () => {
  const c = loadConfig();
  c.mcp.servers.desktop = { enabled: true, command: process.execPath, args: ['desktop-mcp.mjs'], targets: ['claude'] };
  saveConfig(c);
  const used = fakeHost(), idle = fakeHost();
  const a = createDesktop({ host: used, env }), b = createDesktop({ host: idle, env });
  await a.call('screenshot');
  assert.equal(said(await a.call('click', { x: 5, y: 5 })), 'ok');
  const whole = readFileSync(configFile(env));
  rmSync(configFile(env));
  try {
    used.calls.length = 0;
    assert.match(said(await a.call('click', { x: 5, y: 5 })), /không xác minh được quyền/);
    assert.match(said(await a.call('screenshot')), /không xác minh được quyền/);
    assert.deepEqual(used.calls, ['release', 'release'], 'and the screen is given back');
    assert.match(said(await b.call('screenshot')), /không xác minh được quyền/, 'also when it had not done a step yet');
    // started by ACVX after they were gone: it says so itself
    assert.match(said(await createDesktop({ host: fakeHost(), env: { ...env, ACM_DESKTOP_GRANT: 'g' } }).call('screenshot')), /không xác minh được quyền/);
    assert.equal(said(await createDesktop({ host: fakeHost(), env: { ACM_HOME: mkdtempSync(join(tmpdir(), 'acm-nohome-')) } }).call('screenshot')), 'ok');
  } finally { writeFileSync(configFile(env), whole); }
  assert.equal(said(await a.call('screenshot')), 'ok');
});

for (const platform of ['win32', 'darwin', 'linux']) test(`R3-04: no key goes to a window that is not known, or that is kept away from (${platform})`, async () => {
  const desk = (over, grant = () => 'control') => { const host = fakeHost(over); return { host, d: createDesktop({ host, platform, env, grant }) }; };
  // it cannot be told who has the keyboard
  for (const foreground of [() => { throw new Error('gone'); }, null, { hwnd: 0, title: '', process: '' }, { hwnd: 7, process: '?', names: [] }]) {
    const { host, d } = desk({ foreground });
    for (const [tool, args] of [['key', { keys: 'a enter' }], ['type', { text: 'abc' }], ['type', { text: 'abc', method: 'keys' }]]) assert.match(said(await d.call(tool, args)), /chưa xác định được cửa sổ/);
    assert.equal(host.sent(), 0);
  }
  // none for a moment, between two windows
  let n = 0;
  let { host, d } = desk({ foreground: () => (n++ ? { process: 'notepad' } : null) });
  assert.equal(said(await d.call('key', { keys: 'enter' })), 'ok');
  assert.equal(host.sent(), 1);
  // the first key brings a password manager to the front
  n = 0;
  ({ host, d } = desk({ foreground: () => ({ process: n++ ? 'KeePass' : 'notepad' }) }));
  assert.match(said(await d.call('key', { keys: 'a enter b' })), /danh sách chặn.*Đã bấm 1\/3/);
  assert.equal(host.sent(), 1);
  // so it is in a long text that goes in key by key
  n = 0;
  ({ host, d } = desk({ foreground: () => ({ process: n++ > 1 ? 'KeePass' : 'notepad' }) }));
  assert.match(said(await d.call('type', { text: 'ơ'.repeat(175), method: 'keys' })), /danh sách chặn.*Đã gõ 100\/175/);
  assert.equal(host.sent(), 2);
  // taken back half way
  n = 0;
  ({ host, d } = desk({ keys: () => { n = 1; } }, () => (n ? 'none' : 'control')));
  assert.match(said(await d.call('key', { keys: 'a enter' })), /đã gỡ quyền desktop.*Đã bấm 1\/2/);
  assert.equal(host.sent(), 1);
  // a click on a window nobody knows; on the bare screen it may
  ({ host, d } = desk({ at: { hwnd: 9, process: '' } }));
  await d.call('screenshot');
  assert.match(said(await d.call('click', { x: 5, y: 5 })), /không xác định được cửa sổ/);
  ({ host, d } = desk({ at: null }));
  await d.call('screenshot');
  assert.equal(said(await d.call('click', { x: 5, y: 5 })), 'ok');
});

test('R3-04: the host is told which window was looked at; one Enter stays one; a long text stops when another window comes to the front', async () => {
  const sent = [];
  let n = 0, front = () => 5;
  const d = createDesktop({ host: fakeHost({ foreground: () => ({ hwnd: front(), process: 'xterm', names: ['xterm'] }), ...Object.fromEntries(['type', 'paste', 'keys'].map((op) => [op, (a) => { sent.push([op, a.text, a.into]); return 'ok'; }])) }), platform: 'linux', env, grant: () => 'control' });
  const into = { hwnd: 5, names: ['xterm'] };
  await d.call('type', { text: 'dán' }); await d.call('key', { keys: 'enter' });
  assert.deepEqual(sent.splice(0), [['paste', 'dán', into], ['keys', undefined, into]]);
  assert.equal(said(await d.call('type', { text: `${'x'.repeat(49)}\r\nls\rpwd`, method: 'keys' })), 'ok');
  assert.equal(sent.splice(0).map((s) => s[1].replace(/\r\n?/g, '\n')).join(''), `${'x'.repeat(49)}\nls\npwd`, 'as x11-input.mjs reads each piece');
  front = () => (n++ ? 6 : 5);
  assert.match(said(await d.call('type', { text: 'z'.repeat(120), method: 'keys' })), /cửa sổ khác vừa lên trước.*Đã gõ 50\/120/);
  assert.equal(sent.splice(0).length, 1);
  n = 0;
  assert.equal(said(await d.call('key', { keys: 'alt+tab enter' })), 'ok', 'a shortcut may change the window on purpose');
});

test('stopped between two pieces of a long text: nothing more is typed, and no other host is started', async () => {
  let started = 0, typed = 0, looked = 0, host = null;
  const spawnFn = () => {
    started += 1;
    const c = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill() {} });
    c.stdin.on('data', (d) => {
      for (const line of String(d).split('\n').filter(Boolean)) {
        const { id, op } = JSON.parse(line);
        if (op === 'type') typed += 1;
        // the third look at the window is still out when it is stopped
        if (op === 'foreground' && (looked += 1) === 3) { setImmediate(() => host.stop()); continue; }
        c.stdout.write(`${JSON.stringify({ id, result: { reclaim: { interrupted: false }, foreground: { hwnd: 1, process: 'notepad' } }[op] ?? 'ok' })}\n`);
      }
    });
    setImmediate(() => c.stdout.write('{"ready":true}\n'));
    return c;
  };
  host = createHost({ platform: 'win32', spawnFn });
  const d = createDesktop({ host, platform: 'win32', env, grant: () => 'control' });
  assert.match(said(await d.call('type', { text: 'x'.repeat(500), method: 'keys' })), /Đã gõ 100\/500/);
  assert.deepEqual([started, typed], [1, 2]);
  await assert.rejects(host.call('ping'), /đã dừng/);
  assert.equal(started, 1);
});

test('R3-04: a long text goes in whole, in pieces that cut no character', async () => {
  const got = [];
  const d = createDesktop({ host: fakeHost({ type: (a) => { got.push(a.text); } }), platform: 'win32', env, grant: () => 'control' });
  const text = `${'x'.repeat(49)}😀\nhàng hai ${'y'.repeat(80)}`;
  assert.equal(said(await d.call('type', { text, method: 'keys' })), 'ok');
  assert.equal(got.join(''), text);
  assert.ok(got.length > 2 && got.every((p) => p.isWellFormed()));
});

/* ---------- R3-05 ---------- */

/** An X server as far as the clipboard goes. `give(name)`: what program 77, which holds the clipboard, gives for that form: a Buffer, false (it refuses), null (it does not answer). */
async function fakeX(give, held = ['CLIPBOARD']) {
  const names = new Map([['PRIMARY', 1], ['ATOM', 4], ['STRING', 31]]), props = new Map(), owners = new Map();
  const nameOf = (id) => [...names].find(([, v]) => v === id)?.[0];
  const event = (...n) => { const m = Buffer.alloc(32); n.forEach((v, i) => m.writeUInt32LE(v, 4 + i * 4)); return m; };
  let clip = null;
  const x = {
    root: 5, room: 1000, id: () => 100, sync: async () => {}, sameClient: () => true,
    atom: async (n) => { if (!names.has(n)) names.set(n, 200 + names.size); return names.get(n); },
    atomName: async (id) => nameOf(id),
    ask: async (_op, _d, b) => { const m = Buffer.alloc(32); m.writeUInt32LE(owners.get(b.readUInt32LE(0)) ?? 0, 8); return m; },
    setProperty: (w, p, type, format, data) => { props.set(p, { type, format, data }); setImmediate(() => clip.event(28, event(w, p, 1))); },
    property: async (_w, p) => { const v = props.get(p) ?? null; props.delete(p); return v; },
    tell(op, _d, b) {
      const at = (i) => b.readUInt32LE(i * 4);
      if (op === 22) owners.set(at(1), at(0));
      if (op !== 24 || owners.get(at(1)) !== 77) return;
      const got = give(nameOf(at(2)), x);
      if (got === null) return;
      if (got) props.set(at(3), { type: at(2), format: nameOf(at(2)) === 'TARGETS' ? 32 : 8, data: got });
      setImmediate(() => clip.event(31, event(0, at(0), at(1), at(2), got ? at(3) : 0)));
    },
  };
  clip = await Clip.start(x);
  for (const n of held) owners.set(names.get(n), 77);
  const targets = (...list) => { const b = Buffer.alloc(list.length * 4); list.forEach((n, i) => { if (!names.has(n)) names.set(n, 200 + names.size); b.writeUInt32LE(names.get(n), i * 4); }); return b; };
  return { clip, owner: (n) => owners.get(names.get(n)) ?? 0, targets };
}

for (const held of ['CLIPBOARD', 'PRIMARY']) test(`R3-05: what you had copied and cannot be read is not taken away (${held})`, async () => {
  const { clip, owner } = await fakeX(() => null, [held]);
  let pressed = 0;
  await assert.rejects(clip.paste('mới', async () => { pressed += 1; throw new Error('press'); }, 1), /Chưa dán: không sao lưu được/);
  assert.deepEqual([owner(held), pressed], [77, 0]);
});

test('R3-05: a form that is lost is told from one that has another like it, and from one its owner does not give', async () => {
  const cases = [
    [{ UTF8_STRING: 'chữ', 'text/html': '<b>chữ</b>' }, true],
    [{ UTF8_STRING: 'chữ', 'text/html': 'x'.repeat(2000) }, false], // too long to hold: the formatting would be gone
    [{ 'image/png': 'png', 'image/bmp': 'x'.repeat(2000) }, true], // the same picture
    [{ 'image/png': 'x'.repeat(2000) }, false],
    [{ UTF8_STRING: 'chữ', 'text/rtf': false }, true],
    [{ UTF8_STRING: false, 'text/html': false }, 'nothing'], // offered, and none of it given: nothing to lose
    [{}, 'nothing'],
  ];
  for (const [forms, ok] of cases) {
    let targets = null;
    const s = await fakeX((n) => (n === 'TARGETS' ? targets : forms[n] ? Buffer.from(forms[n]) : false));
    targets = s.targets(...Object.keys(forms));
    const paste = s.clip.paste('mới', async () => { throw new Error('press'); }, 1);
    await assert.rejects(paste, ok ? /^Error: press$/ : /Chưa dán/, JSON.stringify(Object.keys(forms)));
    // done: held by ACVX, with what was there, also after a paste that failed. Not done: still the other program's
    assert.equal(s.owner('CLIPBOARD'), { true: 100, false: 77, nothing: 0 }[ok]);
  }
});
