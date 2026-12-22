// 1.7.0: what you write down for agents yourself, kept apart for you, each project and each chat.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { createChat, loadChat, readChatTranscript } from '../src/chats.mjs';
import { loadConfig } from '../src/config.mjs';
import { stripAcmNotes } from '../src/history/parse.mjs';
import { ownLimit, ownText } from '../src/learning/ai.mjs';
import { learningTurn, ownMemory, project, root } from '../src/learning/client.mjs';
import { operate } from '../src/learning/store.mjs';
import { memoryNote } from '../src/notes.mjs';
import { sendMessage } from '../src/orchestrator.mjs';
import { initAcm } from '../src/profiles.mjs';
import { runTeam } from '../src/team.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { makeSandbox, silent } from './helpers.mjs';

const { root: dir } = makeSandbox();
initAcm({ log: silent });
const main = loadConfig();
const A = join(dir, 'repo-a'); const B = join(dir, 'repo-b');
for (const d of [A, B, join(A, 'sub')]) mkdirSync(d, { recursive: true });

const store = () => {
  const cfg = { ...main, hub: join(dir, randomUUID()) };
  mkdirSync(join(cfg.hub, 'chats'), { recursive: true });
  const f = (op = 'status', body = {}, now) => operate({ hub: cfg.hub, profiles: Object.keys(main.profiles) }, op, body, now);
  const say = (text, scope = '*') => f('remember', { text, scope });
  const decide = (row, action, more = {}) => f('decisions', { requestId: randomUUID(), items: [{ id: row.id, version: row.version, action, ...more }] });
  const find = (text) => f().lessons.find((r) => r.text === text);
  return { cfg, f, say, decide, find, chat: (cwd) => createChat(cfg, { cwd, profile: 'claude-main' }) };
};

test('what can be kept: your words, a command or a path too, never a key', () => {
  assert.equal(ownText('  Chạy `npm test`\n trước khi báo xong  '), 'Chạy `npm test` trước khi báo xong');
  assert.equal(ownText('Tài liệu ở D:\\docs\\api và https://example.com/x'), 'Tài liệu ở D:\\docs\\api và https://example.com/x');
  assert.equal(ownText('Token storage phải được mã hoá'), 'Token storage phải được mã hoá');
  for (const s of ['abc', 'x'.repeat(301), 'dùng khoá sk-abcdefghijkl', 'mật khẩu: hunter22', 'api key = abcd1234', 'x\u202Ey z', null, 5]) assert.equal(ownText(s), null, String(s));
});

test('two repositories never get each other’s rules; what is about you goes to both', () => {
  const { cfg, say, chat, f } = store();
  assert.equal(ownMemory(cfg, chat(A)), null, 'nothing written, nothing told');
  say('Trả lời bằng tiếng Việt');
  say('Dự án này dùng pnpm', A);
  say('Dự án này dùng npm', B);
  assert.equal(f().settings.mode, 'off', 'learning was not turned on by it');
  assert.deepEqual(ownMemory(cfg, chat(A)), { user: ['Trả lời bằng tiếng Việt'], project: ['Dự án này dùng pnpm'] });
  assert.deepEqual(ownMemory(cfg, chat(B)), { user: ['Trả lời bằng tiếng Việt'], project: ['Dự án này dùng npm'] });
  assert.deepEqual(ownMemory(cfg, chat(join(A, 'sub'))).project, [], 'another folder is another project');
  assert.deepEqual(ownMemory(cfg, chat(null)), { user: ['Trả lời bằng tiếng Việt'], project: [] });
  const [r] = f().lessons.filter((x) => x.scope === project(A));
  assert.deepEqual([r.own, r.sources, r.state], [true, [], 'active'], 'it says it is yours, from no chat');
});

test('change, move, pause and delete it; the version you did not see is not written over', () => {
  const { cfg, f, say, decide, find, chat } = store();
  say('Dùng pnpm', A);
  const first = find('Dùng pnpm');
  decide(first, 'edit', { text: 'Dùng pnpm 9' });
  assert.throws(() => decide(first, 'edit', { text: 'Dùng yarn' }), { status: 409 });
  assert.throws(() => decide(find('Dùng pnpm 9'), 'edit', { text: 'password: abcd1234' }), { status: 422 });
  decide(find('Dùng pnpm 9'), 'edit', { text: 'Dùng pnpm 9', scope: '*' });
  assert.deepEqual(ownMemory(cfg, chat(B)), { user: ['Dùng pnpm 9'], project: [] });
  decide(find('Dùng pnpm 9'), 'suspend');
  assert.equal(ownMemory(cfg, chat(B)), null);
  decide(find('Dùng pnpm 9'), 'approve');
  assert.ok(ownMemory(cfg, chat(B)));
  // written again: the same one, not two
  say('Dùng pnpm 9');
  assert.equal(f().lessons.length, 1);
  decide(find('Dùng pnpm 9'), 'delete');
  assert.equal(f().lessons.length, 0);
  assert.equal(ownMemory(cfg, chat(B)), null);
  for (const body of [{ text: 'ok đấy', scope: '' }, { text: 'ok đấy' }, { text: 'a', scope: '*' }]) assert.throws(() => f('remember', body), { status: 422 });
  for (let i = 0; i < ownLimit; i += 1) say(`điều số ${i}`);
  assert.throws(() => say('thêm một điều nữa'), { status: 422 });
  say('dự án khác vẫn còn chỗ', A);
});

test('forgetting a chat, time and reports leave it; "forget all" removes it', () => {
  const { f, say, find, cfg } = store();
  const profiles = Object.keys(main.profiles);
  const set = (more) => { const { mode, reports, trial, muted, ai, epoch } = f().settings; return f('settings', { mode, profiles, reports, trial, muted, ai, agentConsent: ai, epoch, ...more }); };
  say('Trả lời ngắn');
  set({ mode: 'balanced' });
  f('forget', { chat: 'abcdef12' });
  assert.ok(find('Trả lời ngắn'));
  const later = f('tick', {}, Date.now() + 200 * 86_400_000);
  assert.ok(later.lessons.some((r) => r.own), 'nothing of it runs out');
  assert.deepEqual(later.reports, [], 'and it is no turn of a week');
  set({ mode: 'off' });
  assert.ok(ownMemory(cfg, { id: 'abcdef34', cwd: A }));
  assert.equal(learningTurn(cfg, { id: 'abcdef34', cwd: A }, 'help', profiles[0]), undefined);
  set({ muted: [project(A)] });
  assert.equal(ownMemory(cfg, { id: 'abcdef34', cwd: A }), null, 'a project you paused gets none');
  assert.ok(ownMemory(cfg, { id: 'abcdef34', cwd: B }));
  assert.equal(ownMemory(cfg, { id: 'abcdef12', cwd: B }), null, 'nor a chat you left out');
  assert.equal(f('forget', { all: true, epoch: f().settings.epoch }).lessons.length, 0);
});

test('a built-in rule said in your words takes its place', () => {
  const { f, find, cfg } = store();
  const db = f('remember', { text: 'giữ kho', scope: '*' });
  assert.equal(db.lessons.length, 1);
  const old = find('giữ kho');
  f('remember', { text: 'Trả lời ngắn, tối đa 5 dòng', scope: A, replaces: { id: old.id, version: old.version } });
  assert.equal(find('giữ kho').state, 'suspended');
  assert.deepEqual(ownMemory(cfg, { id: 'abcdef34', cwd: A }), { user: [], project: ['Trả lời ngắn, tối đa 5 dòng'] });
  assert.throws(() => f('remember', { text: 'cái khác', scope: A, replaces: { id: old.id, version: old.version } }), { status: 409 });
});

test('agents get it once per session, again when it changes, and are told when nothing is left', async () => {
  const { cfg, say, decide, find, chat } = store();
  say('Trả lời bằng tiếng Việt');
  say('Dùng pnpm', A);
  const c = chat(A);
  const prompts = [];
  let end = { ok: true, text: 'xong', vendorSessionId: 's1' };
  const send = async (text) => { await sendMessage(cfg, loadChat(cfg, c.id), text, { runTurn: async (o) => { prompts.push(o.prompt); return end; } }); return prompts.at(-1); };
  const MARK = 'Bộ nhớ người dùng tự ghi';
  const p = await send('sửa hàm sum');
  assert.ok(p.includes('Cho mọi dự án: (1) Trả lời bằng tiếng Việt') && p.includes('Riêng dự án này, ưu tiên hơn phần trên: (1) Dùng pnpm') && p.includes('không cấp thêm quyền'));
  const reply = readChatTranscript(cfg, c.id).at(-1);
  assert.deepEqual(reply.memory, ['Trả lời bằng tiếng Việt', 'Dùng pnpm']);
  assert.ok(reply.added.lessons > 20);
  assert.equal(readChatTranscript(cfg, c.id)[0].text, 'sửa hàm sum', 'your message stays yours');
  assert.equal(stripAcmNotes(p), 'sửa hàm sum');
  assert.ok(!(await send('sửa tiếp')).includes(MARK), 'its session has it');
  decide(find('Dùng pnpm'), 'edit', { text: 'Dùng yarn' });
  const changed = await send('sửa tiếp');
  assert.ok(changed.includes('thay cho danh sách đã gửi trước đó') && changed.includes('Dùng yarn') && !changed.includes('pnpm'));
  // stopped before it answered: said again, still as a change
  decide(find('Dùng yarn'), 'delete');
  end = { ok: false, text: '', vendorSessionId: 's1', error: { kind: 'aborted', message: 'Đã dừng' } };
  await send('sửa tiếp');
  end = { ok: true, text: 'xong', vendorSessionId: 's1' };
  assert.ok((await send('sửa tiếp')).includes('thay cho danh sách'));
  decide(find('Trả lời bằng tiếng Việt'), 'delete');
  assert.ok((await send('sửa tiếp')).includes('nay không còn điều nào'));
  assert.ok(!(await send('sửa tiếp')).includes(MARK), 'said once');
  assert.equal(memoryNote(null), '');
});

test('every agent of a team gets it, and only that of its project', async () => {
  const { cfg, say, chat } = store();
  say('Dùng pnpm', A);
  say('Dùng npm', B);
  const prompts = [];
  const runTurn = async ({ prompt }) => {
    prompts.push(prompt);
    const text = prompt.includes('agent LẬP KẾ HOẠCH') ? '{"summary":"one","tasks":[{"id":"t1","role":"coder","title":"test","detail":"test"}]}'
      : prompt.includes('agent REVIEW') ? '{"ok":true,"summary":"done"}' : 'OK';
    return { ok: true, text, vendorSessionId: 'demo' };
  };
  await runTeam(cfg, chat(A), 'Làm việc', { runTurn });
  assert.ok(prompts.length >= 2);
  for (const p of prompts) assert.ok(p.includes('Dùng pnpm') && !p.includes('Dùng npm'));
});

test('a version before 1.7.0 reads the store: it leaves your words out instead of failing', () => {
  const { cfg, say } = store();
  say('Trả lời bằng tiếng Việt');
  const data = JSON.parse(readFileSync(join(root(cfg), 'active.json'), 'utf8'));
  // the check of 1.6.x on every row, and what it took for relevant: a trigger found in the message
  for (const r of data.active) assert.ok(Array.isArray(r.sources) && /^ai:[a-f0-9]{64}$/.test(r.key) && typeof r.content === 'string' && r.trigger === '');
});

test('written over the local API only', async (t) => {
  const { server, token } = createAcmServer();
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  t.after(() => server.close());
  const call = (body, headers = {}) => fetch(`http://127.0.0.1:${server.address().port}/api/learning/remember`, { method: 'POST', headers: { 'x-acm-token': token, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  assert.equal((await call({ text: 'Trả lời ngắn', scope: '*' }, { 'x-forwarded-for': '1.2.3.4' })).status, 403);
  assert.equal((await call({ text: 'a', scope: '*' })).status, 422);
  const r = await (await call({ text: 'Trả lời ngắn', scope: '*' })).json();
  assert.deepEqual(r.lessons.map((x) => [x.text, x.own]), [['Trả lời ngắn', true]]);
});
