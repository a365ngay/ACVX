/*
 * What the Telegram bot needs to remember: which bot, who it was paired with, what is still to be told and what was.
 * In channels-v1/ of the data folder, one file for each computer; no export, project pack or copy of chats names it.
 * The token is not in here: only what the operating system's own store gave for it (secret-store.mjs).
 *
 * A message is written down as "sending" before Telegram is asked. If ACVX ends then, nobody knows whether it arrived:
 * it becomes "unknown" and is not sent again.
 */
import { createHash } from 'node:crypto';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { ensureDir } from '../fsx.mjs';

const VERSION = 1;
const DAY = 86_400_000;
const KEEP_MS = 35 * DAY;
export const channelsFile = (hub, host = hostname()) => join(hub, 'channels-v1', createHash('sha256').update(host).digest('hex').slice(0, 16), 'channels.sqlite');

const SCHEMA = `
  CREATE TABLE meta(k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID;
  CREATE TABLE sends(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, state TEXT NOT NULL);
  CREATE TABLE outbox(key TEXT PRIMARY KEY, epoch INTEGER NOT NULL, kind TEXT NOT NULL, chat TEXT, note TEXT, at INTEGER NOT NULL,
    state TEXT NOT NULL, send INTEGER) WITHOUT ROWID;
  CREATE INDEX outbox_state ON outbox(state,at);
  PRAGMA user_version=${VERSION};`;

/** `at(label)`: the tests end the program there. Throws { why: 'damaged' | 'newer' | 'busy' | 'io' }. */
export function openChannels({ file, now = Date.now, at = () => {} }) {
  let db;
  try {
    ensureDir(dirname(file));
    db = new DatabaseSync(file, { timeout: 200 });
    db.exec('PRAGMA locking_mode=EXCLUSIVE; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON; BEGIN EXCLUSIVE');
    const version = db.prepare('PRAGMA user_version').get().user_version;
    if (!version && !db.prepare('SELECT count(*) n FROM sqlite_master').get().n) db.exec(SCHEMA);
    else if (version !== VERSION) throw Object.assign(new Error('newer'), { why: 'newer' });
    db.exec("UPDATE sends SET state='unknown' WHERE state='sending'; UPDATE outbox SET state='unknown' WHERE state='sending'");
    db.exec('COMMIT');
  } catch (e) {
    try { db?.close(); } catch { /* never opened */ }
    const sql = (e.errcode ?? 0) & 0xff;
    throw Object.assign(new Error('channels'), { why: e.why ?? ([1, 11, 26].includes(sql) ? 'damaged' : [5, 6].includes(sql) ? 'busy' : 'io') });
  }
  const all = (q, ...a) => db.prepare(q).all(...a).map((x) => ({ ...x }));
  const one = (q, ...a) => db.prepare(q).get(...a);
  const put = (q, ...a) => db.prepare(q).run(...a);
  function write(job) {
    db.exec('BEGIN IMMEDIATE');
    try { const out = job(); at('commit <'); db.exec('COMMIT'); at('commit >'); return out; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* taken back already */ } throw e; }
  }
  const get = (k) => { const r = one('SELECT v FROM meta WHERE k=?', k); return r ? JSON.parse(r.v) : null; };
  const set = (k, v) => (v === null || v === undefined ? put('DELETE FROM meta WHERE k=?', k) : put('INSERT INTO meta VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, JSON.stringify(v)));
  const epoch = () => get('epoch') ?? 0;

  return {
    get, epoch,
    set: (values) => write(() => { for (const [k, v] of Object.entries(values)) set(k, v); }),
    /** Whom it may tell changes: what was still to be told to the one before is let go. */
    turnOver: (values) => write(() => {
      for (const [k, v] of Object.entries(values)) set(k, v);
      set('epoch', epoch() + 1);
      put("UPDATE outbox SET state='dropped' WHERE state='waiting'");
      return epoch();
    }),
    /** Something to tell. The same thing again counts once, whatever became of it. */
    add: ({ key, kind, chat = null, note = null }) => write(() => put('INSERT OR IGNORE INTO outbox VALUES(?,?,?,?,?,?,?,NULL)', key, epoch(), kind, chat, note && JSON.stringify(note), now(), 'waiting').changes === 1),
    waiting: () => all("SELECT * FROM outbox WHERE state='waiting' AND epoch=? ORDER BY at", epoch()).map((r) => ({ ...r, note: r.note ? JSON.parse(r.note) : null })),
    drop: (keys) => { if (keys.length) write(() => { for (const k of keys) put("UPDATE outbox SET state='dropped' WHERE key=? AND state='waiting'", k); }); },
    /** One message with these begins: its number. */
    begin: (keys = []) => write(() => {
      const id = Number(put("INSERT INTO sends(at,state) VALUES(?,'sending')", now()).lastInsertRowid);
      for (const k of keys) put("UPDATE outbox SET state='sending', send=? WHERE key=? AND state='waiting'", id, k);
      const old = now() - KEEP_MS;
      put("DELETE FROM outbox WHERE at<? AND state<>'waiting'", old);
      put("DELETE FROM sends WHERE at<? AND state<>'sending'", old);
      return id;
    }),
    /** `state`: sent, unknown, or waiting (surely not sent: it may go later). */
    end: (id, state) => write(() => {
      if (state === 'waiting') put('DELETE FROM sends WHERE id=?', id); else put('UPDATE sends SET state=? WHERE id=?', state, id);
      put("UPDATE outbox SET state=?, send=CASE WHEN ?='waiting' THEN NULL ELSE send END WHERE send=? AND state='sending'", state, state, id);
    }),
    /** What went out since: { n, last, unknown }. */
    since: (t) => ({ ...one("SELECT count(*) n, max(at) last, coalesce(sum(state='unknown'),0) unknown FROM sends WHERE at>?", t) }),
    close() { try { db.close(); } catch { /* closed */ } },
  };
}
