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
 * checkpoint-tidy.mjs makes a store smaller when you allow it. The snapshots it keeps get new names; `named` finds them.
 *
 * One at a time in a store: in this process by a queue (`alone`), between processes by a lock (store-lock.mjs).
 */
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { constants, homedir, setPriority } from 'node:os';
import { join, parse, resolve, sep } from 'node:path';

import { ensureDir, readJsonOr, writeJsonAtomic } from './fsx.mjs';
import { killTree } from './spawnx.mjs';
import { inStore } from './store-lock.mjs';

const EXCLUDES = [
  '.git/', 'node_modules/', 'bower_components/', '.venv/', 'venv/', '__pycache__/', '*.pyc',
  'dist/', 'build/', 'out/', 'target/', 'bin/Debug/', 'bin/Release/', 'obj/', '.next/', '.nuxt/',
  '.angular/', '.turbo/', '.cache/', '.gradle/', '.idea/', '.vs/', 'coverage/', '*.log',
  '.ua/', '.understand-anything/', '.DS_Store', 'Thumbs.db',
];
const TIMEOUT = 120_000;
const WAIT = 60_000; // for another ACVX at work in the same store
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
      setTimeout(() => fail(Object.assign(late, { running: true })), 10_000).unref();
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
  const known = folderOf(gitDir);
  // neither its folder nor a snapshot in it: ACVX ended while it was made, so it is made anew (nothing is in it)
  if (existsSync(join(gitDir, 'HEAD')) && (known || existsSync(join(gitDir, 'refs', 'acm', 'latest')) || existsSync(join(gitDir, 'packed-refs')))) {
    if (known !== resolve(cwd)) try { writeFileSync(join(gitDir, 'acvx-folder'), resolve(cwd)); } catch { /* next time */ }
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

async function alone(gitDir, what, job, more) {
  const next = (snapshots.get(gitDir) ?? Promise.resolve()).then(() => inStore(gitDir, what, async ({ left }) => {
    if (left) dropHalfDone(gitDir);
    try { return await job(); } catch (e) { if (e.ended) dropHalfDone(gitDir); throw e; }
  }, { wait: WAIT, doubt: () => Math.max(0, ...locksIn(gitDir).map((f) => statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0)), ...more }));
  const tail = next.catch(() => {});
  snapshots.set(gitDir, tail);
  try { return await next; }
  finally { if (snapshots.get(gitDir) === tail) snapshots.delete(gitDir); }
}

/** In a store while its snapshots get new names and its index not yet (checkpoint-tidy.mjs): found later, that was cut off in between. */
export const REINDEX = 'acvx-reindex';
/** Makes the index say what the latest snapshot says, else files nobody touched would show as changed. */
export async function settleIndex(run, gitDir, cwd) {
  const mark = join(gitDir, REINDEX);
  if (!existsSync(mark)) return;
  await run(['read-tree', 'refs/acm/latest']);
  if (!cwd) return; // compared with the files once their folder is there
  await run(['update-index', '-q', '--refresh']).catch((e) => { if (e.ended || e.running) throw e; /* else: some files did change */ });
  rmSync(mark, { force: true });
}

/** `signal`: ends the wait for another ACVX in that store, not the snapshot. */
export async function snapshot(cfg, cwd, label = 'acm', { env = process.env, limits = LIMITS, timeout = TIMEOUT, signal = null } = {}) {
  const gitDir = repoFor(cfg, cwd);
  tidying.get(gitDir)?.abort(); // a turn does not wait for it
  return alone(gitDir, 'snapshot', () => capture(gitDir, cwd, label, { env, limits, timeout }), { signal, unlocked: true });
}

/**
 * Runs `job(signal)` while nobody else is in that store. A snapshot that is asked for, here or by another ACVX, stops it.
 * `what`: 'tidy' (it may clear things away), 'look', 'move'. It waits `wait` ms for another ACVX, then it rejects with isBusy().
 */
export async function whileUnused(gitDir, job, signal = null, what = 'tidy', wait = 0) {
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop, { once: true });
  return alone(gitDir, what, async () => {
    tidying.set(gitDir, ctl);
    try { return await job(ctl.signal); }
    finally { tidying.delete(gitDir); signal?.removeEventListener('abort', stop); }
  }, { wait, clears: what !== 'look', yields: stop });
}

/** The locks git has in a store now: its own while it runs, else what one that was killed left. */
function locksIn(gitDir) {
  const under = (...dirs) => { try { return readdirSync(join(gitDir, ...dirs)).filter((n) => n.endsWith('.lock')).map((n) => join(gitDir, ...dirs, n)); } catch { return []; } };
  return [...under(), ...under('refs', 'acm'), ...under('objects', 'pack'), ...under('objects', 'info')];
}

/** What a git stopped halfway leaves: its locks, which would refuse every later snapshot, and what it had copied. */
function dropHalfDone(gitDir) {
  const drop = (path) => { try { rmSync(path, { force: true }); } catch { /* still held: the next one says so */ } };
  for (const file of [...locksIn(gitDir), join(gitDir, 'acvx-marks')]) drop(file);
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

/** The files that are still not as the index has them after they were added: [{ path, note }]. */
async function unread(run, cwd, noted) {
  const lists = await Promise.all([run(['ls-files', '-o', '--exclude-standard', '-z']), run(['diff-files', '-z', '--name-only', '--ignore-submodules'])]);
  const out = [];
  for (const path of new Set(lists.flatMap((b) => b.toString('utf8').split('\0')).filter((p) => p && !noted.has(p)))) {
    const st = await lstat(join(cwd, path)).catch(() => null);
    if (st?.isFile()) out.push({ path, kept: false, note: `acvx: could not be read\nsize ${st.size}\nmodified ${new Date(st.mtimeMs).toISOString()}\n` });
  }
  return out;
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
  await settleIndex(run, gitDir, cwd);
  const latest = git(['log', '-1', '--format=%H %T', 'refs/acm/latest', '--'], { gitDir, cwd, env })
    .then((b) => b.toString().trim().split(' '), () => []);
  // the first time every file is new: into one pack, not a file each (10,000 files: 20 s on Windows).
  // Only where they are put differs; the same content gets the same names.
  const first = !existsSync(join(gitDir, 'index'));
  const large = await tooLarge(run, cwd, first, limits);
  const add = [...(first ? ['-c', 'core.bigFileThreshold=1'] : []), 'add', '-A', '--ignore-errors'];
  const but = large.map((f) => `:(top,exclude,literal)${f.path}\0`).join('');
  let missed = false;
  await (but ? run([...add, '--pathspec-from-file=-', '--pathspec-file-nul'], { input: `.\0${but}` }) : run([...add, '.'])).catch((e) => {
    // a file locked by another program: record the rest
    if (!/unable to index|failed to insert|Permission denied|adding files failed|updating files failed/i.test(e.message)) throw e;
    missed = true;
  });
  // What could not be read is noted as such: with its older content in its place, undoing the turn would bring that back.
  if (missed) large.push(...await unread(run, cwd, new Set(large.map((f) => f.path))));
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

/** Reads by the names these snapshots have now; once more when another ACVX gave them new ones meanwhile. */
async function reading(gitDir, cwd, env, ids, job) {
  const now = await named(gitDir, cwd, env, ids);
  try { return await job(...now); } catch (e) {
    const next = await named(gitDir, cwd, env, ids);
    if (next.every((id, i) => id === now[i])) throw e;
    return job(...next);
  }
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
  return reading(gitDir, cwd, env, [pre, post], (a, b) => between(gitDir, cwd, env, a, b));
}

async function between(gitDir, cwd, env, pre, post) {
  if (pre === post) return [];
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
  const buf = await reading(gitDir, cwd, env, [pre, post], (a, b) => git(['--literal-pathspecs', 'diff', '--no-renames', '--no-color', '-U3', a, b, '--', String(path)], { gitDir, cwd, env }));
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
 * and a new one could not be brought back once removed. A file that already is as it was before the turn counts as
 * put back: so an undo that was cut off halfway can be asked for again, and goes on.
 * Returns { restored, removed, conflicts, large, safety } (safety: snapshot before undo).
 */
export async function undo(cfg, cwd, pre, post, { env = process.env, onlyPath = null, skip = [] } = {}) {
  checkSha(pre, post);
  const gitDir = repoFor(cfg, cwd);
  tidying.get(gitDir)?.abort();
  // from the first look to the last file nobody clears that store
  return alone(gitDir, 'undo', async () => putBack(gitDir, cwd, env, await named(gitDir, cwd, env, [pre, post]), onlyPath, new Set(skip), halfDone(gitDir, pre)), { unlocked: true });
}

/**
 * The files an undo to `pre` is writing: { paths, begin(paths), end(paths) }. Git makes a file and then fills it. Ended in
 * between, with ACVX or because it took too long, it leaves an empty file, which looks like one you have changed since.
 */
function halfDone(gitDir, pre) {
  const file = join(gitDir, 'acvx-undo');
  const all = () => { let x = null; try { x = readJsonOr(file); } catch { /* cannot be read now: then nothing is known of them */ } return x && typeof x === 'object' && !Array.isArray(x) ? x : {}; };
  const mine = () => { const x = all()[pre]; return Array.isArray(x) ? x : []; };
  const keep = (paths) => {
    const { [pre]: _, ...rest } = all();
    if (paths.length) writeJsonAtomic(file, { ...rest, [pre]: paths });
    else if (Object.keys(rest).length) writeJsonAtomic(file, rest); else rmSync(file, { force: true });
  };
  return { paths: new Set(mine()), begin: (paths) => keep([...new Set([...mine(), ...paths])]), end: (paths) => { const over = new Set(paths); try { keep(mine().filter((p) => !over.has(p))); } catch { /* the files are back: a note too many only says which were being written */ } } };
}

/** Is there nothing in this file but a beginning of what `pre` says (nothing at all counts)? Then no work of yours is in it. */
async function onlyBegun(gitDir, cwd, env, pre, path) {
  const abs = inside(cwd, path);
  const st = lstatSync(abs, { throwIfNoEntry: false });
  if (!st) return true;
  if (!st.isFile()) return false;
  if (!st.size) return true;
  const whole = await git(['cat-file', 'blob', `${pre}:${path}`], { gitDir, cwd, env }).catch(() => null);
  return whole !== null && st.size < whole.length && whole.subarray(0, st.size).equals(readFileSync(abs));
}

async function putBack(gitDir, cwd, env, [pre, post], onlyPath, excluded, half) {
  const list = (await between(gitDir, cwd, env, pre, post))
    .filter(f => !excluded.has(f.path) && (onlyPath === null || f.path === onlyPath));
  const safety = await capture(gitDir, cwd, 'acm: trước khi hoàn tác', { env, limits: LIMITS, timeout: TIMEOUT });
  const paths = async (from) => new Set((await between(gitDir, cwd, env, from, safety)).map((f) => f.path));
  const [now, still] = await Promise.all([paths(post), paths(pre)]);
  const restored = [];
  const removed = [];
  const conflicts = [];
  const large = [];
  const toCheckout = [];
  for (const f of list) {
    if (f.large) { large.push(f.path); continue; }
    if (!still.has(f.path)) { (f.status === 'A' ? removed : restored).push(f.path); continue; }
    if (now.has(f.path)) {
      if (f.status !== 'A' && half.paths.has(f.path) && await onlyBegun(gitDir, cwd, env, pre, f.path)) toCheckout.push(f.path); else conflicts.push(f.path);
      continue;
    }
    if (f.status === 'A') {
      const abs = inside(cwd, f.path);
      try { rmSync(abs, { force: true }); removed.push(f.path); } catch { conflicts.push(f.path); }
    } else {
      inside(cwd, f.path);
      toCheckout.push(f.path);
    }
  }
  if (toCheckout.length) half.begin(toCheckout);
  for (let i = 0; i < toCheckout.length; i += 100) {
    const part = toCheckout.slice(i, i + 100);
    await git(['--literal-pathspecs', 'checkout', pre, '--', ...part], { gitDir, cwd, env });
    restored.push(...part);
  }
  if (toCheckout.length || half.paths.size) half.end(list.map((f) => f.path)); // whatever was left of them is dealt with
  return { restored, removed, conflicts, large, safety };
}
