import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/*
 * Titles the Claude desktop app gave its Code sessions (shown in its sidebar), so acm lists the
 * same names. Read-only: only `cliSessionId`, `title` and `titleSource` are taken from each
 * session's metadata file; nothing else of the app's data is read.
 */

function appDataRoots(env) {
  if (env.ACM_CLAUDE_APP_DATA) return [env.ACM_CLAUDE_APP_DATA];
  const base = join(env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'Claude-Data');
  if (!existsSync(base)) return [];
  try {
    return readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => join(base, d.name));
  } catch {
    return [];
  }
}

let cache = { at: 0, map: new Map() };
let files = new Map(); // session file -> { stamp, said }: hundreds of files, over 100 MB, few of which change

/** What one session file says, or null. Read again only when the file changed. */
function sessionTitle(file, before) {
  const s = statSync(file, { bigint: true });
  const stamp = [s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':');
  const hit = before.get(file);
  if (hit?.stamp === stamp) return hit;
  const j = JSON.parse(readFileSync(file, 'utf8'));
  const named = j.cliSessionId && typeof j.title === 'string' && j.title.trim();
  return { stamp, said: named ? { id: j.cliSessionId, title: named.slice(0, 200), source: j.titleSource ?? null, at: Number(j.lastActivityAt) || Number(s.mtimeMs) } : null };
}

/** Map: Claude session id -> { title, source }. Cached for 30 s. */
export function claudeAppTitles(env = process.env, { maxAgeMs = 30_000 } = {}) {
  if (Date.now() - cache.at < maxAgeMs) return cache.map;
  const map = new Map();
  const seen = new Map();
  for (const root of appDataRoots(env)) {
    const sessions = join(root, 'claude-code-sessions');
    if (!existsSync(sessions)) continue;
    const walk = (dir, depth) => {
      let entries;
      try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const p = join(dir, e.name);
        if (e.isDirectory() && depth < 3) walk(p, depth + 1);
        else if (e.isFile() && e.name.startsWith('local_') && e.name.endsWith('.json')) {
          try {
            const read = sessionTitle(p, files);
            seen.set(p, read);
            if (!read.said) continue;
            const { id, title, source, at } = read.said;
            const prev = map.get(id);
            if (!prev || at > prev.at) map.set(id, { title, source, at });
          } catch { /* a file being written: next refresh */ }
        }
      }
    };
    walk(sessions, 0);
  }
  files = seen;
  cache = { at: Date.now(), map };
  return map;
}

export function resetClaudeAppTitles() {
  cache = { at: 0, map: new Map() };
}

let groupCache = { at: 0, map: new Map() };

/**
 * Folder group names from the Claude desktop app's Code sidebar ("AI - Control multi agent"...).
 * The app keeps them as session presets: { name, target: { kind: 'local', cwd } }. Only the name
 * and folder are read. Map: folder path (as written by the app) -> name. Cached for 30 s.
 */
export function claudeAppGroupNames(env = process.env, { maxAgeMs = 30_000 } = {}) {
  if (Date.now() - groupCache.at < maxAgeMs) return groupCache.map;
  const map = new Map();
  for (const root of appDataRoots(env)) {
    const file = join(root, 'ccd-session-presets.json');
    if (!existsSync(file)) continue;
    let j;
    try { j = JSON.parse(readFileSync(file, 'utf8')); } catch { continue; }
    const presets = Object.values(j?.byAccount ?? {}).flatMap((a) => (Array.isArray(a?.presets) ? a.presets : []));
    for (const p of presets) {
      const cwd = p?.target?.kind === 'local' ? p.target.cwd : null;
      const name = typeof p?.name === 'string' ? p.name.replace(/\s+/g, ' ').trim() : '';
      if (!cwd || !name) continue;
      const prev = map.get(cwd);
      if (!prev || (p.lastUsedAt ?? 0) > prev.at) map.set(cwd, { name: name.slice(0, 80), at: p.lastUsedAt ?? 0 });
    }
  }
  groupCache = { at: Date.now(), map };
  return map;
}

export function resetClaudeAppGroupNames() {
  groupCache = { at: 0, map: new Map() };
}
