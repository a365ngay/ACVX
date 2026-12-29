/*
 * The Telegram bot against a stand-in for Telegram on this computer: whom it listens to, what it says and how often, what
 * it does when an answer does not come, orders for agents, and that the token is nowhere to be found.
 */
import assert from 'node:assert/strict';
import { rmSync, existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { createBot } from '../src/channels/bot.mjs';
import { normalizeTelegram, quietUntil, textOf } from '../src/channels/notify.mjs';
import { pieces, readable } from '../src/channels/orders.mjs';
import { buttons, openQuestion, questionText } from '../src/channels/questions.mjs';
import { channelsFile, openChannels } from '../src/channels/store.mjs';
import { createChat, loadChat, readChatTranscript, readQueue, saveChat, writeQueue } from '../src/chats.mjs';
import { loadConfig, saveConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { useStore } from '../src/secret-store.mjs';
import { planExport } from '../src/transfer.mjs';
import { recoverInterrupted } from '../src/web/recover.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { fakeTelegram, TOKEN } from './fake-telegram.mjs';
import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
initAcm({ log: silent });
const cfg = loadConfig();

/** A secret store that keeps what it is given in a program's memory, not on the disk. */
const kept = new Map();
const node = (code) => ({ cmd: process.execPath, args: ['-e', code] });
function secrets(t, more = {}) {
  kept.clear();
  // the secret goes through a pipe and comes back "sealed": turned round, so that a search for it finds nothing
  const flip = "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write([...s].reverse().join('')))";
  useStore({
    by: 'keychain',
    seal: (secret, id) => ({ ...node("process.stdin.resume().on('end',()=>process.exit(0))"), input: '', read: () => { kept.set(id, [...secret].reverse().join('')); return { by: 'keychain', id }; } }),
    open: ({ id }) => ({ ...node(flip), input: kept.get(id) ?? '', read: (s) => s }),
    forget: ({ id }) => ({ ...node("process.exit(0)"), read: () => { kept.delete(id); return 'x'; } }),
    ...more,
  });
  t.after(() => useStore(null));
}
const until = async (what, ms = 15_000) => { const end = performance.now() + ms; for (;;) { const v = await what(); if (v) return v; if (performance.now() > end) throw new Error(`never: ${what}`); await new Promise((r) => setTimeout(r, 15)); } };
const nap = (ms) => new Promise((r) => setTimeout(r, ms));

function bot(t, tg, more = {}) {
  const hub = more.hub ?? mkdtempSync(join(tmpdir(), 'acm-tg-'));
  let s = normalizeTelegram({ quiet: null });
  const world = { chats: new Map([['aaaaaaaa', { id: 'aaaaaaaa', cwd: '/w/kho-hang', title: 'BÍ MẬT' }]]), approvals: new Set(), saved: () => s };
  const make = (extra = {}) => createBot({ hub: () => hub, settings: () => s, save: (x) => { s = x; }, chatOf: (id) => world.chats.get(id) ?? null, asks: (id) => world.approvals.has(id), among: (p) => (cwd) => p.includes(cwd), fetchImpl: tg.fetchImpl, waits: {}, gapMs: 5, pollS: 1, backoffMs: 20, ...more, ...extra });
  const b = make();
  t.after(() => b.end());
  return { b, world, hub, make, set: (x) => { s = normalizeTelegram(x, s); } };
}
async function paired(t, tg, more) {
  const x = bot(t, tg, more);
  await x.b.setToken(TOKEN); await x.b.pair();
  tg.write(x.b.view().pairing.code);
  await until(() => x.b.view().pairing?.candidate);
  await x.b.confirm('42');
  tg.sent.length = 0;
  return x;
}

test('settings, quiet hours over midnight, and what is said: no word of a chat', () => {
  for (const bad of [{ on: 1 }, { kinds: ['x'] }, { quiet: { from: '25:00', to: '07:00' } }, { quiet: { from: '07:00', to: '07:00' } }, { projects: [''] }, { control: 'yes' }]) assert.throws(() => normalizeTelegram(bad), /Telegram/);
  const s = normalizeTelegram({});
  assert.deepEqual([s.on, s.control, s.names, s.quiet], [false, false, false, { from: '22:00', to: '07:00' }]);
  const at = (h, m = 0, d = 10) => new Date(2026, 11, d, h, m).getTime();
  assert.deepEqual([at(23), at(3), at(7), at(21, 59)].map((x) => quietUntil(s.quiet, x)), [at(7, 0, 11), at(7), 0, 0]);
  assert.deepEqual([at(13), at(15)].map((x) => quietUntil({ from: '12:00', to: '14:00' }, x)), [at(14), 0]);
  const rows = [{ kind: 'approval', cwd: '/x/kho\u202Ehang' }, { kind: 'approval', cwd: '/x/kho\u202Ehang' }, { kind: 'failed', cwd: '/y/web' }];
  assert.equal(textOf(rows, { lang: 'vi', names: false }), 'ACVX\n• chờ bạn duyệt một bước (2)\n• lượt kết thúc với lỗi\nMở ACVX trên máy tính để xem.');
  assert.match(textOf(rows, { lang: 'en', names: true }), /• khohang: a step waits for your permission \(2\)\n• web: a turn ended/);
  assert.ok(textOf(Array.from({ length: 3000 }, (_, i) => ({ kind: 'done', cwd: `/x/${'d'.repeat(50)}${i}` })), { lang: 'vi', names: true }).length <= 3500);
});

test('the token: checked, only in the secret store, never in an answer, a file or an error', async (t) => {
  secrets(t);
  const tg = await fakeTelegram(t);
  const { b, hub } = bot(t, tg);
  await assert.rejects(b.setToken('abc'), (e) => e.status === 400);
  await assert.rejects(b.setToken(TOKEN.replace('123456789', '987654321')), (e) => /không nhận token/.test(e.message) && !e.message.includes('AAcanary'));
  assert.equal(existsSync(channelsFile(hub)), false, 'nothing is kept of a token that is not right');
  tg.webhook = 'https://x.example';
  await assert.rejects(b.setToken(TOKEN), /chương trình khác/);
  assert.equal(tg.calls.some((c) => /delete|setWebhook/i.test(c.method)), false);
  tg.webhook = ''; tg.down = true;
  await assert.rejects(b.setToken(TOKEN), (e) => /Không kết nối/.test(e.message) && !JSON.stringify(e, Object.getOwnPropertyNames(e)).includes('AAcanary'));
  tg.down = false;
  await b.setToken(` ${TOKEN}\n`);
  assert.equal(b.view().bot.username, 'acvx_123456789_bot');
  assert.equal(JSON.stringify(b.view()).includes('AAcanary'), false);
  for (const f of readdirSync(hub, { recursive: true }).map((x) => join(hub, x)).filter((x) => statSync(x).isFile())) assert.equal(readFileSync(f).includes('AAcanary'), false, f);
  await b.revoke();
  assert.deepEqual([kept.size, b.view().bot, b.view().on], [0, null, false]);
});

test('without a secret store there is no bot: nothing falls back to a file', async (t) => {
  secrets(t, { open: () => ({ ...node('process.exit(1)'), read: (s) => s }) });
  const tg = await fakeTelegram(t);
  const { b } = bot(t, tg);
  await assert.rejects(b.setToken(TOKEN), /Kho bí mật/);
  assert.equal(b.view().bot, null);
});

test('pairing: only with the code, in a private chat, by a person, while it is open; and you confirm whom', async (t) => {
  secrets(t);
  const tg = await fakeTelegram(t);
  tg.write('cũ, trước khi có ACVX');
  const { b, set } = bot(t, tg);
  await assert.rejects(b.pair(), /token/);
  await b.setToken(TOKEN); await b.pair();
  const { code, link } = b.view().pairing;
  assert.equal(link, `https://t.me/acvx_123456789_bot?start=${code}`);
  tg.write(code, { type: 'group' }); tg.write(code, { forward_date: 1 }); tg.write(code, { via_bot: { id: 1 } }); tg.write('ABCDEFGH', { id: 7 });
  const last = tg.write('xin chào', { id: 7 });
  await until(() => tg.updates.at(-1).update_id === last && tg.calls.filter((c) => c.method === 'getUpdates').length > 3);
  await nap(100);
  assert.equal(b.view().pairing.candidate, null);
  tg.write(`/start ${code}`, { name: 'An\u202E' });
  const { candidate } = await until(() => b.view().pairing?.candidate && b.view().pairing);
  assert.deepEqual([candidate.user, candidate.name, b.view().pairing.code], ['42', 'An', null]);
  tg.write(code, { id: 7 }); // a second one, too late
  await assert.rejects(b.confirm('7'), /hết hạn/);
  assert.equal(tg.sent.length, 0, 'nobody got an answer before you confirmed');
  await b.confirm('42');
  assert.deepEqual([b.view().peer.user, b.view().on, tg.sent.map((m) => m.chat_id)], ['42', true, [42]]);
  assert.equal(tg.sent[0].text.includes('Đã ghép'), true);
  // five wrong ones close it
  await b.pair();
  for (let i = 0; i < 5; i += 1) tg.write('WRNGCDEF', { id: 9 });
  await until(() => !b.view().pairing);
  set({});
});

test('one thing is told once; many at once are one message; more than five in a day wait; a mute holds', async (t) => {
  secrets(t);
  const tg = await fakeTelegram(t);
  let clock = Date.now();
  const { b, world } = await paired(t, tg, { now: () => clock });
  clock += 86_400_001; // the greeting is not of today
  for (let i = 0; i < 1000; i += 1) b.tell({ key: `turn:aaaaaaaa:${i % 100}`, kind: 'failed', chat: 'aaaaaaaa', cwd: '/w/kho-hang' });
  await until(() => tg.sent.length); await b.idle();
  assert.deepEqual([tg.sent.length, tg.sent[0].text.match(/\((\d+)\)/)[1], b.view().sent.waiting], [1, '100', 0]);
  assert.equal(/BÍ MẬT|kho-hang/.test(JSON.stringify(tg.sent)), false);
  for (let i = 0; i < 8; i += 1) { b.tell({ key: `n${i}`, kind: 'failed', chat: 'aaaaaaaa', cwd: '/w/kho-hang' }); await nap(40); await b.idle(); }
  assert.deepEqual([tg.sent.length, b.view().sent.waiting], [5, 4]);
  clock += 61 * 60_000; b.tick();
  await until(() => tg.sent.length === 6);
  tg.write('/mute 3', { at: clock }); tg.write('/mute 9', { id: 7, at: clock });
  await until(() => b.view().muted);
  assert.ok(Math.abs(b.view().muted - clock - 3 * 3_600_000) < 2000);
  // what is answered meanwhile is not told any more
  world.approvals.add('aaaaaaaa');
  b.tell({ key: 'a1', kind: 'approval', chat: 'aaaaaaaa', cwd: '/w/kho-hang' });
  await nap(80); assert.equal(b.view().sent.waiting, 1);
  world.approvals.clear(); clock += 4 * 3_600_000; b.tick();
  await until(() => b.view().sent.waiting === 0);
  assert.equal(tg.sent.some((m) => m.text.includes('duyệt một bước')), false);
  assert.equal(tg.sent.every((m) => m.chat_id === 42), true);
});

test('Telegram says wait, does not answer, or is not there: later, never twice, or not at all', async (t) => {
  secrets(t);
  const tg = await fakeTelegram(t);
  const { b } = await paired(t, tg);
  const tell = (key) => b.tell({ key, kind: 'failed', chat: 'aaaaaaaa', cwd: '/w/kho-hang' });
  tg.fail.sendMessage = [{ code: 429, retry: 1 }];
  const from = performance.now();
  tell('một'); b.tick();
  await until(() => tg.sent.length === 1);
  assert.ok(performance.now() - from >= 950, 'as long as it was told');
  tg.fail.sendMessage = ['after']; // it arrived, and the answer was lost
  tell('hai'); await until(() => tg.sent.length === 2);
  await nap(150); b.tick(); await nap(150);
  assert.deepEqual([tg.sent.length, b.view().sent.unknown, b.view().sent.waiting], [2, 1, 0]);
  tg.down = true; tell('ba'); await nap(100);
  assert.equal(b.view().sent.waiting, 1);
  tg.down = false; await until(() => tg.sent.length === 3);
  tg.fail.sendMessage = [{ code: 403, text: 'Forbidden: bot was blocked by the user' }];
  tell('bốn'); await until(() => b.view().trouble);
  assert.match(b.view().trouble, /chặn bot/);
});

test('another program asks for the same bot: it stops and says so; the token is no longer good: the same', async (t) => {
  secrets(t);
  const tg = await fakeTelegram(t);
  const { b } = await paired(t, tg);
  tg.fail.getUpdates = Array(9).fill({ code: 409 });
  tg.write('/unmute'); b.tick();
  await until(() => b.view().trouble);
  assert.match(b.view().trouble, /chương trình khác/);
  const { polls } = tg; await nap(150); b.tick(); await nap(100);
  assert.equal(tg.polls, polls, 'it does not fight for it');
  tg.fail = {}; await b.change({ on: true });
  assert.equal(b.view().trouble, null);
  tg.token = '123456789:BBother_other_other_other_other_other1';
  await until(() => /không nhận token/.test(b.view().trouble ?? ''));
});

test('after a week without a word Telegram counts from another number: it still hears you', async (t) => {
  secrets(t);
  const tg = await fakeTelegram(t);
  let clock = Date.now();
  const { b } = await paired(t, tg, { now: () => clock });
  tg.updates.length = 0; tg.seq = 3; clock += 8 * 86_400_000;
  await nap(1200);
  tg.write('/mute 1', { at: clock });
  await until(() => b.view().muted);
});

test('revoked, or another owner: what still waited goes to nobody', async (t) => {
  secrets(t);
  const tg = await fakeTelegram(t);
  const { b } = await paired(t, tg);
  tg.down = true;
  for (let i = 0; i < 20; i += 1) b.tell({ key: `r${i}`, kind: 'failed', chat: 'aaaaaaaa', cwd: '/w/kho-hang' });
  await nap(60);
  await b.revoke(); tg.down = false; await nap(200); b.tick(); await nap(100);
  assert.deepEqual([tg.sent.length, b.view().peer], [0, null]);
});

test('ended while a message is sent: unknown, not sent again; a store that is damaged is left alone', async (t) => {
  secrets(t);
  const file = channelsFile(mkdtempSync(join(tmpdir(), 'acm-tg-')));
  let s = openChannels({ file });
  s.turnOver({ peer: { user: '42' } });
  s.add({ key: 'a', kind: 'failed', chat: 'x' }); s.add({ key: 'b', kind: 'failed', chat: 'x' });
  s.begin(['a']); s.close();
  s = openChannels({ file });
  assert.deepEqual([s.waiting().map((r) => r.key), s.since(0).unknown], [['b'], 1]);
  assert.equal(s.add({ key: 'a', kind: 'failed', chat: 'x' }), false);
  assert.throws(() => openChannels({ file }), (e) => e.why === 'busy');
  s.close();
  assert.equal(JSON.stringify(planExport(cfg)).includes('channels-v1'), false);
});

test('a reply as text: ACVX’s blocks become questions, a long one comes in pieces that lose nothing', () => {
  const ask = '```acm-ask\n{"questions":[{"question":"Chọn màu?","options":[{"label":"Đỏ"},{"label":"Xanh"}]}]}\n```';
  assert.equal(readable({ text: `Xong phần một.\n\n${ask}\n\`\`\`acm-next\nlàm tiếp\n\`\`\`` }, 'vi'), 'Xong phần một.\n\n❓ Chọn màu?\n- Đỏ\n- Xanh\n\nTrả lời bằng một tin nhắn.');
  const long = Array.from({ length: 2000 }, (_, i) => `từ${i}`).join(' ');
  const p = pieces(long, 'vi');
  assert.equal(p.join(' '), long); assert.ok(p.every((x) => x.length <= 4096));
  assert.match(pieces('x'.repeat(50_000), 'vi').at(-1), /còn 34800 ký tự/);
  assert.equal(pieces('😀'.repeat(3000), 'vi').join('').includes('\uFFFD') || pieces('a' + '😀'.repeat(3000), 'vi').some((x) => /[\uD800-\uDBFF]$/.test(x)), false);
});

/* ---------------- orders, through the whole of ACVX ---------------- */

async function acvx(t, tg, runTurn) {
  secrets(t);
  const app = createAcmServer({ token: 't', ensure: async (_, b) => b, runTurn, fetchImpl: tg.fetchImpl });
  await new Promise((ok) => app.server.listen(0, '127.0.0.1', ok));
  t.after(async () => { await app.stopAll(200); app.server.closeAllConnections(); await new Promise((ok) => app.server.close(ok)); });
  const call = async (path, body) => {
    const r = await fetch(`http://127.0.0.1:${app.server.address().port}/api/${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-acm-token': 't' }, body: body && JSON.stringify(body) });
    const j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error), { status: r.status }); return j;
  };
  await call('telegram/token', { token: TOKEN });
  const { pairing } = await call('telegram/pair', {});
  tg.write(pairing.code);
  await until(async () => (await call('telegram')).pairing?.candidate);
  await call('telegram/confirm', { user: '42' });
  await call('telegram/settings', { quiet: null });
  const said = (re) => until(() => tg.sent.find((m) => re.test(m.text)));
  return { app, call, said };
}

test('orders: off until you turn them on; then a message goes into the chosen chat and its reply comes back', async (t) => {
  const tg = await fakeTelegram(t);
  const got = [];
  const { call, said } = await acvx(t, tg, async ({ prompt }) => { got.push(prompt); return { ok: true, text: 'Đã làm xong phần được giao.' }; });
  const dir = mkdtempSync(join(tmpdir(), 'acm-tg-du-an-'));
  const { id } = createChat(cfg, { cwd: dir, title: 'Sửa kho' });
  tg.write('làm giúp việc này'); await said(/Chưa bật nhận lệnh/);
  assert.equal((await call('telegram')).control, false);
  await call('telegram/settings', { control: true, words: true });
  tg.write('/chats'); const list = await said(/chat bạn muốn nhắn/);
  assert.equal(list.reply_markup.inline_keyboard.flat().find((b) => b.text.includes('Sửa kho')).callback_data, `c:${id}`);
  tg.write('/c_' + id, { id: 7 }); tg.write('chạy đi', { id: 7 }); // somebody else
  tg.write('/c_' + id); await said(/Đang nhắn với: Sửa kho/);
  tg.write('thêm nút Lưu'); await said(/Đã làm xong phần được giao/);
  assert.equal(got.length, 1); assert.match(got[0], /thêm nút Lưu/);
  assert.equal(readChatTranscript(cfg, id).filter((e) => e.role === 'user').length, 1);
  await nap(100);
  assert.equal(tg.sent.some((m) => m.text.startsWith('ACVX\n')), false, 'the reply says it: no notice beside it');
  assert.equal(tg.sent.every((m) => m.chat_id === 42), true);
  tg.write('/new'); await said(/Đã tạo chat mới/);
  tg.write('việc khác'); await until(() => got.length === 2);
  assert.equal(readChatTranscript(cfg, id).filter((e) => e.role === 'user').length, 1, 'into the new chat, not the old one');
  tg.write(null, { photo: undefined, sticker: {} }); await said(/chỉ nhận tin chữ, ảnh và tệp/);
  tg.write('/rm -rf'); await said(/Gửi tin thường/);
  assert.equal(got.length, 2);
});

const ASK = (...questions) => `Kịch bản đã xong.\n\n\`\`\`acm-ask\n${JSON.stringify({ questions })}\n\`\`\``;
const DRAFT = { question: 'Duyệt kịch bản chứ?', header: 'Kịch bản', options: [{ label: 'Duyệt, dựng tập 18 trước', description: 'Xem tập kết trước' }, { label: 'Sửa thêm' }] };
const keys = (m) => m.reply_markup?.inline_keyboard.flat().map((b) => b.text) ?? [];
async function asking(t, reply, more = {}) {
  const tg = await fakeTelegram(t);
  const got = [];
  rmSync(join(cfg.hub, 'channels-v1'), { recursive: true, force: true }); // a bot of its own: not what the test before still had to tell, nor its messages of today
  const x = await acvx(t, tg, async ({ prompt }) => { got.push(prompt); return { ok: true, text: got.length === 1 ? reply : 'Đã làm theo lựa chọn.' }; });
  const { id } = createChat(cfg, { cwd: mkdtempSync(join(tmpdir(), 'acm-tg-du-an-')), title: 'Dựng phim' });
  await x.call('telegram/settings', { control: true, words: true, ...more });
  const users = () => readChatTranscript(cfg, id).filter((e) => e.role === 'user').map((e) => e.text);
  return { ...x, tg, got, id, users };
}

test('a question from a turn at the computer comes with its choices; one tap answers it, once, and the reply comes back', async (t) => {
  const { tg, got, id, call, said, users } = await asking(t, ASK(DRAFT));
  await call(`chats/${id}/queue`, { text: 'viết kịch bản' });
  const q = await said(/Duyệt kịch bản chứ/);
  assert.match(q.text, /Dựng phim/); assert.match(q.text, /Xem tập kết trước/);
  assert.equal(q.text.includes('Kịch bản đã xong'), false, 'the question, not the reply of a turn you did not give it');
  assert.deepEqual(keys(q), ['1. Duyệt, dựng tập 18 trước', '2. Sửa thêm']);
  assert.ok(q.reply_markup.inline_keyboard.flat().every((b) => Buffer.byteLength(b.callback_data) <= 64));
  tg.tap(q, 'Duyệt', { id: 7 }); await nap(150); // somebody else
  assert.equal(got.length, 1);
  const { data } = tg.tap(q, 'Duyệt'); tg.tap(q, 'Sửa thêm'); // twice, quickly
  await said(/Đã làm theo lựa chọn/); await said(/Đã trả lời Dựng phim/);
  assert.deepEqual(users(), ['viết kịch bản', 'Duyệt, dựng tập 18 trước']);
  assert.deepEqual(keys(q), [], 'its buttons are gone');
  tg.tap(q, '', { data }); await until(() => tg.toasts.at(-1)?.text?.includes('không còn chờ'));
  assert.equal(got.length, 2);
  tg.write('làm tiếp nhé'); await until(() => got.length === 3); // the chat you answered is the one you write to
  assert.equal(users().at(-1), 'làm tiếp nhé');
});

test('the reply goes before its question, also when both are written down in the same moment', async (t) => {
  secrets(t);
  const tg = await fakeTelegram(t);
  const at = Date.now();
  const entries = [{ role: 'user', text: 'viết', turn: 't1' }, { role: 'assistant', text: ASK(DRAFT) }];
  const chat = { id: 'aaaaaaaa', cwd: '/w/kho-hang', title: 'Dựng phim', running: false };
  let still = false;
  const { b, set } = await paired(t, tg, { now: () => (still ? at : Date.now()), chats: { list: () => [chat], find: () => chat, entries: () => entries, send: () => ({ how: 'started', item: 'm1' }) } });
  set({ control: true, words: true });
  tg.write('/c_aaaaaaaa'); await until(() => tg.sent.length === 1);
  tg.write('viết'); await until(() => tg.sent.length === 2);
  still = true;
  b.tell({ key: 'turn:aaaaaaaa:t1', kind: 'ask', chat: 'aaaaaaaa', cwd: chat.cwd, turn: 't1', state: 'ok', took: ['m1'] });
  await until(() => tg.sent.length === 4);
  assert.equal(tg.sent[2].text, 'Kịch bản đã xong.'); assert.match(tg.sent[3].text, /Duyệt kịch bản chứ/);
});

test('several questions: chosen one by one, sent when each has an answer; a reply to the message answers in your own words', async (t) => {
  const { tg, got, id, call, said, users } = await asking(t, ASK(DRAFT, { question: 'Kèm gì?', multiSelect: true, options: ['Nhạc', 'Phụ đề', 'Bìa'] }));
  await call(`chats/${id}/queue`, { text: 'bắt đầu' });
  const q = await said(/Kèm gì/);
  tg.tap(q, 'Gửi trả lời'); await until(() => tg.toasts.at(-1)?.text?.includes('Chọn đủ'));
  for (const l of ['Bìa', 'Nhạc', 'Phụ đề', 'Phụ đề', 'Duyệt', 'Sửa thêm']) { const n = tg.edits.length; tg.tap(q, l); await until(() => tg.edits.length > n); }
  assert.deepEqual(keys(q).filter((k) => k.startsWith('✓')), ['✓ 1.2. Sửa thêm', '✓ 2.1. Nhạc', '✓ 2.3. Bìa']);
  assert.equal(got.length, 1);
  tg.tap(q, 'Gửi trả lời'); await said(/Đã làm theo lựa chọn/);
  assert.equal(users().at(-1), 'Kịch bản: Sửa thêm\nKèm gì?: Nhạc; Bìa');
});

test('a question to what you gave the bot: the reply first, then its buttons; in your own words by a reply, into that chat', async (t) => {
  const { tg, id, said, users } = await asking(t, ASK(DRAFT));
  const other = createChat(cfg, { cwd: mkdtempSync(join(tmpdir(), 'acm-tg-du-an-')), title: 'Chat khác' });
  tg.write(`/c_${id}`); await said(/Đang nhắn với: Dựng phim/);
  tg.write('viết đi');
  const q = await said(/Duyệt kịch bản chứ/);
  const first = tg.sent.findIndex((m) => m.text === 'Kịch bản đã xong.');
  assert.ok(first >= 0 && first < tg.sent.indexOf(q)); assert.equal(keys(q).length, 2);
  assert.equal(tg.sent.filter((m) => m.text.includes('Duyệt kịch bản chứ')).length, 1);
  tg.write(`/c_${other.id}`); await said(/Đang nhắn với: Chat khác/);
  tg.write('Bỏ tập 3 rồi duyệt', { reply_to_message: { message_id: tg.sent.indexOf(q) + 1 } });
  await said(/Đã làm theo lựa chọn/);
  assert.equal(users().at(-1), 'Bỏ tập 3 rồi duyệt'); assert.equal(readChatTranscript(cfg, other.id).length, 0);
  tg.write('lần nữa', { reply_to_message: { message_id: tg.sent.indexOf(q) + 1 } }); await said(/không còn chờ trả lời/);
  assert.equal(users().length, 2);
});

test('a question: not its words while orders are off; answered at the computer, or tapped too long ago: nothing is done', async (t) => {
  const { tg, got, id, call, said } = await asking(t, ASK(DRAFT), { control: false });
  await call(`chats/${id}/queue`, { text: 'viết' });
  const n = await said(/agent hỏi bạn/);
  assert.equal(n.reply_markup, undefined); assert.equal(tg.sent.some((m) => /Duyệt|Dựng phim/.test(m.text)), false);
  await call('telegram/settings', { control: true, words: true });
  got.length = 0; await call(`chats/${id}/queue`, { text: 'viết lại' });
  const q = await said(/Duyệt kịch bản chứ/);
  tg.fail.answerCallbackQuery = [{ code: 400, text: 'query is too old' }];
  tg.tap(q, 'Duyệt'); await said(/Bấm lại nếu vẫn cần/);
  assert.equal(got.length, 1); assert.equal(keys(q).length, 2, 'it can still be answered');
  await call(`chats/${id}/queue`, { text: 'tôi trả lời ở máy tính' }); await until(() => got.length === 2);
  tg.tap(q, 'Duyệt'); await until(() => tg.toasts.at(-1)?.text?.includes('không còn chờ'));
  await nap(150); assert.equal(got.length, 2);
  await call('telegram/settings', { control: false });
  tg.tap(q, '', { data: 'q:x' }); await until(() => tg.toasts.at(-1)?.text?.includes('Chưa bật nhận lệnh'));
});

test('a question of any size stays within what Telegram takes; without choices it asks for a reply', () => {
  const long = { questions: Array.from({ length: 6 }, (_, i) => ({ question: `${i}${'😀'.repeat(900)}`, header: null, multi: true, options: Array.from({ length: 6 }, (_, k) => ({ label: `${k}${'x'.repeat(500)}`, description: 'y'.repeat(900) })) })), id: 'a'.repeat(10) };
  const text = questionText('Tên', long, 'vi');
  assert.ok(text.length <= 4096); assert.equal(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(text), false); assert.match(text, /Bấm để chọn/);
  assert.equal(buttons('aaaaaaaa', long, [], 'vi').inline_keyboard.length, 37);
  const open = openQuestion([{ role: 'user', text: 'a' }, { role: 'assistant', text: '```acm-ask\n{"question":"Tên gì?"}\n```' }]);
  assert.equal(buttons('aaaaaaaa', open, [], 'vi'), null); assert.match(questionText('Tên', open, 'vi'), /Trả lời \(Reply\)/);
  assert.equal(openQuestion([{ role: 'assistant', text: ASK(DRAFT) }, { role: 'user', text: 'rồi' }]), null);
});

test('an order from when ACVX did not run is not carried out; one told twice is carried out once; past what waits: no', async (t) => {
  const tg = await fakeTelegram(t);
  const got = [];
  const { call, said } = await acvx(t, tg, async ({ prompt }) => { got.push(prompt); return { ok: true, text: 'rồi' }; });
  const { id } = createChat(cfg, { cwd: mkdtempSync(join(tmpdir(), 'acm-tg-du-an-')), title: 'Muộn' });
  await call('telegram/settings', { control: true, words: true });
  tg.write(`/c_${id}`); await said(/Đang nhắn với: Muộn/);
  tg.write('xoá bản cũ', { at: Date.now() - 3_600_000 }); await said(/chưa được thực hiện/);
  const n = tg.write('một lần'); tg.write('một lần', { update: n });
  await said(/^rồi$/); await nap(300);
  assert.equal(got.length, 1);
  writeQueue(cfg, id, [{ id: 'q', text: 'chưa rõ', at: new Date().toISOString(), state: 'unknown' }]);
  tg.write('chen vào'); await said(/có việc đang chờ bạn/);
  assert.deepEqual([got.length, readQueue(cfg, id).map((q) => q.id)], [1, ['q']]);
});

test('a reply goes with the message it answers: not with a turn from the computer, not with the turn before', async (t) => {
  const tg = await fakeTelegram(t);
  const turns = [];
  const { call, said } = await acvx(t, tg, ({ prompt, signal }) => new Promise((ok) => {
    turns.push({ prompt, end: (text) => ok({ ok: true, text }) });
    signal.addEventListener('abort', () => ok({ ok: false, text: '', error: { kind: 'aborted', message: 'Đã dừng' } }), { once: true });
  }));
  const { id } = createChat(cfg, { cwd: mkdtempSync(join(tmpdir(), 'acm-tg-du-an-')), title: 'Ghép', permission: 'plan' });
  await call('telegram/settings', { control: true, words: true });
  tg.write(`/c_${id}`); await said(/Đang nhắn với: Ghép/);
  await call(`chats/${id}/queue`, { text: 'việc ok của máy tính' });
  await until(() => turns.length === 1);
  tg.write('ok'); await said(/Đã gửi thêm vào lượt/);
  turns[0].end('BÍ MẬT CỦA MÁY TÍNH');
  await until(() => turns.length === 2);
  turns[1].end('trả lời cho bot'); await said(/^trả lời cho bot$/);
  // and one from the computer after it
  await until(async () => !(await call('board')).running.length);
  await call(`chats/${id}/queue`, { text: 'ok' }); await until(() => turns.length === 3);
  turns[2].end('BÍ MẬT KHÁC'); await nap(300);
  assert.equal(tg.sent.some((m) => m.text.includes('BÍ MẬT')), false);
  // beside a chat that may only read, a new one may only read
  tg.write('/new'); await said(/Đã tạo chat mới/);
  tg.write('/status'); await said(/Chat chưa đặt tên/);
  tg.write('/chats'); const list = await said(/chat bạn muốn nhắn/);
  assert.equal(loadChat(cfg, list.reply_markup.inline_keyboard.flat().find((b) => b.text.startsWith('✓ Chat chưa đặt tên')).callback_data.slice(2)).overrides.permission, 'plan');
  // a chat whose project is at an unknown place takes nothing: told, and nothing is left in it
  const c = loadChat(cfg, id); c.placeAsk = { x: 1 }; saveChat(cfg, c);
  tg.write(`/c_${id}`); await nap(200); tg.write('đi'); await said(/Chưa gửi: Ghép/);
  assert.deepEqual([turns.length, readQueue(cfg, id).length], [3, 0]);
});

test('ACVX is updated in the middle of your turn: it goes on after the start, and its reply still comes to you', async (t) => {
  const tg = await fakeTelegram(t);
  let begun = false;
  const { app, call, said } = await acvx(t, tg, ({ signal }) => new Promise((ok) => { begun = true; signal.addEventListener('abort', () => ok({ ok: false, text: '', error: { kind: 'aborted', message: 'Đã dừng' } }), { once: true }); }));
  const { id } = createChat(cfg, { cwd: mkdtempSync(join(tmpdir(), 'acm-tg-du-an-')), title: 'Tiếp' });
  await call('telegram/settings', { control: true, words: true });
  tg.write(`/c_${id}`); await said(/Đang nhắn với: Tiếp/);
  tg.write('việc dài'); await until(() => begun); await said(/Đã gửi vào Tiếp/);
  await app.stopAll(5000, { forUpdate: true });
  assert.deepEqual(await recoverInterrupted(loadConfig()), [id]);
  const again = createAcmServer({ token: 't', ensure: async (_, b) => b, runTurn: async () => ({ ok: true, text: 'xong sau khi mở lại' }), fetchImpl: tg.fetchImpl });
  await new Promise((ok) => again.server.listen(0, '127.0.0.1', ok));
  t.after(async () => { await again.stopAll(200); again.server.closeAllConnections(); again.server.close(); });
  again.tickTelegram();
  const { port } = again.server.address();
  assert.equal(again.resumeInterrupted(id, `127.0.0.1:${port}`, port), true);
  await said(/^xong sau khi mở lại$/);
  assert.equal(tg.sent.some((m) => /Lượt đã dừng|bị ngắt/.test(m.text)), false);
});

test('/stop ends the turn; a step that needs permission is told, and cannot be allowed from there', async (t) => {
  const tg = await fakeTelegram(t);
  let asked; let answered = null;
  const { call, said } = await acvx(t, tg, ({ signal, approval }) => new Promise((ok) => {
    asked = approval;
    approval?.ask?.({ tool: 'Bash', detail: 'rm x', input: { command: 'rm x' } }, signal)?.then?.((r) => { answered = r; });
    signal.addEventListener('abort', () => ok({ ok: false, text: '', error: { kind: 'aborted', message: 'Đã dừng' } }), { once: true });
  }));
  const { id } = createChat(cfg, { cwd: mkdtempSync(join(tmpdir(), 'acm-tg-du-an-')), title: 'Dừng' });
  await call('telegram/settings', { control: true, words: true });
  tg.write(`/c_${id}`); await said(/Đang nhắn với: Dừng/);
  tg.write('chạy lâu'); await said(/Đã gửi vào Dừng/);
  if (asked?.ask) await said(/đang chờ bạn duyệt/);
  tg.write('/yes'); await said(/Gửi tin thường/);
  assert.equal(answered, null);
  tg.write('/stop'); await said(/Đang dừng/); await said(/^Lượt đã dừng/);
  await until(async () => !(await call('board')).running.length);
  tg.write('/stop'); await said(/không có lượt nào/);
  assert.equal(loadChat(cfg, id).id, id);
});

/** A bot over made-up chats: what it asks of them, and what it says. */
async function deck(t, chats, entries = {}) {
  secrets(t);
  const tg = await fakeTelegram(t);
  const sent = []; const kept_ = []; const stopped = []; const made = [];
  const { b, set } = await paired(t, tg, { albumMs: 30, chats: {
    perMessage: 10, list: () => chats, find: (id) => chats.find((c) => c.id === id) ?? null, entries: (id) => entries[id] ?? [],
    send: (id, text, files = []) => { sent.push({ id, text, files }); return { how: 'started', item: `m${sent.length}` }; },
    keep: (id, name, bytes) => { kept_.push({ id, name, size: bytes.length }); return { id: `f${kept_.length}` }; },
    changes: (id) => chats.find((c) => c.id === id)?.changed ?? null,
    stop: (id) => { stopped.push(id); return true; },
    create: (beside) => { const c = { ...chats.find((x) => x.id === beside), id: `dddddd${10 + made.length}`, title: '' }; made.push(beside); chats.unshift(c); return c; },
  } });
  set({ control: true, words: true, projects: null });
  const said = (re, from = 0) => until(() => tg.sent.slice(from).find((m) => re.test(m.text)));
  return { tg, b, sent, kept: kept_, stopped, made, said };
}
const chat = (id, title, cwd = '/w/kho-hang', more = {}) => ({ id, title, cwd, running: false, ...more });
const NEXT = 'Xong phần một.\n\n```acm-next\nLàm tiếp phần hai\n```';

test('the list of chats: found by a part of the name without its accents, more on the next page, chosen by a tap', async (t) => {
  const { tg, said } = await deck(t, Array.from({ length: 11 }, (_, i) => chat(`aaaaaa${10 + i}`, i === 10 ? 'Đơn hàng' : `Việc ${i}`)));
  tg.write('/chats'); const one = await said(/chat bạn muốn nhắn/);
  assert.equal(keys(one).length, 9); assert.equal(keys(one).at(-1), 'Xem thêm');
  tg.tap(one, 'Xem thêm'); await until(() => tg.sent.length === 2);
  assert.deepEqual(keys(tg.sent[1]).map((k) => k.split(' (')[0]), ['Việc 8', 'Việc 9', 'Đơn hàng']);
  tg.write('/chats don HANG'); await until(() => tg.sent.length === 3);
  assert.equal(keys(tg.sent[2]).length, 1);
  tg.tap(tg.sent[2], 'Đơn hàng'); assert.deepEqual(keys(await said(/Đang nhắn với: Đơn hàng/)), ['Xem trả lời cuối']);
  tg.write('/chats zzz'); await said(/Không thấy chat nào/);
  assert.ok(tg.sent.flatMap((m) => m.reply_markup?.inline_keyboard.flat() ?? []).every((b) => Buffer.byteLength(b.callback_data) <= 64));
});

test('the last reply, its proposed next message by one tap, once; not after the chat went on', async (t) => {
  const entries = { aaaaaaaa: [{ role: 'user', text: 'làm' }, { role: 'assistant', text: NEXT }] };
  const { tg, sent, said } = await deck(t, [chat('aaaaaaaa', 'Kho')], entries);
  tg.write('/last_aaaaaaaa'); const last = await said(/Trong Kho/);
  assert.match(last.text, /Xong phần một/); assert.deepEqual(keys(last), ['➤ Làm tiếp phần hai']);
  entries.aaaaaaaa.push({ role: 'user', text: 'việc khác' }, { role: 'assistant', text: NEXT });
  tg.tap(last, 'Làm tiếp'); await until(() => tg.toasts.at(-1)?.text?.includes('không còn phù hợp'));
  assert.equal(sent.length, 0);
  tg.write('/last_aaaaaaaa'); const again = await until(() => tg.sent.filter((m) => /Trong Kho/.test(m.text))[1]);
  tg.tap(again, 'Làm tiếp'); await said(/Đã gửi vào Kho/);
  assert.deepEqual(sent, [{ id: 'aaaaaaaa', text: 'Làm tiếp phần hai', files: [] }]);
});

test('a reply to a message about a chat goes to that chat, whichever is chosen', async (t) => {
  const { tg, sent, said } = await deck(t, [chat('aaaaaaaa', 'Kho'), chat('bbbbbbbb', 'Web')], { aaaaaaaa: [{ role: 'user', text: 'x' }, { role: 'assistant', text: 'Đã xong kho.' }] });
  tg.write('/last_aaaaaaaa'); const m = await said(/Đã xong kho/);
  tg.write('/c_bbbbbbbb'); await said(/Đang nhắn với: Web/);
  tg.write('vào web'); await until(() => sent.length === 1);
  tg.write('thêm cho kho', { reply_to_message: { message_id: tg.sent.indexOf(m) + 1 } }); await until(() => sent.length === 2);
  assert.deepEqual(sent.map((x) => x.id), ['bbbbbbbb', 'aaaaaaaa']);
});

test('pictures and files: with their words in one message, or kept for the next words; an album is one; too large or gone is said', async (t) => {
  const { tg, sent, kept: files, said } = await deck(t, [chat('aaaaaaaa', 'Kho')]);
  Object.assign(tg.files, { p1: Buffer.alloc(10), big1: Buffer.alloc(99), d1: Buffer.alloc(7) });
  tg.write('/c_aaaaaaaa'); await said(/Đang nhắn với/);
  tg.write(null, { photo: [{ file_id: 'p1', width: 90, height: 90 }, { file_id: 'big1', width: 900, height: 900 }], caption: 'xem ảnh này' });
  await until(() => sent.length === 1);
  assert.equal(files[0].size, 99, 'the largest of its sizes'); assert.match(files[0].name, /^anh-\d+\.jpg$/);
  assert.deepEqual(sent[0], { id: 'aaaaaaaa', text: 'xem ảnh này', files: ['f1'] });
  tg.write(null, { photo: undefined, document: { file_id: 'd1', file_name: 'bao cao.pdf', file_size: 7 } }); await said(/Đã nhận bao cao\.pdf/);
  assert.equal(sent.length, 1);
  tg.write('đọc tệp này'); await until(() => sent.length === 2); assert.deepEqual(sent[1].files, ['f2']);
  tg.write('không kèm gì'); await until(() => sent.length === 3); assert.deepEqual(sent[2].files, []);
  // one picture of three comes a moment later
  const album = { photo: [{ file_id: 'p1', width: 1, height: 1 }], media_group_id: 'g1' };
  tg.write(null, { ...album, caption: 'ba ảnh' }); tg.write(null, album); setTimeout(() => tg.write(null, album), 15);
  await until(() => sent.length === 4); await nap(150);
  assert.equal(sent.length, 4); assert.equal(sent[3].text, 'ba ảnh'); assert.equal(sent[3].files.length, 3);
  tg.write(null, { photo: undefined, document: { file_id: 'd1', file_name: 'x', file_size: 21 * 1024 * 1024 }, caption: 'lớn' }); await said(/tới 20 MB/);
  tg.write(null, { photo: undefined, document: { file_id: 'gone', file_name: 'x' }, caption: 'mất' }); await said(/Không tải được tệp/);
  assert.equal(sent.length, 4, 'words whose file did not come are not sent without it');
  assert.equal(JSON.stringify(tg.sent).includes('AAcanary'), false);
});

test('a new chat in another project, one per list; changed files; the button that stops', async (t) => {
  const { tg, sent, stopped, made, said } = await deck(t, [chat('aaaaaaaa', 'Kho', '/w/kho-hang', { changed: { files: 25, add: 9, del: 2, list: Array.from({ length: 25 }, (_, i) => ({ path: `src/a${i}.js`, add: 1, del: 0 })) } }), chat('bbbbbbbb', 'Web', '/w/web')]);
  tg.write('/projects'); const list = await said(/trong dự án nào/);
  assert.deepEqual(keys(list), ['kho-hang', 'web']);
  assert.equal(JSON.stringify(list).includes('/w/'), false, 'no path');
  const { data } = tg.tap(list, 'web'); tg.tap(list, 'web', { data }); await said(/Đã tạo chat mới/); await nap(100);
  assert.deepEqual(made, ['bbbbbbbb']);
  tg.write('/c_aaaaaaaa'); await said(/Đang nhắn với: Kho/);
  tg.write('/changes'); const c = await said(/25 tệp/); assert.match(c.text, /src\/a19\.js {2}\+1 −0\n… và 5 tệp khác/);
  tg.write('làm'); const went = await said(/Đã gửi vào Kho/); assert.deepEqual(keys(went), ['Dừng lượt']);
  tg.tap(went, 'Dừng lượt'); await until(() => stopped.length === 1);
  assert.deepEqual([sent.length, stopped], [1, ['aaaaaaaa']]);
  tg.tap(list, '', { data: `c:${'aaaaaaaa'}`, id: 7 }); await nap(80); assert.equal(stopped.length, 1); // somebody else
});

test('buttons do nothing when giving work is off, nor for a chat of another project', async (t) => {
  secrets(t);
  const tg = await fakeTelegram(t); const sent = []; const list = [chat('aaaaaaaa', 'Kho'), chat('bbbbbbbb', 'Riêng', '/w/rieng')];
  const { set } = await paired(t, tg, { chats: { perMessage: 10, list: () => list, find: (id) => list.find((c) => c.id === id) ?? null, entries: () => [{ role: 'user', text: 'x' }, { role: 'assistant', text: 'BÍ MẬT' }], changes: () => ({ files: 1, add: 1, del: 0, list: [{ path: 'BÍ MẬT', add: 1, del: 0 }] }), stop: () => { sent.push('stop'); return true; }, send: () => { sent.push('x'); return { how: 'started', item: 'm' }; } } });
  set({ control: true, words: true, projects: ['/w/kho-hang'] });
  tg.write('/chats'); const m = await until(() => tg.sent[0]);
  assert.equal(keys(m).length, 1);
  for (const data of ['v:bbbbbbbb', 'c:bbbbbbbb', 'x:bbbbbbbb']) tg.tap(m, '', { data });
  await until(() => tg.toasts.length === 3); await until(() => tg.sent.length === 4);
  tg.write('/last_bbbbbbbb'); await until(() => tg.sent.length === 5);
  set({ control: false });
  for (const data of ['v:aaaaaaaa', 'x:aaaaaaaa']) tg.tap(m, '', { data });
  await until(() => tg.toasts.length === 5); await nap(50);
  assert.deepEqual(sent, []); assert.equal(JSON.stringify(tg.sent).includes('BÍ MẬT'), false);
});

test('a picture reaches the agent as a file of its chat, with your words', async (t) => {
  const tg = await fakeTelegram(t); const got = [];
  const { call, said } = await acvx(t, tg, async ({ prompt }) => { got.push(prompt); return { ok: true, text: 'Đã xem ảnh.' }; });
  const { id } = createChat(cfg, { cwd: mkdtempSync(join(tmpdir(), 'acm-tg-du-an-')), title: 'Ảnh' });
  await call('telegram/settings', { control: true, words: true });
  tg.files.p1 = Buffer.from('ảnh thử');
  tg.write(`/c_${id}`); await said(/Đang nhắn với: Ảnh/);
  tg.write(null, { photo: [{ file_id: 'p1', width: 9, height: 9 }], caption: 'ảnh gì đây' }); await said(/Đã xem ảnh/);
  const [file] = readChatTranscript(cfg, id).find((e) => e.role === 'user').attachments;
  assert.equal(readFileSync(file.path, 'utf8'), 'ảnh thử'); assert.equal(file.image, true);
  assert.ok(got[0].includes('ảnh gì đây') && got[0].includes(file.name));
});

test('a chat that waits for quota: the status says until when, your message goes after it, /stop ends the wait', async (t) => {
  const tg = await fakeTelegram(t); const c0 = loadConfig(); c0.pool.autoContinue = true; saveConfig(c0);
  t.after(() => { const c = loadConfig(); c.pool.autoContinue = false; saveConfig(c); });
  const { call, said } = await acvx(t, tg, async () => assert.fail('no quota'));
  const c = createChat(cfg, { cwd: mkdtempSync(join(tmpdir(), 'acm-tg-du-an-')), title: 'Đêm' });
  c.interrupted = { text: 'việc dài', at: Date.now(), why: 'quota', wait: true, goes: 1, until: Date.now() + 3_600_000 }; saveChat(cfg, c);
  await call('telegram/settings', { control: true, words: true });
  tg.write(`/c_${c.id}`); await said(/Đang nhắn với: Đêm/);
  tg.write('/status'); await said(/chờ quota, tự chạy tiếp khoảng .*\d\d:\d\d/);
  tg.write('rồi viết báo cáo'); await said(/đang chờ quota; tin của bạn đi sau/);
  assert.equal(readQueue(cfg, c.id).length, 1);
  tg.write('/stop'); await said(/Đang dừng lượt/);
  assert.equal(loadChat(cfg, c.id).interrupted.wait, undefined);
});
