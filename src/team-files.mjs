/*
 * Which task of an agent team changed which file, so that two of them on one file at the same time
 * are never passed over in silence.
 *
 * Tasks that name the same file wait for each other (`overlap`, used by the scheduler in team.mjs).
 * A plan can be wrong or leave files out, so what the tasks really changed is followed too: in one
 * shared folder the later write may have undone the earlier one; in copies of their own both changes
 * came in, but neither agent saw the other's. Changes made by commands (a script, a formatter) name
 * no file and are not seen here in a shared folder; in a copy its patch lists them, and before it comes in each
 * file of it is compared with the one in the project (applyWorktree), whoever changed that.
 */
import { isAbsolute, relative, resolve } from 'node:path';

import { EDITS } from './team-evidence.mjs';

const fold = process.platform === 'linux' ? (s) => s : (s) => s.toLowerCase();

/** A path as the project knows it, or null outside of it. */
export function inProject(file, root) {
  const rel = relative(resolve(root), resolve(root, String(file))).replaceAll('\\', '/');
  return !rel || rel === '..' || rel.startsWith('../') || isAbsolute(rel) ? null : rel;
}

/** A file or folder a plan names, as a prefix to compare; null when it says nothing (a pattern without a folder). */
function named(file) {
  const s = String(file).trim().replaceAll('\\', '/').replace(/^\.\//, '');
  const glob = s.search(/[*?[{]/);
  const cut = glob < 0 ? s : s.slice(0, s.lastIndexOf('/', glob) + 1);
  const p = cut.replace(/:\d+(-\d+)?$/, '').replace(/\/+$/, '');
  return !p || /^\.+$/.test(p) ? null : fold(p);
}

/** Do two lists of files (or folders, or patterns) of a plan meet? */
export function overlap(a, b) {
  const mine = (a ?? []).map(named).filter(Boolean);
  const other = (b ?? []).map(named).filter(Boolean);
  return mine.some((x) => other.some((y) => x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`)));
}

/** Follows the steps of an agent: `onFiles(paths)` for each edit that went through. */
export function followEdits(onFiles) {
  const editing = new Map(); // running step -> the file it names
  return (ev) => {
    if (ev?.type === 'tool' && EDITS.test(ev.name ?? '')) editing.set(ev.id, ev.detail);
    if (ev?.type !== 'tool-end') return;
    const named = editing.get(ev.id);
    editing.delete(ev.id);
    if (ev.status === 'refused' || ev.status === 'error') return;
    const files = (ev.files?.length ? ev.files.flatMap((f) => [f.path, f.to]) : [named]).filter(Boolean);
    if (files.length) onFiles(files);
  };
}

export function fileLedger() {
  let n = 0; // the order things happened in
  const started = new Map(); // task -> when it got its view of the project
  const changed = new Map(); // file -> { path, by: Map(task -> when) }
  const shared = new Map(); // file -> { path, tasks: Set, merged }
  return {
    /** The task starts (or starts over): what others changed before is what it works on. */
    start(task) { started.set(task, n += 1); },
    /**
     * The task changed these files, or (`merged`) its copy with them came into the project.
     * Returns what is new: [{ path, tasks, merged }], files another task changed since this one started.
     */
    change(task, paths, { merged = false } = {}) {
      const found = [];
      for (const path of new Set(paths.filter(Boolean))) {
        const key = fold(path);
        const row = changed.get(key) ?? { path, by: new Map() };
        changed.set(key, row);
        const others = [...row.by].filter(([t, at]) => t !== task && at > (started.get(task) ?? 0)).map(([t]) => t);
        row.by.set(task, n += 1);
        if (!others.length) continue;
        const s = shared.get(key) ?? { path, tasks: new Set(), merged: true };
        const before = s.tasks.size;
        for (const t of [...others, task]) s.tasks.add(t);
        const worse = s.merged && !merged;
        s.merged &&= merged;
        shared.set(key, s);
        if (s.tasks.size > before || (worse && before)) found.push({ path: s.path, tasks: [...s.tasks], merged: s.merged });
      }
      return found;
    },
    /** The other tasks that changed this file since this one started. */
    others: (task, path) => [...changed.get(fold(path))?.by ?? []].filter(([t, at]) => t !== task && at > (started.get(task) ?? 0)).map(([t]) => t),
    /** What this task changed so far. */
    of: (task) => [...changed.values()].filter((r) => r.by.has(task)).map((r) => r.path),
    shared: () => [...shared.values()].map((s) => ({ path: s.path, tasks: [...s.tasks], merged: s.merged })),
  };
}
