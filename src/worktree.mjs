/*
 * Isolated workspaces for team tasks that run in parallel (git worktrees).
 *
 * Each task gets its own copy of the project in <hub>/worktrees/, made from the folder as it is
 * now: the current commit, plus your uncommitted changes and new (not ignored) files. Dependency
 * folders that git ignores (node_modules, .venv, vendor…) are linked in, so builds and tests run.
 * When the task is done, its changes come back to the project folder as a patch, applied only when
 * it applies cleanly; otherwise the worktree is kept and its patch saved, and the team is told.
 *
 * The project's branch, index and history are never changed: nothing is committed there. The only
 * trace in the project's repository is the worktree entry while a task runs (removed after).
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';

import { ensureDir, isLink, linkDir, readJson, removeLink, writeJsonAtomic } from './fsx.mjs';

export const LINK_DIRS = ['node_modules', '.venv', 'venv', 'vendor', 'packages'];
const MAX_COPY = 2000;
const BASE = 'acm: task base';
const ID = { GIT_AUTHOR_NAME: 'acm', GIT_AUTHOR_EMAIL: 'acm@localhost', GIT_COMMITTER_NAME: 'acm', GIT_COMMITTER_EMAIL: 'acm@localhost' };

export function git(cwd, args, { input = null, env = process.env, timeout = 180_000 } = {}) {
  return new Promise((done, fail) => {
    const child = spawn('git', ['-c', 'core.autocrlf=false', '-c', 'core.longpaths=true', '-c', 'core.quotepath=false', ...args], {
      cwd, env: { ...env, ...ID, GIT_TERMINAL_PROMPT: '0' }, windowsHide: true,
    });
    const out = [];
    const err = [];
    const timer = setTimeout(() => { child.kill(); fail(new Error('git chạy quá lâu')); }, timeout);
    child.stdout.on('data', (b) => out.push(b));
    child.stderr.on('data', (b) => err.push(b));
    child.on('error', (e) => { clearTimeout(timer); fail(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) done(Buffer.concat(out));
      else fail(new Error(Buffer.concat(err).toString('utf8').trim().split('\n').slice(-2).join(' ') || `git thoát mã ${code}`));
    });
    child.stdin.end(input ?? undefined);
  });
}

/** Why tasks of this folder cannot get their own worktree, or null when they can. */
export async function worktreeBlocker(cwd) {
  try {
    const top = (await git(cwd, ['rev-parse', '--show-toplevel'])).toString().trim();
    // git answers with the real path; the folder may be written through a link or a short 8.3 name
    const real = (p) => realpathSync.native(p).toLowerCase();
    if (real(top) !== real(cwd)) return 'thư mục làm việc không phải gốc của repo git';
    await git(cwd, ['rev-parse', '--verify', 'HEAD']);
    return null;
  } catch {
    return 'thư mục không phải repo git có ít nhất một commit';
  }
}

/**
 * One lock for everything that reads or writes the project folder (making a worktree from it,
 * applying a patch to it), so parallel tasks never interleave there.
 */
export function folderLock() {
  let tail = Promise.resolve();
  return (fn) => {
    const run = tail.then(fn, fn);
    tail = run.catch(() => {});
    return run;
  };
}

export const copiesDir = (cfg) => join(cfg.hub, 'worktrees');
/** What a copy is for, next to it: { cwd, task, chat, at, base, pid }; `pid` only while a team works in it. */
export const copyNote = (path) => `${path}.json`;

/** Make a worktree for one task from the folder as it is now. Returns { path, base }. `project`: whose it is, when `cwd` is a copy itself. */
export async function createWorktree(cfg, cwd, label, { env = process.env, task = null, chat = null, project = cwd } = {}) {
  const root = ensureDir(copiesDir(cfg));
  const path = join(root, `${String(label).replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || 'task'}-${randomBytes(3).toString('hex')}`);
  // the current commit plus tracked changes not committed yet (nothing is stored in the project)
  const stash = (await git(cwd, ['stash', 'create'], { env })).toString().trim();
  const from = stash || 'HEAD';
  const note = { cwd: project, task, chat, at: Date.now(), pid: process.pid };
  try {
    writeJsonAtomic(copyNote(path), note);
    await git(cwd, ['worktree', 'add', '--detach', path, from], { env });
    // new files you have not added to git yet
    const others = (await git(cwd, ['ls-files', '--others', '--exclude-standard', '-z'], { env })).toString('utf8').split('\0').filter(Boolean);
    for (const rel of others.slice(0, MAX_COPY)) {
      const dst = join(path, rel);
      mkdirSync(dirname(dst), { recursive: true });
      try { copyFileSync(join(cwd, rel), dst); } catch { /* locked or gone */ }
    }
    // dependency folders git ignores: linked, so the task can build and test
    for (const d of LINK_DIRS) {
      const src = join(cwd, d);
      if (existsSync(src) && !existsSync(join(path, d))) {
        try { linkDir(src, join(path, d)); } catch { /* not allowed here: the task installs them if needed */ }
      }
    }
    // what the task starts from, so its patch is only its own work
    await git(path, ['add', '-A'], { env });
    await git(path, ['commit', '-q', '--allow-empty', '--no-verify', '-m', BASE], { env });
    const base = (await git(path, ['rev-parse', 'HEAD'], { env })).toString().trim();
    writeJsonAtomic(copyNote(path), { ...note, base });
    return { path, base };
  } catch (e) {
    await removeWorktree(cwd, path, { env }).catch(() => {});
    throw e;
  }
}

/** This program works in that copy from now on (again): until it is done with it, nobody deletes or applies it. */
export function useWorktree(path) {
  const { why, clash, restored, outcome, gate, ...note } = readJson(copyNote(path), null) ?? {};
  writeJsonAtomic(copyNote(path), { ...note, pid: process.pid });
}

/** What is in a copy now, as the name git has for it. */
export async function treeOf(path, { env = process.env } = {}) {
  await git(path, ['add', '-A'], { env });
  return (await git(path, ['write-tree'], { env })).toString().trim();
}

/** Files your check reads and Git does not follow (check-inputs.mjs): the copy gets them too, and no patch has them. */
export function copyInputs(names, from, to) {
  for (const n of names ?? []) {
    const [src, dst] = [join(from, n), join(to, n)];
    if (isAbsolute(n) || !existsSync(src) || existsSync(dst)) continue;
    try { mkdirSync(dirname(dst), { recursive: true }); cpSync(src, dst, { recursive: true }); } catch { /* the check says what it misses */ }
  }
}

/** The commit a copy started from, when its note does not tell. */
const startOf = async (path, env) => (await git(path, ['log', '--format=%H', '-1', '--fixed-strings', `--grep=${BASE}`], { env })).toString().trim() || 'HEAD';

/** The task's changes as a binary patch (empty when it changed nothing). `base` unknown: it is looked up. */
export async function worktreePatch(path, base, { env = process.env } = {}) {
  await git(path, ['add', '-A'], { env });
  return git(path, ['diff', '--cached', '--binary', '--no-renames', base ?? await startOf(path, env)], { env });
}

/**
 * The files a task changed: [{ path, was }], `was` the id of what the copy started from (null: it was not there).
 * Read from the copy itself, so also what a command made, renamed (the old name and the new one) or deleted.
 */
async function changedIn(path, base, env) {
  const raw = (await git(path, ['diff', '--cached', '--raw', '--no-abbrev', '--no-renames', '-z', base], { env })).toString('utf8').split('\0');
  const out = [];
  for (let i = 0; i + 1 < raw.length; i += 2) out.push({ path: raw[i + 1], was: /^:\d+ \d+ ([0-9a-f]+) /.exec(raw[i])[1].replace(/^0+$/, '') || null });
  return out;
}

/** Of these files, the ones that are not in the project as the copy started from: something else changed them there since. */
async function changedThere(cwd, files, env) {
  const kind = (f) => { try { return lstatSync(join(cwd, f.path)).isFile() ? 'file' : 'other'; } catch { return null; } };
  const there = files.map((f) => ({ ...f, kind: kind(f) }));
  const same = new Set();
  const read = there.filter((f) => f.was && f.kind === 'file' && !/[\r\n]/.test(f.path));
  // as git would take the file in, or byte for byte: either way it is what the copy began with
  for (const raw of [[], ['--no-filters']]) {
    const left = read.filter((f) => !same.has(f));
    if (!left.length) break;
    const ids = (await git(cwd, ['hash-object', ...raw, '--stdin-paths'], { input: `${left.map((f) => f.path).join('\n')}\n`, env })).toString().trim().split('\n');
    left.forEach((f, i) => { if (ids[i] === f.was) same.add(f); });
  }
  return there.filter((f) => (f.was ? !f.kind || (read.includes(f) && !same.has(f)) : f.kind)).map((f) => f.path);
}

/**
 * Bring a task's changes into the project folder. Applied only if the whole patch applies cleanly;
 * otherwise nothing changes there and the patch is saved next to the worktree.
 * Returns { applied, files, met, patchFile, error }. `met`: the files that something else had changed in the
 * project since the copy was made, whether both changes fit together or not.
 */
export async function applyWorktree(cwd, path, base, { env = process.env } = {}) {
  const patch = await worktreePatch(path, base, { env });
  if (!patch.length) return { applied: true, files: [] };
  const mine = await changedIn(path, base, env);
  const files = mine.map((f) => f.path);
  const met = await changedThere(cwd, mine, env).catch(() => []); // only to say why: what fits is for git to decide
  try {
    await git(cwd, ['apply', '--check', '--whitespace=nowarn', '-'], { input: patch, env });
    await git(cwd, ['apply', '--whitespace=nowarn', '-'], { input: patch, env });
    return { applied: true, files, met };
  } catch (e) {
    const patchFile = `${path}.patch`;
    writeFileSync(patchFile, patch, { mode: 0o600 });
    return { applied: false, files, met, patchFile, error: e.message };
  }
}

/** Try a patch on the project (`check`), or as already being there (`reverse`): true when it fits. Without `check` it is applied, or throws. */
export async function applyPatch(cwd, patch, { check = false, reverse = false, env = process.env } = {}) {
  const args = ['apply', ...(check ? ['--check'] : []), ...(reverse ? ['-R'] : []), '--whitespace=nowarn', '-'];
  try { await git(cwd, args, { input: patch, env }); return true; } catch (e) { if (check) return false; throw e; }
}

/**
 * The files that are otherwise in the project now than a copy began with: changed, new or gone. None: what was checked in
 * the copy is what the project gets. Only looked at, with a list of its own; null when it cannot be told.
 */
export async function movedSince(cwd, base, { env = process.env } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'acvx-since-'));
  const own = { ...env, GIT_INDEX_FILE: join(dir, 'index') };
  try {
    await git(cwd, ['read-tree', base], { env: own });
    await git(cwd, ['update-index', '-q', '--refresh'], { env: own }).catch(() => {}); // it says so when some did change
    const names = async (...args) => (await git(cwd, args, { env: own })).toString('utf8').split('\0').filter(Boolean);
    const [changed, others, had] = await Promise.all([names('diff-files', '-z', '--name-only'), names('ls-files', '-o', '--exclude-standard', '-z'), names('ls-files', '-z', '--', ...LINK_DIRS)]);
    // a folder of dependencies is linked into the copy, not copied; one of that name with files of the project in it is the project's
    const ours = new Set(had.map((p) => p.split('/')[0]));
    const linked = (p) => { const top = p.split('/')[0]; return LINK_DIRS.includes(top) && !ours.has(top); };
    return [...new Set([...changed, ...others.filter((p) => !linked(p))])];
  } catch { return null; } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** The names of the files a copy changed. */
export async function worktreeFiles(path, base, { env = process.env } = {}) {
  await git(path, ['add', '-A'], { env });
  return (await changedIn(path, base ?? await startOf(path, env), env)).map((f) => f.path);
}

/** The same for reading, as text. `base` unknown: the commit the task started from is looked up. */
export async function worktreeChanges(path, base = null, { env = process.env } = {}) {
  const from = base ?? await startOf(path, env);
  await git(path, ['add', '-A'], { env });
  return (await git(path, ['diff', '--cached', '--no-renames', '--no-color', '--no-ext-diff', from], { env })).toString('utf8');
}

/** The team is done with this copy but it stays: from now on you may delete it (team-copies.mjs). `clash`: the files in the way, in words. */
export function keepWorktree(path, why = null, clash = [], more = {}) {
  const { pid, ...note } = readJson(copyNote(path), null) ?? {};
  try { writeJsonAtomic(copyNote(path), { ...note, ...more, ...(why ? { why } : {}), ...(clash.length ? { clash: clash.slice(0, 20) } : {}) }); } catch { /* it then counts as in use until ACVX closes */ }
}

/**
 * A task that did not finish: the copy goes (it is as big as the project), what the agent changed in
 * it stays as a patch that can still be brought in (team-copies.mjs). Returns the number of files, 0
 * when it changed nothing. When no patch can be made, or the folder is in use, the copy itself stays.
 */
export async function setAside(cwd, path, base, { env = process.env } = {}) {
  let patch;
  try { patch = await worktreePatch(path, base, { env }); } catch { keepWorktree(path, 'unfinished'); return null; }
  if (!patch.length) { await removeWorktree(cwd, path, { env }); return 0; }
  const { pid, ...note } = readJson(copyNote(path), null) ?? {};
  const file = `${path}.patch`;
  writeFileSync(file, patch, { mode: 0o600 });
  await removeWorktree(cwd, path, { env }).catch(() => {});
  if (existsSync(path)) { rmSync(file, { force: true }); keepWorktree(path, 'unfinished'); } else writeJsonAtomic(copyNote(path), { cwd, ...note, why: 'unfinished' });
  return (patch.toString('latin1').match(/^diff --git /gm) ?? []).length;
}

/** Take the project's linked folders out of a copy. false: one is left, so the copy must not be removed. */
export function unlinkShared(path) {
  for (const d of LINK_DIRS) { if (isLink(join(path, d))) { try { removeLink(join(path, d)); } catch { /* checked below */ } } }
  if (LINK_DIRS.some((d) => isLink(join(path, d)))) return false;
  return true;
}

export const pruneWorktrees = (cwd, { env = process.env } = {}) => git(cwd, ['worktree', 'prune'], { env }).catch(() => {});

export async function removeWorktree(cwd, path, { env = process.env } = {}) {
  // links first, so removing the worktree never reaches into the project's own folders
  if (!unlinkShared(path)) return false;
  try { await git(cwd, ['worktree', 'remove', '--force', path], { env }); } catch { /* gone already */ }
  await pruneWorktrees(cwd, { env });
  if (!existsSync(path)) rmSync(copyNote(path), { force: true });
  return true;
}
