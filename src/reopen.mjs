/*
 * Opening ACVX again after its server ended by itself (U4). Nothing here starts a server: the desktop shell does, and
 * only when you press the button (src-tauri/src/reopen.rs).
 *
 * recovery-v1/ in the data folder holds:
 *   backend.sqlite         open for as long as a server works on this data, whatever its port. The system lets go of it
 *                          when the program ends, however it ends, so no number of a process is ever trusted, and none
 *                          is ended. (2.5.0 had one for each port.)
 *   backend.json           { port, pid, state }: where that server is, for who finds it held. Only told, never trusted.
 *   state.json             { generation, startedAt, state }: this ACVX was opened safely and you have not ended that yet.
 *                          Nothing of a message is in it. An older ACVX does not know it: see setApart() in web/safe.mjs.
 *   off                    you do not want the button.
 *   lang                   the language of the page.
 *   copy-<time>.json       what waited when ACVX was opened safely (web/safe.mjs), the last three.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { ensureDir, readJson, writeJsonAtomic } from './fsx.mjs';
import { acmHome } from './paths.mjs';

const GEN = /^[0-9a-f]{8}$/;
export const recoveryDir = (env = process.env) => join(acmHome(env), 'recovery-v1');
const stateFile = (env) => join(recoveryDir(env), 'state.json');
const offFile = (env) => join(recoveryDir(env), 'off');

const open = new Set(); // what nobody refers to any more is closed by the garbage collector, and the lock with it

const holderFile = (env) => join(recoveryDir(env), 'backend.json');
/** What the server at work on this data said of itself: { port, pid, state }, `state`: 'starting', 'up' or 'closing'. null: not known. */
export function backendHolder(env = process.env) {
  try { const x = readJson(holderFile(env)); return Number.isInteger(x?.port) ? { port: x.port, pid: x.pid, state: x.state } : null; } catch { return null; }
}

/** Only one server may be at work on this data. 'held': another one is. Throws when nobody can tell. */
export function takeBackend(port, env = process.env) {
  const db = new DatabaseSync(join(ensureDir(recoveryDir(env)), 'backend.sqlite'), { timeout: 0 });
  try {
    // in this mode the lock of the first write stays until the file is closed
    db.exec('PRAGMA locking_mode=EXCLUSIVE; PRAGMA journal_mode=DELETE; BEGIN EXCLUSIVE; CREATE TABLE IF NOT EXISTS held(x); COMMIT');
  } catch (e) {
    try { db.close(); } catch { /* closed */ }
    if ([5, 6].includes((e.errcode ?? 0) & 0xff)) return 'held';
    throw e;
  }
  open.add(db);
  const note = (state, at = port) => { try { writeJsonAtomic(holderFile(env), { port: Number(at), pid: process.pid, state }); } catch { /* then it is not known where this one is */ } };
  note('starting');
  return { note, release() { open.delete(db); try { db.close(); } catch { /* closed */ } } };
}

/** The safe opening that has not been ended, or null. One that cannot be read counts as not ended: ACVX then waits for you. */
export function safeMark(env = process.env) {
  if (!existsSync(stateFile(env))) return null;
  let s = null;
  try { s = readJson(stateFile(env)); } catch { /* damaged */ }
  return { generation: GEN.test(s?.generation ?? '') ? s.generation : null, startedAt: Number.isSafeInteger(s?.startedAt) ? s.startedAt : null, state: 'safe' };
}

/** Before anything looks at a chat. Throws when it cannot be written: then ACVX is not opened this way. */
export function markSafe(generation, env = process.env, now = Date.now()) {
  ensureDir(recoveryDir(env));
  const mark = { generation: GEN.test(generation ?? '') ? generation : null, startedAt: now, state: 'safe' };
  writeJsonAtomic(stateFile(env), mark);
  return mark;
}
export function clearSafe(env = process.env) { rmSync(stateFile(env), { force: true }); }

/** The page's language, for the shell's own page: that one cannot read what the browser keeps for this one. */
export function tellLang(lang, env = process.env) {
  if (!/^[a-z]{2}$/.test(lang ?? '')) return;
  const file = join(recoveryDir(env), 'lang');
  try { if (existsSync(file) && readFileSync(file, 'utf8') === lang) return; writeFileSync(join(ensureDir(recoveryDir(env)), 'lang'), lang); } catch { /* it takes the system's */ }
}

export const buttonOn = (env = process.env) => !existsSync(offFile(env));
export function setButton(on, env = process.env) {
  if (on) rmSync(offFile(env), { force: true });
  else writeFileSync(join(ensureDir(recoveryDir(env)), 'off'), '');
}
