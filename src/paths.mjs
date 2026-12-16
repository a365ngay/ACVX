import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

/** Where acm keeps its own config, profiles and state. Override with ACM_HOME. */
export function acmHome(env = process.env) {
  return resolve(env.ACM_HOME || join(homedir(), '.acm'));
}

/** Default (already logged-in) homes of each CLI. Overridable for tests. */
export function defaultProviderHome(provider, env = process.env) {
  if (provider === 'claude') return resolve(env.ACM_CLAUDE_BASE || join(homedir(), '.claude'));
  if (provider === 'codex') return resolve(env.ACM_CODEX_BASE || join(homedir(), '.codex'));
  if (provider === 'gemini') return resolve(env.ACM_GEMINI_BASE || join(homedir(), '.gemini'));
  // Antigravity CLI cannot be pointed elsewhere: this is only where its conversations and settings are
  if (provider === 'agy') return resolve(env.ACM_AGY_BASE || join(homedir(), '.gemini', 'antigravity-cli'));
  // ZCode's data dir (sign-in, chats), shared with the ZCode app
  if (provider === 'zcli') return resolve(env.ACM_ZCODE_HOME || join(homedir(), '.zcode'));
  throw new Error(`Unknown provider: ${provider}`);
}

/**
 * Claude keeps its global config (.claude.json, which holds user-scope mcpServers) in the home
 * directory when CLAUDE_CONFIG_DIR is unset, and inside the config dir when it is set.
 */
export function claudeGlobalConfigFile(profile, env = process.env) {
  if (profile.base && !profile.setEnv) {
    return resolve(env.ACM_CLAUDE_GLOBAL_JSON || join(homedir(), '.claude.json'));
  }
  return join(profile.home, '.claude.json');
}

export function configFile(env = process.env) {
  return join(acmHome(env), 'acm.json');
}

export function stateFile(env = process.env) {
  return join(acmHome(env), 'state.json');
}
