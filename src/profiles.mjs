import { existsSync, readdirSync, renameSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { defaultConfig, getProfile, listProfiles, loadConfig, loadState, saveConfig, saveState } from './config.mjs';
import {
  copyIfNewer, ensureDir, isLink, readJson, writeJsonAtomic, linkDir, linkFile, linkTarget, lstatOrNull, mergeMoveDir, removeLink, sameFile,
} from './fsx.mjs';
import { acmHome, claudeGlobalConfigFile, defaultProviderHome } from './paths.mjs';
import { PROVIDER_IDS, provider } from './providers.mjs';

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
      cfg.profiles[name] = { provider: providerId, home, base: true, enabled: true, priority: providerId === 'claude' ? 10 : 50 };
      log(`Nhận tài khoản đang đăng nhập sẵn: ${name} (${home})`);
    }
  }
  for (const providerId of PROVIDER_IDS) linkHubToBase(cfg, providerId, log);
  ensureDir(join(cfg.hub, 'chats'));
  ensureDir(join(cfg.hub, 'handoffs'));
  saveConfig(cfg, env);
  return cfg;
}

export function addProfile(cfg, { name, providerId, model, effort, priority }, { env = process.env, log = console.log } = {}) {
  if (!NAME_RE.test(name)) throw new Error('Tên profile chỉ gồm chữ, số, . _ - (tối đa 41 ký tự)');
  if (cfg.profiles[name]) throw new Error(`Profile "${name}" đã tồn tại`);
  provider(providerId);
  const home = join(acmHome(env), 'profiles', name);
  ensureDir(home);
  const nextPriority = Math.max(0, ...listProfiles(cfg).map((p) => p.priority ?? 0)) + 10;
  cfg.profiles[name] = {
    provider: providerId, home, base: false, enabled: true,
    priority: priority ?? nextPriority,
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
  };
  saveConfig(cfg, env);
  linkProfile(cfg, name, { log });
  return getProfile(cfg, name);
}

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
  return profile.home;
}

/** Env for running a CLI as this account. The base account runs with the CLI's own default home. */
export function profileEnv(profile, env = process.env) {
  const desc = provider(profile.provider);
  const out = { ...env };
  if (profile.base) delete out[desc.homeEnv];
  else out[desc.homeEnv] = profile.home;
  return out;
}

export function doctor(cfg) {
  const problems = [];
  const ok = [];
  for (const profile of listProfiles(cfg)) {
    if (!existsSync(profile.home)) {
      problems.push(`${profile.name}: thiếu thư mục ${profile.home}`);
      continue;
    }
    const desc = provider(profile.provider);
    const secret = desc.secrets[0];
    if (!existsSync(join(profile.home, secret))) problems.push(`${profile.name}: chưa đăng nhập (thiếu ${secret}). Chạy: acm login ${profile.name}`);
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

export function homeHasLogin(profile) {
  const secret = provider(profile.provider).secrets[0];
  try {
    return statSync(join(profile.home, secret)).size > 0;
  } catch {
    return false;
  }
}

/**
 * Which login an account home holds (email / plan), read from local files only, so the UI can tell
 * accounts apart. Nothing here leaves the machine.
 */
export function accountIdentity(profile, env = process.env) {
  try {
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
      const chat = readJson(file, null);
      if (chat?.current === oldName) {
        chat.current = next;
        writeJsonAtomic(file, chat);
        chats += 1;
      }
    }
  }
  return { name: next, chats };
}
