import {
  chmodSync, copyFileSync, existsSync, linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync,
  renameSync, rmdirSync, statSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

export function ensureDir(path) {
  mkdirSync(path, { recursive: true });
  return path;
}

export function readJson(path, fallback = null) {
  let text;
  try { text = readFileSync(path, 'utf8'); } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw new Error(`Cannot read JSON ${path}: ${error.message}`);
  }
  try { return JSON.parse(text); } catch (error) {
    throw Object.assign(new Error(`Cannot read JSON ${path}: ${error.message}`), { damaged: true });
  }
}

/**
 * The same for a file ACVX can do without: one that is damaged (a power cut left it empty or full of
 * zeros) is read from its last copy (see `copy` below), else it counts as not there. A file that only
 * cannot be read right now is still an error: what is in it must not be written over.
 */
export function readJsonOr(path, fallback = null) {
  try { return readJson(path, fallback); } catch (error) { if (!error.damaged) throw error; }
  try { return readJson(copyOf(path), fallback); } catch { return fallback; }
}
export const copyOf = (path) => `${path}.bak`;

/**
 * Only the user may read it: API keys, sign-ins, configs that can hold tokens.
 * No effect on Windows, where the access list of the user's folder applies.
 */
export const PRIVATE = 0o600;

/** Take group and other access away from something that exists; links are left alone. Best effort. */
export function makePrivate(path) {
  if (process.platform === 'win32') return;
  try {
    const s = lstatSync(path);
    if (!s.isSymbolicLink() && s.mode & 0o077) chmodSync(path, s.mode & 0o700);
  } catch { /* missing, or not ours */ }
}

/**
 * Write via temp file + rename so a crash never leaves a half-written file. The new file keeps the
 * old one's permissions unless `mode` sets them, and is never readable by more people on the way.
 * `flush`: it is on the disk itself before it takes the old one's place, else a power cut can leave
 * neither. `copy`: keep a second one, for what ACVX cannot make again (readJsonOr). `tries`, `still`: see renameOver.
 * Returns false when `still()` said no: the file at `path` is as it was.
 */
export function writeFileAtomic(path, content, { mode, flush = true, copy = false, tries, still } = {}) {
  ensureDir(dirname(path));
  const tmp = `${path}.acm-tmp-${process.pid}-${Date.now()}`;
  const keep = mode ?? (process.platform === 'win32' ? undefined : statSync(path, { throwIfNoEntry: false })?.mode);
  if (keep === undefined) writeFileSync(tmp, content, { flush });
  else {
    writeFileSync(tmp, content, { mode: PRIVATE, flush });
    if ((keep & 0o777) !== PRIVATE) chmodSync(tmp, keep & 0o777);
  }
  let done = false;
  try { done = renameOver(tmp, path, { tries, still }); } finally {
    if (!done) try { unlinkSync(tmp); } catch { /* ignore */ }
  }
  if (done && copy) try { copyFileSync(path, copyOf(path)); } catch { /* the file itself is written */ }
  return done;
}

/**
 * Windows: rename over a file another process briefly holds open (a watcher, antivirus) fails
 * with EPERM/EBUSY/EACCES; retry a few times before giving up.
 * `still()`: is what is at `to` what the caller decided on? Asked before every attempt, the first too:
 * the attempts are up to 600 ms apart, and whoever writes there meanwhile is not written over. False:
 * nothing is done, and false is returned; `from` is left for the caller. Between the last look and the
 * rename itself no system gives a way to hold the file: that gap (a few system calls) stays.
 * `tries`: how many attempts. The waits between them hold up this whole program: a file that this program
 * itself has open somewhere (read bit by bit, between other work) is not let go of while it waits here. Who
 * may meet such a file asks for one attempt and waits where the rest can go on (HELD, below).
 */
export function renameOver(from, to, { still = null, tries = 6 } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    if (still && !still()) return false;
    try { renameSync(from, to); return true; } catch (error) {
      if (attempt >= tries - 1 || !HELD.includes(error.code)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 40 * (attempt + 1));
    }
  }
}

/** What Windows answers when a file that is open somewhere is to be given another file's place. */
export const HELD = ['EPERM', 'EBUSY', 'EACCES'];

export function writeJsonAtomic(path, value, options) {
  writeFileAtomic(path, `${JSON.stringify(value, null, 2)}\n`, options);
}

export function lstatOrNull(path) {
  try {
    return lstatSync(path);
  } catch {
    return null;
  }
}

/** Junctions are reported as symbolic links by Node on Windows. */
export function isLink(path) {
  return lstatOrNull(path)?.isSymbolicLink() === true;
}

export function linkTarget(path) {
  try {
    return resolve(readlinkSync(path));
  } catch {
    return null;
  }
}

export function sameFile(a, b) {
  try {
    const sa = statSync(a, { bigint: true });
    const sb = statSync(b, { bigint: true });
    return sa.ino === sb.ino && sa.dev === sb.dev;
  } catch {
    return false;
  }
}

/** Directory link that needs no admin rights on Windows (junction), symlink elsewhere. */
export function linkDir(target, linkPath) {
  ensureDir(dirname(linkPath));
  symlinkSync(resolve(target), linkPath, process.platform === 'win32' ? 'junction' : 'dir');
}

/** Remove a link (never the data it points to). */
export function removeLink(linkPath) {
  if (!isLink(linkPath)) throw new Error(`Refusing to remove non-link ${linkPath}`);
  try {
    unlinkSync(linkPath);
  } catch {
    rmdirSync(linkPath);
  }
}

/**
 * Hard link a file (no admin rights needed, same volume only). Returns 'hardlink' or 'copy'.
 * A copy is a degraded mode: the two files then drift and `acm doctor` reports it.
 */
export function linkFile(target, linkPath) {
  ensureDir(dirname(linkPath));
  try {
    linkSync(target, linkPath);
    return 'hardlink';
  } catch {
    copyFileSync(target, linkPath);
    return 'copy';
  }
}

function walkFiles(root, base = root, out = []) {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const full = join(root, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) walkFiles(full, base, out);
    else if (entry.isFile()) out.push(relative(base, full));
  }
  return out;
}

function moveFile(src, dst) {
  ensureDir(dirname(dst));
  try {
    renameSync(src, dst);
  } catch {
    copyFileSync(src, dst);
    unlinkSync(src);
  }
}

function removeEmptyDirs(root) {
  if (!existsSync(root) || isLink(root)) return;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.isDirectory()) removeEmptyDirs(join(root, entry.name));
  }
  if (readdirSync(root).length === 0) rmdirSync(root);
}

/**
 * Move every file of `src` into `dst` without overwriting anything.
 * Same path in both: the larger file stays in `dst` (transcripts are append-only, so larger
 * means more complete) and the other one is kept under `conflictsDir`. Nothing is deleted.
 */
export function mergeMoveDir(src, dst, conflictsDir) {
  const report = { moved: 0, kept: 0, conflicts: [] };
  for (const rel of walkFiles(src)) {
    const from = join(src, rel);
    const to = join(dst, rel);
    if (!existsSync(to)) {
      moveFile(from, to);
      report.moved += 1;
      continue;
    }
    const a = statSync(from);
    const b = statSync(to);
    const parking = join(conflictsDir, rel);
    if (a.size > b.size) {
      moveFile(to, parking);
      moveFile(from, to);
    } else {
      moveFile(from, parking);
    }
    report.kept += 1;
    report.conflicts.push(rel);
  }
  removeEmptyDirs(src);
  return report;
}

export function fileMtimeMs(path) {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return null;
  }
}

/** Copy `src` over `dst` when src is newer (or dst missing). Returns true when copied. */
export function copyIfNewer(src, dst) {
  const s = fileMtimeMs(src);
  if (s === null) return false;
  const d = fileMtimeMs(dst);
  if (d !== null && d >= s) return false;
  ensureDir(dirname(dst));
  copyFileSync(src, dst);
  return true;
}
