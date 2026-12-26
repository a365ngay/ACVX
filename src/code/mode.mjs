/*
 * Code mode, on or off (Settings → Context & cost; cfg.codeMode.on, off unless you turn it on): whether a turn's agent
 * gets the tool of code-mcp.mjs, for this turn and this folder.
 *
 * That tool reads the project without asking. Where you have told the agent not to read something, or to ask first,
 * it would go round what you said: such a rule belongs to the agent's own file tools and is not known to an MCP
 * server. So there the turn runs without it, also when the settings that would say so cannot be read.
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, parse, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CODE_MCP_NAME = 'acvx_code';
const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'code-mcp.mjs');
/** Antigravity CLI and ZCode take no MCP server for one chat: their settings belong to their apps. */
export const takesCode = (provider) => ['claude', 'codex', 'gemini'].includes(provider);

/** The file's text; null when there is none. Any other failure is thrown: then nobody knows what it says. */
const read = (file) => { try { return readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null; throw e; } };
const json = (file) => { const t = read(file); return t?.trim() ? JSON.parse(t.replace(/^\uFEFF/, '')) : {}; };
/** The folder and those above it, up to the root. */
const upwards = (dir) => { const out = [resolve(dir)]; while (dirname(out.at(-1)) !== out.at(-1)) out.push(dirname(out.at(-1))); return out; };

const READS = /^(Read|Grep|Glob)\b/;
function claudeRules(s) {
  const p = s?.permissions ?? {};
  if ([p.deny, p.ask].some((list) => Array.isArray(list) && list.some((r) => READS.test(String(r))))) return true;
  if (s?.sandbox?.filesystem?.denyRead?.length) return true;
  // a hook that looks at what is read, and may refuse it
  return (Array.isArray(s?.hooks?.PreToolUse) ? s.hooks.PreToolUse : []).some((h) => /Read|Grep|Glob/.test(String(h?.matcher ?? '')));
}

function managedClaude() {
  const dir = process.platform === 'win32' ? join(process.env.ProgramFiles || 'C:\\Program Files', 'ClaudeCode')
    : process.platform === 'darwin' ? '/Library/Application Support/ClaudeCode' : '/etc/claude-code';
  const more = join(dir, 'managed-settings.d');
  return [join(dir, 'managed-settings.json'), ...(existsSync(more) ? readdirSync(more).filter((f) => f.endsWith('.json')).map((f) => join(more, f)) : [])];
}

const GEMINI_READS = /read_file|read_many_files|search_file_content|grep_search|list_directory|glob/;
const RULES = {
  claude: (home, cwd) => [...managedClaude(), join(home, 'settings.json'), ...upwards(cwd).flatMap((d) => ['settings.json', 'settings.local.json'].map((f) => join(d, '.claude', f)))].some((f) => claudeRules(json(f))),
  codex: (home, cwd) => [join(home, 'config.toml'), ...upwards(cwd).map((d) => join(d, '.codex', 'config.toml'))].some((f) => /^\s*(default_permissions\s*=|\[+\s*permissions\b)/m.test(read(f) ?? '')),
  gemini: (home, cwd) => upwards(cwd).some((d) => ['.geminiignore', '.aiexclude'].some((f) => existsSync(join(d, f))))
    || [join(home, 'settings.json'), ...upwards(cwd).map((d) => join(d, '.gemini', 'settings.json'))].some((f) => {
      const s = json(f);
      return [s.tools?.exclude, s.excludeTools].some((l) => Array.isArray(l) && GEMINI_READS.test(l.join())) || Boolean(s.context?.fileFiltering?.customIgnoreFilePaths?.length);
    }),
};

/** A folder that is your home, or holds it, is no project: all you have would be in it. */
function tooWide(cwd) {
  try {
    const real = realpathSync.native(cwd);
    const down = relative(real, realpathSync.native(homedir()));
    return real === parse(real).root || !down || (!down.startsWith('..') && !parse(down).root);
  } catch { return true; }
}

const told = new Set();

/**
 * What the turn's agent gets: { mcpName, mcp } or null. `home`: the account's own folder. `warn(text)`: called once
 * for a folder where it is on and still not given.
 */
export function codeModeFor({ cfg, profile, settings = {}, cwd }, home, warn = () => {}) {
  if (cfg?.codeMode?.on !== true || !takesCode(profile.provider) || !cwd) return null;
  let why = null;
  if (tooWide(cwd)) why = 'thư mục của chat quá rộng';
  else {
    // the account's own command line may say what it may read, too
    try { if ((settings.extraArgs ?? []).some((a) => /tool|setting|permission|profile/i.test(a)) || RULES[profile.provider](home, cwd)) why = 'có quy tắc giới hạn việc đọc tệp'; } catch { why = 'không đọc được cài đặt của agent'; }
  }
  if (!why) return { mcpName: CODE_MCP_NAME, mcp: { command: process.execPath, args: [SCRIPT, resolve(cwd)] } };
  const key = `${profile.name}\n${cwd}\n${why}`;
  if (!told.has(key)) { told.add(key); warn(`Code mode đang bật nhưng không dùng ở đây: ${why}.`); }
  return null;
}
