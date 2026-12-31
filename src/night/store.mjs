/*
 * The queue of jobs (service.mjs), in night-v1/ of the data folder, a folder for each computer; in no export or copy of
 * chats. What a job is, where it stands and its last step are written, and with the disk, before anything is called.
 *
 * One ACVX at a time has it open. A job this file calls running, that this program did not start, was cut off: when the
 * agent had not been called it waits again, else it is `unknown` and stays locked. It is never run once more by itself.
 */
import { createHash, randomBytes } from 'node:crypto';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { ensureDir } from '../fsx.mjs';

const VERSION = 1;
export const nightDir = (hub, host = hostname()) => join(hub, 'night-v1', createHash('sha256').update(host).digest('hex').slice(0, 16));
export const STATES = ['waiting', 'running', 'review', 'quota', 'unknown', 'failed', 'applying', 'approved', 'returned'];

export class NightError extends Error {
  constructor(message, status = 409) { super(message); this.status = status; }
}

export function openNights({ dir, now = Date.now }) {
  ensureDir(dir);
  let db;
  try {
    db = new DatabaseSync(join(dir, 'queue.sqlite'), { timeout: 200 });
    db.exec('PRAGMA locking_mode=EXCLUSIVE; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; BEGIN EXCLUSIVE');
    const version = db.prepare('PRAGMA user_version').get().user_version;
    if (!version && !db.prepare('SELECT count(*) n FROM sqlite_master').get().n) {
      db.exec(`CREATE TABLE jobs(id TEXT PRIMARY KEY, cwd TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN (${STATES.map((s) => `'${s}'`).join(',')})),
        step TEXT, version INTEGER NOT NULL, at INTEGER NOT NULL, data TEXT NOT NULL); PRAGMA user_version=${VERSION};`);
    } else if (version !== VERSION) throw new NightError('Dữ liệu hàng việc do bản ACVX mới hơn ghi. ACVX giữ nguyên tệp đó.');
    db.prepare("UPDATE jobs SET state='waiting', step=NULL, version=version+1 WHERE state='running' AND step='prepare'").run();
    db.prepare("UPDATE jobs SET state='unknown', version=version+1, data=json_set(data,'$.why','cut') WHERE state='running'").run();
    db.exec('COMMIT');
  } catch (e) {
    try { db?.close(); } catch { /* never opened */ }
    if (e instanceof NightError) throw e;
    const sql = (e.errcode ?? 0) & 0xff;
    throw new NightError([5, 6].includes(sql) ? 'Một ACVX khác đang mở hàng việc này'
      : [1, 11, 26].includes(sql) ? 'Tệp dữ liệu hàng việc bị hỏng. ACVX giữ nguyên tệp đó.' : `Không mở được hàng việc: ${e.message}`);
  }
  const out = (r) => r && { ...JSON.parse(r.data), id: r.id, cwd: r.cwd, state: r.state, step: r.step, version: r.version, at: r.at };
  const get = (id) => {
    const r = out(db.prepare('SELECT * FROM jobs WHERE id=?').get(String(id)));
    if (!r) throw new NightError('Không còn việc này', 404);
    return r;
  };
  return {
    get,
    all: () => db.prepare('SELECT * FROM jobs ORDER BY at DESC, rowid DESC LIMIT 200').all().map(out),
    add(cwd, data) {
      const id = randomBytes(8).toString('hex');
      db.prepare("INSERT INTO jobs(id,cwd,state,version,at,data) VALUES(?,?,'waiting',1,?,?)").run(id, cwd, now(), JSON.stringify(data));
      return get(id);
    },
    /** From one of the states `from` to another, with what is new of it. Of two at once one wins. `version`: of what you saw. */
    move(id, from, state, { step = null, version = null, ...more } = {}) {
      const j = get(id);
      const { id: _i, cwd: _c, state: _s, step: _t, version: _v, at: _a, ...data } = { ...j, ...more };
      const n = db.prepare(`UPDATE jobs SET state=?, step=?, version=version+1, data=? WHERE id=? AND version=? AND state IN (${from.map(() => '?').join(',')})`)
        .run(state, step, JSON.stringify(data), j.id, version ?? j.version, ...from).changes;
      if (n !== 1) throw new NightError('Việc này vừa thay đổi. Xem lại rồi thử lại.');
      return get(id);
    },
    step(id, step) { if (db.prepare("UPDATE jobs SET step=? WHERE id=? AND state='running'").run(String(step).slice(0, 200), id).changes !== 1) throw new NightError('Việc này không còn chạy'); },
    drop(id) { db.prepare("DELETE FROM jobs WHERE id=? AND state NOT IN ('running','applying')").run(id); },
    close() { try { db.close(); } catch { /* closed */ } },
  };
}
