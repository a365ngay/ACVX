/*
 * Copies of a project that an agent team left behind (worktree.mjs): the reviewer could not choose
 * between two versions, a change did not fit into the project any more, or ACVX was closed mid-run.
 * Nothing removes them by itself, because they may hold the only copy of an agent's work; this
 * lists them, shows what is in them and deletes one when you say so. What was changed in it is then
 * kept as a patch in worktrees/removed, which `git apply` brings back. Once the project itself is gone
 * git can read nothing here, so the folder is moved there whole.
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { readJson } from './fsx.mjs';
import { copyNote, copiesDir, pruneWorktrees, unlinkShared, worktreeChanges, worktreePatch } from './worktree.mjs';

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
  const written = readJson(copyNote(path), null);
  try { info = lstatSync(path); } catch { if (!written) return null; } // its folder is gone, what was written about it is not
  if (info && !info.isDirectory()) return null; // a link is never followed
  const note = written ?? {};
  return {
    name, path, project: projectOf(path) ?? (typeof note.cwd === 'string' ? note.cwd : null),
    task: typeof note.task === 'string' ? note.task : null, chat: typeof note.chat === 'string' ? note.chat : null,
    base: typeof note.base === 'string' ? note.base : null,
    at: Number.isFinite(note.at) ? note.at : info?.birthtimeMs || info?.mtimeMs || 0,
    why: ['undecided', 'conflict', 'uncertain'].includes(note.why) ? note.why : null, ...(info ? {} : { gone: true }),
    patch: existsSync(`${path}.patch`), busy: running(note.pid),
  };
}

/** Newest first. `busy`: a team is working in it now. */
export function listCopies(cfg) {
  let names;
  try { names = readdirSync(copiesDir(cfg)); } catch { return []; }
  return [...new Set(names.map((n) => n.replace(/\.json$/, '')))].map((n) => read(cfg, n)).filter(Boolean).sort((a, b) => b.at - a.at).map(({ base, ...c }) => c);
}

/** Its project is not where it was: what changed cannot be told any more. */
const lost = (c) => !c.project || !existsSync(join(c.project, '.git'));

/** What the agent changed in a copy: { text, cut }; `lost`: that cannot be told. null: no such copy. */
export async function copyDiff(cfg, name, { env = process.env } = {}) {
  const c = read(cfg, name);
  if (!c) return null;
  if (c.busy) throw inUse();
  if (c.gone) return { text: '', cut: false, files: 0 };
  if (lost(c)) return { text: '', cut: false, files: 0, lost: true };
  const text = await worktreeChanges(c.path, c.base, { env });
  return { text: text.slice(0, MAX_DIFF), cut: text.length > MAX_DIFF, files: (text.match(/^diff --git /gm) ?? []).length };
}

/**
 * Delete a copy. Its changes are written to a patch first; without that nothing is deleted.
 * false: no such copy; else { saved }, the patch (or folder), or null when there was nothing in it. `files`: how many changed files you
 * were told it holds; with another number in it now it stays, so nothing goes that you did not know of.
 */
export async function deleteCopy(cfg, name, { env = process.env, files } = {}) {
  const c = read(cfg, name);
  if (!c) return false;
  if (c.busy) throw inUse();
  if (files !== undefined) {
    let now;
    try { now = (await copyDiff(cfg, name, { env })).files; } catch (e) { throw Object.assign(new Error(`Không xem được trong bản sao có gì nên chưa xoá: ${e.message}`), { status: 409 }); }
    if (now !== files) throw Object.assign(new Error(`Bản sao này đang có ${now} tệp đã đổi. Xem lại rồi hãy xoá.`), { status: 409 });
  }
  const whole = !c.gone && lost(c);
  const patch = c.gone || whole ? null : await worktreePatch(c.path, c.base, { env }).catch((e) => { throw Object.assign(new Error(`Không giữ lại được thay đổi nên chưa xoá: ${e.message}`), { status: 409 }); });
  const kept = join(copiesDir(cfg), 'removed');
  const saved = whole ? join(kept, name) : patch?.length ? join(kept, `${name}.patch`) : null;
  if (saved) mkdirSync(kept, { recursive: true });
  if (patch?.length) writeFileSync(saved, patch, { mode: 0o600 });
  // the project's own node_modules and such are only linked in: they must be out before anything is deleted
  if (!unlinkShared(c.path)) throw new Error('Không gỡ được liên kết tới thư mục của dự án nên chưa xoá gì.');
  if (whole) renameSync(c.path, saved);
  else rmSync(c.path, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); // links inside go, not what they lead to
  for (const f of [`${c.path}.patch`, copyNote(c.path)]) rmSync(f, { force: true });
  if (c.project && existsSync(c.project)) await pruneWorktrees(c.project, { env });
  return { saved };
}

export const copyPath = (cfg, name) => read(cfg, name)?.path ?? null;
