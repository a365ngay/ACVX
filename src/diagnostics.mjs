/*
 * What to look at when something is off: counts and versions only. No message, name, folder, key or
 * account is in it, so you can show it to someone; it is never sent anywhere.
 */
import { readFileSync } from 'node:fs';

import { listChats, readQueue } from './chats.mjs';
import { listProfiles } from './config.mjs';
import { exitView } from './exit-record.mjs';
import { keyState } from './profiles.mjs';
import { buttonOn } from './reopen.mjs';
import { usageStats } from './stats.mjs';
import { listCopies } from './team-copies.mjs';
import { timingStats } from './turn-timing.mjs';

const KINDS = new Set(['claude', 'codex', 'gemini', 'agy', 'zcli']); // a name that is not one of these could be yours
const VERSION = /^\d+\.\d+\.\d+/;

function ownVersion() {
  try { return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version; } catch { return null; }
}

export function diagnostics(cfg, { env = process.env, version = ownVersion(), days = 30 } = {}) {
  const speed = timingStats({ env, days });
  const copies = listCopies(cfg);
  const keys = { absent: 0, available: 0, unchecked: 0, locked: 0, reentry: 0 };
  for (const p of listProfiles(cfg)) if (p.backend || p.provider === 'gemini') keys[keyState(p)] += 1;
  let unconfirmed = 0;
  let waiting = 0;
  let interrupted = 0;
  for (const chat of listChats(cfg)) {
    if (chat.interrupted) interrupted += 1;
    for (const q of readQueue(cfg, chat.id)) { waiting += 1; if (q.state === 'unknown') unconfirmed += 1; }
  }
  return {
    acvx: VERSION.exec(version ?? '')?.[0] ?? null, node: process.versions.node, system: `${process.platform} ${process.arch}`, days,
    turns: speed.providers.map((p) => ({ provider: KINDS.has(p.provider) ? p.provider : 'other', turns: p.turns, skipped: p.skipped, warm: p.warm, stop: p.stop, parts: p.parts })),
    team: speed.team, teamRuns: usageStats(cfg, { days }).team, counts: speed.counts,
    todo: { unconfirmed, waiting, interrupted, keys, copies: copies.length, copiesGone: copies.filter((c) => c.gone).length },
    exits: exitView(env),
    reopen: buttonOn(env),
  };
}
