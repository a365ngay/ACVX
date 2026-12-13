import assert from 'node:assert/strict';
import { test } from 'node:test';

import { appendChatTranscript, createChat, loadChat, readChatTranscript, saveChat } from '../src/chats.mjs';
import { ASK_NOTE, NEXT_NOTE, UI_PREVIEW_NOTE, recordFlow, renderEntries, sendMessage } from '../src/orchestrator.mjs';
import { initAcm } from '../src/profiles.mjs';

import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
const cfg = initAcm({ log: silent });

test('thinking, tool steps and questions are saved with the reply, in order; other agents only get the text', async () => {
  const chat = createChat(cfg, { cwd: 'D:\\work\\app', title: 'flow' });
  let prompt = '';
  const runTurn = async ({ onEvent, prompt: p }) => {
    prompt = p;
    onEvent({ type: 'thinking', text: 'Cần đọc file trước.' });
    onEvent({ type: 'tool', name: 'Read', detail: 'src/a.js' });
    onEvent({ type: 'tool', name: 'Bash', detail: 'npm test' });
    onEvent({ type: 'text', text: 'Xong phần đọc.' });
    onEvent({ type: 'ask', questions: [{ question: 'Sửa luôn không?', options: [{ label: 'Sửa' }, { label: 'Để sau' }] }] });
    return { ok: true, text: 'Xong phần đọc.', vendorSessionId: 's1' };
  };
  const r = await sendMessage(cfg, loadChat(cfg, chat.id), 'đọc file a', { runTurn });
  assert.ok(r.ok);
  assert.ok(prompt.includes(ASK_NOTE), 'agents are told how to ask for a decision');
  assert.ok(prompt.includes(NEXT_NOTE), 'agents are told how to suggest your next message');
  assert.ok(prompt.includes(UI_PREVIEW_NOTE));

  const a = readChatTranscript(cfg, chat.id).at(-1);
  assert.equal(a.role, 'assistant');
  assert.deepEqual(a.flow.map((f) => f.k), ['think', 'tool', 'tool', 'text', 'ask']);
  assert.equal(a.flow[1].detail, 'src/a.js');
  assert.equal(typeof a.ms, 'number');
  assert.equal(readChatTranscript(cfg, chat.id).at(-2).text, 'đọc file a', 'the note is not saved as your message');
  assert.doesNotMatch(renderEntries([a], 10_000).text, /npm test|Cần đọc/);
});

test('chat name is set when the turn starts and reads cleanly', async () => {
  const { titleFrom } = await import('../src/orchestrator.mjs');
  assert.equal(titleFrom('<pasted_content id="a"> curl --url https://x.vn/a\n b</pasted_content>'), 'curl --url https://x.vn/a');
  assert.equal(titleFrom('đọc D:\\my_project\\Game_learning rồi sửa'), 'đọc D:\\my_project\\Game_learning rồi sửa');
  assert.ok(titleFrom('a '.repeat(80)).endsWith('…'));
  const chat = createChat(cfg, { cwd: 'D:\\work\\app' });
  let seen = null;
  await sendMessage(cfg, loadChat(cfg, chat.id), 'Sửa lỗi đăng nhập', { runTurn: async () => { seen = loadChat(cfg, chat.id).title; return { ok: true, text: 'ok', vendorSessionId: 's2' }; } });
  assert.equal(seen, 'Sửa lỗi đăng nhập', 'named before the agent answers');
});

test('the native session of a running first turn belongs to the chat at once, not to a second chat', async () => {
  const { chatForSession } = await import('../src/projects.mjs');
  const chat = createChat(cfg, { cwd: 'D:\work\live' });
  const sid = '3d33717b-0000-4000-8000-000000000001';
  let during = null;
  await sendMessage(cfg, loadChat(cfg, chat.id), 'test web', { runTurn: async ({ onEvent }) => {
    onEvent({ type: 'session', id: sid });
    during = chatForSession(cfg, sid)?.id ?? null; // what the list / import sees mid-turn
    return { ok: true, text: 'ok', vendorSessionId: sid };
  } });
  assert.equal(during, chat.id);
  const after = loadChat(cfg, chat.id);
  assert.equal(after.vendors.claude?.id ?? after.vendors.codex?.id, sid);
  assert.equal(chatForSession(cfg, sid).id, chat.id);
});

test('a session written by a failed or stopped turn still belongs to its chat', async () => {
  const { chatForSession } = await import('../src/projects.mjs');
  const chat = createChat(cfg, { cwd: 'D:\work\live2' });
  const sid = '3d33717b-0000-4000-8000-000000000002';
  await sendMessage(cfg, loadChat(cfg, chat.id), 'dừng giữa chừng', { runTurn: async ({ onEvent }) => {
    onEvent({ type: 'session', id: sid });
    return { ok: false, text: '', vendorSessionId: sid, error: { kind: 'aborted', message: 'Đã dừng' } };
  } });
  assert.deepEqual(loadChat(cfg, chat.id).ownSessions, [sid]);
  assert.equal(chatForSession(cfg, sid).id, chat.id);
});

test("a chat that only copies another chat's own session goes to the trash; one you chatted in stays", async () => {
  const { dropDuplicateChats } = await import('../src/projects.mjs');
  const sid = '3d33717b-0000-4000-8000-000000000003';
  const owner = createChat(cfg, { cwd: 'D:\work\dup' });
  owner.createdAt = '2026-01-01T00:00:00.000Z';
  owner.vendors = { claude: { id: sid, synced: 2 } };
  saveChat(cfg, owner);
  const mk = (extra) => {
    const c = createChat(cfg, { cwd: 'D:\work\dup' });
    c.createdAt = '2026-01-01T00:01:00.000Z';
    c.imported = { provider: 'claude', id: sid, count: 1 };
    c.vendors = { claude: { id: sid, synced: 1 } };
    saveChat(cfg, c);
    appendChatTranscript(cfg, c.id, [{ ts: 'x', role: 'user', text: 'hi', imported: true }, { ts: 'y', role: 'assistant', text: 'ok', external: true }, ...extra]);
    return c.id;
  };
  const copy = mk([]);
  const mine = mk([{ ts: 'z', role: 'user', text: 'của tôi' }]);
  assert.deepEqual(dropDuplicateChats(cfg), [copy]);
  assert.throws(() => loadChat(cfg, copy));
  assert.equal(loadChat(cfg, mine).id, mine);
  assert.equal(loadChat(cfg, owner.id).id, owner.id);
});

test('acm notes sent to the agent are not read back as your words', async () => {
  const { parseClaudeLine, parseCodexLine } = await import('../src/history/parse.mjs');
  const sent = `tạo file excel danh sách tính năng\n\n${ASK_NOTE}\n\n${NEXT_NOTE}\n\n${UI_PREVIEW_NOTE}`;
  const c = parseClaudeLine(JSON.stringify({ type: 'user', message: { role: 'user', content: sent }, timestamp: 't' }));
  assert.equal(c.text, 'tạo file excel danh sách tính năng');
  const x = parseCodexLine(JSON.stringify({ type: 'response_item', timestamp: 't', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: sent }] } }));
  assert.equal(x.text, 'tạo file excel danh sách tính năng');
});

test('approval answers are saved in the turn steps', () => {
  const f = recordFlow();
  f.add({ type: 'tool', name: 'Bash', detail: 'python x.py' });
  f.add({ type: 'approval', tool: 'Bash', detail: 'python x.py', allow: true, always: true });
  f.add({ type: 'approval', tool: 'Bash', detail: 'rm -rf out', allow: false, note: 'Hết thời gian chờ duyệt (30 phút).' });
  f.add({ type: 'approval', tool: 'mcp__acm_browser__click', detail: '{}', allow: true, auto: true });
  const { flow } = f.entry(10);
  assert.deepEqual(flow.slice(1), [
    { k: 'approval', tool: 'Bash', detail: 'python x.py', allow: true, always: true },
    { k: 'approval', tool: 'Bash', detail: 'rm -rf out', allow: false, note: 'Hết thời gian chờ duyệt (30 phút).' },
    { k: 'approval', tool: 'mcp__acm_browser__click', detail: '{}', allow: true, auto: true },
  ]);
});

test('answers picked on a question card are saved with your message', async () => {
  const chat = createChat(cfg, { cwd: process.cwd() });
  const answers = [{ picks: ['Vàng'] }, { picks: [], other: 'docx' }];
  await sendMessage(cfg, loadChat(cfg, chat.id), 'Màu: Vàng\nĐịnh dạng: docx', { answers, runTurn: async () => ({ ok: true, text: 'ok', vendorSessionId: 's3' }) });
  const [user] = readChatTranscript(cfg, chat.id);
  assert.deepEqual(user.answers, answers);
  assert.equal(user.text, 'Màu: Vàng\nĐịnh dạng: docx');
});

test('your own browser steps: one history entry, no typed text, agent told next turn', async () => {
  const { createBrowserLog, cleanUrl } = await import('../src/browser-log.mjs');
  const { buildPrompt } = await import('../src/orchestrator.mjs');
  assert.equal(cleanUrl('https://bank.vn/login?token=abc#x'), 'https://bank.vn/login');
  const chat = createChat(cfg, { cwd: process.cwd() });
  const log = createBrowserLog(() => cfg);
  log.add(chat.id, 'Edge', { a: 'navigate', url: 'https://example.com/' });
  log.add(chat.id, 'Edge', { a: 'type', n: 5 });
  log.add(chat.id, 'Edge', { a: 'type', n: 3 });
  log.add(chat.id, 'Edge', { a: 'key', key: 'Enter' });
  log.flush(chat.id);
  const [e] = readChatTranscript(cfg, chat.id);
  assert.equal(e.role, 'browser');
  assert.deepEqual(e.steps.map((s) => s.a), ['navigate', 'type', 'key']);
  assert.equal(e.steps[1].n, 8);
  assert.equal(e.text, 'Người dùng tự thao tác trình duyệt Edge: mở https://example.com/; gõ 8 ký tự; nhấn Enter.');
  const c = loadChat(cfg, chat.id);
  c.vendors.claude = { id: 's', synced: 0 };
  const p = buildPrompt(cfg, c, readChatTranscript(cfg, chat.id), 'claude', 'tiếp tục');
  assert.match(p, /người dùng đã tự thao tác trong trình duyệt/);
  assert.match(p, /gõ 8 ký tự/);
});

test('what you change in the app during a turn is not undone when the turn ends', async () => {
  const chat = createChat(cfg, { cwd: process.cwd() });
  await sendMessage(cfg, loadChat(cfg, chat.id), 'xin chào', { runTurn: async () => {
    const live = loadChat(cfg, chat.id); // "always allow" clicked while the agent works
    live.allowRules = ['mcp:acm_browser'];
    live.overrides.permission = 'ask';
    saveChat(cfg, live);
    return { ok: true, text: 'ok', vendorSessionId: 's9' };
  } });
  const after = loadChat(cfg, chat.id);
  assert.deepEqual(after.allowRules, ['mcp:acm_browser']);
  assert.equal(after.overrides.permission, 'ask');
  assert.equal(after.vendors.claude.id, 's9');
});
