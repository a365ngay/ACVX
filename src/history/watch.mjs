import { existsSync, realpathSync, unwatchFile, watch, watchFile } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

import { EXTERNAL } from './sources.mjs';

/*
 * Live history: watch the transcript folders of every account (they are shared through the hub)
 * and report changed transcript files, debounced. Claude and Codex append to a transcript after
 * every message, so a burst of writes becomes one batch.
 *
 * onBatch(files: [{ provider, file }]) is called at most once per `debounceMs` of quiet, and at
 * least every `maxWaitMs` while writes keep coming (a long agent turn still shows up live).
 */
export function watchTranscripts(hub, onBatch, { debounceMs = 1200, maxWaitMs = 5000, external = null, zcodeDb = null } = {}) {
  const roots = [];
  const claudeProjects = join(hub, 'claude', 'projects');
  if (existsSync(claudeProjects)) roots.push({ provider: 'claude', root: realpathSync(claudeProjects) });
  for (const sub of ['sessions', 'archived_sessions']) {
    const p = join(hub, 'codex', sub);
    if (existsSync(p)) roots.push({ provider: 'codex', root: realpathSync(p) });
  }

  const gemini = join(hub, 'gemini', 'tmp');
  if (existsSync(gemini)) roots.push({ provider: 'gemini', root: realpathSync(gemini) });
  // Other apps' chats (sources.mjs): each source names its folders and turns a changed name into
  // the ref to report (a chat file, or the source's database meaning "check that source").
  const ext = external ?? (zcodeDb ? { zcode: zcodeDb } : {});
  const databases = [];
  for (const [id, src] of Object.entries(EXTERNAL)) {
    if (!ext[id]) continue;
    for (const w of src.watch(ext[id])) {
      if (existsSync(w.root)) roots.push({ provider: id, root: realpathSync(w.root), recursive: w.recursive, ref: w.ref });
      if (w.db && process.platform === 'darwin') databases.push({ provider: id, db: w.db });
    }
  }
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
  for (const { provider, root, recursive = true, ref } of roots) {
    try {
      // the long form of the folder: on Windows, watching a short 8.3 path (C:\Users\RUNNER~1) aborts Node
      const w = watch(realpathSync.native(root), { recursive }, (_event, name) => {
        if (!name) return;
        const rel = String(name);
        if (ref) {
          const r = ref(rel);
          if (r) queue(provider, r);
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
  // macOS does not report writes to a database another app keeps open (its WAL): look at it every second
  const polled = databases.flatMap(({ provider, db }) => [db, `${db}-wal`].map((file) => {
    const changed = (now, before) => { if (now.mtimeMs !== before.mtimeMs || now.size !== before.size) queue(provider, db); };
    watchFile(file, { interval: 1000, persistent: false }, changed);
    return () => unwatchFile(file, changed);
  }));
  return {
    roots: roots.map((r) => r.root),
    close() {
      clearTimeout(timer);
      for (const w of watchers) w.close();
      for (const stop of polled) stop();
    },
  };
}
