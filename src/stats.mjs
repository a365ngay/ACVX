/*
 * Usage stats from acm's own chat history: turns, time, tokens and cost, by day, account and project.
 * Only turns acm ran are counted (not history imported from, or mirrored back from, the native
 * apps); the turns that "Thử lại" / "Sửa" took out of a chat since are among them. Cost is what
 * the CLI reports: for Claude the API-equivalent price of the turn (a subscription is not billed
 * extra); Codex reports none, so its turns count with cost 0.
 * Tokens are what each CLI reports per turn (input, cache reads, output); turns recorded before
 * acm kept them count with 0 tokens.
 */
import { listChats, readChatTranscript, readRewound } from './chats.mjs';
import { normCwd, projectNames } from './projects.mjs';
import { teamOutcome } from './team.mjs';
import { keptUsage, usageByAccount, usageTotal } from './usage.mjs';

const dayOf = (ts) => {
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? null : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const noTokens = () => ({ input: 0, cached: 0, output: 0, total: 0 });
const tokensOf = (t) => {
  const n = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
  const r = { input: n(t?.input), cached: n(t?.cached), output: n(t?.output) };
  return { ...r, ...(n(t?.written) ? { written: n(t.written) } : {}), total: r.input + r.cached + r.output };
};
const addTokens = (a, b) => { for (const k of ['input', 'cached', 'output', 'total']) a[k] += b[k]; if (b.written) a.written = (a.written ?? 0) + b.written; };

const words = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Was the next message you sent the one the reply suggested (acm-next), as it was or nearly? */
function hintUsed(reply, next) {
  const hint = /```acm-next\s*([\s\S]*?)```/.exec(reply.text ?? '')?.[1];
  if (!hint?.trim() || next?.role !== 'user' || next.injected) return null;
  const a = new Set(words(hint).split(' '));
  const b = new Set(words(next.text).split(' '));
  const both = [...a].filter((w) => b.has(w)).length;
  return both / (a.size + b.size - both) >= 0.6;
}

const EDIT = /^(edit|write|multiedit|notebookedit|apply_patch|filechange|file_change|write_file|replace|str_replace\w*|create_file)$/i;
/** What a turn was, by what its agent did: changed files, only looked and ran commands, or just answered. */
export function turnKind(e) {
  const steps = (Array.isArray(e.flow) ? e.flow : []).filter((x) => x?.k === 'tool');
  return !steps.length ? 'answer' : steps.some((x) => x.files?.length || EDIT.test(x.name ?? '')) ? 'edit' : 'look';
}

export function usageStats(cfg, { days = 30, now = Date.now() } = {}) {
  const since = now - Math.max(1, Math.min(365, days)) * 86_400_000;
  const byDay = new Map();
  const byProfile = new Map();
  const byProject = new Map();
  const names = projectNames(cfg);
  // runs: every run of an agent, also the ones done again; noTokens, noCost: those whose CLI gave no number
  const totals = { turns: 0, cost: 0, ms: 0, tokens: noTokens(), runs: 0, noTokens: 0, noCost: 0, estimated: 0 };
  const seen = new Set();
  const fresh = (list) => (Array.isArray(list) ? list : []).filter((a) => a?.id && !seen.has(a.id) && seen.add(a.id));
  const kept = new Map();
  for (const r of keptUsage(cfg)) if (r.at >= since && r.at <= now) kept.set(r.chat, [...(kept.get(r.chat) ?? []), ...r.attempts]);
  const hints = { shown: 0, used: 0 };
  // agent-team runs by their conclusion (teamOutcome); unverified: the review gave no verdict anyone could read
  const team = { runs: 0, passed: 0, failed: 0, unverified: 0 };
  // what ACVX itself put into messages (estimated), beside what the CLI says went in, per kind of turn
  const added = new Map();
  const bump = (map, key, init, add) => {
    const v = map.get(key) ?? { ...init, turns: 0, cost: 0, ms: 0, tokens: noTokens() };
    v.turns += add.turns; v.cost += add.cost; v.ms += add.ms; addTokens(v.tokens, add.tokens);
    map.set(key, v);
  };
  for (const chat of listChats(cfg)) {
    let entries;
    try { entries = readChatTranscript(cfg, chat.id); } catch { continue; }
    const key = normCwd(chat.cwd) || '(không rõ)';
    // runs that are not a turn of their own: tries that failed, team turns that left no reply
    const more = (attempts, day) => {
      const list = fresh(attempts);
      if (!list.length) return;
      const sum = usageTotal(list);
      const part = { turns: 0, cost: sum.cost, ms: 0, tokens: tokensOf(sum.tokens) };
      totals.runs += sum.runs; totals.noTokens += sum.noTokens; totals.noCost += sum.noCost; totals.estimated += list.filter((a) => a.estimated).length;
      totals.cost += part.cost; addTokens(totals.tokens, part.tokens);
      bump(byDay, day, { date: day }, part);
      bump(byProject, key, { key, cwd: chat.cwd ?? null, name: names[key]?.name ?? null }, part);
      for (const u of usageByAccount(list)) bump(byProfile, u.profile, { profile: u.profile, provider: cfg.profiles?.[u.profile]?.provider ?? null }, { turns: 0, cost: u.cost, ms: 0, tokens: tokensOf(u.tokens) });
    };
    for (const a of kept.get(chat.id) ?? []) more([a], dayOf(now));
    // the turns Thử lại / Sửa took out of the chat were run all the same: they count as the ones still in it do
    for (const list of [entries, ...readRewound(cfg, chat.id).map((r) => r.entries)]) for (const [i, e] of list.entries()) {
      if (e?.role !== 'assistant' || e.imported || e.external || e.injected) continue;
      const t = new Date(e.ts).getTime();
      if (!(t >= since && t <= now)) continue;
      const hint = hintUsed(e, list[i + 1]);
      if (hint !== null) { hints.shown += 1; if (hint) hints.used += 1; }
      if (e.provider === 'team' && e.team) {
        team.runs += 1;
        // 1.4.31 and older kept no outcome: what they did keep gives the same one
        const said = e.team.outcome ?? teamOutcome(e.team.results ?? [], e.team.review);
        team[said in team ? said : 'unverified'] += 1;
      }
      const cost = Number.isFinite(e.cost) ? e.cost : 0;
      const ms = Number.isFinite(e.ms) ? e.ms : 0;
      const add = { turns: 1, cost, ms, tokens: tokensOf(e.tokens) };
      if (e.added && typeof e.added === 'object') {
        const kind = turnKind(e);
        const row = added.get(kind) ?? { kind, turns: 0, notes: 0, reminders: 0, handoff: 0, lessons: 0, input: 0, inputTurns: 0 };
        row.turns += 1;
        for (const k of ['notes', 'reminders', 'handoff', 'lessons']) row[k] += Number.isFinite(e.added[k]) ? e.added[k] : 0;
        if (e.tokens) { row.input += add.tokens.input + add.tokens.cached; row.inputTurns += 1; }
        added.set(kind, row);
      }
      more(e.retries, dayOf(e.ts));
      const runs = e.provider === 'team' && Array.isArray(e.attempts) ? fresh(e.attempts) : [{ tokens: e.tokens ?? null, cost: e.cost ?? null, estimated: e.costEstimated }];
      const sum = usageTotal(runs);
      totals.runs += sum.runs; totals.noTokens += sum.noTokens; totals.noCost += sum.noCost; totals.estimated += runs.filter((a) => a.estimated).length;
      totals.turns += 1; totals.cost += cost; totals.ms += ms; addTokens(totals.tokens, add.tokens);
      bump(byDay, dayOf(e.ts), { date: dayOf(e.ts) }, add);
      bump(byProject, key, { key, cwd: chat.cwd ?? null, name: names[key]?.name ?? null }, add);
      if (e.provider === 'team' && Array.isArray(e.usage)) {
        // a team turn: each account's own runs, cost and tokens
        for (const u of e.usage) bump(byProfile, u.profile, { profile: u.profile, provider: cfg.profiles?.[u.profile]?.provider ?? null }, { turns: u.runs ?? 1, cost: u.cost ?? 0, ms: 0, tokens: tokensOf(u.tokens) });
      } else if (e.profile) {
        bump(byProfile, e.profile, { profile: e.profile, provider: e.provider ?? cfg.profiles?.[e.profile]?.provider ?? null }, add);
      }
    }
  }
  const dayList = [];
  for (let t = now - (Math.min(days, 60) - 1) * 86_400_000; t <= now; t += 86_400_000) {
    const d = dayOf(t);
    dayList.push(byDay.get(d) ?? { date: d, turns: 0, cost: 0, ms: 0, tokens: noTokens() });
  }
  const sortCost = (a, b) => b.cost - a.cost || b.turns - a.turns;
  return {
    days, since: new Date(since).toISOString(), totals, hints, team,
    added: ['edit', 'look', 'answer'].flatMap((k) => added.get(k) ?? []),
    byDay: dayList,
    byProfile: [...byProfile.values()].sort(sortCost),
    byProject: [...byProject.values()].sort(sortCost).slice(0, 50),
  };
}
