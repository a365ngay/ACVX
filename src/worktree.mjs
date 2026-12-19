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
import { copyFileSync, existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { ensureDir, isLink, linkDir, removeLink } from './fsx.mjs';

const LINK_DIRS = ['node_modules', '.venv', 'venv', 'vendor', 'packages'];
const MAX_COPY = 2000;
const ID = { GIT_AUTHOR_NAME: 'acm', GIT_AUTHOR_EMAIL: 'acm@localhost', GIT_COMMITTER_NAME: 'acm', GIT_COMMITTER_EMAIL: 'acm@localhost' };

function git(cwd, args, { input = null, env = process.env, timeout = 180_000 } = {}) {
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

/** Make a worktree for one task from the folder as it is now. Returns { path, base }. */
export async function createWorktree(cfg, cwd, label, { env = process.env } = {}) {
  const root = ensureDir(join(cfg.hub, 'worktrees'));
  const path = join(root, `${String(label).replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || 'task'}-${randomBytes(3).toString('hex')}`);
  // the current commit plus tracked changes not committed yet (nothing is stored in the project)
  const stash = (await git(cwd, ['stash', 'create'], { env })).toString().trim();
  const from = stash || 'HEAD';
  await git(cwd, ['worktree', 'add', '--detach', path, from], { env });
  try {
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
    await git(path, ['commit', '-q', '--allow-empty', '--no-verify', '-m', 'acm: task base'], { env });
    const base = (await git(path, ['rev-parse', 'HEAD'], { env })).toString().trim();
    return { path, base };
  } catch (e) {
    await removeWorktree(cwd, path, { env }).catch(() => {});
    throw e;
  }
}

/** The task's changes as a binary patch (empty when it changed nothing). */
export async function worktreePatch(path, base, { env = process.env } = {}) {
  await git(path, ['add', '-A'], { env });
  return git(path, ['diff', '--cached', '--binary', '--no-renames', base], { env });
}

/**
 * Bring a task's changes into the project folder. Applied only if the whole patch applies cleanly;
 * otherwise nothing changes there and the patch is saved next to the worktree.
 * Returns { applied, files, patchFile, error }.
 */
export async function applyWorktree(cwd, path, base, { env = process.env } = {}) {
  const patch = await worktreePatch(path, base, { env });
  if (!patch.length) return { applied: true, files: [] };
  const files = (await git(path, ['diff', '--cached', '--name-only', '--no-renames', '-z', base], { env })).toString('utf8').split('\0').filter(Boolean);
  try {
    await git(cwd, ['apply', '--check', '--whitespace=nowarn', '-'], { input: patch, env });
    await git(cwd, ['apply', '--whitespace=nowarn', '-'], { input: patch, env });
    return { applied: true, files };
  } catch (e) {
    const patchFile = `${path}.patch`;
    writeFileSync(patchFile, patch);
    return { applied: false, files, patchFile, error: e.message };
  }
}

export async function removeWorktree(cwd, path, { env = process.env } = {}) {
  // links first, so removing the worktree never reaches into the project's own folders
  for (const d of LINK_DIRS) { if (isLink(join(path, d))) { try { removeLink(join(path, d)); } catch { /* checked below */ } } }
  if (LINK_DIRS.some((d) => isLink(join(path, d)))) return false; // a link is left: keep the worktree rather than risk it
  try { await git(cwd, ['worktree', 'remove', '--force', path], { env }); } catch { /* gone already */ }
  await git(cwd, ['worktree', 'prune'], { env }).catch(() => {});
  return true;
}
