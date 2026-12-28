// Codex packs its old sessions: x.jsonl becomes x.jsonl.zst. To ACVX it is the same session, and one that
// is nowhere does not make the 8-second round search the disk.
import assert from 'node:assert/strict';
import fs, { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { zstdCompressSync } from 'node:zlib';

import { createChat, saveChat } from '../src/chats.mjs';
import { findInSession } from '../src/delivery.mjs';
import { indexAll } from '../src/history/indexer.mjs';
import { readTranscript, transcriptExists } from '../src/history/parse.mjs';
import { syncChatFromNative, syncLinkedChats } from '../src/native-sync.mjs';
import { initAcm } from '../src/profiles.mjs';
import { importSession, locateTranscript, openHubIndex } from '../src/sessions.mjs';

import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
const cfg = initAcm({ log: silent });
const dir = join(cfg.hub, 'codex', 'sessions', '2026', '12', '01');
const MSG = '7a000000-0000-4000-8000-000000000001';
const line = (role, text) => JSON.stringify({ timestamp: '2026-12-01T01:00:00.000Z', type: 'response_item', payload: { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] } });
function session(id) {
  mkdirSync(dir, { recursive: true });
  const file = join(realpathSync(dir), `rollout-2026-12-01T08-00-00-${id}.jsonl`);
  writeFileSync(file, `${JSON.stringify({ timestamp: '2026-12-01T01:00:00.000Z', type: 'session_meta', payload: { id, cwd: 'D:\\work\\app' } })}\n${line('user', 'xin chào từ phiên nén')}\n${line('assistant', 'chào bạn')}\n${JSON.stringify({ type: 'event_msg', payload: { type: 'user_message', client_id: MSG } })}\n`);
  return file;
}
function pack(file) {
  const at = statSync(file);
  writeFileSync(`${file}.zst`, zstdCompressSync(readFileSync(file)));
  utimesSync(`${file}.zst`, at.atime, at.mtime);
  rmSync(file);
}
const run = async () => { const db = openHubIndex(cfg); try { return await indexAll(db, cfg.hub, { provider: 'codex' }); } finally { db.close(); } };
const ID = '01a20000-0000-7000-8000-000000000001';

test('a session Codex packed is still found and read', async () => {
  const file = session(ID);
  await run();
  const { chat } = await importSession(cfg, ID);
  const before = await readTranscript('codex', file);
  assert.equal(before.messages.length, 2);
  pack(file);
  assert.equal(existsSync(file), false);
  assert.ok(transcriptExists('codex', file));
  assert.deepEqual(await readTranscript('codex', file), before);
  assert.equal(await findInSession(file, MSG), 'accepted');
  assert.equal(locateTranscript(cfg, ID).file, file);
  assert.equal((await run()).indexed, 0);
  assert.equal(locateTranscript(cfg, ID).file, file, 'the index keeps it');
  assert.equal(await syncChatFromNative(cfg, chat), 0, 'and it brings no message again');
});

test('a packed session the index does not know is found by its id; a broken one is an error, not a crash', async () => {
  const other = '01a20000-0000-7000-8000-000000000002';
  const file = session(other);
  pack(file);
  assert.equal(locateTranscript(cfg, other).file, file);
  const bad = session('01a20000-0000-7000-8000-000000000003');
  rmSync(bad);
  writeFileSync(`${bad}.zst`, 'not packed at all');
  await assert.rejects(readTranscript('codex', bad));
});

test('the round over all chats does not search the disk for sessions that are gone', async () => {
  for (let i = 0; i < 3; i += 1) {
    const chat = createChat(cfg, { cwd: 'D:\\work\\app' });
    chat.vendors = { codex: { id: `01a20000-0000-7000-8000-0000000000f${i}`, synced: 0 } };
    saveChat(cfg, chat);
  }
  const real = fs.readdirSync;
  let looks = 0;
  fs.readdirSync = (p, ...a) => { if (/projects|sessions/.test(String(p))) looks += 1; return real(p, ...a); };
  syncBuiltinESMExports();
  try { await syncLinkedChats(cfg); } finally { fs.readdirSync = real; syncBuiltinESMExports(); }
  assert.equal(looks, 0);
});
