/* Through the server: a chat handed to another account while it works, and a team's run that was cut off. Agents are stand-ins. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { chatPaths, createChat, loadChat, readChatTranscript, saveChat } from '../src/chats.mjs';
import { loadConfig, loadState, profileState, saveConfig, saveState } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { listCopies } from '../src/team-copies.mjs';
import { readRun } from '../src/team-run.mjs';
import { recoverInterrupted } from '../src/web/recover.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
initAcm({ log: silent });
const cfg = loadConfig();
const until = async (what, ms = 15_000) => { const end = performance.now() + ms; for (;;) { const v = await what(); if (v) return v; if (performance.now() > end) throw new Error(`never: ${what}`); await new Promise((r) => { setTimeout(r, 20); }); } };
const names = Object.keys(cfg.profiles);

async function acvx(t, runTurn, { cwd = mkdtempSync(join(tmpdir(), 'over-')), team = null } = {}) {
  const st = loadState(); for (const n of names) Object.assign(profileState(st, n), { cooldownUntil: 0, needsLogin: false, quota: null }); saveState(st);
  const got = [];
  const app = createAcmServer({ token: 't', ensure: async (_, b) => b, fetchImpl: async () => { throw new Error('no network'); }, awake: { want: (x) => x, end() {} }, runTurn: async (o) => { got.push(o); return runTurn(o, got.length); } });
  await new Promise((ok) => app.server.listen(0, '127.0.0.1', ok));
  t.after(async () => { await app.stopAll(300); app.server.closeAllConnections(); app.server.close(); });
  const call = async (path, body, method = body ? 'POST' : 'GET') => {
    const r = await fetch(`http://127.0.0.1:${app.server.address().port}/api/${path}`, { method, headers: { 'content-type': 'application/json', 'x-acm-token': 't' }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error), { status: r.status }); return j;
  };
  const chat = createChat(cfg, { cwd });
  chat.pinned = true; chat.current = names[0]; if (team) chat.team = team; saveChat(cfg, chat);
  const over = () => until(async () => !(await call(`chats/${chat.id}`)).chat.running);
  return { app, call, id: chat.id, got, over, cwd, send: (text) => call(`chats/${chat.id}/queue`, { text }) };
}
/** An agent that begins a step and works until it is stopped. */
const works = (step) => ({ onEvent, signal }) => new Promise((done) => {
  if (step) onEvent({ type: 'tool', id: 's1', name: 'Bash', detail: step });
  signal.addEventListener('abort', () => done({ ok: false, text: 'dở', error: { kind: 'aborted', message: 'x' } }), { once: true });
});

test('handed over while it works: the old one is over before the new one begins, which is told what you let it be told', async (t) => {
  let ended = 0;
  const { call, id, got, send, over } = await acvx(t, async (o, n) => { if (n > 1) { assert.equal(ended, 1, 'never two at once'); return { ok: true, text: 'tiếp', vendorSessionId: 'b' }; } const r = await works(null)(o); await new Promise((ok) => { setTimeout(ok, 300); }); ended += 1; return r; });
  await send('Làm trang đăng nhập'); await until(() => got.length === 1);
  const p = await call(`chats/${id}/takeover`);
  assert.equal(p.running, true); assert.equal(p.from, names[0]); assert.match(p.text, /Làm trang đăng nhập/); assert.deepEqual(p.open, []);
  assert.deepEqual(await call(`chats/${id}/takeover`, { to: names[1], text: `${p.text}\n\nNhớ: nút màu xanh` }), { ok: true });
  await until(() => got.length === 2); await over();
  assert.equal(got[1].profile.name, names[1]); assert.match(got[1].prompt, /Nhớ: nút màu xanh/);
  const chat = loadChat(cfg, id);
  assert.equal(chat.current, names[1]); assert.equal(chat.pinned, true); assert.equal(chat.interrupted, undefined);
});

test('a step was under way: nobody begins until you said so, and the next agent is told not to do it again', async (t) => {
  const { call, id, got, send, over } = await acvx(t, async (o, n) => (n > 1 ? { ok: true, text: 'x', vendorSessionId: 'b' } : works('git push origin main')(o)));
  await send('Đưa lên'); await until(() => got.length === 1);
  const p = await until(async () => { const x = await call(`chats/${id}/takeover`); return x.open.length && x; });
  assert.match(p.text, /CHƯA RÕ/); assert.deepEqual(p.open, ['Bash: git push origin main'], 'what it does, not only its name');
  const first = await call(`chats/${id}/takeover`, { to: names[1], text: 'làm tiếp' });
  assert.deepEqual(first.ask, p.open); assert.equal((await call(`chats/${id}`)).chat.running, true, 'nothing was stopped'); assert.equal(got.length, 1);
  assert.deepEqual(await call(`chats/${id}/takeover`, { to: names[1], text: 'làm tiếp', known: p.open }), { ok: true });
  await until(() => got.length === 2); await over();
  assert.match(got[1].prompt, /CHƯA RÕ[\s\S]*không tự chạy lại/, 'also when you took it out of the text');
});

test('the first turn, with no account chosen: who has it is known, and it is not offered; another agent reads the list with the server’s own runner', async (t) => {
  const { call, id, got, send, over } = await acvx(t, async (o, n) => (n > 1 ? { ok: true, vendorSessionId: 'r', text: o.prompt.includes('đối chiếu độc lập') ? '```json\n{"items":[{"n":1,"ok":false,"where":"a.js:3","why":"thiếu"}]}\n```' : 'x' } : works(null)(o)));
  const c = loadChat(cfg, id); delete c.pinned; delete c.current; saveChat(cfg, c);
  await send('Làm đi nhé bạn'); await until(() => got.length === 1);
  const p = await call(`chats/${id}/takeover`);
  assert.equal(p.from, got[0].profile.name); assert.equal(p.to.find((x) => x.now).name, p.from);
  await call(`chats/${id}/takeover`, { to: p.to.find((x) => !x.now && !x.why).name, text: 'làm tiếp' });
  await until(() => got.length === 2); await over();
  await call(`chats/${id}/accept`, { items: [{ text: 'chạy được', how: 'you' }] }, 'PUT');
  await call(`chats/${id}/accept/read`, {});
  const v = await until(async () => { const x = await call(`chats/${id}/accept`); return x.read && x; });
  assert.deepEqual([v.read.notes[0].ok, v.read.notes[0].where, v.items[0].state], [false, 'a.js:3', 'unverified']);
  const last = got.at(-1); assert.notEqual(last.profile.provider, got[1].profile.provider, 'another platform than the one that did it');
  assert.equal(last.approval, undefined); assert.ok(last.settings.sandbox === 'read-only' || last.settings.permissionMode === 'default' || last.settings.permissionMode === 'plan');
});

test('not to an account that is not there or cannot be used; an empty brief; two at once', async (t) => {
  const { call, id, got, send } = await acvx(t, (o) => works(null)(o));
  await send('x y z'); await until(() => got.length === 1);
  const no = (body, status) => assert.rejects(call(`chats/${id}/takeover`, body), (e) => e.status === status);
  await no({ to: 'nobody', text: 'a' }, 400); await no({ to: names[1], text: ' ' }, 400);
  const st = loadState(); profileState(st, names[1]).cooldownUntil = Date.now() + 1e6; saveState(st);
  await no({ to: names[1], text: 'a' }, 409);
  assert.equal((await call(`chats/${id}`)).chat.running, true); assert.equal(got.length, 1);
  profileState(st, names[1]).cooldownUntil = 0; saveState(st);
  const both = await Promise.allSettled([1, 2].map(() => call(`chats/${id}/takeover`, { to: names[1], text: 'a' })));
  assert.equal(both.filter((r) => r.value?.ok).length, 1);
});

test('your list is kept when you change it while the agent works', async (t) => {
  let end;
  const { call, id, got, send, over } = await acvx(t, () => new Promise((done) => { end = () => done({ ok: true, text: 'xong', vendorSessionId: 's' }); }));
  await send('Làm đi nhé bạn'); await until(() => got.length === 1);
  const v = await call(`chats/${id}/accept`, { items: [{ text: 'chạy được', how: 'you' }] }, 'PUT');
  assert.equal(v.items[0].state, 'unverified'); assert.equal(v.busy, true);
  end(); await over();
  assert.equal(loadChat(cfg, id).accept?.items[0].text, 'chạy được');
  assert.equal((await call(`chats/${id}`)).chat.accept, 1);
  const t1 = await call(`chats/${id}/accept/tick`, { id: v.items[0].id, ok: true });
  assert.equal(t1.state, 'passed');
  await assert.rejects(call(`chats/${id}/accept/state`, { ok: true }), (e) => e.status === 404);
});

for (const link of [false, true]) test(`ACVX ends while a team works: you go on with it, and only what was not done is done; then you let it in, and can undo it${link ? ' (a project opened by another name)' : ''}`, async (t) => {
  let cwd = mkdtempSync(join(tmpdir(), 'over-'));
  if (link) { const by = `${cwd}-link`; symlinkSync(cwd, by, 'junction'); cwd = by; } // CI on Windows has such a name for its temp folder
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, stdio: 'pipe' });
  writeFileSync(join(cwd, 'base.txt'), 'x\n'); git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'x');
  const plan = { summary: 's', tasks: [{ id: 't1', title: 'Một', role: 'coder', detail: 'd', files: ['one.txt'] }, { id: 't2', title: 'Hai', role: 'coder', detail: 'd', files: ['two.txt'], after: ['t1'] }] };
  const json = (x) => ({ ok: true, vendorSessionId: 's', text: '```json\n' + JSON.stringify(x) + '\n```' });
  const did = [];
  let cut = true;
  const { app, call, id, got, over, send } = await acvx(t, (o) => {
    if (o.prompt.includes('agent LẬP KẾ HOẠCH')) { did.push('plan'); return json(plan); }
    if (o.prompt.includes('agent REVIEW')) { did.push('review'); return json({ ok: true, summary: 'ổn', fixes: [] }); }
    const task = /TASK CỦA BẠN: (\w+)/.exec(o.prompt)[1];
    did.push(task);
    if (task === 't2' && cut) return works(null)(o);
    writeFileSync(join(o.cwd, task === 't1' ? 'one.txt' : 'two.txt'), 'y\n');
    return { ok: true, text: `xong ${task}`, vendorSessionId: task };
  }, { cwd });
  const c = loadConfig(); const { normalizeTeam } = await import('../src/team.mjs');
  const chat = loadChat(cfg, id); chat.pinned = false; chat.team = normalizeTeam({ enabled: true, mode: 'off', gate: 'hold' }, c); saveChat(cfg, chat);
  await send('/team Làm hai tệp giúp tôi'); await until(() => did.includes('t2'));
  const board = (await call('board')).works.find((w) => w.chat === id);
  assert.equal(board.live, true); assert.deepEqual(board.tasks.map((x) => x.state), ['done', 'running']);
  await app.stopAll(3000, { forUpdate: true });
  assert.equal(readRun(cfg, id).tasks.t2.state, 'running');
  // as the next start does it
  await recoverInterrupted(cfg);
  assert.ok(loadChat(cfg, id).interrupted, 'kept for you to go on with');
  cut = false; did.length = 0;
  await call(`chats/${id}/resume`, {}); await until(() => did.includes('review')); await over();
  assert.deepEqual(did, ['t2', 'review']);
  assert.ok(!existsSync(join(cwd, 'one.txt')));
  const { held } = (await call(`chats/${id}`)).chat;
  assert.equal(held.length, 1); assert.ok((await call('board')).waiting.some((w) => w.kind === 'approve' && w.id === held[0].name));
  const p = await call(`team-copies/${held[0].name}/restore`);
  const done = await call(`team-copies/${held[0].name}/restore`, { files: p.files.length });
  assert.equal(done.undo, true); assert.ok(existsSync(join(cwd, 'two.txt')));
  assert.deepEqual((await call(`chats/${id}`)).chat.held, []);
  const cp = loadChat(cfg, id).checkpoints.at(-1);
  await call(`chats/${id}/checkpoints/${cp.id}/undo`, {});
  assert.ok(!existsSync(join(cwd, 'one.txt')) && !existsSync(join(cwd, 'two.txt')));
});

test('sparing: the tasks of a team go one after the other; the board tells what there is left', async (t) => {
  const { call } = await acvx(t, () => ({ ok: true, text: '' }));
  assert.equal((await call('resources')).mode, 'balanced');
  await assert.rejects(call('resources', { mode: 'turbo' }, 'PATCH'), (e) => e.status === 400);
  const r = await call('resources', { mode: 'eco' }, 'PATCH');
  assert.equal(r.mode, 'eco'); assert.ok(r.own > 0 && r.total >= r.free);
  const { runTeam, normalizeTeam } = await import('../src/team.mjs');
  const c = loadConfig(); const chat = createChat(c, { cwd: mkdtempSync(join(tmpdir(), 'eco-')) }); chat.team = normalizeTeam({ enabled: true, parallel: 3 }, c);
  let now = 0; let most = 0;
  const tasks = ['t1', 't2', 't3'].map((x) => ({ id: x, title: x, role: 'coder', detail: 'd', files: [`${x}.txt`] }));
  await runTeam(c, chat, 'ba', { runTurn: async ({ prompt }) => {
    if (prompt.includes('agent LẬP KẾ HOẠCH')) return { ok: true, vendorSessionId: 'p', text: '```json\n' + JSON.stringify({ summary: '', tasks }) + '\n```' };
    if (prompt.includes('agent REVIEW')) return { ok: true, vendorSessionId: 'r', text: '```json\n{"ok":true,"summary":"","fixes":[]}\n```' };
    now += 1; most = Math.max(most, now); await new Promise((ok) => { setTimeout(ok, 30); }); now -= 1; return { ok: true, vendorSessionId: 'w', text: 'x' };
  } });
  assert.equal(most, 1);
  await call('resources', { mode: 'balanced' }, 'PATCH');
});

test('a team whose work waits for approval is not handed to one agent, who would write into the project', async (t) => {
  const { call, id, got } = await acvx(t, works(null), { team: { enabled: true, gate: 'hold' } });
  await assert.rejects(call(`chats/${id}/takeover`), (e) => e.status === 409 && /duyệt/.test(e.message));
  await assert.rejects(call(`chats/${id}/takeover`, { to: names[1], text: 'làm tiếp' }), (e) => e.status === 409); assert.equal(got.length, 0);
});

test('the next one cannot begin: the chat keeps what was cut off, and its account', async () => {
  const { createTakeover } = await import('../src/web/takeover.mjs');
  const chat = createChat(cfg, { cwd: mkdtempSync(join(tmpdir(), 'over-')) });
  chat.current = names[0]; chat.pinned = false; chat.interrupted = { text: 'việc dở', at: 1, steps: [] }; saveChat(cfg, chat);
  const st = loadState(); for (const n of names) Object.assign(profileState(st, n), { cooldownUntil: 0, needsLogin: false, quota: null }); saveState(st);
  const take = createTakeover({ cfg: () => cfg, env: process.env, running: new Map(), turns: new Map(), acceptance: null, streamTurn: async () => { throw Object.assign(new Error('đang chuyển thư mục'), { status: 409 }); } });
  await assert.rejects(take.start(chat.id, { to: names[1], text: 'tiếp' }, {}), /chuyển thư mục/);
  const back = loadChat(cfg, chat.id); assert.deepEqual([back.interrupted?.text, back.current, back.pinned], ['việc dở', names[0], false]);
});
