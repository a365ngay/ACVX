import { copyFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';

import { copyOf, PRIVATE, readJson, readJsonOr, writeJsonAtomic } from './fsx.mjs';
import { acmHome, configFile, stateFile } from './paths.mjs';
import { modelEfforts } from './models.mjs';
import { BACKENDS, normalizeEffort, provider } from './providers.mjs';

export function defaultConfig(env = process.env) {
  return {
    version: 1,
    hub: join(acmHome(env), 'shared'),
    providers: {
      // keepWarm: a chat's claude process stays for its next message (about 2 s faster each), at most
      // `max` at once, each ended after `idleMinutes`. max 0 = off. A claude process holds its MCP
      // servers too: 200 MB alone, up to ~1 GB with several user-scope servers (Atlassian, Figma…).
      claude: { model: null, effort: null, permissionMode: 'acceptEdits', extraArgs: [], bin: null, keepWarm: { max: 3, idleMinutes: 5 } },
      // askApproval: Codex asks on acm's Allow / Deny card, as Claude does (codex-approvals.mjs)
      codex: { model: null, effort: null, sandbox: 'workspace-write', askApproval: false, extraArgs: [], bin: null, keepWarm: { max: 2, idleMinutes: 5 } },
      // permissionMode is Gemini CLI's --approval-mode: auto_edit edits files and asks (refuses,
      // headless) for commands, like Claude's acceptEdits; yolo does everything.
      gemini: { model: null, effort: null, permissionMode: 'auto_edit', extraArgs: [], bin: null },
      // permissionMode is agy's --mode (accept-edits, auto, plan) or "full" (--dangerously-skip-permissions).
      // Headless agy refuses what it would have asked and goes on.
      agy: { model: null, effort: null, permissionMode: 'accept-edits', extraArgs: [], bin: null },
      // permissionMode is ZCode's --mode (edit, plan, yolo); headless it refuses what it would have asked
      zcli: { model: null, effort: null, permissionMode: 'edit', extraArgs: [], bin: null },
    },
    profiles: {},
    pool: {
      // Profiles in the order acm tries them. Empty = every enabled profile, by `priority`.
      order: [],
      // priority: first available in order. least-used: lowest known quota usage first.
      strategy: 'priority',
      // Try the other accounts of the same platform before changing platform (keeps native history).
      preferSameProvider: true,
      // Allow failing over from Claude to Codex and back.
      crossProvider: true,
      // Skip an account whose known usage is at or above this percent.
      switchAtPercent: 98,
      // Cooldown when a limit is hit but the reset time is unknown.
      defaultCooldownMinutes: 60,
      // No account left: wait for quota and go on by itself (web/quota-wait.mjs), without the computer going to sleep meanwhile.
      autoContinue: false,
      keepAwake: true,
    },
    handoff: { maxChars: 16000 },
    // Agent team for every chat that does not choose for itself:
    //   off = always one agent, auto = the planner decides per message, always = every message as a team.
    // preset = the team template a chat starts from.
    team: { mode: 'off', preset: 'default' },
    chrome: { port: 9222, path: null },
    // lazy: Claude's stdio MCP servers start only when the agent first uses one (lazy-mcp.mjs);
    // eager: names that always start with the session.
    mcp: { servers: {}, lazy: true, eager: [] },
    // code mode (code/mode.mjs): the agent may run read-only code of its own over the project
    codeMode: { on: false },
    // the daily brief on the board (proactive/brief.mjs): nothing is written down for it until you turn it on
    brief: { on: false },
    // review packages (review/service.mjs): a turn's change, checked on a clean copy, for you to approve or return
    review: { on: false },
    // the Telegram bot (channels/bot.mjs). Its token is never in here
    telegram: { on: false },
    // what an agent says it did, held against what ACVX saw (claims.mjs). `gate`: it is asked, once, to prove what
    // does not hold: a turn more, so only when you turn it on
    claims: { on: true, gate: false },
  };
}

function mergeDefaults(base, value) {
  if (Array.isArray(base) || base === null || typeof base !== 'object') return value === undefined ? base : value;
  const out = { ...base };
  for (const [key, v] of Object.entries(value ?? {})) out[key] = key in base ? mergeDefaults(base[key], v) : v;
  return out;
}

/** Your accounts and settings. Damaged: the last good copy takes its place, and it stays beside it as .damaged. */
function readConfig(file) {
  try { return readJson(file, null); } catch (error) {
    let copy = null;
    if (error.damaged) try { copy = readJson(copyOf(file), null); } catch { /* damaged too */ }
    if (!copy) throw error; // never start over: the accounts would be gone
    try { renameSync(file, `${file}.damaged`); copyFileSync(copyOf(file), file); } catch { /* read from the copy again next time */ }
    return copy;
  }
}

/** At each start: an older ACVX, also one you went back to for a while, writes the file and not its copy. */
export function copyConfig(env = process.env) {
  const file = configFile(env);
  if (readConfig(file)) copyFileSync(file, copyOf(file));
}

export function loadConfig(env = process.env) {
  const raw = readConfig(configFile(env));
  if (!raw) return null;
  return mergeDefaults(defaultConfig(env), raw);
}

export function requireConfig(env = process.env) {
  const cfg = loadConfig(env);
  if (!cfg) throw new Error('Chưa khởi tạo. Chạy: acm init');
  return cfg;
}

export function saveConfig(cfg, env = process.env) {
  writeJsonAtomic(configFile(env), cfg, { mode: PRIVATE, copy: true }); // MCP servers can carry tokens
}

/** Quotas and pauses of the accounts: asked for again when the file is damaged. */
export function loadState(env = process.env) {
  return readJsonOr(stateFile(env), null) ?? { profiles: {} };
}

export function saveState(state, env = process.env) {
  writeJsonAtomic(stateFile(env), state);
}

/**
 * The state for a turn. It runs for minutes while other chats, the quota watcher and you write the same file:
 * refresh() takes in what they wrote, save() also writes, and only what this turn changed itself.
 * What cannot be written (a full disk) goes with the next save(): it does not make an answered turn a failed one.
 */
export function openState(env = process.env) {
  const state = loadState(env);
  let seen = structuredClone(state.profiles);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const refresh = () => {
    const now = loadState(env);
    const theirs = structuredClone(now.profiles);
    for (const [name, mine] of Object.entries(state.profiles)) {
      const before = seen[name];
      if (before && !now.profiles[name]) continue; // renamed or removed meanwhile
      for (const key of new Set([...Object.keys(mine), ...Object.keys(before ?? {})])) {
        // an empty value where there was none is only how a record starts
        if (same(mine[key], before?.[key]) || (!mine[key] && !before?.[key])) continue;
        now.profiles[name] ??= {};
        if (mine[key] === undefined) delete now.profiles[name][key]; else now.profiles[name][key] = mine[key];
      }
    }
    Object.assign(state, now);
    seen = theirs;
  };
  return { state, refresh, save() { refresh(); try { saveState(state, env); } catch (error) { if (error.code) return; throw error; } seen = structuredClone(state.profiles); } };
}

export function profileState(state, name) {
  state.profiles[name] ??= { cooldownUntil: 0, cooldownReason: null, quota: null, needsLogin: false };
  return state.profiles[name];
}

export function getProfile(cfg, name) {
  const p = cfg.profiles[name];
  if (!p) throw new Error(`Không có profile "${name}". Xem: acm profile list`);
  return { name, ...p };
}

export function listProfiles(cfg) {
  return Object.entries(cfg.profiles).map(([name, p]) => ({ name, ...p }));
}

/**
 * Permission modes, like the Claude app's, chosen per chat:
 *   ask   – ask before edits and commands      (Claude default,          Codex workspace-write)
 *   edits – edit files freely, ask for commands (Claude acceptEdits,     Codex workspace-write)
 *   plan  – read and plan, meant to change nothing (Claude plan,         Codex read-only)
 *   full  – do everything without asking        (Claude bypassPermissions, Codex danger-full-access)
 * Gemini CLI: default / auto_edit / plan / yolo (headless it refuses what it would have asked).
 * Antigravity CLI: accept-edits / plan / full; it has no ask-only mode, so "ask" runs as accept-edits
 * (commands still need approval, which headless refuses). ZCode: edit / plan / yolo, "ask" runs as edit.
 * Asking happens through acm's Allow / Deny card (Claude, and Codex with askApproval on). Else
 * Codex does not ask: its sandbox decides. No chat mode: the account/platform settings apply.
 * The same mode is not equally safe everywhere: see permissionGuarantees.
 */
export const PERMISSION_MODES = {
  ask: { claude: 'default', codex: 'workspace-write', gemini: 'default', agy: 'accept-edits', zcli: 'edit' },
  edits: { claude: 'acceptEdits', codex: 'workspace-write', gemini: 'auto_edit', agy: 'accept-edits', zcli: 'edit' },
  plan: { claude: 'plan', codex: 'read-only', gemini: 'plan', agy: 'plan', zcli: 'plan' },
  full: { claude: 'bypassPermissions', codex: 'danger-full-access', gemini: 'yolo', agy: 'full', zcli: 'yolo' },
};

/**
 * What really holds an agent back in each mode, for the labels in the app (GUARANTEES in app.js).
 * Checked against Claude Code 2.1, Codex 0.177, Gemini CLI 0.74, Antigravity CLI 1.6 and ZCode:
 *   ask, ask-commands    you are asked on acm's card
 *   ask-sandbox          Codex: you are asked, commands it trusts run in its sandbox
 *   sandbox-ask          Codex: works in its sandbox, asks to leave it
 *   sandbox              Codex: never asks, the system stops writes outside the project and temp folders
 *   sandbox-read         Codex: the system stops every write
 *   rules-ask            Claude's plan mode: its own rules, then your card
 *   rules                Gemini's and ZCode's plan mode: the CLI refuses tools that change things
 *   refuse-all, refuse-commands, as-edits   nobody can be asked, so the CLI refuses
 *   plan-open            Antigravity's plan mode: the CLI refuses edits, but headless approves its own plan
 *                        (Gemini CLI would too, and go on with yolo: gemini-policy.toml forbids it)
 *   none                 nothing
 */
export function permissionGuarantees(providerId, { askApproval = false } = {}) {
  const of = {
    claude: ['ask', 'ask-commands', 'rules-ask'],
    codex: askApproval ? ['ask-sandbox', 'sandbox-ask', 'sandbox-read'] : ['sandbox', 'sandbox', 'sandbox-read'],
    gemini: ['refuse-all', 'refuse-commands', 'rules'],
    agy: ['as-edits', 'refuse-commands', 'plan-open'],
    zcli: ['as-edits', 'refuse-commands', 'rules'],
  }[providerId];
  return of && { ask: of[0], edits: of[1], plan: of[2], full: 'none' };
}

export function permissionSettings(providerId, mode, permissionMode, sandbox) {
  const m = PERMISSION_MODES[mode];
  if (!m) return { permissionMode, sandbox };
  return providerId === 'codex' ? { permissionMode, sandbox: m.codex } : { permissionMode: m[providerId] ?? permissionMode, sandbox };
}

const WIDTH = ['plan', 'ask', 'edits', 'full'];
/** The narrower of the chat's mode and that of one step. null: whatever each account has set, `own` the widest of them. */
export const narrower = (chatMode, stepMode, own = 'full') => {
  const [chat, step] = [WIDTH.indexOf(chatMode ?? own), WIDTH.indexOf(stepMode)];
  return step >= 0 && step < chat ? stepMode : chatMode ?? null;
};
/**
 * The most a turn of this chat may do: kept with the chat (overrides.ceiling) when it does again what a workflow's
 * step did. `narrower` goes by what your accounts are set to on that day, and says null when none of them does more
 * than the step: the ceiling holds when one of them is set to more later. null: there is none.
 * It is not a mode: an account that is set to less keeps doing less. You lift it by choosing the chat's permission.
 */
export const ceilingOf = (overrides) => (WIDTH.includes(overrides?.ceiling) ? overrides.ceiling : null);
/** The ceiling of a chat that does a step again: that step's permission, or the ceiling it has when that is narrower. */
export function ceilingWith(overrides, stepMode) {
  const [had, step] = [WIDTH.indexOf(ceilingOf(overrides)), WIDTH.indexOf(stepMode)];
  return step < 0 ? ceilingOf(overrides) : had >= 0 && had < step ? WIDTH[had] : stepMode;
}
/** Which of the chat's modes these settings amount to. Unset is what the CLI does by itself: ask. */
export function modeOf(providerId, { permissionMode, sandbox }) {
  if (providerId === 'codex') return { 'read-only': 'plan', 'danger-full-access': 'full' }[sandbox] ?? 'edits';
  return WIDTH.find((m) => PERMISSION_MODES[m][providerId] === permissionMode) ?? (providerId === 'claude' && permissionMode ? 'edits' : 'ask');
}
/** The widest mode a turn of this chat would have with one of your accounts. */
export const widestMode = (cfg, overrides) => WIDTH[Math.max(0, ...listProfiles(cfg).map((p) => WIDTH.indexOf(modeOf(p.provider, resolveRunSettings(cfg, p, overrides)))))];
export const CEILING_NOTE = 'Chat này làm lại một bước của quy trình nên không làm nhiều hơn bước đó được phép, dù tài khoản được đặt quyền rộng hơn. Muốn khác, hãy chọn lại quyền cho chat.';
/** Does the chat's ceiling hold this account back, which by itself or by the chat's mode would do more? The ceiling then, else null. */
export function heldBack(cfg, profile, overrides = {}) {
  const top = ceilingOf(overrides);
  if (!top) return null;
  const { ceiling: _, ...free } = overrides;
  return WIDTH.indexOf(modeOf(profile.provider, resolveRunSettings(cfg, profile, free))) > WIDTH.indexOf(top) ? top : null;
}
/**
 * A platform on which 'ask' does not ask before each thing: what holds it instead ('sandbox': Codex without approvals
 * edits inside the project; 'as-edits': it edits files and refuses commands). null: it asks, or refuses.
 */
export function asksLess(cfg, providerId) {
  const g = permissionGuarantees(providerId, cfg.providers?.[providerId])?.ask;
  return ['sandbox', 'as-edits'].includes(g) ? g : null;
}
/**
 * The turn goes on with another account: that account's own settings must not allow more than the
 * one it began with. Returns the settings, and `kept`: the mode that was kept, when it had to be.
 */
export function keepWithin(from, to, mode) {
  const was = modeOf(from.provider, from.settings);
  const now = modeOf(to.provider, to.settings);
  // Codex has no mode that only asks: what it calls workspace-write is the narrowest that can work
  if (mode || WIDTH.indexOf(now) <= Math.max(WIDTH.indexOf(was), to.provider === 'codex' && was === 'ask' ? 2 : 0)) return { settings: to.settings, kept: null };
  return { settings: { ...to.settings, ...permissionSettings(to.provider, was, to.settings.permissionMode, to.settings.sandbox) }, kept: was };
}

/**
 * Model of an account that runs Claude Code on another service (GLM, DeepSeek…). Claude model ids
 * mean nothing there: the chat's or account's choice counts only when it is one of the service's
 * models or a Claude Code alias (opus / sonnet / haiku, mapped to the service's models); else the
 * service's default (its sonnet slot) applies.
 */
function backendModel(profile, overrides) {
  const b = BACKENDS[profile.backend];
  const ok = (m) => typeof m === 'string' && m && (/^(opus|sonnet|haiku|default)(\[1m\])?$/i.test(m) || !/^claude-/i.test(m));
  const byKind = overrides.byKind?.[profile.backend]?.model;
  for (const m of [byKind, overrides.byProvider?.claude?.model, profile.model]) {
    if (!ok(m)) continue;
    // a chat-wide Claude choice is only taken when it is an alias the service maps, or the service's own
    if (m === profile.model || m === byKind || /^(opus|sonnet|haiku)/i.test(m) || b?.models.some((x) => x.id === m)) return m;
  }
  return profile.model || null;
}

/**
 * Model and effort for one turn. Most specific wins:
 * chat override > profile (account) > provider (platform) > the CLI's own default (null).
 */
export function resolveRunSettings(cfg, profile, overrides = {}) {
  const prov = cfg.providers[profile.provider] ?? {};
  const pick = (key) => {
    // "cc-update-required-1" is Claude Code saying that a model needs a newer Claude Code, not a model
    return [overrides.byProvider?.[profile.provider]?.[key], profile[key], prov[key]].find((v) => v != null && !/^cc-update-required/.test(v)) ?? null;
  };
  provider(profile.provider);
  const own = permissionSettings(profile.provider, overrides.permission, pick('permissionMode'), pick('sandbox'));
  // the chat's ceiling holds whatever the chat or this account is set to
  const top = ceilingOf(overrides);
  const mode = top && WIDTH.indexOf(modeOf(profile.provider, own)) > WIDTH.indexOf(top) ? top : overrides.permission;
  return {
    model: profile.backend ? backendModel(profile, overrides) : pick('model'),
    // Clamp to what the chosen model accepts (e.g. older Codex models stop at max, not ultra).
    effort: normalizeEffort(profile.provider, pick('effort'), modelEfforts(cfg, profile.provider, pick('model')) ?? undefined),
    ...(mode === overrides.permission ? own : permissionSettings(profile.provider, mode, own.permissionMode, own.sandbox)),
    ...(profile.provider === 'codex' && prov.askApproval === true && !['plan', 'full'].includes(mode)
      ? { approvals: mode === 'ask' ? 'untrusted' : 'on-request' } : {}),
    extraArgs: [...(prov.extraArgs ?? []), ...(profile.extraArgs ?? [])],
  };
}
