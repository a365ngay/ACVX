/*
 * No account has quota left: the turn waits and goes on by itself (web/quota-wait.mjs), and the computer is kept awake
 * meanwhile (awake.mjs). Agents, accounts and the system's program are stand-ins.
 */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { awakeCommand, createAwake } from '../src/awake.mjs';
import { createChat, listChats, loadChat, readChatTranscript, saveChat } from '../src/chats.mjs';
import { loadConfig, loadState, profileState, saveConfig, saveState } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { MOST } from '../src/web/quota-wait.mjs';
import { recoverInterrupted } from '../src/web/recover.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
initAcm({ log: silent });
const cfg = loadConfig();

const until = async (what, ms = 15_000) => { const end = performance.now() + ms; for (;;) { const v = await what(); if (v) return v; if (performance.now() > end) throw new Error(`never: ${what}`); await new Promise((r) => setTimeout(r, 15)); } };
const accounts = (at, more = {}) => { const st = loadState(); for (const n of Object.keys(cfg.profiles)) Object.assign(profileState(st, n), { cooldownUntil: at, needsLogin: false, quota: null, ...more }); saveState(st); };
const HOUR = 3_600_000;
const users = (id) => readChatTranscript(cfg, id).filter((e) => e.role === 'user').map((e) => e.text);

/** ACVX with an agent that does what `turns` say, in order. */
async function acvx(t, turns, { on = true } = {}) {
  const c = loadConfig(); c.pool.autoContinue = on; saveConfig(c);
  accounts(0);
  for (const x of listChats(cfg)) if (x.interrupted) { delete x.interrupted; saveChat(cfg, x); }
  const got = []; const awake = [];
  const make = async () => {
    const app = createAcmServer({ token: 't', ensure: async (_, b) => b, fetchImpl: async () => { throw new Error('no network'); }, awake: { want: (x) => { awake.push(x); return x; }, end() {} },
      runTurn: async (o) => { const r = turns[got.length] ?? { ok: true, text: 'xong' }; got.push(o); return typeof r === 'function' ? r(o) : r; } });
    await new Promise((ok) => app.server.listen(0, '127.0.0.1', ok));
    t.after(async () => { await app.stopAll(200); app.server.closeAllConnections(); app.server.close(); });
    return app;
  };
  const app = await make();
  const call = async (path, body) => {
    const r = await fetch(`http://127.0.0.1:${app.server.address().port}/api/${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-acm-token': 't' }, body: body && JSON.stringify(body) });
    const j = await r.json(); if (!r.ok) throw new Error(j.error); return j;
  };
  const { id } = createChat(cfg, { cwd: mkdtempSync(join(tmpdir(), 'acm-wait-')), title: 'Đêm' });
  const send = (text) => call(`chats/${id}/queue`, { text });
  const over = () => until(async () => !(await call(`chats/${id}`)).chat.running);
  return { app, make, call, id, send, over, got, awake, chat: () => loadChat(cfg, id) };
}
const out = (at = Date.now() + HOUR) => ({ ok: false, text: 'làm được một nửa', error: { kind: 'quota', message: 'usage limit reached', resetAt: at } });

test('no account has quota left: off, the turn ends as before', async (t) => {
  const { app, send, over, got, chat } = await acvx(t, [out(), out()], { on: false });
  await send('việc dài'); await until(() => got.length === 2); await over();
  assert.equal(chat().interrupted, undefined);
  accounts(0); assert.equal(app.tickQuotaWait(), null); assert.equal(got.length, 2);
});

test('on: it waits, is told, and goes on once by itself when an account can be used; what you sent meanwhile goes after it', async (t) => {
  const { app, id, call, send, over, got, awake, chat } = await acvx(t, [out(), out()]);
  await send('việc dài'); await until(() => got.length === 2); await over();
  const it = chat().interrupted;
  assert.deepEqual([it.wait, it.why, it.text, it.goes, it.began], [true, 'quota', 'việc dài', 1, true]);
  assert.ok(Math.abs(it.until - Date.now() - HOUR) < 60_000);
  assert.equal(app.status().busy, true, 'ACVX does not close by itself meanwhile');
  await send('rồi viết báo cáo');
  assert.equal(app.tickQuotaWait(), null, 'not before there is quota');
  assert.equal(got.length, 2); assert.equal(awake.at(-1), true);
  accounts(0);
  assert.equal(app.tickQuotaWait(), id); assert.equal(app.tickQuotaWait(), null);
  await until(() => got.length === 4); await over();
  assert.match(got[2].prompt, /tài khoản hết quota[\s\S]*việc dài[\s\S]*đừng làm lại từ đầu/);
  assert.match(got[3].prompt, /rồi viết báo cáo/);
  assert.equal(chat().interrupted, undefined);
  app.tickQuotaWait(); assert.equal(awake.at(-1), false); assert.equal(app.status().busy, false);
  assert.equal((await call(`chats/${id}`)).chat.running, false);
});

test('it runs out again and again: each time it waits; after twenty times it is left to you', async (t) => {
  const { app, send, over, got, chat } = await acvx(t, Array.from({ length: 99 }, () => out()));
  await send('việc rất dài'); await until(() => got.length === 2); await over();
  accounts(0); app.tickQuotaWait(); await until(() => got.length === 4); await over();
  assert.deepEqual([chat().interrupted.goes, chat().interrupted.wait], [2, true]);
  const c = chat(); c.interrupted.goes = MOST; saveChat(cfg, c);
  accounts(0); app.tickQuotaWait(); await until(() => got.length === 6); await over();
  assert.equal(chat().interrupted?.wait, undefined);
});

test('no account could begin: your words go as you wrote them, and show in the chat', async (t) => {
  const { app, id, send, over, got, chat } = await acvx(t, []);
  accounts(Date.now() + HOUR);
  await send('chạy lúc nửa đêm'); await until(() => chat().interrupted?.wait); await over();
  assert.equal(got.length, 0);
  accounts(0); app.tickQuotaWait(); await until(() => got.length === 1); await over();
  assert.equal(got[0].prompt.includes('bị ngắt giữa chừng'), false);
  assert.deepEqual(users(id), ['chạy lúc nửa đêm']);
});

test('a message sent past the queue while one waits: neither is lost, both go in your order', async (t) => {
  const { app, id, send, over, got, chat } = await acvx(t, []);
  accounts(Date.now() + HOUR);
  await send('việc một'); await until(() => chat().interrupted?.wait); await over();
  const r = await fetch(`http://127.0.0.1:${app.server.address().port}/api/chats/${id}/send`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-acm-token': 't' }, body: JSON.stringify({ text: 'việc hai' }) });
  await r.text(); await over();
  assert.deepEqual([chat().interrupted.text, chat().interrupted.added.map((x) => x.text)], ['việc một', ['việc hai']]);
  accounts(0); app.tickQuotaWait(); await until(() => got.length === 1); await over();
  assert.match(got[0].prompt, /việc một\n\nviệc hai/); assert.equal(chat().interrupted, undefined);
});

test('not by itself: days until there is quota, nobody signed in, a step whose result is not known, or when you say so', async (t) => {
  const { app, id, call, send, over, got, chat } = await acvx(t, []);
  accounts(Date.now() + 72 * HOUR);
  await send('một'); await over(); assert.equal(chat().interrupted, undefined);
  accounts(0, { needsLogin: true });
  await send('hai'); await over(); assert.equal(chat().interrupted, undefined);
  accounts(Date.now() + HOUR);
  await send('ba'); await until(() => chat().interrupted?.wait); await over();
  assert.equal((await call(`chats/${id}/no-wait`, {})).ok, true);
  assert.equal(chat().interrupted.text, 'ba', 'still there to go on with by hand');
  accounts(0); assert.equal(app.tickQuotaWait(), null); assert.equal(got.length, 0);
  const c = chat(); c.interrupted = { text: 'x', at: Date.now(), auto: 1, ask: 'step', steps: ['Bash'], why: 'quota' }; saveChat(cfg, c);
  assert.equal(app.tickQuotaWait(), null); assert.equal(got.length, 0);
});

test('ACVX is started anew while it waits: it still waits, and goes on once', async (t) => {
  const { app, make, id, send, over, got, chat } = await acvx(t, [out(), out()]);
  await send('việc dài'); await until(() => got.length === 2); await over();
  await app.stopAll(200); app.server.closeAllConnections(); app.server.close();
  assert.deepEqual(await recoverInterrupted(loadConfig()), []);
  const again = await make();
  assert.equal(again.tickQuotaWait(), null);
  accounts(0); assert.equal(again.tickQuotaWait(), id);
  await until(() => got.length === 3); await until(() => !chat().pendingTurn);
  assert.equal(chat().interrupted, undefined);
});

test('kept awake only while wanted: one program, ended with it, not tried for ever', () => {
  for (const [platform, name] of [['win32', 'powershell.exe'], ['darwin', '/usr/bin/caffeinate'], ['linux', 'systemd-inhibit']]) {
    const [cmd, args] = awakeCommand(platform, 77); assert.equal(cmd, name); assert.match(args.join(' '), /77/);
  }
  assert.equal(awakeCommand('aix', 1), null);
  const kids = [];
  const a = createAwake({ platform: 'win32', pid: 77, run: () => { const k = Object.assign(new EventEmitter(), { killed: 0, kill() { this.killed += 1; } }); kids.push(k); return k; } });
  assert.equal(a.want(false), false); assert.equal(a.want(true), true); a.want(true); assert.equal(kids.length, 1);
  a.want(false); assert.equal(kids[0].killed, 1);
  for (let i = 0; i < 6; i += 1) { a.want(true); kids.at(-1).emit('exit', 1); }
  assert.equal(kids.length, 4); assert.equal(a.want(true), false);
});
