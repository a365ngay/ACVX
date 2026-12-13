/*
 * `npx -y <pkg>@latest` for an MCP server costs two extra processes on Windows (cmd, npx's own
 * node: ~40 MB together) and a registry check at every start, for each agent run. When a copy of
 * the package is already on the machine (npx's cache or a global install) and recent, acm runs its
 * bin with node directly instead. A cached copy older than `maxAgeDays` goes through npx again,
 * which refreshes it, so @latest still moves.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const DAY = 24 * 3600_000;

/** Package name from an npx spec: "chrome-devtools-mcp@latest" -> "chrome-devtools-mcp", "@a/b@1" -> "@a/b". */
export function packageName(spec) {
  const at = spec.lastIndexOf('@');
  return at > 0 ? spec.slice(0, at) : spec;
}

function candidates(name, env) {
  const out = [];
  const caches = [
    join(env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'npm-cache', '_npx'),
    join(homedir(), '.npm', '_npx'),
  ];
  for (const root of caches) {
    let dirs = [];
    try { dirs = readdirSync(root); } catch { continue; }
    for (const d of dirs) out.push({ dir: join(root, d, 'node_modules', name), cache: true });
  }
  if (env.APPDATA) out.push({ dir: join(env.APPDATA, 'npm', 'node_modules', name), cache: false });
  return out;
}

function binOf(dir, name) {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const bin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.[name.split('/').pop()] ?? Object.values(pkg.bin ?? {})[0];
  return bin ? join(dir, bin) : null;
}

/** The newest usable local copy's bin script, or null. */
export function localPackageBin(spec, { env = process.env, maxAgeDays = 7, now = Date.now() } = {}) {
  const name = packageName(spec);
  let best = null;
  for (const c of candidates(name, env)) {
    try {
      const at = statSync(join(c.dir, 'package.json')).mtimeMs;
      if (c.cache && now - at > maxAgeDays * DAY) continue;
      const bin = binOf(c.dir, name);
      if (bin && existsSync(bin) && (!best || at > best.at)) best = { bin, at };
    } catch { /* not there or unreadable */ }
  }
  return best?.bin ?? null;
}

/** Command for `npx -y <spec> ...args`: node + the local bin when there is one, npx otherwise. */
export function npxCommand(spec, args = [], opts = {}) {
  const bin = localPackageBin(spec, opts);
  if (bin) return { command: process.execPath, args: [bin, ...args] };
  return process.platform === 'win32' ? { command: 'cmd', args: ['/c', 'npx', '-y', spec, ...args] } : { command: 'npx', args: ['-y', spec, ...args] };
}
