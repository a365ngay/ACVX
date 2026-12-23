/*
 * What ACVX keeps on this computer, and making it smaller.
 *
 * Nearly all of it is the undo points of the projects (checkpoint-tidy.mjs says what goes from them). Chats and
 * attached files are never touched here.
 *
 * Nothing goes unless you said so: by hand after a look at what would go (`look`, then `start` with that look), or
 * once a day when you turned that on. The daily round never removes a store whole; that takes a yes of its own for
 * each. A round waits until no turn runs, goes store by store, and gives way to a turn that starts in the folder it is
 * at: that store is taken up again later.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { listChats, listTrash } from './chats.mjs';
import { folderOf, repoFor } from './checkpoint.mjs';
import { previewStore, tidyStore } from './checkpoint-tidy.mjs';
import { readJsonOr, writeJsonAtomic } from './fsx.mjs';
import { normCwd, readMeta } from './projects.mjs';
import { isBusy } from './store-lock.mjs';

export const KEEP_DAYS = [7, 30, 90];
const DAY = 86_400_000;
const AGAIN = 3_600_000; // a store that was in use, or a round that failed
const LOOK_MS = 3_600_000; // what was looked at longer ago has to be looked at again

/** ACVX 2.0 tidied daily unless told not to, and wrote `auto` only when you changed it: with nothing written, nobody was asked. */
export const storageSettings = (cfg) => ({ auto: cfg.storage?.auto === true, days: KEEP_DAYS.includes(cfg.storage?.days) ? cfg.storage.days : 30 });

/** Bytes in a file or folder; what cannot be read counts as nothing. */
export async function sizeOf(path) {
  let entries;
  try { entries = await readdir(path, { withFileTypes: true }); } catch { return stat(path).then((s) => s.size, () => 0); }
  let total = 0;
  for (let i = 0; i < entries.length; i += 64) {
    const sizes = await Promise.all(entries.slice(i, i + 64).map((e) => (e.isDirectory() ? sizeOf(join(path, e.name)) : e.isFile() ? stat(join(path, e.name)).then((s) => s.size, () => 0) : 0)));
    total += sizes.reduce((a, b) => a + b, 0);
  }
  return total;
}

/** { undo, chats, copies, attachments, index } in bytes. */
export async function storageUse(cfg) {
  const all = (...names) => Promise.all(names.map((n) => sizeOf(join(cfg.hub, n)))).then((x) => x.reduce((a, b) => a + b, 0));
  const [undo, chats, copies, attachments, index] = await Promise.all([
    all('checkpoints'), all('chats', join('trash', 'chats')), all('chat-copies'), all('attachments'), all('index.sqlite', 'index.sqlite-wal', 'index.sqlite-shm')]);
  return { undo, chats, copies, attachments, index };
}

/** The stores of undo points: [{ dir, folder }]; `folder` null when nobody knows it any more. */
function stores(cfg) {
  const root = join(cfg.hub, 'checkpoints');
  if (!existsSync(root)) return [];
  const known = new Map();
  const add = (cwd) => { if (typeof cwd === 'string' && cwd) known.set(basename(repoFor(cfg, cwd)), cwd); };
  for (const g of Object.values(readMeta(cfg).groups)) add(g?.cwd);
  for (const c of [...listTrash(cfg), ...listChats(cfg)]) add(c.cwd);
  return readdirSync(root).filter((n) => n.endsWith('.git')).map((n) => ({ dir: join(root, n), folder: folderOf(join(root, n)) ?? known.get(n) ?? null }));
}

/**
 * `busy(key)`: a turn or a check runs in that folder; without a key, anywhere. `keep(cfg)`: writes the settings.
 */
export function createUpkeep({ cfg, busy, keep = null, env = process.env, tidy = tidyStore, preview = previewStore, now = () => Date.now() }) {
  const file = (c) => join(c.hub, 'storage.json');
  const from = now();
  let working = null; // { kind: 'look' | 'tidy', done, all, freed, ctl, over }
  let looked = null; // { id, at, stores: [{ dir, folder, ...preview }], left }

  /** Each store in turn. `job(store)`: false when it is to be taken up again. Returns { left, error }. */
  async function each(job, list, todo) {
    let left = 0; // stores to come back to
    let error = null;
    job.all = list.length;
    for (const store of list) {
      if (job.ctl.signal.aborted) { left += 1; continue; }
      if (store.folder && busy(normCwd(store.folder))) left += 1;
      else try { if (await todo(store) === false) left += 1; }
      catch (e) { left += 1; if (e.message !== 'đã dừng' && !isBusy(e)) error = e.message; }
      job.done += 1;
    }
    return { left, error };
  }

  async function round(c, job, agreed) {
    const { days } = storageSettings(c);
    const root = join(c.hub, 'checkpoints');
    // one that could not be removed whole the last time
    for (const n of existsSync(root) ? readdirSync(root) : []) if (n.endsWith('.git.gone')) try { rmSync(join(root, n), { recursive: true, force: true }); } catch { /* still in use */ }
    let over = 0; // kept above the limit
    let changed = 0; // no longer as they were looked at
    const { left, error } = await each(job, agreed ?? stores(c), async (store) => {
      const before = await sizeOf(store.dir);
      const did = await tidy(store.dir, { cwd: store.folder, days, env, signal: job.ctl.signal, over: (n) => { over += n; }, ...(agreed ? { agreed: store.look, whole: store.whole } : {}) });
      if (did === 'changed') { changed += 1; return; }
      if (did) job.freed += Math.max(0, before - await sizeOf(store.dir));
    });
    const last = readJsonOr(file(c), {}) ?? {};
    // a round that was taken up again counts as one with those before it
    const freed = job.freed + (!agreed && last.left && now() - last.at < DAY ? last.freed ?? 0 : 0);
    writeJsonAtomic(file(c), { at: now(), freed, left, ...(over ? { over } : {}), ...(changed ? { changed } : {}), ...(error ? { error } : {}) });
  }

  async function lookRound(c, job) {
    const { days } = storageSettings(c);
    const found = [];
    const { left, error } = await each(job, stores(c), async (store) => {
      const look = await preview(store.dir, { days, env, signal: job.ctl.signal });
      if (look && (look.something || look.unused || look.over)) found.push({ ...store, look, size: look.unused ? await sizeOf(store.dir) : null });
    });
    if (!job.ctl.signal.aborted) looked = { id: randomUUID(), at: now(), days, left, error, stores: found };
  }

  function begin(kind, work) {
    if (working) return working;
    const job = working = { kind, done: 0, all: 0, freed: 0, ctl: new AbortController(), over: null };
    job.over = work(job).catch(() => {}).finally(() => { working = null; });
    return job;
  }

  const valid = () => (looked && now() - looked.at < LOOK_MS ? looked : null);
  const sum = (list, of) => list.reduce((n, s) => n + of(s.look), 0);
  function shown() {
    const l = valid();
    if (!l) return null;
    const some = l.stores.filter((s) => s.look.something);
    return {
      id: l.id, at: l.at, days: l.days, left: l.left, error: l.error,
      projects: some.length, points: sum(some, (x) => x.oldPoints), turns: sum(some, (x) => x.turns), bytes: sum(some, (x) => x.bytes),
      files: sum(some, (x) => x.fileCount), over: sum(l.stores, (x) => x.over),
      stores: some.map((s) => ({ key: basename(s.dir), folder: s.folder, points: s.look.points, oldPoints: s.look.oldPoints, turns: s.look.turns, bytes: s.look.bytes, files: s.look.files, fileCount: s.look.fileCount })),
      unused: l.stores.filter((s) => s.look.unused).map((s) => ({ key: basename(s.dir), folder: s.folder, points: s.look.points, used: s.look.used, bytes: s.size })),
    };
  }

  const daily = () => begin('tidy', (job) => round(cfg(), job, null));

  return {
    /** Counts what would go, in every store. Changes nothing. */
    look() { if (!working) looked = null; return begin('look', (job) => lookRound(cfg(), job)); },
    forget() { looked = null; if (working?.kind === 'look') working.ctl.abort(); },
    /**
     * Clears away what the look with this id showed, and the stores in `whole` (their keys) with all they hold.
     * null when there is no such look (any more): then you have to look again.
     */
    agree({ id, whole = [] }) {
      const l = valid();
      if (working || !l || l.id !== id) return null;
      const all = new Set(whole);
      if (whole.some((k) => !l.stores.some((s) => basename(s.dir) === k && s.look.unused))) return null;
      looked = null;
      const list = l.stores.map((s) => ({ ...s, whole: all.has(basename(s.dir)) })).filter((s) => s.whole || s.look.something);
      return begin('tidy', (job) => round(cfg(), job, list));
    },
    /** The round of the day, for those who turned it on. */
    start: daily,
    stop: () => working?.ctl.abort(),
    view(c) {
      const { at = null, freed = 0, left = 0, error = null, over = 0, changed = 0 } = readJsonOr(file(c), {}) ?? {};
      return {
        ...storageSettings(c), last: at ? { at, freed, left, error, over, changed } : null, look: shown(),
        working: working ? { kind: working.kind, done: working.done, all: working.all, freed: working.freed } : null,
      };
    },
    /** Now and then: starts the round of the day, once ACVX has been up for a while and nothing runs. */
    tick() {
      const c = cfg();
      // written down once, so that ACVX 2.0 on the same data does not take silence for a yes
      // only what is on the disk counts as written: a write that failed is tried again at every look, whoever keeps the settings in memory
      if (keep && typeof c.storage?.auto !== 'boolean') { const storage = { ...c.storage, auto: false }; try { keep({ ...c, storage }); c.storage = storage; } catch { /* the next time */ } }
      if (working || !storageSettings(c).auto || now() - from < 10 * 60_000) return;
      const { at = 0, left = 0 } = readJsonOr(file(c), {}) ?? {};
      // agents may be at work day and night: then it is done beside them, in the folders they are not in
      if (busy() && now() - Math.max(at, from) < 1.5 * DAY) return;
      if (now() - at >= (left ? AGAIN : DAY)) daily();
    },
    /** ACVX quits: what is under way is ended, and nothing is lost by it. */
    async close() { const job = working; job?.ctl.abort(); await job?.over; },
  };
}
