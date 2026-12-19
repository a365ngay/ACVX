import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { ANTIGRAVITY, antigravityDirs, antigravityStamp, listAntigravity, readAntigravity } from './antigravity.mjs';
import { CURSOR, cursorDbPath, cursorExists, cursorStamp, cursorUserDir, listCursor, readCursor, splitCursorRef } from './cursor.mjs';
import { VSCODE, listVscode, readVscode, vscodeStamp, vscodeUserDir } from './vscode.mjs';
import { ZCODE, listZcodeSessions, readZcodeSession, splitZcodeRef, zcodeDbPath, zcodeRef, zcodeSessionExists, zcodeStamp } from './zcode.mjs';

/*
 * Chat history of other apps and IDEs, read where they keep it (never written):
 * ZCode, Antigravity (app and IDE), VS Code chat, Cursor. Each source:
 *   list(cfg)        -> [{ id, ref, size, mtime }]  size + mtime only have to change when the chat does
 *   read(ref)        -> transcript, as readTranscript()
 *   stamp(ref)       -> { stamp, at }  cheap change marker (throws when the chat is gone)
 *   exists(ref)      -> boolean
 *   idOf(ref)        -> session id (null for a whole-source marker such as a database path)
 *   watch(cfg)       -> [{ root, recursive, ref(relativeName) -> ref | marker | null, db? }]  db: the SQLite file, if one
 * `cfg` is plain data (worker threads get a copy): { zcode, antigravity, vscode, cursor }, each
 * the place to read or null to skip that source.
 */

export const EXTERNAL = {
  [ZCODE]: {
    list: (db) => listZcodeSessions(db).map((s) => ({ id: s.id, ref: zcodeRef(db, s.id), size: s.count, mtime: s.updated })),
    read: (ref, o) => readZcodeSession(ref, o),
    stamp: (ref) => {
      const s = zcodeStamp(ref);
      if (s == null) throw new Error('ZCode session gone');
      return { stamp: s, at: Number(s.split(':')[0]) };
    },
    exists: (ref) => zcodeSessionExists(ref),
    idOf: (ref) => splitZcodeRef(ref).id,
    // one database; a write lands in it or its WAL. Reported as the database: "check ZCode".
    watch: (db) => [{ root: dirname(db), db, recursive: false, ref: (rel) => (rel === basename(db) || rel === `${basename(db)}-wal` ? db : null) }],
  },
  [ANTIGRAVITY]: {
    list: (dirs) => listAntigravity(dirs),
    read: (ref, o) => readAntigravity(ref, o),
    stamp: (ref) => antigravityStamp(ref),
    exists: (ref) => existsSync(ref),
    idOf: (ref) => (ref.endsWith('.pb') ? basename(ref, '.pb') : null),
    watch: (dirs) => dirs.map((d) => ({ root: join(d, 'conversations'), recursive: false, ref: (rel) => (/^[\w-]+\.pb$/.test(rel) ? join(d, 'conversations', rel) : null) })),
  },
  [VSCODE]: {
    list: (userDir) => listVscode(userDir),
    read: (ref, o) => readVscode(ref, o),
    stamp: (ref) => vscodeStamp(ref),
    exists: (ref) => existsSync(ref),
    idOf: (ref) => (/\.jsonl?$/.test(ref) ? basename(ref).replace(/\.jsonl?$/, '') : null),
    watch: (userDir) => [
      { root: join(userDir, 'workspaceStorage'), recursive: true,
        ref: (rel) => (/^[^\\/]+[\\/]chatSessions[\\/][\w-]+\.jsonl?$/.test(rel) ? join(userDir, 'workspaceStorage', rel) : null) },
      { root: join(userDir, 'globalStorage', 'emptyWindowChatSessions'), recursive: false,
        ref: (rel) => (/^[\w-]+\.jsonl?$/.test(rel) ? join(userDir, 'globalStorage', 'emptyWindowChatSessions', rel) : null) },
    ],
  },
  [CURSOR]: {
    list: (userDir) => listCursor(userDir),
    read: (ref, o) => readCursor(ref, o),
    stamp: (ref) => cursorStamp(ref),
    exists: (ref) => cursorExists(ref),
    idOf: (ref) => splitCursorRef(ref).id,
    watch: (userDir) => {
      const db = cursorDbPath(userDir);
      return [{ root: dirname(db), db, recursive: false, ref: (rel) => (rel === basename(db) || rel === `${basename(db)}-wal` ? db : null) }];
    },
  },
};

export const EXTERNAL_IDS = Object.keys(EXTERNAL);
export const isExternal = (provider) => Object.hasOwn(EXTERNAL, provider);

/** Where to read each source on this machine (tests point the ACM_* variables at a sandbox). */
export function externalConfig(env = process.env) {
  return {
    [ZCODE]: zcodeDbPath(env),
    [ANTIGRAVITY]: antigravityDirs(env),
    [VSCODE]: vscodeUserDir(env),
    [CURSOR]: cursorUserDir(env),
  };
}
