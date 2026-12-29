import { join } from 'node:path';

import { PRIVATE, readJson, writeJsonAtomic } from './fsx.mjs';
import { fetchAgyQuota } from './agy.mjs';
import { readKeychainLogin } from './claude-keychain.mjs';

/* ---------- classify a failed turn ---------- */

const QUOTA_PATTERNS = [
  /usage limit/i,
  /limit reached/i,
  /hit your (usage )?limit/i,
  /out of (extra )?usage/i,
  /usage_limit_reached/i,
  /rate[_ ]limit(ed|_exceeded| exceeded)?/i,
  /quota/i,
  /too many requests/i,
  /\b429\b/,
  /credit balance is too low/i,
  /out of credits/i, // "Your workspace is out of credits. Add credits to continue."
  /add credits to continue/i,
  /insufficient_quota/i,
  /resource_exhausted/i,
  /insufficient (balance|account balance)/i,
  /402/,
];

const AUTH_PATTERNS = [
  /invalid api key/i,
  /please run \/login/i,
  /oauth token (has )?expired/i,
  /token (has )?expired/i,
  /authentication_error/i,
  /not (logged|signed) in/i,
  /\b401\b/,
  /unauthori[sz]ed/i,
  /refresh token/i,
  /please (log ?in|sign in)/i,
  /api key not valid/i,
  /please set an auth method/i,
  /authentication fails/i,
  /authentication required/i, // Antigravity CLI, signed out
  // Gemini CLI with a personal Google login since Google moved those accounts to Antigravity
  /no longer supported for gemini code assist/i,
];

/** @returns {'quota'|'auth'|null} */
export function classifyFailure(text) {
  if (!text) return null;
  if (QUOTA_PATTERNS.some((re) => re.test(text))) return 'quota';
  if (AUTH_PATTERNS.some((re) => re.test(text))) return 'auth';
  return null;
}

const UNIT_MS = { day: 86_400_000, hour: 3_600_000, hr: 3_600_000, minute: 60_000, min: 60_000, second: 1000, sec: 1000 };

function nextClockTime(hour, minute, ampm, now) {
  let h = hour % 12;
  if (ampm?.toLowerCase() === 'pm') h += 12;
  if (!ampm) h = hour;
  const d = new Date(now);
  d.setHours(h, minute, 0, 0);
  if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}

/** Best-effort reset time (ms) from a limit message, or null. */
export function parseResetAt(text, now = Date.now()) {
  if (!text) return null;
  const epoch = text.match(/\|(\d{10,13})\b/);
  if (epoch) return epoch[1].length === 13 ? Number(epoch[1]) : Number(epoch[1]) * 1000;
  const iso = text.match(/\b(20\d\d-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?)/);
  if (iso && /reset|again|until/i.test(text)) {
    const t = Date.parse(iso[1]);
    if (!Number.isNaN(t)) return t;
  }
  const rel = text.match(/(?:try again|resets?|available)\s+in\s+((?:\d+\s*(?:days?|hours?|hrs?|minutes?|mins?|seconds?|secs?)[\s,and]*)+)/i);
  if (rel) {
    let ms = 0;
    for (const m of rel[1].matchAll(/(\d+)\s*(day|hour|hr|minute|min|second|sec)/gi)) ms += Number(m[1]) * UNIT_MS[m[2].toLowerCase()];
    if (ms > 0) return now + ms;
  }
  const clock = text.match(/(?:resets?|try again)\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (clock && (clock[3] || clock[2])) return nextClockTime(Number(clock[1]), Number(clock[2] ?? 0), clock[3], now);
  return null;
}

/* ---------- live quota from the providers (same endpoints happier uses) ---------- */

async function getJson(url, headers, fetchImpl) {
  const res = await fetchImpl(url, { headers: { 'User-Agent': 'acm/0.1', Accept: 'application/json', ...headers } });
  const body = await res.text();
  if (!res.ok) {
    const kind = res.status === 401 || res.status === 403 ? 'auth' : res.status === 429 ? 'rate' : 'http';
    const error = new Error(`HTTP ${res.status}${body ? `: ${body.slice(0, 160)}` : ''}`);
    error.kind = kind;
    error.status = res.status;
    const ra = res.headers?.get?.('retry-after');
    if (ra) {
      const secs = Number(ra);
      const at = Number.isFinite(secs) ? Date.now() + secs * 1000 : Date.parse(ra);
      if (Number.isFinite(at)) error.retryAt = at;
    }
    throw error;
  }
  return JSON.parse(body);
}

const CLAUDE_WINDOWS = { five_hour: '5h', seven_day: 'tuần', seven_day_opus: 'tuần Opus', seven_day_sonnet: 'tuần Sonnet' };
const CLAUDE_LIMIT_KINDS = { session: '5h', weekly_all: 'tuần', weekly_opus: 'tuần Opus', weekly_sonnet: 'tuần Sonnet' };
const GROUP_LABEL = { session: '5h', weekly: 'tuần' };

/** Reset times arrive as 14:29:59.7; round to the minute like the Claude apps show them. */
const toMinute = (iso) => { const t = iso ? Date.parse(iso) : NaN; return Number.isFinite(t) ? Math.round(t / 60_000) * 60_000 : null; };

/** "weekly_scoped" limits carry a scope object such as { model: { display_name: 'Fable' }, surface: null }. */
function scopeLabel(scope) {
  if (!scope) return null;
  if (typeof scope === 'string') return scope;
  const name = (v) => (v == null ? null : typeof v === 'string' ? v : v.display_name ?? v.name ?? v.id ?? null);
  return [name(scope.model), name(scope.surface)].filter(Boolean).join(' · ') || null;
}

/** A number as a provider sends it, or null: an empty text, a list or `true` is not one, and nothing is used less than not at all. */
const amount = (v) => { const n = typeof v === 'string' && v.trim() ? Number(v) : v; return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null; };

/** Claude usage response -> windows. Prefers the newer `limits` list (has is_active), falls back to the keyed windows. */
export function claudeWindows(data) {
  const num = (...vals) => { for (const v of vals) { const n = amount(v); if (n !== null) return n; } return null; };
  if (Array.isArray(data?.limits) && data.limits.length) {
    // is_active marks the limit that currently binds, not whether the window has started.
    return data.limits.map((l) => {
      const used = num(l.percent_precise, l.percent);
      const scope = scopeLabel(l.scope);
      return {
        name: CLAUDE_LIMIT_KINDS[l.kind] ?? [GROUP_LABEL[l.group] ?? l.group ?? l.kind, scope].filter(Boolean).join(' '),
        usedPercent: used,
        resetsAt: toMinute(l.resets_at),
        active: used !== 0,
        binding: l.is_active === true,
      };
    });
  }
  const windows = [];
  for (const [key, label] of Object.entries(CLAUDE_WINDOWS)) {
    const w = data?.[key];
    if (!w || typeof w !== 'object') continue;
    const used = num(w.utilization_precise, w.utilization, w.utilization_pct);
    windows.push({ name: label, usedPercent: used, resetsAt: toMinute(w.resets_at), active: used !== 0 });
  }
  return windows;
}

/* ---------- Claude OAuth token refresh (same client + endpoint Claude Code uses) ---------- */

const CLAUDE_OAUTH_CLIENT_ID = '9d1c250a-e61b-44d9-88ed-5944d1962f5e';
// platform.claude.com is the current host; console.anthropic.com is the older one, kept as fallback.
const CLAUDE_TOKEN_URLS = ['https://platform.claude.com/v1/oauth/token', 'https://console.anthropic.com/v1/oauth/token'];
const REFRESH_EARLY_MS = 60_000;
const refreshing = new Map(); // home -> pending refresh, so parallel callers share one request

async function postToken(url, refreshToken, fetchImpl) {
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'User-Agent': 'acm/0.1', 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: CLAUDE_OAUTH_CLIENT_ID }),
  });
  const text = await res.text();
  if (!res.ok) {
    // 400/401 with invalid_grant: the refresh token itself is dead (rotated by another client or revoked).
    const dead = res.status === 400 || res.status === 401 || /invalid_grant/i.test(text);
    throw Object.assign(new Error(`làm mới token lỗi HTTP ${res.status}${text ? `: ${text.slice(0, 120)}` : ''}`), {
      kind: dead ? 'auth' : res.status === 429 ? 'rate' : 'http', status: res.status,
    });
  }
  return JSON.parse(text);
}

/**
 * Exchange the refresh token for a new access token and write it back to <home>/.credentials.json.
 * Re-reads the file first: if the CLI already refreshed it meanwhile, its token is used as is.
 * Every other field of the file (scopes, subscriptionType, MCP tokens, …) is preserved.
 */
export async function refreshClaudeToken(home, fetchImpl = fetch, now = Date.now()) {
  const path = join(home, '.credentials.json');
  const creds = readJson(path, null);
  const oauth = creds?.claudeAiOauth;
  if (oauth?.accessToken && !(oauth.expiresAt && oauth.expiresAt < now + REFRESH_EARLY_MS)) return oauth;
  if (!oauth?.refreshToken) throw Object.assign(new Error('token đã hết hạn và không có refresh token; bấm Đăng nhập lại'), { kind: 'auth' });
  let data;
  let lastError;
  for (const url of CLAUDE_TOKEN_URLS) {
    try {
      data = await postToken(url, oauth.refreshToken, fetchImpl);
      break;
    } catch (error) {
      lastError = error;
      if (error.kind === 'auth' && error.status !== 404) break; // a dead refresh token is dead on every host
    }
  }
  if (!data?.access_token) {
    const e = lastError ?? new Error('làm mới token: phản hồi thiếu access_token');
    if (e.kind === 'auth') e.message = `token Claude hết hạn và không làm mới được (${e.message}); bấm Đăng nhập lại`;
    throw e;
  }
  // The CLI may have refreshed the file while we waited: never overwrite a newer token with ours.
  const latest = readJson(path, null);
  const cur = latest?.claudeAiOauth;
  if (cur?.accessToken && cur.accessToken !== oauth.accessToken && !(cur.expiresAt && cur.expiresAt < Date.now() + REFRESH_EARLY_MS)) return cur;
  const next = {
    ...(cur ?? oauth),
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? oauth.refreshToken,
    expiresAt: Date.now() + Number(data.expires_in ?? 3600) * 1000,
    ...(data.scope ? { scopes: String(data.scope).split(/\s+/).filter(Boolean) } : {}),
  };
  writeJsonAtomic(path, { ...(latest ?? creds), claudeAiOauth: next }, { mode: PRIVATE });
  return next;
}

function freshClaudeOauth(home, fetchImpl) {
  let p = refreshing.get(home);
  if (!p) {
    p = refreshClaudeToken(home, fetchImpl).finally(() => refreshing.delete(home));
    refreshing.set(home, p);
  }
  return p;
}

/** `profile`: the account of this home; on macOS its sign-in is in the keychain, which Claude Code reads before the file. */
export async function fetchClaudeQuota(home, fetchImpl = fetch, profile = null) {
  const kept = profile ? (await readKeychainLogin(profile))?.claudeAiOauth : null;
  let oauth = kept?.accessToken ? kept : readJson(join(home, '.credentials.json'), null)?.claudeAiOauth;
  if (!oauth?.accessToken) throw Object.assign(new Error('chưa đăng nhập bằng tài khoản Claude (OAuth)'), { kind: 'auth' });
  if (oauth.expiresAt && oauth.expiresAt < Date.now() + REFRESH_EARLY_MS) {
    // Renewing makes the old refresh token useless, and the keychain entry is Claude Code's to write: doing it here would sign it out.
    if (oauth === kept) throw Object.assign(new Error('chờ Claude làm mới đăng nhập: quota có lại sau lượt chat tới'), { kind: 'expired' });
    oauth = await freshClaudeOauth(home, fetchImpl);
  }
  const data = await getJson('https://api.anthropic.com/api/oauth/usage', {
    Authorization: `Bearer ${oauth.accessToken}`,
    'anthropic-beta': 'oauth-2025-04-20',
  }, fetchImpl);
  const newFields = claudeNewFields(data);
  return { plan: oauth.subscriptionType ?? null, windows: claudeWindows(data), ...(newFields.length ? { newFields } : {}) };
}

// Fields of /api/oauth/usage that held data as of 12-2026; anything else that turns up is shown on the account
// card. Claude's "Limit resets" are in `cedar_ember`, sent only when asked for and only to Claude's own apps:
// ACVX, which says who it is, gets ineligible_reason "surface". The card links to claude.ai instead.
const KNOWN_CLAUDE_FIELDS = new Set(['five_hour', 'seven_day', 'harbor_lantern', 'extra_usage', 'limits', 'meter', 'spend',
  'member_dashboard_available', 'seven_day_breakdown', 'weekly_scoped_shares', 'usage_credits_settings_path']);

/** Unknown non-null top-level keys of a Claude usage response, with a short preview of each. */
export function claudeNewFields(data) {
  if (!data || typeof data !== 'object') return [];
  return Object.entries(data)
    .filter(([k, v]) => v != null && v !== false && !KNOWN_CLAUDE_FIELDS.has(k) && !k.startsWith('seven_day_'))
    .map(([k, v]) => ({ key: k, preview: JSON.stringify(v).slice(0, 300) }));
}

function codexWindow(name, w, now) {
  if (!w || typeof w !== 'object') return null;
  const used = amount(w.used_percent ?? w.usedPercent);
  let resetsAt = null;
  if (w.reset_at) resetsAt = Number(w.reset_at) * (Number(w.reset_at) < 1e12 ? 1000 : 1);
  else if (w.reset_after_seconds != null) resetsAt = now + Number(w.reset_after_seconds) * 1000;
  const secs = Number(w.limit_window_seconds);
  const label = Number.isFinite(secs) ? (secs >= 86_400 * 6 ? 'tuần' : secs >= 3600 ? `${Math.round(secs / 3600)}h` : name) : name;
  // Unused window: Codex reports a full window ahead, i.e. it has not started counting yet.
  const after = Number(w.reset_after_seconds);
  const active = !(used === 0 && Number.isFinite(secs) && Number.isFinite(after) && after >= secs - 120);
  return { name: label, usedPercent: used, resetsAt, active };
}

export async function fetchCodexQuota(home, fetchImpl = fetch, now = Date.now()) {
  const auth = readJson(join(home, 'auth.json'), null);
  const token = auth?.tokens?.access_token;
  if (!token) {
    if (auth?.OPENAI_API_KEY) return { plan: 'api-key', windows: [] };
    throw Object.assign(new Error('chưa đăng nhập bằng tài khoản ChatGPT'), { kind: 'auth' });
  }
  const data = await getJson('https://chatgpt.com/backend-api/wham/usage', {
    Authorization: `Bearer ${token}`,
    ...(auth.tokens.account_id ? { 'ChatGPT-Account-Id': auth.tokens.account_id } : {}),
  }, fetchImpl);
  const rl = data?.rate_limit ?? {};
  const windows = [codexWindow('primary', rl.primary_window, now), codexWindow('secondary', rl.secondary_window, now)].filter(Boolean);
  return { plan: data?.plan_type ?? null, windows, resetCredits: codexResetCredits(data?.rate_limit_reset_credits) };
}

/** ChatGPT "Đặt lại giới hạn sử dụng" passes: how many the account holds, and how many it could use right now. */
export function codexResetCredits(rc) {
  const available = Number(rc?.available_count);
  if (!Number.isFinite(available)) return null;
  const usable = Number(rc.applicable_available_count);
  return { available, usable: Number.isFinite(usable) ? usable : null };
}

/** Accounts with no usage endpoint acm can read: API keys (billed per use), Gemini CLI and ZCode. */
export function quotaUnsupported(profile) {
  return Boolean(profile.backend) || profile.provider === 'gemini' || profile.provider === 'zcli';
}

export function fetchQuota(profile, fetchImpl = fetch, cfg = null) {
  if (quotaUnsupported(profile)) {
    // nothing to ask: limits show up as errors when hit, and the account then waits its cooldown
    const note = profile.backend ? 'Trả theo lượng dùng: không có hạn mức để theo dõi'
      : profile.provider === 'zcli' ? 'ZCode không công bố hạn mức cho công cụ ngoài: xem trong ứng dụng ZCode; tự chuyển tài khoản khi gặp lỗi hết lượt'
        : 'Gemini CLI không công bố hạn mức: tự chuyển tài khoản khi gặp lỗi hết lượt';
    return Promise.resolve({ plan: profile.backend ? 'API key' : profile.provider === 'zcli' ? 'GLM Coding Plan' : null, windows: [], note });
  }
  if (profile.provider === 'agy') return fetchAgyQuota(cfg);
  return profile.provider === 'claude' ? fetchClaudeQuota(profile.home, fetchImpl, profile) : fetchCodexQuota(profile.home, fetchImpl);
}

/** The window that blocks this account at the given threshold, if any. */
export function blockingWindow(quota, switchAtPercent, now = Date.now()) {
  if (!quota?.windows?.length) return null;
  const blocking = quota.windows
    .filter((w) => w.usedPercent != null && w.usedPercent >= switchAtPercent && (!w.resetsAt || w.resetsAt > now))
    .sort((a, b) => (b.resetsAt ?? Infinity) - (a.resetsAt ?? Infinity));
  return blocking[0] ?? null;
}

export function maxUsed(quota) {
  const vals = (quota?.windows ?? []).map((w) => w.usedPercent).filter((v) => v != null);
  return vals.length ? Math.max(...vals) : null;
}
