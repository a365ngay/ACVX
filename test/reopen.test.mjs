/*
 * U4: ACVX opened again after its server ended by itself. The real desktop/server.mjs runs here on a port and a home of
 * its own, is killed in the middle, and opened again the way the shell does it. Nothing may go on by itself then.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';

import { openBackend } from '../src/app.mjs';
import { createChat, loadChat, readQueue, saveChat } from '../src/chats.mjs';
import { backendHolder, buttonOn, markSafe, recoveryDir, safeMark, setButton, takeBackend } from '../src/reopen.mjs';
import { setApart, skipDue } from '../src/web/safe.mjs';
import { startWebUi } from '../src/web/server.mjs';
import { cut, freePort, home, page, start, url } from './reopen-home.mjs';

test('only one server on this data, whatever its port; the system lets go of it when the program is killed', async (t) => {
  const h = home();
  const mine = takeBackend(5001, h.env);
  assert.equal(takeBackend(5001, h.env), 'held');
  assert.equal(takeBackend(5002, h.env), 'held', 'another port is no other data');
  assert.deepEqual(backendHolder(h.env), { port: 5001, pid: process.pid, state: 'starting' });
  takeBackend(5002, home().env).release(); // other data is another ACVX
  mine.release();
  const kid = spawn(process.execPath, ['--expose-gc', '--input-type=module', '-e', `const { takeBackend } = await import(${url('src/reopen.mjs')}); takeBackend(5001); globalThis.gc(); await new Promise((r) => { setTimeout(r, 50); }); globalThis.gc(); console.log('has it'); setInterval(() => {}, 1000);`], { env: h.env, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => { kid.kill('SIGKILL'); });
  await new Promise((ok) => { kid.stdout.once('data', ok); });
  assert.equal(takeBackend(5001, h.env), 'held');
  kid.kill('SIGKILL');
  await new Promise((ok) => { kid.on('exit', ok); });
  let again;
  for (let i = 0; i < 50 && (again = takeBackend(5001, h.env)) === 'held'; i += 1) await new Promise((r) => { setTimeout(r, 100); });
  again.release();
});

test('the mark: nothing of a message in it, and one that cannot be read keeps ACVX waiting for you', () => {
  const h = home();
  assert.equal(safeMark(h.env), null);
  markSafe('0123abcd', h.env, 5);
  assert.deepEqual(JSON.parse(readFileSync(join(recoveryDir(h.env), 'state.json'), 'utf8')), { generation: '0123abcd', startedAt: 5, state: 'safe' });
  writeFileSync(join(recoveryDir(h.env), 'state.json'), '{"gen');
  assert.deepEqual(safeMark(h.env), { generation: null, startedAt: null, state: 'safe' });
  assert.equal(buttonOn(h.env), true); setButton(false, h.env); assert.equal(buttonOn(h.env), false); setButton(true, h.env); assert.equal(buttonOn(h.env), true);
});

test('what cannot be copied first is not touched', () => {
  const h = home();
  const ids = cut(h);
  mkdirSync(join(recoveryDir(h.env), 'copy-77.json'), { recursive: true });
  assert.throws(() => setApart(h.cfg(), h.env, { now: 77 }));
  assert.equal(readQueue(h.cfg(), ids.chat)[0].state, undefined);
  assert.equal(loadChat(h.cfg(), ids.waits).interrupted.wait, true);
});

test('killed in the middle and opened safely: nothing runs, nothing is lost, and it is told what may have run', async (t) => {
  const h = home();
  const ids = cut(h);
  const port = await freePort();
  const a = start(t, h, port, { safe: 'aaaa0001' });
  assert.equal(await a.said(), 'READY', a.err);
  const api = await page(port);
  const d = await api('recovery');
  assert.equal(d.safe, true);
  const it = d.items.find((x) => x.chat === ids.chat);
  assert.deepEqual([it.ran, it.steps, it.queued], ['maybe', ['Bash'], 2]);
  await new Promise((r) => { setTimeout(r, 8000); }); // schedules look after 5 s, quota after 6 s, cut off turns after 2 s
  assert.equal(h.calls(), 0, 'no agent was called');
  const queue = readQueue(h.cfg(), ids.chat);
  assert.deepEqual(queue.map((x) => [x.id, x.text, x.state]), [['q1', 'and then this', 'held'], ['q2', 'unsure', 'unknown']]);
  assert.equal(loadChat(h.cfg(), ids.waits).interrupted.wait, undefined);
  assert.equal(loadChat(h.cfg(), ids.waits).interrupted.text, 'later');
  const copy = readdirSync(recoveryDir(h.env)).find((f) => f.startsWith('copy-'));
  const kept = JSON.parse(readFileSync(join(recoveryDir(h.env), copy), 'utf8')).waits;
  assert.equal(kept.find((x) => x.chat === ids.waits).interrupted.wait, true, 'the copy has it as it was');
  assert.equal((await api('telegram/settings', { on: true })).status, 409);

  // killed again, and opened from its icon this time: it still waits for you
  a.kid.kill('SIGKILL'); await a.gone;
  const b = start(t, h, port);
  assert.equal(await b.said(), 'READY', b.err);
  const api2 = await page(port);
  assert.equal((await api2('recovery')).safe, true);
  // you end it: the time that passed is not caught up on, and what was cut off still waits
  const ended = await api2('recovery/end', {});
  assert.deepEqual([ended.status, ended.safe, ended.skipped], [200, false, 1]);
  assert.equal(safeMark(h.env), null);
  await new Promise((r) => { setTimeout(r, 7000); });
  assert.equal(h.calls(), 0);
  const s = loadChat(h.cfg(), ids.timed).schedules[0];
  assert.ok(s.missedAt && s.nextAt > Date.now());
  // and what you ask for runs, once
  assert.equal((await api2(`chats/${ids.chat}/resume`, {})).status, 200);
  for (let i = 0; i < 100 && !h.calls(); i += 1) await new Promise((r) => { setTimeout(r, 100); });
  assert.equal(h.calls(), 1);
});

test('the same data opened as always: there an agent is called by itself (what the test above rules out)', async (t) => {
  const h = home();
  cut(h, { phase: 'prepare', open: [] });
  const x = start(t, h, await freePort());
  assert.equal(await x.said(), 'READY', x.err);
  for (let i = 0; i < 150 && !h.calls(); i += 1) await new Promise((r) => { setTimeout(r, 100); });
  assert.ok(h.calls() > 0);
});

test('what the agent never had is told so, and what nobody knows is not known', async (t) => {
  for (const [how, ran] of [[{ phase: 'prepare', open: [] }, 'no'], [{ phase: null }, 'unknown'], [{ phase: 'run', open: [] }, 'maybe']]) {
    const h = home();
    const ids = cut(h, how);
    const port = await freePort();
    const x = start(t, h, port, { safe: 'aaaa0002' });
    assert.equal(await x.said(), 'READY', x.err);
    assert.equal((await (await page(port))('recovery')).items.find((i) => i.chat === ids.chat).ran, ran);
    x.kid.kill('SIGKILL'); await x.gone;
  }
});

test('two presses at once: one server, the other joins it', async (t) => {
  const h = home();
  cut(h);
  const port = await freePort();
  const both = [start(t, h, port, { safe: 'aaaa0003' }), start(t, h, port, { safe: 'aaaa0004' })];
  assert.deepEqual((await Promise.all(both.map((x) => x.said()))).sort(), ['READY', 'REUSED'], both.map((x) => x.err).join('\n'));
  assert.equal(h.calls(), 0);
});

test('the port belongs to another program: no server, and it is not ended', async (t) => {
  const h = home();
  const other = net.createServer((s) => s.end());
  await new Promise((ok) => { other.listen(0, '127.0.0.1', ok); });
  t.after(() => other.close());
  const x = start(t, h, other.address().port, { safe: 'aaaa0005' });
  assert.equal(await x.said(), 'GONE');
  assert.equal(other.listening, true);
});

test('a time that passed is skipped once and the others stay', () => {
  const h = home();
  const { timed } = cut(h);
  assert.equal(skipDue(h.cfg()), 1);
  assert.equal(skipDue(h.cfg()), 0);
  assert.equal(loadChat(h.cfg(), timed).schedules[0].enabled, true);
});

/** `acm ui` as you type it. Resolves to { kid, url } of its page, or { code, said } when it ended. */
async function acmUi(t, h, port) {
  const kid = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent("const real = globalThis.fetch; globalThis.fetch = (u, o) => (String(u).startsWith('http://127.0.0.1') ? real(u, o) : Promise.reject(new Error('offline')));")}`, new URL('../bin/acm.mjs', import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, ''), 'ui', '--port', String(port), '--no-open'], { env: h.env, stdio: ['ignore', 'pipe', 'pipe'] });
  let said = ''; let code = null;
  const gone = new Promise((ok) => { kid.on('close', (c) => { code = c ?? 'killed'; ok(); }); });
  for (const s of [kid.stdout, kid.stderr]) s.on('data', (d) => { said += d; });
  t.after(async () => { kid.kill('SIGKILL'); await gone; });
  for (let i = 0; i < 600 && code === null && !/acm ui đang chạy/.test(said); i += 1) await new Promise((r) => { setTimeout(r, 50); });
  return { kid, code, said };
}

test('acm ui stays safe too, and there is no second server on the same data by another port', async (t) => {
  const h = home();
  const ids = cut(h);
  const port = await freePort();
  const a = start(t, h, port, { safe: 'aaaa0006' });
  assert.equal(await a.said(), 'READY', a.err);
  const beside = await acmUi(t, h, await freePort());
  assert.equal(beside.code, 0, beside.said);
  assert.match(beside.said, new RegExp(`http://127\\.0\\.0\\.1:${port}/`), 'told where the one that runs is');
  a.kid.kill('SIGKILL'); await a.gone;
  const again = await freePort();
  const ui = await acmUi(t, h, again);
  assert.equal(ui.code, null, ui.said);
  assert.equal((await (await page(again))('recovery')).safe, true);
  await new Promise((r) => { setTimeout(r, 8000); }); // schedules look after 5 s, quota after 6 s
  assert.equal(h.calls(), 0);
  assert.equal(loadChat(h.cfg(), ids.timed).schedules[0].lastAt, undefined);
  // the window of the desktop app looks at its own port only: it is told where the other one is, and starts none
  const app = start(t, h, await freePort());
  assert.equal(await app.said(), 'GONE');
  assert.match(app.err, new RegExp(`http://127\\.0\\.0\\.1:${again}/`));
});

/** A turn that is at work in some server. */
function atWork(h) {
  const chat = createChat(h.cfg(), { cwd: h.cwd });
  Object.assign(chat, { turnAt: Date.now(), pendingTurn: { turn: 'T9', text: 'still at it', at: Date.now() } });
  saveChat(h.cfg(), chat);
  return () => { const x = loadChat(h.cfg(), chat.id); return [x.pendingTurn?.turn, x.interrupted ?? null]; };
}
const mute = async (t) => { const s = net.createServer(() => {}); await new Promise((ok) => { s.listen(0, '127.0.0.1', ok); }); t.after(() => s.close()); return s.address().port; };

test('a server that has the data and does not answer: none beside it, and its turn is not called cut off', { timeout: 60_000 }, async (t) => {
  const h = home();
  const turn = atWork(h);
  const port = await mute(t);
  const hung = takeBackend(port, h.env);
  t.after(() => hung.release());
  hung.note('up');
  for (const at of [port, await freePort()]) await assert.rejects(openBackend({ port: at, env: h.env, waits: { ms: 300 } }), /không trả lời/);
  assert.deepEqual(turn(), ['T9', null]);
});

test('somebody has the port and no lock (an older ACVX): no chat is looked at', async (t) => {
  const h = home();
  const turn = atWork(h);
  await assert.rejects(startWebUi({ port: await mute(t), env: h.env }), { code: 'EADDRINUSE' });
  assert.deepEqual(turn(), ['T9', null]);
});

test('one that said it is closing is not waited for to its end, and the lock is taken when it has gone', { timeout: 60_000 }, async (t) => {
  const h = home();
  const last = takeBackend(await freePort(), h.env);
  last.note('closing');
  await assert.rejects(openBackend({ port: await freePort(), env: h.env, safe: 'aaaa0007', waits: { ms: 300 } }), /không trả lời/, 'not by a safe start');
  // this one server runs in here: nothing of it asks outside
  const real = globalThis.fetch;
  globalThis.fetch = (u, o) => (String(u).startsWith('http://127.0.0.1') ? real(u, o) : Promise.reject(new Error('offline')));
  t.after(() => { globalThis.fetch = real; });
  const port = await freePort();
  const next = await openBackend({ port, env: h.env, waits: { ms: 300 } });
  t.after(async () => { await next.stopAll(); next.server.close(); next.held.release(); });
  assert.equal(backendHolder(h.env).state, 'closing');
  last.release();
  for (let i = 0; i < 60 && backendHolder(h.env).state !== 'up'; i += 1) await new Promise((r) => { setTimeout(r, 100); });
  assert.deepEqual(backendHolder(h.env), { port, pid: process.pid, state: 'up' });
  assert.equal(takeBackend(port, h.env), 'held');
});

test('the card about a server that does not answer: every language, and a button only where this window may end it', () => {
  const code = readFileSync(new URL('../src-tauri/src/hung.js', import.meta.url), 'utf8');
  const el = (tag) => ({ tag, style: {}, kids: [], parentNode: null, contains: () => false, append(x) { this.kids.push(x); }, setAttribute() {}, addEventListener() {}, remove() { shown = null; } });
  let shown = null; let dialogs = []; let again = null;
  const words = new Set();
  for (const lang of ['vi', 'en', 'zh', 'ja', 'ko', 'fr', 'de', 'es', 'pt', 'th']) {
    const document = { documentElement: { lang }, body: { append(x) { shown = x; x.parentNode = this; } }, createElement: el, getElementById: () => shown, querySelectorAll: () => dialogs };
    dialogs = [];
    const window = {};
    new Function('window', 'document', 'navigator', 'location', 'setInterval', 'clearInterval', code)(window, document, { language: lang }, {}, (fn) => { again = fn; }, () => { again = null; });
    window.__acvxHung({ on: true, own: true });
    assert.deepEqual(shown.kids.map((k) => [k.tag, Boolean(k.textContent)]), [['strong', true], ['div', true], ['div', true], ['button', true]], lang);
    words.add(shown.kids[0].textContent);
    const dialog = { contains: () => false, append(x) { x.parentNode = this; } };
    dialogs = [dialog]; again();
    assert.equal(shown.parentNode, dialog, 'a dialog was opened over it: into the dialog, where it can be pressed');
    dialogs = []; again();
    assert.equal(shown.parentNode, document.body);
    window.__acvxHung({ on: true, own: false });
    assert.equal(shown.kids.some((k) => k.tag === 'button'), false);
    window.__acvxHung({ on: false });
    assert.equal(shown, null);
    assert.equal(again, null);
  }
  assert.equal(words.size, 10);
});
