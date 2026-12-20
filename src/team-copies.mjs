/*
 * Copies of a project that an agent team left behind (worktree.mjs): the reviewer could not choose
 * between two versions, a change did not fit into the project any more, or ACVX was closed mid-run.
 * Nothing removes them by itself, because they may hold the only copy of an agent's work; this
 * lists them, shows what is in them and deletes one when you say so.
 */
import { existsSync, lstatSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { readJson } from './fsx.mjs';
import { copyNote, copiesDir, pruneWorktrees, unlinkShared, worktreeChanges } from './worktree.mjs';

const NAME = /^[\w-]{1,24}-[0-9a-f]{6}$/;
const MAX_DIFF = 200_000;

const inUse = () => Object.assign(new Error('Nhóm agent đang làm việc trong bản sao này.'), { status: 409 });

const running = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
};

/** The project a copy belongs to, from the copy's own .git file (also for copies without a note). */
function projectOf(path) {
  try {
    const dir = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(join(path, '.git'), 'utf8'))?.[1];
    const m = dir && /^(.*)[\\/]\.git[\\/]worktrees[\\/][^\\/]+$/.exec(dir);
    return m ? resolve(m[1]) : null;
  } catch { return null; }
}

function read(cfg, name) {
  if (typeof name !== 'string' || !NAME.test(name)) return null;
  const path = join(copiesDir(cfg), name);
  let info;
  try { info = lstatSync(path); } catch { return null; }
  if (!info.isDirectory()) return null; // a link is never followed
  const note = readJson(copyNote(path), null) ?? {};
  return {
    name, path, project: projectOf(path) ?? (typeof note.cwd === 'string' ? note.cwd : null),
    task: typeof note.task === 'string' ? note.task : null, chat: typeof note.chat === 'string' ? note.chat : null,
    base: typeof note.base === 'string' ? note.base : null,
    at: Number.isFinite(note.at) ? note.at : info.birthtimeMs || info.mtimeMs,
    patch: existsSync(`${path}.patch`), busy: running(note.pid),
  };
}

/** Newest first. `busy`: a team is working in it now. */
export function listCopies(cfg) {
  let names;
  try { names = readdirSync(copiesDir(cfg)); } catch { return []; }
  return names.map((n) => read(cfg, n)).filter(Boolean).sort((a, b) => b.at - a.at).map(({ base, ...c }) => c);
}

/** What the agent changed in a copy: { text, cut }. null: no such copy. */
export async function copyDiff(cfg, name, { env = process.env } = {}) {
  const c = read(cfg, name);
  if (!c) return null;
  if (c.busy) throw inUse();
  const text = await worktreeChanges(c.path, c.base, { env });
  return { text: text.slice(0, MAX_DIFF), cut: text.length > MAX_DIFF };
}

/** Delete a copy and its saved patch for good. false: no such copy. */
export async function deleteCopy(cfg, name, { env = process.env } = {}) {
  const c = read(cfg, name);
  if (!c) return false;
  if (c.busy) throw inUse();
  // the project's own node_modules and such are only linked in: they must be out before anything is deleted
  if (!unlinkShared(c.path)) throw new Error('Không gỡ được liên kết tới thư mục của dự án nên chưa xoá gì.');
  rmSync(c.path, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); // links inside go, not what they lead to
  for (const f of [`${c.path}.patch`, copyNote(c.path)]) rmSync(f, { force: true });
  if (c.project && existsSync(c.project)) await pruneWorktrees(c.project, { env });
  return true;
}

export const copyPath = (cfg, name) => read(cfg, name)?.path ?? null;
