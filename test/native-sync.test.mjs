import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import { createChat, loadChat, readChatTranscript, saveChat } from '../src/chats.mjs';
import { activeNativeChats, EXTERNAL_ACTIVE_MS, nativeActivity, syncChatFromNative, syncLinkedChats } from '../src/native-sync.mjs';
import { sendMessage } from '../src/orchestrator.mjs';
import { initAcm } from '../src/profiles.mjs';
import { importSession, openHubIndex } from '../src/sessions.mjs';

import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
const cfg = initAcm({ log: silent });
const SID = '11111111-2222-3333-4444-555555555555';

test('messages added to the native session outside acm are mirrored into the acm chat', async () => {
  const { chat } = await importSession(cfg, SID);
  const file = chat.imported.file;
  const n0 = readChatTranscript(cfg, chat.id).length;
  assert.equal(await syncChatFromNative(cfg, loadChat(cfg, chat.id)), 0); // nothing new yet
  appendFileSync(file, `\n${JSON.stringify({ type: 'user', timestamp: '2026-12-11T05:00:00Z', message: { role: 'user', content: 'Thêm nút xuất PDF' } })}\n`
    + `${JSON.stringify({ type: 'assistant', timestamp: '2026-12-11T05:00:05Z', message: { role: 'assistant', content: [{ type: 'text', text: 'Đã thêm nút.' }] } })}\n`);
  const r = await syncLinkedChats(cfg, { sessionIds: [SID] });
  assert.deepEqual(r, [{ chat: chat.id, added: 2 }]);
  const tr = readChatTranscript(cfg, chat.id);
  assert.equal(tr.length, n0 + 2);
  assert.equal(tr.at(-1).text, 'Đã thêm nút.');
  assert.ok(tr.at(-1).external);
  // the Claude agent already has them: not re-sent as "missed" turns
  assert.equal(loadChat(cfg, chat.id).vendors.claude.synced, n0 + 2);
  assert.equal(await syncChatFromNative(cfg, loadChat(cfg, chat.id)), 0); // no duplicates
  // the session was just written outside acm: the chat shows as running there, for a while
  assert.equal(nativeActivity(chat.id)?.provider, 'claude');
  assert.ok(activeNativeChats().includes(chat.id));
  assert.equal(nativeActivity(chat.id, Date.now() + EXTERNAL_ACTIVE_MS + 1000), null);
});

test('a turn acm itself ran in the native session is not copied back a second time', async () => {
  const { chat } = await importSession(cfg, SID);
  const file = chat.imported.file;
  const fakeTurn = async ({ prompt }) => {
    // the CLI writes the turn into the same native transcript
    appendFileSync(file, `${JSON.stringify({ type: 'user', message: { role: 'user', content: prompt } })}\n${JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'trả lời' }] } })}\n`);
    return { ok: true, text: 'trả lời', vendorSessionId: SID };
  };
  const before = readChatTranscript(cfg, chat.id).length;
  const res = await sendMessage(cfg, loadChat(cfg, chat.id), 'câu hỏi', { runTurn: fakeTurn });
  assert.ok(res.ok);
  assert.equal(readChatTranscript(cfg, chat.id).length, before + 2);
  await syncChatFromNative(cfg, loadChat(cfg, chat.id));
  assert.equal(readChatTranscript(cfg, chat.id).length, before + 2);
  assert.equal(loadChat(cfg, chat.id).turnAt, undefined);
});

test('a round over many linked chats opens the index once, and closes it', async () => {
  openHubIndex(cfg).close(); // it is there
  await syncLinkedChats(cfg); // the chats of the tests above share this session: what each still misses comes now, and is not counted
  for (let i = 0; i < 4; i += 1) {
    const chat = createChat(cfg, { cwd: 'D:\\work\\app' });
    chat.vendors.claude = { id: SID, synced: 0 }; // no file is known: it is looked up
    saveChat(cfg, chat);
  }
  const { exec, close } = DatabaseSync.prototype;
  let opened = 0;
  let closed = 0;
  DatabaseSync.prototype.exec = function (sql) { if (sql.includes('journal_mode = WAL')) opened += 1; return exec.call(this, sql); };
  DatabaseSync.prototype.close = function () { closed += 1; return close.call(this); };
  try {
    await syncLinkedChats(cfg);
  } finally {
    Object.assign(DatabaseSync.prototype, { exec, close });
  }
  assert.equal(opened, 1);
  assert.equal(closed, 1);
});
