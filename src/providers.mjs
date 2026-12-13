/**
 * What each CLI keeps where, and what is shared between accounts.
 * Modeled on happier's state-sharing descriptors: history/config is shared, credentials never are.
 *
 *  sharedDirs   linked (junction) from every account home to the one shared hub copy
 *  sharedFiles  hard-linked to the hub copy (append-only history files)
 *  copiedFiles  copied from the base account when newer (files the CLI rewrites in place)
 *  secrets      never shared, never copied
 */
export const PROVIDERS = Object.freeze({
  claude: {
    id: 'claude',
    label: 'Claude Code',
    bin: 'claude',
    homeEnv: 'CLAUDE_CONFIG_DIR',
    sharedDirs: ['projects', 'skills', 'agents', 'commands', 'hooks', 'plugins', 'rules'],
    sharedFiles: [],
    copiedFiles: ['CLAUDE.md', 'settings.json'],
    secrets: ['.credentials.json', '.claude.json'],
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    loginHint: 'Trình duyệt sẽ mở trang đăng nhập Claude. Nếu đang đăng nhập sẵn tài khoản khác trên web, đăng xuất hoặc dùng cửa sổ ẩn danh rồi chọn đúng tài khoản. Nếu trang đưa mã, dán mã vào đây.',
  },
  codex: {
    id: 'codex',
    label: 'Codex',
    bin: 'codex',
    homeEnv: 'CODEX_HOME',
    sharedDirs: ['sessions', 'archived_sessions', 'memories', 'skills', 'prompts', 'agents', 'rules', 'plugins'],
    sharedFiles: ['history.jsonl', 'session_index.jsonl'],
    copiedFiles: ['config.toml', 'AGENTS.md'],
    secrets: ['auth.json'],
    // Union over current models; each model's own levels come from ~/.codex/models_cache.json (src/models.mjs).
    efforts: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'],
    loginHint: 'Trình duyệt sẽ mở trang đăng nhập ChatGPT. Nếu đang đăng nhập sẵn tài khoản khác, đăng xuất trên web trước rồi chọn đúng tài khoản.',
  },
});

export const PROVIDER_IDS = Object.keys(PROVIDERS);

export function provider(id) {
  const p = PROVIDERS[id];
  if (!p) throw new Error(`Nền tảng không hỗ trợ: ${id} (chỉ có ${PROVIDER_IDS.join(', ')})`);
  return p;
}

const EFFORT_SCALE = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];

/** Map one effort word onto the closest level the provider accepts. */
export function normalizeEffort(providerId, effort, allowed = provider(providerId).efforts) {
  if (!effort) return null;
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
