/* Review 7, F74: a turn that may change something is not begun before its way back is on the disk. Its request is kept, and only you send it on. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs, { existsSync, mkdtempSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

import { makeSandbox, silent } from './helpers.mjs';
import { chatPaths, createChat, loadChat, readChatTranscript, readQueue, saveChat } from '../src/chats.mjs';
import { repoFor } from '../src/checkpoint.mjs';
import { loadConfig, saveConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { createAcmServer } from '../src/web/server.mjs';

makeSandbox();
initAcm({ log: silent });
const cfg = loadConfig();
const until = async (what, ms = 15_000) => { const end = performance.now() + ms; for (;;) { const v = await what(); if (v) return v; if (performance.now() > end) throw new Error(`never: ${what}`); await new Promise((r) => { setTimeout(r, 10); }); } };
const store = join(cfg.hub, 'checkpoints');
/** The store of the snapshots cannot be used, until the returned function is called. */
function broken() {
  if (existsSync(store)) renameSync(store, `${store}.held`);
  writeFileSync(store, 'not a folder');
  return () => { unlinkSync(store); if (existsSync(`${store}.held`)) renameSync(`${store}.held`, store); };
}
async function acvx(t, answer = () => ({ ok: true, text: 'xong' })) {
  const got = [];
  const make = async () => {
    const app = createAcmServer({ token: 't', ensure: async (_, b) => b, fetchImpl: async () => { throw new Error('offline'); }, runTurn: async (o) => { got.push(o.prompt); return answer(o); } });
    await new Promise((ok) => { app.server.listen(0, '127.0.0.1', ok); });
    t.after(async () => { await app.stopAll(200); app.server.closeAllConnections(); app.server.close(); });
    return app;
  };
  const app = await make();
  const call = async (path, body) => {
    const r = await fetch(`http://127.0.0.1:${app.server.address().port}/api/${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-acm-token': 't' }, body: body && JSON.stringify(body) });
    const j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error), { status: r.status }); return j;
  };
  const id = createChat(cfg, { cwd: mkdtempSync(join(tmpdir(), 'r7u-')) }).id;
  const over = () => until(() => !app.status().turns);
  const send = async (text) => { await call(`chats/${id}/queue`, { text }); await over(); };
  return { app, make, call, got, id, over, send, chat: () => loadChat(cfg, id), lines: () => readChatTranscript(cfg, id) };
}

test('sent by you: not begun, said and kept; it does not go by itself; once the store works and you go on, it runs once', async (t) => {
  const s = await acvx(t);
  const mend = broken();
  try {
    await s.send('sửa tệp A');
    assert.equal(s.got.length, 0);
    const it = s.chat().interrupted;
    assert.deepEqual([it.text, it.ask, it.why], ['sửa tệp A', 'undo', 'undo']);
    assert.equal(s.chat().pendingTurn, undefined);
    assert.deepEqual(readQueue(cfg, s.id), []);
    const [mine, why] = s.lines();
    assert.deepEqual([mine.text, why.cut], ['sửa tệp A', 'failed']); assert.match(why.error, /^Chưa chạy: ACVX không giữ được/);
    // still broken: refused again, and still there, once
    await s.call(`chats/${s.id}/resume`, {}); await s.over();
    assert.equal(s.got.length, 0); assert.equal(s.chat().interrupted.text, 'sửa tệp A'); assert.equal(s.lines().length, 2);
    // a second message meanwhile: both are kept, in your order
    await s.send('và tệp B');
    assert.equal(s.got.length, 0); assert.deepEqual(s.chat().interrupted.added.map((x) => x.text), ['và tệp B']);
  } finally { mend(); }
  // by itself: never
  for (let i = 0; i < 20; i += 1) { s.app.tickQuotaWait(); s.app.tickSchedules(); }
  assert.equal(s.app.resumeInterrupted(s.id, '127.0.0.1:1', 1), false);
  const later = await s.make(); assert.equal(later.resumeInterrupted(s.id, '127.0.0.1:1', 1), false);
  assert.equal(s.got.length, 0);
  await s.call(`chats/${s.id}/resume`, {}); await s.over();
  assert.equal(s.got.length, 1);
  assert.match(s.got[0], /sửa tệp A\s+và tệp B/);
  assert.equal(s.chat().interrupted, undefined);
  await assert.rejects(s.call(`chats/${s.id}/resume`, {}), { status: 404 });
  assert.equal(s.got.length, 1);
});

test('a schedule: one request waits for you however many times it is due, and runs once you go on', async (t) => {
  const s = await acvx(t);
  const chat = s.chat();
  chat.schedules = [{ id: 's1', prompt: 'việc hằng giờ', kind: 'interval', every: 60, enabled: true, nextAt: 1 }]; saveChat(cfg, chat);
  const mend = broken();
  const HOUR = 3_600_000;
  try {
    assert.equal(s.app.tickSchedules().length, 1); await s.over();
    for (let i = 1; i <= 5; i += 1) { assert.deepEqual(s.app.tickSchedules(Date.now() + i * 2 * HOUR), []); await s.over(); }
  } finally { mend(); }
  assert.deepEqual(s.app.tickSchedules(Date.now() + 20 * HOUR), [], 'nor when the store works again: you have not looked');
  assert.equal(s.got.length, 0);
  assert.equal(s.chat().interrupted.text, '[Lịch hẹn · mỗi 1 giờ] việc hằng giờ'); assert.equal(s.chat().interrupted.added, undefined);
  assert.ok(s.chat().schedules[0].missedAt);
  await s.call(`chats/${s.id}/resume`, {}); await s.over();
  assert.equal(s.got.length, 1);
  assert.equal(s.app.tickSchedules(Date.now() + 40 * HOUR).length, 1, 'and its later times come as always'); await s.over();
  assert.equal(s.got.length, 2);
  s.app.tickSchedules(); const c = s.chat(); c.schedules = []; saveChat(cfg, c);
});

test('the snapshot is there and that it is cannot be written: not begun', async (t) => {
  const s = await acvx(t);
  const { meta } = chatPaths(cfg, s.id);
  const real = fs.renameSync;
  let refused = 0;
  fs.renameSync = (from, to) => {
    if (to === meta && /"pre": "[0-9a-f]{40}/.test(readFileSync(from, 'utf8'))) { refused += 1; throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }); }
    return real(from, to);
  };
  syncBuiltinESMExports();
  try { await s.send('sửa tệp C'); } finally { fs.renameSync = real; syncBuiltinESMExports(); }
  assert.ok(refused); assert.equal(s.got.length, 0); assert.equal(s.chat().interrupted.text, 'sửa tệp C');
  await s.call(`chats/${s.id}/resume`, {}); await s.over();
  assert.equal(s.got.length, 1);
});

test('the store of this folder is damaged: not begun', async (t) => {
  const s = await acvx(t);
  await s.send('lượt đầu'); assert.equal(s.got.length, 1);
  const dir = repoFor(cfg, s.chat().cwd);
  const head = readFileSync(join(dir, 'HEAD')); const conf = readFileSync(join(dir, 'config'));
  writeFileSync(join(dir, 'HEAD'), 'x'); writeFileSync(join(dir, 'config'), '[core');
  await s.send('lượt hai');
  assert.equal(s.got.length, 1); assert.equal(s.chat().interrupted.ask, 'undo');
  writeFileSync(join(dir, 'HEAD'), head); writeFileSync(join(dir, 'config'), conf);
  await s.call(`chats/${s.id}/resume`, {}); await s.over();
  assert.equal(s.got.length, 2);
});

test('what a turn cut off earlier had done is still told when it is refused once on its way', async (t) => {
  const s = await acvx(t);
  const chat = s.chat(); chat.interrupted = { text: 'việc dở', at: Date.now(), auto: 0, stoppedAt: Date.now() }; saveChat(cfg, chat);
  const mend = broken();
  try { assert.equal(s.app.resumeInterrupted(s.id, `127.0.0.1:${s.app.server.address().port}`, s.app.server.address().port), true); await s.over(); } finally { mend(); }
  assert.equal(s.got.length, 0); assert.deepEqual([s.chat().interrupted.text, s.chat().interrupted.ask, s.chat().interrupted.why], ['việc dở', 'undo', undefined]);
  await s.call(`chats/${s.id}/resume`, {}); await s.over();
  assert.equal(s.got.length, 1); assert.match(s.got[0], /bị ngắt giữa chừng/); assert.match(s.got[0], /đừng làm lại từ đầu/);
});

test('the question the claim check asks by itself is not asked either, and leaves nothing to go on with', async (t) => {
  let mend = null;
  const s = await acvx(t, () => { mend = broken(); return { ok: true, text: 'Tôi đã chạy toàn bộ test, 12 test đều qua.' }; });
  const c = loadConfig(); c.claims = { on: true, gate: true }; saveConfig(c);
  try { await s.send('chạy test giúp tôi'); await s.over(); } finally { mend?.(); const back = loadConfig(); delete back.claims; saveConfig(back); }
  await new Promise((r) => { setTimeout(r, 200); });
  assert.equal(s.got.length, 1); assert.equal(s.chat().interrupted, undefined);
});

test('a turn that only reads needs no way back; without checkpoints none is asked for', async (t) => {
  const s = await acvx(t);
  const mend = broken();
  try {
    const chat = s.chat(); chat.overrides = { ...chat.overrides, permission: 'plan' }; saveChat(cfg, chat);
    await s.send('chỉ đọc'); assert.equal(s.got.length, 1);
    delete chat.overrides.permission; const now = s.chat(); now.overrides = chat.overrides; saveChat(cfg, now);
    const c = loadConfig(); c.checkpoints = { ...c.checkpoints, enabled: false }; saveConfig(c);
    await s.send('không cần hoàn tác'); assert.equal(s.got.length, 2);
    c.checkpoints.enabled = true; saveConfig(c);
  } finally { mend(); }
});

test('a folder whose state is never recorded: what you send runs and says so, what starts by itself waits for you', async (t) => {
  const s = await acvx(t);
  const chat = s.chat(); chat.cwd = homedir();
  chat.schedules = [{ id: 's2', prompt: 'tự chạy', kind: 'interval', every: 60, enabled: true, nextAt: 1 }]; saveChat(cfg, chat);
  assert.equal(s.app.tickSchedules().length, 1); await s.over();
  assert.equal(s.got.length, 0); assert.equal(s.chat().interrupted.ask, 'undo');
  await s.call(`chats/${s.id}/resume`, {}); await s.over();
  assert.equal(s.got.length, 1, 'you went on: it runs, once');
  await s.send('tôi tự gửi'); assert.equal(s.got.length, 2);
});
