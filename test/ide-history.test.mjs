import assert from 'node:assert/strict';
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';

import { loadChat, readChatTranscript } from '../src/chats.mjs';
import { antigravityDirs, forgetAntigravityServers, messagesOfTrajectory } from '../src/history/antigravity.mjs';
import { cursorDbPath, cursorRef } from '../src/history/cursor.mjs';
import { findSession, indexAll, recentSessions, searchMessages } from '../src/history/indexer.mjs';
import { readTranscript, sessionIdFromFile, transcriptStamp } from '../src/history/parse.mjs';
import { externalConfig } from '../src/history/sources.mjs';
import { replayJsonl, vscodeUserDir } from '../src/history/vscode.mjs';
import { watchTranscripts } from '../src/history/watch.mjs';
import { syncLinkedChats } from '../src/native-sync.mjs';
import { initAcm } from '../src/profiles.mjs';
import { importSession, openHubIndex } from '../src/sessions.mjs';

import { keepWriting, makeSandbox, silent } from './helpers.mjs';

makeSandbox();
const cfg = initAcm({ log: silent });
const ext = externalConfig();

/* ---------------- Antigravity: a fake language server on loopback ---------------- */

const AG_DIR = antigravityDirs()[0]; // <sandbox>/dot-gemini-home/antigravity
const AG_ID = '3d652f74-da98-4896-8aa3-4ee7126d4dff';
const AG_PB = join(AG_DIR, 'conversations', `${AG_ID}.pb`);
const TOKEN = 'csrf-test-token';
const DONE = 'CORTEX_STEP_STATUS_DONE';
const step = (type, at, body, status = DONE) => ({ type: `CORTEX_STEP_TYPE_${type}`, status, metadata: { createdAt: at }, ...body });
let agSteps = [
  step('USER_INPUT', '2026-12-10T01:00:00Z', { userInput: { items: [{ text: 'tạo interval gọi getListNotification mỗi 30 giây' }] } }),
  step('EPHEMERAL_MESSAGE', '2026-12-10T01:00:01Z', { ephemeralMessage: { content: 'system reminder' } }),
  step('PLANNER_RESPONSE', '2026-12-10T01:00:02Z', { plannerResponse: { thinking: 'nghĩ…', toolCalls: [{}] } }), // tool call only
  step('VIEW_FILE', '2026-12-10T01:00:03Z', { viewFile: { content: 'file body' } }),
  step('NOTIFY_USER', '2026-12-10T01:00:04Z', { notifyUser: { notificationContent: 'Đã lập kế hoạch, mời bạn xem.' } }),
  step('PLANNER_RESPONSE', '2026-12-10T01:00:05Z', { plannerResponse: { response: 'Đã thêm polling 30 giây.' } }),
];
const calls = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const method = req.url.split('/').pop();
    calls.push(method);
    if (req.headers['x-codeium-csrf-token'] !== TOKEN) { res.writeHead(401); return res.end('{}'); }
    res.writeHead(200, { 'content-type': 'application/json' });
    if (method === 'GetAllCascadeTrajectories') return res.end('{}');
    const { cascadeId } = JSON.parse(body);
    if (method === 'GetCascadeTrajectory' && cascadeId === AG_ID) {
      return res.end(JSON.stringify({ trajectory: { cascadeId, steps: agSteps,
        metadata: { workspaces: [{ workspaceFolderAbsoluteUri: 'file:///d:/Code/LHP/quanlydaotao' }], createdAt: '2026-12-10T01:00:00Z' } } }));
    }
    res.writeHead(500);
    res.end('{"message":"trajectory not found"}');
  });
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
after(() => server.close());

mkdirSync(join(AG_DIR, 'conversations'), { recursive: true });
mkdirSync(join(AG_DIR, 'daemon'), { recursive: true });
writeFileSync(AG_PB, Buffer.from([0x11, 0xba, 0x92])); // encrypted: acm never reads the bytes
const daemon = join(AG_DIR, 'daemon', 'hub_1.json');
writeFileSync(daemon, JSON.stringify({ pid: process.pid, httpPort: server.address().port, csrfToken: TOKEN }));
{
  const db = new DatabaseSync(join(AG_DIR, 'conversation_summaries.db'));
  db.exec('CREATE TABLE conversation_summaries (conversation_id TEXT, title TEXT NOT NULL DEFAULT "", preview TEXT NOT NULL DEFAULT "")');
  db.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?)').run(AG_ID, '', 'Implement Notification Polling');
  db.close();
}

test('Antigravity: your messages and what the agent told you, read through its own server', async () => {
  forgetAntigravityServers();
  const t = await readTranscript('antigravity', AG_PB);
  assert.equal(t.id, AG_ID);
  assert.equal(t.title, 'Implement Notification Polling'); // the app's own summary title
  assert.equal(t.cwd, 'D:\\Code\\LHP\\quanlydaotao');
  assert.deepEqual(t.messages.map((m) => [m.role, m.text]), [
    ['user', 'tạo interval gọi getListNotification mỗi 30 giây'],
    ['assistant', 'Đã lập kế hoạch, mời bạn xem.'],
    ['assistant', 'Đã thêm polling 30 giây.'],
  ]);
  assert.equal(sessionIdFromFile('antigravity', AG_PB), AG_ID);
});

test('Antigravity: an answer still being written is left out', () => {
  const m = messagesOfTrajectory({ steps: [step('PLANNER_RESPONSE', null, { plannerResponse: { response: 'Đang vi' } }, 'CORTEX_STEP_STATUS_RUNNING')] });
  assert.deepEqual(m, []);
});

test('Antigravity closed: its chats wait (pending), they are not errors, and are read once it runs', async () => {
  const db = openHubIndex(cfg);
  try {
    forgetAntigravityServers();
    writeFileSync(daemon, JSON.stringify({ pid: 999999, httpPort: 1, csrfToken: TOKEN })); // stale: process gone
    const closed = await indexAll(db, cfg.hub, { external: { antigravity: [AG_DIR] } });
    assert.equal(closed.pending, 1);
    assert.equal(closed.failed, 0);
    assert.equal(recentSessions(db, { provider: 'antigravity' }).length, 0);

    forgetAntigravityServers();
    writeFileSync(daemon, JSON.stringify({ pid: process.pid, httpPort: server.address().port, csrfToken: TOKEN }));
    const open = await indexAll(db, cfg.hub, { external: { antigravity: [AG_DIR] } });
    assert.equal(open.indexed, 1);
    assert.equal(searchMessages(db, 'polling')[0]?.id, AG_ID);
    assert.equal(findSession(db, AG_ID).provider, 'antigravity');
  } finally {
    db.close();
  }
});

test('Antigravity: a chat opened in acm keeps receiving what you write in Antigravity', async () => {
  forgetAntigravityServers();
  const { chat } = await importSession(cfg, AG_ID);
  assert.equal(loadChat(cfg, chat.id).vendors.antigravity, undefined);
  agSteps = [...agSteps,
    step('USER_INPUT', '2026-12-10T02:00:00Z', { userInput: { items: [{ text: 'thêm nút tắt thông báo' }] } }),
    step('PLANNER_RESPONSE', '2026-12-10T02:00:05Z', { plannerResponse: { response: 'Đã thêm nút.' } })];
  writeFileSync(AG_PB, Buffer.from([0x11, 0xba, 0x92, 0x01])); // Antigravity rewrote the file
  const r = await syncLinkedChats(cfg, { sessionIds: [AG_ID] });
  assert.deepEqual(r, [{ chat: chat.id, added: 2 }]);
  assert.equal(readChatTranscript(cfg, chat.id).at(-1).text, 'Đã thêm nút.');
});

/* ---------------- VS Code chat ---------------- */

const VS = vscodeUserDir();
const VS_WS = join(VS, 'workspaceStorage', 'abc123');
mkdirSync(join(VS_WS, 'chatSessions'), { recursive: true });
writeFileSync(join(VS_WS, 'workspace.json'), JSON.stringify({ folder: 'file:///d%3A/Code/demo_google_drive' }));
const VS_JSONL = join(VS_WS, 'chatSessions', '904d5490-4cd6-41e2-ad49-bf880dfadb0f.jsonl');
const vsRequest = (text, answer, ts) => ({ requestId: `r${ts}`, timestamp: ts, message: { text },
  response: [{ kind: 'mcpServersStarting' }, { kind: 'thinking', value: 'hmm' }, { value: answer, supportHtml: false }] });
writeFileSync(VS_JSONL, [
  { kind: 0, v: { version: 3, creationDate: 1780728467904, sessionId: '904d5490-4cd6-41e2-ad49-bf880dfadb0f', requests: [] } },
  { kind: 1, k: ['customTitle'], v: 'Xin chào Copilot' },
  { kind: 2, k: ['requests'], v: [vsRequest('hello', 'Hello! How can I help?', 1780728470000)] },
].map((o) => JSON.stringify(o)).join('\n') + '\n');
writeFileSync(join(VS_WS, 'chatSessions', 'aaaa1111-0000-0000-0000-000000000000.json'), JSON.stringify({
  sessionId: 'aaaa1111-0000-0000-0000-000000000000', creationDate: 1780000000000,
  requests: [vsRequest('giải thích prisma migrate', 'Prisma migrate tạo file migration.', 1780000001000)],
}));

test('VS Code: .jsonl sessions are rebuilt from their log; only your question and the answer text are kept', async () => {
  const t = await readTranscript('vscode', VS_JSONL);
  assert.equal(t.title, 'Xin chào Copilot');
  assert.equal(t.cwd, 'D:\\Code\\demo_google_drive');
  assert.deepEqual(t.messages.map((m) => [m.role, m.text]), [['user', 'hello'], ['assistant', 'Hello! How can I help?']]);
  // set / append-from-index / delete operations
  const s = replayJsonl([{ kind: 0, v: { a: { b: 1 }, list: [1, 2, 3] } }, { kind: 2, k: ['list'], i: 1, v: [9] }, { kind: 3, k: ['a', 'b'] }, '{"kind":1,"k":["cut'].map((o) => (typeof o === 'string' ? o : JSON.stringify(o))).join('\n'));
  assert.deepEqual(s, { a: {}, list: [1, 9] });
});

/* ---------------- Cursor ---------------- */

const CU = ext.cursor;
const CU_DB = cursorDbPath(CU);
mkdirSync(join(CU, 'globalStorage'), { recursive: true });
const cu = new DatabaseSync(CU_DB);
cu.exec('PRAGMA journal_mode = WAL; CREATE TABLE cursorDiskKV (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB); CREATE TABLE ItemTable (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB);');
const put = (k, v) => cu.prepare('INSERT INTO cursorDiskKV VALUES (?, ?)').run(k, JSON.stringify(v));
// older layout: messages inline
put('composerData:c-inline', { composerId: 'c-inline', name: 'Sửa lỗi build', createdAt: 1780000000000, lastUpdatedAt: 1780000005000,
  conversation: [{ type: 1, text: 'build lỗi rồi', bubbleId: 'b1' }, { type: 2, text: '', bubbleId: 'b2' }, { type: 2, text: 'Đã sửa tsconfig.', bubbleId: 'b3' }] });
// newer layout: headers in the composer, one record per message
put('composerData:c-split', { composerId: 'c-split', createdAt: 1780100000000, lastUpdatedAt: 1780100009000,
  fullConversationHeadersOnly: [{ bubbleId: 'x1', type: 1 }, { bubbleId: 'x2', type: 2 }] });
put('bubbleId:c-split:x1', { type: 1, text: 'viết test cho api', createdAt: '2026-12-01T00:00:00Z' });
put('bubbleId:c-split:x2', { type: 2, text: 'Đã thêm 3 test.', createdAt: '2026-12-01T00:00:09Z' });
put('composerData:c-empty', { composerId: 'c-empty', createdAt: 1, fullConversationHeadersOnly: [] });
mkdirSync(join(CU, 'workspaceStorage', 'w1'), { recursive: true });
writeFileSync(join(CU, 'workspaceStorage', 'w1', 'workspace.json'), JSON.stringify({ folder: 'file:///d%3A/work/shop' }));
{
  const w = new DatabaseSync(join(CU, 'workspaceStorage', 'w1', 'state.vscdb'));
  w.exec('CREATE TABLE ItemTable (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB)');
  w.prepare('INSERT INTO ItemTable VALUES (?, ?)').run('composer.composerData', JSON.stringify({ allComposers: [{ composerId: 'c-split' }] }));
  w.close();
}

test('Cursor: chats in both layouts, with their folder; empty and tool-only messages left out', async () => {
  const a = await readTranscript('cursor', cursorRef(CU_DB, 'c-inline'));
  assert.equal(a.title, 'Sửa lỗi build');
  assert.deepEqual(a.messages.map((m) => [m.role, m.text]), [['user', 'build lỗi rồi'], ['assistant', 'Đã sửa tsconfig.']]);
  const b = await readTranscript('cursor', cursorRef(CU_DB, 'c-split'));
  assert.equal(b.cwd, 'D:\\work\\shop');
  assert.equal(b.title, 'viết test cho api');
  assert.deepEqual(b.messages.map((m) => m.text), ['viết test cho api', 'Đã thêm 3 test.']);
});

/* ---------------- all of them through the shared index ---------------- */

test('every source is indexed together, re-read only when changed, and Cursor chats keep in sync', async () => {
  forgetAntigravityServers();
  writeFileSync(daemon, JSON.stringify({ pid: process.pid, httpPort: server.address().port, csrfToken: TOKEN }));
  const db = openHubIndex(cfg);
  try {
    await indexAll(db, cfg.hub, { external: ext });
    const by = (p) => recentSessions(db, { provider: p, limit: 50 }).map((r) => r.id).sort();
    assert.deepEqual(by('vscode'), ['904d5490-4cd6-41e2-ad49-bf880dfadb0f', 'aaaa1111-0000-0000-0000-000000000000']);
    assert.deepEqual(by('cursor'), ['c-inline', 'c-split']); // c-empty has no messages
    assert.deepEqual(by('antigravity'), [AG_ID]);
    assert.equal(searchMessages(db, 'prisma migrate')[0]?.provider, 'vscode');
    const again = await indexAll(db, cfg.hub, { external: ext });
    assert.equal(again.indexed, 0);
  } finally {
    db.close();
  }

  const { chat } = await importSession(cfg, 'c-split');
  const before = transcriptStamp('cursor', cursorRef(CU_DB, 'c-split')).stamp;
  put('bubbleId:c-split:x3', { type: 1, text: 'chạy test đi', createdAt: '2026-12-01T00:01:00Z' });
  put('composerData:c-split', { composerId: 'c-split', createdAt: 1780100000000, lastUpdatedAt: 1780100099000,
    fullConversationHeadersOnly: [{ bubbleId: 'x1', type: 1 }, { bubbleId: 'x2', type: 2 }, { bubbleId: 'x3', type: 1 }] });
  assert.notEqual(transcriptStamp('cursor', cursorRef(CU_DB, 'c-split')).stamp, before);
  const r = await syncLinkedChats(cfg, { sessionIds: ['c-split'] });
  assert.deepEqual(r, [{ chat: chat.id, added: 1 }]);
  assert.equal(readChatTranscript(cfg, chat.id).at(-1).provider, 'cursor');
});

test('the live watcher reports Antigravity and VS Code chats by file and Cursor by its database', async () => {
  let w, stop;
  const seen = new Map();
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`reported only: ${[...seen.keys()]}`)), 8000);
    w = watchTranscripts(cfg.hub, (files) => {
      for (const f of files) seen.set(f.provider, f.file);
      if (seen.has('antigravity') && seen.has('vscode') && seen.has('cursor')) { clearTimeout(timer); resolve(); }
    }, { debounceMs: 50, maxWaitMs: 200, external: ext });
    stop = keepWriting(() => {
      const now = new Date();
      utimesSync(AG_PB, now, now);
      writeFileSync(AG_PB, Buffer.from([0x11, 0xba, 0x92, 0x02]));
      writeFileSync(VS_JSONL, `${JSON.stringify({ kind: 1, k: ['customTitle'], v: 'Đổi tên' })}\n`, { flag: 'a' });
      put('composerData:c-inline', { composerId: 'c-inline', name: 'Sửa lỗi build', lastUpdatedAt: Date.now(), conversation: [] });
    });
  }).finally(() => { stop?.(); w?.close(); });
  assert.equal(seen.get('antigravity'), AG_PB);
  assert.equal(seen.get('vscode'), VS_JSONL);
  assert.equal(seen.get('cursor'), CU_DB);
  assert.equal(sessionIdFromFile('cursor', CU_DB), null); // a whole-source marker, not one chat
});

after(() => cu.close());
