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
import { chmodSync, closeSync, constants as FS, copyFileSync, existsSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, readSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { constants, homedir, setPriority } from 'node:os';
import { dirname, join, parse, resolve, sep } from 'node:path';

import { ensureDir, readJsonOr, renameOver, sameFile, writeJsonAtomic } from './fsx.mjs';
import { killTree } from './spawnx.mjs';
import { aloneIn, inStore, isBusy } from './store-lock.mjs';

const EXCLUDES = [
  '.git/', 'node_modules/', 'bower_components/', '.venv/', 'venv/', '__pycache__/', '*.pyc',
  'dist/', 'build/', 'out/', 'target/', 'bin/Debug/', 'bin/Release/', 'obj/', '.next/', '.nuxt/',
  '.angular/', '.turbo/', '.cache/', '.gradle/', '.idea/', '.vs/', 'coverage/', '*.log',
  '.ua/', '.understand-anything/', '.DS_Store', 'Thumbs.db',
];
const TIMEOUT = 120_000;
/**
 * The first time a folder is recorded every file in it is read and copied, on a cold disk 400 MB took over two minutes. Ended halfway,
 * little of that is of use to the next attempt. This is for all of it, every git of it and the one repeat together.
 * A later one that can be stopped has it too: a turn before it may have brought thousands of files, and as a turn does not
 * begin without its snapshot, one that ran out of time each time anew held the chat back for good.
 */
const LONG_TIMEOUT = 30 * 60_000;
const MANY = 1000; // new files from here on go into one pack
const WAIT = 60_000; // for another ACVX at work in the same store
const MAX_DIFF = 400_000;
export const LIMITS = { file: 50 * 1024 * 1024, total: 512 * 1024 * 1024 }; // copied by one snapshot: of one file, of all that is new

const verbOf = (args) => args.find((a, i) => !a.startsWith('-') && args[i - 1] !== '-c') ?? 'git';
const LOOKS = new Set(['cat-file', 'diff', 'diff-files', 'log', 'ls-files', 'ls-tree']);
/**
 * `signal`: ends it, and what it started, before this rejects. `quiet`: it lets everything else on the computer go first.
 * A git that ends in failure without a word (`cut`) did not say what was wrong with the store or the files; what ended it is not
 * known. One that only looks is asked again, once. `end`: { what, code, signal } of a git that failed.
 */
export async function git(args, more = {}) {
  try { return await gitOnce(args, more); } catch (e) {
    if (!e.cut || more.signal?.aborted || !LOOKS.has(args.find((a) => !a.startsWith('-')))) throw e;
    return gitOnce(args, more);
  }
}
function gitOnce(args, { gitDir, cwd, input = null, timeout = TIMEOUT, env = process.env, bare = false, signal = null, quiet = false } = {}) {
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
    child.on('close', (code, by) => {
      over();
      if (late) fail(Object.assign(late, { ended: true }));
      else if (code === 0) done(Buffer.concat(out));
      else {
        const said = Buffer.concat(err).toString('utf8').trim();
        // its hints come last and say nothing of what went wrong
        const why = said.split('\n').filter((line) => !line.startsWith('hint:')).pop();
        fail(Object.assign(new Error(why || (by ? `git bị dừng bởi tín hiệu ${by}` : `git thoát mã ${code}`)), { stderr: said, cut: !said, end: { what: verbOf(args), code, signal: by } }));
      }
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

const storeAt = (cfg, name) => join(ensureDir(join(cfg.hub, 'checkpoints')), `${createHash('sha1').update(name).digest('hex').slice(0, 16)}.git`);

/** Two folders whose names differ only in case? The disk is asked: on most of Windows and macOS it is one folder. */
function otherCase(a, b) {
  if (!a || a === b || a.toLowerCase() !== b.toLowerCase()) return false;
  return existsSync(a) && existsSync(b) ? !sameFile(a, b) : process.platform !== 'win32'; // gone: it cannot be asked any more
}
/** The path with the capitals the disk has, so that one folder is always written in one way. */
function asOnDisk(cwd) {
  const path = resolve(cwd);
  try { const real = realpathSync.native(path); return real.toLowerCase() === path.toLowerCase() ? real : path; } catch { return path; }
}

/**
 * The store of a folder. Its name comes from the folder's path in lower case, as it always did. Where `Case` and `case`
 * are two folders, that name is for the one it was made for; the other gets one of its own.
 */
export function repoFor(cfg, cwd) {
  const path = asOnDisk(cwd);
  const own = storeAt(cfg, `\n${path}`);
  if (existsSync(own)) return own;
  const usual = storeAt(cfg, path.toLowerCase());
  return otherCase(folderOf(usual), path) ? own : usual;
}

/** The folder a store was made for; null when it is not known (made before 2.0.0 and not used since). */
export function folderOf(gitDir) {
  try { return readFileSync(join(gitDir, 'acvx-folder'), 'utf8').trim() || null; } catch { return null; }
}

/**
 * Where these snapshots of a folder are: { gitDir, of }. `of`: not in its own store but in the one it shared, before each
 * had its own, with that folder. They can be looked at there; nothing is written there for this one.
 */
async function storeOf(cfg, cwd, env, ids) {
  const gitDir = repoFor(cfg, cwd);
  const usual = storeAt(cfg, resolve(cwd).toLowerCase());
  if (gitDir === usual || !existsSync(usual)) return { gitDir };
  if (await named(gitDir, cwd, env, ids).catch(() => null)) return { gitDir };
  return await named(usual, cwd, env, ids).catch(() => null) ? { gitDir: usual, of: folderOf(usual) } : { gitDir };
}

async function ensureRepo(gitDir, cwd, env) {
  const known = folderOf(gitDir);
  // another folder, whose name differs only in case, was here first
  if (otherCase(known, resolve(cwd))) throw Object.assign(new Error('Kho hoàn tác này thuộc một thư mục khác'), { code: 'OTHER_FOLDER' });
  // neither its folder nor a snapshot in it: ACVX ended while it was made, so it is made anew (nothing is in it)
  if (existsSync(join(gitDir, 'HEAD')) && (known || existsSync(join(gitDir, 'refs', 'acm', 'latest')) || existsSync(join(gitDir, 'packed-refs')))) {
    if (known !== resolve(cwd)) try { writeFileSync(join(gitDir, 'acvx-folder'), resolve(cwd)); } catch { /* next time */ }
    return;
  }
  ensureDir(gitDir);
  await git(['init', '-q', '--bare', gitDir], { gitDir, cwd, env, bare: true });
  await git(['config', 'core.bare', 'false'], { gitDir, cwd, env });
  leaveOut(gitDir, []);
  writeFileSync(join(gitDir, 'acvx-folder'), resolve(cwd));
}

/** What no snapshot has: the usual, and these paths. */
function leaveOut(gitDir, paths) {
  const as = (p) => `/${p.replace(/[\\[\]*?!# ]/g, '\\$&')}`;
  writeFileSync(join(ensureDir(join(gitDir, 'info')), 'exclude'), `${[...EXCLUDES, ...paths.map(as)].join('\n')}\n`);
}

/*
 * git goes through a junction of Windows like through a folder. One that leads to a folder the project itself is in leads
 * back to the junction, and git goes round until its time is up, while a turn waits. So those are left out. Looking for them
 * takes a walk of its own, so it is done only once git takes long; what was found is kept in the store and looked at each
 * time, as a real folder of that name belongs in a snapshot.
 */
const ROUND_MS = 4000;
const loopsFile = (gitDir) => join(gitDir, 'acvx-loops');
function goesRound(cwd, path) {
  try {
    if (!lstatSync(join(cwd, path)).isSymbolicLink()) return false;
    const to = realpathSync.native(join(cwd, path)).toLowerCase();
    const at = realpathSync.native(cwd).toLowerCase();
    return at === to || at.startsWith(to.endsWith(sep) ? to : to + sep);
  } catch { return false; }
}
async function findLoops(cwd, signal) {
  const found = [];
  for (const dirs = ['']; dirs.length && !signal.aborted;) {
    const dir = dirs.pop();
    for (const e of await readdir(join(cwd, dir), { withFileTypes: true }).catch(() => [])) {
      const path = dir ? `${dir}/${e.name}` : e.name;
      if (e.isSymbolicLink()) { if (goesRound(cwd, path)) found.push(path); } else if (e.isDirectory() && !['.git', 'node_modules'].includes(e.name)) dirs.push(path);
    }
  }
  return found;
}
/** Runs `look(signal)`, which has git go through the whole project; again without the links that go round, when it takes long because of them. */
async function goingThrough(gitDir, cwd, look, { round = ROUND_MS } = {}) {
  if (process.platform !== 'win32') return look();
  const file = loopsFile(gitDir);
  if (existsSync(file)) {
    let known = []; try { known = JSON.parse(readFileSync(file, 'utf8')); } catch { /* looked for again */ }
    const still = known.filter((p) => goesRound(cwd, p));
    if (still.length !== known.length || !known.length) { leaveOut(gitDir, still); if (still.length) writeFileSync(file, JSON.stringify(still)); else rmSync(file, { force: true }); }
  }
  const ctl = new AbortController();
  const over = new AbortController();
  let loops = [];
  const timer = setTimeout(() => { findLoops(cwd, over.signal).then((found) => { if (found.length && !over.signal.aborted) { loops = found; ctl.abort(); } }, () => {}); }, round);
  try { return await look(ctl.signal); } catch (e) {
    if (!loops.length) throw e;
    leaveOut(gitDir, loops);
    writeFileSync(file, JSON.stringify(loops));
    return await look();
  } finally { clearTimeout(timer); over.abort(); }
}

// Chats sharing a project also share a shadow index. Keep add/write-tree pairs together.
const snapshots = new Map();
const tidying = new Map(); // store -> how to stop the tidying of it

async function alone(gitDir, what, job, more = {}) {
  let begun = false;
  const next = (snapshots.get(gitDir) ?? Promise.resolve()).then(() => { begun = true; return inStore(gitDir, what, async ({ left, alone: only }) => {
    if (left) dropHalfDone(gitDir);
    // without the lock, what is half done there may be another ACVX's
    try { return await job(only); } catch (e) { if ((e.ended || e.cut) && only) dropHalfDone(gitDir); throw e; }
  }, { wait: WAIT, doubt: () => Math.max(0, ...locksIn(gitDir).map((f) => statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0)), ...more }); });
  const tail = next.catch(() => {});
  snapshots.set(gitDir, tail);
  tail.then(() => { if (snapshots.get(gitDir) === tail) snapshots.delete(gitDir); });
  const { signal } = more;
  if (!signal) return next;
  // Stop, while another chat's snapshot is being taken here: this one does not wait for that. Its turn comes to nothing then.
  let stop;
  const stopped = new Promise((_, fail) => { stop = () => { if (!begun) fail(new Error('đã dừng')); }; });
  if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
  try { return await Promise.race([next, stopped]); }
  finally { signal.removeEventListener('abort', stop); }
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

const LATEST = 'refs/acm/latest';
/** Is there a name for the latest snapshot in this store? By its files, whether what it names can be read or not. */
function hasLatest(gitDir) {
  if (existsSync(join(gitDir, ...LATEST.split('/')))) return true;
  try { return readFileSync(join(gitDir, 'packed-refs'), 'utf8').split('\n').some((l) => l.trimEnd().endsWith(` ${LATEST}`)); } catch { return existsSync(join(gitDir, 'reftable')); }
}

/**
 * Was this folder never recorded whole so far? Then a snapshot of it takes long. The index alone does not tell: git writes
 * it when it has read the files, and one that ended there left no snapshot. For who tells you what is waited for: what a
 * snapshot does itself goes by lastOf(), asked in the lock.
 */
export function neverRecorded(cfg, cwd) {
  const gitDir = repoFor(cfg, cwd);
  return !existsSync(join(gitDir, 'index')) || !hasLatest(gitDir);
}

/**
 * The latest snapshot: { id, tree }, or null when there never was one. A name that is there and names nothing that can be
 * read (a power cut leaves an empty file) is not the same: `broken` is called, and the snapshots go on from the one before
 * it that git still has a name for, else anew; the name is kept aside. A git that cannot look says so, and nothing is recorded.
 */
async function lastOf(run, gitDir, broken) {
  const look = async () => (await run(['log', '-1', '--format=%H %T', LATEST, '--'])).toString().trim().split(' ');
  for (let tries = 0; ; tries += 1) {
    let failed;
    try { const [id, tree] = await look(); return { id, tree }; } catch (e) { if (e.cut || e.ended || e.running) throw e; failed = e; }
    const named = (await run(['for-each-ref', '--format=%(objectname)', LATEST])).toString().trim();
    if (!named && !hasLatest(gitDir)) return null;
    const why = Object.assign(new Error(`Không đọc được mốc hoàn tác gần nhất của dự án này: ${failed.message}`, { cause: failed }), { code: 'STORE_REF' });
    // is it the snapshot that is missing or damaged? If it can be read after all, git had another reason, and that is no reason to leave it
    if (named && !/ missing\s*$/.test((await run(['cat-file', '--batch-check'], { input: `${named}\n` })).toString())) throw why;
    const file = join(gitDir, ...LATEST.split('/'));
    if (tries > 1 || !existsSync(file)) { if (named) { broken?.(why); return null; } throw why; } // only among the packed ones: git writes over it
    try { if (/^[0-9a-f]{40,64}$/.test(readFileSync(file, 'utf8').trim()) !== Boolean(named)) throw why; renameSync(file, join(gitDir, `acvx-latest-${Date.now()}`)); } catch (e) { throw e === why ? why : Object.assign(why, { cause: e }); }
    broken?.(why);
  }
}

/** How gits of this store failed without a word, the last ones: when, which, code, signal, and which attempt of the snapshot. For who looks for the cause; no path, no name of a file. */
function noteCut(gitDir, e, attempt) {
  const file = join(gitDir, 'acvx-cuts');
  try {
    let had = []; try { had = readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-49); } catch { /* the first one */ }
    writeFileSync(file, `${[...had, JSON.stringify({ at: new Date().toISOString(), attempt, ...e.end })].join('\n')}\n`);
  } catch { /* it is in the error too */ }
}
const endText = ({ what, code, signal }) => `git ${what} ${signal ? `bị dừng bởi tín hiệu ${signal}` : `thoát mã ${code}`}`;

/**
 * `signal`: ends the wait for another snapshot in that store, and the snapshot, which can take minutes: so there is time for it.
 * Without one a later snapshot has two minutes for each git, as nobody could end it.
 * `onStep('lock' | 'record')`: what it is at. `onBroken(error)`: the name of the latest snapshot could not be read (lastOf).
 * Where locks do not work it goes on without: it only adds, and git has a lock of its own on its index.
 */
export async function snapshot(cfg, cwd, label = 'acm', { env = process.env, limits = LIMITS, timeout = null, signal = null, onStep = null, onBroken = null } = {}) {
  const budget = {}; // of a snapshot that may take long: `until`, for both attempts
  const take = (attempt) => {
    const gitDir = repoFor(cfg, cwd);
    tidying.get(gitDir)?.abort(); // a turn does not wait for it
    onStep?.('lock');
    return alone(gitDir, 'snapshot', (only) => { onStep?.('record'); return capture(gitDir, cwd, label, { env, limits, timeout, only, signal, budget, onBroken }); }, { signal, unlocked: true })
      .catch((e) => { if (e.cut) noteCut(gitDir, e, attempt); throw e; });
  };
  // OTHER_FOLDER: the other folder made it just now, this one gets its own. cut: a turn does not begin without its snapshot, so it is taken anew, once
  try { return await take(1); } catch (e) {
    if (e.code !== 'OTHER_FOLDER' && !(e.cut && !signal?.aborted)) throw e;
    try { return await take(2); } catch (again) {
      if (!e.cut || !again.cut) throw again;
      throw Object.assign(new Error(`${endText(again.end)}, không có lời báo nào; đã thử hai lần, lần đầu ${endText(e.end)}`, { cause: again }), { cut: true, ends: [e.end, again.end] });
    }
  }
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

const AHEAD_MS = 10 * 60_000;
const ahead = new Map(); // store -> when it was last gone through, here
/**
 * Goes through a project's files before you send, so that the snapshot your message waits for does not have to read all of
 * it from the disk: 24,000 files that nobody read lately took 8 s, and 0.1 s right after. It only looks, lets everything
 * else go first, and ends the moment a snapshot is asked for. Not for a folder never recorded: that is no matter of looking.
 * Resolves to true when it went through, false when there was no need or it did not get to the end. Never throws.
 */
export async function readAhead(cfg, cwd, { env = process.env, now = Date.now() } = {}) {
  let gitDir = null;
  let before;
  try {
    if (!snapshotAllowed(cwd) || neverRecorded(cfg, cwd)) return false;
    gitDir = repoFor(cfg, cwd);
    before = ahead.get(gitDir);
    if (Math.abs(now - before) < AHEAD_MS || snapshots.has(gitDir)) return false;
    ahead.set(gitDir, now);
    await whileUnused(gitDir, async (signal) => {
      for (const args of [['ls-files', '-o', '--exclude-standard', '-z'], ['diff-files', '-z', '--name-only', '--ignore-submodules=dirty']]) await git(args, { gitDir, cwd, env, signal, quiet: true });
    }, null, 'look');
    return true;
  } catch {
    if (gitDir && ahead.get(gitDir) === now) if (before === undefined) ahead.delete(gitDir); else ahead.set(gitDir, before);
    return false;
  }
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
 * `fresh` and `most` on the list: how many files are new, and the folder with most of them. `same`: git found no file that is new, gone or changed, and no repository in there at another commit.
 */
async function tooLarge(run, cwd, first, limits) {
  const [fresh, dirty] = (await Promise.all([
    run(['ls-files', '-o', '--exclude-standard', '-z']),
    first ? '' : run(['diff-files', '-z', '--no-abbrev', '--ignore-submodules=dirty']),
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
  large.same = !first && !fresh.some(Boolean) && !dirty.some(Boolean);
  large.fresh = fresh.filter(Boolean).length;
  const tops = new Map();
  for (const path of fresh) if (path) { const top = path.includes('/') ? `${path.slice(0, path.indexOf('/'))}/` : '.'; tops.set(top, (tops.get(top) ?? 0) + 1); }
  large.most = [...tops].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '.';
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
  const dir = ensureDir(join(gitDir, `acvx-notes-${randomBytes(4).toString('hex')}`)); // of its own: without a lock another may be at it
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

const known = new Map(); // store -> the index as the last snapshot taken here left it, and that snapshot
/** The index file as it is: any git that writes it puts a new file in its place, which ends in a sum of what it holds. null: not to be told apart. */
function indexNow(gitDir) {
  let fd;
  try {
    fd = openSync(join(gitDir, 'index'), 'r');
    const st = fstatSync(fd, { bigint: true });
    const sum = Buffer.alloc(20);
    if (st.size < 32n || readSync(fd, sum, 0, 20, Number(st.size) - 20) !== 20 || sum.every((b) => b === 0)) return null; // git was told to leave the sum out
    return [st.ino, st.size, st.mtimeNs, sum.toString('hex')].join(':');
  } catch { return null; } finally { if (fd !== undefined) closeSync(fd); }
}
function keepIndex(gitDir, id, only) {
  ahead.set(gitDir, Date.now()); // all of it was just gone through
  const now = only ? indexNow(gitDir) : null; // without the lock another may be at it
  if (now) known.set(gitDir, { index: now, id }); else known.delete(gitDir);
  return id;
}

/** `only`: the lock of the store is held. */
async function capture(gitDir, cwd, label, { env, limits, timeout, only, signal = null, budget = {}, onBroken = null }) {
  await ensureRepo(gitDir, cwd, env);
  if (only) clearUndo(gitDir, cwd);
  let bounds = () => ({ timeout: timeout ?? TIMEOUT });
  const mayTakeLong = () => {
    budget.until ??= performance.now() + (timeout ?? LONG_TIMEOUT);
    bounds = () => {
      const left = budget.until - performance.now();
      if (left <= 0) throw new Error('git chạy quá lâu');
      return { timeout: left, signal };
    };
  };
  if (signal) mayTakeLong();
  const run = async (args, more) => git(args, { gitDir, cwd, env, ...bounds(), ...more });
  const blank = !existsSync(join(gitDir, 'index'));
  const look = () => goingThrough(gitDir, cwd, (round) => tooLarge((args, more) => run(args, { ...more, ...(round ? { signal: signal && bounds().signal ? AbortSignal.any([round, signal]) : round } : {}) }), cwd, blank, limits));
  // Before anything that takes long: without a snapshot to go on from this is the first one, whatever the index says.
  // Where there is a name for one it is nearly always good, so the files are looked through meanwhile; if it is not,
  // that look had the wrong time for it and is done anew. Both are over before anything is written.
  const likely = !blank && hasLatest(gitDir) && !existsSync(join(gitDir, REINDEX));
  const [told, seen] = await Promise.allSettled([lastOf(run, gitDir, onBroken), likely ? look() : null]);
  if (told.status === 'rejected') throw told.reason;
  const last = told.value;
  if (last && seen.status === 'rejected') throw seen.reason;
  if (!last || blank) mayTakeLong();
  await settleIndex(run, gitDir, cwd);
  const large = (last && seen.value) || await look();
  // nothing touched, and the index is still the very one that snapshot was made of
  if (only && last && large.same && !large.length && known.get(gitDir)?.id === last.id && known.get(gitDir).index === indexNow(gitDir)) return last.id;
  // with no index every file is new: into one pack, not a file each (10,000 files: 20 s on Windows). So for many new ones.
  // Only where they are put differs; the same content gets the same names.
  const add = [...(blank || large.fresh >= MANY ? ['-c', 'core.bigFileThreshold=1'] : []), 'add', '-A', '--ignore-errors'];
  const but = large.map((f) => `:(top,exclude,literal)${f.path}\0`).join('');
  let missed = false;
  // in English whatever the language here: what it says is read below
  const how = { env: { ...env, LC_ALL: 'C' } };
  // Most turns begin with a project nobody touched since the last one: then there is nothing to add, and going through all of
  // it once more is what a turn would wait for longest. What the index holds is still asked below, whoever wrote it.
  // Not without a snapshot to go on from: the first one goes the whole way, also after one that was cut off.
  if (!last || !large.same) await (but ? run([...add, '--pathspec-from-file=-', '--pathspec-file-nul'], { ...how, input: `.\0${but}` }) : run([...add, '.'], how)).catch((e) => {
    if (e.ended && large.fresh >= MANY && !signal?.aborted) e.message = `git chạy quá lâu: có ${large.fresh} tệp mới, nhiều nhất trong "${large.most}". Nếu không cần hoàn tác ở đó, hãy thêm vào .gitignore`;
    // A large file recorded before its folder went into .gitignore: git complains that it is named here, even to leave it
    // out, but has added all the rest. `unread` below finds what it may not have.
    const ignored = /ignored by one of your \.gitignore files/.test(e.stderr) && !/^fatal:/m.test(e.stderr);
    // a file locked by another program: record the rest
    if (!ignored && !/unable to index|failed to insert|Permission denied|adding files failed|updating files failed/i.test(e.message)) throw e;
    missed = true;
  });
  // What could not be read is noted as such: with its older content in its place, undoing the turn would bring that back.
  if (missed) large.push(...await unread(run, cwd, new Set(large.map((f) => f.path))));
  await writeNotes(run, gitDir, large);
  const tree = (await run(['write-tree'])).toString().trim();
  if (last && tree === last.tree) return keepIndex(gitDir, last.id, only);
  const commitEnv = { ...env, GIT_AUTHOR_NAME: 'acm', GIT_AUTHOR_EMAIL: 'acm@localhost', GIT_COMMITTER_NAME: 'acm', GIT_COMMITTER_EMAIL: 'acm@localhost' };
  const message = [label, '', ...large.map((f) => `large ${JSON.stringify(f.path)}`)].join('\n');
  const id = (await run(['commit-tree', tree, ...(last ? ['-p', last.id] : []), '-F', '-'], { env: commitEnv, input: message })).toString().trim();
  try { await run(['update-ref', LATEST, id]); } catch (e) {
    // it was ended or said no word: the name may have been given all the same, and then the snapshot is there
    if (e.running || !(e.ended || e.cut)) throw e;
    const now = await git(['for-each-ref', '--format=%(objectname)', LATEST], { gitDir, cwd, env }).catch(() => null);
    if (now?.toString().trim() !== id) throw e;
    if (only) dropHalfDone(gitDir);
  }
  return keepIndex(gitDir, id, only);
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

/** Where one snapshot is, for who copies it out: { gitDir, id, large }. `large`: the files that are only a note there. Nothing is written. */
export async function gitDirOf(cfg, cwd, id, { env = process.env } = {}) {
  checkSha(id);
  const { gitDir } = await storeOf(cfg, cwd, env, [id]);
  const [now] = await named(gitDir, cwd, env, [id]);
  const noted = [...await notedIn(gitDir, cwd, env, [now])];
  const there = noted.length ? new Set((await git(['ls-tree', '-r', '-z', '--name-only', now], { gitDir, cwd, env })).toString('utf8').split('\0')) : null;
  return { gitDir, id: now, large: noted.filter((f) => there.has(f)) };
}

/** Files that differ between two snapshots: [{ status: 'A'|'M'|'D', path, add, del, binary }]; `large`: its content was not recorded. */
export async function changes(cfg, cwd, pre, post, { env = process.env } = {}) {
  checkSha(pre, post);
  if (pre === post) return [];
  const { gitDir } = await storeOf(cfg, cwd, env, [pre, post]);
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
  const { gitDir } = await storeOf(cfg, cwd, env, [pre, post]);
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
 * Put back what one turn changed. Only files still as the turn left them are restored; the rest come back as conflicts,
 * whatever they look like: an empty file, or one that ends early, may be how you want it. Files too large to record stay as
 * they are (`large`): there is nothing to put back, and a new one could not be brought back once removed. A file that already
 * is as it was before the turn counts as put back: so an undo that was cut off can be asked for again, and goes on.
 * Each file is written beside its place and then takes it in one step, so it is never there half written.
 * Returns { restored, removed, conflicts, large, held, safety }: `held`, not put back because another program has it open;
 * `safety`, the snapshot before the undo.
 * Never without the lock of the store and of the folder: it writes and removes files of yours.
 */
export async function undo(cfg, cwd, pre, post, { env = process.env, onlyPath = null, skip = [], wait = WAIT } = {}) {
  checkSha(pre, post);
  const { gitDir, of } = await storeOf(cfg, cwd, env, [pre, post]);
  if (of) throw new Error(`Mốc này nằm trong kho dùng chung với thư mục ${of} (tên chỉ khác chữ hoa, chữ thường). ACVX không hoàn tác để tránh lẫn hai dự án; bạn vẫn xem được thay đổi.`);
  tidying.get(gitDir)?.abort();
  // a folder reached by a link has a store of its own: only one undo at a time writes in the folder itself
  const folder = createHash('sha1').update(realpathSync.native(cwd)).digest('hex').slice(0, 16);
  // from the first look to the last file nobody clears that store
  try {
    return await aloneIn(join(cfg.hub, 'locks', `folder-${folder}.lock`), () => alone(gitDir, 'undo', async () => putBack(gitDir, cwd, env, await named(gitDir, cwd, env, [pre, post]), onlyPath, new Set(skip)), { clears: true, wait }),
      { wait, text: 'Thư mục này đang được hoàn tác ở một nơi khác' });
  } catch (e) {
    if (!isBusy(e) && e.code !== 'STORE_LOCK') throw e;
    throw Object.assign(new Error(`Chưa hoàn tác được, chưa có tệp nào thay đổi: ${e.message}`, { cause: e }), { code: e.code });
  }
}

/** What an undo is about to write, noted in the store first: { tag, paths }. Path number i is written as `.acvx-<tag>-<i>` beside its place. */
const UNDOING = 'acvx-undoing';
const beside = (abs, tag, i) => join(dirname(abs), `.acvx-${tag}-${i}`);
const staged = (gitDir) => join(gitDir, 'acvx-undo-files');

/** Take away what an undo that was cut off had written beside the files, and only that. The files themselves are whole. */
function clearUndo(gitDir, cwd) {
  const note = join(gitDir, UNDOING);
  if (!existsSync(note)) return;
  let x = null;
  try { x = readJsonOr(note); } catch { return; /* cannot be read now: next time */ }
  if (/^[0-9a-f]{16}$/.test(x?.tag) && Array.isArray(x.paths)) {
    for (const [i, path] of x.paths.entries()) {
      try { const file = beside(inside(cwd, String(path)), x.tag, i); if (!lstatSync(file, { throwIfNoEntry: false })?.isDirectory()) rmSync(file, { force: true }); } catch { return; /* held: next time */ }
    }
  }
  rmSync(staged(gitDir), { recursive: true, force: true });
  rmSync(`${staged(gitDir)}.index`, { force: true });
  rmSync(note, { force: true });
}

/** What a file is now, to see whether it was touched since. */
function stampOf(cwd, path) {
  const st = lstatSync(inside(cwd, path), { throwIfNoEntry: false, bigint: true });
  return st ? [st.ino, st.size, st.mtimeNs, st.ctimeNs, st.mode].join() : 'none';
}

/** Only real folders on the way to it, so that nothing is written outside the project through a link. */
function wayIsClear(cwd, path) {
  let at = resolve(cwd);
  for (const part of path.split('/').slice(0, -1)) {
    at = join(at, part);
    const st = lstatSync(at, { throwIfNoEntry: false });
    if (!st) return true; // made anew
    if (!st.isDirectory()) return false;
  }
  return true;
}

/**
 * Write `from` in the place of `abs`, in one step. `stamp()`: what is there now; `was`: what was there when the undo
 * looked; `clear()`: the way to it is still real folders. Looked at before every attempt to put it there (a file held by
 * another program is tried again for up to 600 ms). False: it is not as it was any more, and it is left as it is.
 */
function replaceFile(from, abs, tmp, stamp, was, clear) {
  mkdirSync(dirname(abs), { recursive: true });
  try {
    if (lstatSync(from).isSymbolicLink()) symlinkSync(readlinkSync(from), tmp);
    else {
      copyFileSync(from, tmp, FS.COPYFILE_EXCL);
      const fd = openSync(tmp, 'r+');
      try { fsyncSync(fd); } finally { closeSync(fd); }
    }
    let want = was;
    const same = () => clear() && stamp() === want;
    if (!same()) return false;
    const st = lstatSync(abs, { throwIfNoEntry: false });
    if (st?.isDirectory()) { rmdirSync(abs); want = 'none'; } // only an empty one goes
    const locked = process.platform === 'win32' && st?.isFile() && !(st.mode & 0o200); // read-only: Windows lets nothing take its place
    // read-only again when it is left: the very file that was made writable, not one that took its place meanwhile
    const relock = () => { try { if (stamp().split(',')[0] === was.split(',')[0]) chmodSync(abs, 0o444); } catch { /* it is held */ } };
    if (locked) {
      chmodSync(abs, 0o666);
      const now = stamp(); // the same file, the same content, another mode: from here on this is what must still be there
      if (now.split(',').slice(0, 3).join() !== was.split(',').slice(0, 3).join()) { relock(); return false; }
      want = now;
    }
    let done;
    try { done = renameOver(tmp, abs, { still: same }); } catch (e) { if (locked) relock(); throw e; }
    if (!done && locked) relock();
    return done;
  } finally { rmSync(tmp, { force: true }); }
}

const isHeldNow = (e) => ['EPERM', 'EBUSY', 'EACCES', 'ETXTBSY', 'ENOTEMPTY', 'EEXIST'].includes(e.code);

async function putBack(gitDir, cwd, env, [pre, post], onlyPath, excluded) {
  const list = (await between(gitDir, cwd, env, pre, post))
    .filter(f => !excluded.has(f.path) && (onlyPath === null || f.path === onlyPath));
  // taken before they are read: whatever is touched from here on is yours
  const before = new Map(list.map((f) => [f.path, stampOf(cwd, f.path)]));
  const still = (path) => stampOf(cwd, path) === before.get(path);
  const safety = await capture(gitDir, cwd, 'acm: trước khi hoàn tác', { env, limits: LIMITS, timeout: TIMEOUT, only: true });
  const paths = async (from) => new Set((await between(gitDir, cwd, env, from, safety)).map((f) => f.path));
  const [now, unlike] = await Promise.all([paths(post), paths(pre)]);
  const out = { restored: [], removed: [], conflicts: [], large: [], held: [], safety };
  const writes = [];
  const removes = [];
  for (const f of list) {
    if (f.large) out.large.push(f.path);
    else if (!unlike.has(f.path)) (f.status === 'A' ? out.removed : out.restored).push(f.path);
    else if (now.has(f.path)) out.conflicts.push(f.path);
    else (f.status === 'A' ? removes : writes).push(f.path);
  }
  const tag = randomBytes(8).toString('hex');
  if (writes.length) {
    writeJsonAtomic(join(gitDir, UNDOING), { tag, paths: writes });
    // as git writes them (line ends, large file stores, links, the right to run), in a place of ACVX's
    const at = { gitDir, cwd: ensureDir(staged(gitDir)), env: { ...env, GIT_INDEX_FILE: `${staged(gitDir)}.index` } };
    await git(['read-tree', pre], at);
    await git(['checkout-index', '-q', '-z', '--stdin'], { ...at, input: writes.map((p) => `${p}\0`).join('') });
  }
  try {
    for (const path of removes) {
      if (!still(path) || !wayIsClear(cwd, path)) { out.conflicts.push(path); continue; }
      try { rmSync(inside(cwd, path), { force: true }); out.removed.push(path); } catch { out.held.push(path); }
    }
    for (const [i, path] of writes.entries()) {
      const abs = inside(cwd, path);
      try {
        (wayIsClear(cwd, path) && replaceFile(join(staged(gitDir), path), abs, beside(abs, tag, i), () => stampOf(cwd, path), before.get(path), () => wayIsClear(cwd, path)) ? out.restored : out.conflicts).push(path);
      } catch (e) {
        if (isHeldNow(e)) { out.held.push(path); continue; }
        throw new Error(`Hoàn tác dừng giữa chừng: ${out.restored.length + out.removed.length} tệp đã như trước lượt, các tệp còn lại giữ nguyên (${e.code ?? e.message}). Bấm Hoàn tác lần nữa để làm tiếp.`, { cause: e });
      }
    }
  } finally { try { clearUndo(gitDir, cwd); } catch { /* the next snapshot does */ } }
  return out;
}
