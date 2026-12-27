/*
 * Review 6, the other side of R6-01..04 (test/r6.test.mjs has the reviewer's own): a chat that cannot be saved is not taken
 * away, and is once it can; a turn is in the history whole or not at all, wherever a program died, and one that an older
 * ACVX left half written is asked about and never goes on by itself; a pack has all chats as they were at one moment, or
 * there is none. Real processes are ended at every step.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs, { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';

import { appendChatTranscript, chatPaths, createChat, deleteChat, isBeside, isUnsaved, keepChat, keepChatTranscript, listChats, listTrash, loadChat, readChatTranscript, restoreChat, saveChat, turnInHistory, writeUnsaved } from '../src/chats.mjs';
import { loadConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { packFile, packProject } from '../src/project-pack.mjs';
import { exportPack, importPack } from '../src/transfer.mjs';
import { readTarGz } from '../src/tar.mjs';
import { recoverInterrupted } from '../src/web/recover.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { makeSandbox, silent } from './helpers.mjs';

const { env, root } = makeSandbox();
initAcm({ log: silent });
const cfg = loadConfig();
const LEFT = join(cfg.hub, 'chat-left');
const say = (text, more = {}) => ({ ts: 'x', role: 'user', text, ...more });
const reply = (text, more = {}) => ({ ts: 'x', role: 'assistant', text, ...more });
const history = (id) => chatPaths(cfg, id).transcript;
const fresh = (...entries) => { const { id } = createChat(cfg, { cwd: root }); if (entries.length) appendChatTranscript(cfg, id, entries); return id; };
const texts = (id, c = cfg) => readChatTranscript(c, id).map((e) => e.text);
const names = (id, dir = LEFT) => (existsSync(dir) ? readdirSync(dir).filter((n) => n.startsWith(id)) : []);
const turnOf = (id, turn, more = {}) => { const chat = loadChat(cfg, id); chat.pendingTurn = { turn, at: Date.now(), text: 'việc', ...more }; saveChat(cfg, chat); };
/** fs with some functions of it as `make(real)` for the time of `job`. */
function withFs(makes, job) {
  const real = Object.fromEntries(Object.keys(makes).map((k) => [k, fs[k]]));
  const back = () => { Object.assign(fs, real); syncBuiltinESMExports(); };
  for (const [k, make] of Object.entries(makes)) fs[k] = make(real[k]);
  syncBuiltinESMExports();
  let out;
  try { out = job(); } catch (error) { back(); throw error; }
  if (out?.then) return out.finally(back);
  back();
  return out;
}
const failing = (code, what) => (real) => (f, ...a) => { if (what.test(String(f))) throw Object.assign(new Error(code), { code }); return real(f, ...a); };

/* ---------- R6-01: deleting ---------- */

for (const code of ['ENOSPC', 'EIO']) {
  test(`R6-01 ${code}: a chat with messages only in memory is not deleted, nothing changes; with room again it is, and comes back with each once`, () => {
    const id = fresh(say('đầu'));
    mkdirSync(join(cfg.hub, 'learning', 'blocked'), { recursive: true });
    const before = () => [existsSync(chatPaths(cfg, id).meta), readFileSync(history(id), 'utf8'), listTrash(cfg).length, readdirSync(join(cfg.hub, 'learning', 'blocked'))];
    withFs({ appendFileSync: failing(code, /chats/), writeFileSync: failing(code, /\.add-|chats/) }, () => {
      keepChatTranscript(cfg, id, [say('giữ', { turn: 't' }), reply('đáp')]);
      const was = before();
      for (let i = 0; i < 2; i += 1) assert.throws(() => deleteChat(cfg, id), (e) => e.status === 409 && e.message.includes(id));
      assert.deepEqual(before(), was);
      assert.equal(isUnsaved(cfg, id), true);
      assert.deepEqual(texts(id), ['đầu', 'giữ', 'đáp']);
    });
    deleteChat(cfg, id);
    assert.equal(isUnsaved(cfg, id), false);
    restoreChat(cfg, listTrash(cfg).find((t) => t.id === id).key);
    assert.deepEqual(texts(id), ['đầu', 'giữ', 'đáp']);
  });
}

test('R6-01: only the chat\'s own file cannot be written: not deleted either, and what it said is there after', () => {
  const id = fresh(say('đầu'));
  withFs({ writeFileSync: failing('ENOSPC', /chats/) }, () => {
    keepChat(cfg, { ...loadChat(cfg, id), title: 'tên mới' });
    assert.throws(() => deleteChat(cfg, id), (e) => e.status === 409);
    assert.equal(loadChat(cfg, id).title, 'tên mới');
  });
  deleteChat(cfg, id);
  assert.equal(restoreChat(cfg, listTrash(cfg).find((t) => t.id === id).key).title, 'tên mới');
});

test('R6-01 in the app: the refusal is told, and a project goes with all its chats or none', async () => {
  const cwd = join(root, 'xoá');
  mkdirSync(cwd);
  const ids = [0, 1, 2].map(() => createChat(cfg, { cwd }).id);
  const app = createAcmServer({ token: 't', env, runTurn: async () => ({ ok: true, text: '' }) });
  const server = app.server ?? app;
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const call = async (method, path, body) => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, { method, headers: { 'x-acm-token': 't', 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); return [r.status, await r.json()]; };
  try {
    await withFs({ appendFileSync: failing('ENOSPC', /chats/), writeFileSync: failing('ENOSPC', /\.add-/) }, async () => {
      keepChatTranscript(cfg, ids[1], [say('giữ')]);
      const [status, body] = await call('DELETE', `chats/${ids[1]}`);
      assert.equal(status, 409);
      assert.match(body.error, /chưa xoá/);
      assert.equal((await call('PATCH', 'projects', { cwd, hidden: true, deleteChats: true }))[0], 409);
      assert.deepEqual(ids.filter((id) => !listChats(cfg).some((c) => c.id === id)), []);
    });
    writeUnsaved();
    assert.equal((await call('PATCH', 'projects', { cwd, hidden: true, deleteChats: true }))[1].removed, 3);
  } finally { server.closeAllConnections?.(); server.close(); }
});

/* ---------- R6-02: a turn on its way into the history ---------- */

const TURN = [say('việc ữ', { turn: 'r6' }), reply('một'), say('thêm', { injected: true }), reply('hai ổ')];
const LINES = Buffer.from(TURN.map((e) => `${JSON.stringify(e)}\n`).join(''));

test('R6-02: what an older ACVX left half written: asked about at every byte, the bytes stay, also at the next start; whole: over', async () => {
  const ends = [];
  for (let i = 0; i < LINES.length; i += 1) if (LINES[i] === 10) ends.push(i + 1);
  // the message with the turn's mark is there from the end of its line on; without its line break too
  const from = ends[0] - 1;
  // every byte near the end of a line and in it at each character of more than one byte, and some in between
  const at = [...Array(LINES.length + 1).keys()].filter((n) => n >= from && (n % 7 === 0 || LINES[n - 1] > 127 || LINES[n] > 127 || ends.some((e) => Math.abs(e - n) < 3)));
  for (const n of at) {
    const id = fresh();
    turnOf(id, 'r6');
    writeFileSync(history(id), LINES.subarray(0, n));
    // nothing says that the last two lines were to come: an ACVX that wrote no such thing leaves that open (docs)
    const seen = LINES.subarray(0, n).toString().split('\n').filter(Boolean);
    let last = null;
    try { last = JSON.parse(seen.at(-1)); } catch { /* cut short */ }
    const over = last?.role === 'assistant';
    for (let i = 0; i < 2; i += 1) {
      assert.deepEqual(await recoverInterrupted(cfg), [], `cut at ${n}, start ${i + 1}`);
      const chat = loadChat(cfg, id);
      assert.deepEqual([Boolean(chat.interrupted?.ask), chat.pendingTurn], [!over, undefined], `cut at ${n}, start ${i + 1}`);
      assert.deepEqual(readFileSync(history(id)), LINES.subarray(0, n));
    }
    deleteChat(cfg, id);
  }
});

test('R6-02: a turn left half written stays one to ask about: stopped, with messages after it, with a record that says it may go on', async () => {
  for (const [more, after] of [[{ stopped: true }, ''], [{}, Array.from({ length: 61 }, (_, i) => `${JSON.stringify(say(String(i), { external: true }))}\n`).join('')], [{}, Array.from({ length: 1000 }, (_, i) => `${JSON.stringify(say(String(i)))}\n`).join('')]]) {
    const id = fresh();
    turnOf(id, 'r6', more);
    writeFileSync(chatPaths(cfg, id).run, JSON.stringify({ turn: 'r6', phase: 'prepare', open: [] }));
    writeFileSync(history(id), `${LINES.subarray(0, LINES.indexOf(10) + 20)}${after && '\n'}${after}`);
    const said = texts(id).length;
    for (let i = 0; i < 2; i += 1) {
      assert.deepEqual(await recoverInterrupted(cfg), []);
      assert.equal(loadChat(cfg, id).interrupted.ask, 'unknown');
      assert.equal(texts(id).length, said, 'nothing is said twice');
    }
  }
});

test('R6-02: an older ACVX cut off in the first line of a turn, or before a message you added: asked about, never done again by itself', async () => {
  const mine = { id: 'm1', text: 'thêm', at: Date.now() };
  // [what is in the file, the messages added, how much of it is said after]
  for (const [bytes, added, over] of [
    [LINES.subarray(0, 1), [], false],
    [LINES.subarray(0, LINES.indexOf(10) - 1), [], false],
    [LINES.subarray(0, LINES.indexOf(10, LINES.indexOf(10) + 1) + 1), [mine], false], // after the first reply, at a line's end
    [LINES, [mine], true],
  ]) {
    const id = fresh();
    turnOf(id, 'r6', { added });
    writeFileSync(chatPaths(cfg, id).run, JSON.stringify({ turn: 'r6', phase: 'run', open: [] }));
    writeFileSync(history(id), Buffer.concat([Buffer.from(`${JSON.stringify(say('cũ'))}\n${JSON.stringify(reply('cũ'))}\n`), bytes]));
    for (let i = 0; i < 2; i += 1) {
      assert.deepEqual(await recoverInterrupted(cfg), [], `${bytes.length} bytes, start ${i + 1}`);
      assert.equal(Boolean(loadChat(cfg, id).interrupted?.ask), !over, `${bytes.length} bytes, start ${i + 1}`);
    }
    assert.ok(readFileSync(history(id)).includes(bytes), 'the bytes stay');
    if (!over) { // ended again after the history, before the chat was written: the next start asks as well
      const { interrupted, ...chat } = loadChat(cfg, id);
      saveChat(cfg, { ...chat, turnAt: Date.now(), pendingTurn: { turn: 'r6', text: interrupted.text, at: interrupted.at, auto: 0, added } });
      writeFileSync(chatPaths(cfg, id).run, JSON.stringify({ turn: 'r6', phase: 'run', open: [] }));
      assert.deepEqual(await recoverInterrupted(cfg), [], `${bytes.length} bytes, ended in between`);
    }
    assert.ok(over || loadChat(cfg, id).interrupted.text, 'your request is kept');
  }
  // the end of an earlier line that was cut, with whole ones after it, says nothing about this turn
  const id = fresh();
  turnOf(id, 'r6');
  writeFileSync(chatPaths(cfg, id).run, JSON.stringify({ turn: 'r6', phase: 'run', open: [] }));
  writeFileSync(history(id), `{"ts":"x","ro\n${JSON.stringify(say('cũ'))}\n${JSON.stringify(reply('cũ'))}\n`);
  assert.deepEqual(await recoverInterrupted(cfg), [id]);
});

/** A child that ends itself at its `kill`-th step at the chats' files, half of a write done. Resolves with whether it did; null: another had the lock. */
const url = (f) => JSON.stringify(new URL(`../src/${f}`, import.meta.url).href);
async function dieAt(kill, id) {
  const p = spawn(process.execPath, ['--no-warnings', '--input-type=module', '-e', `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module';
    let n = 0; const die = () => { process.kill(process.pid, 'SIGKILL'); for (;;) ; };
    const step = (half) => { n += 1; if (n === ${kill}) { half?.(); die(); } };
    const ours = (f) => /chat-left|chats/.test(String(f));
    for (const name of ['writeFileSync', 'appendFileSync']) { const real = fs[name]; fs[name] = (f, d, o) => { if (ours(f)) step(() => { const b = Buffer.from(d); real(f, b.subarray(0, Math.ceil(b.length / 2)), o); }); const r = real(f, d, o); if (ours(f)) step(); return r; }; }
    for (const name of ['renameSync', 'rmSync']) { const real = fs[name]; fs[name] = (...a) => { const mine = ours(a[0]); if (mine) step(); const r = real(...a); if (mine) step(); return r; }; }
    const { appendChatTranscript } = await import(${url('chats.mjs')});
    const cfg = (await import(${url('config.mjs')})).loadConfig();
    syncBuiltinESMExports();
    try { appendChatTranscript(cfg, ${JSON.stringify(id)}, ${JSON.stringify(TURN)}); process.stdout.write('whole'); } catch (e) { if (e.status !== 409) throw e; process.stdout.write('busy'); }`], { env });
  let out = '';
  let err = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { err += d; });
  await once(p, 'close');
  assert.equal(err, '');
  return out === 'busy' ? null : out !== 'whole';
}

test('R6-02: a program that dies at any step of writing a turn: it is there whole and over, or not at all and cut off; at every start the same', { timeout: 170_000 }, async (t) => {
  let died = 0;
  let whole = 0;
  for (let k = 1, more = true; more; k += 6) {
    assert.ok(k < 100);
    // one after another at the disk of one chat, several chats at once
    const all = await Promise.all([0, 1, 2, 3, 4, 5].map(async (i) => {
      const id = fresh(say('trước', { turn: 'cũ' }), reply('ok'));
      turnOf(id, 'r6', { text: TURN[0].text });
      let dead;
      for (let tries = 0; (dead = await dieAt(k + i, id)) === null; tries += 1) assert.ok(tries < 20, `step ${k + i}: never got the lock`);
      return { id, dead, step: k + i };
    }));
    for (const { id, dead, step } of all) {
      const there = turnInHistory(cfg, id, 'r6');
      if (there.entries.length) {
        whole += 1;
        assert.equal(there.whole, true, `ended at step ${step}`);
        assert.deepEqual(texts(id), ['trước', 'ok', ...TURN.map((e) => e.text)], `ended at step ${step}`);
      } else assert.ok(dead, `step ${step}: got through, and nothing is there`);
    }
    await recoverInterrupted(cfg);
    const seen = all.map(({ id }) => [texts(id), loadChat(cfg, id).interrupted]);
    for (const [i, { step }] of all.entries()) {
      const [said, it] = seen[i];
      assert.deepEqual([said.filter((x) => x === TURN[0].text).length, Boolean(it)], [1, said.length === 4], `ended at step ${step}: ${said}`);
    }
    assert.deepEqual(await recoverInterrupted(cfg), []);
    assert.deepEqual(all.map(({ id }) => [texts(id), loadChat(cfg, id).interrupted]), seen);
    // (half a file under a name of its own, which nothing reads, may be left where it died)
    for (const { id } of all) { assert.deepEqual(names(id).filter((f) => !f.includes('.acm-tmp-')), []); deleteChat(cfg, id); }
    died += all.filter((x) => x.dead).length;
    more = all.every((x) => x.dead);
  }
  t.diagnostic(`${died} places to die at, whole after ${whole}`);
  assert.ok(died >= 12 && whole > 3);
});

test('R6-02: a turn that cannot go in is kept in memory once, not beside the history as well; one that is half in stays beside it', () => {
  const id = fresh(say('đầu'));
  withFs({ appendFileSync: failing('ENOSPC', /chats/) }, () => {
    keepChatTranscript(cfg, id, TURN);
    assert.deepEqual([isUnsaved(cfg, id), isBeside(cfg, id), names(id), names(id, join(LEFT, 'put'))], [true, false, [], []]);
    assert.equal(texts(id).length, 5);
  });
  writeUnsaved();
  assert.deepEqual([isUnsaved(cfg, id), texts(id)], [false, ['đầu', ...TURN.map((e) => e.text)]]);

  const other = fresh(say('đầu'));
  // a disk that takes half of it, and then nothing, not even taking that away again
  const half = (real) => (f, d, o) => { if (!/chats/.test(String(f))) return real(f, d, o); real(f, d.subarray(0, 30), o); throw Object.assign(new Error('EIO'), { code: 'EIO' }); };
  withFs({ appendFileSync: half, truncateSync: failing('EIO', /chats/) }, () => {
    keepChatTranscript(cfg, other, TURN);
    assert.deepEqual([isUnsaved(cfg, other), isBeside(cfg, other)], [false, true]);
  });
  for (let i = 0; i < 2; i += 1) assert.deepEqual(texts(other), ['đầu', ...TURN.map((e) => e.text)]);
  assert.equal(isBeside(cfg, other), false);
});

/* ---------- R6-03, R6-04: a pack ---------- */

let packs = 0;
const pack = () => join(root, `gói-${packs += 1}`);
const madeNone = (at) => assert.deepEqual(readdirSync(root).filter((n) => n.startsWith(at.split(/[\\/]/).at(-1))), []);
async function takenIn(file) {
  const other = makeSandbox({ apply: false });
  const there = initAcm({ log: silent, env: other.env });
  await importPack(there, file, { env: other.env });
  return there;
}
/** Does `job(id)` once, right after the first of these chats is copied. Resolves with what `make` gives, and which was first. */
async function meanwhile(ids, job, make) {
  let first = null;
  const copy = (real) => (src, ...a) => {
    const out = real(src, ...a);
    const id = ids.find((x) => chatPaths(cfg, x).transcript === src);
    if (id && !first) { first = id; setImmediate(() => job(first, ids.find((x) => x !== first))); }
    return out;
  };
  const made = await withFs({ copyFileSync: copy }, make);
  assert.ok(first);
  return { ...made, first, second: ids.find((x) => x !== first) };
}

test('R6-03: written to in either order, one the same length, one more, one gone, another name: the pack is as it was at one moment', async () => {
  const two = () => [fresh(say('old')), fresh(say('old'))];
  let ids = two();
  let r = await meanwhile(ids, (a, b) => { appendChatTranscript(cfg, a, [say('A')]); appendChatTranscript(cfg, b, [say('B')]); }, () => exportPack(cfg, pack()));
  let there = await takenIn(r.file);
  assert.deepEqual([texts(r.first, there), texts(r.second, there)], [['old', 'A'], ['old', 'B']]);

  ids = two();
  r = await meanwhile(ids, (a, b) => { appendChatTranscript(cfg, b, [say('B')]); appendChatTranscript(cfg, a, [say('A')]); }, () => exportPack(cfg, pack()));
  there = await takenIn(r.file);
  assert.deepEqual([texts(r.first, there), texts(r.second, there)], [['old', 'A'], ['old', 'B']]);

  ids = two(); // as long as before
  r = await meanwhile(ids, (a, b) => { writeFileSync(history(a), readFileSync(history(a), 'utf8').replace('old', 'neu')); appendChatTranscript(cfg, b, [say('sau neu')]); }, () => exportPack(cfg, pack()));
  there = await takenIn(r.file);
  assert.deepEqual([texts(r.first, there), texts(r.second, there)], [['neu'], ['old', 'sau neu']]);

  ids = two();
  let added;
  r = await meanwhile(ids, (a, b) => { added = fresh(say('mới')); appendChatTranscript(cfg, b, [say(`xem ${added}`)]); saveChat(cfg, { ...loadChat(cfg, a), title: 'tên khác' }); }, () => exportPack(cfg, pack()));
  there = await takenIn(r.file);
  assert.deepEqual([texts(added, there), texts(r.second, there), loadChat(there, r.first).title], [['mới'], ['old', `xem ${added}`], 'tên khác']);

  ids = two();
  r = await meanwhile(ids, (a, b) => { deleteChat(cfg, a); appendChatTranscript(cfg, b, [say('đã xoá')]); }, () => exportPack(cfg, pack()));
  there = await takenIn(r.file);
  assert.deepEqual([listChats(there).some((c) => c.id === r.first), texts(r.second, there)], [false, ['old', 'đã xoá']]);

  // what the manifest says is what is in it
  const seen = [];
  let manifest;
  await readTarGz(r.file, ({ name, size }) => { if (name !== 'acm-export.json') seen.push([name, size]); const parts = []; return { write: (b) => { if (name === 'acm-export.json') parts.push(Buffer.from(b)); }, end: () => { if (parts.length) manifest = JSON.parse(Buffer.concat(parts)); } }; });
  assert.deepEqual([manifest.files, manifest.bytes, new Set(seen.map(([n]) => n)).size], [seen.length, seen.reduce((n, [, s]) => n + s, 0), seen.length]);
});

test('R6-03: written to without end: no pack after a few tries, and you are told; the history of one project does not wait for another', async () => {
  const cwd = join(root, 'dự án');
  mkdirSync(cwd);
  const mine = createChat(cfg, { cwd }).id;
  appendChatTranscript(cfg, mine, [say('của dự án')]);
  const id = fresh(say('0'));
  let n = 0;
  const copy = (real) => (src, ...a) => { const out = real(src, ...a); if (/chats/.test(String(src))) setImmediate(() => appendChatTranscript(cfg, id, [say(String(n += 1))])); return out; };
  const at = pack();
  await withFs({ copyFileSync: copy }, async () => {
    await assert.rejects(exportPack(cfg, at), (e) => e.status === 409 && /liên tục/.test(e.message));
    await packProject(cfg, cwd);
  });
  madeNone(at);
  assert.ok(n < 2000);
  assert.ok(existsSync(packFile(cwd)));
  assert.equal(readdirSync(cwd).concat(readdirSync(join(cwd, '.acvx'))).some((f) => f.endsWith('.part')), false);
});

test('R6-04: what is in doubt goes along byte for byte and is kept apart there, once however often it is taken in, and never in a chat', async () => {
  const cwd = join(root, 'nghi ngờ');
  mkdirSync(cwd);
  const { id } = createChat(cfg, { cwd });
  appendChatTranscript(cfg, id, [say('giống')]);
  mkdirSync(LEFT, { recursive: true });
  // an older ACVX left it: it is judged, and put into doubt, only while the pack is made
  const name = `${id}.add-103-abcdef12`;
  const bytes = `${JSON.stringify(say('giống'))}\n`;
  writeFileSync(join(LEFT, name), bytes);
  fs.utimesSync(join(LEFT, name), 10, 10);
  const { file } = await exportPack(cfg, pack());
  assert.equal(readFileSync(join(LEFT, 'doubt', name), 'utf8'), bytes, 'it stays here');
  const other = makeSandbox({ apply: false });
  const there = initAcm({ log: silent, env: other.env });
  const kept = (n = name) => join(there.hub, 'chat-left', 'doubt', n);
  const first = await importPack(there, file, { env: other.env });
  const again = await importPack(there, file, { env: other.env });
  assert.deepEqual([first.doubts.added, again.doubts.added, again.doubts.same], [1, 0, 1]);
  assert.deepEqual([readFileSync(kept(), 'utf8'), readdirSync(join(there.hub, 'chat-left', 'doubt')), texts(id, there)], [bytes, [name], ['giống']]);
  // another one of that name there: neither is written over
  writeFileSync(kept(), 'khác');
  for (let i = 0; i < 2; i += 1) await importPack(there, file, { env: other.env });
  const aside = readdirSync(join(there.hub, '_conflicts')).map((d) => join(there.hub, '_conflicts', d, 'chat-left', 'doubt', name)).filter(existsSync);
  assert.deepEqual([readFileSync(kept(), 'utf8'), aside.map((f) => readFileSync(f, 'utf8')), texts(id, there)], ['khác', [bytes], ['giống']]);
  // the history of one project has its own, and not another's
  const inPack = async (f) => { const seen = []; await readTarGz(f, ({ name: n }) => { seen.push(n); return null; }); return seen.filter((n) => n.includes('doubt')); };
  await packProject(cfg, cwd);
  assert.deepEqual(await inPack(packFile(cwd)), [`acm/chat-left/doubt/${name}`]);
  const beside = join(root, 'khác');
  mkdirSync(beside);
  appendChatTranscript(cfg, createChat(cfg, { cwd: beside }).id, [say('x')]);
  await packProject(cfg, beside);
  assert.deepEqual(await inPack(packFile(beside)), []);
  // of a chat in the trash as well
  deleteChat(cfg, id);
  assert.ok((await inPack((await exportPack(cfg, pack())).file)).includes(`acm/chat-left/doubt/${name}`));
});

test('R6-04: a name in a pack that is none of these is not taken in', async () => {
  const id = fresh(say('x'));
  mkdirSync(join(LEFT, 'doubt'), { recursive: true });
  const at = pack();
  const bad = ['x.txt', `${id}.add-1-zz`, `${id}.add-1-ab.exe`, `${id}.cut-5.more`];
  for (const n of bad) writeFileSync(join(LEFT, 'doubt', n), 'x');
  const { file } = await exportPack(cfg, at);
  const { writeTarGz } = await import('../src/tar.mjs');
  const made = `${at}-lạ.acm.tar.gz`;
  const entries = [];
  await readTarGz(file, ({ name }) => { const parts = []; return { write: (b) => { parts.push(Buffer.from(b)); }, end: () => { entries.push({ name, data: Buffer.concat(parts) }); } }; });
  assert.equal(entries.some((e) => bad.some((n) => e.name.endsWith(n))), false);
  await writeTarGz(made, [...entries, ...bad.map((n) => ({ name: `acm/chat-left/doubt/${n}`, data: Buffer.from('x') })), { name: `acm/chat-left/${id}.add-1-abcdef12`, data: Buffer.from('x') }]);
  const there = await takenIn(made);
  const left = join(there.hub, 'chat-left');
  assert.deepEqual([names(id, left), readdirSync(join(left, 'doubt')).filter((n) => bad.includes(n))], [[], []]);
});
