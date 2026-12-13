/*
 * Suggestions for the message box: project files for "@", skills for "/".
 * Files are listed once per folder (cached briefly), skipping heavy and secret-looking folders,
 * and matched loosely: the letters you typed in order, best when they hit the file name.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const SKIP = new Set(['.git', 'node_modules', 'bower_components', '.venv', 'venv', '__pycache__', 'dist', 'build', 'out', 'target', 'obj',
  '.next', '.nuxt', '.angular', '.turbo', '.cache', '.gradle', '.idea', '.vs', 'coverage', '.ua', '.understand-anything']);
const SECRET = /^(\.env(\..*)?|id_rsa.*|.*\.(pem|key|pfx|p12)|credentials\.json|\.credentials\.json|auth\.json)$/i;
const MAX_FILES = 20_000;
const TTL = 30_000;
const cache = new Map(); // root -> { at, files }

export function projectFiles(root, { now = Date.now() } = {}) {
  const hit = cache.get(root);
  if (hit && now - hit.at < TTL) return hit.files;
  const files = [];
  const queue = [''];
  while (queue.length && files.length < MAX_FILES) {
    const rel = queue.shift();
    let entries;
    try { entries = readdirSync(join(root, rel), { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!SKIP.has(e.name) && rel.split('/').length < 12) queue.push(p); }
      else if (e.isFile() && !SECRET.test(e.name)) files.push(p);
      if (files.length >= MAX_FILES) break;
    }
  }
  cache.set(root, { at: now, files });
  if (cache.size > 20) cache.delete(cache.keys().next().value);
  return files;
}

/** Loose match score (higher is better), or -1 when the letters are not all there in order. */
export function matchScore(text, q) {
  const t = text.toLowerCase();
  const s = q.toLowerCase();
  if (!s) return 0;
  const base = t.slice(t.lastIndexOf('/') + 1);
  if (base.startsWith(s)) return 1000 - base.length;
  if (base.includes(s)) return 800 - base.length;
  if (t.includes(s)) return 600 - t.length / 10;
  let i = 0;
  for (const ch of t) if (ch === s[i]) i += 1;
  return i === s.length ? 200 - t.length / 10 : -1;
}

export function suggest(list, q, key = (x) => x, limit = 30) {
  return list.map((x) => ({ x, s: matchScore(key(x), q) })).filter((r) => r.s >= 0)
    .sort((a, b) => b.s - a.s).slice(0, limit).map((r) => r.x);
}
