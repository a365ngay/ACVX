/* The second copy of what was said in the chats: what it holds, what it says it holds, and that nothing good is lost for it. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, truncateSync, writeFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { checkCopy, compareCopy, copiesDir, copyChat, createCopies, dropCopy, readCopy, readManifest, restoreCopy } from '../src/chat-copies.mjs';
import { appendChatTranscript, branchChat, chatPaths, chatVersion, createChat, deleteChat, listChats, listTrash, loadChat, readChatTranscript, restoreChat, saveChat, setCompared } from '../src/chats.mjs';
import { fixClaudeCosts } from '../src/cost-fix.mjs';
import { initAcm } from '../src/profiles.mjs';
import { planProject } from '../src/project-pack.mjs';
import { relocateProject } from '../src/relocate.mjs';
import { planExport } from '../src/transfer.mjs';
import { createAcmServer } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const WORKER = fileURLToPath(new URL('fixtures/copies-worker.mjs', import.meta.url));
const FULL = Number(process.env.ACVX_ROUNDS) >= 100;
const box = makeSandbox();
const cfg = initAcm({ log: silent, env: box.env });
const sha = (data) => createHash('sha256').update(data).digest('hex');
const folder = (name) => { const d = join(box.root, name); mkdirSync(d, { recursive: true }); return d; };
const said = (from, n, long = 40) => Array.from({ length: n }, (_, i) => ({ ts: '2026-01-01T00:00:00.000Z', role: i % 2 ? 'assistant' : 'user', text: `tin ${from + i} ${'á'.repeat((from + i) * 7 % long)}` }));
const chat = (n = 0, long) => { const c = createChat(cfg, { cwd: folder('dự án'), title: 'chat' }); if (n) appendChatTranscript(cfg, c.id, said(0, n, long)); return c.id; };
const file = (id) => chatPaths(cfg, id).transcript;
const bytes = (id) => readFileSync(file(id));
const lines = (m, n = -1) => m.gens.at(n).pieces.filter((p) => !p.bad).reduce((s, p) => s + p.lines, 0);
const pieces = (id) => readdirSync(join(copiesDir(cfg), id)).filter((f) => f.endsWith('.gz'));
const plenty = async () => 1e12;
const room = { on: true, max: 1e9 };
const copies = (o = {}) => createCopies({ cfg: () => cfg, freeOn: plenty, ...o });
cfg.chatCopies = room;

test('B01-01: 100 chats, 100 000 messages: every copy is the chat to the byte, and what has none yet is counted', { timeout: 120_000 }, async () => {
  const ids = Array.from({ length: 100 }, () => chat(1000));
  const empty = chat();
  writeFileSync(file(empty), '');
  const c = copies();
  await c.tick();
  let v = await c.view();
  assert.deepEqual([v.count, v.messages, v.waiting, v.short, v.error, v.chats], [100, 100_000, 0, null, null, []]);
  for (const id of ids) {
    const got = await readCopy(cfg, id);
    assert.deepEqual([sha(got.data), got.messages, got.missing], [sha(bytes(id)), 1000, 0]);
  }
  // more is said: only that is waiting, and only that is written
  const wrote = v.wrote;
  for (const id of ids.slice(0, 10)) appendChatTranscript(cfg, id, said(1000, 2));
  v = await c.view();
  assert.deepEqual([v.messages, v.waiting], [100_000, 20]);
  for (const id of ids.slice(0, 10)) await c.touched(id);
  v = await c.view();
  assert.deepEqual([v.messages, v.waiting], [100_020, 0]);
  const whole = ids.slice(0, 10).reduce((s, id) => s + statSync(file(id)).size, 0);
  assert.ok(v.wrote - wrote < whole / 2, `${v.wrote - wrote} of ${whole}`);
  await c.close();
  for (const id of ids) { deleteChat(cfg, id); rmSync(join(copiesDir(cfg), id), { recursive: true }); }
});

test('B01-01: a last line cut short, zeros, a line that cannot be read: copied as they are, and not counted as messages', async () => {
  const id = chat(5);
  const whole = bytes(id);
  appendFileSync(file(id), '{"role":"user","text":"nửa');
  let m = await copyChat(cfg, id);
  assert.deepEqual([lines(m), sha((await readCopy(cfg, id)).data)], [5, sha(whole)], 'the half line is not in it');
  appendChatTranscript(cfg, id, said(5, 2)); // goes on a line of its own
  appendFileSync(file(id), Buffer.concat([Buffer.alloc(300), Buffer.from('\n')]));
  m = await copyChat(cfg, id);
  assert.deepEqual([lines(m), sha((await readCopy(cfg, id)).data), readChatTranscript(cfg, id).length], [7, sha(bytes(id)), 7]);
  const back = await restoreCopy(cfg, id);
  assert.deepEqual([back.messages, sha(bytes(back.id)), readChatTranscript(cfg, back.id)], [7, sha(bytes(id)), readChatTranscript(cfg, id)]);
  // nothing but zeros is no history, and does not take the place of one
  writeFileSync(file(id), Buffer.alloc(statSync(file(id)).size));
  m = await copyChat(cfg, id);
  assert.deepEqual([m.gens.length, lines(m)], [1, 7]);
  const none = chat();
  writeFileSync(file(none), Buffer.alloc(50));
  assert.equal(await copyChat(cfg, none), null);
});

test('lines longer than a piece, and pieces that are full: they are written once', async () => {
  const id = chat();
  appendChatTranscript(cfg, id, [{ role: 'user', text: 'x'.repeat(900_000) }, ...said(0, 3000, 400)]);
  const first = await copyChat(cfg, id);
  assert.ok(first.gens[0].pieces.length > 3);
  const files = pieces(id);
  appendChatTranscript(cfg, id, said(3000, 1));
  const m = await copyChat(cfg, id);
  assert.equal(files.filter((f) => !pieces(id).includes(f)).length, 1, 'only the last one was replaced');
  assert.deepEqual([pieces(id).length, sha((await readCopy(cfg, id)).data)], [m.gens[0].pieces.length, sha(bytes(id))]);
});

test('B01-02: ended at any step: the copy is the one before or the new one, whole, and the chat is untouched', { timeout: 180_000 }, async () => {
  const run = (id, step) => new Promise((ok) => { execFile(process.execPath, ['--no-warnings', WORKER, id, ...(step ? [String(step)] : [])], { env: box.env }, (error, out) => ok(out)); });
  const make = async () => { const id = chat(); appendChatTranscript(cfg, id, said(0, 1500, 300)); await copyChat(cfg, id); const was = sha(bytes(id)); appendChatTranscript(cfg, id, said(1500, 2500, 300)); return { id, was, now: sha(bytes(id)) }; };
  const steps = Number(await run((await make()).id));
  assert.ok(steps >= 7, `${steps} steps`);
  const at = Array.from({ length: steps }, (_, i) => i + 1).filter((n) => FULL || n <= 2 || n > steps - 4);
  await Promise.all(at.map(async (step) => {
    const { id, was, now } = await make();
    await run(id, step);
    const got = await readCopy(cfg, id);
    assert.deepEqual([[was, now].includes(sha(got.data)), got.missing, sha(bytes(id))], [true, 0, now], `step ${step}`);
    assert.equal(sha(got.data) === now, step > steps - 2, `step ${step}: it is said to be there only when it is`);
    const m = await copyChat(cfg, id);
    assert.deepEqual([sha((await readCopy(cfg, id)).data), pieces(id).length, m.gens.length], [now, m.gens[0].pieces.length, 1], 'the next one goes on, and nothing is left over');
  }));
});

test('B01-02: a piece that is damaged is found, not counted on, and made again from the chat where that still has it', async () => {
  const id = chat();
  appendChatTranscript(cfg, id, said(0, 3000, 400));
  const c = copies();
  await c.touched(id);
  const all = lines(readManifest(cfg, id));
  const hurt = (n) => { const p = readManifest(cfg, id).gens[0].pieces[n]; const f = join(copiesDir(cfg), id, `${p.from}-${p.sha.slice(0, 16)}.gz`); const b = readFileSync(f); b[b.length >> 1] ^= 255; writeFileSync(f, b); return p; };
  hurt(1);
  assert.deepEqual(await c.check(id), { bad: 1, left: 0, differed: 0, differs: 0 });
  assert.deepEqual(await c.check(id), { bad: 0, left: 0, differed: 0, differs: 0 });
  assert.equal(sha((await readCopy(cfg, id)).data), sha(bytes(id)));
  // the chat is gone as well: what is left is given back, and what is not is said
  const p = hurt(1);
  rmSync(file(id));
  assert.deepEqual([(await checkCopy(cfg, id)).bad, lines(readManifest(cfg, id))], [1, all - p.lines]);
  const back = await restoreCopy(cfg, id);
  assert.deepEqual([back.messages, back.missing, readChatTranscript(cfg, back.id).length], [all - p.lines, p.lines, all - p.lines]);
  // a manifest that says nonsense counts as none; the copy before it is used, else nothing is claimed
  writeFileSync(join(copiesDir(cfg), id, 'manifest.json'), '{"v":1,');
  assert.equal(lines(readManifest(cfg, id)), all - p.lines);
  for (const f of ['manifest.json', 'manifest.json.bak']) writeFileSync(join(copiesDir(cfg), id, f), '{"v":1,"gens":[{"pieces":[{"sha":"../../x","from":0,"to":9}]}]}');
  assert.equal(readManifest(cfg, id), null);
  await assert.rejects(restoreCopy(cfg, id), /không còn tin nào/);
});

test('B01-02: no room, by your limit or on the disk: the copy before stays good, it is said, and it goes on when there is room', async () => {
  const id = chat(200);
  let free = 1e12;
  const c = copies({ freeOn: async () => free });
  await c.tick();
  const was = sha(bytes(id));
  appendChatTranscript(cfg, id, said(200, 5));
  for (const [set, why] of [[() => { free = 1e6; }, 'disk'], [() => { free = 1e12; cfg.chatCopies = { on: true, max: 250e6 }; }, 'quota']]) {
    set();
    const full = why === 'quota' ? createCopies({ cfg: () => ({ ...cfg, get chatCopies() { return cfg.chatCopies; } }), freeOn: async () => 1e12 }) : c;
    if (why === 'quota') { // copies of others take all of it
      const other = join(copiesDir(cfg), 'aaaaaaaa');
      mkdirSync(other);
      writeFileSync(join(other, 'manifest.json'), JSON.stringify({ v: 1, id: 'aaaaaaaa', title: null, cwd: null, ino: '0:0', size: 9, at: 1, gens: [{ at: 1, pieces: [{ from: 0, to: 9, sha: 'a'.repeat(64), lines: 1, size: 250e6 }] }] }));
    }
    await full.touched(id);
    const v = await full.view({ all: true });
    assert.deepEqual([v.short, v.chats.find((x) => x.id === id).waiting, sha((await readCopy(cfg, id)).data)], [why, 5, was], why);
  }
  rmSync(join(copiesDir(cfg), 'aaaaaaaa'), { recursive: true });
  cfg.chatCopies = room;
  const d = copies();
  await d.touched(id);
  assert.deepEqual([(await d.view()).short, sha((await readCopy(cfg, id)).data)], [null, sha(bytes(id))]);
  // the disk is full in the middle of it
  appendChatTranscript(cfg, id, said(205, 1));
  const good = sha((await readCopy(cfg, id)).data);
  for (const step of ['piece <', 'manifest <']) await assert.rejects(copyChat(cfg, id, { at: (s) => { if (s === step) throw Object.assign(new Error('x'), { code: 'ENOSPC' }); } }), { code: 'ENOSPC' });
  assert.equal(sha((await readCopy(cfg, id)).data), good);
});

test('the chat was cut short, emptied or lost: the fuller copy stays however long it takes, and is restored beside it', async () => {
  const id = chat(3000);
  let time = Date.now();
  const c = copies({ now: () => time });
  await c.tick();
  const was = sha(bytes(id));
  truncateSync(file(id), statSync(file(id)).size >> 1);
  appendChatTranscript(cfg, id, said(9000, 3));
  await c.tick();
  time += 400 * 86_400_000;
  appendChatTranscript(cfg, id, said(9003, 1));
  await c.tick();
  const v = await c.view();
  const mine = v.chats.find((x) => x.id === id);
  assert.equal(mine.older.length, 1);
  assert.equal(mine.older[0].messages, 3000);
  const now = sha(bytes(id));
  const back = await c.restore(id, mine.older[0].n);
  assert.deepEqual([back.messages, sha(bytes(back.id)), sha(bytes(id))], [3000, was, now]);
  assert.deepEqual([loadChat(cfg, back.id).copyOf.id, loadChat(cfg, back.id).vendors, loadChat(cfg, back.id).cwd], [id, {}, loadChat(cfg, id).cwd]);
  await c.drop(id, mine.older[0].n);
  assert.equal((await c.view()).chats.find((x) => x.id === id), undefined);
  assert.equal(sha((await readCopy(cfg, id)).data), now);
  assert.throws(() => dropCopy(cfg, id, 0), /Không có bản sao/, 'never the only one, this way');
  // emptied, then gone with its .json: the copy says whose it was
  writeFileSync(file(id), '');
  await c.tick();
  assert.equal((await c.view()).chats.find((x) => x.id === id).less, lines(readManifest(cfg, id)));
  for (const f of [file(id), chatPaths(cfg, id).meta, `${chatPaths(cfg, id).meta}.bak`]) rmSync(f, { force: true });
  await c.tick();
  const lost = (await c.view()).chats.find((x) => x.id === id);
  assert.deepEqual([lost.gone, lost.title], [true, 'chat']);
  assert.ok(!listChats(cfg).some((x) => x.id === id), 'it does not come back by itself');
  const again = await c.restore(id);
  assert.deepEqual([sha(bytes(again.id)), loadChat(cfg, again.id).title], [now, 'chat']);
});

test('ACVX itself rewrote the history (costs of an older version): one new generation, and the old one goes after a while', async () => {
  const id = chat();
  appendChatTranscript(cfg, id, [...said(0, 4), { role: 'assistant', provider: 'claude', cost: 1, text: 'a' }, { role: 'assistant', provider: 'claude', cost: 3, text: 'b' }]);
  let time = Date.now();
  const c = copies({ now: () => time });
  await c.tick();
  fixClaudeCosts(cfg);
  await c.tick();
  assert.deepEqual([readManifest(cfg, id).gens.length, (await c.view()).chats.find((x) => x.id === id), sha((await readCopy(cfg, id)).data)], [2, undefined, sha(bytes(id))]);
  time += 31 * 86_400_000;
  appendChatTranscript(cfg, id, said(6, 1));
  await c.tick();
  assert.deepEqual([readManifest(cfg, id).gens.length, pieces(id).length], [1, 1]);
});

test('B01-03: a deleted chat keeps its copy in the trash, comes back with it, and is not brought back once it is gone from there', async () => {
  const [a, b] = [chat(30), chat(30)];
  const c = copies();
  await c.tick();
  deleteChat(cfg, a); deleteChat(cfg, b);
  await c.tick();
  let v = await c.view();
  assert.deepEqual([v.chats.filter((x) => [a, b].includes(x.id)), existsSync(join(copiesDir(cfg), a))], [[], true], 'nothing is the matter with it');
  restoreChat(cfg, listTrash(cfg).find((t) => t.id === a).key);
  for (const f of readdirSync(join(cfg.hub, 'trash', 'chats'))) if (f.includes(b)) rmSync(join(cfg.hub, 'trash', 'chats', f)); // gone for good
  await c.tick(); await c.tick();
  assert.deepEqual([existsSync(join(copiesDir(cfg), a)), readManifest(cfg, a).trashed, existsSync(join(copiesDir(cfg), b))], [true, undefined, false]);
  assert.ok(!listChats(cfg).some((x) => x.id === b));
});

test('B01-03: a branch has a copy of its own; packs do not carry the copies; the chat follows its project', async () => {
  const id = chat(40);
  const c = copies();
  await c.tick();
  const branch = branchChat(cfg, loadChat(cfg, id), 10);
  await c.tick();
  assert.deepEqual([lines(readManifest(cfg, branch.id)), lines(readManifest(cfg, id))], [10, 40]);
  const names = [...planExport(cfg, { native: true }).entries, ...planProject(cfg, folder('dự án')).entries].map((e) => `${e.name} ${e.file ?? ''}`);
  assert.deepEqual([names.filter((n) => /chat-copies/.test(n)), names.some((n) => n.includes(`${id}.jsonl`))], [[], true]);
  const [from, to] = [folder('đi'), folder('đến')];
  const mine = loadChat(cfg, id); mine.cwd = from; saveChat(cfg, mine);
  appendChatTranscript(cfg, id, said(40, 1)); await c.tick();
  await relocateProject(cfg, from, to);
  for (const f of [file(id), chatPaths(cfg, id).meta, `${chatPaths(cfg, id).meta}.bak`]) rmSync(f, { force: true });
  assert.equal(loadChat(cfg, (await restoreCopy(cfg, id)).id).cwd, to, 'also for a chat that was lost since');
});

test('a chat lost after its project was moved goes to the new folder, were the move in the very millisecond of the copy', async () => {
  for (const apart of [0, 1]) {
    const [from, to] = [folder(`đi ${apart}`), folder(`đến ${apart}`)];
    const { id } = createChat(cfg, { cwd: from });
    appendChatTranscript(cfg, id, said(0, 1));
    await copyChat(cfg, id);
    await relocateProject(cfg, from, to, { now: new Date(readManifest(cfg, id).at + apart) });
    for (const f of [file(id), chatPaths(cfg, id).meta, `${chatPaths(cfg, id).meta}.bak`]) rmSync(f, { force: true });
    assert.equal(loadChat(cfg, (await restoreCopy(cfg, id)).id).cwd, to, `${apart} ms`);
  }
});

test('turned off: nothing new is copied, what there is can be checked and restored; two ACVX do not work on it at once', async () => {
  const id = chat(20);
  const [c, d] = [copies(), copies()];
  await Promise.all([c.tick(), d.tick(), c.touched(id), d.touched(id)]);
  await c.tick();
  assert.equal(sha((await readCopy(cfg, id)).data), sha(bytes(id)));
  cfg.chatCopies = { on: false };
  appendChatTranscript(cfg, id, said(20, 2));
  await c.tick(); await c.touched(id);
  const v = await c.view({ all: true });
  assert.deepEqual([v.on, v.chats.find((x) => x.id === id).waiting, (await c.check(id)).bad, (await c.restore(id)).messages], [false, 2, 0, 20]);
  cfg.chatCopies = room;
});

const swap = (id, at, text) => { // in the file itself: the same size, the same file
  const fd = openSync(file(id), 'r+');
  try { writeSync(fd, Buffer.from(text), 0, Buffer.byteLength(text), at); } finally { closeSync(fd); }
};

test('F07-01, 02, 03: something else wrote in the chat\'s file, at its beginning, middle or end, and left its size: it is seen, also when ACVX adds to it right after', { timeout: 60_000 }, async () => {
  for (const [name, part] of Object.entries({ beginning: 0, middle: 0.5, end: 0.999 })) for (const then of ['nothing more', 'a turn']) {
    const id = chat(9000, 500);
    const c = copies();
    await c.touched(id);
    const [was, size, ino] = [sha(bytes(id)), statSync(file(id)).size, statSync(file(id)).ino];
    assert.ok(pieces(id).length > 5);
    const at = bytes(id).indexOf('"tin ', Math.floor(size * part) - 200) + 1;
    swap(id, at, 'BBB');
    assert.deepEqual([statSync(file(id)).size, statSync(file(id)).ino], [size, ino]);
    const said_ = `${name}, then ${then}`;
    let v = await c.view({ all: true });
    assert.equal(v.chats.find((x) => x.id === id).unsure, true, `${said_}: not said to be protected before it was looked at`);
    if (then === 'a turn') appendChatTranscript(cfg, id, said(9000, 2));
    await c.touched(id);
    const got = await readCopy(cfg, id);
    assert.deepEqual([sha(got.data), got.missing], [sha(bytes(id)), 0], said_);
    v = await c.view();
    const mine = v.chats.find((x) => x.id === id);
    assert.deepEqual([mine.unsure, mine.waiting, mine.older.map((g) => g.changed)], [false, 0, [true]], `${said_}: the one before it is offered`);
    assert.equal(sha((await readCopy(cfg, id, 0)).data), was, said_);
    // only what is different was written again
    const [a, b] = readManifest(cfg, id).gens.map((g) => new Set(g.pieces.map((p) => p.sha)));
    assert.ok([...b].filter((x) => !a.has(x)).length <= 2, said_);
  }
});

test('F07: what only ACVX added is not read again; a stranger\'s line, or a day, makes it compare the whole chat', async () => {
  const id = chat(9000, 500);
  let time = Date.now();
  let read = 0;
  const go = () => copyChat(cfg, id, { now: () => time, at: (s) => { if (s === 'compare') read += 1; } });
  await go();
  assert.equal(read, 1);
  for (let i = 0; i < 5; i += 1) { appendChatTranscript(cfg, id, said(9000 + i, 1)); await go(); }
  await go();
  assert.equal(read, 1, 'five turns, and nothing new');
  appendFileSync(file(id), `${JSON.stringify(said(1, 1)[0])}\n`);
  await go();
  assert.equal(read, 2, 'another program added to it');
  time += 25 * 3_600_000;
  appendChatTranscript(cfg, id, said(9100, 1));
  await go();
  assert.equal(read, 3, 'once a day');
  assert.equal(sha((await readCopy(cfg, id)).data), sha(bytes(id)));
});

test('F07: somebody writes in the file while it is compared: nothing is kept of that, and the next round has it right', async () => {
  const id = chat(9000, 500);
  await copyChat(cfg, id);
  const was = JSON.stringify(readManifest(cfg, id));
  swap(id, bytes(id).indexOf('"tin 8') + 1, 'BBB');
  await copyChat(cfg, id, { at: (s) => { if (s === 'piece <') swap(id, bytes(id).indexOf('"tin 1') + 1, 'CCC'); } });
  assert.equal(JSON.stringify(readManifest(cfg, id)), was);
  await copyChat(cfg, id);
  assert.equal(sha((await readCopy(cfg, id)).data), sha(bytes(id)));
  // ACVX itself adding to it meanwhile is no such thing
  let once = true;
  appendChatTranscript(cfg, id, said(1, 1));
  await copyChat(cfg, id, { at: (s) => { if (s === 'piece <' && once) { once = false; appendChatTranscript(cfg, id, said(2, 1)); } } });
  assert.equal(readManifest(cfg, id).gens.at(-1).pieces.at(-1).to < statSync(file(id)).size, true);
  await copyChat(cfg, id);
  assert.equal(sha((await readCopy(cfg, id)).data), sha(bytes(id)));
});

test('F07-06: deleted for good while it is being copied, turned on or off: it comes back nowhere', async () => {
  for (const on of [true, false]) {
    const id = chat(3000, 300);
    const c = copies();
    const gone = () => { deleteChat(cfg, id); for (const f of readdirSync(join(cfg.hub, 'trash', 'chats'))) if (f.includes(id)) rmSync(join(cfg.hub, 'trash', 'chats', f)); };
    let once = true;
    await copyChat(cfg, id, { at: (s) => { if (s === 'manifest <' && once) { once = false; gone(); } } });
    assert.equal(once, false);
    assert.equal((await c.view({ all: true })).chats.find((x) => x.id === id), undefined, 'and is not offered as a lost one');
    cfg.chatCopies = { ...room, on };
    try { await c.tick(); } finally { cfg.chatCopies = room; }
    assert.deepEqual([existsSync(join(copiesDir(cfg), id)), existsSync(join(copiesDir(cfg), `${id}.trashed`)), listChats(cfg).some((x) => x.id === id)], [false, false, false], `on: ${on}`);
  }
});

test('F07-07: two ACVX copy the same chats at the same time, while both add to them: no list and no piece is lost', { timeout: 60_000 }, async () => {
  const ids = Array.from({ length: 6 }, () => chat(400, 300));
  const run = () => new Promise((ok) => { execFile(process.execPath, ['--no-warnings', WORKER, 'both', ids.join()], { env: process.env }, (e, out, err) => ok({ code: e?.code ?? 0, out, err })); });
  for (const r of await Promise.all([run(), run()])) assert.equal(r.code, 0, r.err);
  await copies().tick();
  for (const id of ids) {
    const got = await readCopy(cfg, id);
    assert.deepEqual([sha(got.data), got.missing, readChatTranscript(cfg, id).length], [sha(bytes(id)), 0, 400 + 2 * 15]);
    const used = new Set(readManifest(cfg, id).gens.flatMap((g) => g.pieces.map((p) => `${p.from}-${p.sha.slice(0, 16)}.gz`)));
    assert.deepEqual(pieces(id).sort(), [...used].sort());
  }
});

test('over HTTP: a turn is copied after it ended, the page sees it, restores it beside the chat, and sets the limit', async () => {
  const { server, token, stopAll } = createAcmServer({ env: box.env, ensure: async (_, b) => b, runTurn: async () => ({ ok: true, text: 'câu trả lời', vendorSessionId: 's' }) });
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  const api = async (path, method = 'GET', body) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, { method, headers: { 'x-acm-token': token, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return [r.status, await r.json().catch(async () => null)];
  };
  try {
    // F14-01: nobody gets it without asking, also not who comes from an older version
    const off = (await api('storage/copies'))[1];
    assert.deepEqual([off.on, off.waiting, off.none > 0], [false, 0, true]);
    assert.equal((await api('storage/copies', 'PATCH', { on: true }))[1].on, true);
    const id = chat();
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api/chats/${id}/send`, { method: 'POST', headers: { 'x-acm-token': token, 'content-type': 'application/json' }, body: JSON.stringify({ text: 'câu hỏi' }) });
    await r.text();
    for (let i = 0; i < 100 && !readManifest(cfg, id); i += 1) await new Promise((ok) => { setTimeout(ok, 20); });
    const [, all] = await api('storage/copies?all=1');
    const mine = all.chats.find((c) => c.id === id);
    assert.deepEqual([mine.messages, mine.waiting, mine.gone], [readChatTranscript(cfg, id).length, 0, false]);
    const [ok, back] = await api(`storage/copies/${id}/restore`, 'POST', {});
    assert.deepEqual([ok, back.messages, readChatTranscript(cfg, back.id)], [200, mine.messages, readChatTranscript(cfg, id)]);
    assert.deepEqual((await api(`storage/copies/${id}/check`, 'POST', {}))[1], { bad: 0, left: 0, differed: 0, differs: 0 });
    assert.deepEqual((await api('storage/copies', 'PATCH', { on: false, max: 250e6 }))[1].max, 250e6);
    assert.equal((await api('storage/copies'))[1].on, false);
    for (const [path, method, body] of [['storage/copies', 'PATCH', { max: 1 }], [`storage/copies/${id}/restore`, 'POST', { n: -3 }]]) assert.equal((await api(path, method, body))[0], 400);
    assert.notEqual((await api('storage/copies/..%2F..%2Fchats', 'DELETE'))[0], 200);
    assert.ok((await api('storage?use=1'))[1].use.copies > 0);
    await api('storage/copies', 'PATCH', { on: true, max: 1e9 });
  } finally { await stopAll(1000); server.closeAllConnections(); await new Promise((ok) => { server.close(ok); }); }
});
test('reviewer failed write retry',async()=>{
const id=chat(9000,500);await copyChat(cfg,id);
swap(id,bytes(id).indexOf('"tin 8')+1,'BBB');
await assert.rejects(copyChat(cfg,id,{space:async()=>{throw Error('quota')}}),/quota/);
await copyChat(cfg,id);
assert.equal(sha((await readCopy(cfg,id)).data),sha(bytes(id)));
})
test('reviewer disk',async()=>{
let free=1e12;const id=chat(9000,500),c=copies({freeOn:async()=>free});
await c.touched(id); swap(id,bytes(id).indexOf('"tin 8')+1,'BBB');
free=1e6;await c.touched(id);assert.equal((await c.view()).short,'disk');
free=1e12;await c.touched(id);await c.touched(id);
console.log((await c.view({all:true})).chats.find(x=>x.id===id),await c.check(id));
assert.equal(sha((await readCopy(cfg,id)).data),sha(bytes(id)));
})

/*
 * Review 2, N03: a copy that could not be written must not leave the chat as "compared". Each case: a chat that is
 * copied, then changed where its size stays (so only its bytes tell), then a copy that fails in its own way, then
 * copies that work. The copy must be the chat to the byte, and until it is, nothing may say that it is.
 */
const spots = { 'the beginning': 8, 'the middle': 4500, 'the end': 8990 };
const change = (id, n) => swap(id, bytes(id).indexOf(`"tin ${n} `) + 1, 'BBB');
const exact = async (id, why) => assert.equal(sha((await readCopy(cfg, id)).data), sha(bytes(id)), why);
const fails = {
  'no room left in what copies may take': (id) => assert.rejects(copyChat(cfg, id, { space: async () => { throw Object.assign(new Error('quota'), { room: 'quota' }); } }), /quota/),
  'a disk that is full when a piece is written': (id) => assert.rejects(copyChat(cfg, id, { at: (s) => { if (s === 'piece <') throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }); } }), /ENOSPC/),
  'an error after a piece is written': (id) => assert.rejects(copyChat(cfg, id, { at: (s) => { if (s === 'piece >') throw new Error('EIO'); } }), /EIO/),
  'an error when the list is written': (id) => assert.rejects(copyChat(cfg, id, { at: (s) => { if (s === 'manifest <') throw new Error('EIO'); } }), /EIO/),
};

test('N03: a chat changed where its size stays, and a copy that fails: the next copy is the chat to the byte, wherever the change and whatever failed', { timeout: 300_000 }, async (t) => {
  for (const [where, n] of Object.entries(spots)) for (const [how, fail] of Object.entries(fails)) await t.test(`${where}, ${how}`, async () => {
    const id = chat(9000, 500);
    await copyChat(cfg, id);
    change(id, n);
    await fail(id);
    assert.equal((await compareCopy(cfg, id)).differ > 0, true, 'what is written down is still the copy of before, and is told to differ');
    await copyChat(cfg, id);
    await exact(id, 'the first copy that works');
    await copyChat(cfg, id);
    await exact(id, 'and the one after');
    const m = readManifest(cfg, id);
    assert.deepEqual([m.gens.length, m.gens[0].changed, lines(m, 0)], [2, true, 9000], 'the copy of before is kept beside it, whole');
    assert.deepEqual([(await checkCopy(cfg, id)).bad, await compareCopy(cfg, id)], [0, { pieces: m.gens.at(-1).pieces.length, differ: 0, beyond: 0 }]);
  });
});

test('N03: the same through the keeper of the copies: what it tells is true before, while and after the disk is short', { timeout: 120_000 }, async () => {
  let free = 1e12;
  const id = chat(9000, 500);
  const c = copies({ freeOn: async () => free });
  const mine = async () => (await c.view({ all: true })).chats.find((x) => x.id === id);
  await c.touched(id);
  change(id, 8);
  assert.equal((await mine()).unsure, true, 'changed and not looked at yet');
  free = 1e6;
  await c.touched(id);
  assert.deepEqual([(await c.view()).short, (await mine()).unsure], ['disk', true], 'no room: it is not said to be protected');
  await c.touched(id);
  assert.equal((await mine()).unsure, true, 'and not after a second try either');
  // asked to check while there is no room: whole, but not what the chat says, and it says so
  const r = await c.check(id);
  assert.deepEqual([r.bad, r.left, r.differed > 0, r.differs > 0], [0, 0, true, true]);
  free = 1e12;
  await c.touched(id);
  await exact(id, 'room again');
  assert.deepEqual([(await mine()).unsure, (await c.view()).short, await c.check(id)], [false, null, { bad: 0, left: 0, differed: 0, differs: 0 }]);
  // and more is said: only that is written, as before
  const { wrote } = await c.view();
  appendChatTranscript(cfg, id, said(9000, 2));
  await c.touched(id);
  await exact(id, 'what was added');
  assert.ok((await c.view()).wrote - wrote < statSync(file(id)).size / 10, 'not the whole chat again');
  await c.close();
});

test('N03: after ACVX starts again nothing is remembered, and the copy is still made right', { timeout: 120_000 }, async () => {
  const id = chat(9000, 500);
  await copyChat(cfg, id);
  change(id, 4500);
  await fails['no room left in what copies may take'](id);
  // another ACVX, with what is on the disk and nothing else
  const c = copies();
  await c.touched(id);
  await exact(id, 'a keeper that knows nothing');
  setCompared(cfg, id, null);
  await copyChat(cfg, id);
  await exact(id, 'nothing in memory at all');
  await c.close();
});

test('N03: a copy written by 2.1.0 that says it has seen the chat is compared whole once, and put right', { timeout: 120_000 }, async () => {
  const id = chat(9000, 500);
  await copyChat(cfg, id);
  // what 2.1.0 left: the pieces of before, and a list that says it has seen the file as it is now
  change(id, 8);
  const f = join(copiesDir(cfg), id, 'manifest.json');
  const old = JSON.parse(readFileSync(f, 'utf8'));
  delete old.rule;
  old.seen = chatVersion(cfg, id).key;
  old.verified = Date.now();
  writeFileSync(f, JSON.stringify(old));
  const c = copies();
  const mine = async () => (await c.view({ all: true })).chats.find((x) => x.id === id);
  assert.equal((await mine()).unsure, true, 'what it says it has seen does not count');
  await c.tick();
  await exact(id, 'compared with the chat, and copied again');
  assert.deepEqual([(await mine()).unsure, readManifest(cfg, id).rule >= 2, readManifest(cfg, id).gens.length], [false, true, 2]);
  // one that was right all along is compared too, and nothing of it is written again
  const fine = chat(2000, 500);
  await copyChat(cfg, fine);
  const g = join(copiesDir(cfg), fine, 'manifest.json');
  const was = JSON.parse(readFileSync(g, 'utf8'));
  delete was.rule;
  writeFileSync(g, JSON.stringify(was));
  const had = pieces(fine).sort();
  const d = copies();
  await d.tick();
  assert.deepEqual([pieces(fine).sort(), readManifest(cfg, fine).gens.length, readManifest(cfg, fine).rule >= 2], [had, 1, true]);
  await exact(fine, 'still the chat');
  await c.close();
  await d.close();
});

test('N03: with copies turned off a check still tells that the copy is not the chat any more, and writes nothing', { timeout: 60_000 }, async () => {
  const id = chat(3000, 500);
  const c = copies();
  await c.touched(id);
  change(id, 8);
  cfg.chatCopies = { on: false, max: 1e9 };
  try {
    const had = [pieces(id).sort(), readFileSync(join(copiesDir(cfg), id, 'manifest.json'), 'utf8').replace(/"checked": (\d+|null)/, '')];
    const r = await c.check(id);
    assert.deepEqual([r.bad, r.differed > 0, r.differs], [0, true, r.differed]);
    assert.deepEqual([pieces(id).sort(), readFileSync(join(copiesDir(cfg), id, 'manifest.json'), 'utf8').replace(/"checked": (\d+|null)/, '')], had);
  } finally { cfg.chatCopies = room; await c.close(); }
});

test('N03: a chat deleted while its copy is tried again, and a copy asked for that is not there', { timeout: 60_000 }, async () => {
  const id = chat(3000, 500);
  const c = copies();
  await c.touched(id);
  change(id, 8);
  await fails['no room left in what copies may take'](id);
  const before = sha((await readCopy(cfg, id)).data);
  rmSync(file(id));
  await c.touched(id);
  assert.equal(sha((await readCopy(cfg, id)).data), before, 'the copy is all there is, and stays');
  await assert.rejects(c.check('0123abcd'), (e) => e.status === 404);
  await c.close();
});

test('R4-01: a successful ACVX append survives a suspended cut', async () => {
  const { cutChatTranscript } = await import('../src/chats.mjs');
  const { execFileSync } = await import('node:child_process');
  const fs = (await import('node:fs')).default;
  const { syncBuiltinESMExports } = await import('node:module');
  const id = chat(3), p = chatPaths(cfg, id), rename = fs.renameSync;
  const moduleURL = new URL('../src/chats.mjs', import.meta.url).href;
  let committed = false;
  fs.renameSync = function (a, b) {
    if (b === p.transcript && !committed) {
      const child = `import {appendChatTranscript} from ${JSON.stringify(moduleURL)};
        appendChatTranscript(JSON.parse(process.argv[1]), process.argv[2], [{role:'user',text:'r4-child'}]);`;
      execFileSync(process.execPath, ['--input-type=module', '-e', child, JSON.stringify(cfg), id], {timeout:15000});
      committed = readFileSync(b,'utf8').includes('r4-child');
    }
    return rename(a,b);
  };
  syncBuiltinESMExports();
  try { cutChatTranscript(cfg,id,1); }
  finally { fs.renameSync = rename; syncBuiltinESMExports(); }
  assert.ok(committed);
  assert.ok([p.transcript,p.rewound].some(f => existsSync(f) && readFileSync(f,'utf8').includes('r4-child')), 'committed message disappeared');
});

test('R4-01: refuse a destructive cut if the lock cannot open', async () => {
  const { cutChatTranscript } = await import('../src/chats.mjs');
  const id = chat(3), before = bytes(id);
  const lock = join(cfg.hub,'locks','history-'+id[0]+'.lock');
  const fs = (await import('node:fs')).default;
  fs.renameSync(lock,lock+'.saved');
  try {
    mkdirSync(lock);
    try { cutChatTranscript(cfg,id,1); } catch { /* a refusal is safe */ }
    assert.ok(bytes(id).equals(before),'cut without a usable lock');
  } finally {
    fs.rmdirSync(lock);
    fs.renameSync(lock+'.saved',lock);
  }
});
