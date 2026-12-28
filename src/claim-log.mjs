/*
 * What was found about each turn's claims (claims.mjs), in a log that shows when it was changed afterwards.
 *
 * One file per chat, <id>.claims beside its history, one line of JSON per record, only ever added to. Each record
 * holds the SHA-256 of the one before it (`prev`) and its own (`hash`), taken over its canonical text: keys in order,
 * no spaces. So a record changed, taken out, put in or moved breaks the chain from there on. The chat's own file
 * keeps how many there were and the last hash: records cut off the end show too.
 *
 * What it is not: a signature. Whoever can write both files can make a new chain that fits. It shows damage and
 * edits made to one of them, by an agent or a tool that goes through the folder; it does not prove who wrote it.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, closeSync, fstatSync, openSync, readFileSync, readSync } from 'node:fs';

import { chatPaths } from './chats.mjs';

const START = '0'.repeat(64);
const TAIL = 256 * 1024; // the last record is in here: one is a few KB

/** One text for one value. Numbers here are whole ones, so JSON.stringify writes them the one way there is. */
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map((x) => canonical(x ?? null)).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).filter((k) => value[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
const hashOf = ({ hash, ...rest }) => createHash('sha256').update(canonical(rest)).digest('hex');
const parse = (line) => { try { const r = JSON.parse(line); return r && typeof r === 'object' && typeof r.hash === 'string' && Number.isInteger(r.seq) ? r : null; } catch { return null; } };

/** The end of the file: its last whole record, and whether its last line was ended. */
function lastOf(file) {
  let fd;
  try { fd = openSync(file, 'r'); } catch (e) { if (e.code === 'ENOENT') return { last: null, ended: true }; throw e; }
  try {
    const { size } = fstatSync(fd);
    const buf = Buffer.alloc(Math.min(size, TAIL));
    readSync(fd, buf, 0, buf.length, size - buf.length);
    const text = buf.toString('utf8');
    return { last: text.split('\n').map(parse).findLast(Boolean) ?? null, ended: !size || text.endsWith('\n') };
  } finally { closeSync(fd); }
}

/** Adds a record. Returns { n, head }: what the chat keeps of the log. Throws when it cannot be written. */
export function addRecord(cfg, chatId, record) {
  const file = chatPaths(cfg, chatId).claims;
  const { last, ended } = lastOf(file);
  const full = { v: 1, seq: (last?.seq ?? 0) + 1, prev: last?.hash ?? START, ...JSON.parse(JSON.stringify(record)) };
  full.hash = hashOf(full);
  appendFileSync(file, `${ended ? '' : '\n'}${canonical(full)}\n`, { flush: true, mode: 0o600 });
  return { n: full.seq, head: full.hash };
}

const NOT_KEPT = new Set(['v', 'seq', 'prev', 'hash']);
const bodyOf = (r) => canonical(Object.fromEntries(Object.entries(r).filter(([k]) => !NOT_KEPT.has(k))));
const isJson = (line) => { try { JSON.parse(line); return true; } catch { return false; } };

/**
 * Goes through the whole log of a chat, and holds the records the chat shows against it.
 * Returns { ok, n, line?, why?, torn?, extra? }; `why`: unreadable (a line that is no record), changed (a record is not
 * what it was), order (one is missing, was put in or moved), cut (the chat knows of later ones), other (the one the chat
 * knows is another), extra (records after the last one the chat knows), card (what the chat shows is not what was
 * recorded), gone (the file is not there).
 * No damage: `torn`, lines ACVX did not get to finish, where the chain goes on past them; `extra` 1, a record it
 * did not get to tell the chat of. Both are told: from here they look the same as something put in.
 */
export function verifyLog(cfg, chat) {
  const known = chat.claimLog;
  let lines;
  try { lines = readFileSync(chatPaths(cfg, chat.id).claims, 'utf8').split('\n'); } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    return known ? { ok: false, n: 0, why: 'gone' } : { ok: true, n: 0 };
  }
  if (lines.at(-1) === '') lines.pop();
  const bad = (why, at) => ({ ok: false, n: lines.length, ...(at ? { line: at } : {}), why });
  const bodies = new Map(); // id -> what was recorded
  let prev = START;
  let n = 0;
  let head = null; // the hash of the record the chat knows as its last
  let torn = 0;
  let open = 0; // an unfinished line: the record after it has to follow on the one before it
  for (const [i, line] of lines.entries()) {
    const r = parse(line);
    if (!r) {
      if (open || isJson(line)) return bad('unreadable', open || i + 1);
      open = i + 1;
      continue;
    }
    if (line !== canonical(r) || hashOf(r) !== r.hash) return bad('changed', i + 1);
    if (r.seq !== n + 1 || r.prev !== prev) return open ? bad('unreadable', open) : bad('order', i + 1);
    if (open) { torn += 1; open = 0; }
    n += 1;
    prev = r.hash;
    if (r.seq === known?.n) head = r.hash;
    bodies.set(r.id, bodyOf(r));
  }
  if (open) torn += 1; // the last thing written
  const extra = n - (known?.n ?? 0);
  if (extra < 0) return open ? bad('unreadable', open) : bad('cut');
  if (known && head !== known.head) return bad('other', known.n);
  if (extra > 1) return bad('extra', lines.length - extra + 1);
  if ((chat.claims ?? []).some((c) => (bodies.has(c.id) || !c.unlogged) && bodies.get(c.id) !== bodyOf(c))) return bad('card');
  return { ok: true, n, ...(n ? { head: prev } : {}), ...(torn ? { torn } : {}), ...(extra ? { extra } : {}) };
}
