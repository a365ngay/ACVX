/*
 * Review 5, the other side of R5-01, 02, 03, 04, 07 and 08: what lies beside a history goes in once and in order wherever a
 * program died, and what looks the same is not taken for the same. Real processes are ended at every step.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs, { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';

import { appendChatTranscript, chatPaths, createChat, cutChatTranscript, deleteChat, isBeside, isUnsaved, keepChatTranscript, listTrash, loadChat, placeChat, readChatTail, readChatTranscript, restoreChat, saveChat, wholeForPack, writeUnsaved } from '../src/chats.mjs';
import { loadConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { exportPack, importPack } from '../src/transfer.mjs';
import { recoverInterrupted } from '../src/web/recover.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { makeSandbox, silent } from './helpers.mjs';

const { env, root } = makeSandbox();
initAcm({ log: silent });
const cfg = loadConfig();
const LEFT = join(cfg.hub, 'chat-left');
const say = (text, more = {}) => ({ ts: 'x', role: 'user', text, ...more });
const lines = (...texts) => texts.map((t) => `${JSON.stringify(say(t))}\n`).join('');
const history = (id) => chatPaths(cfg, id).transcript;
/** Writes, and again when another chat's program has the shared lock for long, as the app does. A write that was refused left nothing. */
function write(id, ...texts) {
  const now = () => (existsSync(history(id)) ? readFileSync(history(id), 'utf8') : '');
  for (let tries = 0; ; tries += 1) {
    const was = now();
    try { appendChatTranscript(cfg, id, texts.map((t) => say(t))); return; } catch (error) {
      if (error.code !== 'EHISTORYBUSY' || tries > 20) throw error;
      assert.equal(now(), was, 'refused, and written all the same');
    }
  }
}
const fresh = (...texts) => { const { id } = createChat(cfg, { cwd: root }); if (texts.length) write(id, ...texts); return id; };
const texts = (id) => readChatTranscript(cfg, id).map((e) => e.text);
const onDisk = (id) => (existsSync(history(id)) ? readFileSync(history(id), 'utf8') : '').split('\n').flatMap((l) => { try { return l ? [JSON.parse(l).text] : []; } catch { return []; } });
const names = (id, dir = LEFT) => (existsSync(dir) ? readdirSync(dir).filter((n) => n.startsWith(id)) : []);
const beside = (id, name, data) => { mkdirSync(LEFT, { recursive: true }); const f = join(LEFT, `${id}.${name}`); writeFileSync(f, data); return f; };
const at = (file, sec) => utimesSync(file, sec, sec);
const doubtful = (id) => names(id, join(LEFT, 'doubt'));
/** fs with one function of it as `make(real)` for the time of `job`. */
const withFs = (name, make, job) => { const real = fs[name]; fs[name] = make(real); syncBuiltinESMExports(); try { return job(); } finally { fs[name] = real; syncBuiltinESMExports(); } };

test('R5-02, the other way: the same text said before the batch was left is another message, and stays', () => {
  const id = fresh('a');
  at(history(id), 1000);
  at(beside(id, 'add-102-abcdef12', lines('a', 'b')), 2000);
  for (let i = 0; i < 3; i += 1) assert.deepEqual(texts(id), ['a', 'a', 'b']);
  assert.deepEqual([names(id), doubtful(id)], [[], []]);
});

test('R5-02: cut short in the middle of a character, or of a line; what was guessed is kept aside', () => {
  const batch = Buffer.from(lines('một', 'hai điều ữ', 'ba'));
  for (let n = 1; n <= batch.length; n += 1) {
    if (n > 3 && n < batch.length - 3 && n % 7) continue;
    const id = fresh('trước');
    at(beside(id, 'add-102-abcdef12', batch), 2000);
    appendFileSync(history(id), batch.subarray(0, n));
    assert.deepEqual(texts(id), ['trước', 'một', 'hai điều ữ', 'ba'], `${n} bytes were in`);
    assert.equal(doubtful(id).length, 1, 'nobody can be sure, so nothing is thrown away');
  }
});

test('R5-01: only the first by name can be in; that is remembered when it ends in between', () => {
  const id = fresh('lại');
  at(history(id), 3000);
  at(beside(id, 'add-100-abcdef12', lines('lại')), 2000);
  at(beside(id, 'add-101-abcdef12', lines('lại')), 2000);
  // the first is taken away, and then it ends: what is left of the second is no sign that it is in
  assert.throws(() => withFs('appendFileSync', () => () => { throw Object.assign(new Error('EIO'), { code: 'EIO' }); }, () => appendChatTranscript(cfg, id, [say('sau')])), (e) => e.code === 'EIO' && e.status === 409);
  assert.deepEqual(names(id), [`${id}.add-101-abcdef12`]);
  for (let i = 0; i < 3; i += 1) assert.deepEqual(texts(id), ['lại', 'lại']);
});

test('R5-08: the file from before a cut goes in before what was left later, whatever the clock said; numbers go up in each chat', () => {
  const id = fresh('đầu');
  beside(id, 'add-99-abcdef12', lines('ba'));
  beside(id, 'add-1000-abcdef12', lines('bốn'));
  beside(id, 'cut-4', `abcD${lines('hai')}`);
  assert.deepEqual(texts(id), ['đầu', 'hai', 'ba', 'bốn']);
});

/** A child that is killed at its `kill`-th step at these files, half of a write done. Resolves with whether it was; null: refused, as another had the lock. */
const url = (f) => JSON.stringify(new URL(`../src/${f}`, import.meta.url).href);
async function dieAt(kill, id, job) {
  const p = spawn(process.execPath, ['--no-warnings', '--input-type=module', '-e', `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module';
    let n = 0; const die = () => { process.kill(process.pid, 'SIGKILL'); for (;;) ; };
    const step = (half) => { n += 1; if (n === ${kill}) { half?.(); die(); } };
    const ours = (f) => /chat-left|chats/.test(String(f));
    for (const name of ['writeFileSync', 'appendFileSync']) { const real = fs[name]; fs[name] = (f, d, o) => { if (ours(f)) step(() => { const b = Buffer.from(d); real(f, b.subarray(0, Math.ceil(b.length / 2)), o); }); const r = real(f, d, o); if (ours(f)) step(); return r; }; }
    for (const name of ['renameSync', 'rmSync', 'linkSync']) { const real = fs[name]; fs[name] = (...a) => { const mine = ours(a[0]); if (mine) step(); const r = real(...a); if (mine) step(); return r; }; }
    const { appendChatTranscript, cutChatTranscript, readChatTranscript } = await import(${url('chats.mjs')});
    const { loadConfig } = await import(${url('config.mjs')});
    const cfg = loadConfig(), id = ${JSON.stringify(id)};
    syncBuiltinESMExports();
    try { ${job} process.stdout.write('whole'); } catch (e) { if (e.status !== 409) throw e; process.stdout.write('busy'); }`], { env });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  let err = '';
  p.stderr.on('data', (d) => { err += d; });
  await once(p, 'close');
  assert.equal(err, '');
  return out === 'busy' ? null : out !== 'whole';
}
/** Every step at which it can end, several at once. */
async function everyStep(job, make, check) {
  let died = 0;
  for (let k = 1, more = true; more; k += 6) {
    const all = await Promise.all([0, 1, 2, 3, 4, 5].map(async (i) => {
      const id = make();
      let dead;
      // one that was kept from the lock by the others here has done nothing yet: it is not one that got through
      for (let tries = 0; (dead = await dieAt(k + i, id, job)) === null || (!dead && names(id).length); tries += 1) assert.ok(tries < 20, `step ${k + i}: never got the lock`);
      check(id, dead, k + i);
      return dead;
    }));
    died += all.filter(Boolean).length;
    more = all.every(Boolean);
    assert.ok(k < 200);
  }
  return died;
}

test('R5-02: a program that dies at any step of bringing messages in: they are there once, in order, however often it is read', { timeout: 170_000 }, async (t) => {
  const died = await everyStep('readChatTranscript(cfg, id);', () => {
    const id = fresh('đầu');
    beside(id, 'add-0000000000000007-abcdef12', lines('giống', 'giống', 'chữ ữ'));
    beside(id, 'add-0000000000000008-abcdef12', lines('giống'));
    beside(id, 'cut-0000000000000004', `abcD${lines('giống')}`);
    return id;
  }, (id, _, k) => {
    for (let i = 0; i < 2; i += 1) assert.deepEqual(texts(id), ['đầu', 'giống', 'giống', 'giống', 'chữ ữ', 'giống'], `ended at step ${k}`);
    write(id, 'giống'); // a note about a file that is gone changes nothing, and goes with the next write
    // who only reads leaves a file where it is while another has the lock; who writes has it, and nothing is left then
    assert.deepEqual([onDisk(id), names(id), doubtful(id), names(id, join(LEFT, 'put'))], [['đầu', 'giống', 'giống', 'giống', 'chữ ữ', 'giống', 'giống'], [], [], []]);
  });
  t.diagnostic(`${died} places to die at`);
  assert.ok(died >= 15);
});

test('R5-02: a program that dies while it cuts, with a message beside the history: that message is never lost and never twice', { timeout: 170_000 }, async (t) => {
  const died = await everyStep('cutChatTranscript(cfg, id, 1);', () => {
    const id = fresh('một', 'hai');
    beside(id, 'add-0000000000000007-abcdef12', lines('hai'));
    return id;
  }, (id, dead, k) => {
    const now = texts(id);
    assert.ok(['một,hai,hai', 'một'].includes(now.join()), `ended at step ${k}: ${now}`);
    if (!dead) assert.deepEqual(now, ['một']);
    write(id, 'tiếp');
    assert.deepEqual(texts(id), [...now, 'tiếp']);
  });
  t.diagnostic(`${died} places to die at`);
});

test('F01: a file that cannot be taken away once it is in is not put in again, and what comes after goes after', () => {
  const id = fresh('đầu');
  beside(id, 'add-0000000000000001-abcdef12', lines('kẹt'));
  const held = (real) => (f, o) => { if (/\.add-/.test(String(f)) && !/put/.test(String(f))) throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); return real(f, o); };
  withFs('rmSync', held, () => {
    for (let i = 0; i < 2; i += 1) assert.deepEqual(texts(id), ['đầu', 'kẹt']);
    appendChatTranscript(cfg, id, [say('sau')]);
    assert.deepEqual(texts(id), ['đầu', 'kẹt', 'sau']);
    assert.equal(names(id).length, 1);
    wholeForPack(cfg, [id]);
    cutChatTranscript(cfg, id, 1);
    assert.deepEqual(texts(id), ['đầu'], 'what was cut does not come back');
  });
  assert.deepEqual(texts(id), ['đầu']);
  assert.deepEqual(readChatTail(cfg, id).total, 1);
});

test('F01: a write that fails half way leaves nothing of it, and nothing is written behind what cannot go in', () => {
  const half = (real) => (f, d, o) => { if (!String(f).endsWith('.jsonl')) return real(f, d, o); real(f, Buffer.from(d).subarray(0, 9)); throw Object.assign(new Error('EIO'), { code: 'EIO' }); };
  const id = fresh('đầu');
  withFs('appendFileSync', half, () => { keepChatTranscript(cfg, id, [say('một')]); assert.deepEqual([onDisk(id), texts(id)], [['đầu'], ['đầu', 'một']]); });
  beside(id, 'add-0000000000000001-abcdef12', lines('không'));
  withFs('appendFileSync', half, () => {
    writeUnsaved();
    assert.ok(isUnsaved(cfg, id));
    assert.deepEqual(texts(id), ['đầu', 'không', 'một'], 'all of it is shown');
    assert.throws(() => wholeForPack(cfg, [id]), (e) => e.status === 409);
  });
  writeUnsaved();
  assert.deepEqual([onDisk(id), isUnsaved(cfg, id)], [['đầu', 'không', 'một'], false]);
});

test('F01: another file in the place of the history while messages were on their way: all of both stays, and they are kept aside', () => {
  const id = fresh('đầu');
  beside(id, 'add-0000000000000001-abcdef12', lines('một', 'hai'));
  withFs('appendFileSync', (real) => (f, d, o) => { if (String(f).endsWith('.jsonl')) throw Object.assign(new Error('EIO'), { code: 'EIO' }); return real(f, d, o); }, () => texts(id));
  writeFileSync(history(id), lines('khác', 'một'));
  assert.deepEqual(texts(id), ['khác', 'một', 'một', 'hai']);
  assert.equal(doubtful(id).length, 1);
});

test('F01: no lock to be had: nothing is written into the history, it is on the disk beside it, shown in order, and goes in later', () => {
  const id = fresh('đầu');
  const lock = join(cfg.hub, 'locks', `history-${id[0]}.lock`);
  rmSync(lock, { force: true });
  mkdirSync(lock);
  try {
    appendChatTranscript(cfg, id, [say('một')]);
    keepChatTranscript(cfg, id, [say('hai'), say('ba')]);
    assert.deepEqual([onDisk(id), texts(id), readChatTail(cfg, id, 2).entries.map((e) => e.text), readChatTail(cfg, id).total], [['đầu'], ['đầu', 'một', 'hai', 'ba'], ['hai', 'ba'], 4]);
    assert.deepEqual([names(id).length, isBeside(cfg, id), isUnsaved(cfg, id)], [2, true, false]);
    assert.throws(() => cutChatTranscript(cfg, id, 0), (e) => e.status === 409);
    assert.throws(() => wholeForPack(cfg, [id]), (e) => e.status === 409);
  } finally { rmSync(lock, { recursive: true }); }
  assert.deepEqual([texts(id), onDisk(id), names(id), isBeside(cfg, id)], [['đầu', 'một', 'hai', 'ba'], ['đầu', 'một', 'hai', 'ba'], [], false]);
});

test('F01: another program has the lock for long: what is beside the history is read all the same, once and in order, wherever it got to', async () => {
  const id = fresh('đầu');
  beside(id, 'add-0000000000000001-abcdef12', lines('giống', 'giống'));
  beside(id, 'add-0000000000000002-abcdef12', lines('giống'));
  const lock = join(cfg.hub, 'locks', `history-${id[0]}.lock`);
  const p = spawn(process.execPath, ['--no-warnings', '--input-type=module', '-e', `const { aloneSync } = await import(${url('store-lock.mjs')});
    aloneSync(${JSON.stringify(lock)}, (held) => { process.stdout.write(String(held)); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60_000); }, { wait: 5000 });`], { env });
  try {
    assert.equal(String((await once(p.stdout, 'data'))[0]), 'true');
    const all = ['đầu', 'giống', 'giống', 'giống'];
    assert.deepEqual(texts(id), all);
    // the other one is halfway: its note is there, and one line and a half of the two
    const was = readFileSync(history(id));
    mkdirSync(join(LEFT, 'put'), { recursive: true });
    writeFileSync(join(LEFT, 'put', `${id}.add-0000000000000001-abcdef12`), JSON.stringify({ at: was.length, sha: createHash('sha256').update(was).digest('hex'), from: 0, glue: false }));
    const both = lines('giống', 'giống');
    appendFileSync(history(id), both.slice(0, both.length * 0.75));
    assert.deepEqual(texts(id), all);
    assert.equal(names(id).length, 2, 'who has no lock moves nothing');
  } finally { p.kill('SIGKILL'); await once(p, 'close'); }
  assert.deepEqual([texts(id), onDisk(id), names(id)], [['đầu', 'giống', 'giống', 'giống'], ['đầu', 'giống', 'giống', 'giống'], []]);
});

test('F01: a chat deleted with messages beside it has them when it comes back', () => {
  const id = fresh('đầu');
  const lock = join(cfg.hub, 'locks', `history-${id[0]}.lock`);
  rmSync(lock, { force: true });
  mkdirSync(lock);
  try { appendChatTranscript(cfg, id, [say('một')]); deleteChat(cfg, id); } finally { rmSync(lock, { recursive: true }); }
  assert.equal(names(id).length, 1);
  restoreChat(cfg, listTrash(cfg).find((x) => x.id === id).key);
  assert.deepEqual(texts(id), ['đầu', 'một']);
});

/* ---------- R5-03: packs ---------- */

test('R5-03: exported and taken in on a blank computer: every message once; not whole: no pack at all', { timeout: 100_000 }, async () => {
  const id = fresh('cũ');
  beside(id, 'add-103-abcdef12', lines('chờ', 'chờ'));
  const { file } = await exportPack(cfg, join(root, 'gói'));
  const other = makeSandbox({ apply: false });
  const there = initAcm({ log: silent, env: other.env });
  await importPack(there, file, { env: other.env });
  assert.deepEqual(readChatTranscript(there, id).map((e) => e.text), ['cũ', 'chờ', 'chờ']);

  beside(id, 'add-104-abcdef12', lines('mới'));
  const lock = join(cfg.hub, 'locks', `history-${id[0]}.lock`);
  rmSync(lock, { force: true });
  mkdirSync(lock);
  try { await assert.rejects(exportPack(cfg, join(root, 'gói hai')), (e) => e.status === 409 && e.message.includes(id)); } finally { rmSync(lock, { recursive: true }); }
  assert.deepEqual(readdirSync(root).filter((n) => n.startsWith('gói hai')), []);
});

test('R5-03: a chat that is taken back while the pack is written: the pack has it as it was, whole', { timeout: 100_000 }, async () => {
  const id = fresh('một', 'hai', 'ba');
  let cut = false;
  const { file } = await exportPack(cfg, join(root, 'gói ba'), { onProgress: () => { if (!cut) { cut = true; cutChatTranscript(cfg, id, 1); appendChatTranscript(cfg, id, [say('khác hẳn')]); } } });
  assert.ok(cut);
  const other = makeSandbox({ apply: false });
  const there = initAcm({ log: silent, env: other.env });
  await importPack(there, file, { env: other.env });
  assert.deepEqual(readChatTranscript(there, id).map((e) => e.text), ['một', 'hai', 'ba']);
});

test('F02: an attachment that goes while the pack is written ends it: no pack with zeros in it', async () => {
  const id = fresh('tệp');
  const dir = join(cfg.hub, 'attachments', id);
  mkdirSync(dir, { recursive: true });
  for (const n of ['a.bin', 'b.bin']) writeFileSync(join(dir, n), Buffer.alloc(5000, 1));
  try {
    await assert.rejects(exportPack(cfg, join(root, 'gói bốn'), { onProgress: () => rmSync(join(dir, 'b.bin'), { force: true }) }));
    assert.deepEqual(readdirSync(root).filter((n) => n.startsWith('gói bốn')), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

/* ---------- R5-04: where a restored chat works ---------- */

const P = (n) => join(cfg.hub, 'dự án', n);
const moved = (list) => writeFileSync(join(cfg.hub, 'projects.json'), JSON.stringify({ moved: list.map(([a, b, when]) => ({ from: P(a), to: P(b), at: when })) }));
const back = (id) => restoreChat(cfg, listTrash(cfg).find((x) => x.id === id).key);

test('R5-04: A to B to C with clocks that differ, a folder used again, and no move from before it was deleted a second time', () => {
  try {
    moved([['C', 'A', '2001-01-01T00:00:00.000Z']]);
    const { id } = createChat(cfg, { cwd: P('A') });
    deleteChat(cfg, id);
    moved([['C', 'A', '2001-01-01T00:00:00.000Z'], ['A', 'B', '2030-01-01T00:00:00.000Z'], ['B', 'C', '1999-01-01T00:00:00.000Z']]);
    const chat = back(id);
    assert.deepEqual([chat.cwd, chat.moved.length, chat.placeAsk], [P('C'), 2, undefined]);
  } finally { rmSync(join(cfg.hub, 'projects.json'), { force: true }); }
});

test('R5-04: another list of moves than then, or a chat an older ACVX deleted whose times cannot be: you are asked, and nothing is guessed', () => {
  try {
    moved([['X', 'Y', '2001-01-01T00:00:00.000Z']]);
    const { id } = createChat(cfg, { cwd: P('A') });
    deleteChat(cfg, id);
    moved([['A', 'B', '2002-01-01T00:00:00.000Z']]);
    let chat = back(id);
    assert.deepEqual([chat.cwd, chat.placeAsk], [P('A'), [P('A'), P('B')]]);
    assert.throws(() => placeChat(cfg, id, P('Z')), (e) => e.status === 400);
    placeChat(cfg, id, P('B'));
    assert.deepEqual([loadChat(cfg, id).cwd, loadChat(cfg, id).placeAsk], [P('B'), undefined]);

    // 2.1.3 noted nothing; the move is said to be from before the chat was deleted, and would have taken it along
    moved([]);
    const old = createChat(cfg, { cwd: P('A') });
    old.createdAt = '2000-01-01T00:00:00.000Z';
    saveChat(cfg, old);
    deleteChat(cfg, old.id);
    for (const n of readdirSync(join(cfg.hub, 'trash', 'chats'))) if (n.endsWith('.moves')) rmSync(join(cfg.hub, 'trash', 'chats', n));
    moved([['A', 'B', '2001-01-01T00:00:00.000Z']]);
    chat = back(old.id);
    assert.deepEqual([chat.cwd, chat.placeAsk], [P('A'), [P('A'), P('B')]]);
  } finally { rmSync(join(cfg.hub, 'projects.json'), { force: true }); }
});

test('R5-04: nothing is sent in a chat whose folder is not known, until you say which', async (t) => {
  let ran = 0;
  const { server, token } = createAcmServer({ env, runTurn: async () => { ran += 1; return { ok: true, text: 'xong', vendorSessionId: 's' }; }, ensure: async (_, b) => b });
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  t.after(() => server.close());
  const post = async (id, what, body) => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api/chats/${id}/${what}`, { method: 'POST', headers: { 'x-acm-token': token, 'content-type': 'application/json' }, body: JSON.stringify(body) }); await r.text(); return r.status; };
  const chat = createChat(cfg, { cwd: root });
  for (const n of ['A', 'B']) mkdirSync(P(n), { recursive: true });
  Object.assign(chat, { cwd: P('A'), placeAsk: [P('A'), P('B')] });
  saveChat(cfg, chat);
  assert.deepEqual([await post(chat.id, 'send', { text: 'chào' }), ran], [409, 0]);
  assert.deepEqual([await post(chat.id, 'place', { cwd: root }), loadChat(cfg, chat.id).cwd], [400, P('A')]);
  assert.deepEqual([await post(chat.id, 'place', { cwd: P('B') }), loadChat(cfg, chat.id).cwd], [200, P('B')]);
  assert.deepEqual([await post(chat.id, 'send', { text: 'chào' }), ran], [200, 1]);
});

/* ---------- R5-07: a turn that was over ---------- */

const turnOf = (id, turn, more = {}) => { const chat = loadChat(cfg, id); chat.pendingTurn = { turn, at: Date.now(), text: 'việc', ...more }; saveChat(cfg, chat); };

test('R5-07: over is over, whatever came after it; what another turn says of a cut is not of this one', async () => {
  for (const n of [0, 60, 61, 1000]) {
    const id = fresh();
    turnOf(id, 'xong');
    appendChatTranscript(cfg, id, [say('việc', { turn: 'xong' }), { role: 'assistant', text: 'ok' }, say('việc khác', { turn: 'sau' }), { role: 'assistant', text: 'dở', cut: 'stopped' }, ...Array.from({ length: n }, (_, i) => say(String(i)))]);
    for (let i = 0; i < 2; i += 1) assert.deepEqual(await recoverInterrupted(cfg), []);
    assert.deepEqual([readChatTranscript(cfg, id).length, loadChat(cfg, id).interrupted, loadChat(cfg, id).pendingTurn], [4 + n, undefined, undefined], `${n} after it`);
  }
});

test('R5-07: a turn without its end is still asked about; ended again right after that was written, it is not written twice', async () => {
  const id = fresh('trước');
  turnOf(id, 'dở');
  await recoverInterrupted(cfg);
  assert.deepEqual([texts(id).slice(0, 2), readChatTranscript(cfg, id).at(-1).cut, loadChat(cfg, id).interrupted.text], [['trước', 'việc'], 'crashed', 'việc']);
  const n = texts(id).length;
  const chat = loadChat(cfg, id);
  delete chat.interrupted;
  saveChat(cfg, chat);
  turnOf(id, 'dở'); // the chat's own file did not get that far
  await recoverInterrupted(cfg);
  assert.deepEqual([texts(id).length, loadChat(cfg, id).interrupted.text], [n, 'việc']);
});
