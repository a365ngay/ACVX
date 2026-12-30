/*
 * Review 8, R8-03: on a disk where a file cannot have a second name (exFAT, some network drives), what a program without the
 * history's lock writes between the last look and the rename would be gone with the old file. So nothing is cut there.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs, { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';

import { makeSandbox, silent } from './helpers.mjs';
import { appendChatTranscript, chatPaths, createChat, cutChatTranscript, loadChat, readChatTranscript, readRewound } from '../src/chats.mjs';
import { leftDir, settle } from '../src/history-journal.mjs';
import { initAcm } from '../src/profiles.mjs';
import { createAcmServer } from '../src/web/server.mjs';

const { root } = makeSandbox();
const cfg = initAcm({ log: silent });
const line = (role, text) => `${JSON.stringify({ role, text })}\n`;
const OLD = line('user', 'AAA') + line('assistant', 'one') + line('user', 'two') + line('assistant', 'end');
const real = { rename: fs.renameSync, link: fs.linkSync };
/** No second names here; `at`: what somebody without the lock does right before anything takes the history's place. */
function noLinks(file, code, at = () => {}) {
  const seen = { renames: 0 };
  fs.linkSync = () => { throw Object.assign(new Error(code), { code }); };
  fs.renameSync = (from, to) => { if (to === file) { seen.renames += 1; at(); } return real.rename(from, to); };
  syncBuiltinESMExports();
  return seen;
}
const asBefore = () => { fs.linkSync = real.link; fs.renameSync = real.rename; syncBuiltinESMExports(); };
function history() {
  const { id } = createChat(cfg, { cwd: root });
  const file = chatPaths(cfg, id).transcript;
  writeFileSync(file, OLD);
  return { id, file, left: () => { try { return readdirSync(leftDir(file)).filter((n) => n.startsWith(id)); } catch { return []; } } };
}
const texts = (id) => readChatTranscript(cfg, id).map((e) => e.text);

for (const code of ['ENOTSUP', 'EPERM', 'EXDEV']) {
  test(`no second name (${code}): nothing is cut, no file takes the history's place, and a branch is offered`, () => {
    const h = history();
    const seen = noLinks(h.file, code, () => appendFileSync(h.file, line('user', 'late')));
    try { assert.throws(() => cutChatTranscript(cfg, h.id, 2), (e) => e.status === 409 && e.offer === 'branch' && /rẽ nhánh/.test(e.message)); } finally { asBefore(); }
    assert.equal(seen.renames, 0, 'there is no moment in which something could be lost');
    assert.equal(readFileSync(h.file, 'utf8'), OLD);
    assert.deepEqual([readRewound(cfg, h.id), h.left()], [[], []], 'and nothing is counted as taken out');
  });
}

test('two write meanwhile, one with the lock and one without, by adding and by writing over with the same size: all of it stays, once, also after a restart', () => {
  const h = history(); const fresh = OLD.replace('AAA', 'BBB');
  noLinks(h.file, 'ENOTSUP');
  try {
    const time = fs.statSync(h.file);
    assert.throws(() => cutChatTranscript(cfg, h.id, 2, { check: () => { writeFileSync(h.file, fresh); utimesSync(h.file, time.atime, time.mtime); } }), { status: 409 });
    appendFileSync(h.file, line('user', 'without'));
    appendChatTranscript(cfg, h.id, [{ role: 'user', text: 'with' }]);
    assert.throws(() => cutChatTranscript(cfg, h.id, 4), { status: 409 });
    settle(h.file, { cutting: true }); settle(h.file, { cutting: true }); // as the next start does
  } finally { asBefore(); }
  assert.deepEqual(texts(h.id), ['BBB', 'one', 'two', 'end', 'without', 'with']);
  // moved to a disk that has them, it can be cut
  assert.equal(cutChatTranscript(cfg, h.id, 2).removed.length, 4);
  assert.deepEqual(texts(h.id), ['BBB', 'one']);
});

test('the page is told that a branch does it, no agent is called, and the branch has what came before', async (t) => {
  const got = [];
  const app = createAcmServer({ token: 't', ensure: async (_, b) => b, fetchImpl: async () => { throw new Error('offline'); }, runTurn: async (o) => { got.push(o.prompt); return { ok: true, text: 'xong' }; } });
  await new Promise((ok) => { app.server.listen(0, '127.0.0.1', ok); });
  t.after(async () => { asBefore(); await app.stopAll(200); app.server.closeAllConnections(); app.server.close(); });
  const cwd = join(root, 'dự án'); mkdirSync(cwd);
  const { id } = createChat(cfg, { cwd }); const { transcript } = chatPaths(cfg, id);
  const say = (role, text, n) => ({ role, text, ts: new Date(1_700_000_000_000 + n * 1000).toISOString() });
  appendChatTranscript(cfg, id, [say('user', 'một', 0), say('assistant', 'trả lời', 1), say('user', 'hai', 2), say('assistant', 'cuối', 3)]);
  const post = async (path, body) => { const r = await fetch(`http://127.0.0.1:${app.server.address().port}/api/chats/${id}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-acm-token': 't' }, body: JSON.stringify(body) }); return [r.status, await r.json()]; };
  const at = { at: 2, ts: say('', '', 2).ts };
  noLinks(transcript, 'ENOTSUP');
  const [status, said] = await post('send', { text: 'hai, sửa', rewind: at });
  assert.deepEqual([status, said.offer, got], [409, 'branch', []]);
  assert.equal(loadChat(cfg, id).pendingTurn, undefined);
  assert.deepEqual(texts(id), ['một', 'trả lời', 'hai', 'cuối']);
  const [ok, made] = await post('branch', at);
  assert.equal(ok, 200); assert.equal(made.message.text, 'hai');
  assert.deepEqual(texts(made.chat.id), ['một', 'trả lời']);
  assert.equal(existsSync(transcript), true);
});
