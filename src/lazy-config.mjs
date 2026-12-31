/*
 * Which of an account's MCP servers acm hands to Claude as lazy stand-ins (lazy-mcp.mjs), for one
 * folder. Claude loads the user-scope `mcpServers` of the account's .claude.json and the folder's
 * own (projects[<folder>].mcpServers, which win on a name), minus projects[<folder>].
 * disabledMcpServers. A server passed with --mcp-config under the same name replaces the configured
 * one (checked with claude 2.1: only the stand-in starts), so nothing in .claude.json changes.
 *
 * Only stdio servers are wrapped (http/sse ones run no process here). A project's .mcp.json servers
 * are left to Claude: they need your approval there, which acm must not grant. acm's own small
 * servers (desktop-mcp, approve) are not wrapped: the stand-in would cost what they cost.
 * cfg.mcp.lazy = false turns it off; cfg.mcp.eager lists server names that always start.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { realCommand } from './lazy-mcp.mjs';
import { winLike } from './path-map.mjs';
import { acmHome, claudeGlobalConfigFile } from './paths.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const LAZY_MCP = join(HERE, 'lazy-mcp.mjs');
const EXE = process.platform === 'win32' ? 'acm-lazy.exe' : 'acm-lazy';
// the one in the installed app (desktop/prepare.mjs) first, then what was built in a source checkout
const NATIVE_AT = [join(HERE, '..', 'bin', EXE), join(HERE, '..', 'native', 'lazy-mcp', 'target', 'release', EXE)];
export const NATIVE_LAZY = NATIVE_AT.find((f) => existsSync(f)) ?? NATIVE_AT[1];

const tried = new Map(); // file, size and time -> does it run here?
/**
 * The Rust stand-in when it may be used: { file } or { file: null, why }. It has to have run here once: a file of
 * another processor, one that is damaged or that the system blocks would take every MCP server away from the agent.
 * After a stand-in has started there is no way back to the other kind: a call may have got through.
 */
export function nativeLazy(cfg, files = NATIVE_AT) {
  if (cfg?.mcp?.nativeLazy === false) return { file: null, why: 'off' };
  let why = 'missing';
  for (const file of files) {
    let st;
    try { st = statSync(file); } catch { continue; }
    const key = `${file}|${st.size}|${st.mtimeMs}`;
    if (!tried.has(key)) {
      const r = spawnSync(file, ['--version'], { encoding: 'utf8', timeout: 5000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      tried.set(key, r.status === 0 && /^acm-lazy \d+\.\d+\.\d+\s*$/.test(r.stdout ?? ''));
    }
    if (tried.get(key)) return { file };
    why = 'failed';
  }
  return { file: null, why };
}
nativeLazy.path = () => NATIVE_LAZY;

const folderKey = (cwd) => resolve(cwd).replace(/\\/g, '/');

/** What the account's .claude.json says about MCP in this folder: { user, proj }; null when it cannot be read. */
function folderMcp(profile, cwd, env) {
  let j;
  try { j = JSON.parse(readFileSync(claudeGlobalConfigFile(profile, env), 'utf8')); } catch { return null; }
  const key = folderKey(cwd);
  const its = Object.entries(j.projects ?? {}).map(([k, v]) => [k.replace(/\\/g, '/'), v]);
  // elsewhere than on Windows a name in other capitals may be another project
  const proj = (its.find(([k]) => k === key) ?? (winLike(key) ? its.find(([k]) => k.toLowerCase() === key.toLowerCase()) : null))?.[1] ?? {};
  return { user: j.mcpServers ?? {}, proj };
}

/**
 * A stamp of all Claude reads about MCP servers for this account in this folder. A server without a
 * stand-in (acm's own such as desktop, an eager one, an http/sse one, every one with lazy off) reaches
 * Claude through .claude.json alone, and a parked claude (runners.mjs) loaded those when it started: a
 * new stamp says it has to start again, or a server just added in Settings is missing from the next
 * message. Only these keys count: the rest of that file changes with every run. The same settings written in another
 * order (claude rewrites the file at every run) are the same stamp: a kept process is not ended for that.
 * null: not readable. A file that could be read before and cannot now is a change too (runners.mjs compares the two):
 * claude starts again, with whatever it can read then, rather than go on with servers nobody can tell are still wanted.
 */
export function mcpStamp(profile, cwd, env = process.env) {
  const found = folderMcp(profile, cwd, env);
  if (!found) return null;
  const { mcpServers = {}, disabledMcpServers = [], enabledMcpjsonServers = [], disabledMcpjsonServers = [] } = found.proj;
  const names = (list) => (Array.isArray(list) ? [...list].map(String).sort() : []);
  return createHash('sha256').update(JSON.stringify([inOrder(found.user), inOrder(mcpServers), names(disabledMcpServers), names(enabledMcpjsonServers), names(disabledMcpjsonServers)])).digest('hex');
}
/** The same value with every object's keys in one order. Lists stay as they are: the order of a command's arguments counts. */
export const inOrder = (v) => (Array.isArray(v) ? v.map(inOrder) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, inOrder(v[k])])) : v);

/** The stdio servers Claude would start for this account in this folder: { name: config }. */
export function configuredServers(profile, cwd, env = process.env) {
  const found = folderMcp(profile, cwd, env);
  if (!found) return {};
  const { user, proj } = found;
  const all = { ...user, ...(proj.mcpServers ?? {}) };
  const off = new Set(proj.disabledMcpServers ?? []);
  const out = {};
  for (const [name, s] of Object.entries(all)) {
    if (off.has(name) || !s || typeof s.command !== 'string' || (s.type && s.type !== 'stdio')) continue;
    out[name] = s;
  }
  return out;
}

/** acm's own servers: already small, a stand-in saves nothing. */
const isAcmOwn = (s) => [s.command, ...(s.args ?? [])].some((a) => typeof a === 'string' && resolve(a).startsWith(HERE));

/** Stand-ins for --mcp-config: { name: { type, command, args, env } }, empty when turned off. */
export function lazyServers(cfg, profile, cwd, env = process.env) {
  if (cfg?.mcp?.lazy === false) return {};
  const eager = new Set(cfg?.mcp?.eager ?? []);
  const native = nativeLazy(cfg).file;
  const out = {};
  for (const [name, s] of Object.entries(configuredServers(profile, cwd, env))) {
    if (eager.has(name) || isAcmOwn(s)) continue;
    const args = (s.args ?? []).map(String);
    // the cache follows the server's command line (not its env, which may hold secrets)
    const id = createHash('sha256').update(JSON.stringify([profile.name, name, s.command, args])).digest('hex').slice(0, 16);
    const cache = join(acmHome(env), 'mcp-cache', `${name.replace(/[^\w.-]/g, '_')}-${id}.json`);
    const launch = [LAZY_MCP, cache, s.command, ...args];
    // which program that is, so that the Rust one starts it itself: a Node between the two costs the first call its start
    let real = [];
    if (native) try { const r = realCommand(s.command, args); real = ['--direct', String(1 + r.args.length), r.command, ...r.args]; } catch { /* not found: the Node one says so */ }
    out[name] = {
      type: 'stdio', command: native ?? process.execPath,
      args: native ? [process.execPath, ...launch.slice(0, 2), ...real, ...launch.slice(2)] : launch, ...(s.env ? { env: s.env } : {}),
    };
  }
  return out;
}
