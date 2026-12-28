import { claudeAppTitles } from './claude-app.mjs';
import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

import { appendChatTranscript, createChat, saveChat } from './chats.mjs';
import { listProfiles } from './config.mjs';
import { geminiFiles, findSession, openIndex } from './history/indexer.mjs';
import { geminiSessionId, readTranscript, transcriptExists } from './history/parse.mjs';
import { isExternal } from './history/sources.mjs';
import { movedPath, movesOf } from './path-map.mjs';

export function indexPath(cfg) {
  return join(cfg.hub, 'index.sqlite');
}

export function openHubIndex(cfg) {
  return openIndex(indexPath(cfg));
}

/**
 * Find a Claude/Codex transcript file by session id (or prefix), index first, then a disk scan.
 * `index`: the index, already open, for who looks up many at once (it stays open).
 * `scan: false`: ask the index only. The scan goes over every session folder, seconds on a full disk.
 */
export function locateTranscript(cfg, idPrefix, { index = null, scan = true } = {}) {
  if (index || existsSync(indexPath(cfg))) {
    const db = index ?? openHubIndex(cfg);
    try {
      const row = findSession(db, idPrefix);
      if (row && row.provider === 'gemini' && row.file.endsWith('.json') && existsSync(row.file + 'l')) {
        return { provider: row.provider, file: row.file + 'l' };
      }
      if (row && transcriptExists(row.provider, row.file)) return { provider: row.provider, file: row.file };
    } finally {
      if (!index) db.close();
    }
  }
  if (!scan) return null;
  const claudeProjects = join(cfg.hub, 'claude', 'projects');
  if (existsSync(claudeProjects)) {
    const root = realpathSync(claudeProjects);
    for (const dir of readdirSync(root, { withFileTypes: true })) {
      if (!dir.isDirectory()) continue;
      const hit = readdirSync(join(root, dir.name)).find((f) => f.startsWith(idPrefix) && f.endsWith('.jsonl'));
      if (hit) return { provider: 'claude', file: join(root, dir.name, hit) };
    }
  }
  for (const sub of ['sessions', 'archived_sessions']) {
    const root = join(cfg.hub, 'codex', sub);
    if (!existsSync(root)) continue;
    for (const e of readdirSync(realpathSync(root), { recursive: true, withFileTypes: true })) {
      if (e.isFile() && /\.jsonl(\.zst)?$/.test(e.name) && e.name.includes(idPrefix)) return { provider: 'codex', file: join(e.parentPath ?? e.path, e.name.replace(/\.zst$/, '')) };
    }
  }
  for (const file of geminiFiles(cfg.hub)) {
    if (geminiSessionId(file)?.startsWith(idPrefix)) return { provider: 'gemini', file };
  }
  return null;
}

/**
 * Turn an existing Claude or Codex session into an acm chat: its messages become the shared
 * transcript (so any other platform can be caught up), and the native id is kept so the same
 * platform resumes it natively.
 */
export async function importSession(cfg, idPrefix) {
  const found = locateTranscript(cfg, idPrefix);
  if (!found) throw new Error(`Không tìm thấy phiên "${idPrefix}". Chạy "acm index" rồi "acm search ..." để tìm id.`);
  const t = await readTranscript(found.provider, found.file);
  const owner = listProfiles(cfg).filter((p) => p.provider === found.provider && p.enabled !== false)
    .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))[0];
  const appTitle = found.provider === 'claude' && t.id ? claudeAppTitles().get(t.id)?.title : null;
  const chat = createChat(cfg, { cwd: movedPath(movesOf(cfg.hub), t.cwd, t.firstTs) ?? process.cwd(), title: appTitle ?? t.title, profile: null });
  chat.current = owner?.name ?? null;
  chat.pinned = false;
  chat.imported = { provider: found.provider, id: t.id, file: found.file, count: t.messages.length };
  chat.native = { [t.id]: t.messages.length };
  appendChatTranscript(cfg, chat.id, t.messages.map((m) => ({ ts: m.ts, role: m.role, text: m.text, provider: found.provider, profile: null, imported: true })));
  // Another app's chat (ZCode, Antigravity, VS Code, Cursor) is not an agent acm runs: the chat goes
  // on with acm's agents and stays linked through chat.imported (new messages there keep arriving).
  if (!isExternal(found.provider)) chat.vendors[found.provider] = { id: t.id, synced: t.messages.length };
  saveChat(cfg, chat);
  return { chat, messages: t.messages.length, provider: found.provider };
}
