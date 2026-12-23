import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { appendChatTranscript, createChat, loadChat, readChatTranscript, saveChat, writeQueue } from '../src/chats.mjs';
import { loadConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { describeSchedule, isDue, nextRun, normalizeSchedule } from '../src/schedule.mjs';
import { usageStats } from '../src/stats.mjs';
import { turnTokens } from '../src/runners.mjs';
import { BUILTIN_PRESETS, runTeam } from '../src/team.mjs';
import { applyWorktree, createWorktree, removeWorktree, worktreeBlocker } from '../src/worktree.mjs';
import { createAcmServer } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
const cfg = initAcm({ log: silent });

/* ---------------- schedules ---------------- */

test('schedules: checked input, next run for interval / daily / weekly, due when its time came', () => {
  const now = new Date(2026, 11, 14, 10, 0).getTime(); // Monday 10:00
  assert.throws(() => normalizeSchedule({ prompt: '', kind: 'daily', at: '08:00' }), /nội dung/);
  assert.throws(() => normalizeSchedule({ prompt: 'x', kind: 'interval', every: 5 }), /15 phút/);
  assert.throws(() => normalizeSchedule({ prompt: 'x', kind: 'daily', at: '25:00' }), /HH:MM/);
  assert.throws(() => normalizeSchedule({ prompt: 'x', kind: 'weekly', at: '08:00', days: [] }), /ngày/);
  const daily = normalizeSchedule({ prompt: 'Tóm tắt Jira', kind: 'daily', at: '8:30' }, null, now);
  assert.equal(daily.at, '08:30');
  assert.equal(new Date(daily.nextAt).getDate(), 15, 'today 08:30 has passed: tomorrow');
  const weekly = normalizeSchedule({ prompt: 'x', kind: 'weekly', at: '09:00', days: [3, 1] }, null, now);
  assert.equal(new Date(weekly.nextAt).getDay(), 3, 'Monday 09:00 passed: Wednesday');
  assert.equal(describeSchedule(weekly), 'T2, T4 lúc 09:00');
  const every = normalizeSchedule({ prompt: 'x', kind: 'interval', every: 60 }, null, now);
  assert.equal(every.nextAt, now + 3_600_000);
  assert.equal(describeSchedule(every), 'mỗi 1 giờ');
  assert.equal(isDue(every, now), false);
  assert.equal(isDue(every, now + 3_600_000), true);
  assert.equal(isDue({ ...every, enabled: false }, now + 3_600_000), false);
  assert.equal(nextRun(daily, new Date(2026, 11, 15, 8, 0).getTime()), new Date(2026, 11, 15, 8, 30).getTime());
});

/* ---------------- stats ---------------- */

test('turn tokens: Claude result usage and Codex turn.completed usage', () => {
  assert.deepEqual(turnTokens('claude', { input_tokens: 5, cache_creation_input_tokens: 100, cache_read_input_tokens: 2000, output_tokens: 40 }), { input: 105, cached: 2000, output: 40, written: 100 });
  assert.deepEqual(turnTokens('codex', { input_tokens: 1200, cached_input_tokens: 1000, output_tokens: 80 }), { input: 200, cached: 1000, output: 80 });
  assert.equal(turnTokens('claude', null), null);
  assert.equal(turnTokens('codex', { input_tokens: 0 }), null);
});

test('usage stats: turns, time and cost by day, account and project; imported and team turns handled', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'acm-stats-'));
  const chat = createChat(cfg, { cwd });
  const ts = new Date().toISOString();
  appendChatTranscript(cfg, chat.id, [
    { ts, role: 'user', text: 'a' },
    { ts, role: 'assistant', text: 'b', profile: 'claude-main', provider: 'claude', cost: 0.5, ms: 60_000, tokens: { input: 100, cached: 1000, output: 50 } },
    { ts, role: 'assistant', text: 'c', profile: 'claude-main', provider: 'claude', imported: true, cost: 9 },
    { ts, role: 'assistant', text: 'd', profile: 'nhóm agent', provider: 'team', cost: 0.25, ms: 30_000, tokens: { input: 30, cached: 0, output: 20 }, usage: [{ profile: 'claude-main', cost: 0.25, runs: 2, tokens: { input: 10, cached: 0, output: 5 } }, { profile: 'codex-main', cost: 0, runs: 3, tokens: { input: 20, cached: 0, output: 15 } }] },
  ]);
  const st = usageStats(cfg, { days: 7 });
  const mine = st.byProject.find((p) => p.cwd === cwd);
  assert.deepEqual({ turns: mine.turns, cost: mine.cost, ms: mine.ms }, { turns: 2, cost: 0.75, ms: 90_000 });
  const claude = st.byProfile.find((p) => p.profile === 'claude-main');
  assert.equal(claude.cost, 0.75);
  assert.deepEqual(mine.tokens, { input: 130, cached: 1000, output: 70, total: 1200 });
  assert.equal(claude.tokens.total, 1165);
  assert.equal(st.byProfile.find((p) => p.profile === 'codex-main').tokens.total, 35);
  assert.equal(st.byProfile.find((p) => p.profile === 'codex-main').turns, 3);
  assert.equal(st.byDay.length, 7);
  assert.ok(st.byDay.at(-1).turns >= 2);
});

test('usage stats: a suggestion counts as used when the next message is it, or nearly', () => {
  const before = usageStats(cfg, { days: 7 }).hints;
  const chat = createChat(cfg, { cwd: mkdtempSync(join(tmpdir(), 'acm-hints-')) });
  const ts = new Date().toISOString();
  const reply = (hint) => ({ ts, role: 'assistant', text: `xong\n\`\`\`acm-next\n${hint}\n\`\`\``, profile: 'claude-main', provider: 'claude' });
  appendChatTranscript(cfg, chat.id, [
    reply('Chạy lại toàn bộ test'), { ts, role: 'user', text: 'chạy lại toàn bộ test.' },
    reply('Commit giúp tôi'), { ts, role: 'user', text: 'đổi màu nút sang xanh' },
    reply('Không ai trả lời câu này'),
  ]);
  const after = usageStats(cfg, { days: 7 }).hints;
  assert.deepEqual({ shown: after.shown - before.shown, used: after.used - before.used }, { shown: 2, used: 1 });
});

/* ---------------- worktrees ---------------- */

const gitRun = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd }).toString();

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'acm-repo-'));
  gitRun(dir, 'init', '-q');
  writeFileSync(join(dir, '.gitignore'), 'node_modules/\n');
  writeFileSync(join(dir, 'a.txt'), 'a1\n');
  gitRun(dir, 'add', '-A');
  gitRun(dir, 'commit', '-q', '-m', 'init');
  writeFileSync(join(dir, 'a.txt'), 'a2 (chưa commit)\n'); // uncommitted change
  writeFileSync(join(dir, 'new.txt'), 'mới, chưa add\n'); // untracked file
  mkdirSync(join(dir, 'node_modules', 'dep'), { recursive: true });
  writeFileSync(join(dir, 'node_modules', 'dep', 'index.js'), 'dep');
  return dir;
}

test('worktree: starts from the folder as it is, merges the task back, keeps the project safe', async () => {
  const dir = repo();
  assert.equal(await worktreeBlocker(dir), null);
  assert.match(await worktreeBlocker(mkdtempSync(join(tmpdir(), 'acm-nogit-'))), /repo git/);
  const wt = await createWorktree(cfg, dir, 't1');
  assert.equal(readFileSync(join(wt.path, 'a.txt'), 'utf8'), 'a2 (chưa commit)\n');
  assert.equal(readFileSync(join(wt.path, 'new.txt'), 'utf8'), 'mới, chưa add\n');
  assert.equal(readFileSync(join(wt.path, 'node_modules', 'dep', 'index.js'), 'utf8'), 'dep', 'dependencies linked in');
  writeFileSync(join(wt.path, 'b.txt'), 'từ task\n');
  writeFileSync(join(wt.path, 'new.txt'), 'task sửa\n');
  const r = await applyWorktree(dir, wt.path, wt.base);
  assert.equal(r.applied, true);
  assert.deepEqual(r.files.sort(), ['b.txt', 'new.txt']);
  assert.equal(readFileSync(join(dir, 'b.txt'), 'utf8'), 'từ task\n');
  assert.equal(readFileSync(join(dir, 'new.txt'), 'utf8'), 'task sửa\n');
  assert.equal(await removeWorktree(dir, wt.path), true);
  assert.equal(existsSync(wt.path), false);
  assert.equal(readFileSync(join(dir, 'node_modules', 'dep', 'index.js'), 'utf8'), 'dep', 'project dependencies untouched');
  assert.equal(gitRun(dir, 'rev-list', '--count', 'HEAD').trim(), '1', 'nothing committed in the project');
  assert.equal(gitRun(dir, 'worktree', 'list').trim().split('\n').length, 1);
});

test('worktree: a patch that does not apply leaves the project as it was and is saved', async () => {
  const dir = repo();
  const wt = await createWorktree(cfg, dir, 't2');
  writeFileSync(join(wt.path, 'a.txt'), 'task đổi a\n');
  writeFileSync(join(dir, 'a.txt'), 'người dùng đổi a trong lúc đó\n');
  const r = await applyWorktree(dir, wt.path, wt.base);
  assert.equal(r.applied, false);
  assert.ok(existsSync(r.patchFile));
  assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'người dùng đổi a trong lúc đó\n');
  await removeWorktree(dir, wt.path);
});

test('team: isolated parallel tasks each work in a worktree, their changes all land in the project', async () => {
  const dir = repo();
  const chat = createChat(cfg, { cwd: dir });
  chat.team = { enabled: true, isolate: true, parallel: 2, maxTasks: 4, reviewRounds: 0 };
  const cwds = [];
  const runTurn = async ({ prompt, cwd, profile }) => {
    if (prompt.includes('agent LẬP KẾ HOẠCH')) {
      return { ok: true, vendorSessionId: 'p', text: '```json\n{"summary":"2 phần","tasks":[{"id":"t1","title":"API","role":"coder","detail":"api","files":["api.js"]},{"id":"t2","title":"UI","role":"coder","detail":"ui","files":["ui.js"]}]}\n```' };
    }
    if (prompt.includes('agent REVIEW')) {
      // the reviewer sees both results in the project folder itself
      assert.equal(cwd, dir);
      assert.ok(existsSync(join(dir, 'api.js')) && existsSync(join(dir, 'ui.js')));
      return { ok: true, vendorSessionId: 'r', text: '```json\n{"ok":true,"summary":"Ổn"}\n```' };
    }
    cwds.push(cwd);
    assert.notEqual(cwd, dir, 'workers run in their own worktree');
    assert.match(prompt, /git worktree/);
    const name = prompt.includes('TASK CỦA BẠN: t1') ? 'api.js' : 'ui.js';
    writeFileSync(join(cwd, name), `// ${profile.name}\n`);
    return { ok: true, vendorSessionId: `w-${name}`, text: `đã viết ${name}` };
  };
  const r = await runTeam(cfg, chat, 'Làm API và UI', { runTurn, ui: {} });
  assert.equal(r.ok, true);
  assert.equal(new Set(cwds).size, 2);
  assert.ok(existsSync(join(dir, 'api.js')) && existsSync(join(dir, 'ui.js')));
  for (const c of cwds) assert.equal(existsSync(c), false, 'worktree removed after merge');
  const last = readChatTranscript(cfg, chat.id).at(-1);
  assert.ok(Array.isArray(last.usage) && last.usage.length > 0, 'per-account usage recorded');
});

test('team presets: built-ins are valid teams', () => {
  for (const p of BUILTIN_PRESETS) {
    assert.ok(p.team.roles.some((r) => r.kind === 'planner') && p.team.roles.some((r) => r.kind === 'worker') && p.team.roles.some((r) => r.kind === 'reviewer'), p.id);
  }
});

/* ---------------- through the web server ---------------- */

const seen = [];
const app = createAcmServer({
  runTurn: async (o) => { seen.push(o.prompt); return { ok: true, text: 'đã chạy theo lịch', vendorSessionId: 's', cost: 0.01 }; },
  token: 'p3-token', spawnLogin: () => {},
});
let port;
before(async () => { await new Promise((ok) => app.server.listen(0, '127.0.0.1', ok)); port = app.server.address().port; });
after(() => app.server.close());
function call(method, path, body) {
  return new Promise((ok, fail) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers: { 'x-acm-token': 'p3-token', ...(body ? { 'content-type': 'application/json' } : {}) } }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => ok({ status: res.statusCode, json: () => JSON.parse(data) }));
    });
    req.on('error', fail);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

test('web: discard only untouched empty chats', async () => {
  const create = async () => (await call('POST', '/api/chats', { cwd: cfg.hub })).json();
  const discard = chat => call('DELETE', `/api/chats/${chat.id}?ifEmpty=${encodeURIComponent(chat.updatedAt)}`);
  const empty = await create();
  assert.equal((await discard(empty)).json().id, empty.id);
  assert.throws(() => loadChat(cfg, empty.id));
  const used = await create();
  appendChatTranscript(cfg, used.id, [{ role: 'user', text: 'keep' }]);
  assert.equal((await discard(used)).json().skipped, true);
  assert.equal(readChatTranscript(cfg, used.id).length, 1);
  const renamed = await create();
  await call('PATCH', `/api/chats/${renamed.id}`, { title: 'keep' });
  assert.equal((await discard(renamed)).json().skipped, true);
  const queued = await create();
  writeQueue(cfg, queued.id, [{ text: 'pending' }]);
  assert.equal((await discard(queued)).json().skipped, true);
  const changed = await create();
  assert.equal((await discard({ ...changed, updatedAt: 'stale' })).json().skipped, true);
});

test('web: schedules are added, run when due (once), and keep the app from closing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'acm-sched-'));
  const chat = (await call('POST', '/api/chats', { cwd: dir })).json();
  const bad = await call('POST', `/api/chats/${chat.id}/schedules`, { prompt: 'x', kind: 'interval', every: 1 });
  assert.equal(bad.status, 400);
  const r = (await call('POST', `/api/chats/${chat.id}/schedules`, { prompt: 'Kiểm tra build', kind: 'interval', every: 60 })).json();
  const s = r.chat.schedules[0];
  assert.ok(s.nextAt > Date.now());
  assert.deepEqual(app.tickSchedules(), []);
  assert.equal(app.status().busy, true, 'an enabled schedule keeps acm running');
  assert.deepEqual(app.status().updateBlockedBy ?? [], [], 'nothing holds an update back, and if something does it is named (F16-01)');
  assert.equal(app.status().updateBlocked, false);
  // pretend acm was closed past two slots: one run now, next slot after now
  const c = loadChat(loadConfig(), chat.id);
  c.schedules[0].nextAt = Date.now() - 2 * 3_600_000;
  saveChat(loadConfig(), c);
  const started = app.tickSchedules();
  assert.equal(started.length, 1);
  for (let i = 0; i < 50 && !readChatTranscript(loadConfig(), chat.id).length; i++) await new Promise((ok) => setTimeout(ok, 50));
  assert.match(seen.at(-1), /\[Lịch hẹn · mỗi 1 giờ\] Kiểm tra build/);
  const after1 = loadChat(loadConfig(), chat.id).schedules[0];
  assert.ok(after1.nextAt > Date.now() && after1.lastAt);
  assert.deepEqual(app.tickSchedules(), [], 'not run twice');
  await call('PATCH', `/api/chats/${chat.id}/schedules/${s.id}`, { enabled: false });
  app.tickSchedules();
  // the scheduled turn itself may still be finishing (checkpoint, cleanup)
  for (let i = 0; i < 60 && app.status().busy; i++) await new Promise((ok) => setTimeout(ok, 50));
  assert.equal(app.status().busy, false);
  assert.equal((await call('DELETE', `/api/chats/${chat.id}/schedules/${s.id}`)).json().chat.schedules.length, 0);
});

test('web: team presets can be saved and deleted; built-ins cannot; stats answer', async () => {
  const list = (await call('GET', '/api/team-presets')).json().presets;
  assert.ok(list.some((p) => p.id === 'jira'));
  const saved = (await call('POST', '/api/team-presets', { name: 'Của tôi', team: { parallel: 3, roles: BUILTIN_PRESETS[1].team.roles } })).json();
  assert.equal(saved.preset.team.parallel, 3);
  assert.equal(saved.preset.team.enabled, undefined);
  assert.equal((await call('DELETE', '/api/team-presets/jira')).status, 400);
  const left = (await call('DELETE', `/api/team-presets/${saved.preset.id}`)).json().presets;
  assert.ok(!left.some((p) => p.id === saved.preset.id));
  const st = (await call('GET', '/api/stats?days=7')).json();
  assert.equal(st.byDay.length, 7);
});

test('web: a chat picks a team by name; editing that team in settings changes the chat too', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'acm-pick-'));
  const chat = (await call('POST', '/api/chats', { cwd: dir })).json();
  assert.equal((await call('PATCH', `/api/chats/${chat.id}`, { team: { mode: 'inherit', preset: 'nope' } })).status, 400);
  const mine = (await call('POST', '/api/team-presets', { name: 'Nhóm thử', team: BUILTIN_PRESETS[0].team })).json().preset;
  let view = (await call('PATCH', `/api/chats/${chat.id}`, { team: { mode: 'inherit', preset: mine.id } })).json().chat;
  assert.equal(view.team.preset, mine.id);
  assert.equal(view.team.effective, 'auto', 'settings say one agent: a chat that picked a team decides per message');
  assert.deepEqual(loadChat(loadConfig(), chat.id).team, { mode: 'inherit', preset: mine.id }, 'only the name is kept in the chat');
  // built-ins cannot be edited; yours can, in place, and the chat follows
  assert.equal((await call('PUT', '/api/team-presets/default', { team: { parallel: 4 } })).status, 400);
  const roles = mine.team.roles.map((r) => (r.kind === 'worker' ? { ...r, label: 'Dev mới' } : r));
  const upd = (await call('PUT', `/api/team-presets/${mine.id}`, { name: 'Nhóm thử 2', team: { ...mine.team, roles, parallel: 4 } })).json();
  assert.equal(upd.preset.id, mine.id);
  assert.equal(upd.preset.name, 'Nhóm thử 2');
  view = (await call('GET', `/api/chats/${chat.id}`)).json().chat;
  assert.equal(view.team.parallel, 4);
  assert.ok(view.team.roles.some((r) => r.label === 'Dev mới'));
  // back to settings' team: nothing of the old team stays in the chat
  view = (await call('PATCH', `/api/chats/${chat.id}`, { team: { mode: 'inherit', preset: null } })).json().chat;
  assert.equal(view.team.preset, null);
  assert.equal(view.team.custom, false);
  assert.equal(view.team.effective, 'off');
  await call('DELETE', `/api/team-presets/${mine.id}`);
});

test('worktrees folder is left clean by the tests above', () => {
  const root = join(cfg.hub, 'worktrees');
  const left = existsSync(root) ? readdirSync(root).filter((f) => !f.endsWith('.patch')) : [];
  // the conflict test removes its worktree explicitly; nothing else may linger
  assert.deepEqual(left, []);
});

test('claudeTurnCost: counts the turn, not the session running total', async () => {
  const { claudeTurnCost } = await import('../src/runners.mjs');
  const r = (total, mu, u) => ({ total_cost_usd: total, modelUsage: { m: mu }, usage: u });
  const sid = `cost-${Date.now()}`;
  // the numbers claude gave: new, warm, then --resume (all running totals)
  const u = { input_tokens: 2, cache_creation_input_tokens: 0, cache_read_input_tokens: 40000, output_tokens: 4 };
  const t1 = claudeTurnCost(sid, r(0.00038386, { inputTokens: 2, cacheReadInputTokens: 38166, cacheCreationInputTokens: 0, outputTokens: 4 }, u));
  const t2 = claudeTurnCost(sid, r(0.00080534, { inputTokens: 4, cacheReadInputTokens: 80094, cacheCreationInputTokens: 0, outputTokens: 8 }, u));
  const t3 = claudeTurnCost(sid, r(0.00136856, { inputTokens: 6, cacheReadInputTokens: 122036, cacheCreationInputTokens: 708, outputTokens: 12 }, u));
  // the first has no earlier total: its whole token share is all there is
  assert.ok(Math.abs(t1 - 0.00038386) < 1e-9);
  assert.ok(Math.abs(t2 - (0.00080534 - 0.00038386)) < 1e-9);
  assert.ok(Math.abs(t3 - (0.00136856 - 0.00080534)) < 1e-9);
  assert.ok(Math.abs(t1 + t2 + t3 - 0.00136856) < 1e-9, 'the turns add up to the session');
  // a session seen for the first time with a total already run up: only this turn's share
  const late = claudeTurnCost(`${sid}-x`, r(1.0, { inputTokens: 0, cacheReadInputTokens: 900_000, cacheCreationInputTokens: 0, outputTokens: 0 }, { input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 90_000, output_tokens: 0 }));
  assert.ok(Math.abs(late - 0.1) < 1e-9);
  // claude started counting again (the total went back): no negative cost
  const again = claudeTurnCost(sid, r(0.0002, { inputTokens: 2, cacheReadInputTokens: 1000, cacheCreationInputTokens: 0, outputTokens: 4 }, { input_tokens: 2, cache_creation_input_tokens: 0, cache_read_input_tokens: 1000, output_tokens: 4 }));
  assert.ok(again >= 0 && again <= 0.0002);
  assert.equal(claudeTurnCost(sid, { usage: {} }), null, 'no total reported');
});

test('fixEntries: old Claude turns get their own cost back, safely more than once', async () => {
  const { fixEntries } = await import('../src/cost-fix.mjs');
  const a = (cost, extra = {}) => ({ role: 'assistant', provider: 'claude', cost, ...extra });
  const es = [{ role: 'user', text: 'x' }, a(1), { role: 'assistant', provider: 'codex', cost: 0 }, a(3), a(6), a(0.5), a(2)];
  const r = fixEntries(es);
  assert.deepEqual(es.filter((e) => e.provider === 'claude').map((e) => e.cost), [1, 2, 3, 0.5, 1.5], 'a total that went back keeps its value');
  assert.equal(r.before, 12.5);
  assert.equal(r.after, 8);
  // again (and with turns a newer acm saved after them): nothing moves
  es.push(a(0.25, { costTurn: true }));
  const again = fixEntries(es);
  assert.equal(again.changed, 0);
  assert.deepEqual(es.filter((e) => e.provider === 'claude').map((e) => e.cost), [1, 2, 3, 0.5, 1.5, 0.25]);
  // an old turn written after a fix (an older acm still running): counted from the last raw total
  es.splice(es.length - 1, 0, a(2.5));
  fixEntries(es);
  assert.equal(es.at(-2).cost, 0.5);
});
