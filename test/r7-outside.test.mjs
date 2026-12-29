/* Review 7, F76: what leaves this computer by itself, who may give orders at the moment one goes, what ACVX's own question may do, and how long a request waits. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { useStore } from '../src/secret-store.mjs';
import { createChat, loadChat, readQueue, saveChat, writeQueue } from '../src/chats.mjs';
import { loadConfig, loadState, profileState, saveConfig, saveState } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { recoverInterrupted } from '../src/web/recover.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { openChannels, channelsFile } from '../src/channels/store.mjs';
import { fakeTelegram, TOKEN } from './fake-telegram.mjs';
import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
initAcm({ log: silent });
const cfg = loadConfig();
const HOUR = 3_600_000;
const until = async (what, ms = 15_000) => { const end = performance.now() + ms; for (;;) { const v = await what(); if (v) return v; if (performance.now() > end) throw new Error(`never: ${what}`); await new Promise((r) => { setTimeout(r, 10); }); } };
const nap = (ms) => new Promise((r) => { setTimeout(r, ms); });
const kept = new Map();
const node = (code) => ({ cmd: process.execPath, args: ['-e', code] });
useStore({ by: 'keychain',
  seal: (secret, id) => ({ ...node("process.stdin.resume().on('end',()=>process.exit(0))"), input: '', read: () => { kept.set(id, [...secret].reverse().join('')); return { by: 'keychain', id }; } }),
  open: ({ id }) => ({ ...node("let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write([...s].reverse().join('')))"), input: kept.get(id) ?? '', read: (s) => s }),
  forget: ({ id }) => ({ ...node('process.exit(0)'), read: () => { kept.delete(id); return 'x'; } }) });
test.after(() => useStore(null));

const S = (n) => `SENTINEL${n}`; // none of these may leave this computer
const folder = (name = 'r7o-') => mkdtempSync(join(tmpdir(), name));
const accounts = (at) => { const st = loadState(); for (const n of Object.keys(cfg.profiles)) Object.assign(profileState(st, n), { cooldownUntil: at, needsLogin: false, quota: null }); saveState(st); };

async function acvx(t, runTurn, fetchImpl = async () => { throw new Error('offline'); }) {
  const opts = [];
  const make = async () => {
    const app = createAcmServer({ token: 't', ensure: async (_, b) => b, fetchImpl, runTurn: async (o) => { opts.push(o); return runTurn(o, opts.length); }, awake: { want: (x) => x, end() {} } });
    await new Promise((ok) => { app.server.listen(0, '127.0.0.1', ok); });
    app.close = async () => { await app.stopAll(200); app.server.closeAllConnections(); app.server.close(); };
    t.after(app.close);
    return app;
  };
  const x = { app: await make(), make, opts };
  x.call = async (path, body, method = body ? 'POST' : 'GET') => {
    const r = await fetch(`http://127.0.0.1:${x.app.server.address().port}/api/${path}`, { method, headers: { 'content-type': 'application/json', 'x-acm-token': 't' }, body: body && JSON.stringify(body) });
    const j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error), { status: r.status }); return j;
  };
  x.over = () => until(() => !x.app.status().turns);
  return x;
}
/** Paired with its owner (42) and orders on. */
async function bot(t, runTurn, settings = {}) {
  rmSync(join(cfg.hub, 'channels-v1'), { recursive: true, force: true });
  const tg = await fakeTelegram(t);
  const x = await acvx(t, runTurn, tg.fetchImpl);
  await x.call('telegram/token', { token: TOKEN });
  const { pairing } = await x.call('telegram/pair', {});
  tg.write(pairing.code);
  await until(async () => (await x.call('telegram')).pairing?.candidate);
  await x.call('telegram/confirm', { user: '42' });
  await x.call('telegram/settings', { quiet: null, projects: null, control: true, ...settings });
  const said = (re) => until(() => tg.sent.find((m) => re.test(m.text)));
  return Object.assign(x, { tg, said });
}

test('orders on, nothing else chosen: no title, reply, question, error, file or folder name goes out', async (t) => {
  const ask = `${S('reply')}\n\n\`\`\`acm-ask\n${JSON.stringify({ questions: [{ question: S('question'), header: S('header'), options: [{ label: S('option'), description: S('why') }, 'b'] }] })}\n\`\`\``;
  const x = await bot(t, (o, n) => (n === 1 ? { ok: true, text: ask } : n === 2 ? { ok: true, text: `${S('answer')}\n\n\`\`\`acm-next\n${S('next')}\n\`\`\`` } : { ok: false, text: S('half'), error: { kind: 'other', message: S('error') } }));
  assert.equal((await x.call('telegram')).words, false);
  const { id } = createChat(cfg, { cwd: folder(`${S('folder')}-`), title: S('title') });
  const no = id.slice(0, 4);
  x.tg.write('/chats'); const list = await x.said(/chat bạn muốn nhắn/);
  assert.ok(list.reply_markup.inline_keyboard.flat().some((b) => b.text.startsWith(`Chat ${no} (Dự án `)));
  x.tg.write(`/c_${id}`); await x.said(new RegExp(`Đang nhắn với: Chat ${no}`));
  x.tg.write('việc một'); const q = await x.said(/Agent hỏi bạn/);
  assert.equal(q.reply_markup, undefined);
  // it can still be answered from there, by a reply; what came of it is told, not said
  x.tg.write('tôi chọn b', { reply_to_message: { message_id: x.tg.sent.indexOf(q) + 1 } });
  await x.said(/Lượt đã xong\. Xem câu trả lời/);
  assert.match(x.opts[1].prompt, /tôi chọn b/);
  x.tg.write('/last'); await x.said(/Bot không gửi nội dung chat/);
  const c = loadChat(cfg, id); c.checkpoints = [{ id: 'c1', at: new Date().toISOString(), files: 2, add: 3, del: 1, list: [{ path: `${S('file')}.txt`, add: 3, del: 1 }] }]; saveChat(cfg, c);
  x.tg.write('/changes'); await x.said(/đã đổi 2 tệp/);
  x.tg.write('/projects'); await x.said(/Tạo chat mới trong dự án nào/);
  x.tg.write('việc ba'); await x.said(/Lượt kết thúc với lỗi/); await x.over(); await nap(100);
  assert.equal(JSON.stringify(x.tg.sent).includes('SENTINEL'), false, JSON.stringify(x.tg.sent.map((m) => m.text)));
  // and with the switch it does
  await x.call('telegram/settings', { words: true });
  x.tg.write('/last'); await x.said(/SENTINELhalf|SENTINELanswer/);
});

test('rights are those of the moment an order goes: switched off, another project, another writer', async (t) => {
  let end = null;
  const x = await bot(t, () => new Promise((ok) => { end = () => ok({ ok: true, text: 'xong' }); }));
  const change = {
    off: () => x.call('telegram/settings', { control: false }),
    project: () => x.call('telegram/settings', { projects: [folder()] }),
    everything: async () => { const s = loadConfig(); s.telegram = { ...s.telegram, on: false }; saveConfig(s); },
  };
  for (const [what, turn] of Object.entries(change)) {
    await x.call('telegram/settings', { on: true, control: true, projects: null });
    const { id } = createChat(cfg, { cwd: folder(), title: what });
    x.tg.write(`/c_${id}`); await x.said(new RegExp(`Đang nhắn với: Chat ${id.slice(0, 4)}`));
    const n = x.opts.length;
    await x.call(`chats/${id}/queue`, { text: 'việc ở máy tính' }); await until(() => x.opts.length === n + 1 && end);
    // the running agent does not take messages in the middle: it waits in the queue
    x.tg.write(`xoá hết ${what}`); await until(() => readQueue(cfg, id).length === 1);
    await turn(); const over = end; end = null; over();
    await until(() => readQueue(cfg, id)[0]?.state === 'held'); await x.over(); await nap(50);
    assert.equal(x.opts.length, n + 1, what);
    // rights that come back do not send it either; your own message goes past it; and you may send it yourself
    await x.call('telegram/settings', { on: true, control: true, projects: null });
    await x.call(`chats/${id}/queue`, { text: 'việc sau' }); await until(() => x.opts.length === n + 2 && end);
    assert.doesNotMatch(x.opts.at(-1).prompt, /xoá hết/); end(); end = null; await x.over();
    assert.equal(x.opts.length, n + 2);
    const [held] = readQueue(cfg, id);
    await x.call(`chats/${id}/queue-resend`, { id: held.id }); await until(() => x.opts.length === n + 3 && end);
    assert.match(x.opts.at(-1).prompt, new RegExp(`xoá hết ${what}`)); end(); end = null; await x.over();
    assert.deepEqual(readQueue(cfg, id), []);
  }
  // written by whom the bot was paired with before
  const { id } = createChat(cfg, { cwd: folder() }); const n = x.opts.length;
  writeQueue(cfg, id, [{ id: 'old', text: 'lệnh của người trước', at: new Date().toISOString(), remoteInput: true, telegram: '7' }]);
  await x.call(`chats/${id}/queue`, { text: 'của tôi' }); await until(() => x.opts.length === n + 1 && end);
  assert.doesNotMatch(x.opts.at(-1).prompt, /người trước/); end(); await x.over();
  assert.deepEqual(readQueue(cfg, id).map((q) => q.state), ['held']);
});

test('ACVX ends between taking an order and giving it on, or Telegram tells it twice: never carried out twice, and you are told', async (t) => {
  const x = await bot(t, () => ({ ok: true, text: 'xong' }));
  const { id } = createChat(cfg, { cwd: folder() });
  x.tg.write(`/c_${id}`); await x.said(/Đang nhắn với/);
  const n = x.tg.write('một lần'); await x.said(/Lượt đã xong/);
  x.tg.write('một lần', { update: n }); await nap(150); await x.over();
  assert.equal(x.opts.length, 1);
  await x.app.close();
  // as it is on the disk when ACVX is killed after the order was marked as taken
  const lost = x.tg.write('mất giữa chừng');
  const s = openChannels({ file: channelsFile(cfg.hub) }); s.set({ next: lost + 1, heard: Date.now(), doing: true }); s.close();
  x.app = await x.make(); x.app.tickTelegram();
  await x.said(/vừa bị ngắt khi đang nhận tin cuối/); await nap(150);
  assert.equal(x.opts.length, 1); assert.deepEqual(readQueue(cfg, id), []);
});

test('a turn given through the bot was cut off, and the bot may give none any more: it waits for you', async (t) => {
  const x = await acvx(t, () => ({ ok: true, text: 'xong' }));
  const { id } = createChat(cfg, { cwd: folder() });
  const c = loadChat(cfg, id); c.interrupted = { text: 'từ bot', at: Date.now(), auto: 0, telegram: '7' }; saveChat(cfg, c);
  assert.equal(x.app.resumeInterrupted(id, '127.0.0.1:1', 1), false); assert.equal(x.opts.length, 0);
  await x.call(`chats/${id}/resume`, {}); await x.over(); assert.equal(x.opts.length, 1);
});

test('ACVX\'s own question: whatever the chat may do, each step is yours to allow; "always" does not count', async (t) => {
  const set = (claims) => { const s = loadConfig(); s.claims = claims; saveConfig(s); };
  set({ on: true, gate: true }); t.after(() => set({ on: true, gate: false }));
  const answers = [];
  const x = await acvx(t, async (o, n) => {
    if (n % 2) return { ok: true, text: 'Tất cả test đều đạt.' };
    const ask = (command) => fetch(o.approval.url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-acm-approve-token': o.approval.token }, body: JSON.stringify({ tool_name: 'Bash', input: { command } }) }).then((r) => r.json());
    const waits = ask('npm run deploy').then((r) => { answers.push(r); });
    await nap(300);
    assert.deepEqual(answers, [], 'it waits for you');
    const { chat } = await x.call(`chats/${id}`); assert.equal(chat.running, true);
    await x.call(`chats/${id}/abort`, {}); await waits;
    return { ok: true, text: 'Tôi chưa chạy.' };
  });
  const { id } = createChat(cfg, { cwd: folder(), permission: 'full' });
  const c = loadChat(cfg, id); c.allowRules = ['Bash:npm']; saveChat(cfg, c);
  await x.call(`chats/${id}/queue`, { text: 'sửa lỗi này' }); await until(() => x.opts.length === 2); await x.over();
  assert.equal(x.opts[0].settings?.permissionMode ?? x.opts[0].permissionMode, 'bypassPermissions');
  assert.equal(x.opts[1].settings?.permissionMode ?? x.opts[1].permissionMode, 'default');
  assert.deepEqual(answers.map((r) => r.allow), [false], 'you stopped it: not done');
  assert.equal(loadChat(cfg, id).overrides.permission, 'full', 'the chat stays as you set it');
});

test('a day after the first wait it is left to you, however often it waited and ACVX was started anew', async (t) => {
  const s = loadConfig(); s.pool.autoContinue = true; saveConfig(s);
  t.after(() => { const b = loadConfig(); b.pool.autoContinue = false; saveConfig(b); });
  const x = await acvx(t, () => ({ ok: false, text: '', error: { kind: 'quota', message: 'usage limit reached', resetAt: Date.now() + HOUR } }));
  const { id } = createChat(cfg, { cwd: folder() });
  accounts(0);
  await x.call(`chats/${id}/queue`, { text: 'việc rất dài' }); await until(() => loadChat(cfg, id).interrupted?.wait); await x.over();
  const first = loadChat(cfg, id).interrupted.waitSince;
  assert.ok(Math.abs(first - Date.now()) < 60_000);
  for (let i = 2; i <= 20; i += 1) {
    if (i % 5 === 0) { await x.app.close(); await recoverInterrupted(loadConfig()); x.app = await x.make(); }
    accounts(0); assert.equal(x.app.tickQuotaWait(), id); await x.over();
    const it = loadChat(cfg, id).interrupted;
    assert.deepEqual([it?.goes, it?.wait, it?.waitSince], [i, true, first]);
  }
  // nearly a day: quota is back only after it, so it does not wait again
  const c = loadChat(cfg, id); c.interrupted.waitSince = Date.now() - 23.5 * HOUR; c.interrupted.goes = 3; saveChat(cfg, c);
  accounts(0); assert.equal(x.app.tickQuotaWait(), id); await x.over();
  assert.equal(loadChat(cfg, id).interrupted?.wait, undefined);
  // the day ended while ACVX did not run: still there, but for you
  const d = createChat(cfg, { cwd: folder() }); d.interrupted = { text: 'cũ', at: 1, why: 'quota', wait: true, goes: 1, until: 2, waitSince: Date.now() - 25 * HOUR }; saveChat(cfg, d);
  accounts(0); const n = x.opts.length;
  assert.equal(x.app.tickQuotaWait(), null); await nap(50);
  assert.equal(x.opts.length, n); assert.equal(loadChat(cfg, d.id).interrupted.text, 'cũ'); assert.equal(loadChat(cfg, d.id).interrupted.wait, undefined);
});
