import { existsSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { listProfiles, saveConfig } from './config.mjs';
import { PRIVATE, readJson, readJsonOr, writeFileAtomic, writeJsonAtomic } from './fsx.mjs';
import { claudeGlobalConfigFile } from './paths.mjs';
import { syncCopiedFiles } from './profiles.mjs';
import { resolveBin } from './spawnx.mjs';
import { npxCommand } from './npx-local.mjs';

/*
 * One MCP registry (acm.json -> mcp.servers) applied to every account of every platform.
 *  - Claude: user-scope `mcpServers` in the account's .claude.json. Servers the base account
 *    already has are mirrored to the other Claude accounts too.
 *  - Codex: a marked block in the account's config.toml. Other Codex accounts copy the base
 *    config.toml, so the base account's own servers come along.
 * acm only ever touches the servers it manages (tracked in .acm-mcp.json per account).
 */

const BLOCK_START = '# >>> acm managed mcp (acm mcp sync) >>>';
const BLOCK_END = '# <<< acm managed mcp <<<';


export function presetServer(name, cfg) {
  const port = cfg.chrome?.port ?? 9222;
  switch (name) {
    case 'chrome':
    case 'chrome-devtools':
      return { name: 'chrome-devtools', ...npxCommand('chrome-devtools-mcp@latest', [`--browser-url=http://127.0.0.1:${port}`]), targets: ['claude', 'codex'] };
    case 'playwright':
      return { name: 'playwright-cdp', ...npxCommand('@playwright/mcp@latest', ['--cdp-endpoint', `http://127.0.0.1:${port}`]), targets: ['claude', 'codex'] };
    case 'codex-agent': {
      const bin = resolveBin(cfg.providers.codex?.bin || 'codex');
      return { name: 'codex-agent', command: bin.command, args: [...bin.prefix, 'mcp-server'], targets: ['claude'] };
    }
    case 'claude-agent': {
      const bin = resolveBin(cfg.providers.claude?.bin || 'claude');
      return { name: 'claude-agent', command: bin.command, args: [...bin.prefix, 'mcp', 'serve'], targets: ['codex'] };
    }
    case 'desktop':
    case 'desktop-view': {
      // see and drive the Windows desktop (src/desktop-mcp.mjs); desktop-view: screenshots and window list only
      if (process.platform !== 'win32') throw new Error('Preset desktop chỉ chạy trên Windows');
      const server = join(dirname(fileURLToPath(import.meta.url)), 'desktop-mcp.mjs');
      return { name: 'desktop', command: process.execPath, args: [server], ...(name === 'desktop-view' ? { env: { ACM_DESKTOP_MODE: 'view' } } : {}), targets: ['claude', 'codex'] };
    }
    default:
      throw new Error(`Không có preset "${name}". Có: chrome, playwright, codex-agent, claude-agent, desktop, desktop-view`);
  }
}

export function addServer(cfg, server, env) {
  const { name, ...rest } = server;
  if (!/^[A-Za-z0-9_-]+$/.test(name)) throw new Error('Tên MCP chỉ gồm chữ, số, _ và -');
  if (!rest.command && !rest.url) throw new Error('Cần --command hoặc --url');
  cfg.mcp.servers[name] = { enabled: true, targets: ['claude', 'codex', 'gemini'], ...rest };
  saveConfig(cfg, env);
}

export function removeServer(cfg, name, env) {
  if (!cfg.mcp.servers[name]) throw new Error(`Không có MCP "${name}"`);
  // Removing one the library shared: remember it, so the automatic sharing does not bring it back.
  if (cfg.mcp.servers[name].imported) {
    const ignore = new Set(cfg.library?.ignoreMcp ?? []);
    ignore.add(name);
    cfg.library = { ...(cfg.library ?? {}), ignoreMcp: [...ignore] };
  }
  delete cfg.mcp.servers[name];
  saveConfig(cfg, env);
}

function managedFor(cfg, providerId) {
  return Object.entries(cfg.mcp.servers)
    .filter(([, s]) => s.enabled !== false && (s.targets ?? ['claude', 'codex']).includes(providerId));
}

function toClaude(s) {
  if (s.url) return { type: s.type ?? 'http', url: s.url, ...(s.headers ? { headers: s.headers } : {}) };
  return { type: 'stdio', command: s.command, args: s.args ?? [], env: s.env ?? {} };
}

function trackFile(profile) {
  return join(profile.home, '.acm-mcp.json');
}

function sameJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Apply registry (+ mirror base account servers) to one Claude account. Returns changed names. */
export function syncClaudeProfile(cfg, profile, baseProfile) {
  const file = claudeGlobalConfigFile(profile);
  if (!existsSync(file)) return { skipped: 'chưa có .claude.json (đăng nhập trước)' };
  const json = readJson(file, {});
  const servers = { ...(json.mcpServers ?? {}) };
  const tracked = readJsonOr(trackFile(profile), { claude: [] });
  const wanted = new Map(managedFor(cfg, 'claude').map(([n, s]) => [n, toClaude(s)]));
  if (baseProfile && !profile.base) {
    const baseJson = readJson(claudeGlobalConfigFile(baseProfile), {});
    for (const [n, s] of Object.entries(baseJson.mcpServers ?? {})) if (!wanted.has(n)) wanted.set(n, s);
  }
  const changed = [];
  for (const name of tracked.claude ?? []) {
    if (!wanted.has(name) && servers[name]) { delete servers[name]; changed.push(`-${name}`); }
  }
  const owned = [];
  for (const [name, def] of wanted) {
    const isOurs = (tracked.claude ?? []).includes(name);
    if (servers[name] && !isOurs) continue; // the user's own server with the same name wins
    owned.push(name);
    if (!sameJson(servers[name], def)) { servers[name] = def; changed.push(`+${name}`); }
  }
  if (changed.length) writeJsonAtomic(file, { ...readJson(file, {}), mcpServers: servers }, { mode: PRIVATE });
  if (!sameJson(tracked.claude ?? [], owned)) writeJsonAtomic(trackFile(profile), { ...tracked, claude: owned });
  return { changed };
}

function tomlKey(k) {
  return /^[A-Za-z0-9_-]+$/.test(k) ? k : JSON.stringify(k);
}

function tomlValue(v) {
  if (Array.isArray(v)) return `[${v.map(tomlValue).join(', ')}]`;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return JSON.stringify(String(v));
}

export function renderCodexBlock(entries) {
  if (entries.length === 0) return '';
  const lines = [BLOCK_START];
  for (const [name, s] of entries) {
    lines.push(`[mcp_servers.${tomlKey(name)}]`);
    if (s.url) lines.push(`url = ${tomlValue(s.url)}`);
    else {
      lines.push(`command = ${tomlValue(s.command)}`);
      lines.push(`args = ${tomlValue(s.args ?? [])}`);
    }
    // Codex-only settings carried over from a server imported from Codex (timeouts, env passthrough...)
    for (const [k, v] of Object.entries(s.codex ?? {})) if (/^[a-z_]+$/.test(k)) lines.push(`${k} = ${tomlValue(v)}`);
    if (s.env && Object.keys(s.env).length) {
      lines.push(`[mcp_servers.${tomlKey(name)}.env]`);
      for (const [k, v] of Object.entries(s.env)) lines.push(`${tomlKey(k)} = ${tomlValue(v)}`);
    }
    if (s.url && s.headers && Object.keys(s.headers).length) {
      lines.push(`[mcp_servers.${tomlKey(name)}.http_headers]`);
      for (const [k, v] of Object.entries(s.headers)) lines.push(`${tomlKey(k)} = ${tomlValue(v)}`);
    }
  }
  lines.push(BLOCK_END);
  return lines.join('\n');
}

export function stripCodexBlock(text) {
  const start = text.indexOf(BLOCK_START);
  if (start === -1) return text;
  const end = text.indexOf(BLOCK_END, start);
  const after = end === -1 ? '' : text.slice(end + BLOCK_END.length);
  return (text.slice(0, start).replace(/\s+$/, '') + after.replace(/^\s*\n/, '\n')).replace(/\s+$/, '') + '\n';
}

/** Server names the user's own config.toml already defines (outside our block). */
export function userCodexServers(text) {
  const out = new Set();
  for (const m of stripCodexBlock(text).matchAll(/^\s*\[mcp_servers\.(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))\]/gm)) out.add(m[1] ?? m[2] ?? m[3]);
  return out;
}

export function syncCodexProfile(cfg, profile) {
  const file = join(profile.home, 'config.toml');
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const own = userCodexServers(text);
  const entries = managedFor(cfg, 'codex').filter(([n]) => !own.has(n));
  if (entries.length === 0 && !text.includes(BLOCK_START)) return { changed: [] };
  const block = renderCodexBlock(entries);
  const base = stripCodexBlock(text).replace(/\s+$/, '');
  const next = block ? `${base}${base ? '\n\n' : ''}${block}\n` : (base ? `${base}\n` : '');
  if (next === text || (!text && !next)) return { changed: [] };
  writeFileAtomic(file, next, { mode: PRIVATE }); // a server's env and headers can hold tokens
  return { changed: entries.map(([n]) => `+${n}`), skipped: [...own].filter((n) => cfg.mcp.servers[n]) };
}

function syncGeminiProfile(cfg, profile) {
  const tracked = readJsonOr(trackFile(profile), {});
  const owned = new Set(tracked.gemini ?? []);
  const entries = managedFor(cfg, 'gemini');
  if (!entries.length && !owned.size) return { changed: [], skipped: [] };
  const file = join(profile.home, 'settings.json');
  const settings = readJson(file, {});
  const servers = { ...settings.mcpServers };
  const changed = [], skipped = [], names = [];
  for (const name of owned) {
    if (!entries.some(([n]) => n === name)) {
      delete servers[name];
      changed.push('-' + name);
    }
  }
  for (const [name, s] of entries) {
    if (!owned.has(name) && Object.hasOwn(servers, name)) { skipped.push(name); continue; }
    const def = s.url
      ? { [s.type === 'sse' ? 'url' : 'httpUrl']: s.url, ...(s.headers ? { headers: s.headers } : {}) }
      : { command: s.command, args: s.args ?? [], env: s.env ?? {} };
    if (!sameJson(servers[name], def)) changed.push('+' + name);
    servers[name] = def;
    names.push(name);
  }
  if (changed.length) writeJsonAtomic(file, { ...settings, mcpServers: servers }, { mode: PRIVATE });
  if (!sameJson(tracked.gemini ?? [], names)) writeJsonAtomic(trackFile(profile), { ...tracked, gemini: names });
  return { changed, skipped };
}

// Manual sync always runs. A repeated chat turn may skip an unchanged MCP registry.
const prepared = new Map();

function profileStamp(cfg, profile, base) {
  const files = [trackFile(profile)];
  if (profile.provider === 'claude') {
    files.push(claudeGlobalConfigFile(profile));
    if (base && !profile.base) files.push(claudeGlobalConfigFile(base));
  } else files.push(join(profile.home, profile.provider === 'codex' ? 'config.toml' : 'settings.json'));
  const stamps = files.map(file => {
    const st = statSync(file, { bigint: true, throwIfNoEntry: false });
    return [file, st && [st.ino, st.size, st.mtimeNs, st.ctimeNs].join(':')];
  });
  return createHash('sha256').update(JSON.stringify([cfg.mcp.servers, stamps])).digest('hex');
}

export function prepareProfile(cfg, profile, { forTurn = false } = {}) {
  // Local learning pilot borrows an installed CLI home. Its settings belong to the main instance.
  if (profile.pilotReference && profile.base) return { changed: [] };
  const base = listProfiles(cfg).find((p) => p.provider === profile.provider && p.base);
  syncCopiedFiles(cfg, profile, base);
  if (forTurn) {
    const key = JSON.stringify([profile.provider, profile.home, profile.name]);
    const stamp = profileStamp(cfg, profile, base);
    if (prepared.get(key) === stamp) return { changed: [] };
    const result = syncProfileServers(cfg, profile, base);
    if (Array.isArray(result.changed) && !result.changed.length) {
      if (prepared.size >= 64) prepared.delete(prepared.keys().next().value);
      prepared.set(key, stamp);
    }
    return result;
  }
  return syncProfileServers(cfg, profile, base);
}

function syncProfileServers(cfg, profile, base) {
  if (profile.provider === 'claude') return syncClaudeProfile(cfg, profile, base);
  if (profile.provider === 'gemini') return syncGeminiProfile(cfg, profile);
  // agy reads ~/.gemini/config/mcp_config.json, which the Antigravity app shares: acm leaves it alone
  if (profile.provider === 'agy') return { changed: [] };
  // ZCode keeps its MCP servers in ~/.zcode/cli/config.json, which the ZCode app owns
  if (profile.provider === 'zcli') return { changed: [] };
  return syncCodexProfile(cfg, profile);
}

export function syncAll(cfg) {
  const out = {};
  for (const p of listProfiles(cfg)) {
    try {
      out[p.name] = prepareProfile(cfg, p);
    } catch (error) {
      out[p.name] = { error: error.message };
    }
  }
  return out;
}
