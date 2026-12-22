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
 *
 * A file too large to copy (a disk image, a model) is not: its place in the snapshot holds a note with its
 * size and time. So a turn that changed it still shows it, but its content is neither shown nor undone.
 *
 * checkpoint-tidy.mjs makes a store smaller once a day. The snapshots it keeps get new names; `named` finds them.
 */
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { constants, homedir, setPriority } from 'node:os';
import { join, parse, resolve, sep } from 'node:path';

import { ensureDir } from './fsx.mjs';
import { killTree } from './spawnx.mjs';

const EXCLUDES = [
  '.git/', 'node_modules/', 'bower_components/', '.venv/', 'venv/', '__pycache__/', '*.pyc',
  'dist/', 'build/', 'out/', 'target/', 'bin/Debug/', 'bin/Release/', 'obj/', '.next/', '.nuxt/',
  '.angular/', '.turbo/', '.cache/', '.gradle/', '.idea/', '.vs/', 'coverage/', '*.log',
  '.ua/', '.understand-anything/', '.DS_Store', 'Thumbs.db',
];
const TIMEOUT = 120_000;
const MAX_DIFF = 400_000;
export const LIMITS = { file: 50 * 1024 * 1024, total: 512 * 1024 * 1024 }; // copied by one snapshot: of one file, of all that is new

/** `signal`: ends it, and what it started, before this rejects. `quiet`: it lets everything else on the computer go first. */
export function git(args, { gitDir, cwd, input = null, timeout = TIMEOUT, env = process.env, bare = false, signal = null, quiet = false } = {}) {
  return new Promise((done, fail) => {
    const child = spawn('git', [...(bare ? [] : [`--git-dir=${gitDir}`, `--work-tree=${cwd}`]), '-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false', '-c', 'core.quotepath=false', '-c', 'core.longpaths=true', ...args], {
      cwd, env: { ...env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' }, windowsHide: true,
    });
    const out = [];
    const err = [];
    let late = null;
    const end = (why) => {
      late ??= new Error(why);
      killTree(child); // on Windows `git` is only a launcher: ended alone, the real one goes on
      setTimeout(() => fail(late), 10_000).unref();
    };
    const timer = setTimeout(end, timeout, 'git chạy quá lâu');
    const stop = () => end('đã dừng');
    if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop, { once: true });
    if (quiet && child.pid) try { setPriority(child.pid, constants.priority.PRIORITY_LOW); } catch { /* it runs as any other */ }
    child.stdout.on('data', (b) => out.push(b));
    child.stderr.on('data', (b) => err.push(b));
    const over = () => { clearTimeout(timer); signal?.removeEventListener('abort', stop); };
    child.stdin.on('error', () => {}); // it ended before it had read everything: its exit code tells
    child.on('error', (e) => { over(); fail(e); });
    child.on('close', (code) => {
      over();
      if (late) fail(Object.assign(late, { ended: true }));
      else if (code === 0) done(Buffer.concat(out));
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

export function repoFor(cfg, cwd) {
  const key = createHash('sha1').update(resolve(cwd).toLowerCase()).digest('hex').slice(0, 16);
  return join(ensureDir(join(cfg.hub, 'checkpoints')), `${key}.git`);
}

/** The folder a store was made for; null when it is not known (made before 2.0.0 and not used since). */
export function folderOf(gitDir) {
  try { return readFileSync(join(gitDir, 'acvx-folder'), 'utf8').trim() || null; } catch { return null; }
}

async function ensureRepo(gitDir, cwd, env) {
  if (existsSync(join(gitDir, 'HEAD'))) {
    if (folderOf(gitDir) !== resolve(cwd)) try { writeFileSync(join(gitDir, 'acvx-folder'), resolve(cwd)); } catch { /* next time */ }
    return;
  }
  ensureDir(gitDir);
  await git(['init', '-q', '--bare', gitDir], { gitDir, cwd, env, bare: true });
  await git(['config', 'core.bare', 'false'], { gitDir, cwd, env });
  writeFileSync(join(ensureDir(join(gitDir, 'info')), 'exclude'), `${EXCLUDES.join('\n')}\n`);
  writeFileSync(join(gitDir, 'acvx-folder'), resolve(cwd));
}

// Chats sharing a project also share a shadow index. Keep add/write-tree pairs together.
const snapshots = new Map();
const tidying = new Map(); // store -> how to stop the tidying of it

async function alone(gitDir, job) {
  const next = (snapshots.get(gitDir) ?? Promise.resolve()).then(job)
    .catch((e) => { if (e.ended) dropHalfDone(gitDir); throw e; });
  const tail = next.catch(() => {});
  snapshots.set(gitDir, tail);
  try { return await next; }
  finally { if (snapshots.get(gitDir) === tail) snapshots.delete(gitDir); }
}

export async function snapshot(cfg, cwd, label = 'acm', { env = process.env, limits = LIMITS, timeout = TIMEOUT } = {}) {
  const gitDir = repoFor(cfg, cwd);
  tidying.get(gitDir)?.abort(); // a turn does not wait for it
  return alone(gitDir, () => capture(gitDir, cwd, label, { env, limits, timeout }));
}

/** Runs `job(signal)` while no snapshot is taken in that store. A snapshot that is asked for stops it. */
export async function whileUnused(gitDir, job, signal = null) {
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop, { once: true });
  return alone(gitDir, async () => {
    tidying.set(gitDir, ctl);
    try { return await job(ctl.signal); }
    finally { tidying.delete(gitDir); signal?.removeEventListener('abort', stop); }
  });
}

/** What a git stopped halfway leaves: its lock, which would refuse every later snapshot, and what it had copied. */
function dropHalfDone(gitDir) {
  const drop = (path) => { try { rmSync(path, { force: true }); } catch { /* still held: the next one says so */ } };
  drop(join(gitDir, 'index.lock'));
  const pack = join(gitDir, 'objects', 'pack');
  try { for (const name of readdirSync(pack)) if (/^(tmp_(pack|idx|rev|bitmap)_|\.tmp-\d+-pack-)/.test(name)) drop(join(pack, name)); } catch { /* none yet */ }
}

export const noteOf = (st) => `acvx: too large to record\nsize ${st.size}\nmodified ${new Date(st.mtimeMs).toISOString()}\n`;
export const blobId = (text, length) => createHash(length === 64 ? 'sha256' : 'sha1').update(`blob ${Buffer.byteLength(text)}\0${text}`).digest('hex');

/**
 * Of the files this snapshot would copy (new, or changed since the last one), those too large for it: [{ path, note, kept }].
 * `kept`: noted before and unchanged since, so it stays a note even when there is room now (else it would look changed).
 * A file recorded whole before and not touched since is not in question: it costs nothing.
 */
async function tooLarge(run, cwd, first, limits) {
  const [fresh, dirty] = (await Promise.all([
    run(['ls-files', '-o', '--exclude-standard', '-z']),
    first ? '' : run(['diff-files', '-z', '--no-abbrev', '--ignore-submodules']),
  ])).map((b) => b.toString('utf8').split('\0'));
  const asked = fresh.filter(Boolean).map((path) => ({ path, was: '' }));
  for (let i = 0; i + 1 < dirty.length; i += 2) asked.push({ path: dirty[i + 1], was: dirty[i].split(' ')[2] ?? '' });
  const large = [];
  const rest = [];
  for (let i = 0; i < asked.length; i += 256) {
    await Promise.all(asked.slice(i, i + 256).map(async ({ path, was }) => {
      const st = await lstat(join(cwd, path)).catch(() => null);
      if (!st?.isFile()) return;
      const note = noteOf(st);
      const kept = was === blobId(note, was.length);
      (kept || st.size > limits.file ? large : rest).push({ path, note, kept, size: st.size });
    }));
  }
  let total = rest.reduce((n, f) => n + f.size, 0);
  if (total > limits.total) {
    rest.sort((a, b) => a.size - b.size || (a.path < b.path ? 1 : -1));
    while (total > limits.total) { const f = rest.pop(); total -= f.size; large.push(f); }
  }
  return large;
}

/** Put the notes in the places of the files too large to copy. */
async function writeNotes(run, gitDir, large) {
  const news = large.filter((f) => !f.kept);
  if (!news.length) return;
  const dir = ensureDir(join(gitDir, 'acvx-notes'));
  try {
    const files = news.map((f, i) => { const p = join(dir, String(i)); writeFileSync(p, f.note); return p; });
    const ids = (await run(['hash-object', '-w', '--no-filters', '--stdin-paths'], { input: `${files.join('\n')}\n` })).toString().trim().split(/\r?\n/);
    await run(['update-index', '-z', '--index-info'], { input: news.map((f, i) => `100644 ${ids[i]}\t${f.path}\0`).join('') });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** The files that are only a note in either of two snapshots (named in their messages). */
async function notedIn(gitDir, cwd, env, ids) {
  const text = (await git(['cat-file', '--batch'], { gitDir, cwd, env, input: `${ids.join('\n')}\n` })).toString('utf8');
  return new Set([...text.matchAll(/^large (".*")$/gm)].map((m) => JSON.parse(m[1])));
}

async function capture(gitDir, cwd, label, { env, limits, timeout }) {
  await ensureRepo(gitDir, cwd, env);
  const run = (args, more) => git(args, { gitDir, cwd, env, timeout, ...more });
  const latest = git(['log', '-1', '--format=%H %T', 'refs/acm/latest', '--'], { gitDir, cwd, env })
    .then((b) => b.toString().trim().split(' '), () => []);
  // the first time every file is new: into one pack, not a file each (10,000 files: 20 s on Windows).
  // Only where they are put differs; the same content gets the same names.
  const first = !existsSync(join(gitDir, 'index'));
  const large = await tooLarge(run, cwd, first, limits);
  const add = [...(first ? ['-c', 'core.bigFileThreshold=1'] : []), 'add', '-A', '--ignore-errors'];
  const but = large.map((f) => `:(top,exclude,literal)${f.path}\0`).join('');
  await (but ? run([...add, '--pathspec-from-file=-', '--pathspec-file-nul'], { input: `.\0${but}` }) : run([...add, '.'])).catch((e) => {
    // a file locked by another program: record the rest
    if (!/unable to index|failed to insert|Permission denied/i.test(e.message)) throw e;
  });
  await writeNotes(run, gitDir, large);
  const tree = (await git(['write-tree'], { gitDir, cwd, env })).toString().trim();
  const [parent, previousTree] = await latest;
  if (parent && tree === previousTree) return parent;
  const commitEnv = { ...env, GIT_AUTHOR_NAME: 'acm', GIT_AUTHOR_EMAIL: 'acm@localhost', GIT_COMMITTER_NAME: 'acm', GIT_COMMITTER_EMAIL: 'acm@localhost' };
  const message = [label, '', ...large.map((f) => `large ${JSON.stringify(f.path)}`)].join('\n');
  const id = (await git(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-F', '-'], { gitDir, cwd, env: commitEnv, input: message })).toString().trim();
  await git(['update-ref', 'refs/acm/latest', id], { gitDir, cwd, env });
  return id;
}

/** The names snapshots got when their store was made smaller: old -> new. */
export const MOVED = 'refs/acm/moved';
export async function movedIn(gitDir, cwd, env) {
  if (!existsSync(join(gitDir, ...MOVED.split('/')))) return {};
  return JSON.parse((await git(['cat-file', 'blob', MOVED], { gitDir, cwd, env })).toString('utf8'));
}

/** These snapshots by the names they have now. Throws when one was cleared away. */
async function named(gitDir, cwd, env, ids) {
  const gone = () => new Error('Mốc này đã được dọn để giảm dung lượng, nên không xem lại hay hoàn tác được nữa');
  if (!existsSync(join(gitDir, 'HEAD'))) throw gone();
  const moved = await movedIn(gitDir, cwd, env);
  const now = ids.map((id) => (Object.hasOwn(moved, id) ? moved[id] : id));
  const there = (await git(['cat-file', '--batch-check=%(objecttype)'], { gitDir, cwd, env, input: `${now.join('\n')}\n` })).toString().trim().split(/\r?\n/);
  if (there.some((t) => t !== 'commit')) throw gone();
  return now;
}

const SHA = /^[0-9a-f]{40,64}$/;
function checkSha(...ids) {
  for (const id of ids) if (!SHA.test(String(id))) throw new Error('Mã snapshot không hợp lệ');
}

/** Files that differ between two snapshots: [{ status: 'A'|'M'|'D', path, add, del, binary }]; `large`: its content was not recorded. */
export async function changes(cfg, cwd, pre, post, { env = process.env } = {}) {
  checkSha(pre, post);
  if (pre === post) return [];
  const gitDir = repoFor(cfg, cwd);
  [pre, post] = await named(gitDir, cwd, env, [pre, post]);
  const list = async (format) => (await git(['diff', format, '--no-renames', '-z', pre, post], { gitDir, cwd, env })).toString('utf8').split('\0');
  const [names, stats, noted] = await Promise.all([list('--name-status'), list('--numstat'), notedIn(gitDir, cwd, env, [pre, post])]);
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
    out.push({ status: status === 'T' ? 'M' : status, path, ...(noted.has(path) ? { add: 0, del: 0, binary: true, large: true } : num.get(path) ?? { add: 0, del: 0, binary: false }) });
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
  [pre, post] = await named(gitDir, cwd, env, [pre, post]);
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
 * come back as conflicts. Files too large to record stay as they are (`large`): there is nothing to put back,
 * and a new one could not be brought back once removed.
 * Returns { restored, removed, conflicts, large, safety } (safety: snapshot before undo).
 */
export async function undo(cfg, cwd, pre, post, { env = process.env, onlyPath = null, skip = [] } = {}) {
  checkSha(pre, post);
  const gitDir = repoFor(cfg, cwd);
  [pre, post] = await named(gitDir, cwd, env, [pre, post]);
  const excluded = new Set(skip);
  const list = (await changes(cfg, cwd, pre, post, { env }))
    .filter(f => !excluded.has(f.path) && (onlyPath === null || f.path === onlyPath));
  const safety = await snapshot(cfg, cwd, 'acm: trước khi hoàn tác', { env });
  const now = new Set((await changes(cfg, cwd, post, safety, { env })).map((f) => f.path));
  const restored = [];
  const removed = [];
  const conflicts = [];
  const large = [];
  const toCheckout = [];
  for (const f of list) {
    if (f.large) { large.push(f.path); continue; }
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
  return { restored, removed, conflicts, large, safety };
}
