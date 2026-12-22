/*
 * What ACVX keeps on this computer, and making it smaller once a day.
 *
 * Nearly all of it is the undo points of the projects (checkpoint-tidy.mjs says what goes from them). Chats and
 * attached files are never touched here. The daily round waits until no turn runs, goes store by store, and gives
 * way to a turn that starts in the folder it is at: that store is taken up again later.
 */
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { listChats, listTrash } from './chats.mjs';
import { folderOf, repoFor } from './checkpoint.mjs';
import { tidyStore } from './checkpoint-tidy.mjs';
import { readJsonOr, writeJsonAtomic } from './fsx.mjs';
import { normCwd, readMeta } from './projects.mjs';

export const KEEP_DAYS = [7, 30, 90];
const DAY = 86_400_000;
const AGAIN = 3_600_000; // a store that was in use, or a round that failed

export const storageSettings = (cfg) => ({ auto: cfg.storage?.auto !== false, days: KEEP_DAYS.includes(cfg.storage?.days) ? cfg.storage.days : 30 });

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

/** { undo, chats, attachments, index } in bytes. */
export async function storageUse(cfg) {
  const all = (...names) => Promise.all(names.map((n) => sizeOf(join(cfg.hub, n)))).then((x) => x.reduce((a, b) => a + b, 0));
  const [undo, chats, attachments, index] = await Promise.all([
    all('checkpoints'), all('chats', join('trash', 'chats')), all('attachments'), all('index.sqlite', 'index.sqlite-wal', 'index.sqlite-shm')]);
  return { undo, chats, attachments, index };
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

/** `busy(key)`: a turn or a check runs in that folder; without a key, anywhere. */
export function createUpkeep({ cfg, busy, env = process.env, tidy = tidyStore, now = () => Date.now() }) {
  const file = (c) => join(c.hub, 'storage.json');
  const from = now();
  let working = null; // { done, all, freed, ctl, over }

  async function round(c, job) {
    const { days } = storageSettings(c);
    const root = join(c.hub, 'checkpoints');
    // one that could not be removed whole the last time
    for (const n of existsSync(root) ? readdirSync(root) : []) if (n.endsWith('.git.gone')) try { rmSync(join(root, n), { recursive: true, force: true }); } catch { /* still in use */ }
    const list = stores(c);
    let left = 0; // stores to come back to
    let error = null;
    job.all = list.length;
    for (const { dir, folder } of list) {
      if (job.ctl.signal.aborted) { left += 1; continue; }
      if (folder && busy(normCwd(folder))) left += 1;
      else {
        const before = await sizeOf(dir);
        try { if (await tidy(dir, { cwd: folder, days, env, signal: job.ctl.signal })) job.freed += Math.max(0, before - await sizeOf(dir)); }
        catch (e) { left += 1; if (e.message !== 'đã dừng') error = e.message; }
      }
      job.done += 1;
    }
    const last = readJsonOr(file(c), {}) ?? {};
    // a round that was taken up again counts as one with those before it
    const freed = job.freed + (last.left && now() - last.at < DAY ? last.freed ?? 0 : 0);
    writeJsonAtomic(file(c), { at: now(), freed, left, ...(error ? { error } : {}) });
  }

  function start() {
    if (working) return working;
    const job = working = { done: 0, all: 0, freed: 0, ctl: new AbortController(), over: null };
    job.over = round(cfg(), job).catch(() => {}).finally(() => { working = null; });
    return job;
  }

  return {
    start,
    stop: () => working?.ctl.abort(),
    view(c) {
      const { at = null, freed = 0, left = 0, error = null } = readJsonOr(file(c), {}) ?? {};
      return { ...storageSettings(c), last: at ? { at, freed, left, error } : null, working: working ? { done: working.done, all: working.all, freed: working.freed } : null };
    },
    /** Now and then: starts the round of the day, once ACVX has been up for a while and nothing runs. */
    tick() {
      const c = cfg();
      if (working || !storageSettings(c).auto || now() - from < 10 * 60_000) return;
      const { at = 0, left = 0 } = readJsonOr(file(c), {}) ?? {};
      // agents may be at work day and night: then it is done beside them, in the folders they are not in
      if (busy() && now() - Math.max(at, from) < 1.5 * DAY) return;
      if (now() - at >= (left ? AGAIN : DAY)) start();
    },
    /** ACVX quits: what is under way is ended, and nothing is lost by it. */
    async close() { const job = working; job?.ctl.abort(); await job?.over; },
  };
}
