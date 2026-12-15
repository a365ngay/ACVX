import { existsSync, realpathSync, watch } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

/*
 * Live history: watch the transcript folders of every account (they are shared through the hub)
 * and report changed transcript files, debounced. Claude and Codex append to a transcript after
 * every message, so a burst of writes becomes one batch.
 *
 * onBatch(files: [{ provider, file }]) is called at most once per `debounceMs` of quiet, and at
 * least every `maxWaitMs` while writes keep coming (a long agent turn still shows up live).
 */
export function watchTranscripts(hub, onBatch, { debounceMs = 1200, maxWaitMs = 5000, zcodeDb = null } = {}) {
  const roots = [];
  const claudeProjects = join(hub, 'claude', 'projects');
  if (existsSync(claudeProjects)) roots.push({ provider: 'claude', root: realpathSync(claudeProjects) });
  for (const sub of ['sessions', 'archived_sessions']) {
    const p = join(hub, 'codex', sub);
    if (existsSync(p)) roots.push({ provider: 'codex', root: realpathSync(p) });
  }

  const gemini = join(hub, 'gemini', 'tmp');
  if (existsSync(gemini)) roots.push({ provider: 'gemini', root: realpathSync(gemini) });
  // ZCode: one SQLite database; a write lands in it or in its WAL. Reported as the database itself
  // ({ provider: 'zcode', file: <db> }), which the indexer reads as "check ZCode's sessions".
  if (zcodeDb && existsSync(dirname(zcodeDb))) roots.push({ provider: 'zcode', root: realpathSync(dirname(zcodeDb)), db: zcodeDb });
  const pending = new Map();
  let timer = null;
  let firstAt = 0;
  const flush = () => {
    timer = null;
    firstAt = 0;
    if (!pending.size) return;
    const batch = [...pending.values()];
    pending.clear();
    onBatch(batch);
  };

  const watchers = [];
  const queue = (provider, file) => {
    pending.set(file, { provider, file });
    const now = Date.now();
    firstAt ||= now;
    clearTimeout(timer);
    timer = setTimeout(flush, now - firstAt >= maxWaitMs ? 0 : debounceMs);
  };
  for (const { provider, root, db } of roots) {
    try {
      const w = watch(root, { recursive: provider !== 'zcode' }, (_event, name) => {
        if (!name) return;
        const rel = String(name);
        if (provider === 'zcode') {
          if (rel === basename(db) || rel === `${basename(db)}-wal`) queue(provider, db);
          return;
        }
        if (provider === 'gemini') {
          if (!/^[^\\/]+[\\/]chats[\\/]session-[^\\/]+\.jsonl?$/.test(rel)) return;
          if (rel.endsWith('.json') && existsSync(resolve(root, rel + 'l'))) return;
        } else if (!rel.endsWith('.jsonl')) {
          return;
        } else if (provider === 'claude') {
          // <project>/<session>.jsonl only: deeper files are subagent transcripts
          if (dirname(rel).includes('\\') || dirname(rel).includes('/') || dirname(rel) === '.') return;
        } else if (!basename(rel).startsWith('rollout-')) {
          return;
        }
        queue(provider, resolve(root, rel));
      });
      w.on('error', () => { /* folder removed: the periodic full pass still covers it */ });
      watchers.push(w);
    } catch {
      /* recursive watch unsupported here: the periodic full pass covers it */
    }
  }
  return {
    roots: roots.map((r) => r.root),
    close() {
      clearTimeout(timer);
      for (const w of watchers) w.close();
    },
  };
}
