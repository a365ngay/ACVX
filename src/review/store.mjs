/*
 * The review packages (service.mjs): which change of which chat, how its check went, what you decided. Only ids, states,
 * times and marks; no message, no diff and nothing a command printed. Kept beside everything else in the data folder
 * (review-v1/), a folder for each computer, and in no export, project pack or copy of chats.
 *
 * One ACVX at a time has it open, so a run that this file calls running, and that this program did not start, was cut
 * off: it is never taken for a result. A file that is damaged, or that a newer ACVX wrote, is left as it is.
 */
import { createHash, randomBytes } from 'node:crypto';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { ensureDir } from '../fsx.mjs';

const VERSION = 1;
export const reviewDir = (hub, host = hostname()) => join(hub, 'review-v1', createHash('sha256').update(host).digest('hex').slice(0, 16));

const SCHEMA = `
  CREATE TABLE reviews(id TEXT PRIMARY KEY, chat TEXT NOT NULL, change TEXT NOT NULL, base TEXT NOT NULL, tree TEXT NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('open','approved','returned','replaced')), version INTEGER NOT NULL, at INTEGER NOT NULL,
    decided INTEGER, evidence TEXT, UNIQUE(chat,change));
  CREATE TABLE runs(id INTEGER PRIMARY KEY, review TEXT NOT NULL REFERENCES reviews(id), command TEXT NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('running','ended','cut')), at INTEGER NOT NULL, result TEXT);
  CREATE INDEX runs_review ON runs(review,id);
  PRAGMA user_version=${VERSION};`;

export class ReviewError extends Error {
  constructor(message, status = 409) { super(message); this.status = status; }
}
const GONE = 'Không còn gói duyệt này';
export const CHANGED = 'Gói duyệt vừa thay đổi. Xem lại rồi quyết định.';

/** `at(label)`: the tests end the program there. Throws ReviewError when the file cannot be used. */
export function openReviews({ dir, now = Date.now, at = () => {} }) {
  ensureDir(dir);
  let db;
  try {
    db = new DatabaseSync(join(dir, 'reviews.sqlite'), { timeout: 200 });
    db.exec('PRAGMA locking_mode=EXCLUSIVE; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; BEGIN EXCLUSIVE');
    const version = db.prepare('PRAGMA user_version').get().user_version;
    if (!version && !db.prepare('SELECT count(*) n FROM sqlite_master').get().n) db.exec(SCHEMA);
    else if (version !== VERSION) throw new ReviewError('Dữ liệu gói duyệt do bản ACVX mới hơn ghi. ACVX giữ nguyên tệp đó.');
    db.prepare("UPDATE reviews SET version=version+1 WHERE id IN (SELECT review FROM runs WHERE state='running')").run();
    db.prepare("UPDATE runs SET state='cut' WHERE state='running'").run();
    at('open <');
    db.exec('COMMIT');
    at('open >');
  } catch (e) {
    try { db?.close(); } catch { /* never opened */ }
    if (e instanceof ReviewError) throw e;
    const sql = (e.errcode ?? 0) & 0xff;
    throw new ReviewError([5, 6].includes(sql) ? 'Một ACVX khác đang mở dữ liệu gói duyệt này'
      : [1, 11, 26].includes(sql) ? 'Tệp dữ liệu gói duyệt bị hỏng. ACVX giữ nguyên tệp đó.' : `Không mở được dữ liệu gói duyệt: ${e.message}`);
  }

  const one = (query, ...args) => db.prepare(query).get(...args);
  /** All of `job` or nothing. */
  function write(job) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const out = job();
      at('commit <');
      db.exec('COMMIT');
      at('commit >');
      return out;
    } catch (e) { try { db.exec('ROLLBACK'); } catch { /* taken back already */ } throw e; }
  }
  const lastRun = (id) => { const r = one('SELECT * FROM runs WHERE review=? ORDER BY id DESC LIMIT 1', id); return r ? { ...r, result: r.result ? JSON.parse(r.result) : null } : null; };
  const full = (r) => ({ ...r, evidence: r.evidence ? JSON.parse(r.evidence) : null, run: lastRun(r.id) });
  function get(id) {
    const r = one('SELECT * FROM reviews WHERE id=?', String(id));
    if (!r) throw new ReviewError(GONE, 404);
    return full(r);
  }
  /** Still to be decided, and as you saw it. */
  const only = (n) => { if (n !== 1) throw new ReviewError(CHANGED); };

  return {
    get,
    all: () => db.prepare('SELECT * FROM reviews ORDER BY at DESC, rowid DESC LIMIT 200').all().map(full),
    /** The package of one change; the same one when there is one. Another one of that chat nobody decided on is replaced, until it is asked for again. */
    create({ chat, change, base, tree }) {
      return write(() => {
        const there = one('SELECT id FROM reviews WHERE chat=? AND change=?', chat, change);
        if (there && get(there.id).state !== 'replaced') return get(there.id);
        const id = there?.id ?? randomBytes(8).toString('hex');
        db.prepare("UPDATE reviews SET state='replaced', version=version+1, decided=? WHERE chat=? AND state='open'").run(now(), chat);
        // what was known of it is from before it was replaced: only a check that still runs may say something about it
        if (there) db.prepare("DELETE FROM runs WHERE review=? AND state<>'running'").run(id);
        if (there) db.prepare("UPDATE reviews SET state='open', version=version+1, decided=NULL, evidence=NULL, at=? WHERE id=?").run(now(), id);
        else db.prepare("INSERT INTO reviews(id,chat,change,base,tree,state,version,at) VALUES(?,?,?,?,?,'open',1,?)").run(id, chat, change, base, tree, now());
        return get(id);
      });
    },
    /** A check begins: its number. What was known of the package before it no longer counts. */
    begin(id, command) {
      return write(() => {
        only(db.prepare("UPDATE reviews SET version=version+1 WHERE id=? AND state='open' AND NOT EXISTS(SELECT 1 FROM runs WHERE review=reviews.id AND state='running')").run(id).changes);
        return Number(db.prepare("INSERT INTO runs(review,command,state,at) VALUES(?,?,'running',?)").run(id, command, now()).lastInsertRowid);
      });
    },
    /** How it ended; null: it was cut off, and there is no result. */
    end(run, result) {
      write(() => {
        const r = one("SELECT review FROM runs WHERE id=? AND state='running'", run);
        if (!r) return;
        db.prepare('UPDATE runs SET state=?, result=? WHERE id=?').run(result ? 'ended' : 'cut', result ? JSON.stringify(result) : null, run);
        db.prepare('UPDATE reviews SET version=version+1 WHERE id=?').run(r.review);
      });
    },
    /** Your decision, on exactly the version you saw. Of two at once one wins. */
    decide(id, version, state, evidence) {
      return write(() => {
        only(db.prepare("UPDATE reviews SET state=?, version=version+1, decided=?, evidence=? WHERE id=? AND version=? AND state='open'").run(state, now(), JSON.stringify(evidence), id, version).changes);
        return get(id);
      });
    },
    close() { try { db.close(); } catch { /* closed */ } },
  };
}
