/*
 * An account that would suit a chat better than the one its next message goes to, and why.
 *
 * Only a suggestion: nothing here changes who runs. It says nothing when you picked the account
 * yourself, and never names one the chat may not use (turned off, out of quota, not in the project's
 * list, another platform when switching is off). The reasons, the strongest first:
 *
 *   can      the next account cannot do what the chat is set to: use its browser or Android, or ask you first
 *   history  in this project, more of the other's changes passed the tests that were run and were kept
 *   quota    the next account is nearly used up, the other is not
 *   cost     the other's turns that change files cost clearly less, by what the CLIs report
 *
 * Changes nobody tested say nothing about success, so they are not counted as one.
 */
import { statSync } from 'node:fs';
import { chatPaths, listChats, readChatTranscript } from './chats.mjs';
import { permissionGuarantees } from './config.mjs';
import { takesMobile } from './mobile/tools.mjs';
import { pickProfile, projectPool, unavailableReason } from './orchestrator.mjs';
import { normCwd } from './projects.mjs';
import { maxUsed } from './quota.mjs';
import { verdict } from './web/public/verdict.js';

const DAYS = 60;
const MAX_CHATS = 60;
const MIN = 8; // changes with a result, or turns with a price, before an account's numbers count
const SURE = 1.645; // two shares this many standard errors apart are not taken for chance
const HIGH = 80; // percent of quota used
const ROOM = 30; // points of quota the other must have more
const CHEAPER = 0.6;

const stampOf = (file) => { const s = statSync(file, { throwIfNoEntry: false }); return s ? `${s.mtimeMs}:${s.size}` : ''; };
const seen = new Map(); // chat id -> { stamp, rows }: counts only, never what was said

/** Each change one account left in a chat: { profile, at, good: true | false | null, cost }. */
function changesOf(cfg, chat) {
  const p = chatPaths(cfg, chat.id);
  const stamp = `${stampOf(p.meta)}|${stampOf(p.transcript)}`;
  const known = seen.get(chat.id);
  if (known?.stamp === stamp) return known.rows;
  const rows = [];
  const entries = readChatTranscript(cfg, chat.id);
  for (const cp of chat.checkpoints ?? []) {
    const e = entries[cp.idx];
    // a team's change is nobody's own; two chats at once in a folder: not sure whose it is
    if (!e || e.role !== 'assistant' || !e.profile || e.provider === 'team' || cp.concurrent || cp.copy) continue;
    const state = cp.checks?.length ? verdict(cp.checks).state : null;
    rows.push({
      profile: e.profile, at: Date.parse(cp.at),
      good: cp.undone || state === 'failed' ? false : state === 'passed' ? true : null,
      cost: Number.isFinite(e.cost) && e.cost > 0 ? e.cost : null,
    });
  }
  seen.delete(chat.id);
  seen.set(chat.id, { stamp, rows });
  if (seen.size > 200) seen.delete(seen.keys().next().value);
  return rows;
}

/** What is known of each account in one project: Map name -> { judged, good, priced, cost }. */
export function accountHistory(cfg, cwd, { now = Date.now() } = {}) {
  const key = normCwd(cwd);
  const since = now - DAYS * 86_400_000;
  const by = new Map();
  if (!key) return by;
  const chats = listChats(cfg).filter((c) => c.checkpoints?.length && normCwd(c.cwd) === key).slice(0, MAX_CHATS);
  for (const chat of chats) {
    let rows;
    try { rows = changesOf(cfg, chat); } catch { continue; }
    for (const r of rows) {
      if (!(r.at >= since)) continue;
      const h = by.get(r.profile) ?? { judged: 0, good: 0, priced: 0, cost: 0 };
      if (r.good !== null) { h.judged += 1; if (r.good) h.good += 1; }
      if (r.cost !== null) { h.priced += 1; h.cost += r.cost; }
      by.set(r.profile, h);
    }
  }
  return by;
}

/** How much better a does than b, in standard errors; 0 when either has too few results. */
function ahead(a, b) {
  if (!a || !b || a.judged < MIN || b.judged < MIN) return 0;
  const all = (a.good + b.good) / (a.judged + b.judged);
  const se = Math.sqrt(all * (1 - all) * (1 / a.judged + 1 / b.judged));
  return se ? (a.good / a.judged - b.good / b.judged) / se : 0;
}

/** What the chat is set to that this account's platform cannot do in ACVX: 'browser', 'mobile', 'ask'. */
export function lacks(cfg, chat, profile) {
  const out = [];
  if (chat.browser && ['agy', 'zcli'].includes(profile.provider)) out.push('browser');
  if (chat.mobile && !takesMobile(profile.provider)) out.push('mobile');
  if (chat.overrides?.permission === 'ask') {
    const g = permissionGuarantees(profile.provider, cfg.providers?.[profile.provider])?.ask ?? '';
    if (!g.startsWith('ask')) out.push('ask');
  }
  return out;
}

/**
 * { name, provider, instead, reasons, handoff } or null when the next account is as good as any.
 * `handoff`: another platform, which gets the chat as a brief instead of its own session.
 */
export function suggestAgent(cfg, state, chat, { now = Date.now() } = {}) {
  if (chat.pinned) return null; // your choice
  const next = pickProfile(cfg, state, chat, { now });
  if (!next) return null;
  const provider = chat.current ? cfg.profiles[chat.current]?.provider : null;
  const others = projectPool(cfg, chat.cwd).filter((p) => p.name !== next.name && !unavailableReason(cfg, state, p, now)
    && (!provider || cfg.pool.crossProvider || p.provider === provider));
  if (!others.length) return null;

  const history = accountHistory(cfg, chat.cwd, { now });
  const used = (p) => maxUsed(state.profiles?.[p.name]?.quota);
  const mine = { lacks: lacks(cfg, chat, next), used: used(next), h: history.get(next.name) };
  const found = [];
  for (const p of others) {
    const it = { lacks: lacks(cfg, chat, p), used: used(p), h: history.get(p.name) };
    // never at the price of something that counts more
    if (it.lacks.some((x) => !mine.lacks.includes(x)) || ahead(mine.h, it.h) >= SURE) continue;
    const reasons = [];
    const can = mine.lacks.filter((x) => !it.lacks.includes(x));
    if (can.length) reasons.push({ code: 'can', what: can });
    const full = it.used !== null && it.used >= HIGH;
    if (!full && ahead(it.h, mine.h) >= SURE) {
      reasons.push({ code: 'history', good: it.h.good, judged: it.h.judged, nextGood: mine.h.good, nextJudged: mine.h.judged });
    }
    if (it.used !== null && mine.used !== null && mine.used >= HIGH && mine.used - it.used >= ROOM) {
      reasons.push({ code: 'quota', used: Math.round(it.used), nextUsed: Math.round(mine.used) });
    }
    if (!full && it.h?.priced >= MIN && mine.h?.priced >= MIN) {
      const [a, b] = [it.h.cost / it.h.priced, mine.h.cost / mine.h.priced];
      if (a <= b * CHEAPER) reasons.push({ code: 'cost', cost: a, nextCost: b });
    }
    if (reasons.length) found.push({ p, reasons });
  }
  const rank = { can: 0, history: 1, quota: 2, cost: 3 };
  const best = found.sort((a, b) => rank[a.reasons[0].code] - rank[b.reasons[0].code] || b.reasons.length - a.reasons.length)[0];
  if (!best) return null;
  return {
    name: best.p.name, provider: best.p.provider, instead: next.name, reasons: best.reasons,
    handoff: Boolean(provider && best.p.provider !== provider),
  };
}
