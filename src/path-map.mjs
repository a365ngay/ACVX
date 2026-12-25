/*
 * Paths that moved: to another computer (transfer.mjs) or to another place on this one (relocate.mjs).
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { readJsonOr } from './fsx.mjs';

export const winLike = (p) => /^[a-z]:([\\/]|$)/i.test(p) || p.startsWith('\\\\');

export function cleanRoot(p) {
  let s = String(p ?? '').trim().replace(/^"(.*)"$/, '$1');
  if (!s) return '';
  if (winLike(s)) s = s.replace(/\//g, '\\').replace(/\\+$/, '');
  else s = s.replace(/\/+$/, '');
  return s;
}

/** [{from, to}] usable for remapping: trimmed, no-op pairs dropped, longest `from` first. */
export function normalizeMap(map) {
  const out = [];
  for (const m of Array.isArray(map) ? map : []) {
    const from = cleanRoot(m?.from);
    const to = cleanRoot(m?.to);
    if (!from || !to) continue;
    if (winLike(from) && winLike(to) ? from.toLowerCase() === to.toLowerCase() : from === to) continue;
    out.push({ from, to });
  }
  return out.sort((a, b) => b.from.length - a.from.length);
}

/** Move a path from one root to another (case-insensitive on Windows, whole folder names only). */
export function remapPath(p, map) {
  if (!p || typeof p !== 'string' || !map.length) return p;
  for (const { from, to } of map) {
    const win = winLike(from);
    const a = win ? p.replace(/\//g, '\\') : p;
    const head = a.slice(0, from.length);
    if (!(win ? head.toLowerCase() === from.toLowerCase() : head === from)) continue;
    if (a.length > from.length && !/[\\/]/.test(a[from.length])) continue;
    const rest = a.slice(from.length);
    return to + (winLike(to) ? rest.replace(/\//g, '\\') : rest.replace(/\\/g, '/'));
  }
  return p;
}

const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const jsonInner = (s) => JSON.stringify(s).slice(1, -1);

/**
 * Remap paths written inside JSON text (transcripts): one pass, so chained maps (A->B, B->C) never
 * apply twice. Matches the JSON-escaped form (D:\\Code) and the slash form (D:/Code). From Windows to a Mac or
 * Linux the rest of the path gets its slashes too: '/Code\shop' is one odd name there, not a folder in /Code.
 */
export function textRemapper(map) {
  if (!map.length) return null;
  const variants = [];
  for (const m of map) {
    const win = winLike(m.from);
    variants.push({ text: jsonInner(m.from), out: jsonInner(m.to), win });
    if (win) variants.push({ text: m.from.replace(/\\/g, '/'), out: m.to.replace(/\\/g, '/'), win });
  }
  variants.sort((a, b) => b.text.length - a.text.length);
  const rest = variants.some((v) => v.win && !winLike(v.out)) ? '((?:\\\\{2}(?!\\\\)(?:(?![a-z]:)[^\\\\"/:*?<>|\\r\\n])*)*)' : '()'; // up to the next path
  const re = new RegExp(`(${variants.map((v) => reEscape(v.text)).join('|')})(?![\\p{L}\\p{N}_.-])${rest}`, 'giu');
  return (s) => s.replace(re, (all, hit, tail) => {
    const v = variants.find((x) => (x.win ? x.text.toLowerCase() === hit.toLowerCase() : x.text === hit));
    if (!v) return all;
    return v.out + (v.win && !winLike(v.out) ? tail.replaceAll('\\\\', '/') : tail);
  });
}

/** Claude names a project's history folder after its path: every non-alphanumeric becomes '-'. */
export const claudeDirName = (cwd) => cwd.replace(/[^a-zA-Z0-9]/g, '-');

/** Is `p` that folder or in it? However the two are written. */
export const within = (p, root) => typeof p === 'string' && remapPath(p, [{ from: cleanRoot(root), to: '\0' }]).startsWith('\0');

/**
 * Where a path recorded at `at` is now, after the moves of project folders: [{ from, to, at }], oldest first. What was
 * recorded in the old folder after a move belongs there: the folder may be used again.
 */
export function movedPath(moves, p, at = null) {
  let now = p;
  for (const m of moves ?? []) if (!at || String(at) < m.at) now = remapPath(now, [m]);
  return now;
}

/**
 * The project a history folder of Claude Code is for now: `name`, with `cwd` recorded in it. When a project moved, its
 * history folder went along under a new name, so the name tells which move it was: a folder may have been used again.
 */
export function claudePlace(moves, name, cwd) {
  const its = (p) => claudeDirName(p).toLowerCase() === name.toLowerCase();
  // 'my app' and 'my-app' have one name: renamed so, it is the later one
  return [...(moves ?? []).map((_, i) => movedPath(moves.slice(i), cwd)), cwd].find(its) ?? movedPath(moves, cwd);
}

/** The folders `root` (and what is in it) had before: [{ from, to }]. A folder used again after a move is judged from that move on. */
export function foldersBefore(moves, root) {
  const seen = new Set();
  const key = (p) => (winLike(p) ? p.toLowerCase() : p);
  return (moves ?? []).map((m, i) => ({ from: m.from, to: movedPath(moves.slice(i), m.from) })).reverse()
    .filter((m) => within(m.to, root) && m.from !== m.to && !seen.has(key(m.from)) && seen.add(key(m.from))).slice(0, 100);
}

/** The project folders you gave a new place, oldest first (relocate.mjs writes them). */
export const movesOf = (hub) => { const m = readJsonOr(join(hub, 'projects.json'), {})?.moved; return Array.isArray(m) ? m.filter((x) => x?.from && x.to && x.at) : []; };

const moveKey = (m) => JSON.stringify([m.from, m.to, m.at]);
/** The moves there are now, for a chat that goes to the trash. */
export const seenMoves = (hub) => ({ v: 1, moves: movesOf(hub).map(moveKey) });
/**
 * The moves since then, in the order they were written: { moves, sure }. `seen`: what seenMoves said. Moves brought from
 * another computer are not since then, though they are new here. Not sure: the list is another one than then, or nothing
 * was noted (ACVX up to 2.1.3) and the time says what cannot be: a move from before the chat was deleted would have taken
 * the chat along.
 */
export function movesSince(hub, seen, deletedAt, chat) {
  const now = movesOf(hub);
  if (Array.isArray(seen?.moves)) {
    const keys = new Set(now.map(moveKey));
    const known = new Set(seen.moves);
    return { moves: now.filter((m) => !known.has(moveKey(m)) && !(m.brought && String(m.at) <= deletedAt)), sure: seen.moves.every((k) => keys.has(k)) };
  }
  const took = (m) => chat.moved?.some((x) => x.at === m.at);
  const odd = now.some((m) => m.at <= deletedAt && String(chat.createdAt ?? '') < m.at && within(chat.cwd, m.from) && !took(m) && !m.brought);
  return { moves: now.filter((m) => deletedAt < m.at), sure: !odd };
}

/** There while a project is getting another folder: what is still to be done, also after a cut-off (relocate.mjs). */
export const movingFile = (hub) => join(hub, 'moving.json');
/** The folders of a change that is not over: { from, to }; null when there is none. */
export function movingNow(hub) {
  if (!existsSync(movingFile(hub))) return null;
  try { const { from, to } = readJsonOr(movingFile(hub), {}); return { from, to }; } catch { return { from: null, to: null }; }
}

/** The same for a path somebody follows now: one that is there is right as it is. */
export function pathNow(moves, p) {
  if (!moves?.length || typeof p !== 'string' || !moves.some((m) => within(p, m.from)) || existsSync(p)) return p;
  return movedPath(moves, p);
}
