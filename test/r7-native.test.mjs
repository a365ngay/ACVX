/* Review 7, F73: messages written in a session outside ACVX arrive in every chat linked to it, each once. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { zstdCompressSync } from 'node:zlib';

import { makeSandbox, silent } from './helpers.mjs';
import { createChat, listChats, loadChat, readChatTranscript, saveChat } from '../src/chats.mjs';
import { transcriptStamp } from '../src/history/parse.mjs';
import { syncChatFromNative, syncLinkedChats } from '../src/native-sync.mjs';
import { initAcm } from '../src/profiles.mjs';
import { indexAll } from '../src/history/indexer.mjs';
import { importSession, locateTranscript, openHubIndex } from '../src/sessions.mjs';

makeSandbox();
const cfg = initAcm({ log: silent });
const CLAUDE = '11111111-2222-3333-4444-555555555555';
const CODEX = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const said = (text, role = 'user') => `${JSON.stringify({ type: role, message: { role, content: role === 'user' ? text : [{ type: 'text', text }] } })}\n`;
const codexSaid = (text) => `${JSON.stringify({ timestamp: '2026-12-02T04:00:00Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } })}\n`;
const texts = (id) => readChatTranscript(cfg, id).map((e) => e.text);
const times = (id, text) => texts(id).filter((t) => t === text).length;
const file = locateTranscript(cfg, CLAUDE).file;
const start = `${readFileSync(file, 'utf8')}\n`;
writeFileSync(file, start);
const db = openHubIndex(cfg); await indexAll(db, cfg.hub); db.close(); // a round finds the file of a session there
/** A chat that goes on with that session: linked by its agent, not imported. */
function linked(id, provider = 'claude') {
  const chat = createChat(cfg, { cwd: cfg.hub });
  chat.vendors[provider] = { id, synced: 0 };
  saveChat(cfg, chat);
  return chat.id;
}

test('two chats linked to one session both get what is written there, once, however often they are asked', async () => {
  const { chat } = await importSession(cfg, CLAUDE);
  const other = linked(CLAUDE);
  await syncLinkedChats(cfg);
  appendFileSync(file, said('cho cả hai'));
  await syncLinkedChats(cfg);
  assert.deepEqual([times(chat.id, 'cho cả hai'), times(other, 'cho cả hai')], [1, 1]);
  appendFileSync(file, said('cùng lúc'));
  await Promise.all([syncLinkedChats(cfg, { sessionIds: [CLAUDE] }), syncLinkedChats(cfg), syncChatFromNative(cfg, loadChat(cfg, chat.id)), syncLinkedChats(cfg)]);
  await syncLinkedChats(cfg);
  assert.deepEqual([times(chat.id, 'cùng lúc'), times(other, 'cùng lúc')], [1, 1]);
});

test('another file put in its place, with its size and time, is another one', async () => {
  const id = linked(CLAUDE);
  await syncLinkedChats(cfg);
  const text = readFileSync(file, 'utf8'); const line = said('thay tệp');
  writeFileSync(file, text + ' '.repeat(line.length - 1) + '\n'); utimesSync(file, 1_700_000_000, 1_700_000_000);
  await syncLinkedChats(cfg);
  const before = transcriptStamp('claude', file);
  writeFileSync(`${file}.new`, text + line); utimesSync(`${file}.new`, 1_700_000_000, 1_700_000_000);
  renameSync(`${file}.new`, file);
  assert.equal(transcriptStamp('claude', file).at, before.at);
  await syncLinkedChats(cfg);
  assert.equal(times(id, 'thay tệp'), 1);
});

test('a turn that began while the session was read keeps its chat, and nothing is copied into it', async () => {
  const id = linked(CLAUDE);
  await syncLinkedChats(cfg);
  appendFileSync(file, said('trong lúc đọc'));
  const going = syncChatFromNative(cfg, loadChat(cfg, id));
  const chat = loadChat(cfg, id); chat.turnAt = Date.now(); chat.title = 'đang chạy'; saveChat(cfg, chat);
  assert.equal(await going, 0);
  assert.equal(loadChat(cfg, id).title, 'đang chạy'); assert.ok(loadChat(cfg, id).turnAt);
  assert.equal(times(id, 'trong lúc đọc'), 0);
  delete chat.turnAt; saveChat(cfg, chat);
  await syncLinkedChats(cfg);
  assert.equal(times(id, 'trong lúc đọc'), 1, 'after it, once');
});

test('a session whose beginning was changed: said in the chat, not gone on with in silence; later messages come again', async () => {
  const id = linked(CLAUDE);
  await syncLinkedChats(cfg);
  const had = texts(id).length;
  const text = readFileSync(file, 'utf8');
  writeFileSync(file, text.replace('Sửa lỗi đăng nhập trang quản trị', 'Một câu hoàn toàn khác hẳn') + said('không rõ chỗ'));
  await syncLinkedChats(cfg);
  assert.equal(times(id, 'không rõ chỗ'), 0);
  assert.equal(texts(id).length, had + 1);
  assert.match(texts(id).at(-1), /Phiên gốc \(Claude Code\) đã bị thay đổi/);
  await syncLinkedChats(cfg);
  assert.equal(texts(id).length, had + 1, 'said once');
  appendFileSync(file, said('sau đó'));
  await syncLinkedChats(cfg);
  assert.deepEqual([times(id, 'sau đó'), texts(id).length], [1, had + 2]);
  writeFileSync(file, start);
});

test('a packed Codex session (.zst) is followed as before', async () => {
  const id = linked(CODEX, 'codex');
  await syncLinkedChats(cfg);
  const at = locateTranscript(cfg, CODEX).file;
  const text = `${readFileSync(at, 'utf8').trimEnd()}\n${codexSaid('đã nén')}`;
  writeFileSync(`${at}.zst`, zstdCompressSync(Buffer.from(text)));
  rmSync(at);
  await syncLinkedChats(cfg, { sessionIds: [CODEX] });
  await syncLinkedChats(cfg);
  assert.equal(times(id, 'đã nén'), 1);
});

test('a round over chats with nothing new writes none of them', async () => {
  await syncLinkedChats(cfg);
  const at = () => listChats(cfg).map((c) => [c.id, c.updatedAt]);
  const before = at();
  await syncLinkedChats(cfg); await syncLinkedChats(cfg, { sessionIds: [CLAUDE] });
  assert.deepEqual(at(), before);
});
