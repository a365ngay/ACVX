/*
 * What happened in the projects you chose, for the daily brief (brief.mjs): that a turn ended, a check gave a result,
 * a request for your permission was answered or ran out. Only ids, states and times; no title, folder, message or
 * account. Kept beside everything else in the data folder (proactive-v1/), one file for each computer, and in no
 * export, project pack or copy of chats: those name what they take, and this is not named.
 *
 * It never stands in the way of a chat: what cannot be written here is lost here only, and the time it was lost in is
 * remembered as a gap, so that nobody takes the numbers for complete. A file that is damaged, or that a newer ACVX
 * wrote, is left as it is.
 */
import { createHash } from 'node:crypto';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { ensureDir } from '../fsx.mjs';

const VERSION = 1;
const DAY = 86_400_000;
const KEEP_DAYS = 35;
const KEEP_BRIEF_DAYS = 400; // that a day had its brief: a few bytes each
const RETRY_MS = 60_000;
const BEAT_MS = 10 * 60_000;

const digest = (text) => createHash('sha256').update(String(text)).digest('hex').slice(0, 16);
export const eventsFile = (hub, host = hostname()) => join(hub, 'proactive-v1', digest(host), 'events.sqlite');

const SCHEMA = `
  CREATE TABLE events(source TEXT NOT NULL, chat TEXT NOT NULL, turn TEXT NOT NULL, kind TEXT NOT NULL, revision TEXT NOT NULL,
    state TEXT NOT NULL, tree TEXT, at INTEGER NOT NULL, PRIMARY KEY(source,chat,turn,kind,revision)) WITHOUT ROWID;
  CREATE INDEX events_at ON events(at);
  CREATE TABLE watched(project TEXT PRIMARY KEY, since INTEGER NOT NULL);
  CREATE TABLE gaps(id INTEGER PRIMARY KEY, start INTEGER NOT NULL, stop INTEGER NOT NULL);
  CREATE TABLE runs(id INTEGER PRIMARY KEY, seen INTEGER NOT NULL, closed INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE briefs(day TEXT PRIMARY KEY, zone TEXT NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL);
  PRAGMA user_version=${VERSION};`;

/** Why it does not work, in a word: damaged, newer, busy (another ACVX has it) or io. */
function whyOf(e) {
  if (e.code === 'NEWER') return 'newer';
  const sql = (e.errcode ?? 0) & 0xff;
  return [1, 11, 26].includes(sql) ? 'damaged' : [5, 6].includes(sql) ? 'busy' : 'io';
}

/** `at(label)`: the tests end the program there. */
export function createEvents({ file, now = Date.now, at = () => {} }) {
  let db = null;
  let run = null; // this program's row in `runs`
  let why = null;
  let lost = null; // since when something could not be written
  let tried = -Infinity;
  let beaten = 0;

  const all = (query, ...args) => db.prepare(query).all(...args).map((x) => ({ ...x }));
  const one = (query, ...args) => db.prepare(query).get(...args);
  const put = (query, ...args) => db.prepare(query).run(...args);
  const gap = (start, stop) => put('INSERT INTO gaps(start,stop) VALUES(?,?)', Math.min(start, stop), Math.max(start, stop));
  const drop = () => { try { db?.close(); } catch { /* it is of no use any more */ } db = null; run = null; };

  /** The one writer: the lock on the file is kept for as long as it is open. */
  function open(force = false) {
    if (db) return true;
    if (!force && performance.now() - tried < RETRY_MS) return false;
    tried = performance.now();
    try {
      ensureDir(dirname(file));
      db = new DatabaseSync(file, { timeout: 200 });
      db.exec('PRAGMA locking_mode=EXCLUSIVE; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; BEGIN EXCLUSIVE');
      const version = one('PRAGMA user_version').user_version;
      if (!version && !one('SELECT count(*) n FROM sqlite_master').n) db.exec(SCHEMA);
      else if (version !== VERSION) throw Object.assign(new Error('written by another version'), { code: 'NEWER' });
      // the one before did not get to say that it was closing: what it saw last may not be all there was
      const before = one('SELECT seen,closed FROM runs ORDER BY id DESC LIMIT 1');
      if (before && !before.closed) gap(before.seen, now());
      run = put('INSERT INTO runs(seen) VALUES(?)', now()).lastInsertRowid;
      at('open <');
      db.exec('COMMIT');
      at('open >');
      why = null;
      return true;
    } catch (e) { why = whyOf(e); drop(); return false; }
  }

  /** All of `job` or nothing. False when it was not written; it never throws. */
  function write(job) {
    if (!open()) { lost ??= now(); return false; }
    try {
      db.exec('BEGIN IMMEDIATE');
      if (lost !== null) gap(lost, now());
      job();
      put('UPDATE runs SET seen=? WHERE id=?', now(), run);
      at('commit <');
      db.exec('COMMIT');
      at('commit >');
      lost = null; why = null; beaten = now();
      return true;
    } catch (e) {
      why = whyOf(e);
      lost ??= now();
      try { db.exec('ROLLBACK'); } catch { /* it did not begin, or was taken back already */ }
      if (why !== 'busy') drop(); // opened anew after a while
      return false;
    }
  }
  /** What is read; null when it cannot be. */
  function read(job) {
    if (!open()) return null;
    try { return job(); } catch (e) { why = whyOf(e); drop(); return null; }
  }

  return {
    open,
    /** null while it works. */
    trouble: () => why,
    /** One change of state that has taken place. The same one told again, in whatever order, counts once. */
    record({ source = 'acvx', chat, turn, kind, revision = 'end', state, tree = null, at: when = now() }) {
      return write(() => put('INSERT OR IGNORE INTO events VALUES(?,?,?,?,?,?,?,?)', source, chat, String(turn), kind, String(revision), state, tree, when));
    },
    /** From now on these projects and no others. One that is new here has no past. */
    watch(projects) {
      const want = new Set(projects.map(digest));
      const have = read(() => all('SELECT project FROM watched').map((x) => x.project));
      if (!have) return false;
      if (have.length === want.size && have.every((x) => want.has(x))) return true;
      return write(() => {
        for (const x of have) if (!want.has(x)) put('DELETE FROM watched WHERE project=?', x);
        for (const x of want) put('INSERT OR IGNORE INTO watched VALUES(?,?)', x, now());
      });
    },
    /** When the first and the last of the projects were chosen: { first, last }; null when none is. */
    since: () => read(() => { const x = one('SELECT min(since) first, max(since) last FROM watched'); return x.first === null ? null : { ...x }; }),
    /** { events, gaps } of that time; null when it cannot be read. A write that failed just now is a gap as well. */
    between: (from, to) => read(() => ({
      events: all('SELECT * FROM events WHERE at>? AND at<=? ORDER BY at', from, to),
      gaps: [...all('SELECT start,stop FROM gaps WHERE stop>? AND start<=?', from, to), ...(lost === null ? [] : [{ start: lost, stop: now() }])],
    })),
    /** The days that had a brief: [{ day, at }]. */
    briefs: () => read(() => all('SELECT day,at FROM briefs')),
    /** The newest brief up to that time; undefined when there is none yet, null when it cannot be read. */
    latest: (until) => read(() => { const x = one('SELECT * FROM briefs WHERE at<=? ORDER BY at DESC LIMIT 1', until); return x && { day: x.day, zone: x.zone, ...JSON.parse(x.body) }; }),
    /** Keeps the brief of a day; false when that day has one already, or it could not be written. */
    keep({ day, zone, at: when, body }) {
      let added = false;
      const done = write(() => {
        added = put('INSERT OR IGNORE INTO briefs VALUES(?,?,?,?)', day, zone, when, JSON.stringify(body)).changes === 1;
        const old = now() - KEEP_DAYS * DAY;
        put('DELETE FROM events WHERE at<?', old);
        put('DELETE FROM gaps WHERE stop<?', old);
        put('DELETE FROM runs WHERE id<?', run);
        put('DELETE FROM briefs WHERE at<?', now() - KEEP_BRIEF_DAYS * DAY);
      });
      return done && added;
    },
    /** That it is still at work, now and then: after a crash the gap begins here. */
    beat() { if (Math.abs(now() - beaten) >= BEAT_MS || lost !== null) write(() => {}); },
    close() {
      if (!db) return;
      write(() => put('UPDATE runs SET closed=1 WHERE id=?', run));
      drop();
    },
  };
}
