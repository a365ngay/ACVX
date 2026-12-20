/*
 * What every run of an agent used, run by run: also the ones that failed, were stopped, or were done
 * again on another account. A CLI that gave no number leaves null: unknown is never counted as 0.
 * Cost is the API price a CLI reports (Claude), not what a subscription is billed.
 */
import { randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** One run, as kept. `what`: its part in the turn (plan, work, choose, review, chat). The id keeps it from being counted twice. */
export function attemptOf(res, { profile, provider, what, ms = 0 }) {
  return {
    id: randomUUID().slice(0, 13), profile, provider, what, ms, outcome: res.ok ? 'ok' : res.error?.kind ?? 'error',
    tokens: res.tokens ?? null, cost: Number.isFinite(res.cost) ? res.cost : null, ...(res.costEstimated ? { estimated: true } : {}),
  };
}

const none = () => ({ runs: 0, cost: 0, tokens: { input: 0, cached: 0, output: 0 }, noTokens: 0, noCost: 0 });
function add(sum, a) {
  sum.runs += 1;
  if (a.tokens) for (const k of ['input', 'cached', 'output', 'written']) { if (a.tokens[k]) sum.tokens[k] = (sum.tokens[k] ?? 0) + a.tokens[k]; } else sum.noTokens += 1;
  if (a.cost === null || a.cost === undefined) sum.noCost += 1; else sum.cost += a.cost;
  return sum;
}

/** { runs, cost, tokens, noTokens, noCost }: what is known, and for how many runs it is not. */
export const usageTotal = (attempts) => attempts.reduce(add, none());

/** The same for each account. */
export function usageByAccount(attempts) {
  const by = new Map();
  for (const a of attempts) by.set(a.profile, add(by.get(a.profile) ?? { profile: a.profile, ...none() }, a));
  return [...by.values()];
}

const file = (cfg) => join(cfg.hub, 'usage-unsaved.jsonl');

/** Runs of a team turn that left no reply in the chat (stopped, or found too small for a team). */
export function keepUsage(cfg, chat, attempts) {
  if (!attempts.length) return;
  try { appendFileSync(file(cfg), `${JSON.stringify({ at: Date.now(), chat, attempts })}\n`); } catch { /* stats only */ }
}

export function keptUsage(cfg) {
  let text;
  try { text = readFileSync(file(cfg), 'utf8'); } catch { return []; }
  return text.split('\n').flatMap((line) => { try { const r = JSON.parse(line); return Array.isArray(r.attempts) ? [r] : []; } catch { return []; } });
}
