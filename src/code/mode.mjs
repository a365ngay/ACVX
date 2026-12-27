/*
 * Code mode, on or off (Settings → Context & cost; cfg.codeMode.on, off unless you turn it on): whether a turn's agent
 * gets the tool of code-mcp.mjs, for this turn and this folder.
 *
 * That tool reads the project without asking. Where you have told the agent not to read something, or to ask first,
 * it would go round what you said: such a rule belongs to the agent's own file tools and is not known to an MCP
 * server. So there the turn runs without it, also when the settings that would say so cannot be read.
 *
 * Nor does a turn have it that you did not start here yourself (`unattended`: a schedule, a phone, a workflow's next
 * step, one that goes on after ACVX was closed): node:vm is no security boundary, says Node itself, and nobody is there
 * to see what such a turn reads.
 */
import { spawnSync } from 'node:child_process';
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
  // a hook that looks at what is read, and may refuse it; one for every tool is one of these too
  return (Array.isArray(s?.hooks?.PreToolUse) ? s.hooks.PreToolUse : []).some((h) => {
    const m = String(h?.matcher ?? '');
    if (!m || m === '*') return true;
    try { return ['Read', 'Grep', 'Glob'].some((t) => new RegExp(m).test(t)); } catch { return true; }
  });
}

/** Rules an administrator has set where they are no file to read: then nobody here knows what they say. */
let ruled = null;
function policyClaude() {
  if (process.platform === 'darwin') return ['/Library/Managed Preferences', join(homedir(), 'Library', 'Managed Preferences')].some((d) => existsSync(join(d, 'com.anthropic.claudecode.plist')));
  if (process.platform !== 'win32') return false;
  ruled ??= ['HKLM', 'HKCU'].some((k) => spawnSync(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'), ['query', `${k}\\SOFTWARE\\Policies\\ClaudeCode`], { windowsHide: true, timeout: 5000 }).status !== 1);
  return ruled;
}

function managedClaude() {
  const dir = process.platform === 'win32' ? join(process.env.ProgramFiles || 'C:\\Program Files', 'ClaudeCode')
    : process.platform === 'darwin' ? '/Library/Application Support/ClaudeCode' : '/etc/claude-code';
  const more = join(dir, 'managed-settings.d');
  return [join(dir, 'managed-settings.json'), ...(process.platform === 'win32' ? [join(process.env.ProgramData || 'C:\\ProgramData', 'ClaudeCode', 'managed-settings.json')] : []), ...(existsSync(more) ? readdirSync(more).filter((f) => f.endsWith('.json')).map((f) => join(more, f)) : [])];
}

const GEMINI_READS = /read_file|read_many_files|search_file_content|grep_search|list_directory|glob/;
/** Where a CLI has the settings of the whole computer. */
const system = (name) => {
  if (process.platform === 'win32') return join(process.env.ProgramData || 'C:\\ProgramData', ...(name === 'Codex' ? ['OpenAI', 'Codex'] : ['gemini-cli']));
  return name === 'Codex' ? '/etc/codex' : process.platform === 'darwin' ? '/Library/Application Support/GeminiCli' : '/etc/gemini-cli';
};
/** Arguments of its own command line that may limit it; asking for no limit at all is none. */
const limiting = (provider, args) => args.some((a) => !/^--(allow-)?dangerously-/.test(a)
  && (/^--.*tools|setting|permission|profile|policy|deny/i.test(a) || (provider === 'codex' && /^-p/.test(a))));
/** What an administrator has set for the whole computer. A test of the rules gives its own: what this computer has is not known there. */
const COMPUTER = { claudePolicy: policyClaude, claudeFiles: managedClaude, dir: system };
const RULES = {
  claude: (home, cwd, computer) => computer.claudePolicy() || [...computer.claudeFiles(), join(home, 'settings.json'), join(home, 'remote-settings.json'), ...upwards(cwd).flatMap((d) => ['settings.json', 'settings.local.json'].map((f) => join(d, '.claude', f)))].some((f) => claudeRules(json(f))),
  // its permission profiles, however they are written, and what an administrator requires
  codex: (home, cwd, computer) => [home, computer.dir('Codex'), ...upwards(cwd).map((d) => join(d, '.codex'))].some((d) => ['config.toml', 'managed_config.toml', 'requirements.toml']
    .some((f) => /permissions|deny_read|denied_read/.test((read(join(d, f)) ?? '').replace(/^\s*#.*$/gm, '')))),
  gemini: (home, cwd, computer) => upwards(cwd).some((d) => ['.geminiignore', '.aiexclude'].some((f) => existsSync(join(d, f))))
    // policies are not read here: that there are any is enough
    || [home, computer.dir('Gemini'), ...upwards(cwd).map((d) => join(d, '.gemini'))].some((d) => existsSync(join(d, 'policies')) && readdirSync(join(d, 'policies')).some((f) => f.endsWith('.toml')))
    || [join(home, 'settings.json'), ...['settings.json', 'system-defaults.json'].map((f) => join(computer.dir('Gemini'), f)), ...upwards(cwd).map((d) => join(d, '.gemini', 'settings.json'))].some((f) => {
      const s = json(f);
      if (s.policyPaths?.length || s.adminPolicyPaths?.length || s.hooks?.BeforeTool?.length) return true;
      if ([s.tools?.core, s.coreTools].some((l) => Array.isArray(l) && !l.includes('read_file'))) return true;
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
export function codeModeFor({ cfg, profile, settings = {}, cwd, unattended = false }, home, warn = () => {}, computer = COMPUTER) {
  if (cfg?.codeMode?.on !== true || unattended || !takesCode(profile.provider) || !cwd) return null;
  let why = null;
  if (tooWide(cwd)) why = 'thư mục của chat quá rộng';
  else {
    // the account's own command line may say what it may read, too
    try { if (limiting(profile.provider, settings.extraArgs ?? []) || RULES[profile.provider](home, cwd, computer)) why = 'có quy tắc giới hạn việc đọc tệp'; } catch { why = 'không đọc được cài đặt của agent'; }
  }
  if (!why) return { mcpName: CODE_MCP_NAME, mcp: { command: process.execPath, args: [SCRIPT, resolve(cwd)] } };
  const key = `${profile.name}\n${cwd}\n${why}`;
  if (!told.has(key)) { told.add(key); warn(`Code mode đang bật nhưng không dùng ở đây: ${why}.`); }
  return null;
}
