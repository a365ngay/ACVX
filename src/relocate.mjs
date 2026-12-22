/*
 * The folder of a project is somewhere else now: you moved or renamed it, or brought it from another computer.
 * Everything ACVX keeps by that folder's path follows: its chats, its name, order, accounts and check command, its
 * undo points, its lessons, and the history Claude Code keeps in a folder named after the path. ACVX moves none of
 * the project's own files, and what was said in a chat stays as it was said: a path in it is looked for in the new
 * place when you open it (pathNow), and the agent is told once (buildPrompt).
 *
 * Codex, Gemini and the search index have the old path inside their files. Those are not rewritten: projects.json
 * remembers the move, and what was recorded in the old folder before it is listed under the new one (applyMoves).
 */
import { existsSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

import { listChats, loadChat, saveChat } from './chats.mjs';
import { repoFor, whileUnused } from './checkpoint.mjs';
import { ensureDir, readJson, writeJsonAtomic } from './fsx.mjs';
import { applyMoves, geminiFiles } from './history/indexer.mjs';
import { learningRequest, root as learningRoot } from './learning/client.mjs';
import { claudeDirName, claudePlace, cleanRoot, movesOf, remapPath, within } from './path-map.mjs';
import { listProjects, moveProjectPaths, normCwd } from './projects.mjs';
import { indexPath, openHubIndex } from './sessions.mjs';
import { moveExperience } from './team-experience.mjs';
import { claudeDirCwds } from './transfer.mjs';
import { copiesDir, git } from './worktree.mjs';

/** Windows refuses to rename a folder while something reads a file in it (antivirus, the search service): it is asked again for some seconds. */
async function rename(a, b) {
  for (let left = 16; ; left -= 1) {
    try { renameSync(a, b); return; } catch (e) { if (!left || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e; }
    await new Promise((r) => { setTimeout(r, 250); });
  }
}

/** Moves a folder; where there is one already, what it does not have goes into it. The rest stays. `done`: each step. */
async function moveInto(from, to, done) {
  const move = async (a, b) => { await rename(a, b); done.push([a, b]); };
  if (!existsSync(to)) { ensureDir(dirname(to)); await move(from, to); return; }
  for (const e of readdirSync(from, { withFileTypes: true })) {
    const [a, b] = [join(from, e.name), join(to, e.name)];
    if (e.isDirectory() && existsSync(b)) await moveInto(a, b, done); else if (!existsSync(b)) await move(a, b);
  }
  try { rmdirSync(from); } catch { /* something of the same name is in both */ }
}

/** Claude Code's folders for `from` and what is below it: [[old name, new name]]. */
function claudeDirs(cfg, moves, pair) {
  const head = claudeDirName(pair.from).toLowerCase();
  const root = join(cfg.hub, 'claude', 'projects');
  const cwds = claudeDirCwds(root, (name) => name.toLowerCase().startsWith(head));
  const names = existsSync(root) ? readdirSync(root).filter((n) => n.toLowerCase().startsWith(head)) : [];
  return names.map((name) => {
    const was = cwds[name] ? claudePlace(moves, name, cwds[name]) : name.toLowerCase() === head ? pair.from : null; // a folder with only its memory
    return was && within(was, pair.from) ? [name, claudeDirName(remapPath(was, [pair]))] : null;
  }).filter((x) => x && x[0] !== x[1]);
}

/** Projects whose folders went the same way: gone where they were, and there under the new root. [{ cwd, to, name }] */
export function movedAlong(cfg, from, to) {
  const [a, b] = [from, to].map((p) => cleanRoot(p).split(/[\\/]/));
  const same = (x, y) => x !== undefined && y !== undefined && x.toLowerCase() === y.toLowerCase();
  while (a.length > 1 && b.length > 1 && same(a.at(-1), b.at(-1))) { a.pop(); b.pop(); }
  const pair = { from: a.join(from.includes('\\') ? '\\' : '/'), to: b.join(to.includes('\\') ? '\\' : '/') };
  if (!pair.from || !pair.to || normCwd(pair.from) === normCwd(from)) return [];
  return listProjects(cfg, { includeHidden: true })
    .filter((p) => within(p.cwd, pair.from) && !existsSync(p.cwd))
    .map((p) => ({ cwd: p.cwd, to: remapPath(p.cwd, [pair]), name: p.name ?? p.autoName ?? null }))
    .filter((p) => p.to !== p.cwd && existsSync(p.to));
}

let last = Promise.resolve();
/** `busy(key)`: something runs in that folder. Returns { key, cwd, chats, others }. One at a time. */
export function relocateProject(...args) {
  const next = last.then(() => relocate(...args));
  last = next.catch(() => {});
  return next;
}

async function relocate(cfg, from, to, { busy = () => false, env = process.env, now = new Date() } = {}) {
  const pair = { from: cleanRoot(from), to: cleanRoot(to) };
  if (!pair.from || !pair.to) throw new Error('Thiếu thư mục');
  let st;
  try { st = statSync(pair.to); } catch { throw new Error(`Không tìm thấy thư mục ${pair.to}`); }
  if (!st.isDirectory()) throw new Error(`${pair.to} không phải thư mục`);
  if (normCwd(pair.from) === normCwd(pair.to)) throw new Error('Dự án đã ở thư mục này');
  let mine; let folders;
  const refuseBusy = () => {
    mine = listChats(cfg).filter((c) => within(c.cwd, pair.from));
    folders = [...new Set([pair.from, ...mine.map((c) => c.cwd)])];
    // a turn of this ACVX, or of another one (the terminal's) on the same data
    if ([...folders, pair.to].some((f) => busy(normCwd(f))) || mine.some((c) => c.turnAt && now - c.turnAt < 30 * 60_000)) throw Object.assign(new Error('Có lượt đang chạy trong thư mục này. Chờ xong rồi đổi.'), { busy: true });
  };
  refuseBusy();

  // first what may be refused (a program holds a file open): until it is done nothing else has changed
  const dirs = claudeDirs(cfg, movesOf(cfg.hub), pair);
  const root = join(cfg.hub, 'claude', 'projects');
  const done = [];
  try {
    for (const [a, b] of dirs) await moveInto(join(root, a), join(root, b), done);
    refuseBusy(); // one may have started meanwhile
  } catch (e) {
    for (const [a, b] of done.reverse()) try { ensureDir(dirname(a)); await rename(b, a); } catch { /* Claude Code finds it by the session's id */ }
    if (e.busy) throw e;
    throw new Error(`Không chuyển được lịch sử Claude Code của dự án (${e.code ?? e.message}). Đóng Claude Code đang mở ở thư mục này rồi thử lại.`);
  }
  const at = now.toISOString();
  const move = { ...pair, at, ...(dirs.length ? { dirs } : {}) };
  moveProjectPaths(cfg, move);
  for (const { id } of mine) {
    const chat = loadChat(cfg, id);
    const { updatedAt } = chat;
    const was = chat.cwd;
    chat.cwd = remapPath(was, [pair]);
    chat.moved = [...(chat.moved ?? []), { from: was, to: chat.cwd, at }];
    // each agent that knows the old folder is told once, with your next message (buildPrompt)
    for (const v of Object.values(chat.vendors ?? {})) if (v?.id) { v.from ??= was; if (normCwd(v.from) === normCwd(chat.cwd)) delete v.from; }
    if (chat.imported?.file) for (const [a, b] of dirs) chat.imported.file = chat.imported.file.replace(`${join('projects', a)}`, `${join('projects', b)}`);
    saveChat(cfg, chat);
    writeJsonAtomic(join(cfg.hub, 'chats', `${id}.json`), { ...chat, updatedAt }); // it is no newer for this
  }

  // the rest can be missed without losing the project: each for itself
  const each = async (list, job) => { for (const x of list) try { await job(x); } catch { /* it stays under the old path */ } };
  await each([move], () => {
    if (!existsSync(indexPath(cfg))) return;
    const db = openHubIndex(cfg); // held by a reader for long: the next round of the indexer does it
    try { applyMoves(db, movesOf(cfg.hub)); } finally { db.close(); }
  });
  let undo = true;
  await each(folders, async (f) => {
    const [a, b] = [repoFor(cfg, f), repoFor(cfg, remapPath(f, [pair]))];
    if (!existsSync(a)) return;
    if (existsSync(b)) { undo = false; return; } // the new folder has its own: one store cannot take in another
    await whileUnused(a, async () => { renameSync(a, b); writeFileSync(join(b, 'acvx-folder'), resolve(remapPath(f, [pair]))); });
  });
  await each(folders, (f) => moveExperience(cfg, f, remapPath(f, [pair])));
  await each(existsSync(join(learningRoot(cfg), 'memory.sqlite')) ? [folders] : [], (list) => learningRequest(cfg, 'move', { pairs: list.map((f) => ({ from: f, to: remapPath(f, [pair]) })) }));
  // Gemini finds a folder's sessions by the path in this file
  await each([...new Set(geminiFiles(cfg.hub).map((f) => join(dirname(dirname(f)), '.project_root')))], (f) => {
    const was = readFileSync(f, 'utf8').trim();
    if (within(was, pair.from)) writeFileSync(f, remapPath(was, [pair]));
  });
  // copies a team left: each knows its project, and the project's git knows them
  const copies = copiesDir(cfg);
  await each(existsSync(copies) ? readdirSync(copies).filter((n) => n.endsWith('.json')) : [], async (n) => {
    const note = readJson(join(copies, n), null);
    if (!within(note?.cwd, pair.from)) return;
    const cwd = remapPath(note.cwd, [pair]);
    writeJsonAtomic(join(copies, n), { ...note, cwd });
    await git(cwd, ['worktree', 'repair', join(copies, basename(n, '.json'))], { env });
  });
  return { key: normCwd(pair.to), cwd: pair.to, chats: mine.length, undo, others: movedAlong(cfg, pair.from, pair.to) };
}
