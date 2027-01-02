/*
 * What an account's quota did lately, seen from this computer: off until you turn it on. Kept beside the chats in
 * <hub>/quota-history-v1, one file for each account under a random key; never an email, a message, an API key or what
 * a provider answered. An older ACVX does not know the folder and leaves it alone.
 *
 * A sample is written when a provider was asked anyway and answered (refreshQuotas); nothing is asked for this. A turn
 * is a line with its id and the token numbers its CLI gave. The two are only put side by side: other programs may use
 * the same account, so what a turn costs, or how many are left, is never worked out of them, and no account is chosen
 * by them.
 *
 * Nothing here is in a turn's way: what cannot be written is told on the account's card, and that is all.
 */
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { ensureDir, PRIVATE, readJson, writeFileAtomic } from './fsx.mjs';
import { accountIdentity } from './profiles.mjs';
import { aloneSync } from './store-lock.mjs';

const V = 1;
const DAY = 86_400_000;
const KEEP_MS = 30 * DAY;
export const KEEP_SAMPLES = 2000; // of an account
const KEEP_TURNS = 5000;
const SPAN_MS = DAY; // how far back what is shown may begin
const SAME_RESET_MS = 60_000; // the same end of a window, told twice: it is worked out from "in n seconds"
const FRESH_MS = 30 * 60_000; // as on the card (quota-left.js)
const AHEAD_MS = 60_000;

/** Whose windows are kept. The others come once their numbers were looked at over time. */
export const hasHistory = (p) => p?.provider === 'codex' && !p.backend;
export const historyOn = (cfg) => cfg?.quotaHistory?.on === true;
export const historyDir = (cfg) => join(cfg.hub, 'quota-history-v1');
const namesFile = (cfg) => join(historyDir(cfg), 'accounts.json');
const fileOf = (cfg, id) => join(historyDir(cfg), `${id}.json`);
const isId = (id) => typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id);

const unsaved = new Map(); // `${hub} ${account}` -> the sample that could not be written
const spot = (cfg, name) => `${cfg.hub} ${name}`;

/** A file of this folder. Damaged: as if it were not there. Of a later ACVX: an error, it is not written over. */
function load(file, blank) {
  let r;
  try { r = readJson(file, null); } catch (e) { if (!e.damaged) throw e; r = null; }
  if (r?.v > V) throw new Error('lịch sử quota do bản ACVX mới hơn ghi');
  return r?.v === V ? { ...blank, ...r } : { ...blank };
}
const save = (file, value) => writeFileAtomic(file, `${JSON.stringify(value)}\n`, { mode: PRIVATE });
const names = (cfg) => { const r = load(namesFile(cfg), { v: V, accounts: {} }); return { ...r, accounts: r.accounts && typeof r.accounts === 'object' ? r.accounts : {} }; };
const accountFile = (cfg, id) => { const r = load(fileOf(cfg, id), { v: V, samples: [], turns: [] }); return { ...r, samples: Array.isArray(r.samples) ? r.samples : [], turns: Array.isArray(r.turns) ? r.turns : [] }; };

/** One writer at a time, whichever ACVX it is. Where locks do not work it goes on without, as the undo store does. */
function alone(cfg, job) {
  ensureDir(historyDir(cfg));
  return aloneSync(join(historyDir(cfg), 'lock'), (held) => {
    if (held === false) throw new Error('lịch sử quota đang được một ACVX khác ghi');
    return job();
  }, { wait: 300 });
}

/** Who is signed in there, as something that tells no name; null when that is not known. */
export function whoOf(profile, env = process.env) {
  if (!hasHistory(profile)) return null;
  const { email } = accountIdentity(profile, env);
  if (!email) return null;
  let workspace = '';
  try { workspace = readJson(join(profile.home, 'auth.json'), {})?.tokens?.account_id ?? ''; } catch { /* the email is known */ }
  return `${email}\n${workspace}`;
}

const printOf = (salt, who) => createHash('sha256').update(`${salt}\n${who}`).digest('hex').slice(0, 32);

/** A mark of who numbers belong to, kept beside them: it tells no name, and two marks of one account differ. */
export function whoMark(who) { const salt = randomUUID(); return `${salt}:${printOf(salt, who)}`; }
/** Is this mark somebody else's? false when either is not known. */
export function otherWho(mark, who) {
  const [salt, print] = String(mark ?? '').split(':');
  return Boolean(who && print && print !== printOf(salt, who));
}

/** The key of an account. Somebody else signed in there: a new one, and the history of the one before goes. */
function idFor(cfg, name, who, { tidy = false } = {}) {
  const all = names(cfg);
  const known = Object.keys(all.accounts).length;
  // taken off the list by an ACVX that did not know this folder; only by settings read just now (a turn's are as old as it is)
  if (tidy) for (const old of Object.keys(all.accounts)) if (!cfg.profiles?.[old]) delete all.accounts[old];
  const was = Object.hasOwn(all.accounts, name) ? all.accounts[name] : null;
  const same = isId(was?.id) && was.who === printOf(was.salt, who);
  if (same && Object.keys(all.accounts).length === known) return was.id;
  const salt = randomUUID();
  const now = same ? was : { id: randomUUID(), salt, who: printOf(salt, who) };
  const accounts = { ...all.accounts, [name]: now };
  save(namesFile(cfg), { ...all, accounts });
  const kept = new Set(Object.values(accounts).map((a) => a.id));
  for (const f of readdirSync(historyDir(cfg))) if (isId(f.slice(0, -5)) && !kept.has(f.slice(0, -5))) rmSync(join(historyDir(cfg), f), { force: true });
  return now.id;
}

const samePeriod = (a, b) => a.windowId === b.windowId && a.plan === b.plan && Number.isFinite(a.resetAt) && Number.isFinite(b.resetAt) && Math.abs(a.resetAt - b.resetAt) <= SAME_RESET_MS;
const isShare = (n) => typeof n === 'number' && n >= 0 && n <= 100;

/** Without what is older than it may be kept, samples and turns alike: an account may go on with only one of the two. */
const inTime = (kept, now) => ({ ...kept, samples: kept.samples.filter((s) => s.fetchedAt > now - KEEP_MS), turns: kept.turns.filter((t) => t.at > now - KEEP_MS) });

/** In their order, one for each window and time; of a stretch where nothing moved its two ends. */
function thin(samples, now) {
  const seen = new Set();
  const open = new Map(); // window -> its last two that are kept
  const out = [];
  for (const s of [...samples].sort((a, b) => a.fetchedAt - b.fetchedAt)) {
    const key = `${s.windowId}\n${s.fetchedAt}`;
    if (!(s.fetchedAt > now - KEEP_MS) || seen.has(key)) continue;
    seen.add(key);
    const [a, b] = open.get(s.windowId) ?? [];
    const flat = a && b && [a, b].every((x) => x.usedPercent === s.usedPercent && samePeriod(x, s));
    if (flat) out[out.indexOf(b)] = s; else out.push(s);
    open.set(s.windowId, flat ? [a, s] : [b, s]);
  }
  return out.sort((a, b) => a.fetchedAt - b.fetchedAt).slice(-KEEP_SAMPLES);
}

function samplesOf(accountId, provider, quota) {
  const many = new Map();
  for (const w of quota.windows ?? []) many.set(w.name, (many.get(w.name) ?? 0) + 1);
  // two windows of one name cannot be told apart later
  return (quota.windows ?? []).filter((w) => w.name && many.get(w.name) === 1 && isShare(w.usedPercent)).map((w) => ({
    v: V, accountId, provider, windowId: String(w.name).slice(0, 40), resetAt: Number.isFinite(w.resetsAt) ? w.resetsAt : null,
    fetchedAt: quota.fetchedAt, usedPercent: w.usedPercent, plan: typeof quota.plan === 'string' ? quota.plan.slice(0, 40) : null,
  }));
}

/**
 * What a provider just answered for this account. `who`: signed in there when it was asked (whoOf); somebody else by
 * now, and it cannot be said whose numbers these are. Never throws; false: could not be written.
 */
export function recordSample(cfg, profile, quota, { who, env = process.env, now = Date.now() } = {}) {
  if (!historyOn(cfg) || !hasHistory(profile) || !who || !Number.isFinite(quota?.fetchedAt)) return null;
  try {
    if (whoOf(profile, env) !== who) return null;
    if (!samplesOf('', '', quota).length) return null;
    alone(cfg, () => {
      const id = idFor(cfg, profile.name, who, { tidy: true });
      const was = inTime(accountFile(cfg, id), now);
      save(fileOf(cfg, id), { ...was, samples: thin([...was.samples, ...samplesOf(id, profile.provider, quota)], now) });
    });
    unsaved.delete(spot(cfg, profile.name));
    return true;
  } catch {
    unsaved.set(spot(cfg, profile.name), { quota, who });
    return false;
  }
}

/** Write the sample again that could not be written; the provider is not asked. */
export function retrySample(cfg, profile, opts = {}) {
  const left = unsaved.get(spot(cfg, profile.name));
  return left ? recordSample(cfg, profile, left.quota, { ...opts, who: left.who }) : null;
}

/** A run of an agent on this account is over. Runs of one turn have one `turn`. `tokens`: as kept with the reply, null when the CLI gave none. */
export function recordTurn(cfg, profile, { turn, tokens, at = Date.now(), env = process.env } = {}) {
  if (!historyOn(cfg) || !hasHistory(profile)) return null;
  try {
    const who = whoOf(profile, env);
    if (!who) return null;
    const n = (x) => (Number.isFinite(x) && x >= 0 ? x : null);
    const told = tokens ? { input: n(tokens.input), cached: n(tokens.cached), output: n(tokens.output) } : null;
    alone(cfg, () => {
      const id = idFor(cfg, profile.name, who);
      const was = inTime(accountFile(cfg, id), at);
      save(fileOf(cfg, id), { ...was, turns: [...was.turns, { v: V, turn: String(turn || randomUUID()).slice(0, 80), at, tokens: told }].slice(-KEEP_TURNS) });
    });
    return true;
  } catch { return false; }
}

/**
 * What one window did, from the samples of one account. null: none of it.
 *   { from, to, first, last, delta, old, turns, tokens }   `delta` in points of the quota, as told by the provider
 * `to` alone (from: null) is a first mark with nothing before it to compare with. Going back from the newest sample
 * it ends at a reset, at a number that went down, at another plan, at one that does not say when its window ends, at
 * `since` (when keeping was turned on: turns before that are not known), and after a day.
 * `tokens`: null when a run in between did not say what it used.
 */
export function summarizeWindow({ samples = [], turns = [] } = {}, windowId, { now = Date.now(), since = 0 } = {}) {
  const seen = new Set();
  const own = samples.filter((s) => s.windowId === windowId && isShare(s.usedPercent) && Number.isFinite(s.fetchedAt) && s.fetchedAt <= now + AHEAD_MS && s.fetchedAt >= since
    && !seen.has(s.fetchedAt) && seen.add(s.fetchedAt)).sort((a, b) => a.fetchedAt - b.fetchedAt);
  const last = own.at(-1);
  if (!last) return null;
  let first = last;
  for (let i = own.length - 2; i >= 0; i -= 1) {
    const s = own[i];
    if (!samePeriod(s, last) || s.usedPercent > first.usedPercent || last.fetchedAt - s.fetchedAt > SPAN_MS || last.fetchedAt > last.resetAt) break;
    first = s;
  }
  const old = now - last.fetchedAt >= FRESH_MS || (Number.isFinite(last.resetAt) && last.resetAt <= now);
  if (first === last) return { from: null, to: last.fetchedAt, last: last.usedPercent, old };
  const between = turns.filter((t) => t.at > first.fetchedAt && t.at <= last.fetchedAt);
  const whole = between.every((t) => t.tokens && ['input', 'cached', 'output'].every((k) => Number.isFinite(t.tokens[k])));
  const sum = (k) => between.reduce((n, t) => n + t.tokens[k], 0);
  return {
    from: first.fetchedAt, to: last.fetchedAt, first: first.usedPercent, last: last.usedPercent, old,
    delta: Math.round((last.usedPercent - first.usedPercent) * 10) / 10,
    turns: new Set(between.map((t) => t.turn)).size,
    tokens: whole ? { input: sum('input'), cached: sum('cached'), output: sum('output') } : null,
  };
}

const read = new Map(); // file -> { key, value }: the page asks every few seconds
function cached(file, make) {
  const st = statSync(file, { throwIfNoEntry: false });
  if (!st) { read.delete(file); return make(); }
  const key = `${st.mtimeMs} ${st.size} ${st.ino}`;
  const was = read.get(file);
  if (was?.key === key) return was.value;
  const value = make();
  read.set(file, { key, value });
  return value;
}

/**
 * For the account's card: { on, supported, failed, windows: { [name]: summarizeWindow } }. Somebody else signed in there
 * (outside ACVX, say) and not asked about yet, or it cannot be told who: nothing, never the numbers of the one before.
 */
export function historyView(cfg, profile, quota, { env = process.env, now = Date.now() } = {}) {
  const view = { on: historyOn(cfg), supported: hasHistory(profile), failed: false, windows: {} };
  if (!view.on || !view.supported) return view;
  const who = whoOf(profile, env);
  if (!who) return view;
  view.failed = unsaved.get(spot(cfg, profile.name))?.who === who;
  try {
    const all = cached(namesFile(cfg), () => names(cfg)).accounts;
    const own = Object.hasOwn(all, profile.name) ? all[profile.name] : null;
    if (!isId(own?.id) || own.who !== printOf(own.salt, who)) return view;
    const { id } = own;
    const kept = cached(fileOf(cfg, id), () => accountFile(cfg, id));
    for (const w of quota?.windows ?? []) view.windows[w.name] = summarizeWindow(kept, w.name, { now, since: cfg.quotaHistory.since ?? 0 });
  } catch { view.failed = true; }
  return view;
}

/** On or off. What was kept stays when it is turned off; turned on again, what is shown begins anew. */
export function setHistory(cfg, on, now = Date.now()) {
  if (on === historyOn(cfg)) return cfg;
  cfg.quotaHistory = on ? { on: true, since: now } : { on: false };
  if (!on) for (const k of unsaved.keys()) if (k.startsWith(`${cfg.hub} `)) unsaved.delete(k);
  return cfg;
}

/** The account goes by another name. Never throws: the worst is that its history begins anew. */
export function renameHistory(cfg, from, to) {
  if (!existsSync(namesFile(cfg))) return;
  try {
    alone(cfg, () => {
      const all = names(cfg);
      if (!Object.hasOwn(all.accounts, from)) return;
      const { [from]: own, [to]: other, ...rest } = all.accounts;
      save(namesFile(cfg), { ...all, accounts: { ...rest, [to]: own } });
      if (isId(other?.id)) rmSync(fileOf(cfg, other.id), { force: true });
    });
  } catch { /* see above */ }
  unsaved.delete(spot(cfg, from));
}

/**
 * What is older than it may be kept, also where nobody writes any more: turned off, or an account that is not asked. A
 * file goes with the last of it; one that cannot be read, when nobody wrote to it for that long. Never throws.
 */
export function tidyHistory(cfg, now = Date.now()) {
  let all = [];
  try { all = readdirSync(historyDir(cfg)).filter((f) => f.endsWith('.json') && isId(f.slice(0, -5))); } catch { /* none */ }
  for (const f of all) {
    const file = join(historyDir(cfg), f);
    const look = () => {
      if (statSync(file).mtimeMs <= now - KEEP_MS) return { gone: true };
      const was = accountFile(cfg, f.slice(0, -5));
      const left = inTime(was, now);
      const n = left.samples.length + left.turns.length;
      return n === was.samples.length + was.turns.length ? null : { gone: n === 0, left };
    };
    try {
      if (look()) alone(cfg, () => { const r = look(); if (r?.gone) rmSync(file); else if (r) save(file, r.left); });
    } catch { /* in use, or of a later ACVX: the next time */ }
  }
}

/** Forget it: of one account, or all of it. Throws when something is still there. */
export function clearHistory(cfg, name = null) {
  for (const k of unsaved.keys()) if (name === null ? k.startsWith(`${cfg.hub} `) : k === spot(cfg, name)) unsaved.delete(k);
  if (!existsSync(historyDir(cfg))) return;
  alone(cfg, () => {
    if (name === null) {
      for (const f of readdirSync(historyDir(cfg))) if (/\.json(?:\.acm-tmp-.*)?$/.test(f)) rmSync(join(historyDir(cfg), f), { force: true });
      return;
    }
    const all = names(cfg);
    if (!Object.hasOwn(all.accounts, name)) return;
    const { [name]: gone, ...accounts } = all.accounts;
    if (isId(gone.id)) rmSync(fileOf(cfg, gone.id), { force: true });
    save(namesFile(cfg), { ...all, accounts });
  });
}
