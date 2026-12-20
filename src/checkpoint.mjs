/*
 * Checkpoints: what one turn changed in the project folder, and a way to take it back.
 *
 * Before and after each turn acm records the folder in a shadow git repository of its own
 * (<hub>/checkpoints/<hash of folder>.git, work tree = the project). The project's own .git is
 * never touched; its .gitignore files are honoured, and heavy folders (node_modules, build output,
 * virtual envs) are always left out. The diff between the two snapshots is the turn's changes.
 *
 * Undo puts back the files that turn changed, but only those still exactly as the turn left them:
 * a file edited again since (by you or a later turn) is reported as a conflict and kept. A snapshot
 * is taken first, so an undo can itself be looked at.
 */
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, parse, resolve, sep } from 'node:path';

import { ensureDir } from './fsx.mjs';

const EXCLUDES = [
  '.git/', 'node_modules/', 'bower_components/', '.venv/', 'venv/', '__pycache__/', '*.pyc',
  'dist/', 'build/', 'out/', 'target/', 'bin/Debug/', 'bin/Release/', 'obj/', '.next/', '.nuxt/',
  '.angular/', '.turbo/', '.cache/', '.gradle/', '.idea/', '.vs/', 'coverage/', '*.log',
  '.ua/', '.understand-anything/', '.DS_Store', 'Thumbs.db',
];
const TIMEOUT = 120_000;
const MAX_DIFF = 400_000;

function git(args, { gitDir, cwd, input = null, timeout = TIMEOUT, env = process.env, bare = false } = {}) {
  return new Promise((done, fail) => {
    const child = spawn('git', [...(bare ? [] : [`--git-dir=${gitDir}`, `--work-tree=${cwd}`]), '-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false', '-c', 'core.quotepath=false', '-c', 'core.longpaths=true', ...args], {
      cwd, env: { ...env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' }, windowsHide: true,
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
      else fail(new Error(Buffer.concat(err).toString('utf8').trim().split('\n').pop() || `git thoát mã ${code}`));
    });
    if (input != null) child.stdin.end(input); else child.stdin.end();
  });
}

/** Folders too broad to snapshot: a drive root or your home folder itself. */
export function snapshotAllowed(cwd) {
  if (!cwd || !existsSync(cwd)) return false;
  try { if (!statSync(cwd).isDirectory()) return false; } catch { return false; }
  const p = resolve(cwd).toLowerCase().replace(/[\\/]+$/, '');
  return p !== parse(resolve(cwd)).root.toLowerCase().replace(/[\\/]+$/, '') && p !== resolve(homedir()).toLowerCase();
}

function repoFor(cfg, cwd) {
  const key = createHash('sha1').update(resolve(cwd).toLowerCase()).digest('hex').slice(0, 16);
  return join(ensureDir(join(cfg.hub, 'checkpoints')), `${key}.git`);
}

async function ensureRepo(gitDir, cwd, env) {
  if (existsSync(join(gitDir, 'HEAD'))) return;
  ensureDir(gitDir);
  await git(['init', '-q', '--bare', gitDir], { gitDir, cwd, env, bare: true });
  await git(['config', 'core.bare', 'false'], { gitDir, cwd, env });
  writeFileSync(join(ensureDir(join(gitDir, 'info')), 'exclude'), `${EXCLUDES.join('\n')}\n`);
}

// Chats sharing a project also share a shadow index. Keep add/write-tree pairs together.
const snapshots = new Map();

export async function snapshot(cfg, cwd, label = 'acm', { env = process.env } = {}) {
  const gitDir = repoFor(cfg, cwd);
  const next = (snapshots.get(gitDir) ?? Promise.resolve()).then(() => capture(gitDir, cwd, label, env));
  const tail = next.catch(() => {});
  snapshots.set(gitDir, tail);
  try { return await next; }
  finally { if (snapshots.get(gitDir) === tail) snapshots.delete(gitDir); }
}

async function capture(gitDir, cwd, label, env) {
  await ensureRepo(gitDir, cwd, env);
  const latest = git(['log', '-1', '--format=%H %T', 'refs/acm/latest', '--'], { gitDir, cwd, env })
    .then((b) => b.toString().trim().split(' '), () => []);
  // the first time every file is new: into one pack, not a file each (10,000 files: 20 s on Windows).
  // Only where they are put differs; the same content gets the same names.
  const firstTime = existsSync(join(gitDir, 'index')) ? [] : ['-c', 'core.bigFileThreshold=1'];
  await git([...firstTime, 'add', '-A', '--ignore-errors', '.'], { gitDir, cwd, env }).catch(async (e) => {
    // a file locked by another program: record the rest
    if (!/unable to index|failed to insert|Permission denied/i.test(e.message)) throw e;
  });
  const tree = (await git(['write-tree'], { gitDir, cwd, env })).toString().trim();
  const [parent, previousTree] = await latest;
  if (parent && tree === previousTree) return parent;
  const commitEnv = { ...env, GIT_AUTHOR_NAME: 'acm', GIT_AUTHOR_EMAIL: 'acm@localhost', GIT_COMMITTER_NAME: 'acm', GIT_COMMITTER_EMAIL: 'acm@localhost' };
  const id = (await git(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', label], { gitDir, cwd, env: commitEnv })).toString().trim();
  await git(['update-ref', 'refs/acm/latest', id], { gitDir, cwd, env });
  return id;
}

const SHA = /^[0-9a-f]{40,64}$/;
function checkSha(...ids) {
  for (const id of ids) if (!SHA.test(String(id))) throw new Error('Mã snapshot không hợp lệ');
}

/** Files that differ between two snapshots: [{ status: 'A'|'M'|'D', path, add, del, binary }]. */
export async function changes(cfg, cwd, pre, post, { env = process.env } = {}) {
  checkSha(pre, post);
  if (pre === post) return [];
  const gitDir = repoFor(cfg, cwd);
  const [names, stats] = await Promise.all(['--name-status', '--numstat'].map(async (format) =>
    (await git(['diff', format, '--no-renames', '-z', pre, post], { gitDir, cwd, env })).toString('utf8').split('\0')));
  const num = new Map();
  for (const s of stats) {
    const m = /^(-|\d+)\t(-|\d+)\t(.+)$/.exec(s);
    if (m) num.set(m[3], { add: m[1] === '-' ? 0 : Number(m[1]), del: m[2] === '-' ? 0 : Number(m[2]), binary: m[1] === '-' });
  }
  const out = [];
  for (let i = 0; i + 1 < names.length; i += 2) {
    const status = names[i].charAt(0);
    const path = names[i + 1];
    if (!path || !'AMDT'.includes(status)) continue;
    out.push({ status: status === 'T' ? 'M' : status, path, ...(num.get(path) ?? { add: 0, del: 0, binary: false }) });
  }
  return out;
}

/** What one turn changed, as it is kept with the chat; null when nothing did. */
export async function turnChanges(cfg, cwd, pre, post, more) {
  const files = await changes(cfg, cwd, pre, post);
  if (!files.length) return null;
  return {
    id: randomBytes(4).toString('hex'), at: new Date().toISOString(), pre, post, ...more,
    files: files.length, add: files.reduce((n, f) => n + f.add, 0), del: files.reduce((n, f) => n + f.del, 0),
    list: files.slice(0, 200),
  };
}

/** Unified diff of one file between two snapshots (cut at a size a page can show). */
export async function fileDiff(cfg, cwd, pre, post, path, { env = process.env } = {}) {
  checkSha(pre, post);
  const gitDir = repoFor(cfg, cwd);
  const buf = await git(['--literal-pathspecs', 'diff', '--no-renames', '--no-color', '-U3', pre, post, '--', String(path)], { gitDir, cwd, env });
  const text = buf.toString('utf8');
  return text.length > MAX_DIFF ? { text: `${text.slice(0, MAX_DIFF)}\n… (diff quá dài, đã cắt)`, cut: true } : { text, cut: false };
}

/** Path inside cwd (refuses anything that would leave it). */
function inside(cwd, rel) {
  const root = resolve(cwd);
  const abs = resolve(root, rel);
  if (abs !== root && !abs.startsWith(root.endsWith(sep) ? root : root + sep)) throw new Error(`Đường dẫn ra ngoài thư mục dự án: ${rel}`);
  return abs;
}

/**
 * Put back what one turn changed. Only files still as the turn left them are restored; the rest
 * come back as conflicts. Returns { restored, removed, conflicts, safety } (safety: snapshot before undo).
 */
export async function undo(cfg, cwd, pre, post, { env = process.env, onlyPath = null, skip = [] } = {}) {
  checkSha(pre, post);
  const gitDir = repoFor(cfg, cwd);
  const excluded = new Set(skip);
  const list = (await changes(cfg, cwd, pre, post, { env }))
    .filter(f => !excluded.has(f.path) && (onlyPath === null || f.path === onlyPath));
  const safety = await snapshot(cfg, cwd, 'acm: trước khi hoàn tác', { env });
  const now = new Set((await changes(cfg, cwd, post, safety, { env })).map((f) => f.path));
  const restored = [];
  const removed = [];
  const conflicts = [];
  const toCheckout = [];
  for (const f of list) {
    if (now.has(f.path)) { conflicts.push(f.path); continue; }
    if (f.status === 'A') {
      const abs = inside(cwd, f.path);
      try { rmSync(abs, { force: true }); removed.push(f.path); } catch { conflicts.push(f.path); }
    } else {
      inside(cwd, f.path);
      toCheckout.push(f.path);
    }
  }
  for (let i = 0; i < toCheckout.length; i += 100) {
    const part = toCheckout.slice(i, i + 100);
    await git(['--literal-pathspecs', 'checkout', pre, '--', ...part], { gitDir, cwd, env });
    restored.push(...part);
  }
  return { restored, removed, conflicts, safety };
}
