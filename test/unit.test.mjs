import assert from 'node:assert/strict';
import { test } from 'node:test';

import { defaultConfig, resolveRunSettings } from '../src/config.mjs';
import { parseClaudeLine, parseCodexLine } from '../src/history/parse.mjs';
import { renderCodexBlock, stripCodexBlock, userCodexServers } from '../src/mcp.mjs';
import { normalizeEffort } from '../src/providers.mjs';
import { blockingWindow, claudeNewFields, claudeWindows, classifyFailure, fetchClaudeQuota, fetchCodexQuota, parseResetAt, refreshClaudeToken } from '../src/quota.mjs';
import { limitReply } from '../src/runners.mjs';
import { parseCmdShim } from '../src/spawnx.mjs';
import { makeSandbox } from './helpers.mjs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

test('effort maps onto what each platform accepts', () => {
  assert.equal(normalizeEffort('claude', 'max'), 'max');
  assert.equal(normalizeEffort('codex', 'max'), 'max');
  assert.equal(normalizeEffort('codex', 'ultra', ['low', 'medium', 'high', 'xhigh', 'max']), 'max');
  assert.equal(normalizeEffort('claude', 'minimal'), 'low');
  assert.equal(normalizeEffort('codex', 'HIGH'), 'high');
  assert.equal(normalizeEffort('codex', null), null);
  assert.equal(normalizeEffort('claude', 'ultra'), 'max');
  assert.throws(() => normalizeEffort('claude', 'turbo'));
});

test('model/effort: chat override > account > platform', () => {
  const cfg = defaultConfig({ ACM_HOME: 'X' });
  cfg.providers.claude.model = 'sonnet';
  cfg.providers.claude.effort = 'medium';
  const acct = { name: 'c2', provider: 'claude', model: 'opus' };
  assert.deepEqual([resolveRunSettings(cfg, acct).model, resolveRunSettings(cfg, acct).effort], ['opus', 'medium']);
  const s = resolveRunSettings(cfg, acct, { byProvider: { claude: { effort: 'max' }, codex: { model: 'gpt' } } });
  assert.equal(s.model, 'opus');
  assert.equal(s.effort, 'max');
  assert.equal(s.permissionMode, 'acceptEdits');
});

test('a limit notice sent back as a normal reply counts as out of quota, a real answer does not', () => {
  assert.equal(limitReply("You've hit your limit · resets 3pm (Asia/Saigon)"), true);
  assert.equal(limitReply('You’re out of extra usage · resets 10am'), true);
  assert.equal(limitReply('Claude AI usage limit reached|1765400000'), true);
  assert.equal(limitReply('xong', { rejected: true }), true, 'the CLI said the request was refused');
  assert.equal(limitReply('Mình đã sửa xong. Lưu ý: rate limit của API là 60/phút.'), false);
  assert.equal(limitReply(`You've hit your limit on retries, so I changed the loop.${' x'.repeat(250)}`), false, 'a long real answer');
  assert.equal(limitReply('Your workspace is out of credits. Add credits to continue.'), true);
  assert.equal(limitReply(''), false);
});

test('limit messages are classified, normal errors are not', () => {
  assert.equal(classifyFailure('Claude AI usage limit reached|1765400000'), 'quota');
  assert.equal(classifyFailure("You've hit your usage limit. Upgrade to Pro"), 'quota');
  assert.equal(classifyFailure('5-hour limit reached ∙ resets 3pm'), 'quota');
  assert.equal(classifyFailure('Your workspace is out of credits. Add credits to continue.'), 'quota');
  assert.equal(classifyFailure('Invalid API key · Please run /login'), 'auth');
  assert.equal(classifyFailure('OAuth token has expired'), 'auth');
  assert.equal(classifyFailure('ENOENT: no such file'), null);
});

test('reset times are read from limit messages', () => {
  const now = Date.parse('2026-12-10T08:00:00');
  assert.equal(parseResetAt('Claude AI usage limit reached|1765400000', now), 1765400000 * 1000);
  assert.equal(parseResetAt('try again in 2 hours 30 minutes', now), now + 2.5 * 3_600_000);
  assert.equal(parseResetAt('Usage limit. Try again in 3 days', now), now + 3 * 86_400_000);
  const pm = new Date(parseResetAt('limit reached ∙ resets 3pm', now));
  assert.equal(pm.getHours(), 15);
  const early = new Date(parseResetAt('resets at 7:30am', now));
  assert.equal(early.getDate(), new Date(now).getDate() + 1);
  assert.equal(parseResetAt('something broke', now), null);
});

test('blockingWindow respects threshold and past resets', () => {
  const now = 1000;
  const q = { windows: [{ name: '5h', usedPercent: 99, resetsAt: 5000 }, { name: 'tuần', usedPercent: 40, resetsAt: 9000 }] };
  assert.equal(blockingWindow(q, 98, now).name, '5h');
  assert.equal(blockingWindow(q, 98, 6000), null);
  assert.equal(blockingWindow(q, 100, now), null);
});

test('Claude transcript lines: text kept, tool results and blobs skipped', () => {
  assert.equal(parseClaudeLine('{"type":"api-request-blob","message":{"role":"user","content":"x"}}'), null);
  const u = parseClaudeLine(JSON.stringify({ type: 'user', cwd: 'D:\\a', message: { content: 'hello' }, timestamp: 't' }));
  assert.deepEqual([u.kind, u.role, u.text], ['msg', 'user', 'hello']);
  const tr = parseClaudeLine(JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'x', content: 'z' }] } }));
  assert.equal(tr, null);
  const side = parseClaudeLine(JSON.stringify({ type: 'assistant', isSidechain: true, message: { content: [{ type: 'text', text: 'sub' }] } }));
  assert.equal(side, null);
  assert.equal(parseClaudeLine(JSON.stringify({ type: 'custom-title', customTitle: 'T' })).title, 'T');
});

test('Codex rollout lines: session meta and messages, env context dropped', () => {
  const meta = parseCodexLine(JSON.stringify({ type: 'session_meta', payload: { id: 'abc', cwd: 'D:\\x' } }));
  assert.equal(meta.cwd, 'D:\\x');
  const env = parseCodexLine(JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ text: '<environment_context>' }] } }));
  assert.equal(env, null);
  const a = parseCodexLine(JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'done' }] } }));
  assert.equal(a.text, 'done');
  assert.equal(parseCodexLine(JSON.stringify({ type: 'response_item', payload: { type: 'function_call' } })), null);
});

test('Codex MCP block: render, replace, and never shadow the user\'s own servers', () => {
  const block = renderCodexBlock([['chrome-devtools', { command: 'cmd', args: ['/c', 'npx', 'x'] }], ['remote', { url: 'https://h/mcp' }]]);
  assert.match(block, /\[mcp_servers\.chrome-devtools\]\ncommand = "cmd"\nargs = \["\/c", "npx", "x"\]/);
  assert.match(block, /url = "https:\/\/h\/mcp"/);
  const original = 'model = "a"\n\n[mcp_servers.jira]\ncommand = "j"\n';
  const withBlock = `${original}\n${block}\n`;
  assert.equal(stripCodexBlock(withBlock), original);
  assert.deepEqual([...userCodexServers(withBlock)], ['jira']);
  assert.deepEqual([...userCodexServers('[mcp_servers."my.server"]\n')], ['my.server']);
});

test('npm .cmd shims resolve to the real exe / js target', { skip: process.platform !== 'win32' }, () => {
  const { root } = makeSandbox();
  const dir = join(root, 'npm');
  mkdirSync(join(dir, 'node_modules', 'pkg', 'bin'), { recursive: true });
  writeFileSync(join(dir, 'node_modules', 'pkg', 'bin', 'tool.exe'), '');
  writeFileSync(join(dir, 'node_modules', 'pkg', 'bin', 'cli.js'), '');
  writeFileSync(join(dir, 'a.cmd'), '@ECHO off\r\n"%dp0%\\node_modules\\pkg\\bin\\tool.exe"   %*\r\n');
  writeFileSync(join(dir, 'b.cmd'), '@ECHO off\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\pkg\\bin\\cli.js" %*\r\n');
  assert.deepEqual(parseCmdShim(join(dir, 'a.cmd')), { command: join(dir, 'node_modules', 'pkg', 'bin', 'tool.exe'), prefix: [] });
  const b = parseCmdShim(join(dir, 'b.cmd'));
  assert.equal(b.command, process.execPath);
  assert.deepEqual(b.prefix, [join(dir, 'node_modules', 'pkg', 'bin', 'cli.js')]);
});

test('quota fetchers read local credentials and map provider responses', async () => {
  const { claudeBase, codexBase } = makeSandbox();
  const seen = [];
  const fakeFetch = async (url, opts) => {
    seen.push({ url, headers: opts.headers });
    const body = url.includes('anthropic')
      ? { five_hour: { utilization: 42, resets_at: '2026-12-10T10:00:00Z' }, seven_day: { utilization: 99, resets_at: '2026-12-14T00:00:00Z' } }
      : { plan_type: 'plus', rate_limit_reset_credits: { available_count: 1, applicable_available_count: 0 }, rate_limit: { primary_window: { used_percent: 100, limit_window_seconds: 18000, reset_at: 1765400000 }, secondary_window: { used_percent: 10, limit_window_seconds: 604800, reset_after_seconds: 60 } } };
    return { ok: true, status: 200, text: async () => JSON.stringify(body), headers: new Map() };
  };
  const cq = await fetchClaudeQuota(claudeBase, fakeFetch);
  assert.deepEqual(cq.windows.map((w) => [w.name, w.usedPercent]), [['5h', 42], ['tuần', 99]]);
  assert.equal(seen[0].headers.Authorization, 'Bearer tok-a');
  assert.equal(seen[0].headers['anthropic-beta'], 'oauth-2025-04-20');
  const xq = await fetchCodexQuota(codexBase, fakeFetch, 0);
  assert.deepEqual(xq.windows.map((w) => [w.name, w.usedPercent, w.resetsAt]), [['5h', 100, 1765400000000], ['tuần', 10, 60000]]);
  assert.equal(seen[1].headers['ChatGPT-Account-Id'], 'acc-1');
  assert.deepEqual(xq.resetCredits, { available: 1, usable: 0 });
  assert.equal(cq.resetCredits, undefined);
  assert.equal(cq.newFields, undefined);
  assert.deepEqual(claudeNewFields({ five_hour: {}, harbor_lantern: {}, seven_day_opus: { a: 1 }, amber_ladder: null, granite_teacup: { count: 1 } }),
    [{ key: 'granite_teacup', preview: '{"count":1}' }]);
});

test('expired Claude token is refreshed, written back with other fields kept, then used', async () => {
  const { root } = makeSandbox();
  const home = join(root, 'claude-expired');
  mkdirSync(home, { recursive: true });
  const credPath = join(home, '.credentials.json');
  writeFileSync(credPath, JSON.stringify({ mcpOAuth: { x: 1 }, claudeAiOauth: { accessToken: 'old', refreshToken: 'r-old', expiresAt: Date.now() - 1000, subscriptionType: 'max' } }));
  const seen = [];
  const fakeFetch = async (url, opts) => {
    seen.push({ url, opts });
    const body = url.includes('/oauth/token')
      ? { access_token: 'new', refresh_token: 'r-new', expires_in: 3600 }
      : { five_hour: { utilization: 5, resets_at: '2026-12-10T10:00:00Z' } };
    return { ok: true, status: 200, text: async () => JSON.stringify(body), headers: new Map() };
  };
  const q = await fetchClaudeQuota(home, fakeFetch);
  assert.equal(q.windows[0].usedPercent, 5);
  assert.equal(JSON.parse(seen[0].opts.body).refresh_token, 'r-old');
  assert.equal(seen[1].opts.headers.Authorization, 'Bearer new');
  const saved = JSON.parse(readFileSync(credPath, 'utf8'));
  assert.equal(saved.claudeAiOauth.accessToken, 'new');
  assert.equal(saved.claudeAiOauth.refreshToken, 'r-new');
  assert.equal(saved.claudeAiOauth.subscriptionType, 'max');
  assert.ok(saved.claudeAiOauth.expiresAt > Date.now());
  assert.deepEqual(saved.mcpOAuth, { x: 1 });

  // dead refresh token: auth error, file untouched
  writeFileSync(credPath, JSON.stringify({ claudeAiOauth: { accessToken: 'old', refreshToken: 'r-dead', expiresAt: Date.now() - 1000 } }));
  const deadFetch = async () => ({ ok: false, status: 400, text: async () => '{"error":"invalid_grant"}', headers: new Map() });
  await assert.rejects(refreshClaudeToken(home, deadFetch), (e) => e.kind === 'auth');
  assert.equal(JSON.parse(readFileSync(credPath, 'utf8')).claudeAiOauth.refreshToken, 'r-dead');
});

test('Claude usage: limits list wins, precise percent, scoped names, unused windows marked', () => {
  const w = claudeWindows({
    five_hour: { utilization: 1, utilization_precise: 0.4, resets_at: '2026-12-11T07:40:00Z' },
    limits: [
      { kind: 'session', percent: 13, percent_precise: 12.7, resets_at: '2026-12-11T07:30:00Z', is_active: false },
      { kind: 'weekly_all', percent: 0, percent_precise: 0, resets_at: '2026-12-15T13:00:00Z', is_active: false },
      { kind: 'weekly_scoped', group: 'weekly', scope: { model: { id: null, display_name: 'Fable' }, surface: null }, percent: 30, resets_at: '2026-12-15T13:00:00Z', is_active: true },
    ],
  });
  assert.deepEqual(w.map((x) => [x.name, x.usedPercent, x.active]), [['5h', 12.7, true], ['tuần', 0, false], ['tuần Fable', 30, true]]);
  const old = claudeWindows({ five_hour: { utilization: 12, resets_at: '2026-12-11T07:30:00Z' }, seven_day: { utilization: 14 } });
  assert.deepEqual(old.map((x) => [x.name, x.usedPercent]), [['5h', 12], ['tuần', 14]]);
});
