/*
 * The folder of a project is somewhere else now: you moved or renamed it, or brought it from another computer.
 * Everything ACVX keeps by that folder's path follows: its chats, its name, order, accounts and check command, its
 * undo points, its lessons, and the history Claude Code keeps in a folder named after the path. ACVX moves none of
 * the project's own files, and what was said in a chat stays as it was said: a path in it is looked for in the new
 * place when you open it (pathNow), and the agent is told once (buildPrompt).
 *
 * Codex, Gemini and the search index have the old path inside their files. Those are not rewritten: projects.json
 * remembers the move, and what was recorded in the old folder before it is listed under the new one (applyMoves).
 *
 * It is done whole or not at all, also when ACVX ends or the disk fills up in the middle. <hub>/moving.json says what
 * is to be done, before any of it is:
 *   trying  folders get their new names (Claude Code's history, the undo stores). A program that holds one of them open
 *           refuses that. Then, or when it was cut off here, they get their old names back and nothing has changed.
 *           Only when an ACVX that knows no journal has moved the project meanwhile (movedMeanwhile) is it finished instead.
 *   going   the project is at its new place. What is left is written, and written again after a cut-off, until it is all
 *           there; each part can be done twice.
 * Nothing is ever put over what is in the new place already: what is in both stays where it is, and you are told.
 */
import { cpSync, existsSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';

import { chatPaths, isUnsaved, listChats, loadChat } from './chats.mjs';
import { repoFor, whileUnused } from './checkpoint.mjs';
import { copyOf, ensureDir, readJson, readJsonOr, writeFileAtomic, writeJsonAtomic } from './fsx.mjs';
import { applyMoves, geminiFiles } from './history/indexer.mjs';
import { learningRequest, root as learningRoot } from './learning/client.mjs';
import { claudeDirName, claudePlace, cleanRoot, movesOf, movingFile, remapPath, winLike, within } from './path-map.mjs';
import { listProjects, moveProjectPaths, normCwd, readMeta } from './projects.mjs';
import { indexPath, openHubIndex } from './sessions.mjs';
import { isBusy } from './store-lock.mjs';
import { aloneWithHistory, importsLeft } from './take-in.mjs';
import { experienceFile, moveExperience, newestExperience } from './team-experience.mjs';
import { claudeShare } from './transfer.mjs';
import { copiesDir, git } from './worktree.mjs';

const TRIES = 5; // what the project can do without is given up after so many times
const HELD = ['EPERM', 'EBUSY', 'EACCES'];
const NO_ROOM = ['ENOSPC', 'EDQUOT', 'EROFS', 'EIO']; // not of that part: it will do once the disk takes writes again

/** Windows refuses to rename a folder while something reads a file in it (antivirus, the search service): it is asked again for some seconds. */
async function rename(a, b) {
  for (let left = 16; ; left -= 1) {
    try { renameSync(a, b); return; } catch (e) { if (!left || !HELD.includes(e.code)) throw e; }
    await new Promise((r) => { setTimeout(r, 250); });
  }
}

const quiet = (job, other = null) => { try { return job() ?? other; } catch { return other; } };
const isDir = (p) => Boolean(statSync(p, { throwIfNoEntry: false })?.isDirectory());
/** Which file or folder it is, whatever its name: tells one that got its new name from one that somebody made there. */
const idOf = (p) => { const s = statSync(p, { bigint: true, throwIfNoEntry: false }); return s ? `${s.dev}:${s.ino}` : null; };

/** The renames that bring `a` to `b`: all of it, or, where there is one already, what that one does not have. `kept`: what is in both. */
function renamesInto(a, b, out, kept) {
  if (!existsSync(b)) { out.push([a, b]); return; }
  if (!isDir(a) || !isDir(b)) { kept.push(a); return; }
  for (const n of readdirSync(a)) renamesInto(join(a, n), join(b, n), out, kept);
}

/**
 * What Claude Code keeps for `from` and what is below it. Two folders can have one name there ('my app' and 'my-app'):
 * then only the sessions of this one go, and its notes, which nobody can tell apart, are in both.
 */
function claudePlan(cfg, pair) {
  const root = join(cfg.hub, 'claude', 'projects');
  const moves = movesOf(cfg.hub);
  const fold = (name) => (winLike(pair.from) ? name.toLowerCase() : name); // elsewhere 'App' and 'app' may be two projects
  const head = fold(claudeDirName(pair.from));
  const plan = { dirs: [], renames: [], copies: [], kept: [] };
  for (const name of existsSync(root) ? readdirSync(root).filter((n) => fold(n).startsWith(head) && isDir(join(root, n))) : []) {
    const dir = join(root, name);
    const place = (cwd) => claudePlace(moves, name, cwd);
    const share = claudeShare(dir, (cwd) => within(place(cwd), pair.from));
    // a folder with only its memory says nothing: its name is all there is to go by
    const was = share.cwd ? place(share.cwd) : !share.others && fold(name) === head ? pair.from : null;
    const to = was && claudeDirName(remapPath(was, [pair]));
    if (!was || to === name) continue;
    plan.dirs.push([name, to]);
    if (existsSync(join(root, to)) && !isDir(join(root, to))) throw Object.assign(new Error('ENOTDIR'), { code: 'ENOTDIR' });
    if (!share.others) renamesInto(dir, join(root, to), plan.renames, plan.kept);
    else {
      for (const id of share.ids) for (const n of [`${id}.jsonl`, id]) if (existsSync(join(dir, n))) renamesInto(join(dir, n), join(root, to, n), plan.renames, plan.kept);
      const notes = [dir, join(root, to)].map((d) => join(d, 'memory'));
      if (isDir(notes[0])) (existsSync(notes[1]) ? plan.kept : plan.copies).push(notes);
    }
  }
  return plan;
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

const atWork = (c, now) => Boolean(c.turnAt && now - c.turnAt < 30 * 60_000);
const saveJournal = (cfg, j) => writeJsonAtomic(movingFile(cfg.hub), j, { copy: true });
const noJournal = (cfg) => { for (const f of [copyOf(movingFile(cfg.hub)), movingFile(cfg.hub)]) rmSync(f, { force: true }); };

/** Runs `job` as the only one in all these undo stores; in one order, so that two who want the same ones never wait for each other. */
const inStores = (list, job) => (list.length ? whileUnused(list[0], () => inStores(list.slice(1), job), null, 'move', 5000) : job());
const storeLocks = (cfg, j) => [...new Set(j.stores.filter((s) => !s.none).flatMap((s) => [s.a, s.b]))].sort().map((n) => join(cfg.hub, 'checkpoints', n));

/* ---------------- trying ---------------- */

/** Gives the folders their new names. `at(label)`: the tests end ACVX there. */
async function carry(cfg, j, at) {
  for (const { a, b, what } of j.renames) {
    const [from, to] = [a, b].map((p) => join(cfg.hub, p));
    try {
      at(`${what} <`);
      if (existsSync(to)) throw Object.assign(new Error('đã có ở chỗ mới'), { code: 'EEXIST' }); // made meanwhile: it is not this project's
      ensureDir(dirname(to));
      await rename(from, to);
      at(`${what} >`);
    } catch (e) { throw Object.assign(e, { what }); }
  }
}

/** And back. What somebody made under the old name meanwhile stays; what was moved goes in beside it. */
async function putBack(cfg, j) {
  for (const { a, b, id } of [...j.renames].reverse()) {
    const [was, now] = [a, b].map((p) => join(cfg.hub, p));
    if (idOf(now) !== id) continue; // it never got there; one that is there is somebody else's
    const back = [];
    renamesInto(now, was, back, []);
    for (const [x, y] of back) { ensureDir(dirname(y)); await rename(x, y); }
    dropEmpty(now);
  }
  for (const [, to] of j.dirs) dropEmpty(join(cfg.hub, 'claude', 'projects', to));
  noJournal(cfg);
}

/**
 * ACVX 2.0 knows no journal. Opened in between, it may have moved the project to the same place by itself, because you
 * asked it to: then the project is there, and what went back now would be missing in it. Returns when that was, or null.
 * The moves since the journal tell where the project is by now: those written behind the ones there were then, whatever
 * their time says, for the clocks of two programs can differ. A journal of 2.1.2 or before does not say how many there
 * were: there it goes by the time, and by the chats. None is changed here before all have their new names, so one that
 * is at the new place was moved by another.
 */
function movedMeanwhile(cfg, j) {
  const same = (a, b) => normCwd(a) === normCwd(b);
  const moves = movesOf(cfg.hub);
  const last = moves.filter((m) => same(m.from, j.from) && same(m.to, j.to)).at(-1);
  if (!last) return null;
  const since = Number.isInteger(j.moves) ? moves.slice(j.moves) : moves.filter((m) => m.at > j.at);
  const place = since.reduce((p, m) => remapPath(p, [m]), j.from);
  const there = (id) => { const cwd = quiet(() => loadChat(cfg, id).cwd); return within(cwd, j.to) && !within(cwd, j.from); };
  return same(place, j.to) || j.chats.some(there) ? last.at : null;
}
/** What that one did not take along gets its new name too. What is at the old place under another number is a later project's. */
async function bringAfter(cfg, j) {
  for (const { a, b, id } of j.renames) {
    const [was, now] = [a, b].map((p) => join(cfg.hub, p));
    if (idOf(was) !== id) continue;
    if (existsSync(now)) { // made there meanwhile: both stay, and the report says so
      const store = j.stores.find((s) => s.b === basename(b));
      if (store) store.kept = true; else j.kept += 1;
      continue;
    }
    ensureDir(dirname(now));
    await rename(was, now);
  }
}

/** Removes folders with nothing in them. */
function dropEmpty(dir) {
  if (!isDir(dir)) return;
  for (const n of readdirSync(dir)) if (isDir(join(dir, n))) dropEmpty(join(dir, n));
  try { rmdirSync(dir); } catch { /* something is in it */ }
}

/* ---------------- going ---------------- */

/**
 * Later than all the lessons and notes the project has: those go along, and what is newer belongs to another project,
 * which uses the old folder since. Not simply when it moved: a clock that was set back after they were written would
 * leave them behind, and nobody would be told.
 */
const afterAll = async (cfg, j) => Math.max(Date.parse(j.at), await afterThose(cfg, j));
/** The same by what is there alone. */
async function afterThose(cfg, j) {
  const noted = j.learning ? await learningRequest(cfg, 'newest', { scopes: j.folders.map(([f]) => f) }).catch(() => null) : null; // cannot be read now: its part says so
  return 1 + Math.max(noted?.at ?? 0, ...j.folders.map(([f]) => newestExperience(cfg, f)));
}
const until = (j) => j.until ?? Date.parse(j.at); // one that ACVX 2.1.0 began has only `at`

/** One chat: where it works now, and that it worked elsewhere before. Written once, and it is no newer for this. */
function moveChat(cfg, id, j) {
  const { meta } = chatPaths(cfg, id);
  if (!existsSync(meta)) return; // deleted meanwhile
  const chat = loadChat(cfg, id);
  if (chat.moved?.some((m) => m.at === j.at) || !within(chat.cwd, j.from)) return;
  if (atWork(chat, Date.now())) throw new Error('đang chạy một lượt');
  const was = chat.cwd;
  chat.cwd = remapPath(was, [j]);
  chat.moved = [...(chat.moved ?? []), { from: was, to: chat.cwd, at: j.at }];
  // each agent that knows the old folder is told once, with your next message (buildPrompt)
  for (const v of Object.values(chat.vendors ?? {})) if (v?.id) { v.from ??= was; if (normCwd(v.from) === normCwd(chat.cwd)) delete v.from; }
  if (chat.imported?.file) for (const [a, b] of j.dirs) chat.imported.file = chat.imported.file.replace(join('projects', a), join('projects', b));
  writeJsonAtomic(meta, chat, { copy: true });
}

/**
 * The parts, in this order. `keep`: the project is not at its new place without it, so it is tried until it is done.
 * Each may have been done before. It throws when it could not be done.
 */
const PARTS = {
  settings: { keep: true, name: 'cài đặt dự án', run: (cfg, j) => { if (!movesOf(cfg.hub).some((m) => m.at === j.at)) moveProjectPaths(cfg, { from: j.from, to: j.to, at: j.at, ...(j.dirs.length ? { dirs: j.dirs } : {}) }); } },
  chats: {
    keep: true, name: 'chat',
    run: (cfg, j, { at }) => {
      let bad = null;
      for (const id of j.chats) try { at('chat <'); moveChat(cfg, id, j); at('chat >'); } catch (e) { bad ??= e; }
      if (bad) throw bad;
    },
  },
  undo: {
    name: 'mốc hoàn tác',
    run: (cfg, j) => { for (const s of j.stores) { const dir = join(cfg.hub, 'checkpoints', s.b); if (!s.kept && existsSync(dir)) writeFileSync(join(dir, 'acvx-folder'), resolve(s.to)); } },
  },
  claude: {
    name: 'ghi nhớ của Claude Code',
    run: (cfg, j) => {
      for (const [a, b] of j.copies.map((x) => x.map((p) => join(cfg.hub, p)))) {
        if (existsSync(b) || !existsSync(a)) continue;
        const half = `${b}.acm-tmp`;
        rmSync(half, { recursive: true, force: true });
        cpSync(a, half, { recursive: true });
        renameSync(half, b);
      }
      for (const [name] of j.dirs) dropEmpty(join(cfg.hub, 'claude', 'projects', name));
    },
  },
  lessons: { name: 'kinh nghiệm của nhóm', run: (cfg, j) => { for (const [f, t] of j.folders) moveExperience(cfg, f, t, until(j)); } },
  learning: {
    name: 'ghi nhớ của dự án',
    run: async (cfg, j) => {
      if (!existsSync(join(learningRoot(cfg), 'memory.sqlite'))) return;
      const r = await learningRequest(cfg, 'move', { pairs: j.folders.map(([from, to]) => ({ from, to })), before: until(j) });
      if (r?.error) throw new Error(r.error);
    },
  },
  gemini: { // Gemini finds a folder's sessions by the path in this file
    name: 'lịch sử Gemini',
    run: (cfg, j) => {
      for (const { file, was } of j.gemini) if (existsSync(file) && readFileSync(file, 'utf8').trim() === was) writeFileAtomic(file, remapPath(was, [j]));
    },
  },
  team: { // copies a team left: each knows its project, and the project's git knows them
    name: 'bản sao của nhóm',
    run: async (cfg, j, { env }) => {
      let bad = null;
      for (const { name, was } of j.notes) try {
        const file = join(copiesDir(cfg), name);
        const note = readJson(file, null);
        const cwd = remapPath(was, [j]);
        if (note?.cwd === was) writeJsonAtomic(file, { ...note, cwd });
        if (note) await git(cwd, ['worktree', 'repair', join(copiesDir(cfg), basename(name, '.json'))], { env });
      } catch (e) { bad ??= e; }
      if (bad) throw bad;
    },
  },
};

/** Codex's sessions and the search follow by what projects.json says. Made anew from it whenever that is needed, so it never holds the move up. */
function follow(cfg) {
  if (!existsSync(indexPath(cfg))) return true;
  try {
    const db = openHubIndex(cfg); // held by a reader for long: the next round of the indexer does it
    try { applyMoves(db, movesOf(cfg.hub)); } finally { db.close(); }
    return true;
  } catch { return false; }
}

/** Writes what is left. The report: what became of each part. */
async function go(cfg, j, { env, at }) {
  j.tries = (j.tries ?? 0) + 1;
  const left = [];
  for (const [part, { run, name, keep }] of Object.entries(PARTS)) {
    try { at(`${part} <`); await run(cfg, j, { env, at }); at(`${part} >`); } catch (e) { left.push({ part, name, error: e.code ?? e.message, ...(keep ? { keep } : {}) }); }
  }
  let on = left.some((l) => l.keep || NO_ROOM.includes(l.error)) || (left.length > 0 && j.tries < TRIES);
  if (on) try { saveJournal(cfg, { ...j, left }); } catch { /* the one before says the same */ }
  const indexed = follow(cfg);
  if (!on) try { at('end <'); noJournal(cfg); at('end >'); } catch (e) { on = true; left.push({ part: 'end', name: 'nhật ký', error: e.code ?? e.message }); }
  const bad = (part) => left.some((l) => l.part === part);
  const state = (part, some, kept = false) => (bad(part) ? 'left' : kept ? 'kept' : some ? 'moved' : 'none');
  const stores = j.stores.filter((s) => !s.none);
  const parts = {
    chats: state('chats', j.chats.length), claude: state('claude', j.dirs.length, j.kept > 0), codex: indexed ? 'moved' : 'later', gemini: state('gemini', j.gemini.length),
    undo: state('undo', stores.length, stores.some((s) => s.kept)), lessons: state('lessons', j.lessons), memory: state('learning', j.learning), team: state('team', j.notes.length), index: indexed ? 'moved' : 'later',
  };
  return {
    key: normCwd(j.to), cwd: j.to, from: j.from,
    chats: j.chats.filter((id) => { try { return loadChat(cfg, id).moved?.some((m) => m.at === j.at); } catch { return false; } }).length,
    // one answer, read off the parts: the undo points are at the new folder only when that part is done and none stayed behind
    undo: parts.undo === 'moved' || parts.undo === 'none',
    // 'done'; 'pending': ACVX goes on by itself with what is left; 'failed': it has given that up, and it stays at the old place
    state: !left.length ? 'done' : on ? 'pending' : 'failed',
    parts,
    ...(left.length ? { left, goesOn: on } : {}),
    others: movedAlong(cfg, j.from, j.to),
  };
}

/** What a folder change that was cut off still has to do, or to put back. */
async function finish(cfg, { env, at }) {
  if (!existsSync(movingFile(cfg.hub))) return null;
  const j = readJsonOr(movingFile(cfg.hub), null);
  if (!j?.at) throw new Error(`Không đọc được phần đổi thư mục đang dở (${movingFile(cfg.hub)}). ACVX chưa đổi gì thêm.`);
  if (j.state === 'going') return go(cfg, j, { env, at });
  const since = movedMeanwhile(cfg, j);
  await inStores(storeLocks(cfg, j), () => (since ? bringAfter(cfg, j) : putBack(cfg, j)));
  if (!since) return null;
  // That move is this one now; each part looks what is done already. What there was when this one began goes along, by
  // the time of the newest of it: the clocks of the two can differ, and what is newer may be of who uses the old folder now
  const going = { ...j, state: 'going', at: since, until: Math.max(Date.parse(since), j.those ?? 0) };
  saveJournal(cfg, going);
  return go(cfg, going, { env, at });
}

/** When it moved: later than the moves of the same folders before, whatever the clock says, and no other move has the same. */
function momentOf(cfg, pair, now) {
  const moves = movesOf(cfg.hub);
  const near = moves.filter((m) => [m.from, m.to].some((a) => [pair.from, pair.to].some((b) => within(a, b) || within(b, a))));
  let ms = Math.max(now.getTime(), ...near.map((m) => (Date.parse(m.at) || 0) + 1));
  while (moves.some((m) => m.at === new Date(ms).toISOString())) ms += 1;
  return new Date(ms).toISOString();
}

/* ---------------- the whole of it ---------------- */

const sayLeft = (r) => `Lần đổi thư mục trước, từ ${r.from} sang ${r.cwd}, chưa xong: ${r.left[0].name} (${r.left[0].error}). ACVX sẽ làm tiếp khi bạn thử lại hoặc mở lại ACVX.`;

let last = Promise.resolve();
const inTurn = (job) => { const next = last.then(job); last = next.catch(() => {}); return next; };

/** ACVX was ended, or could not write, while a folder change was going on: goes on with it. The report of it; null when there was none or it was put back. */
export const recoverMove = (cfg, { env = process.env, at = () => {} } = {}) => inTurn(async () => (existsSync(movingFile(cfg.hub)) ? aloneWithHistory(cfg, () => finish(cfg, { env, at })) : null));

/**
 * `busy(key)`: something runs in that folder. One at a time, over all ACVX on this data. Returns { key, cwd, chats, undo, parts, others }, and `left`
 * when a part could not be written yet: ACVX goes on with that by itself.
 */
export const relocateProject = (cfg, from, to, options = {}) => inTurn(() => aloneWithHistory(cfg, () => relocate(cfg, from, to, options)));

async function relocate(cfg, from, to, { busy = () => false, env = process.env, now = new Date(), at = () => {} } = {}) {
  const pair = { from: cleanRoot(from), to: cleanRoot(to) };
  if (!pair.from || !pair.to) throw new Error('Thiếu thư mục');
  let st;
  try { st = statSync(pair.to); } catch { throw new Error(`Không tìm thấy thư mục ${pair.to}`); }
  if (!st.isDirectory()) throw new Error(`${pair.to} không phải thư mục`);
  if (normCwd(pair.from) === normCwd(pair.to)) throw new Error('Dự án đã ở thư mục này');
  if (importsLeft(cfg)) throw new Error('Lần nhập dữ liệu trước chưa xong. Mở lại ACVX hoặc nhập lại gói đó, xong rồi hãy đổi thư mục.');
  const before = await finish(cfg, { env, at });
  if (before?.goesOn && before.left.some((l) => l.keep)) throw new Error(sayLeft(before));
  if (before && normCwd(before.from) === normCwd(pair.from) && before.key === normCwd(pair.to)) return before; // you asked for this one again
  if (before?.goesOn) throw new Error(sayLeft(before));

  const mine = () => listChats(cfg).filter((c) => within(c.cwd, pair.from));
  const refuseBusy = (chats) => {
    // a turn of this ACVX, or of another one (the terminal's) on the same data
    if ([pair.from, pair.to, ...chats.map((c) => c.cwd)].some((f) => busy(normCwd(f))) || chats.some((c) => atWork(c, Date.now()))) throw Object.assign(new Error('Có lượt đang chạy trong thư mục này. Chờ xong rồi đổi.'), { busy: true });
    if (chats.some((c) => isUnsaved(cfg, c.id))) throw new Error('Còn chat của dự án chưa ghi được xuống đĩa. Kiểm tra dung lượng ổ đĩa rồi thử lại.');
  };
  const chats = mine();
  refuseBusy(chats);

  // all that will be done, before any of it is
  const rel = (p) => relative(cfg.hub, p);
  const known = readMeta(cfg).groups[normCwd(pair.from)];
  const just = movesOf(cfg.hub).at(-1);
  if (!chats.length && !known && just && normCwd(just.from) === normCwd(pair.from) && normCwd(just.to) === normCwd(pair.to)) throw new Error('Dự án vừa được chuyển sang thư mục này rồi');
  const claudeError = (e) => new Error(`Không chuyển được lịch sử Claude Code của dự án (${e.code ?? e.message}). Đóng Claude Code đang mở ở thư mục này rồi thử lại.`);
  let claude;
  try { claude = claudePlan(cfg, pair); } catch (e) { throw claudeError(e); }
  // the new folder is in the old one, or the other way round, and both have something: whose is whose cannot be told once it is moved
  const folders = [...new Map([pair.from, ...chats.map((c) => c.cwd)].map((f) => [normCwd(f), f])).values()].map((f) => [f, remapPath(f, [pair])]);
  const nested = folders.some(([, t]) => folders.some(([f]) => normCwd(f) === normCwd(t))) || claude.dirs.some(([, t]) => claude.dirs.some(([n]) => (winLike(pair.from) ? n.toLowerCase() === t.toLowerCase() : n === t)));
  if (nested) throw new Error('Thư mục cũ và thư mục mới nằm trong nhau, và cả hai đều đã có chat hoặc lịch sử, nên ACVX không tách được của bên nào. Chưa có gì thay đổi.');
  const stores = folders.map(([f, t]) => {
    const [a, b] = [repoFor(cfg, f), repoFor(cfg, t)];
    // the new folder has its own: one store cannot take in another, and both stay
    return { from: f, to: t, a: basename(a), b: basename(b), ...(!existsSync(a) ? { none: true } : a !== b && existsSync(b) ? { kept: true } : {}) };
  });
  const copies = copiesDir(cfg);
  const j = {
    v: 1, state: 'trying', ...pair, at: momentOf(cfg, pair, now), moves: movesOf(cfg.hub).length,
    chats: chats.map((c) => c.id), folders, dirs: claude.dirs, kept: claude.kept.length,
    renames: [
      ...claude.renames.map(([a, b]) => ({ a: rel(a), b: rel(b), id: idOf(a), what: 'claude' })),
      ...stores.filter((s) => !s.none && !s.kept && s.a !== s.b).map((s) => ({ a: join('checkpoints', s.a), b: join('checkpoints', s.b), id: idOf(join(cfg.hub, 'checkpoints', s.a)), what: 'undo' })),
    ],
    copies: claude.copies.map((x) => x.map(rel)), stores,
    gemini: [...new Set(geminiFiles(cfg.hub).map((f) => join(dirname(dirname(f)), '.project_root')))].map((file) => ({ file, was: quiet(() => readFileSync(file, 'utf8').trim()) })).filter((g) => within(g.was, pair.from)),
    notes: quiet(() => readdirSync(copies).filter((n) => n.endsWith('.json')), []).map((name) => ({ name, was: quiet(() => readJson(join(copies, name), null)?.cwd) })).filter((n) => within(n.was, pair.from)),
    lessons: folders.some(([f]) => existsSync(experienceFile(cfg, f))), learning: existsSync(join(learningRoot(cfg), 'memory.sqlite')),
  };
  j.those = await afterThose(cfg, j);
  let going = null;
  try {
    return await inStores(storeLocks(cfg, j), async () => {
      try {
        at('journal <');
        saveJournal(cfg, j);
        at('journal >');
        await carry(cfg, j, at);
        const last = await afterAll(cfg, j);
        const all = mine();
        refuseBusy(all); // one may have started meanwhile
        going = { ...j, state: 'going', until: last, chats: all.map((c) => c.id) };
        at('going <');
        saveJournal(cfg, going);
      } catch (e) {
        going = null;
        try { await putBack(cfg, j); } catch { /* at the next start, or when you try again */ }
        throw e;
      }
      at('going >');
      return go(cfg, going, { env, at });
    });
  } catch (e) {
    if (going) throw new Error(`Dự án đã ở thư mục mới nhưng chưa chuyển xong (${e.code ?? e.message}). ACVX sẽ làm tiếp khi bạn thử lại hoặc mở lại ACVX.`);
    if (e.busy) throw e;
    if (e.what === 'claude') throw claudeError(e);
    if (e.what === 'undo' || isBusy(e)) throw new Error(`Không chuyển được mốc hoàn tác của dự án (${e.code ?? e.message}). Chưa có gì thay đổi. Chờ một lát rồi thử lại.`);
    throw e.code ? new Error(`Chưa đổi được thư mục: không ghi được vào thư mục dữ liệu của ACVX (${e.code}). Chưa có gì thay đổi.`) : e;
  }
}
