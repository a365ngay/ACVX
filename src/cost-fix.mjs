/*
 * Older acm saved Claude's `total_cost_usd` as a turn's cost, but Claude reports the session's
 * running total there (carried over --resume), so the usage stats grew with every turn of a chat.
 * This puts each old Claude turn back to its own cost: the difference from the chat's previous
 * Claude turn (a total that went back means a new count: the turn keeps its value).
 *
 * Safe to run any number of times: a fixed turn keeps the old value in `costRaw` (the running total
 * for the next one), and turns saved by a newer acm carry `costTurn` and are left alone. Files are
 * copied to <hub>/backups/cost-fix-<time>/ before they change.
 */
import { copyFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ensureDir, writeFileAtomic } from './fsx.mjs';

/** Fixes one transcript's entries in place; returns how many changed and the cost before/after. */
export function fixEntries(entries) {
  let prev = null;
  let changed = 0;
  let before = 0;
  let after = 0;
  for (const e of entries) {
    if (e?.role !== 'assistant' || e.provider !== 'claude' || !Number.isFinite(e.cost)) continue;
    if (e.costTurn) { prev = null; continue; } // saved per turn already
    if (Number.isFinite(e.costRaw)) { prev = e.costRaw; continue; } // fixed earlier
    const raw = e.cost;
    const own = prev != null && raw >= prev ? raw - prev : raw;
    before += raw;
    after += own;
    if (own !== raw) { e.costRaw = raw; e.cost = own; changed += 1; } else e.costRaw = raw;
    prev = raw;
  }
  return { changed, before, after };
}

export function fixClaudeCosts(cfg, { dryRun = false, now = new Date() } = {}) {
  const dir = join(cfg.hub, 'chats');
  const out = { files: 0, turns: 0, before: 0, after: 0, backup: null };
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).filter((f) => f.endsWith('.jsonl'))) {
    const file = join(dir, name);
    const text = readFileSync(file, 'utf8');
    let entries;
    try { entries = text.split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { continue; } // a broken file is left as it is
    const marked = entries.some((e) => e?.role === 'assistant' && e.provider === 'claude' && Number.isFinite(e.cost) && !e.costTurn && !Number.isFinite(e.costRaw));
    if (!marked) continue;
    const r = fixEntries(entries);
    out.before += r.before;
    out.after += r.after;
    out.turns += r.changed;
    if (dryRun) { if (r.changed) out.files += 1; continue; }
    if (!out.backup) out.backup = ensureDir(join(cfg.hub, 'backups', `cost-fix-${now.toISOString().replace(/[:.]/g, '-')}`));
    copyFileSync(file, join(out.backup, name));
    writeFileAtomic(file, entries.map((e) => `${JSON.stringify(e)}\n`).join(''));
    if (r.changed) out.files += 1;
  }
  return out;
}
