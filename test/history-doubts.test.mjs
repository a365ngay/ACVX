/*
 * Two things nobody can know for sure, and that ACVX therefore leaves to you: whether a message kept apart was in the
 * history already, and whether a Gemini turn that answered and then ended with an error is over.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { appendChatTranscript, chatDoubts, chatPaths, createChat, decideChatDoubt, loadChat, readChatTranscript } from '../src/chats.mjs';
import { loadConfig, saveConfig } from '../src/config.mjs';
import { sendMessage } from '../src/orchestrator.mjs';
import { addProfile, initAcm } from '../src/profiles.mjs';
import { runGeminiTurn } from '../src/runners.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
initAcm({ log: silent });
const cfg = loadConfig();
const LEFT = join(cfg.hub, 'chat-left');
const say = (text, role = 'user') => ({ ts: '2026-12-27T01:00:00.000Z', role, text });
const lines = (...all) => all.map((t) => `${JSON.stringify(say(t))}\n`).join('');
const texts = (id) => readChatTranscript(cfg, id).map((e) => e.text);
function kept(name, data, ...had) {
  const { id } = createChat(cfg, { cwd: mkdtempSync(join(tmpdir(), 'acm-doubt-')) });
  appendChatTranscript(cfg, id, had.map((t) => say(t)));
  mkdirSync(join(LEFT, 'doubt'), { recursive: true });
  writeFileSync(join(LEFT, 'doubt', `${id}.${name}`), data);
  return id;
}

test('what is kept apart is shown with what the chat has of it, and nothing goes in until you say so', () => {
  const id = kept('add-103-abcdef12', lines('một', 'hai') + '{"nửa', 'một');
  const [p] = chatDoubts(cfg, id);
  assert.deepEqual([p.messages.map((m) => [m.text, m.there]), p.broken], [[['một', true], ['hai', false]], 1]);
  assert.deepEqual(texts(id), ['một']);
  assert.throws(() => decideChatDoubt(cfg, id, p.name, { sha: 'khác', back: true }), (e) => e.status === 409);
  for (const name of ['../../config.json', `${id}.add-9-abcdef12`, 'ffffffff.add-103-abcdef12']) assert.throws(() => decideChatDoubt(cfg, id, name, { sha: p.sha, back: true }), (e) => e.status === 409);
  assert.deepEqual(texts(id), ['một']);
  decideChatDoubt(cfg, id, p.name, { sha: p.sha, back: true });
  assert.deepEqual([texts(id), chatDoubts(cfg, id)], [['một', 'một', 'hai'], []], 'at the end, once, also what the chat had');
  appendChatTranscript(cfg, id, [say('ba')]);
  assert.deepEqual(texts(id), ['một', 'một', 'hai', 'ba']);
  assert.throws(() => decideChatDoubt(cfg, id, p.name, { sha: p.sha, back: true }), (e) => e.status === 409, 'a second window');
});

test('of a history that was cut only what stands behind the cut goes in; put aside: kept, not asked about, not in the chat', () => {
  const seen = lines('cũ');
  const id = kept(`cut-${Buffer.byteLength(seen)}`, seen + lines('ữ mới'), 'cũ');
  const [p] = chatDoubts(cfg, id);
  assert.deepEqual(p.messages.map((m) => m.text), ['ữ mới']);
  decideChatDoubt(cfg, id, p.name, { sha: p.sha, back: true });
  assert.deepEqual(texts(id), ['cũ', 'ữ mới']);

  const other = kept('add-5-abcdef12', lines('bỏ'), 'đầu');
  const [q] = chatDoubts(cfg, other);
  decideChatDoubt(cfg, other, q.name, { sha: q.sha, back: false });
  assert.deepEqual([texts(other), chatDoubts(cfg, other)], [['đầu'], []]);
  const [aside] = readdirSync(join(LEFT, 'aside')).filter((n) => n.startsWith(other));
  assert.equal(readFileSync(join(LEFT, 'aside', aside), 'utf8'), lines('bỏ'));
});

test('no lock to be had: nothing is moved; ended right after the move: every message once', () => {
  const id = kept('add-1-abcdef12', lines('hai', 'ba'), 'một');
  const [p] = chatDoubts(cfg, id);
  const lock = join(cfg.hub, 'locks', `history-${id[0]}.lock`);
  rmSync(lock, { force: true }); mkdirSync(lock);
  try { assert.throws(() => decideChatDoubt(cfg, id, p.name, { sha: p.sha, back: true }), (e) => e.status === 409); } finally { rmSync(lock, { recursive: true }); }
  assert.equal(chatDoubts(cfg, id).length, 1);
  const url = (f) => JSON.stringify(new URL(`../src/${f}`, import.meta.url).href);
  const r = spawnSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module';
    const real = fs.renameSync; fs.renameSync = (a, b) => { real(a, b); if (String(a).includes('doubt')) { process.kill(process.pid, 'SIGKILL'); for (;;) ; } }; syncBuiltinESMExports();
    const { decideChatDoubt } = await import(${url('chats.mjs')}); const { loadConfig } = await import(${url('config.mjs')});
    decideChatDoubt(loadConfig(), ${JSON.stringify(id)}, ${JSON.stringify(p.name)}, { sha: ${JSON.stringify(p.sha)}, back: true }); process.stdout.write('whole');`], { encoding: 'utf8' });
  assert.equal(r.stdout, '', r.stderr);
  assert.deepEqual([texts(id), texts(id), chatDoubts(cfg, id)], [['một', 'hai', 'ba'], ['một', 'hai', 'ba'], []]);
});

test('no lock at all and two programs at once: every message is there once, those of each in their order', async () => {
  const { id } = createChat(cfg, { cwd: mkdtempSync(join(tmpdir(), 'acm-doubt-')) });
  appendChatTranscript(cfg, id, [say('đầu')]);
  const at = join(cfg.hub, 'locks');
  const locks = ['history', 'left', 'cut'].map((n) => join(at, `${n}-${id[0]}.lock`));
  for (const l of locks) { rmSync(l, { force: true }); mkdirSync(l, { recursive: true }); }
  const url = (f) => JSON.stringify(new URL(`../src/${f}`, import.meta.url).href);
  try {
    await Promise.all(['a', 'b'].map((who) => new Promise((ok, no) => {
      const p = spawn(process.execPath, ['--no-warnings', '--input-type=module', '-e', `const { appendChatTranscript } = await import(${url('chats.mjs')}); const { loadConfig } = await import(${url('config.mjs')});
        const cfg = loadConfig(); for (let i = 0; i < 15; i += 1) appendChatTranscript(cfg, ${JSON.stringify(id)}, [{ ts: '', role: 'user', text: ${JSON.stringify(who)} + i }]);`], { stdio: ['ignore', 'ignore', 'pipe'] });
      let err = ''; p.stderr.on('data', (d) => { err += d; });
      p.on('close', (code) => (code ? no(new Error(err)) : ok()));
    })));
  } finally { for (const l of locks) rmSync(l, { recursive: true }); }
  const all = texts(id);
  assert.equal(all.length, 31);
  for (const who of ['a', 'b']) assert.deepEqual(all.filter((t) => t.startsWith(who)), Array.from({ length: 15 }, (_, i) => who + i));
});

test('on the board and by this computer\'s page only', async (t) => {
  const id = kept('add-2-abcdef12', lines('x'), 'đầu');
  const app = createAcmServer({ token: 't', runTurn: async () => ({ ok: true, text: 'ok' }) });
  await new Promise((r) => { app.server.listen(0, '127.0.0.1', r); });
  t.after(async () => { await app.stopAll(); app.server.closeAllConnections(); app.server.close(); });
  const call = async (path, body, headers = { 'x-acm-token': 't' }) => { const r = await fetch(`http://127.0.0.1:${app.server.address().port}/api/${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) }); return [r.status, await r.json()]; };
  const row = async () => (await call('board'))[1].waiting.find((x) => x.kind === 'doubt' && x.chat === id);
  assert.equal((await row()).n, 1);
  assert.equal((await call(`chats/${id}/doubts`, null, { 'x-acm-approve-token': 't' }))[0], 401);
  const [, { parts: [p] }] = await call(`chats/${id}/doubts`);
  assert.equal((await call(`chats/${id}/doubts`, { name: p.name, sha: p.sha }))[0], 400);
  const both = await Promise.all([true, true].map((back) => call(`chats/${id}/doubts`, { name: p.name, sha: p.sha, back })));
  assert.deepEqual(both.map(([s]) => s).sort(), [200, 409]);
  assert.deepEqual(texts(id), ['đầu', 'x']);
  assert.equal(await row(), undefined);
});

test('Gemini answered, said that it was done, and ended with an error: said so, the reply is kept, and nobody runs it again', async () => {
  const root = mkdtempSync(join(tmpdir(), 'acm-gemini-'));
  const calls = join(root, 'calls');
  const script = join(root, 'fake.mjs');
  writeFileSync(script, `#!/usr/bin/env node
import { appendFileSync, readFileSync } from 'node:fs';
const prompt = readFileSync(0, 'utf8'); appendFileSync(${JSON.stringify(calls)}, '.');
const emit = (o) => console.log(JSON.stringify(o));
emit({ type: 'init', session_id: process.argv.at(-1) });
if (!prompt.includes('im lặng')) emit({ type: 'message', role: 'assistant', content: 'Đã sửa xong.' });
if (!prompt.includes('giữa chừng')) emit({ type: 'result', status: 'success', stats: {} });
console.error('Quota exceeded for quota metric. session not found'); process.exitCode = 41;
`, { mode: 0o755 });
  const bin = process.platform === 'win32' ? join(root, 'gemini.cmd') : script;
  if (bin !== script) writeFileSync(bin, '@ECHO off\r\n"%dp0%\\fake.mjs" %*\r\n');
  const c = loadConfig();
  c.providers.gemini = { ...c.providers.gemini, bin };
  for (const name of ['g1', 'g2']) addProfile(c, { name, kind: 'gemini', apiKey: 'demo-secret' }, { log: silent });
  const two = c.profiles;
  for (const p of Object.values(two)) p.enabled = p.provider === 'gemini';
  saveConfig(c);
  const run = (prompt) => runGeminiTurn({ cfg: c, profile: two.g1, settings: { extraArgs: [] }, cwd: root, prompt });
  const r = await run('sửa');
  assert.deepEqual([r.ok, r.text, r.error.kind], [false, 'Đã sửa xong.', 'unconfirmed']);
  assert.match(r.error.message, /Đã có phản hồi, chưa xác nhận kết thúc: gemini thoát với mã 41/);
  assert.equal((await run('giữa chừng')).error.kind, 'resume-missing', 'it never said that it was done: as before');
  const mute = await run('im lặng');
  assert.equal(mute.error.kind, 'unconfirmed', 'done without a word: its steps ran all the same');
  assert.match(mute.error.message, /^Không có phản hồi, nhưng có thể việc đã làm xong/);

  rmSync(calls);
  const { id } = createChat(c, { cwd: root });
  const out = await sendMessage(c, loadChat(c, id), 'sửa');
  assert.equal(out.error?.kind, 'unconfirmed', JSON.stringify(out));
  assert.equal(readFileSync(calls, 'utf8'), '.', 'one run, on one account');
  const last = readChatTranscript(c, id).at(-1);
  assert.deepEqual([last.text, last.cut], ['Đã sửa xong.', 'failed']);
  assert.match(last.error, /chưa xác nhận kết thúc/);
  assert.ok(existsSync(chatPaths(c, id).transcript));
});
