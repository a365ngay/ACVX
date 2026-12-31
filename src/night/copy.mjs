/*
 * The copy one job works in: the files of one commit, in a folder of its own without a .git. What Git needs to compare
 * it is beside it, out of the agent's reach, and new objects go there too: the project's own .git is only read.
 *
 *   <root>/<id>/copy   the files     <root>/<id>/check  the same for the check, made from the result
 *   <root>/<id>/tmp    for the agent's passing files     <root>/<id>/git  index and objects, kept until you decide
 */
import { execFile } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, realpathSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

import { ensureDir, isLink, linkDir, removeLink } from '../fsx.mjs';
import { LINK_DIRS, git } from '../worktree.mjs';

const run = promisify(execFile);
const text = (b) => b.toString('utf8').trim();
const list = (b) => b.toString('utf8').split('\0').filter(Boolean);

/** A path you may list: in the project, not the project itself, and nothing that steers Git or an agent. */
export function listed(raw) {
  const p = String(raw ?? '').trim().replaceAll('\\', '/').replace(/^\.\//, '');
  const parts = p.replace(/\/$/, '').split('/');
  const bad = !p || p.length > 300 || /[\0-\x1f*?"<>|[\]{}]/.test(p) || /^([a-z]:|\/|~)/i.test(p) || parts.some((x) => !x || x === '.' || x === '..' || /[. ]$/.test(x)) || parts.some((x) => /^\.(git|codex|agents)$/i.test(x));
  return bad ? null : p;
}
/** Is this file one of those, or in one of those folders? As written: a disk that takes A for a does not make them one here. */
export const allowed = (files, path) => files.some((f) => { const x = f.replace(/\/$/, ''); return path === x || path.startsWith(`${x}/`); });

/** The commit a job starts from. Throws unless the folder is the top of a repository with nothing changed in it. */
export async function cleanBase(cwd, { env = process.env } = {}) {
  let sha;
  try {
    const top = text(await git(cwd, ['rev-parse', '--show-toplevel'], { env }));
    const real = (p) => realpathSync.native(p).toLowerCase();
    if (real(top) !== real(cwd)) throw new Error('not the top');
    sha = text(await git(cwd, ['rev-parse', '--verify', 'HEAD^{commit}'], { env }));
  } catch { throw new Error('Cần một dự án Git, mở ở thư mục gốc và có ít nhất một commit'); }
  // as you see it: with your own settings for the ends of lines
  const { stdout } = await run('git', ['status', '--porcelain', '--untracked-files=normal'], { cwd, env: { ...env, GIT_OPTIONAL_LOCKS: '0' }, windowsHide: true, maxBuffer: 64e6 });
  if (stdout.trim()) throw new Error('Dự án còn thay đổi chưa commit. Commit hoặc cất đi trước, để mọi việc bắt đầu từ cùng một bản.');
  return sha;
}

export function space(root, id) {
  const dir = join(root, id);
  const at = { dir, copy: join(dir, 'copy'), check: join(dir, 'check'), tmp: join(dir, 'tmp'), own: join(dir, 'git') };
  const drop = (path) => {
    for (const d of LINK_DIRS) if (isLink(join(path, d))) removeLink(join(path, d)); // before the rest, so that nothing behind them goes
    rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  };
  /** Git on the project's objects, with everything it writes in this job's own folder. */
  async function plumbing(cwd, work, index, env) {
    const [gitDir, objects] = text(await git(cwd, ['rev-parse', '--path-format=absolute', '--absolute-git-dir', '--git-path', 'objects'], { env })).split(/\r?\n/);
    ensureDir(join(at.own, 'objects'));
    const vars = { ...env, GIT_DIR: gitDir, GIT_WORK_TREE: work, GIT_INDEX_FILE: join(at.own, index), GIT_OBJECT_DIRECTORY: join(at.own, 'objects'), GIT_ALTERNATE_OBJECT_DIRECTORIES: objects, GIT_OPTIONAL_LOCKS: '0' };
    return (args, more = {}) => git(work, ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', ...args], { env: vars, ...more });
  }
  return {
    ...at,
    /** Fills `copy` or `check` with a commit or a tree. Returns the real folders that are linked in. */
    async fill(cwd, from, which = 'copy', { env = process.env } = {}) {
      drop(at[which]);
      mkdirSync(at[which], { recursive: true });
      ensureDir(at.tmp);
      const g = await plumbing(cwd, at[which], which, env);
      await g(['read-tree', from]);
      await g(['checkout-index', '-a', '-f', '-q']);
      const deps = LINK_DIRS.filter((d) => existsSync(join(cwd, d)) && !existsSync(join(at[which], d)));
      for (const d of deps) linkDir(join(cwd, d), join(at[which], d));
      return deps.map((d) => realpathSync.native(join(cwd, d)));
    },
    /** What the copy is now: { tree, files: [{ path, add, del, binary }], bad: [{ path, why }], ignored }. */
    async collect(cwd, base, files, { env = process.env } = {}) {
      const g = await plumbing(cwd, at.copy, 'copy', env);
      const but = LINK_DIRS.filter((d) => isLink(join(at.copy, d))).map((d) => `:(top,exclude,literal)${d}`);
      // an ignored link is left out anyway, and Git refuses to have it named
      const named = [];
      for (const b of but) if (!await g(['check-ignore', '-q', '--', b.split(')')[1]]).then(() => true, () => false)) named.push(b);
      await g(['add', '-A', '--', '.', ...named]);
      const tree = text(await g(['write-tree']));
      const bad = [];
      const raw = list(await g(['diff-tree', '-r', '-z', '--no-renames', '--raw', base, tree]));
      for (let i = 0; i < raw.length; i += 2) {
        const [, mode] = raw[i].split(' '); const path = raw[i + 1];
        if (!allowed(files, path)) bad.push({ path, why: 'outside' });
        else if (['120000', '160000'].includes(mode)) bad.push({ path, why: 'link' });
      }
      const stat = list(await g(['diff-tree', '-r', '-z', '--no-renames', '--numstat', base, tree])).map((l) => { const [add, del, ...p] = l.split('\t'); return { path: p.join('\t'), add: Number(add) || 0, del: Number(del) || 0, binary: add === '-' }; });
      const ignored = list(await g(['ls-files', '-z', '-o', '-i', '--exclude-standard', '--directory'])).filter((p) => !LINK_DIRS.includes(p.replace(/\/$/, '')));
      return { tree, files: stat, bad, ignored: ignored.length };
    },
    async diff(cwd, base, tree, path, { env = process.env } = {}) {
      const g = await plumbing(cwd, dir, 'none', env);
      return (await g(['diff', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', base, tree, '--', `:(top,literal)${path}`])).toString('utf8').slice(0, 400_000);
    },
    /**
     * Each changed path in the project now: 'base' as the job found it, 'done' as the job made it, 'other' something else.
     * Compared with your own settings for the ends of lines, as Git itself would.
     */
    async standing(cwd, base, tree, paths, { env = process.env } = {}) {
      const g = await plumbing(cwd, cwd, 'none', env);
      const eol = await eolOf(cwd, env);
      const blob = async (of, p) => text(await g(['ls-tree', of, '--', `:(top,literal)${p}`])).split(/\s/)[2] ?? null;
      const out = new Map();
      for (const p of paths) {
        const st = lstatSync(join(cwd, p), { throwIfNoEntry: false });
        const there = !st ? null : st.isFile() && !throughLink(cwd, p) ? text(await g([...eol, 'hash-object', `--path=${p}`, '--', join(cwd, p)])) : 'x';
        const [was, is] = [await blob(base, p), await blob(tree, p)];
        out.set(p, there === is ? 'done' : there === was ? 'base' : 'other');
      }
      return out;
    },
    /** Writes the result of these paths into the project's folder. Its index and history are not touched. */
    async put(cwd, tree, paths, { env = process.env } = {}) {
      const g = await plumbing(cwd, cwd, 'put', env);
      const eol = await eolOf(cwd, env);
      await g(['read-tree', tree]);
      const has = new Set(list(await g(['ls-files', '-z'])));
      const write = paths.filter((p) => has.has(p));
      if (write.length) await g([...eol, 'checkout-index', '-f', '-z', '--stdin'], { input: write.map((p) => `${p}\0`).join('') });
      for (const p of paths.filter((x) => !has.has(x))) rmSync(join(cwd, p), { force: true });
    },
    /** The files go; what Git needs to show and apply the result stays. */
    dropFiles() { for (const p of [at.copy, at.check, at.tmp]) drop(p); },
    remove() { for (const p of [at.copy, at.check]) drop(p); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); },
  };
}

function throughLink(cwd, p) {
  for (let d = dirname(p); d !== '.'; d = dirname(d)) if (isLink(join(cwd, d))) return true;
  return false;
}
/** Your setting for the ends of lines: git() of worktree.mjs switches it off for its own work. */
async function eolOf(cwd, env) {
  const { stdout } = await run('git', ['config', '--get', 'core.autocrlf'], { cwd, env, windowsHide: true }).catch(() => ({ stdout: '' }));
  return ['-c', `core.autocrlf=${stdout.trim() || 'false'}`];
}
