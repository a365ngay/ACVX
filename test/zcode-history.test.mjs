import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import { loadChat, readChatTranscript } from '../src/chats.mjs';
import { findSession, indexAll, recentSessions, searchMessages } from '../src/history/indexer.mjs';
import { readTranscript, sessionIdFromFile } from '../src/history/parse.mjs';
import { watchTranscripts } from '../src/history/watch.mjs';
import { readZcodeSession, zcodeDbPath, zcodeRef } from '../src/history/zcode.mjs';
import { syncLinkedChats } from '../src/native-sync.mjs';
import { initAcm } from '../src/profiles.mjs';
import { importSession, openHubIndex } from '../src/sessions.mjs';

import { keepWriting, makeSandbox, silent } from './helpers.mjs';

makeSandbox();
const cfg = initAcm({ log: silent });
const DB = zcodeDbPath();

// The slice of ZCode's real layout acm reads (plus a column it does not).
function makeZcode(path = DB) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE session (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT, title TEXT, time_created INTEGER, time_updated INTEGER, slug TEXT);
    CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT, sequence INTEGER);
    CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT, session_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT, sequence INTEGER);`);
  return db;
}

let n = 0;
const T0 = Date.parse('2026-12-10T02:00:00Z');
const USER = { origin: 'real_user', kind: 'user_prompt', transcriptVisibility: 'visible' };
const ANSWER = { origin: 'agent_runtime', kind: 'assistant_response', transcriptVisibility: 'visible' };
const REMINDER = { origin: 'agent_runtime', kind: 'system_reminder', transcriptVisibility: 'hidden' };

function addSession(db, id, { parent = null, dir = 'D:\\work\\game', title = null } = {}) {
  db.prepare('INSERT INTO session (id, parent_id, directory, title, time_created, time_updated) VALUES (?, ?, ?, ?, ?, ?)').run(id, parent, dir, title, T0, T0);
}

/** One message with its parts: [type, text, extra?]. Returns the message id. */
function addMessage(db, sid, role, parts, { semantics, done = true, extra = {} } = {}) {
  n += 1;
  const at = T0 + n * 1000;
  const mid = `msg_${n}`;
  const data = { role, time: { created: at, ...(role === 'assistant' && done ? { completed: at + 500 } : {}) }, semantics, ...extra };
  db.prepare('INSERT INTO message (id, session_id, time_created, time_updated, data, sequence) VALUES (?, ?, ?, ?, ?, ?)').run(mid, sid, at, at, JSON.stringify(data), n);
  parts.forEach(([type, text, more], i) => {
    db.prepare('INSERT INTO part (id, message_id, session_id, time_created, time_updated, data, sequence) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(`prt_${n}_${i}`, mid, sid, at + i, at + i, JSON.stringify({ type, text, ...more }), i);
  });
  db.prepare('UPDATE session SET time_updated = ? WHERE id = ?').run(at, sid);
  return mid;
}

const zdb = makeZcode();
addSession(zdb, 'sess_a', { title: 'Sửa giao diện game' });
addMessage(zdb, 'sess_a', 'user', [['text', 'Kiểm tra giao diện màn chơi']], { semantics: USER });
addMessage(zdb, 'sess_a', 'user', [['text', '<total_tokens>100 tokens left</total_tokens>', { synthetic: true }]], { semantics: REMINDER, extra: { synthetic: true, visibility: 'model-only' } });
addMessage(zdb, 'sess_a', 'assistant', [['reasoning', 'nghĩ…'], ['text', 'Đã xem màn chơi.'], ['tool', ''], ['text', 'Nút Bắt đầu bị lệch.']], { semantics: ANSWER });
addSession(zdb, 'sess_sub', { parent: 'sess_a' }); // a subagent: not a chat of its own
addMessage(zdb, 'sess_sub', 'user', [['text', 'subagent task']], { semantics: USER });

test('a ZCode chat reads as your prompts and its answers, without reminders, reasoning or tools', () => {
  const t = readZcodeSession(zcodeRef(DB, 'sess_a'));
  assert.equal(t.title, 'Sửa giao diện game');
  assert.equal(t.cwd, 'D:\\work\\game');
  assert.deepEqual(t.messages.map((m) => [m.role, m.text]), [
    ['user', 'Kiểm tra giao diện màn chơi'],
    ['assistant', 'Đã xem màn chơi.\n\nNút Bắt đầu bị lệch.'],
  ]);
  assert.equal(sessionIdFromFile('zcode', zcodeRef(DB, 'sess_a')), 'sess_a');
});

test('an answer ZCode is still writing is left out until it completes', () => {
  addSession(zdb, 'sess_live');
  addMessage(zdb, 'sess_live', 'user', [['text', 'Viết test']], { semantics: USER });
  const mid = addMessage(zdb, 'sess_live', 'assistant', [['text', 'Đang vi']], { semantics: ANSWER, done: false });
  assert.equal(readZcodeSession(zcodeRef(DB, 'sess_live')).messages.length, 1);
  zdb.prepare("UPDATE message SET data = json_set(data, '$.time.completed', 1) WHERE id = ?").run(mid);
  assert.equal(readZcodeSession(zcodeRef(DB, 'sess_live')).messages.at(-1).text, 'Đang vi');
  assert.equal(readZcodeSession(zcodeRef(DB, 'sess_live')).title, 'Viết test'); // no ZCode title: the first prompt
});

test('ZCode chats are indexed, searchable, re-read only when changed and dropped when deleted', async () => {
  const db = openHubIndex(cfg);
  try {
    // without the ZCode database named, nothing of ZCode is read (tests, other callers)
    await indexAll(db, cfg.hub);
    assert.equal(recentSessions(db, { provider: 'zcode' }).length, 0);

    const first = await indexAll(db, cfg.hub, { zcodeDb: DB });
    assert.equal(first.failed, 0);
    const rows = recentSessions(db, { provider: 'zcode' });
    assert.deepEqual(rows.map((r) => r.id).sort(), ['sess_a', 'sess_live']); // no subagent session
    assert.equal(searchMessages(db, 'nut bat dau')[0]?.id, 'sess_a'); // accents folded
    assert.equal(findSession(db, 'sess_a').provider, 'zcode');

    const again = await indexAll(db, cfg.hub, { zcodeDb: DB, files: [{ provider: 'zcode', file: DB }] });
    assert.equal(again.indexed, 0);

    addMessage(zdb, 'sess_a', 'user', [['text', 'Thêm hiệu ứng pháo hoa']], { semantics: USER });
    const changed = await indexAll(db, cfg.hub, { zcodeDb: DB, files: [{ provider: 'zcode', file: DB }] });
    assert.equal(changed.indexed, 1);
    assert.equal(searchMessages(db, 'phao hoa')[0]?.id, 'sess_a');

    zdb.prepare("DELETE FROM session WHERE id = 'sess_live'").run();
    await indexAll(db, cfg.hub, { zcodeDb: DB });
    assert.deepEqual(recentSessions(db, { provider: 'zcode' }).map((r) => r.id), ['sess_a']);
  } finally {
    db.close();
  }
});

test('a ZCode database in an unknown layout is skipped, not misread', async () => {
  const other = DB.replace('db.sqlite', 'other.sqlite');
  const bad = new DatabaseSync(other);
  bad.exec('CREATE TABLE session (id TEXT PRIMARY KEY, name TEXT)');
  bad.close();
  const db = openHubIndex(cfg);
  try {
    const stats = await indexAll(db, cfg.hub, { zcodeDb: other, provider: 'zcode' });
    assert.equal(stats.failed, 1);
    assert.equal(stats.indexed, 0);
  } finally {
    db.close();
  }
});

test('a ZCode chat opened in acm keeps receiving what you write in ZCode', async () => {
  const { chat, provider } = await importSession(cfg, 'sess_a');
  assert.equal(provider, 'zcode');
  assert.equal(loadChat(cfg, chat.id).vendors.zcode, undefined); // not an agent acm runs
  const before = readChatTranscript(cfg, chat.id).length;
  assert.equal(before, (await readTranscript('zcode', zcodeRef(DB, 'sess_a'))).messages.length);

  addMessage(zdb, 'sess_a', 'user', [['text', 'Đổi màu nút']], { semantics: USER });
  addMessage(zdb, 'sess_a', 'assistant', [['text', 'Đã đổi sang đỏ.']], { semantics: ANSWER });
  const r = await syncLinkedChats(cfg, { sessionIds: ['sess_a'] });
  assert.deepEqual(r, [{ chat: chat.id, added: 2 }]);
  const tr = readChatTranscript(cfg, chat.id);
  assert.equal(tr.at(-1).text, 'Đã đổi sang đỏ.');
  assert.equal(tr.at(-1).provider, 'zcode');
  assert.ok(tr.at(-1).external);
  assert.deepEqual(await syncLinkedChats(cfg, { sessionIds: ['sess_a'] }), []); // no duplicates
});

test('a write to the ZCode database is reported to the live index as a ZCode batch', async () => {
  let w, stop;
  const batch = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no ZCode batch')), 8000);
    w = watchTranscripts(cfg.hub, (files) => {
      if (files.some((f) => f.provider === 'zcode')) { clearTimeout(timer); resolve(files); }
    }, { debounceMs: 50, maxWaitMs: 200, zcodeDb: DB });
    stop = keepWriting(() => addMessage(zdb, 'sess_a', 'user', [['text', 'ping']], { semantics: USER }));
  }).finally(() => { stop?.(); w?.close(); });
  assert.deepEqual(batch.filter((f) => f.provider === 'zcode'), [{ provider: 'zcode', file: DB }]);
});
