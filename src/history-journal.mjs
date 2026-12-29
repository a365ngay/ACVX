/*
 * What still has to go into a chat's history (chats.mjs), and how it gets there in order and once. It lies beside the chats:
 *   chat-left/<id>.cut-<size>       the file a history was before it was cut, which was read up to <size>
 *   chat-left/<id>.add-<n>-<hex>    messages a program could not write into the history; <n> goes up in each chat
 *   chat-left/put/<either name>     how far bringing that one in has got (below)
 *   chat-left/aside/<that name>.<hex>  one of those that you did not want back. Nothing reads it either. Also the file from
 *                                   before a cut in which somebody changed what was there already, meanwhile: whole
 *   chat-left/doubt/<either name>   one of which nobody can be sure whether it was in already. Nothing reads it: it is
 *                                   there so that no message is gone for good by a wrong guess
 *
 * The same text can be two messages, so what the history says alone does not tell whether one of these is in it. Before a
 * byte of one goes in, its note says where: { at, sha } the size and the sum of the history until then, { from } what part
 * of it is still to go in, { glue } whether a line break goes before it. Whoever comes after a program that died there
 * compares what stands at that very place, and adds what is missing. { done } is written only when it is in and cannot
 * be taken away. The note of a cut also has { prefix }, the sum of what was read when it was cut: that part of the file
 * is not to change, and when it did, the file is kept.
 *
 * An ACVX up to 2.1.3 wrote no note. It took them in the order of their names and took each away before the next, so only
 * the first by name can be in the history, whole or in part. It is taken to be when the end of the history is how it
 * begins AND the history was written to since it was left; else it goes in whole. A name of this version has 16 digits:
 * without a note nothing of that one is in.
 */
import { appendFileSync, closeSync, existsSync, linkSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, truncateSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { basename, dirname, join } from 'node:path';

import { ensureDir, sameFile, writeFileAtomic } from './fsx.mjs';

export const leftDir = (transcript) => join(dirname(dirname(transcript)), 'chat-left');
const DIGITS = 16;
const padded = (n) => String(n).padStart(DIGITS, '0');
const noteOf = (left) => join(dirname(left.file), 'put', left.name);
const sum = (data) => createHash('sha256').update(data).digest('hex');

function bytesOf(file) {
  try { return readFileSync(file); } catch (error) { if (error.code !== 'ENOENT') throw error; return Buffer.alloc(0); }
}

/** What is there for this history, by name. */
export function leftOf(transcript) {
  const dir = leftDir(transcript);
  const mine = new RegExp(`^${basename(transcript, '.jsonl')}\\.(?:cut-(\\d+)|add-(\\d+)-[0-9a-f]+)$`);
  let names;
  try { names = readdirSync(dir); } catch (error) { if (error.code !== 'ENOENT') throw error; return []; }
  return names.map((name) => mine.exec(name)).filter(Boolean).sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([name, cut, add]) => ({ name, file: join(dir, name), ...(cut ? { cut: Number(cut) } : { add: Number(add) }), noted: (cut ?? add).length === DIGITS }));
}

/** The chats that have something there. Not a file that a program was still writing when it died: it never got its name, and nothing reads it. */
export function leftIds(hub) {
  let names;
  try { names = readdirSync(join(hub, 'chat-left')); } catch { return []; }
  return [...new Set(names.map((n) => /^([^.]+)\.(?:cut-\d+|add-\d+-[0-9a-f]+)$/.exec(n)?.[1]).filter(Boolean))];
}

/** The name of one that is kept in doubt: whose it is, and what it was called; a second one of that name has more behind it. */
export const DOUBT = /^([0-9a-f]{8})\.(?:cut-\d+|add-\d+-[0-9a-f]+)(?:\.[0-9a-f]{8})?$/;
/** What is kept because nobody can be sure whether it was in the history already: [{ id, name, file }]. Only you can tell. */
export function doubts(hub) {
  const dir = join(hub, 'chat-left', 'doubt');
  let names;
  try { names = readdirSync(dir); } catch (error) { if (error.code !== 'ENOENT') throw error; return []; }
  return names.flatMap((name) => { const id = DOUBT.exec(name)?.[1]; return id ? [{ id, name, file: join(dir, name) }] : []; });
}

/** The file of one kept in doubt, by its name; null when there is none for this chat. */
function doubtOf(transcript, name) {
  const is = DOUBT.exec(name);
  const file = join(leftDir(transcript), 'doubt', name);
  if (is?.[1] !== basename(transcript, '.jsonl') || !existsSync(file)) return null;
  const [, kind, n] = /^[0-9a-f]{8}\.(cut|add)-(\d+)/.exec(name);
  return { file, kind, n: Number(n), data: () => bytesOf(file).subarray(kind === 'cut' ? Number(n) : 0) };
}
/** What one of them has: { sha, entries, broken }. `broken`: lines that are no message. null: it is not there any more. */
export function readDoubt(transcript, name) {
  const of = doubtOf(transcript, name);
  if (!of) return null;
  const data = of.data();
  let broken = 0;
  const entries = data.toString('utf8').split('\n').filter(Boolean).flatMap((line) => { try { return [JSON.parse(line)]; } catch { broken += 1; return []; } });
  return { sha: sum(data), entries, broken };
}
/**
 * You decided on one of them. `back`: it is left beside the history once more, whole, under a name that says that nothing
 * of it is in, and settle() brings it in, behind all there is; one rename, so it is in one place or the other wherever this
 * program ends. Else it is put aside: kept, and not asked about again. Only with the history's lock.
 */
export function decideDoubt(transcript, name, back) {
  const of = doubtOf(transcript, name);
  const dir = leftDir(transcript);
  const n = Math.max(0, ...leftOf(transcript).map((l) => l.add ?? 0)) + 1;
  const to = !back ? join(ensureDir(join(dir, 'aside')), `${name}.${randomUUID().slice(0, 8)}`)
    : join(dir, `${basename(transcript, '.jsonl')}.${of.kind === 'cut' ? `cut-${padded(of.n)}` : `add-${padded(n)}-${randomUUID().slice(0, 8)}`}`);
  if (existsSync(to)) throw Object.assign(new Error(`${name}: ${to} is there`), { code: 'EEXIST' });
  if (back) rmSync(join(dir, 'put', basename(to)), { force: true }); // a note about an earlier file of that name
  renameSync(of.file, to);
}

function readNote(left) {
  let note;
  try { note = JSON.parse(readFileSync(noteOf(left), 'utf8')); } catch (error) { if (error.code === 'ENOENT') return null; if (error.code) throw error; return null; }
  // a cut can have the name of an earlier one: the note is for that very file
  return left.cut !== undefined && note.of !== String(statSync(left.file, { bigint: true }).ino) ? null : note;
}
function writeNote(left, note) {
  const of = left.cut === undefined ? {} : { of: String(statSync(left.file, { bigint: true }).ino) };
  writeFileAtomic(noteOf(left), JSON.stringify({ ...note, ...of }));
  return note;
}

/** Adds bytes to a file, all or none: what a full disk or a failing one took of them goes again. Only with the history's lock. */
function append(file, data, size) {
  try { appendFileSync(file, data, { flush: true }); } catch (error) {
    try { if (statSync(file).size > size) truncateSync(file, size); } catch { /* not a byte went in, or the next one compares */ }
    throw error;
  }
}

function endsLine(file, size) {
  let fd;
  try {
    fd = openSync(file, 'r');
    const b = Buffer.alloc(1);
    readSync(fd, b, 0, 1, Number(size) - 1);
    return b[0] === 10;
  } catch { return true; } finally { if (fd !== undefined) closeSync(fd); }
}
const LINE = Buffer.from('\n');
/** Adds lines to a file whose size is `size`. After a line cut short they begin on a new one. Returns how many bytes went in. */
export function addLines(file, lines, size) {
  const data = Buffer.concat([size && !endsLine(file, size) ? LINE : Buffer.alloc(0), Buffer.from(lines)]);
  append(file, data, Number(size));
  return data.length;
}

function common(a, b) {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i += 1;
  return i;
}

/** How many bytes at the end of `all`, from the beginning of a line on, are how `data` begins. */
function overlap(all, data) {
  for (let start = Math.max(0, all.length - data.length); start < all.length; start += 1) {
    if (start && all[start - 1] !== 10) { start = all.indexOf(10, start); if (start < 0) return 0; continue; }
    if (all.subarray(start).equals(data.subarray(0, all.length - start))) return all.length - start;
  }
  return 0;
}

/**
 * What the history has of `data` where the note says it went: { rest } is how much of it is missing, from `from` on; { on }: that goes
 * right behind what is there, as nothing else was written since. null: the history is another one than the note is about.
 */
function placed(all, data, note) {
  if (all.length < note.at || sum(all.subarray(0, note.at)) !== note.sha) return null;
  const glue = note.glue ? 1 : 0;
  const want = Buffer.concat([note.glue ? LINE : Buffer.alloc(0), data.subarray(note.from)]);
  const there = all.subarray(note.at);
  const n = common(there, want);
  if (n === want.length) return { done: true };
  // whole lines of it count, a line cut short does not
  const from = n > glue ? note.from + want.subarray(glue, n).lastIndexOf(10) + 1 : note.from;
  return n === there.length ? { on: want.subarray(n), from } : { from };
}

const dataOf = (left) => bytesOf(left.file).subarray(left.cut ?? 0);

/** Brings one of them in, from wherever it was left. */
function bring(transcript, left, begun) {
  const data = dataOf(left);
  let note = begun;
  const begin = (from, more = {}) => {
    const all = bytesOf(transcript);
    note = writeNote(left, { at: all.length, sha: sum(all), from, glue: all.length > 0 && all.at(-1) !== 10, ...(note?.doubt ? { doubt: true } : {}), ...(note?.prefix ? { prefix: note.prefix } : {}), ...more });
  };
  if (data.length) {
    if (note?.at === undefined) begin(0);
    for (let tries = 0; ; tries += 1) {
      const all = bytesOf(transcript);
      const is = placed(all, data, note);
      if (is?.done) break;
      if (tries > 4) throw Object.assign(new Error(`${left.name}: what was written is not there`), { code: 'EIO' });
      if (!is) begin(0, { doubt: true }); // somebody put another file there: all of it goes in, and it is kept too
      else if (is.on) append(transcript, is.on, all.length);
      else begin(is.from);
    }
  }
  takeAway(left, note);
}

/** It is in. When it cannot be taken away now, that is written down: from then on it is only a file to remove. */
function takeAway(left, note) {
  try {
    if (changedBefore(left, note)) renameSync(left.file, join(ensureDir(join(dirname(left.file), 'aside')), `${left.name}.${randomUUID().slice(0, 8)}`));
    else if (note?.doubt) renameSync(left.file, join(ensureDir(join(dirname(left.file), 'doubt')), `${left.name}${existsSync(join(dirname(left.file), 'doubt', left.name)) ? `.${randomUUID().slice(0, 8)}` : ''}`));
    else rmSync(left.file, { force: true });
  } catch (error) {
    if (!note?.done) try { writeNote(left, { ...note, done: true }); } catch { throw error; }
    return;
  }
  try { rmSync(noteOf(left), { force: true }); } catch { /* it is about a file that is gone (dropNotes) */ }
}

/** Did somebody change what a history had when it was cut, in the old file? What was added behind it goes in as always. */
const changedBefore = (left, note) => Boolean(left.cut !== undefined && note?.prefix && existsSync(left.file) && sum(bytesOf(left.file).subarray(0, left.cut)) !== note.prefix);

function dropNotes(transcript, all) {
  const dir = join(leftDir(transcript), 'put');
  const id = `${basename(transcript, '.jsonl')}.`;
  let names;
  try { names = readdirSync(dir); } catch { return; }
  for (const n of names) if (n.startsWith(id) && !all.some((l) => l.name === n)) try { rmSync(join(dir, n), { force: true }); } catch { /* next time */ }
}

/**
 * They go in one after another: first one that somebody died at; then what was written to the file from before a cut, for
 * nothing is cut before all that was left until then is in; then what programs left, in the order they did.
 */
const byTurn = (a, b) => Number(b.note?.at !== undefined) - Number(a.note?.at !== undefined)
  || Number(b.cut !== undefined) - Number(a.cut !== undefined) || (a.add ?? 0) - (b.add ?? 0) || (a.name < b.name ? -1 : 1);

/** Is there anybody to put it to? Not for a chat that lies in the trash. */
const hasChat = (transcript) => existsSync(transcript) || existsSync(transcript.replace(/jsonl$/, 'json'));

function toBring(transcript, all) {
  return all.filter((l) => l.cut === undefined || !sameFile(l.file, transcript)) // not cut yet, or never: it is the history itself
    .map((l) => ({ ...l, note: readNote(l) }));
}

/** Those of an ACVX that wrote no note: is the first in the history already? Written down before anything is brought in. */
function judge(transcript, todo) {
  const [first, ...others] = todo.filter((l) => !l.noted && !l.note);
  if (!first) return;
  for (const l of others) l.note = writeNote(l, { whole: true }); // first is still the first one should this end here
  const written = (f) => statSync(f, { bigint: true, throwIfNoEntry: false })?.mtimeNs ?? 0n;
  if (written(transcript) < written(first.file)) return;
  const all = bytesOf(transcript);
  const n = overlap(all, dataOf(first));
  if (n) first.note = writeNote(first, { at: all.length - n, sha: sum(all.subarray(0, all.length - n)), from: 0, glue: false, doubt: true });
}

/**
 * Puts it all there. Only with the history's lock. `cutting`: by the one that has the cut's lock too. Throws when something
 * cannot be brought in: then nothing may be written behind it.
 */
export function settle(transcript, { cutting = false } = {}) {
  const all = leftOf(transcript);
  dropNotes(transcript, all);
  if (!all.length || !hasChat(transcript)) return;
  if (cutting) for (const l of all) if (l.cut !== undefined && sameFile(l.file, transcript)) rmSync(l.file, { force: true });
  const todo = toBring(transcript, all.filter((l) => existsSync(l.file)));
  judge(transcript, todo);
  for (const l of todo.sort(byTurn)) if (l.note?.done) takeAway(l, l.note); else bring(transcript, l, l.note);
}

/** Is there anything that is not in the history? */
export const unsettled = (transcript) => toBring(transcript, leftOf(transcript)).some((l) => !l.note?.done);

/** Changes with every step of bringing something in, and with every write to the history: for who reads both without the lock. */
export function stateOf(transcript) {
  const s = statSync(transcript, { bigint: true, throwIfNoEntry: false });
  const notes = leftOf(transcript).map((l) => { let note = ''; try { note = readFileSync(noteOf(l), 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; } return [l.name, note]; });
  return JSON.stringify([s && [s.ino, s.size, s.mtimeNs].map(String), notes]);
}

/** What is not in the history, as it will stand there: for who shows it while it cannot be brought in. */
export function waiting(transcript) {
  const todo = toBring(transcript, leftOf(transcript)).filter((l) => !l.note?.done).sort(byTurn);
  if (!todo.length) return [];
  const all = bytesOf(transcript);
  return todo.flatMap((l) => {
    const data = dataOf(l);
    const is = l.note?.at === undefined ? null : placed(all, data, l.note);
    if (is?.done) return [];
    return data.subarray(is?.from ?? 0).toString('utf8').split('\n').flatMap((line) => { try { return line ? [JSON.parse(line)] : []; } catch { return []; } });
  });
}

/** Leaves lines beside the history, behind what others left. With the lock for that (chats.mjs), where locks work. Returns the name they have there. */
export function leaveBeside(transcript, lines) {
  const n = Math.max(0, ...leftOf(transcript).map((l) => l.add ?? 0)) + 1;
  const name = `${basename(transcript, '.jsonl')}.add-${padded(n)}-${randomUUID().slice(0, 8)}`;
  writeFileAtomic(join(leftDir(transcript), name), lines);
  return name;
}

/**
 * Takes back what was just left beside the history and could not go in, so that who left it can keep it and try again.
 * Only when nothing of it is in: the history is as long as it was. false: it stays there. Only with the history's lock.
 */
export function withdraw(transcript, name, size) {
  const left = { name, file: join(leftDir(transcript), name) };
  try {
    if ((statSync(transcript, { bigint: true, throwIfNoEntry: false })?.size ?? 0n) !== size) return false;
    rmSync(left.file, { force: true });
  } catch { return false; }
  try { rmSync(noteOf(left), { force: true }); } catch { /* it is about a file that is gone (dropNotes) */ }
  return true;
}

/** The second name the old file keeps while a history is cut. */
export const cutName = (transcript, size) => join(ensureDir(leftDir(transcript)), `${basename(transcript, '.jsonl')}.cut-${padded(size)}`);
/** Gives it that name, with a note of what was read of it. Returns the name; null: this disk has no second names. Only with the history's lock. */
export function keepOld(transcript, data) {
  const file = cutName(transcript, data.length);
  try { linkSync(transcript, file); } catch { return null; }
  writeNote({ name: basename(file), file, cut: data.length }, { prefix: sum(data) });
  return file;
}
