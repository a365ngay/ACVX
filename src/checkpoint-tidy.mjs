/*
 * Makes the stores of undo points (checkpoint.mjs) smaller: when you ask for it, or once a day if you said so (storage.mjs).
 *
 * What fills them is not the chats but copies of large files in the projects: videos, disk images, models. Older
 * ACVX copied those whole, and one of them stays for as long as the project has the file. So a store is held to what
 * a snapshot of today may copy, and to a size in all: of what is above that, the note stays that checkpoint.mjs
 * writes for a file too large to copy, and undoing a turn leaves the file alone. Text and code keep their undo.
 * Points older than `days` go when that frees something worth it. The last KEEP changes stay whole, however old and
 * large: what that is above the limit is told, not cleared. A store unused for `days` goes whole only when you say so
 * for that very store.
 *
 * previewStore says what would go and changes nothing. tidyStore given that preview (`agreed`) works it out again and
 * goes on only if it is still the same.
 *
 * Snapshots are commits, so changing one names it and all after it anew: refs/acm/moved says old -> new. The new
 * line of snapshots is written beside the old one and compared with it, both references change in one step, and only
 * then, once all that is kept was seen to be there, is the old content cleared away: ended at any point, every undo
 * point is still there.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';

import { blobId, git, LIMITS, MOVED, movedIn, noteOf, REINDEX, settleIndex, whileUnused } from './checkpoint.mjs';

const DAY = 86_400_000;
const LATEST = 'refs/acm/latest';
const NEXT = 'refs/acm/tidy';
const STORE_MAX = 1024 * 1024 * 1024; // in one store, uncompressed (what is this large does not compress)
const WORTH = 50 * 1024 * 1024; // old points are cleared away once that frees this much
export const KEEP = 3; // the last changes that can always be undone
const SPARE = 200 * 1024 * 1024; // what must stay free on the disk while the rest is written anew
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
 * Of the content these points hold, what goes: Set of blobs. `sizes`: [blob, bytes]. What the last day and the last
 * changes hold (`recent`) stays, and does not push out the rest.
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

/** What would go from a store, and all that is needed to do it. null: nothing was recorded there yet. */
async function examine(run, gitDir, { days, limits, most, worth, now }) {
  const tip = raw(await run(['for-each-ref', '--format=%(objectname)', LATEST])).trim();
  if (!tip) return null;
  const points = await pointsOf(run, tip);
  const oldest = now - days * DAY;
  const used = Math.max(points.at(-1).at, ...['index', 'acvx-folder'].map((f) => { try { return statSync(join(gitDir, f)).mtimeMs; } catch { return 0; } }));

  // the last point before `oldest` stays: the first turn after it began from there. So does the one the last changes began from
  const from = Math.max(0, Math.min(points.findLastIndex((p) => p.at <= oldest), points.length - 1 - KEEP));
  const changed = await changesOf(run, points.slice(1).map((p) => p.id));
  const files = async (point) => listed(raw(await run(['ls-tree', '-r', '-z', point.id])));
  const base = await files(points[from]);
  const held = new Set(base.filter((f) => f.mode !== '160000').map((f) => f.blob));
  const recent = new Set();
  for (const [i, p] of points.entries()) if (i > from) for (const f of changed.get(p.id)) {
    if (f.mode && f.mode !== '160000') held.add(f.blob);
    if (p.at > now - DAY || i >= points.length - KEEP) { recent.add(f.blob); recent.add(f.was); }
  }
  const all = new Set(held);
  const oldBase = from ? await files(points[0]) : base;
  for (const f of oldBase) if (f.mode !== '160000') all.add(f.blob);
  for (const p of points.slice(1)) for (const f of changed.get(p.id)) if (f.mode && f.mode !== '160000') all.add(f.blob);
  const sizes = new Map();
  const disk = new Map();
  for (const l of raw(await run(['cat-file', '--batch-check=%(objectname) %(objectsize) %(objectsize:disk)'], { input: `${[...all].join('\n')}\n` })).trim().split(/\r?\n/)) {
    const [blob, size, packed] = l.split(' ');
    sizes.set(blob, /^\d+$/.test(size) ? Number(size) : Infinity); // over 4 GB git for Windows cannot tell
    disk.set(blob, Number(packed) || 0);
  }
  const drop = tooMuch([...held].map((b) => [b, sizes.get(b)]), recent, { file: limits.file, most });
  const old = [...all].reduce((n, b) => n + (held.has(b) ? 0 : sizes.get(b)), 0);
  const first = old >= worth ? from : 0;
  const stays = first ? [...held].filter((b) => !drop.has(b)) : [...all].filter((b) => !drop.has(b));
  const sum = (blobs, of) => blobs.reduce((n, b) => n + of.get(b), 0);
  return {
    tip, points, changed, drop, sizes, first, used,
    unused: used < oldest,
    lessen: drop.size > 0 || first > 0,
    base: first === from ? base : oldBase,
    need: sum(stays, disk),
    frees: sum([...all], disk) - sum(stays, disk),
    over: Math.max(0, sum([...held].filter((b) => !drop.has(b)), sizes) - most),
    key: createHash('sha256').update(JSON.stringify([tip, first, [...drop].sort(), used < oldest])).digest('hex'),
  };
}

const runner = (gitDir, cwd, env, stop, call) => (args, more) => call([...QUIET, ...args], { gitDir, cwd: cwd ?? gitDir, env, timeout: 30 * 60_000, quiet: true, signal: stop, ...more });

/**
 * What clearing this store would take away; changes nothing. null: nothing recorded there.
 * { key, now, days, points, oldPoints, turns, files: [{ path, size }], fileCount, bytes, over, used, unused, something }
 * `oldPoints`: points that go; `turns`: points that stay, but in which a large file can no longer be put back;
 * `bytes`: what it frees, about; `over`: what the points that stay hold above the limit; `unused`: it may go whole.
 */
export function previewStore(gitDir, { days = 30, limits = LIMITS, most = STORE_MAX, worth = WORTH, now = Date.now(), env = process.env, signal = null, call = git } = {}) {
  return whileUnused(gitDir, async (stop) => {
    const x = await examine(runner(gitDir, null, env, stop, call), gitDir, { days, limits, most, worth, now });
    if (!x) return null;
    const files = new Map(); // path -> the largest content of it that goes
    let turns = 0;
    const see = (f) => { if (x.drop.has(f.blob)) files.set(f.path, Math.max(files.get(f.path) ?? 0, x.sizes.get(f.blob))); };
    for (const f of x.base) see(f);
    for (const p of x.points.slice(x.first + 1)) {
      const list = x.changed.get(p.id);
      list.forEach(see);
      if (list.some((f) => x.drop.has(f.blob) || x.drop.has(f.was))) turns += 1;
    }
    const largest = [...files].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([path, size]) => ({ path: Buffer.from(path, 'latin1').toString('utf8'), size: size === Infinity ? null : size }));
    return { key: x.key, now, days, points: x.points.length, oldPoints: x.first, turns, files: largest, fileCount: files.size, bytes: x.frees, over: x.over, used: x.used, unused: x.unused, something: x.lessen };
  }, signal, 'look');
}

/**
 * Makes one store smaller. `cwd`: the folder it is for, null when that is not known or gone.
 * `agreed`: the preview you said yes to; 'changed' when it no longer holds. `whole`: this store goes whole if it is
 * still unused, which needs `agreed`. `over(bytes)`: told what stays above the limit.
 * Returns 'gone' (removed whole), 'less' (content or old points went), 'packed', 'changed' or null (nothing to do).
 */
export function tidyStore(gitDir, { cwd = null, days = 30, limits = LIMITS, most = STORE_MAX, worth = WORTH, expire = '1.hour.ago', now = Date.now(), env = process.env, signal = null, agreed = null, whole = false, over = null, call = git } = {}) {
  return whileUnused(gitDir, async (stop) => {
    const here = cwd && existsSync(cwd) ? cwd : null;
    const run = runner(gitDir, here, env, stop, call);
    const firm = (args, more) => run(args, { signal: null, ...more }); // short, and not to be cut off
    const x = await examine(run, gitDir, { days: agreed?.days ?? days, limits, most, worth, now: agreed?.now ?? now });
    if (!x) return null; // its first snapshot is not made yet
    if (agreed && agreed.key !== x.key) return 'changed';
    if (whole) {
      if (!agreed || !x.unused) return 'changed';
      const out = `${gitDir}.gone`;
      rmSync(out, { recursive: true, force: true });
      renameSync(gitDir, out); // in one step: never half a store
      try { rmSync(out, { recursive: true, force: true, maxRetries: 3 }); } catch { /* still in use: the next round removes it */ }
      return 'gone';
    }
    over?.(x.over);
    if (!x.lessen) {
      const n = Object.fromEntries(raw(await run(['count-objects', '-v'])).split('\n').map((l) => l.trim().split(': ')));
      if (Number(n.count) < 2000 && Number(n.packs) < 30 && Number(n.size) * 1024 < worth) return null;
    }
    // what stays is written once more before the old copy goes
    const disk = statfsSync(gitDir);
    if (disk.bavail * disk.bsize < x.need + SPARE) throw new Error('Không đủ chỗ trống trên ổ đĩa để dọn kho hoàn tác');
    await settleIndex(run, gitDir, here);
    if (x.lessen) await rewrite({ run, firm, gitDir, cwd: here, env, ...x, points: x.points.slice(x.first) });
    // from here on content goes for good: first see that all that is kept is there
    await run(['rev-list', '--objects', '--quiet', LATEST, '--']);
    await run(['repack', '-a', '-d', '-q']);
    // not what is only minutes old: an ACVX before 2.1 does not know the lock, may be at a snapshot here, and has named nothing yet. It goes the next time
    await run(['prune', `--expire=${expire}`]);
    return x.lessen ? 'less' : 'packed';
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
    // the last ones, file by file: nothing may differ but what was to go
    const pairs = points.slice(-1 - KEEP).map((p) => `${now.get(p.id)} ${p.id}`);
    const parts = raw(await run(['diff-tree', '--stdin', '-r', '-z', '--raw', '--no-abbrev', '--no-renames'], { input: `${pairs.join('\n')}\n` })).split('\0');
    for (let i = 0; i < parts.length; i += 1) {
      if (!parts[i].startsWith(':')) continue;
      if (!drop.has(parts[i].split(' ')[2])) throw new Error('Mốc viết lại không khớp mốc cũ, kho hoàn tác được giữ nguyên');
      i += 1; // its path
    }
    const names = {};
    for (const [was, id] of Object.entries(await movedIn(gitDir, cwd ?? gitDir, env))) if (now.has(id)) names[was] = now.get(id);
    for (const [was, id] of now) if (was !== id) names[was] = id;
    const moved = raw(await firm(['hash-object', '-w', '--stdin'], { input: JSON.stringify(names) })).trim();
    writeFileSync(join(gitDir, REINDEX), '', { flush: true });
    await firm(['update-ref', '--stdin'], { input: `update ${LATEST} ${now.get(tip)} ${tip}\nupdate ${MOVED} ${moved}\ndelete ${NEXT}\n` }); // all of them or none
  } finally { rmSync(file, { force: true }); }
  const swap = index.filter((f) => drop.has(f.blob));
  if (swap.length) await firm(['update-index', '-z', '--index-info'], { input: Buffer.from(swap.map((f) => `100644 ${blobId(noteFor(f), length)}\t${f.path}\0`).join(''), 'latin1') });
  rmSync(join(gitDir, REINDEX), { force: true });
}
