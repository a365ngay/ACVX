/**
 * What each CLI keeps where, and what is shared between accounts.
 * Modeled on happier's state-sharing descriptors: history/config is shared, credentials never are.
 *
 *  sharedDirs   linked (junction) from every account home to the one shared hub copy
 *  sharedFiles  hard-linked to the hub copy (append-only history files)
 *  copiedFiles  copied from the base account when newer (files the CLI rewrites in place)
 *  secrets      never shared, never copied
 */
import { dirname } from 'node:path';

/** API key of an account signed in with a key (GLM, DeepSeek, Gemini API…): { key, baseUrl? }. Never shared. */
export const API_KEY_FILE = 'acvx-key.json';

export const PROVIDERS = Object.freeze({
  claude: {
    id: 'claude',
    label: 'Claude Code',
    bin: 'claude',
    npmPackage: '@anthropic-ai/claude-code',
    wingetId: 'Anthropic.ClaudeCode',
    homeEnv: 'CLAUDE_CONFIG_DIR',
    sharedDirs: ['projects', 'skills', 'agents', 'commands', 'hooks', 'plugins', 'rules'],
    sharedFiles: [],
    copiedFiles: ['CLAUDE.md', 'settings.json'],
    secrets: ['.credentials.json', '.claude.json', API_KEY_FILE],
    loginFiles: ['.credentials.json', API_KEY_FILE],
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    loginHint: 'Trình duyệt sẽ mở trang đăng nhập Claude. Nếu đang đăng nhập sẵn tài khoản khác trên web, đăng xuất hoặc dùng cửa sổ ẩn danh rồi chọn đúng tài khoản. Nếu trang đưa mã, dán mã vào đây.',
  },
  codex: {
    id: 'codex',
    label: 'Codex',
    bin: 'codex',
    npmPackage: '@openai/codex',
    wingetId: 'OpenAI.Codex',
    homeEnv: 'CODEX_HOME',
    sharedDirs: ['sessions', 'archived_sessions', 'memories', 'skills', 'prompts', 'agents', 'rules', 'plugins'],
    sharedFiles: ['history.jsonl', 'session_index.jsonl'],
    copiedFiles: ['config.toml', 'AGENTS.md'],
    secrets: ['auth.json'],
    loginFiles: ['auth.json'],
    // Union over current models; each model's own levels come from ~/.codex/models_cache.json (src/models.mjs).
    efforts: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'],
    loginHint: 'Trình duyệt sẽ mở trang đăng nhập ChatGPT. Nếu đang đăng nhập sẵn tài khoản khác, đăng xuất trên web trước rồi chọn đúng tài khoản.',
  },
  gemini: {
    id: 'gemini',
    label: 'Gemini CLI',
    bin: 'gemini',
    // installed by acm when missing (an account's login window runs npm first)
    npmPackage: '@google/gemini-cli',
    // Gemini CLI keeps its data in <GEMINI_CLI_HOME>/.gemini: an account home is that .gemini folder
    // and the variable points at its parent (homeEnvValue).
    homeEnv: 'GEMINI_CLI_HOME',
    homeSub: '.gemini',
    // tmp/<project>/chats holds the sessions: shared, so any Gemini account can resume them
    sharedDirs: ['tmp', 'commands', 'extensions', 'skills'],
    sharedFiles: [],
    // settings.json holds the account's own sign-in type, so it is not copied between accounts
    copiedFiles: ['GEMINI.md'],
    secrets: ['oauth_creds.json', 'google_accounts.json', API_KEY_FILE],
    // Google no longer serves personal Google sign-ins in Gemini CLI (those accounts use agy):
    // a Gemini account runs on a Google AI Studio API key only
    loginFiles: [API_KEY_FILE],
    // Gemini CLI has no reasoning-effort flag
    efforts: [],
    loginHint: 'Gemini CLI chỉ dùng API key từ Google AI Studio. Tài khoản Google cá nhân: thêm loại Antigravity.',
  },
  /*
   * Antigravity CLI (agy), Google's successor to Gemini CLI for personal Google accounts. Its sign-in
   * lives in the OS keyring (Windows Credential Manager) and it has no home-folder variable, so a
   * computer user has exactly one Antigravity account: no per-account folders, nothing shared or
   * copied. Its data dir (conversations, settings) is ~/.gemini/antigravity-cli.
   */
  agy: {
    id: 'agy',
    label: 'Antigravity CLI',
    bin: 'agy',
    // installed by acm when missing (winget on Windows, Google's install script elsewhere)
    wingetId: 'Google.AntigravityCLI',
    installScript: 'https://antigravity.google/cli/install.sh',
    homeEnv: null,
    singleAccount: true,
    sharedDirs: [],
    sharedFiles: [],
    copiedFiles: [],
    secrets: [],
    loginFiles: [],
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    loginHint: 'Trình duyệt sẽ mở trang đăng nhập Google của Antigravity: chọn đúng tài khoản (tài khoản Google cá nhân dùng được). Máy này chỉ giữ một tài khoản Antigravity.',
  },
  /*
   * ZCode (Z.ai's desktop app) and the agent CLI inside it (resources/glm/zcode.cjs, see spawnx
   * findZcodeApp). It runs on the Z.ai / BigModel sign-in that the app and the CLI share in
   * ~/.zcode/v2 (OS-encrypted), so like agy a computer user has one ZCode account. The model is the
   * one the account's plan offers (the CLI has no per-run model flag). Its chats land in ZCode's own
   * database, which the history already reads as the "zcode" source.
   */
  zcli: {
    id: 'zcli',
    label: 'ZCode',
    bin: 'zcode',
    wingetId: 'ZhipuAI.ZCode',
    homeEnv: null,
    singleAccount: true,
    sharedDirs: [],
    sharedFiles: [],
    copiedFiles: [],
    secrets: [],
    loginFiles: [],
    efforts: [],
    loginHint: 'Trình duyệt sẽ mở trang đăng nhập Z.ai: đăng nhập tài khoản có gói GLM Coding Plan. Đăng nhập này dùng chung với ứng dụng ZCode.',
  },
});

export const PROVIDER_IDS = Object.keys(PROVIDERS);

/** The value of the provider's home variable for an account home (Gemini: the folder above .gemini). */
export function homeEnvValue(providerId, home) {
  return provider(providerId).homeSub ? dirname(home) : home;
}

/** Files whose presence means the account can sign in (a login token or an API key). Empty: not file-based (agy). */
export function loginFiles(providerId) {
  const p = provider(providerId);
  return p.loginFiles ?? [p.secrets[0], API_KEY_FILE];
}

/** Platforms whose CLI can be installed by acm when missing. */
export function canAutoInstallProvider(providerId) {
  const p = provider(providerId);
  return Boolean(p.npmPackage || (process.platform === 'win32' ? p.wingetId : p.installScript));
}

/*
 * Agents that speak the Anthropic API run through Claude Code itself, signed in with an API key:
 * Claude Code is pointed at the service (ANTHROPIC_BASE_URL) and its model slots at the service's
 * models. They are Claude accounts with a `backend`, so switching between Claude, GLM and DeepSeek
 * keeps the same native session (true resume, shared history), like switching Claude accounts.
 * Settings follow each service's own Claude Code guide:
 *   GLM: https://docs.z.ai/devpack/tool/claude   DeepSeek: https://api-docs.deepseek.com/quick_start/agent_integrations/claude_code
 */
export const BACKENDS = Object.freeze({
  glm: {
    id: 'glm',
    label: 'GLM (Z.ai)',
    short: 'GLM',
    baseUrl: 'https://api.z.ai/api/anthropic',
    // open.bigmodel.cn serves the same models for accounts made in mainland China
    altBaseUrls: ['https://open.bigmodel.cn/api/anthropic'],
    keyUrl: 'https://z.ai/manage-apikey/apikey-list',
    keyHint: 'API key của GLM Coding Plan (z.ai → API Keys).',
    models: [
      { id: 'glm-5.4', label: 'GLM-5.4' },
      { id: 'glm-5.4[1m]', label: 'GLM-5.4 (1M ngữ cảnh)' },
      { id: 'glm-5.3-flash', label: 'GLM-5.3-Flash (nhanh)' },
    ],
    slots: { opus: 'glm-5.4', sonnet: 'glm-5.4', haiku: 'glm-5.3-flash' },
    env: { API_TIMEOUT_MS: '3000000' },
  },
  deepseek: {
    id: 'deepseek',
    label: 'DeepSeek',
    short: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/anthropic',
    altBaseUrls: [],
    keyUrl: 'https://platform.deepseek.com/api_keys',
    keyHint: 'API key từ platform.deepseek.com → API keys (trả theo lượng dùng).',
    models: [
      { id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro' },
      { id: 'deepseek-flash[1m]', label: 'DeepSeek Flash (1M ngữ cảnh)' },
      { id: 'deepseek-flash', label: 'DeepSeek Flash' },
    ],
    slots: { opus: 'deepseek-v4-pro', sonnet: 'deepseek-flash[1m]', haiku: 'deepseek-flash' },
    env: {},
  },
  custom: {
    id: 'custom',
    label: 'API kiểu Anthropic (tuỳ chỉnh)',
    short: 'Tuỳ chỉnh',
    baseUrl: null, // given per account
    altBaseUrls: [],
    keyUrl: null,
    keyHint: 'Dịch vụ bất kỳ có API tương thích Anthropic (Kimi, Qwen, OpenRouter, LiteLLM…): nhập địa chỉ API, key và tên model.',
    models: [],
    slots: {},
    env: {},
  },
});

export const BACKEND_IDS = Object.keys(BACKENDS);

/**
 * What the UI calls an agent kind: a platform (claude, codex, gemini) or an API backend run through
 * Claude Code (glm, deepseek, custom). Returns where it runs.
 */
export function agentKind(kind) {
  if (PROVIDERS[kind]) return { provider: kind, backend: null };
  if (BACKENDS[kind]) return { provider: 'claude', backend: kind };
  throw new Error(`Loại agent không hỗ trợ: ${kind} (có ${[...PROVIDER_IDS, ...BACKEND_IDS].join(', ')})`);
}

/** The kind of an account: its backend when it has one, else its platform. */
export const kindOf = (profile) => profile?.backend ?? profile?.provider ?? null;

/** Display name of an account's kind. */
export function kindLabel(profile) {
  const b = profile?.backend && BACKENDS[profile.backend];
  return b ? b.label : PROVIDERS[profile?.provider]?.label ?? String(profile?.provider ?? '');
}

export function provider(id) {
  const p = PROVIDERS[id];
  if (!p) throw new Error(`Nền tảng không hỗ trợ: ${id} (chỉ có ${PROVIDER_IDS.join(', ')})`);
  return p;
}

const EFFORT_SCALE = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];

/** Map one effort word onto the closest level the provider accepts. */
export function normalizeEffort(providerId, effort, allowed = provider(providerId).efforts) {
  if (!effort || !allowed?.length) return null; // a platform without effort levels (Gemini)
  const wanted = String(effort).toLowerCase();
  if (allowed.includes(wanted)) return wanted;
  const idx = EFFORT_SCALE.indexOf(wanted);
  if (idx === -1) throw new Error(`Mức effort không hợp lệ: ${effort} (dùng ${EFFORT_SCALE.join(', ')})`);
  let best = allowed[0];
  for (const level of allowed) {
    if (EFFORT_SCALE.indexOf(level) <= idx) best = level;
  }
  return best;
}
