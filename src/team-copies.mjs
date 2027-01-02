/*
 * Copies of a project that an agent team left behind (worktree.mjs): the reviewer could not choose
 * between two versions, a change did not fit into the project any more, or ACVX was closed mid-run.
 * Nothing removes them by itself, because they may hold the only copy of an agent's work; this
 * lists them, shows what is in them and deletes one when you say so. What was changed in it is then
 * kept as a patch in worktrees/removed, which `git apply` brings back. Once the project itself is gone
 * git can read nothing here, so the folder is moved there whole.
 *
 * What a task that did not finish had changed is only a patch here, without a folder (setAside). From
 * either, the changes can be brought into the project: the files that still fit, each one whole or not
 * at all; a file the project has changed meanwhile is named and left alone.
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { readJson, writeJsonAtomic } from './fsx.mjs';
import { applyPatch, copyNote, copiesDir, movedSince, pruneWorktrees, unlinkShared, worktreeChanges, worktreePatch } from './worktree.mjs';

const NAME = /^[\w-]{1,24}-[0-9a-f]{6}$/;
const MAX_DIFF = 200_000;
const MAX_FILES = 500; // looked at one by one when the whole does not fit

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
    why: ['undecided', 'conflict', 'uncertain', 'unfinished', 'approve'].includes(note.why) ? note.why : null,
    // what a team made and you have not decided on yet: how it ended, and what the project's check said of it
    ...(note.why === 'approve' ? { outcome: ['passed', 'failed', 'unverified'].includes(note.outcome) ? note.outcome : 'unverified', gate: note.gate && typeof note.gate === 'object' ? note.gate : null } : {}),
    ...(Array.isArray(note.clash) ? { clash: note.clash.filter((x) => typeof x === 'string').slice(0, 20) } : {}),
    ...(info ? {} : existsSync(`${path}.patch`) ? { patchOnly: true } : { gone: true }),
    ...(Number.isFinite(note.restored) ? { restored: note.restored } : {}),
    patch: existsSync(`${path}.patch`), busy: running(note.pid),
  };
}

/** Newest first. `busy`: a team is working in it now. */
export function listCopies(cfg) {
  let names;
  try { names = readdirSync(copiesDir(cfg)); } catch { return []; }
  return [...new Set(names.map((n) => n.replace(/\.json$/, '')))].map((n) => read(cfg, n)).filter(Boolean).sort((a, b) => b.at - a.at).map(({ base, ...c }) => c);
}

/** A patch cut up by file: [{ path, patch }]. Inside a file's part no line can start like its first one. */
function byFile(patch) {
  const s = patch.toString('latin1'); // one character per byte: what is in the files is not touched
  const at = [...s.matchAll(/^diff --git /gm)].map((m) => m.index);
  return at.map((from, i) => {
    const part = s.slice(from, at[i + 1]);
    const head = part.slice(11, part.indexOf('\n')); // "a/NAME b/NAME": nothing is ever a rename here
    const name = head.startsWith('"') ? head.slice(3, (head.length - 1) / 2 - 1) : head.slice(2, (head.length - 1) / 2);
    return { path: Buffer.from(name, 'latin1').toString('utf8'), patch: Buffer.from(part, 'latin1') };
  });
}

/** One file's part to look at: what is in a picture or a program says nothing. */
const readable = (patch) => patch.toString('utf8').replace(/^GIT binary patch\n[\s\S]*$/m, 'Binary file\n');

/** Its project is not where it was: what changed cannot be told any more. */
const lost = (c) => !c.project || !existsSync(join(c.project, '.git'));

/** What the agent changed in a copy: { text, cut }; `lost`: that cannot be told. null: no such copy. */
export async function copyDiff(cfg, name, { env = process.env } = {}) {
  const c = read(cfg, name);
  if (!c) return null;
  if (c.busy) throw inUse();
  if (c.gone) return { text: '', cut: false, files: 0 };
  if (c.patchOnly) {
    const parts = byFile(readFileSync(`${c.path}.patch`));
    const text = parts.map((p) => readable(p.patch)).join('');
    return { text: text.slice(0, MAX_DIFF), cut: text.length > MAX_DIFF, files: parts.length };
  }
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
  const whole = !c.gone && !c.patchOnly && lost(c);
  const patch = c.gone || whole ? null : c.patchOnly ? readFileSync(`${c.path}.patch`) : await worktreePatch(c.path, c.base, { env }).catch((e) => { throw Object.assign(new Error(`Không giữ lại được thay đổi nên chưa xoá: ${e.message}`), { status: 409 }); });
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

/**
 * How a copy's changes fit into the project now: { project, chat, files: [{ path, state }] }, state
 * 'fits', 'there' (it has them already) or 'clash' (it changed at the same place). null: no such copy.
 */
async function fitting(cfg, name, env) {
  const c = read(cfg, name);
  if (!c) return null;
  if (c.busy) throw inUse();
  if (c.gone || lost(c)) throw Object.assign(new Error('Không còn dự án gốc hoặc bản sao nên không đưa vào được.'), { status: 409 });
  const patch = c.patchOnly ? readFileSync(`${c.path}.patch`) : await worktreePatch(c.path, c.base, { env });
  const parts = byFile(patch);
  if (parts.length > MAX_FILES) throw Object.assign(new Error(`Bản sao đổi quá ${MAX_FILES} tệp nên không đưa vào tự động được. Dùng git apply với bản vá.`), { status: 409 });
  const all = parts.length > 0 && await applyPatch(c.project, patch, { check: true, env });
  for (const p of parts) {
    p.state = all || await applyPatch(c.project, p.patch, { check: true, env }) ? 'fits'
      : await applyPatch(c.project, p.patch, { check: true, reverse: true, env }) ? 'there' : 'clash';
  }
  return { ...c, parts };
}

export async function restorePlan(cfg, name, { env = process.env } = {}) {
  const c = await fitting(cfg, name, env);
  if (!c) return null;
  const moved = c.why === 'approve' && c.base ? await movedSince(c.project, c.base, { env }) : undefined;
  return { project: c.project, chat: c.chat, files: c.parts.map(({ path, state }) => ({ path, state })), ...(c.why === 'approve' ? { approve: true, outcome: c.outcome, gate: c.gate, moved } : {}) };
}

/**
 * Bring what fits into the project; the copy stays until you delete it. `files`: how many you were
 * told would go in; with another number now nothing is done. Returns restorePlan's answer as it was.
 * What a team put together to be approved is one change: where a file of it does not fit, nothing goes in, unless you say `part`.
 */
export async function restoreCopy(cfg, name, { env = process.env, files, part = false } = {}) {
  const c = await fitting(cfg, name, env);
  if (!c) return null;
  const fits = c.parts.filter((p) => p.state === 'fits');
  if (files !== fits.length) throw Object.assign(new Error('Dự án vừa thay đổi nên số tệp đưa vào được đã khác. Xem lại rồi hãy làm.'), { status: 409 });
  const clash = c.parts.filter((p) => p.state === 'clash');
  if (c.why === 'approve' && clash.length && !part) throw Object.assign(new Error(`Chưa áp dụng gì: dự án đã đổi ở cùng chỗ trong ${clash.length} tệp (${clash.slice(0, 5).map((p) => p.path).join(', ')}).`), { status: 409 });
  if (fits.length) await applyPatch(c.project, Buffer.concat(fits.map((p) => p.patch)), { env });
  try { writeJsonAtomic(copyNote(c.path), { ...readJson(copyNote(c.path), {}), restored: Date.now() }); } catch { /* it is in the project; only the mark is missing */ }
  return { project: c.project, chat: c.chat, files: c.parts.map(({ path, state }) => ({ path, state })) };
}

export const copyPath = (cfg, name) => read(cfg, name)?.path ?? null;
