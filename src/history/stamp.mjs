import { realpathSync, statSync } from 'node:fs';

/**
 * What changes when somebody writes to a file: { stamp, at }. Its size and time alone do not tell: a program can put
 * another file there, or write as many bytes as it took away and set the time back. The system's own time of the last
 * change (ctime) cannot be set, and another file has another number. Throws when the file is not there.
 */
export function fileStampOf(path) {
  const real = realpathSync.native(path);
  const st = statSync(real, { bigint: true });
  return { stamp: [real, st.dev, st.ino, st.size, st.mtimeNs, st.ctimeNs].join(':'), at: Number(st.mtimeNs / 1000n) / 1000 };
}
