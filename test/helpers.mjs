import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import { GUARD, homeAt, isolatedEnv, refusals, refusingClis, runFolder } from '../tools/test-env.mjs';

// `node --test` started directly, not through tools/test-run.mjs: the same home of its own, and no way out
if (!process.env.ACVX_TEST_DIR) {
  const run = runFolder();
  const env = isolatedEnv(run.dir);
  for (const k of Object.keys(process.env)) if (!Object.hasOwn(env, k)) delete process.env[k];
  Object.assign(process.env, env);
  createRequire(import.meta.url)(GUARD);
  process.on('exit', () => {
    const out = refusals(env.ACVX_TEST_GUARD_LOG);
    if (out.length) { console.error(`Attempts to leave this computer were refused. A test must use a stand-in:\n  ${out.join('\n  ')}`); process.exitCode ||= 1; }
    try { run.remove(); } catch { /* a busy file: tools/test-run.mjs removes it later */ }
  });
}

/**
 * Do a write now and again until the returned stop() is called. macOS starts a file watch a moment
 * after fs.watch returns, so a single write right after it can go unreported.
 */
export function keepWriting(write, everyMs = 500) {
  write();
  const timer = setInterval(write, everyMs);
  return () => clearInterval(timer);
}

/**
 * Processes a test started and that should be gone by its end; end() stops what is left. Windows gives the
 * number of an ended process to another one after some 5 seconds (measured: 331 of 2166 within 25 s), and a
 * number killed later took another test file down with it. So a number is forgotten as soon as it is free.
 */
export function pidsToEnd() {
  const seen = new Set(); const live = new Set();
  const timer = setInterval(() => { for (const pid of live) try { process.kill(pid, 0); } catch { live.delete(pid); } }, 300);
  timer.unref();
  return {
    add(pid) { if (!seen.has(pid)) { seen.add(pid); live.add(pid); } },
    end() { clearInterval(timer); for (const pid of live) try { process.kill(pid, 'SIGKILL'); } catch { /* gone, as it should be */ } },
  };
}

/**
 * Fake machine: ACM_HOME plus "already logged in" Claude and Codex homes with some history. The CLIs installed on this
 * computer are out of reach: the base accounts here run without a home of their own, so a CLI started by name would use
 * your sign-in, your quota and your history. Stand-ins in front of them refuse; a test that needs an agent gives ACVX
 * one of its own (`providers.<name>.bin`, `runTurn`).
 */
export function makeSandbox() {
  const root = mkdtempSync(join(tmpdir(), 'acm-test-'));
  // Remove the fake machine (it holds fake credential files) when the test process ends.
  process.on('exit', () => { try { rmSync(root, { recursive: true, force: true }); } catch { /* junctions on a busy file: leave it */ } });
  const claudeBase = join(root, 'dot-claude');
  const codexBase = join(root, 'dot-codex');
  mkdirSync(join(claudeBase, 'projects', 'D--work-app'), { recursive: true });
  mkdirSync(join(root, 'avd')); // a folder that is not there would be looked for elsewhere
  mkdirSync(join(claudeBase, 'skills', 'my-skill'), { recursive: true });
  writeFileSync(join(claudeBase, 'skills', 'my-skill', 'SKILL.md'), '# skill');
  writeFileSync(join(claudeBase, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'tok-a', expiresAt: Date.now() + 3_600_000, subscriptionType: 'max' } }));
  writeFileSync(join(claudeBase, 'settings.json'), '{"theme":"dark"}');
  writeFileSync(join(root, 'dot-claude.json'), JSON.stringify({ mcpServers: { mine: { type: 'stdio', command: 'my-mcp', args: [] } } }));
  writeFileSync(join(claudeBase, 'projects', 'D--work-app', '11111111-2222-3333-4444-555555555555.jsonl'), [
    JSON.stringify({ type: 'user', cwd: 'D:\\work\\app', sessionId: '11111111-2222-3333-4444-555555555555', timestamp: '2026-12-01T01:00:00Z', message: { role: 'user', content: 'Sửa lỗi đăng nhập trang quản trị' } }),
    JSON.stringify({ type: 'assistant', cwd: 'D:\\work\\app', timestamp: '2026-12-01T01:00:05Z', message: { role: 'assistant', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'Đã sửa hàm checkLogin.' }, { type: 'tool_use', id: 't1', name: 'Edit', input: {} }] } }),
    JSON.stringify({ type: 'user', timestamp: '2026-12-01T01:00:06Z', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: 'ok' }] }] } }),
    JSON.stringify({ type: 'api-request-blob', message: { role: 'user', content: 'huge' } }),
    JSON.stringify({ type: 'custom-title', customTitle: 'Lỗi đăng nhập' }),
  ].join('\n'));
  mkdirSync(join(codexBase, 'sessions', '2026', '12', '02'), { recursive: true });
  writeFileSync(join(codexBase, 'auth.json'), JSON.stringify({ auth_mode: 'chatgpt', tokens: { access_token: 'ctok', account_id: 'acc-1' } }));
  writeFileSync(join(codexBase, 'config.toml'), 'model = "gpt-x"\n\n[mcp_servers.jira]\ncommand = "jira-mcp"\n');
  writeFileSync(join(codexBase, 'history.jsonl'), '{"session_id":"x","text":"hi"}\n');
  writeFileSync(join(codexBase, 'sessions', '2026', '12', '02', 'rollout-2026-12-02T10-00-00-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.jsonl'), [
    JSON.stringify({ timestamp: '2026-12-02T03:00:00Z', type: 'session_meta', payload: { id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', cwd: 'D:\\work\\api', timestamp: '2026-12-02T03:00:00Z' } }),
    JSON.stringify({ timestamp: '2026-12-02T03:00:01Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>cwd</environment_context>' }] } }),
    JSON.stringify({ timestamp: '2026-12-02T03:00:02Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Viết API xuất báo cáo excel' }] } }),
    JSON.stringify({ timestamp: '2026-12-02T03:00:09Z', type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Đã thêm endpoint /reports/export.' }] } }),
  ].join('\n'));
  const env = {
    ...process.env,
    // a home of its own: what ACVX keeps for "this computer" (the locks of npm's folders in ~/.acm/npm) is not shared
    // with the test files that run at the same time, to which this one would look like another ACVX at work (F16-01)
    ...homeAt(root),
    ACM_HOME: join(root, 'acm'),
    ACM_CLAUDE_BASE: claudeBase,
    ACM_CODEX_BASE: codexBase,
    ACM_GEMINI_BASE: join(root, 'dot-gemini'), // never the real ~/.gemini (absent: no Gemini base account)
    ACM_CLAUDE_GLOBAL_JSON: join(root, 'dot-claude.json'),
    ACM_CLAUDE_APP_DATA: join(root, 'claude-app'), // never the real Claude desktop data
    ACM_AGENTS_SKILLS: join(root, 'dot-agents', 'skills'), // never the real ~/.agents
    ACM_ZCODE_HOME: join(root, 'dot-zcode'), // never the real ZCode chats (absent unless a test makes one)
    ACM_ANTIGRAVITY_HOME: join(root, 'dot-gemini-home'), // never the real Antigravity chats or servers
    ACM_AGY_BASE: join(root, 'dot-agy'), // never the real Antigravity CLI data dir
    ACM_VSCODE_USER: join(root, 'vscode-user'), // never the real VS Code chats
    ACM_CURSOR_USER: join(root, 'cursor-user'), // never the real Cursor chats
    ANDROID_AVD_HOME: join(root, 'avd'), // never the real Android emulators
  };
  const path = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH'; // Windows writes it Path
  env[path] = `${refusingClis(root)}${delimiter}${env[path] ?? ''}`;
  Object.assign(process.env, env);
  return { root, claudeBase, codexBase, env };
}

export const silent = () => {};
