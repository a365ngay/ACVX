/*
 * The first time a project is recorded all of it is read and copied, which took over the two minutes git had for it
 * (some 11,000 files, a cold disk). As a turn does not begin without its snapshot, the first turn there was held back.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';

import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
const real = childProcess.spawn;
const verb = (args) => args.find((a, i) => i > 0 && !a.startsWith('-') && args[i - 1] !== '-c');
let hold = null; // { what, begun() }: that git does not end by itself
let last = null; // which git was started last: its time limit is set right after
childProcess.spawn = (cmd, args, more) => {
  if (cmd !== 'git') return real(cmd, args, more);
  last = verb(args);
  if (hold?.what !== last) return real(cmd, args, more);
  setImmediate(hold.begun);
  return real(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], more);
};
syncBuiltinESMExports();
const limits = [];
const timer = globalThis.setTimeout;
globalThis.setTimeout = Object.assign((fn, ms, ...x) => { if (x[0] === 'git chạy quá lâu') limits.push([last, ms]); return timer(fn, ms, ...x); }, timer);

const { changes, neverRecorded, repoFor, snapshot } = await import('../src/checkpoint.mjs');
const { createChat, loadChat, readChatTranscript } = await import('../src/chats.mjs');
const { loadConfig } = await import('../src/config.mjs');
const { initAcm } = await import('../src/profiles.mjs');
const { createAcmServer } = await import('../src/web/server.mjs');
initAcm({ log: silent });
const cfg = loadConfig();

const project = () => { const dir = mkdtempSync(join(root, 'lần đầu ')); writeFileSync(join(dir, 'a.txt'), 'một\n'); return dir; };
const held = (what) => { let begun; const at = new Promise((ok) => { begun = ok; }); hold = { what, begun }; return at; };
const soon = async (p, ms = 15_000) => { let t; try { return await Promise.race([p, new Promise((_, no) => { t = timer(() => no(new Error('it still waits')), ms); })]); } finally { clearTimeout(t); } };

test('the first snapshot of a project has half an hour, and so has a later one you can stop; any other two minutes', async () => {
  const dir = project();
  assert.equal(neverRecorded(cfg, dir), true);
  limits.length = 0;
  await snapshot(cfg, dir);
  const first = limits.find(([what]) => what === 'add')[1]; // for all of it: what was used until then is off
  assert.ok(first > 29 * 60_000 && first <= 30 * 60_000, String(first));
  assert.equal(neverRecorded(cfg, dir), false);
  writeFileSync(join(dir, 'a.txt'), 'hai\n'); limits.length = 0;
  await snapshot(cfg, dir);
  assert.equal(limits.find(([what]) => what === 'add')[1], 120_000);
  writeFileSync(join(dir, 'a.txt'), 'ba\n'); limits.length = 0;
  await snapshot(cfg, dir, 'x', { signal: new AbortController().signal });
  assert.ok(limits.length > 2 && limits.every(([, ms]) => ms > 29 * 60_000 && ms <= 30 * 60_000), JSON.stringify(limits));
});

test('a turn brought thousands of files: the next snapshot can be stopped, puts them in one pack, and says where they are when its time is up', async () => {
  const dir = project(); const pre = await snapshot(cfg, dir);
  mkdirSync(join(dir, 'tài liệu'));
  for (let i = 0; i < 1200; i += 1) writeFileSync(join(dir, 'tài liệu', `${i}.txt`), `tệp ${i}\n`);
  let begun = held('add');
  const late = snapshot(cfg, dir, 'x', { timeout: 4000, signal: new AbortController().signal });
  const refused = assert.rejects(late, { message: 'git chạy quá lâu: có 1200 tệp mới, nhiều nhất trong "tài liệu/". Nếu không cần hoàn tác ở đó, hãy thêm vào .gitignore' });
  await soon(begun); hold = null; await soon(refused);
  const ctl = new AbortController(); begun = held('add');
  const taken = snapshot(cfg, dir, 'x', { signal: ctl.signal });
  await soon(begun); hold = null; ctl.abort();
  await assert.rejects(soon(taken), { message: 'đã dừng' });
  const store = repoFor(cfg, dir);
  assert.deepEqual(readdirSync(store).filter((n) => /\.lock$/.test(n)), []);
  const loose = () => readdirSync(join(store, 'objects')).filter((n) => n.length === 2).reduce((n, d) => n + readdirSync(join(store, 'objects', d)).length, 0);
  const before = loose();
  const post = await snapshot(cfg, dir, 'x', { signal: new AbortController().signal });
  assert.ok(loose() - before < 50, `one pack, not a file each: ${loose() - before}`);
  assert.equal((await changes(cfg, dir, pre, post)).length, 1200);
});

test('Stop ends the first snapshot, nothing half made stays, and the next one is whole', async () => {
  const dir = project(); const ctl = new AbortController();
  const begun = held('add');
  const taken = snapshot(cfg, dir, 'x', { signal: ctl.signal });
  await soon(begun); hold = null; ctl.abort();
  await assert.rejects(soon(taken), /đã dừng/);
  assert.deepEqual(readdirSync(repoFor(cfg, dir)).filter((n) => /\.lock$|^index$/.test(n)), []);
  const pre = await snapshot(cfg, dir);
  writeFileSync(join(dir, 'a.txt'), 'hai\n');
  assert.deepEqual((await changes(cfg, dir, pre, await snapshot(cfg, dir))).map((f) => `${f.status} ${f.path}`), ['M a.txt']);
});

test('Stop in a second chat there: it does not wait for the first one\'s snapshot, which goes on', async () => {
  const dir = project(); const mine = new AbortController(); const other = new AbortController();
  const begun = held('add');
  const first = snapshot(cfg, dir, 'x', { signal: other.signal });
  await soon(begun);
  const second = snapshot(cfg, dir, 'y', { signal: mine.signal });
  mine.abort();
  await assert.rejects(soon(second, 3000), /đã dừng/);
  let over = false; first.catch(() => {}).then(() => { over = true; });
  await new Promise((ok) => timer(ok, 200)); assert.equal(over, false);
  hold = null; other.abort(); await assert.rejects(soon(first), /đã dừng/);
  await soon(snapshot(cfg, dir)); assert.equal(existsSync(join(repoFor(cfg, dir), 'index')), true);
});

test('a turn that waits for it says so, and Stop there calls no agent', async (t) => {
  const got = [];
  const app = createAcmServer({ token: 't', ensure: async (_, b) => b, fetchImpl: async () => { throw new Error('offline'); }, runTurn: async (o) => { got.push(o.prompt); return { ok: true, text: 'xong' }; } });
  await new Promise((ok) => { app.server.listen(0, '127.0.0.1', ok); });
  t.after(async () => { hold = null; await app.stopAll(200); app.server.closeAllConnections(); app.server.close(); });
  const { id } = createChat(cfg, { cwd: project() });
  const begun = held('add');
  const r = await fetch(`http://127.0.0.1:${app.server.address().port}/api/chats/${id}/send`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-acm-token': 't' }, body: JSON.stringify({ text: 'sửa tệp A' }) });
  assert.equal(r.status, 200);
  const reader = r.body.getReader(); const text = new TextDecoder(); let said = '';
  const read = async (until) => { while (!until.test(said)) { const { value, done } = await reader.read(); if (done) break; said += text.decode(value, { stream: true }); } assert.match(said, until); };
  await soon(begun);
  await soon(read(/Lần đầu ghi trạng thái của dự án này/));
  await fetch(`http://127.0.0.1:${app.server.address().port}/api/chats/${id}/abort`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-acm-token': 't' }, body: '{}' });
  const end = performance.now() + 15_000; while (app.status().turns && performance.now() < end) await new Promise((ok) => timer(ok, 50));
  assert.equal(app.status().turns, 0); assert.deepEqual(got, []);
  assert.equal(loadChat(cfg, id).pendingTurn, undefined);
  assert.equal(readChatTranscript(cfg, id).filter((e) => e.role === 'user').length, 1, 'what you wrote is still there');
});
