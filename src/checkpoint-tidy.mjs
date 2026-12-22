/*
 * Makes the stores of undo points (checkpoint.mjs) smaller, once a day (storage.mjs).
 *
 * What fills them is not the chats but copies of large files in the projects: videos, disk images, models. Older
 * ACVX copied those whole, and one of them stays for as long as the project has the file. So a store is held to what
 * a snapshot of today may copy, and to a size in all: of what is above that, the note stays that checkpoint.mjs
 * writes for a file too large to copy, and undoing a turn leaves the file alone. Text and code keep their undo.
 * Points older than `days` go when that frees something worth it, and a store unused for that long goes whole.
 *
 * Snapshots are commits, so changing one names it and all after it anew: refs/acm/moved says old -> new. The new
 * line of snapshots is written beside the old one, both references change in one step, and only then is the old
 * content cleared away: ended at any point, every undo point is still there.
 */
import { existsSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';

import { blobId, git, LIMITS, MOVED, movedIn, noteOf, whileUnused } from './checkpoint.mjs';

const DAY = 86_400_000;
const LATEST = 'refs/acm/latest';
const NEXT = 'refs/acm/tidy';
const STORE_MAX = 1024 * 1024 * 1024; // in one store, uncompressed (what is this large does not compress)
const WORTH = 50 * 1024 * 1024; // old points are cleared away once that frees this much
const QUIET = ['-c', 'gc.auto=0', '-c', 'maintenance.auto=false', '-c', 'pack.threads=1', '-c', 'pack.windowMemory=64m', '-c', 'core.bigFileThreshold=5m'];

/** Text as git has it, byte for byte: a file's name need not be UTF-8. */
const raw = (b) => b.toString('latin1');
const quoted = (path) => `"${path.replace(/[\\"\n]/g, (c) => (c === '\n' ? '\\n' : `\\${c}`))}"`;

/** [{ id, at, head, message }], oldest first. */
async function pointsOf(run, tip) {
  const ids = raw(await run(['rev-list', '--reverse', tip, '--'])).trim().split('\n').filter(Boolean);
  const all = await run(['cat-file', '--batch'], { input: `${ids.join('\n')}\n` });
  const points = [];
  for (let i = 0, n = 0; n < ids.length; n += 1) {
    const eol = all.indexOf(10, i);
    const size = Number(raw(all.subarray(i, eol)).split(' ')[2]);
    const text = raw(all.subarray(eol + 1, eol + 1 + size));
    const cut = text.indexOf('\n\n');
    const head = text.slice(0, cut).split('\n').filter((l) => /^(author|committer) /.test(l));
    points.push({ id: ids[n], at: Number(/ (\d+) [+-]\d{4}$/.exec(head.at(-1))[1]) * 1000, head, message: text.slice(cut + 2) });
    i = eol + 1 + size + 1;
  }
  return points;
}

/** What each point changed since the one before: id -> [{ mode, was, blob, path }] (`mode` null: the file is gone). */
async function changesOf(run, ids) {
  const out = new Map(ids.map((id) => [id, []]));
  const parts = raw(await run(['diff-tree', '--stdin', '-r', '-z', '--raw', '--no-abbrev', '--no-renames'], { input: `${ids.join('\n')}\n` })).split('\0');
  let list = null;
  for (let i = 0; i < parts.length; i += 1) {
    if (!parts[i].startsWith(':')) { list = out.get(parts[i].trim()); continue; }
    const [, mode, was, blob, kind] = parts[i].split(' ');
    list.push({ mode: kind === 'D' ? null : mode, was, blob, path: parts[i += 1] });
  }
  return out;
}

const listed = (text) => text.split('\0').filter(Boolean).map((l) => {
  const [mode, kind, blob] = l.slice(0, l.indexOf('\t')).split(' ');
  return { mode, blob: /^[0-9a-f]{40,}$/.test(kind) ? kind : blob, path: l.slice(l.indexOf('\t') + 1) };
});

/**
 * Of the content these points hold, what goes: Set of blobs. `sizes`: [blob, bytes]. What the last day changed
 * stays, and does not push out the rest: it counts from tomorrow on.
 */
export function tooMuch(sizes, recent, { file, most }) {
  const drop = new Set();
  let total = 0;
  const rest = [];
  for (const [blob, size] of sizes) {
    if (size === Infinity || (size > file && !recent.has(blob))) drop.add(blob);
    else if (!recent.has(blob)) { total += size; rest.push([blob, size]); }
  }
  rest.sort((a, b) => a[1] - b[1]);
  while (total > most && rest.length) { const [blob, size] = rest.pop(); drop.add(blob); total -= size; }
  return drop;
}

/**
 * Makes one store smaller. `cwd`: the folder it is for, null when that is not known or gone.
 * Returns 'gone' (removed whole), 'less' (content or old points went), 'packed' or null (nothing to do).
 */
export function tidyStore(gitDir, { cwd = null, days = 30, limits = LIMITS, most = STORE_MAX, worth = WORTH, expire = '1.hour.ago', now = Date.now(), env = process.env, signal = null } = {}) {
  return whileUnused(gitDir, async (stop) => {
    const here = cwd && existsSync(cwd) ? cwd : null;
    const run = (args, more) => git([...QUIET, ...args], { gitDir, cwd: here ?? gitDir, env, timeout: 30 * 60_000, quiet: true, signal: stop, ...more });
    const firm = (args, more) => run(args, { signal: null, ...more }); // short, and not to be cut off
    const tip = raw(await run(['for-each-ref', '--format=%(objectname)', LATEST])).trim();
    if (!tip) return null; // its first snapshot is not made yet
    const points = await pointsOf(run, tip);
    const oldest = now - days * DAY;
    const used = Math.max(points.at(-1).at, ...['index', 'acvx-folder'].map((f) => { try { return statSync(join(gitDir, f)).mtimeMs; } catch { return 0; } }));
    if (used < oldest) {
      const out = `${gitDir}.gone`;
      rmSync(out, { recursive: true, force: true });
      renameSync(gitDir, out); // in one step: never half a store
      rmSync(out, { recursive: true, force: true, maxRetries: 3 });
      return 'gone';
    }

    // the last point before `oldest` stays: the first turn after it began from there
    const from = Math.max(0, points.findLastIndex((p) => p.at <= oldest));
    const changed = await changesOf(run, points.slice(1).map((p) => p.id));
    const base = listed(raw(await run(['ls-tree', '-r', '-z', points[from].id])));
    const kept = points.slice(from);
    const held = new Set(base.filter((f) => f.mode !== '160000').map((f) => f.blob));
    const recent = new Set();
    for (const p of kept.slice(1)) for (const f of changed.get(p.id)) {
      if (f.mode && f.mode !== '160000') held.add(f.blob);
      if (p.at > now - DAY) { recent.add(f.blob); recent.add(f.was); }
    }
    const all = new Set(held);
    for (const f of listed(raw(await run(['ls-tree', '-r', '-z', points[0].id])))) if (f.mode !== '160000') all.add(f.blob);
    for (const p of points.slice(1)) for (const f of changed.get(p.id)) if (f.mode && f.mode !== '160000') all.add(f.blob);
    const sizes = new Map();
    for (const l of raw(await run(['cat-file', '--batch-check=%(objectname) %(objectsize)'], { input: `${[...all].join('\n')}\n` })).trim().split(/\r?\n/)) {
      const [blob, size] = l.split(' ');
      sizes.set(blob, /^\d+$/.test(size) ? Number(size) : Infinity); // over 4 GB git for Windows cannot tell
    }
    const drop = tooMuch([...held].map((b) => [b, sizes.get(b)]), recent, { file: limits.file, most });
    const old = [...all].reduce((n, b) => n + (held.has(b) ? 0 : sizes.get(b)), 0);
    const first = old >= worth ? from : 0;
    const lessen = drop.size > 0 || first > 0;
    if (lessen) await rewrite({ run, firm, gitDir, cwd: here, env, points: points.slice(first), changed, base: first === from ? base : listed(raw(await run(['ls-tree', '-r', '-z', points[first].id]))), drop, sizes, tip });
    else {
      const n = Object.fromEntries(raw(await run(['count-objects', '-v'])).split('\n').map((l) => l.trim().split(': ')));
      if (Number(n.count) < 2000 && Number(n.packs) < 30 && Number(n.size) * 1024 < worth) return null;
    }
    await run(['repack', '-a', '-d', '-q']);
    // not what is only minutes old: another ACVX may be at a snapshot here, and has named nothing yet. It goes the next time
    await run(['prune', `--expire=${expire}`]);
    return lessen ? 'less' : 'packed';
  }, signal);
}

async function rewrite({ run, firm, gitDir, cwd, env, points, changed, base, drop, sizes, tip }) {
  const length = tip.length;
  const index = listed(raw(await run(['ls-files', '-s', '-z'])));
  const dirty = new Set(cwd ? raw(await run(['diff-files', '-z', '--name-only', '--ignore-submodules'])).split('\0') : []);
  // A file that is still as it was recorded gets the note a snapshot would write for it now: so it does not count as changed.
  const text = new Map(); // path \0 blob -> its note
  for (const f of index) {
    if (!drop.has(f.blob) || !cwd || dirty.has(f.path)) continue;
    const st = await lstat(join(cwd, Buffer.from(f.path, 'latin1').toString('utf8'))).catch(() => null);
    if (st?.isFile()) text.set(`${f.path}\0${f.blob}`, noteOf(st));
  }
  const noteFor = (f) => text.get(`${f.path}\0${f.blob}`) ?? `acvx: too large to record\nsize ${sizes.get(f.blob) === Infinity ? 'over 4 GB' : sizes.get(f.blob)}\nwas ${f.blob}\n`;

  const out = [];
  const data = (s) => `data ${s.length}\n${s}\n`; // latin1: a character is a byte
  const notes = new Map(); // text -> mark
  let mark = 0;
  const put = (f) => {
    if (!f.mode) return `D ${quoted(f.path)}\n`;
    if (!drop.has(f.blob)) return `M ${f.mode} ${f.blob} ${quoted(f.path)}\n`;
    const note = noteFor(f);
    if (!notes.has(note)) { notes.set(note, mark += 1); out.push(`blob\nmark :${mark}\n${data(note)}`); }
    return `M 100644 :${notes.get(note)} ${quoted(f.path)}\n`;
  };
  const noted = new Set(); // the paths that are a note at this point
  const marks = [];
  points.forEach((p, i) => {
    const files = i ? changed.get(p.id) : base;
    for (const f of files) if (f.mode && drop.has(f.blob)) noted.add(f.path); else noted.delete(f.path);
    const lines = files.map(put).join('');
    // checkpoint.mjs reads from the message which files are only a note
    const named = new Set([...p.message.matchAll(/^large (".*")$/gm)].map((m) => m[1]));
    const more = [...noted].map((path) => Buffer.from(JSON.stringify(Buffer.from(path, 'latin1').toString('utf8')), 'utf8').toString('latin1')).filter((n) => !named.has(n));
    const message = more.length ? `${p.message.replace(/\n*$/, '')}\n${named.size ? '' : '\n'}${more.map((n) => `large ${n}`).join('\n')}` : p.message;
    marks.push(mark += 1);
    out.push(`commit ${NEXT}\nmark :${mark}\n${p.head.join('\n')}\n${data(message)}${i ? `from :${marks[i - 1]}\n` : ''}${lines}\n`);
  });
  const file = join(gitDir, 'acvx-marks');
  try {
    await firm(['update-ref', '-d', NEXT]);
    await run(['fast-import', '--quiet', '--force', '--done', `--export-marks=${file}`], { input: Buffer.from(`${out.join('')}done\n`, 'latin1') });
    const made = new Map(readFileSync(file, 'utf8').trim().split('\n').map((l) => l.slice(1).split(' ')));
    const now = new Map(points.map((p, i) => [p.id, made.get(String(marks[i]))]));
    const names = {};
    for (const [was, id] of Object.entries(await movedIn(gitDir, cwd ?? gitDir, env))) if (now.has(id)) names[was] = now.get(id);
    for (const [was, id] of now) if (was !== id) names[was] = id;
    const moved = raw(await firm(['hash-object', '-w', '--stdin'], { input: JSON.stringify(names) })).trim();
    await firm(['update-ref', '--stdin'], { input: `update ${LATEST} ${now.get(tip)} ${tip}\nupdate ${MOVED} ${moved}\ndelete ${NEXT}\n` }); // all of them or none
  } finally { rmSync(file, { force: true }); }
  const swap = index.filter((f) => drop.has(f.blob));
  if (swap.length) await firm(['update-index', '-z', '--index-info'], { input: Buffer.from(swap.map((f) => `100644 ${blobId(noteFor(f), length)}\t${f.path}\0`).join(''), 'latin1') });
}
