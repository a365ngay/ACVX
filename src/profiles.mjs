import { existsSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { defaultConfig, getProfile, listProfiles, loadConfig, loadState, saveConfig, saveState } from './config.mjs';
import {
  PRIVATE, copyIfNewer, ensureDir, isLink, readJson, readJsonOr, writeJsonAtomic, linkDir, linkFile, linkTarget, lstatOrNull, makePrivate, mergeMoveDir, removeLink, sameFile,
} from './fsx.mjs';
import { acmHome, claudeGlobalConfigFile, configFile, defaultProviderHome } from './paths.mjs';
import { forgetSecret, nextPlace, openSecret, preopen, sealSecret, secretState } from './secret-store.mjs';
import { API_KEY_FILE, BACKENDS, PROVIDER_IDS, agentKind, homeEnvValue, kindLabel, loginFiles, provider } from './providers.mjs';
import { ensureCli } from './cli-install.mjs';
import { agyStatus } from './agy.mjs';
import { keychainHasLogin, runsAtDefaultHome } from './claude-keychain.mjs';
import { zcliEnv, zcliStatus } from './zcli.mjs';
import { clearHistory, renameHistory } from './quota-history.mjs';

const NAME_RE = /^[a-z0-9][a-z0-9._-]{0,40}$/i;

export function hubDir(cfg, providerId) {
  return join(cfg.hub, providerId);
}

function baseProfile(cfg, providerId) {
  return listProfiles(cfg).find((p) => p.provider === providerId && p.base) ?? null;
}

/**
 * Point the hub (the one shared path) at the base account's real data, without moving it.
 * hub/claude/projects -> ~/.claude/projects, hub/codex/sessions -> ~/.codex/sessions, ...
 */
function linkHubToBase(cfg, providerId, log) {
  const desc = provider(providerId);
  const base = baseProfile(cfg, providerId);
  const hub = ensureDir(hubDir(cfg, providerId));
  for (const entry of desc.sharedDirs) {
    const hubPath = join(hub, entry);
    if (lstatOrNull(hubPath)) continue;
    if (base) {
      const real = ensureDir(join(base.home, entry));
      linkDir(real, hubPath);
      log(`  hub ${providerId}/${entry} -> ${real}`);
    } else {
      ensureDir(hubPath);
    }
  }
  for (const entry of desc.sharedFiles) {
    const hubPath = join(hub, entry);
    if (lstatOrNull(hubPath)) continue;
    if (base && existsSync(join(base.home, entry))) {
      const mode = linkFile(join(base.home, entry), hubPath);
      log(`  hub ${providerId}/${entry} (${mode})`);
    }
  }
}

export function initAcm({ hub, adopt = true, env = process.env, log = console.log } = {}) {
  const existing = loadConfig(env);
  const cfg = existing ?? defaultConfig(env);
  if (hub) cfg.hub = resolve(hub);
  ensureDir(acmHome(env));
  ensureDir(cfg.hub);
  if (adopt) {
    for (const providerId of PROVIDER_IDS) {
      const home = defaultProviderHome(providerId, env);
      const name = `${providerId}-main`;
      if (!existsSync(home) || baseProfile(cfg, providerId)) continue;
      // one keyring sign-in for the whole computer: added on request only (Accounts → Add)
      if (provider(providerId).singleAccount) continue;
      // ~/.gemini is made by other tools too: adopt it only when it holds a Gemini CLI login
      if (providerId === 'gemini' && !homeHasLogin({ provider: providerId, home })) continue;
      cfg.profiles[name] = { provider: providerId, home, base: true, enabled: true, priority: { claude: 10, codex: 50 }[providerId] ?? 70 };
      log(`Nhận tài khoản đang đăng nhập sẵn: ${name} (${home})`);
    }
  }
  for (const providerId of PROVIDER_IDS) linkHubToBase(cfg, providerId, log);
  ensureDir(join(cfg.hub, 'chats'));
  ensureDir(join(cfg.hub, 'handoffs'));
  saveConfig(cfg, env);
  securePrivateFiles(cfg, env);
  return cfg;
}

/**
 * macOS and Linux: only the user may open acm's folder (accounts, chats, tokens) and every account's
 * sign-in files. Run at each start, because older versions left them readable by other users.
 */
export function securePrivateFiles(cfg, env = process.env) {
  if (process.platform === 'win32') return;
  makePrivate(acmHome(env));
  makePrivate(configFile(env));
  for (const profile of listProfiles(cfg)) {
    for (const name of provider(profile.provider).secrets ?? []) makePrivate(join(profile.home, name));
    if (profile.provider === 'claude') makePrivate(claudeGlobalConfigFile(profile, env));
  }
}

/**
 * Add an account. `kind` may be a platform (claude, codex, gemini) or an API backend run through
 * Claude Code (glm, deepseek, custom); `providerId` is the older way to name the platform.
 * An API key (and, for custom, the service address) can be given at once.
 */
function validateNewProfile(cfg, { name, providerId, kind, apiKey, baseUrl }) {
  if (!NAME_RE.test(name)) throw new Error('Tên profile chỉ gồm chữ, số, . _ - (tối đa 41 ký tự)');
  if (cfg.profiles[name]) throw new Error(`Profile "${name}" đã tồn tại`);
  const { provider: platform, backend } = agentKind(kind ?? providerId);
  const desc = provider(platform);
  if (desc.singleAccount) {
    const had = listProfiles(cfg).find((p) => p.provider === platform);
    if (had) throw new Error(`Máy này đã có tài khoản ${desc.label} (${had.name}). ${desc.label} chỉ giữ một đăng nhập cho mỗi người dùng máy tính: đăng nhập lại tài khoản đó để đổi tài khoản.`);
  }
  const url = backend ? cleanBaseUrl(baseUrl || BACKENDS[backend].baseUrl) : null;
  if (backend && !url) throw new Error('Cần địa chỉ API dạng https://… (ví dụ https://api.example.com/anthropic)');
  if (apiKey != null && apiKey !== '') checkApiKey(apiKey);
  return { platform, backend, desc, url };
}

// Validate before running an installer, then re-read config after the wait to preserve concurrent edits.
export async function addProfileWithCli(cfg, input, { env = process.env, log, ensure = ensureCli } = {}) {
  const { platform, desc } = validateNewProfile(cfg, input);
  const bin = cfg.providers[platform]?.bin || desc.bin;
  const ready = await ensure(platform, bin, { env, log });
  const current = loadConfig(env);
  if (!current) throw new Error('Không tìm thấy cấu hình ACM');
  if (ready !== bin && (current.providers[platform]?.bin || desc.bin) === bin) {
    current.providers[platform] = { ...current.providers[platform], bin: ready };
  }
  if (!input.apiKey || !sealsKeys(current)) return addProfile(current, input, { env, log });
  const { apiKey, ...rest } = input;
  const profile = addProfile(current, rest, { env, log });
  try { await saveApiKey(profile, apiKey, current); } catch (error) {
    const now = loadConfig(env);
    if (now?.profiles[input.name]?.home === profile.home) { delete now.profiles[input.name]; saveConfig(now, env); }
    throw error;
  }
  return profile;
}

export function addProfile(cfg, input, { env = process.env, log = console.log } = {}) {
  const { name, model, effort, priority, apiKey } = input;
  const { platform, backend, desc, url } = validateNewProfile(cfg, input);
  if (apiKey && sealsKeys(cfg)) throw new Error('Kho bí mật đang bật: API key phải đi qua saveApiKey'); // never through a file
  // a CLI with no home variable runs with its own data dir: the account just points there
  const home = desc.homeEnv ? join(acmHome(env), 'profiles', name, ...(desc.homeSub ? [desc.homeSub] : [])) : defaultProviderHome(platform, env);
  if (desc.homeEnv) ensureDir(home);
  const nextPriority = Math.max(0, ...listProfiles(cfg).map((p) => p.priority ?? 0)) + 10;
  cfg.profiles[name] = {
    provider: platform, home, base: false, enabled: true,
    priority: priority ?? nextPriority,
    ...(backend ? { backend, baseUrl: url } : {}),
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
  };
  saveConfig(cfg, env);
  linkProfile(cfg, name, { log });
  const profile = getProfile(cfg, name);
  if (apiKey) setApiKey(profile, apiKey);
  return profile;
}

/** https://host/path without a trailing slash or the /v1 the CLI adds itself; null when not a usable address. */
export function cleanBaseUrl(value) {
  const v = String(value ?? '').trim().replace(/\/+$/, '').replace(/\/v1$/i, '');
  try {
    const u = new URL(v);
    if (u.username || u.password || u.search || u.hash) return null;
    return u.protocol === 'https:' || (u.protocol === 'http:' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)) ? v : null;
  } catch {
    return null;
  }
}

const KEY_RE = /^[!-~]{8,400}$/;

export function checkApiKey(key) {
  const k = String(key ?? '').trim();
  if (!KEY_RE.test(k)) throw new Error('API key không hợp lệ (8–400 ký tự, không có khoảng trắng)');
  return k;
}

/**
 * Save an account's API key: its own file in the account home, never shared, copied or exported.
 * A key you enter goes through saveApiKey, which knows about the system's secret store.
 */
export function setApiKey(profile, key) {
  const k = checkApiKey(key);
  ensureDir(profile.home);
  const old = keyFile(profile);
  writeJsonAtomic(join(profile.home, API_KEY_FILE), { key: k, savedAt: new Date().toISOString() }, { mode: PRIVATE });
  if (old?.sealed) forgetKey(profile, old.sealed).catch(() => {});
  if (profile.provider === 'gemini') useGeminiKeyAuth(profile);
}

/**
 * Make Gemini CLI sign in with the account's API key. Headless, it takes the auth type saved in
 * settings.json before GEMINI_API_KEY, so an account once signed in with Google ("oauth-personal",
 * which Google no longer serves for personal accounts) would ignore the key. Other settings stay.
 * Returns true when the file was changed.
 */
export function useGeminiKeyAuth(profile) {
  if (profile.provider !== 'gemini' || profile.backend) return false;
  const file = join(profile.home, 'settings.json');
  const settings = readJson(file, null) ?? {};
  if (settings?.security?.auth?.selectedType === 'gemini-api-key') return false;
  settings.security = { ...(settings.security ?? {}), auth: { ...(settings.security?.auth ?? {}), selectedType: 'gemini-api-key' } };
  ensureDir(profile.home);
  writeJsonAtomic(file, settings);
  return true;
}

const keyFile = (profile) => readJsonOr(join(profile.home, API_KEY_FILE), null);
const plainKey = (f) => (typeof f?.key === 'string' && f.key ? f.key : null);

/** The account's API key; null when it has none or the system's secret store does not give it. */
export function readApiKey(profile) {
  const f = keyFile(profile);
  if (plainKey(f) || !f?.sealed) return plainKey(f);
  try { return openSecret(f.sealed); } catch { return null; }
}

/** Does it have a key? Without opening it. */
export function hasApiKey(profile) {
  const f = keyFile(profile);
  return Boolean(plainKey(f) || f?.sealed);
}

/** 'absent', 'available', 'unchecked', 'locked' or 'reentry' (see secretState). Having a key file does not mean it can be read. */
export function keyState(profile) {
  const f = keyFile(profile);
  return plainKey(f) ? 'available' : f?.sealed ? secretState(f.sealed) : 'absent';
}

/**
 * Delete the saved key of an account, from its file and the system's store. Only ACVX's own key:
 * a CLI's sign-in is not touched, nor a key another account still points at.
 */
export function deleteApiKey(cfg, profile) {
  const going = placing.then(async () => {
    const sealed = keyFile(profile)?.sealed;
    const shared = sealed?.id && listProfiles(cfg).some((p) => p.home !== profile.home && keyFile(p)?.sealed?.id === sealed.id);
    if (listProfiles(cfg).some((p) => p.home === profile.home)) throw new Error('Thư mục này còn một tài khoản khác dùng, nên key được giữ lại');
    rmSync(join(profile.home, API_KEY_FILE), { force: true });
    if (sealed && !shared) await forgetKey(profile, sealed);
  });
  placing = going.catch(() => {});
  return going;
}

/** Accounts whose key is still in a readable file although the store is on (it did not take it). */
export const keysLeftInFiles = (cfg) => (sealsKeys(cfg) ? listProfiles(cfg).filter((p) => plainKey(keyFile(p))).map((p) => p.name) : []);

/** The system's secret store is used for API keys (off unless you turn it on). */
export const sealsKeys = (cfg) => cfg.secretStore === 'os';

/**
 * Bring every saved API key to where the setting says: into the system's secret store, or back into
 * a file only you can read. A key is replaced only once its new place gave it back; one that does
 * not move stays where it was and is still read from there. One pass at a time; `current` gives the
 * config, read when the pass begins. Returns the accounts it did not work for: [{ name, message }].
 */
export function placeKeys(current) {
  const pass = placing.then(() => placeAll(typeof current === 'function' ? current() : current));
  placing = pass.catch(() => {});
  return pass;
}
let placing = Promise.resolve();

/*
 * What may have to come out of the store: { by, id } only, never a key. Written before a key goes in,
 * so a crash on the way leaves a trace; an entry goes when the store says it is gone.
 */
const CLEANUP_FILE = 'acvx-key-cleanup.json';
const UNDER_WAY_MS = 5 * 60_000; // longer than any save takes: another acvx may be in the middle of it

const leftovers = (profile) => { const l = readJson(join(profile.home, CLEANUP_FILE), null); return Array.isArray(l) ? l.filter((x) => x?.by && x.id) : []; };
function noteLeftover(profile, place, since = null) {
  if (!place?.id) return;
  const path = join(profile.home, CLEANUP_FILE);
  const rest = leftovers(profile).filter((x) => x.id !== place.id);
  if (since !== false) rest.push({ by: place.by, id: place.id, ...(since ? { since } : {}) });
  if (rest.length) writeJsonAtomic(path, rest, { mode: PRIVATE });
  else rmSync(path, { force: true });
}

/** Take one out of the store; what does not go now is remembered. */
async function forgetKey(profile, sealed) {
  const gone = await forgetSecret(sealed);
  try { if (sealed?.id) noteLeftover(profile, sealed, gone ? false : null); } catch { /* the folder cannot be written: the key file is what counts */ }
}

async function cleanLeftovers(profile) {
  for (const x of leftovers(profile)) {
    if (x.since && Date.now() - x.since < UNDER_WAY_MS) continue;
    if (keyFile(profile)?.sealed?.id === x.id) noteLeftover(profile, x, false); // it is the one in use
    else await forgetKey(profile, x);
  }
}

/**
 * Put `key` in the store, then the record (`next`) in the key file, if that still says `before`.
 * When anything fails the file is as it was and the store does not have the key.
 */
async function sealInto(profile, key, before, rest, { write = writeJsonAtomic, beforeWrite } = {}) {
  const path = join(profile.home, API_KEY_FILE);
  const place = nextPlace();
  if (place) noteLeftover(profile, place, Date.now());
  let sealed;
  try {
    sealed = await sealSecret(key, place?.id);
    beforeWrite?.();
    if (rawKeyFile(profile) !== before) throw new Error(`API key của ${profile.name ?? 'tài khoản'} vừa được đổi ở nơi khác, nên key này chưa được lưu`);
    write(path, { ...rest, sealed, tail: key.slice(-4) }, { mode: PRIVATE });
  } catch (error) {
    if (sealed ?? place) await forgetKey(profile, sealed ?? place);
    throw error;
  }
  if (place) try { noteLeftover(profile, place, false); } catch { /* cleanLeftovers sees that it is in use */ }
}

function rawKeyFile(profile) {
  try { return readFileSync(join(profile.home, API_KEY_FILE), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

/**
 * Save the API key you entered. With the system's secret store on it goes straight there and no file
 * ever holds it; when the store does not take it, this fails and the key from before stays in use.
 * One at a time with placeKeys. `current`: the config, or a function that gives it.
 */
export function saveApiKey(profile, key, current, opts = {}) {
  const k = checkApiKey(key);
  const saving = placing.then(async () => {
    if (!sealsKeys(typeof current === 'function' ? current() : current)) return setApiKey(profile, k);
    ensureDir(profile.home);
    const before = rawKeyFile(profile);
    const old = keyFile(profile)?.sealed;
    await sealInto(profile, k, before, { savedAt: new Date().toISOString() }, opts);
    if (old) await forgetKey(profile, old);
    if (profile.provider === 'gemini') useGeminiKeyAuth(profile);
  });
  placing = saving.catch(() => {});
  return saving;
}

async function placeAll(cfg) {
  const seal = sealsKeys(cfg);
  const problems = [];
  for (const profile of listProfiles(cfg)) {
    try {
      await cleanLeftovers(profile).catch(() => {}); // next time
      const before = rawKeyFile(profile);
      if (before === null) continue; // no key
      const f = JSON.parse(before);
      if (f.sealed) await preopen(f.sealed); // the next turn does not wait for it
      if (seal ? !plainKey(f) : !f.sealed) continue;
      const { key: _, sealed: from, tail: __, ...rest } = f;
      if (seal) await sealInto(profile, f.key, before, rest);
      else {
        const key = openSecret(from);
        if (rawKeyFile(profile) !== before) continue; // you saved another one meanwhile
        writeJsonAtomic(join(profile.home, API_KEY_FILE), { key, ...rest }, { mode: PRIVATE });
      }
      if (from) await forgetKey(profile, from);
    } catch (error) {
      problems.push({ name: profile.name, message: error instanceof SyntaxError ? 'file key hỏng' : error.message });
    }
  }
  return problems;
}

/** Accounts that can only sign in with an API key (no browser login). */
export const usesApiKey = (profile) => Boolean(profile?.backend);

/**
 * Make one account home share the hub: junction each shared dir, hard-link shared files,
 * copy config files from the base account. Anything the account already had is merged into the
 * hub first (nothing is deleted; conflicting copies go to hub/_conflicts/<profile>).
 */
export function linkProfile(cfg, name, { log = console.log } = {}) {
  const profile = getProfile(cfg, name);
  if (profile.base) return { linked: 0, note: 'base account: it is the hub source' };
  const desc = provider(profile.provider);
  const hub = hubDir(cfg, profile.provider);
  const base = baseProfile(cfg, profile.provider);
  let linked = 0;
  for (const entry of desc.sharedDirs) {
    const target = join(hub, entry);
    ensureDir(target);
    const here = join(profile.home, entry);
    const st = lstatOrNull(here);
    if (st?.isSymbolicLink()) {
      const current = linkTarget(here);
      if (current && resolve(current) === resolve(target)) continue;
      removeLink(here);
    } else if (st?.isDirectory()) {
      const report = mergeMoveDir(here, target, join(cfg.hub, '_conflicts', name, entry));
      if (report.moved || report.kept) log(`  ${name}/${entry}: nhập ${report.moved} file vào hub, ${report.kept} trùng (giữ bản đầy đủ hơn)`);
    } else if (st) {
      throw new Error(`${here} là file, cần là thư mục`);
    }
    if (!lstatOrNull(here)) {
      linkDir(target, here);
      linked += 1;
    }
  }
  for (const entry of desc.sharedFiles) {
    const target = join(hub, entry);
    const here = join(profile.home, entry);
    if (!existsSync(target)) continue;
    if (existsSync(here) && sameFile(here, target)) continue;
    if (existsSync(here)) {
      // Keep the account's own copy aside rather than lose it.
      const parking = join(cfg.hub, '_conflicts', name, `${entry}.${Date.now()}`);
      ensureDir(dirname(parking));
      renameSync(here, parking);
      log(`  ${name}/${entry}: bản riêng của tài khoản được cất ở ${parking}`);
    }
    const mode = linkFile(target, here);
    if (mode === 'copy') log(`  ! ${name}/${entry}: không tạo được hard link, đang dùng bản copy`);
    linked += 1;
  }
  if (base) syncCopiedFiles(cfg, profile, base);
  return { linked };
}

export function syncCopiedFiles(cfg, profile, base = baseProfile(cfg, profile.provider)) {
  if (!base || profile.base) return [];
  const copied = [];
  for (const entry of provider(profile.provider).copiedFiles) {
    if (copyIfNewer(join(base.home, entry), join(profile.home, entry))) copied.push(entry);
  }
  return copied;
}

export function removeProfile(cfg, name, { env = process.env } = {}) {
  const profile = getProfile(cfg, name);
  if (profile.base) throw new Error('Không xoá tài khoản gốc (base). Dùng: acm profile disable ' + name);
  // Unlink shared entries so no later cleanup of the folder can reach shared history.
  const desc = provider(profile.provider);
  for (const entry of desc.sharedDirs) {
    const here = join(profile.home, entry);
    if (isLink(here)) removeLink(here);
  }
  delete cfg.profiles[name];
  cfg.pool.order = cfg.pool.order.filter((n) => n !== name);
  saveConfig(cfg, env);
  try { clearHistory(cfg, name); } catch { /* gone with the next sample of any account (quota-history.mjs) */ }
  return profile.home;
}

/** Env for running a CLI as this account. The base account runs with the CLI's own default home. */
export function profileEnv(profile, env = process.env) {
  const desc = provider(profile.provider);
  const out = { ...env };
  if (!desc.homeEnv) { /* agy: one sign-in per computer user, nothing to point at */ }
  else if (runsAtDefaultHome(profile)) delete out[desc.homeEnv];
  else out[desc.homeEnv] = homeEnvValue(profile.provider, profile.home);
  if (profile.backend) Object.assign(out, backendEnv(profile));
  else if (profile.provider === 'zcli') Object.assign(out, zcliEnv(env));
  else if (profile.provider === 'gemini') {
    // signed in with an API key instead of Google: the key goes in for this run only
    const key = readApiKey(profile);
    if (key) out.GEMINI_API_KEY = key;
    else delete out.GEMINI_API_KEY;
  }
  for (const [k, v] of Object.entries(out)) if (v === undefined) delete out[k];
  return out;
}

const BACKEND_VARS = ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_DEFAULT_OPUS_MODEL', 'ANTHROPIC_DEFAULT_SONNET_MODEL', 'ANTHROPIC_DEFAULT_HAIKU_MODEL', 'CLAUDE_CODE_SUBAGENT_MODEL'];

/**
 * Claude Code pointed at an Anthropic-compatible service: its address, the account's key, and the
 * service's models in Claude Code's opus / sonnet / haiku slots (so aliases and subagents work).
 * The machine's own Anthropic key or cloud switches must not reach these runs.
 */
function backendEnv(profile) {
  const b = BACKENDS[profile.backend];
  if (!b) throw new Error(`${profile.name}: không rõ dịch vụ ${profile.backend}`);
  const out = { ...b.env };
  for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_MODEL', 'ANTHROPIC_SMALL_FAST_MODEL', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', ...BACKEND_VARS]) out[k] = undefined;
  out.ANTHROPIC_BASE_URL = profile.baseUrl || b.baseUrl;
  out.ANTHROPIC_AUTH_TOKEN = readApiKey(profile) ?? '';
  const slots = { ...b.slots, ...(profile.slots ?? {}) };
  // a custom service with one model: every slot uses it
  if (!slots.sonnet && profile.model) slots.opus = slots.sonnet = slots.haiku = profile.model;
  if (slots.opus) out.ANTHROPIC_DEFAULT_OPUS_MODEL = slots.opus;
  if (slots.sonnet) out.ANTHROPIC_DEFAULT_SONNET_MODEL = slots.sonnet;
  if (slots.haiku) {
    out.ANTHROPIC_DEFAULT_HAIKU_MODEL = slots.haiku;
    out.CLAUDE_CODE_SUBAGENT_MODEL = slots.haiku;
  }
  // no telemetry or update checks to Anthropic from an account that does not use it
  out.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = '1';
  return out;
}

export function doctor(cfg) {
  const problems = [];
  const ok = [];
  for (const profile of listProfiles(cfg)) {
    const desc = provider(profile.provider);
    if (!desc.homeEnv) {
      // agy / ZCode: one sign-in per computer user, outside acm's folders
      if (homeHasLogin(profile, cfg)) ok.push(`${profile.name}: đã đăng nhập ${desc.label}`);
      else problems.push(`${profile.name}: chưa đăng nhập ${desc.label}. Chạy: acm login ${profile.name}`);
      continue;
    }
    if (!existsSync(profile.home)) {
      problems.push(`${profile.name}: thiếu thư mục ${profile.home}`);
      continue;
    }
    if (!homeHasLogin(profile)) problems.push(`${profile.name}: chưa đăng nhập (thiếu ${(profile.backend ? [API_KEY_FILE] : loginFiles(profile.provider)).join(' hoặc ')}). Chạy: acm login ${profile.name}`);
    if (profile.base) {
      ok.push(`${profile.name}: tài khoản gốc`);
      continue;
    }
    const hub = hubDir(cfg, profile.provider);
    for (const entry of desc.sharedDirs) {
      const here = join(profile.home, entry);
      const target = linkTarget(here);
      if (!target || resolve(target) !== resolve(join(hub, entry))) problems.push(`${profile.name}/${entry}: chưa link về hub. Chạy: acm profile link ${profile.name}`);
    }
    for (const entry of desc.sharedFiles) {
      const here = join(profile.home, entry);
      const target = join(hub, entry);
      if (existsSync(target) && existsSync(here) && !sameFile(here, target)) {
        problems.push(`${profile.name}/${entry}: hard link bị tách (CLI đã ghi đè). Chạy: acm profile link ${profile.name}`);
      }
    }
    ok.push(`${profile.name}: ${desc.sharedDirs.length} thư mục dùng chung`);
  }
  for (const providerId of PROVIDER_IDS) {
    for (const entry of provider(providerId).sharedDirs) {
      const p = join(hubDir(cfg, providerId), entry);
      if (lstatOrNull(p) && !existsSync(p)) problems.push(`hub ${providerId}/${entry}: link hỏng`);
    }
  }
  return { ok, problems };
}

export function homeHasLogin(profile, cfg = null) {
  if (profile.provider === 'agy') return agyStatus(cfg ?? loadConfig()).loggedIn;
  if (profile.provider === 'zcli') return zcliStatus().loggedIn;
  // an API account needs its key: a browser login left in its folder would not be used
  const files = profile.backend ? [API_KEY_FILE] : loginFiles(profile.provider);
  const inFile = files.some((f) => {
    try {
      return statSync(join(profile.home, f)).size > 0;
    } catch {
      return false;
    }
  });
  return inFile || (profile.provider === 'claude' && !profile.backend && keychainHasLogin(profile));
}

/**
 * Which login an account home holds (email / plan), read from local files only, so the UI can tell
 * accounts apart. Nothing here leaves the machine.
 */
export function accountIdentity(profile, env = process.env) {
  try {
    if (profile.backend) {
      const f = keyFile(profile);
      const tail = plainKey(f)?.slice(-4) ?? f?.tail;
      return { email: null, org: `${kindLabel(profile)} · API key${tail ? ` …${tail}` : ''}` };
    }
    if (profile.provider === 'agy') {
      const s = agyStatus(loadConfig(env), { env });
      return { email: s.email, org: s.loggedIn ? 'Google' : null };
    }
    if (profile.provider === 'zcli') {
      // the sign-in is encrypted by the OS: only its region is known, not the email
      const s = zcliStatus(env);
      return { email: null, org: s.region };
    }
    if (profile.provider === 'gemini') {
      const accounts = readJson(join(profile.home, 'google_accounts.json'), {});
      if (typeof accounts.active === 'string' && accounts.active) return { email: accounts.active, org: 'Google' };
      return { email: null, org: hasApiKey(profile) ? 'Gemini API key' : null };
    }
    if (profile.provider === 'claude') {
      const json = readJson(claudeGlobalConfigFile(profile, env), {});
      const a = json.oauthAccount ?? {};
      return { email: a.emailAddress ?? null, org: a.organizationName ?? null };
    }
    const auth = readJson(join(profile.home, 'auth.json'), {});
    const idToken = auth.tokens?.id_token;
    if (typeof idToken === 'string' && idToken.split('.').length === 3) {
      const payload = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8'));
      const plan = payload['https://api.openai.com/auth']?.chatgpt_plan_type ?? null;
      return { email: payload.email ?? null, org: plan };
    }
    return { email: null, org: auth.OPENAI_API_KEY ? 'API key' : null };
  } catch {
    return { email: null, org: null };
  }
}

export function validProfileName(name) {
  return NAME_RE.test(String(name ?? ''));
}

/**
 * Rename an account. Only the name changes: its login folder stays where it is (the path is kept
 * in the config), so nothing on disk moves. Config, quota state, pool order and every chat that
 * points at the account follow the new name; past messages keep the name they were written under.
 */
export function renameProfile(cfg, oldName, newName, { env = process.env } = {}) {
  getProfile(cfg, oldName);
  const next = String(newName ?? '').trim();
  if (!NAME_RE.test(next)) throw new Error('Tên mới chỉ gồm chữ, số, . _ - (tối đa 41 ký tự)');
  if (next === oldName) return cfg.profiles[oldName];
  if (cfg.profiles[next]) throw new Error(`Đã có tài khoản tên "${next}"`);
  // Rebuild to keep the original order of accounts in the file.
  cfg.profiles = Object.fromEntries(Object.entries(cfg.profiles).map(([k, v]) => [k === oldName ? next : k, v]));
  cfg.pool.order = (cfg.pool.order ?? []).map((n) => (n === oldName ? next : n));
  saveConfig(cfg, env);
  renameHistory(cfg, oldName, next);

  const st = loadState(env);
  if (st.profiles?.[oldName]) {
    st.profiles[next] = st.profiles[oldName];
    delete st.profiles[oldName];
    saveState(st, env);
  }
  const chatsDir = join(cfg.hub, 'chats');
  let chats = 0;
  if (existsSync(chatsDir)) {
    for (const f of readdirSync(chatsDir).filter((x) => x.endsWith('.json'))) {
      const file = join(chatsDir, f);
      const chat = readJsonOr(file, null);
      if (chat?.current === oldName) {
        chat.current = next;
        writeJsonAtomic(file, chat);
        chats += 1;
      }
    }
  }
  return { name: next, chats };
}
