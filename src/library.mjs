import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, resolve } from 'node:path';

import { listProfiles, saveConfig } from './config.mjs';
import { linkDir, lstatOrNull, readJson, readJsonOr, removeLink, writeJsonAtomic } from './fsx.mjs';
import { isDesktopDef, stripCodexBlock, syncAll } from './mcp.mjs';
import { acmHome, claudeGlobalConfigFile } from './paths.mjs';
import { hubDir } from './profiles.mjs';
import { resolveBin } from './spawnx.mjs';
import { parseToml } from './toml-lite.mjs';

/*
 * The library: skills and MCP servers already installed in Claude Code and Codex, made usable by
 * every account of both platforms without installing anything again.
 *
 *  - Skills (SKILL.md folders, same format on both platforms) are linked (junction) into the
 *    other platform's shared skills folder. Codex also reads ~/.agents/skills itself; Claude does
 *    not, so those are linked for Claude too. Links acm made are recorded so they can be undone.
 *  - MCP servers found on one platform are added to the acm registry for the other platform(s);
 *    `acm mcp sync` then writes them into every account (Claude .claude.json, Codex config.toml).
 *
 * Every item is checked first. What acm cannot fix by itself (a missing program, a missing config
 * file, an OAuth sign-in) is reported with what to do, and is not copied while broken.
 */

const APP_INTERNAL = /\\WindowsApps\\|OpenAI\.Codex_|[\\/]Claude[\\/]app-\d|AnthropicClaude/i;

export function agentsSkillsDir(env = process.env) {
  return resolve(env.ACM_AGENTS_SKILLS || join(homedir(), '.agents', 'skills'));
}

function manifestFile(env) {
  return join(acmHome(env), 'library.json');
}

function readManifest(env) {
  return readJsonOr(manifestFile(env), { links: [] }) ?? { links: [] };
}

/* ---------------- skills ---------------- */

function frontmatter(text) {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return {};
  const out = {};
  let lastKey = null;
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (kv) {
      lastKey = kv[1];
      const v = kv[2].trim();
      out[lastKey] = /^[>|][-+]?$/.test(v) ? '' : v.replace(/^["']|["']$/g, '').trim();
    } else if (lastKey && /^\s+\S/.test(line)) {
      out[lastKey] = `${out[lastKey]} ${line.trim()}`.trim(); // folded value
    }
  }
  return out;
}

function readSkill(dir, name, source) {
  const path = join(dir, name);
  const st = lstatOrNull(path);
  if (!st) return null;
  const isLinked = st.isSymbolicLink();
  let real = null;
  try { real = realpathSync(path); } catch { /* broken link */ }
  const skill = { name, source, path, real, linked: isLinked, problems: [] };
  if (!real) {
    skill.problems.push({ level: 'error', text: 'Liên kết hỏng: thư mục skill gốc không còn. Cần cài lại skill này.' });
    return skill;
  }
  if (!statSync(real).isDirectory()) return null;
  const file = join(real, 'SKILL.md');
  if (!existsSync(file)) return { ...skill, notSkill: true };
  const meta = frontmatter(readFileSync(file, 'utf8'));
  skill.title = meta.name || name;
  skill.description = meta.description || '';
  if (!meta.description) skill.problems.push({ level: 'warn', text: 'SKILL.md thiếu "description": agent có thể không tự chọn được skill này.' });
  else if (meta.description.length > 1024) skill.problems.push({ level: 'warn', text: `description dài ${meta.description.length} ký tự (> 1024): Codex có thể bỏ qua skill này.` });
  return skill;
}

function listSkillDir(dir, source) {
  if (!dir || !existsSync(dir)) return [];
  let names;
  try { names = readdirSync(dir); } catch { return []; }
  return names.filter((n) => !n.startsWith('.')).map((n) => readSkill(dir, n, source)).filter((s) => s && !s.notSkill);
}

function skillDirs(cfg, env) {
  return {
    claude: join(hubDir(cfg, 'claude'), 'skills'),
    codex: join(hubDir(cfg, 'codex'), 'skills'),
    gemini: join(hubDir(cfg, 'gemini'), 'skills'),
    agents: agentsSkillsDir(env),
  };
}

/** Skill names that installed Claude Code plugins already provide (as plugin:skill). */
function claudePluginSkills(cfg) {
  const names = new Set();
  const base = baseOf(cfg, 'claude');
  if (!base) return names;
  const installed = readJson(join(base.home, 'plugins', 'installed_plugins.json'), {}) ?? {};
  for (const entries of Object.values(installed.plugins ?? {})) {
    for (const e of Array.isArray(entries) ? entries : []) {
      const dir = e?.installPath && join(e.installPath, 'skills');
      if (!dir || !existsSync(dir)) continue;
      try { for (const n of readdirSync(dir)) names.add(n); } catch { /* unreadable plugin */ }
    }
  }
  return names;
}

/** Which skill folders each platform reads by itself. */
const SEES = { claude: ['claude'], codex: ['codex', 'agents'], gemini: ['gemini', 'agents'] };

function sameContent(a, b) {
  try {
    return readFileSync(join(a, 'SKILL.md'), 'utf8') === readFileSync(join(b, 'SKILL.md'), 'utf8');
  } catch {
    return false;
  }
}

export function scanSkills(cfg, env = process.env) {
  const dirs = skillDirs(cfg, env);
  const found = { claude: listSkillDir(dirs.claude, 'claude'), codex: listSkillDir(dirs.codex, 'codex'), agents: listSkillDir(dirs.agents, 'agents') };
  const manifest = readManifest(env);
  if (listProfiles(cfg).some(p => p.provider === 'gemini')) found.gemini = listSkillDir(dirs.gemini, 'gemini');
  const key = (path) => (process.platform === 'linux' ? path : path.toLowerCase());
  const ours = new Set(manifest.links.map((l) => key(resolve(l.path))));
  const byName = new Map();
  for (const [source, list] of Object.entries(found)) {
    for (const s of list) {
      if (ours.has(key(resolve(s.path)))) continue; // a link acm made: not an origin
      if (!byName.has(s.name)) byName.set(s.name, { name: s.name, copies: [] });
      byName.get(s.name).copies.push(s);
    }
  }
  const plugin = claudePluginSkills(cfg);
  const visible = (platform, name) => (platform === 'claude' && plugin.has(name))
    || SEES[platform].some((src) => found[src].some((s) => s.name === name));
  const items = [];
  for (const { name, copies } of byName.values()) {
    const origin = copies.find((c) => c.real && !c.problems.some((p) => p.level === 'error')) ?? copies[0];
    const item = {
      name, title: origin.title ?? name, description: origin.description ?? '', origin: origin.source,
      real: origin.real, sources: [...new Set(copies.map((c) => c.source))],
      platforms: { claude: visible('claude', name), codex: visible('codex', name), ...(found.gemini ? { gemini: visible('gemini', name) } : {}) },
      problems: [...new Set(copies.flatMap((c) => c.problems.map((p) => JSON.stringify(p))))].map((p) => JSON.parse(p)),
      sharedByAcm: manifest.links.some((l) => basename(l.path) === name),
    };
    const reals = [...new Set(copies.filter((c) => c.real).map((c) => key(c.real)))];
    if (reals.length > 1 && !copies.filter((c) => c.real).every((c) => sameContent(c.real, origin.real))) {
      item.problems.push({ level: 'info', text: `Có ${reals.length} bản khác nội dung cùng tên (${copies.map((c) => c.source).join(', ')}); mỗi nền tảng giữ bản của mình.` });
    }
    item.missing = Object.entries(item.platforms).filter(([, v]) => !v).map(([k]) => k);
    item.canShare = item.missing.length > 0 && !!origin.real && !item.problems.some((p) => p.level === 'error');
    items.push(item);
  }
  return { dirs, items: items.sort((a, b) => a.name.localeCompare(b.name)) };
}

/* ---------------- MCP ---------------- */

function fromClaude(def) {
  if (def.url) return { url: def.url, type: def.type ?? 'http', ...(def.headers ? { headers: def.headers } : {}) };
  return { command: def.command, args: def.args ?? [], ...(def.env && Object.keys(def.env).length ? { env: def.env } : {}) };
}

function fromCodex(def) {
  const s = def.url
    ? { url: def.url, type: 'http', ...(def.http_headers ? { headers: def.http_headers } : {}) }
    : { command: def.command, args: def.args ?? [], ...(def.env && Object.keys(def.env).length ? { env: def.env } : {}) };
  const codex = {};
  for (const k of ['startup_timeout_sec', 'tool_timeout_sec', 'env_vars', 'bearer_token_env_var', 'enabled_tools', 'disabled_tools']) {
    if (def[k] !== undefined) codex[k] = def[k];
  }
  if (Object.keys(codex).length) s.codex = codex;
  if (def.enabled === false) s.enabled = false;
  return s;
}

function baseOf(cfg, provider) {
  return listProfiles(cfg).find((p) => p.provider === provider && p.base) ?? null;
}

/** MCP servers each platform already has (outside what acm manages), from the base accounts. */
export function installedServers(cfg, env = process.env) {
  const out = { claude: {}, codex: {} };
  const claude = baseOf(cfg, 'claude');
  if (claude) {
    const json = readJson(claudeGlobalConfigFile(claude, env), {}) ?? {};
    const managed = new Set(readJson(join(claude.home, '.acm-mcp.json'), { claude: [] })?.claude ?? []);
    for (const [name, def] of Object.entries(json.mcpServers ?? {})) if (!managed.has(name)) out.claude[name] = fromClaude(def);
  }
  const codex = baseOf(cfg, 'codex');
  if (codex) {
    const file = join(codex.home, 'config.toml');
    if (existsSync(file)) {
      let parsed = {};
      try { parsed = parseToml(stripCodexBlock(readFileSync(file, 'utf8'))); } catch { /* unreadable: nothing found */ }
      for (const [name, def] of Object.entries(parsed.mcp_servers ?? {})) if (def && typeof def === 'object') out.codex[name] = fromCodex(def);
    }
  }
  return out;
}

const SHELLS = new Set(['cmd', 'cmd.exe', 'powershell', 'powershell.exe', 'pwsh', 'pwsh.exe', 'bash', 'sh']);

function commandExists(cmd, env) {
  if (!cmd) return false;
  if (isAbsolute(cmd) || /[\\/]/.test(cmd)) return existsSync(cmd);
  try { resolveBin(cmd, env); return true; } catch { return false; }
}

/** Problems that stop a server from working on the other platform. Never prints env values. */
export function checkServer(name, s, env = process.env) {
  const problems = [];
  // the screen, mouse and keyboard of this computer: never handed to another platform by the way (mcp.mjs addPreset asks)
  if (isDesktopDef(s)) problems.push({ level: 'skip', text: 'Server nhìn hoặc điều khiển desktop: không tự chép sang nền tảng khác. Muốn dùng, thêm bằng preset desktop trong Cài đặt và xác nhận quyền.' });
  const where = [s.command, ...(s.args ?? [])].join(' ');
  if (APP_INTERNAL.test(where) || Object.keys(s.env ?? {}).some((k) => /^(BROWSER_USE_|SKY_CUA_|NODE_REPL_)/.test(k))) {
    problems.push({ level: 'skip', text: 'Server nội bộ của ứng dụng desktop (gắn với phiên bản app, cần biến môi trường app cấp). Chỉ dùng được trong app đó, không chép sang.' });
    return problems;
  }
  if (s.url) {
    problems.push({ level: 'action', text: `Server qua web (${new URL(s.url).host}) thường cần đăng nhập riêng trên mỗi nền tảng: Claude Code mở /mcp rồi chọn ${name}; Codex chạy "codex mcp login ${name}".` });
  } else {
    if (!commandExists(s.command, env)) {
      problems.push({ level: 'error', text: `Không tìm thấy chương trình "${s.command}". Cần cài lại server này (hoặc sửa đường dẫn) rồi quét lại.` });
    } else if (SHELLS.has(basename(s.command ?? '').toLowerCase())) {
      const args = s.args ?? [];
      const runner = args.find((a, i) => i > 0 && /^(npx|uvx|node|python|py|docker|bunx|pnpm)$/i.test(a) && /^\/c$|^-c$/i.test(args[i - 1] ?? ''))
        ?? (args[0] === '/c' ? args[1] : null);
      if (runner && !commandExists(runner, env)) problems.push({ level: 'error', text: `Cần "${runner}" nhưng không có trong PATH. Cài ${runner} rồi quét lại.` });
    }
    for (let i = 0; i < (s.args ?? []).length; i++) {
      const a = s.args[i];
      const prev = s.args[i - 1] ?? '';
      if (typeof a !== 'string' || !isAbsolute(a) || !/^(-File|--env-file|--config|-c|--settings)$/i.test(prev)) continue;
      if (!existsSync(a)) problems.push({ level: 'error', text: `Thiếu file "${a}" mà server cần (${prev}). Tạo lại file đó rồi quét lại.` });
    }
  }
  const passVars = s.codex?.env_vars ?? [];
  const missingVars = passVars.filter((v) => !(v in env));
  if (missingVars.length) problems.push({ level: 'warn', text: `Cần biến môi trường ${missingVars.join(', ')} (hiện chưa đặt).` });
  if (s.enabled === false) problems.push({ level: 'info', text: 'Đang tắt ở nền tảng gốc: chép sang cũng ở trạng thái tắt.' });
  return problems;
}

export function scanMcp(cfg, env = process.env) {
  const installed = installedServers(cfg, env);
  const registry = cfg.mcp?.servers ?? {};
  const ignored = new Set(cfg.library?.ignoreMcp ?? []);
  const hasGemini = listProfiles(cfg).some(p => p.provider === 'gemini');
  const names = new Set([...Object.keys(installed.claude), ...Object.keys(installed.codex)]);
  const items = [];
  for (const name of names) {
    const on = { claude: !!installed.claude[name], codex: !!installed.codex[name] };
    const origin = on.claude ? 'claude' : 'codex';
    const def = installed[origin][name];
    const reg = registry[name];
    const viaAcm = reg ? (reg.targets ?? ['claude', 'codex']) : [];
    const platforms = { claude: on.claude || viaAcm.includes('claude'), codex: on.codex || viaAcm.includes('codex') };
    const missing = Object.entries(platforms).filter(([, v]) => !v).map(([k]) => k);
    // Do not automatically copy credentials from existing MCP definitions to a new platform.
    if (hasGemini) platforms.gemini = viaAcm.includes('gemini');
    const problems = checkServer(name, def, env);
    if (ignored.has(name) && !reg) problems.push({ level: 'info', text: 'Bạn đã gỡ khỏi nền tảng kia: không tự thêm lại (bấm "Dùng lại" để thêm).' });
    const blocking = problems.some((p) => p.level === 'error' || p.level === 'skip') || (ignored.has(name) && !reg);
    items.push({
      name, origin, kind: def.url ? 'web' : 'stdio', summary: def.url ? new URL(def.url).host : basename(String(def.command ?? '')),
      platforms, missing, problems, ignored: ignored.has(name) && !reg, canShare: missing.length > 0 && !blocking && !reg, sharedByAcm: !!reg?.imported,
    });
  }
  return { items: items.sort((a, b) => a.name.localeCompare(b.name)) };
}

/* ---------------- report / apply / undo ---------------- */

export function scanLibrary(cfg, env = process.env) {
  const skills = scanSkills(cfg, env);
  const mcp = scanMcp(cfg, env);
  const all = [...skills.items.map((i) => ({ ...i, type: 'skill' })), ...mcp.items.map((i) => ({ ...i, type: 'mcp' }))];
  return {
    skills: skills.items,
    mcp: mcp.items,
    dirs: skills.dirs,
    auto: cfg.library?.auto !== false,
    counts: {
      skills: skills.items.length,
      mcp: mcp.items.length,
      toShare: all.filter((i) => i.canShare).length,
      needsReinstall: all.filter((i) => i.problems.some((p) => p.level === 'error')).length,
      needsAction: all.filter((i) => i.problems.some((p) => p.level === 'action' || p.level === 'warn')).length,
    },
  };
}

/** Share every healthy skill/MCP with the platforms that lack it. Returns what changed + warnings. */
export function applyLibrary(cfg, { env = process.env, log = () => {}, skills = true, mcp = true } = {}) {
  const report = scanLibrary(cfg, env);
  const manifest = readManifest(env);
  const done = { skills: [], mcp: [], failed: [] };
  if (skills) {
    for (const item of report.skills.filter((i) => i.canShare)) {
      for (const platform of item.missing) {
        const dir = report.dirs[platform];
        const linkPath = join(dir, item.name);
        if (lstatOrNull(linkPath)) continue;
        try {
          if (!existsSync(dir)) continue; // platform not set up on this machine
          linkDir(item.real, linkPath);
          manifest.links.push({ path: linkPath, target: item.real, platform, at: new Date().toISOString() });
          done.skills.push(`${item.name} → ${platform}`);
          log(`  skill ${item.name} → ${platform}`);
        } catch (error) {
          done.failed.push(`skill ${item.name} → ${platform}: ${error.message}`);
        }
      }
    }
    writeJsonAtomic(manifestFile(env), manifest, { copy: true });
  }
  if (mcp) {
    const installed = installedServers(cfg, env);
    let added = 0;
    for (const item of report.mcp.filter((i) => i.canShare)) {
      const def = installed[item.origin][item.name];
      cfg.mcp.servers[item.name] = { ...def, enabled: def.enabled !== false, targets: item.missing, imported: true, origin: item.origin };
      done.mcp.push(`${item.name} → ${item.missing.join(', ')}`);
      log(`  mcp ${item.name} → ${item.missing.join(', ')}`);
      added++;
    }
    if (added) saveConfig(cfg, env);
    if (added) syncAll(cfg);
  }
  const after = scanLibrary(cfg, env);
  const warnings = [...after.skills, ...after.mcp]
    .filter((i) => i.problems.some((p) => p.level !== 'info'))
    .map((i) => ({ name: i.name, type: after.skills.includes(i) ? 'skill' : 'mcp', problems: i.problems.filter((p) => p.level !== 'info') }));
  return { ...done, warnings, report: after };
}

/** Remove only what acm shared: its skill links and the MCP servers it imported. */
export function undoLibrary(cfg, { env = process.env } = {}) {
  const manifest = readManifest(env);
  const removed = { skills: 0, mcp: 0 };
  const keep = [];
  for (const l of manifest.links) {
    try {
      if (lstatOrNull(l.path)?.isSymbolicLink()) { removeLink(l.path); removed.skills++; } else if (lstatOrNull(l.path)) keep.push(l);
    } catch {
      keep.push(l);
    }
  }
  writeJsonAtomic(manifestFile(env), { links: keep }, { copy: true });
  for (const [name, s] of Object.entries(cfg.mcp.servers)) if (s.imported) { delete cfg.mcp.servers[name]; removed.mcp++; }
  if (removed.mcp) { saveConfig(cfg, env); syncAll(cfg); }
  return removed;
}

/** Allow a removed MCP to be shared again. */
export function unignoreMcp(cfg, name, env = process.env) {
  cfg.library = { ...(cfg.library ?? {}), ignoreMcp: (cfg.library?.ignoreMcp ?? []).filter((n) => n !== name) };
  saveConfig(cfg, env);
}

export function setLibraryAuto(cfg, on, env = process.env) {
  cfg.library = { ...(cfg.library ?? {}), auto: !!on };
  saveConfig(cfg, env);
  return cfg.library.auto;
}

/** Setup hook (init, new account, app start): share what is installed, unless turned off. Never throws. */
export function autoLibrary(cfg, { env = process.env, log = () => {} } = {}) {
  if (cfg.library?.auto === false) return null;
  try {
    return applyLibrary(cfg, { env, log });
  } catch (error) {
    log(`  (kho skill/MCP: ${error.message})`);
    return null;
  }
}

export function formatWarnings(warnings) {
  const icon = { error: 'CẦN CÀI LẠI', action: 'CẦN BẠN LÀM', warn: 'LƯU Ý', skip: 'BỎ QUA' };
  return warnings.flatMap((w) => w.problems.map((p) => `  [${icon[p.level] ?? p.level}] ${w.type} ${w.name}: ${p.text}`));
}
