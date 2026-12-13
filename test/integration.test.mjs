import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { readChatTranscript, createChat } from '../src/chats.mjs';
import { loadConfig, loadState, saveConfig, saveState, profileState } from '../src/config.mjs';
import { indexAll, recentSessions, searchMessages } from '../src/history/indexer.mjs';
import { addServer, syncAll } from '../src/mcp.mjs';
import { pickProfile, sendMessage } from '../src/orchestrator.mjs';
import { addProfile, doctor, initAcm, removeProfile } from '../src/profiles.mjs';
import { importSession, openHubIndex } from '../src/sessions.mjs';
import { makeSandbox, silent } from './helpers.mjs';

const sb = makeSandbox();

test('init adopts logged-in accounts and builds one shared hub', () => {
  const cfg = initAcm({ log: silent });
  assert.deepEqual(Object.keys(cfg.profiles).sort(), ['claude-main', 'codex-main']);
  assert.equal(realpathSync(join(cfg.hub, 'claude', 'projects')), realpathSync(join(sb.claudeBase, 'projects')));
  assert.equal(realpathSync(join(cfg.hub, 'codex', 'sessions')), realpathSync(join(sb.codexBase, 'sessions')));
  assert.ok(existsSync(join(cfg.hub, 'codex', 'history.jsonl')));
});

test('a new account shares history, skills and config but not credentials', () => {
  const cfg = loadConfig();
  // Pretend this account was used on its own before: its history must be merged, not lost.
  const home = join(sb.env.ACM_HOME, 'profiles', 'claude-2');
  mkdirSync(join(home, 'projects', 'D--other'), { recursive: true });
  writeFileSync(join(home, 'projects', 'D--other', 'old.jsonl'), '{"type":"user"}\n');
  const p = addProfile(cfg, { name: 'claude-2', providerId: 'claude', model: 'opus' }, { log: silent });
  assert.ok(existsSync(join(p.home, 'skills', 'my-skill', 'SKILL.md')));
  assert.ok(existsSync(join(p.home, 'projects', 'D--work-app', '11111111-2222-3333-4444-555555555555.jsonl')));
  assert.ok(existsSync(join(sb.claudeBase, 'projects', 'D--other', 'old.jsonl')), 'old history moved into the shared store');
  assert.equal(readFileSync(join(p.home, 'settings.json'), 'utf8'), '{"theme":"dark"}');
  assert.ok(!existsSync(join(p.home, '.credentials.json')));
  // Writing through one account is visible from the other.
  writeFileSync(join(p.home, 'projects', 'D--work-app', 'new.jsonl'), 'x');
  assert.ok(existsSync(join(sb.claudeBase, 'projects', 'D--work-app', 'new.jsonl')));

  const x = addProfile(loadConfig(), { name: 'codex-2', providerId: 'codex' }, { log: silent });
  assert.ok(existsSync(join(x.home, 'sessions', '2026', '12', '02')));
  writeFileSync(join(sb.codexBase, 'history.jsonl'), '{"session_id":"x","text":"hi"}\n{"more":1}\n', { flag: 'w' });
  assert.match(readFileSync(join(x.home, 'history.jsonl'), 'utf8'), /more/);
  assert.match(readFileSync(join(x.home, 'config.toml'), 'utf8'), /jira/);
});

test('doctor flags accounts that are not logged in yet', () => {
  const { problems } = doctor(loadConfig());
  assert.ok(problems.some((p) => p.includes('claude-2') && p.includes('acm login')));
  assert.ok(!problems.some((p) => p.includes('chưa link')));
});

test('MCP registry reaches every account without touching user servers', () => {
  const cfg = loadConfig();
  writeFileSync(join(cfg.profiles['claude-2'].home, '.claude.json'), JSON.stringify({ oauthAccount: { id: 1 } }));
  addServer(cfg, { name: 'chrome-devtools', command: 'cmd', args: ['/c', 'npx', 'chrome-devtools-mcp'] });
  syncAll(loadConfig());
  const c2 = JSON.parse(readFileSync(join(cfg.profiles['claude-2'].home, '.claude.json'), 'utf8'));
  assert.deepEqual(Object.keys(c2.mcpServers).sort(), ['chrome-devtools', 'mine']);
  assert.equal(c2.oauthAccount.id, 1);
  const base = JSON.parse(readFileSync(sb.env.ACM_CLAUDE_GLOBAL_JSON, 'utf8'));
  assert.deepEqual(Object.keys(base.mcpServers).sort(), ['chrome-devtools', 'mine']);
  assert.match(readFileSync(join(sb.codexBase, 'config.toml'), 'utf8'), /\[mcp_servers\.jira\][\s\S]*acm managed[\s\S]*chrome-devtools/);
  // Removing from the registry removes only what acm added.
  const cfg2 = loadConfig();
  delete cfg2.mcp.servers['chrome-devtools'];
  saveConfig(cfg2);
  syncAll(loadConfig());
  const after = JSON.parse(readFileSync(sb.env.ACM_CLAUDE_GLOBAL_JSON, 'utf8'));
  assert.deepEqual(Object.keys(after.mcpServers), ['mine']);
  assert.doesNotMatch(readFileSync(join(sb.codexBase, 'config.toml'), 'utf8'), /chrome-devtools/);
});

test('history index covers both platforms, search ignores Vietnamese accents', async () => {
  const cfg = loadConfig();
  const db = openHubIndex(cfg);
  const stats = await indexAll(db, cfg.hub);
  assert.ok(stats.indexed >= 2);
  const hits = searchMessages(db, 'dang nhap');
  assert.ok(hits.some((h) => h.provider === 'claude' && h.title === 'Lỗi đăng nhập'));
  assert.ok(searchMessages(db, 'bao cao excel').some((h) => h.provider === 'codex'));
  const again = await indexAll(db, cfg.hub);
  assert.equal(again.indexed, 0, 'unchanged files are skipped');
  assert.ok(recentSessions(db, {}).length >= 2);
  db.close();
});

/* ---------- failover with a fake runner ---------- */

function fakeRunner(script) {
  const calls = [];
  const run = async (opts) => {
    calls.push({ profile: opts.profile.name, vendor: opts.vendorSessionId, prompt: opts.prompt, settings: opts.settings });
    const step = script.shift();
    if (step.fail) return { ok: false, text: step.text ?? '', vendorSessionId: opts.vendorSessionId, error: { kind: step.fail, message: step.message ?? step.fail, resetAt: step.resetAt ?? null } };
    return { ok: true, text: step.text, vendorSessionId: opts.vendorSessionId ?? step.newId };
  };
  return { run, calls };
}

test('quota on one account -> next account of same platform resumes the same native session', async () => {
  const cfg = loadConfig();
  // Make the "not logged in" accounts usable for this test.
  cfg.pool.order = ['claude-main', 'claude-2', 'codex-main', 'codex-2'];
  saveConfig(cfg);
  const chat = createChat(cfg, { cwd: 'D:\\work\\app' });
  const r = fakeRunner([
    { text: 'xin chào', newId: 'claude-sess-1' },
    { fail: 'quota', message: 'usage limit reached', resetAt: Date.now() + 3_600_000, text: 'đang làm dở' },
    { text: 'xong việc 2' },
  ]);
  const ui = { status: silent, warn: silent, event: silent };
  const t1 = await sendMessage(cfg, chat, 'việc 1', { runTurn: r.run, ui });
  assert.equal(t1.profile, 'claude-main');
  const t2 = await sendMessage(loadConfig(), chat, 'việc 2', { runTurn: r.run, ui });
  assert.equal(t2.ok, true);
  assert.equal(t2.profile, 'claude-2');
  assert.equal(r.calls[2].vendor, 'claude-sess-1', 'same native Claude session, other account');
  assert.match(r.calls[2].prompt, /bị ngắt giữa chừng/);
  assert.equal(r.calls[2].settings.model, 'opus', 'per-account model applied');
  const st = loadState();
  assert.ok(st.profiles['claude-main'].cooldownUntil > Date.now());
});

test('whole platform exhausted -> other platform gets a handoff brief; coming back gets the missed turns', async () => {
  const cfg = loadConfig();
  const chat = createChat(cfg, { cwd: 'D:\\work\\app' });
  const ui = { status: silent, warn: silent, event: silent };
  const r = fakeRunner([
    { text: 'claude trả lời 1', newId: 'c-1' },
    { fail: 'quota', message: 'limit' },
    { fail: 'auth', message: 'Please run /login' },
    { text: 'codex trả lời 2', newId: 'x-1' },
  ]);
  // claude-main is cooling down from the previous test, so claude-2 answers first.
  const a = await sendMessage(loadConfig(), chat, 'câu 1', { runTurn: r.run, ui });
  assert.equal(a.profile, 'claude-2');
  const b = await sendMessage(loadConfig(), chat, 'câu 2', { runTurn: r.run, ui });
  assert.equal(b.profile, 'codex-2', 'codex-main hit auth, codex-2 took over');
  assert.equal(r.calls[2].profile, 'codex-main');
  assert.match(r.calls[2].prompt, /tiếp nối một cuộc trò chuyện/);
  assert.match(r.calls[2].prompt, /claude trả lời 1/);
  assert.equal(r.calls[3].vendor, null, 'codex starts a fresh native session');
  assert.equal(loadState().profiles['codex-main'].needsLogin, true);

  // Claude accounts recover: the Claude session resumes and is told what Codex did meanwhile.
  const st = loadState();
  for (const n of ['claude-main', 'claude-2']) Object.assign(profileState(st, n), { cooldownUntil: 0, needsLogin: false });
  saveState(st);
  chat.current = 'claude-2';
  const r2 = fakeRunner([{ text: 'claude trả lời 3' }]);
  await sendMessage(loadConfig(), chat, 'câu 3', { runTurn: r2.run, ui });
  assert.equal(r2.calls[0].vendor, 'c-1');
  assert.match(r2.calls[0].prompt, /Trong lúc bạn vắng mặt/);
  assert.match(r2.calls[0].prompt, /codex trả lời 2/);
  assert.equal(readChatTranscript(cfg, chat.id).length, 6);
});

test('all accounts exhausted reports the earliest reset', async () => {
  const cfg = loadConfig();
  const st = loadState();
  const soon = Date.now() + 600_000;
  for (const n of Object.keys(cfg.profiles)) Object.assign(profileState(st, n), { cooldownUntil: n === 'codex-2' ? soon : soon + 9e6, needsLogin: false });
  saveState(st);
  const chat = createChat(cfg, { cwd: 'D:\\w' });
  const res = await sendMessage(cfg, chat, 'hi', { runTurn: async () => assert.fail('must not run'), ui: {} });
  assert.equal(res.exhausted, true);
  assert.match(res.error.message, /codex-2/);
  assert.equal(pickProfile(cfg, st, chat), null);
});

test('least-used strategy prefers the account with most quota left', () => {
  const cfg = loadConfig();
  cfg.pool.strategy = 'least-used';
  const st = { profiles: {
    'claude-main': { quota: { windows: [{ name: '5h', usedPercent: 80 }] } },
    'claude-2': { quota: { windows: [{ name: '5h', usedPercent: 10 }] } },
    'codex-main': { quota: { windows: [{ name: '5h', usedPercent: 5 }] } },
  } };
  assert.equal(pickProfile(cfg, st, { current: null }).name, 'codex-main');
  assert.equal(pickProfile(cfg, st, { current: 'claude-main' }).name, 'claude-main', 'sticky current account');
  cfg.pool.strategy = 'priority';
});

test('an old native session can be imported into one chat', async () => {
  const cfg = loadConfig();
  const r = await importSession(cfg, 'aaaaaaaa');
  assert.equal(r.provider, 'codex');
  assert.equal(r.messages, 2);
  assert.equal(r.chat.cwd, 'D:\\work\\api');
  assert.deepEqual(r.chat.vendors.codex, { id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', synced: 2 });
});

test('removing an account never deletes shared history', () => {
  const cfg = loadConfig();
  removeProfile(cfg, 'claude-2');
  assert.ok(existsSync(join(sb.claudeBase, 'projects', 'D--work-app', '11111111-2222-3333-4444-555555555555.jsonl')));
  assert.ok(existsSync(join(sb.claudeBase, 'skills', 'my-skill', 'SKILL.md')));
  assert.throws(() => removeProfile(loadConfig(), 'claude-main'));
});
