import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createChat, readChatTranscript } from '../src/chats.mjs';
import { saveState } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { normalizeCommands, normalizeTeam, runTeam, taskScheduler, turnTeamMode } from '../src/team.mjs';

import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
const cfg = initAcm({ log: silent });

/** Fake agents: answer by the role found in the prompt. */
function fakeRunTurn(log, { quotaOnce = null, reviewFails = 1 } = {}) {
  let reviews = 0;
  let quotaHit = false;
  return async ({ profile, settings, prompt, vendorSessionId }) => {
    log.push({ profile: profile.name, provider: profile.provider, settings, resume: vendorSessionId, head: prompt.slice(0, 80) });
    if (quotaOnce && profile.name === quotaOnce && !quotaHit) {
      quotaHit = true;
      return { ok: false, text: '', error: { kind: 'quota', message: 'limit', resetAt: Date.now() + 3_600_000 } };
    }
    const sid = vendorSessionId ?? `${profile.provider}-${log.length}`;
    if (prompt.includes('agent LẬP KẾ HOẠCH')) {
      return { ok: true, vendorSessionId: sid, text: 'Kế hoạch:\n```json\n{"summary":"hai phần độc lập","tasks":[{"id":"t1","title":"API","role":"coder","detail":"làm api","files":["api.js"]},{"id":"t2","title":"UI","role":"coder","detail":"làm ui","files":["ui.js"]},{"id":"t3","title":"Nối","role":"coder","detail":"nối api và ui","after":["t1","t2"]}]}\n```' };
    }
    if (prompt.includes('agent REVIEW')) {
      assert.match(prompt, /Xem trước trong chat:.*video ngắn MP4\/WebM/);
      reviews++;
      const ok = reviews > reviewFails;
      return { ok: true, vendorSessionId: sid, text: `\`\`\`json\n${JSON.stringify(ok ? { ok: true, summary: 'Ổn\n\n![Demo](outputs/demo.webm)' } : { ok: false, summary: 'Thiếu kiểm tra lỗi', fixes: [{ task: 't1', detail: 'bắt lỗi 500' }] })}\n\`\`\`` };
    }
    return { ok: true, vendorSessionId: sid, text: `xong ${prompt.includes('Agent review yêu cầu sửa') ? 'sửa' : 'task'}` };
  };
}

test('team config is normalized: one planner, one reviewer, at least one worker, bounded numbers', () => {
  const t = normalizeTeam({ enabled: true, parallel: 99, roles: [{ id: 'x', kind: 'worker', agent: 'nobody' }, { kind: 'reviewer' }, { kind: 'reviewer' }] }, cfg);
  assert.equal(t.parallel, 4);
  assert.equal(t.roles.filter((r) => r.kind === 'planner').length, 1);
  assert.equal(t.roles.filter((r) => r.kind === 'reviewer').length, 1);
  assert.equal(t.roles.find((r) => r.id === 'x').agent, 'auto');
});

test('plan → parallel tasks (respecting "after") → review → fix on the same session → re-review', async () => {
  const chat = createChat(cfg, { cwd: 'D:\\work\\app' });
  chat.team = normalizeTeam({ enabled: true }, cfg);
  const log = [];
  const events = [];
  const r = await runTeam(cfg, chat, 'Làm tính năng báo cáo', { runTurn: fakeRunTurn(log), ui: { event: (e) => events.push(e) } });
  assert.equal(r.ok, true);
  assert.equal(r.review.ok, true);
  // planner on Claude, read-only; coders on Codex; reviewer on Claude
  assert.equal(log[0].provider, 'claude');
  assert.equal(log[0].settings.permissionMode, 'default');
  const coderRuns = log.filter((l) => l.head.includes('Viết code'));
  assert.ok(coderRuns.every((l) => l.provider === 'codex'));
  // t3 ran after t1 and t2
  const order = events.filter((e) => e.type === 'team' && e.phase === 'task' && e.status === 'done' && !e.fix).map((e) => e.id);
  assert.equal(order[2], 't3');
  // the fix went back to t1's own session
  const fix = log.find((l) => l.head.includes('Agent review yêu cầu sửa'));
  assert.ok(fix.resume, 'fix resumes the task session');
  assert.equal(events.filter((e) => e.phase === 'review' && e.status === 'done').length, 2);
  const tr = readChatTranscript(cfg, chat.id);
  assert.equal(tr.at(-1).provider, 'team');
  assert.match(tr.at(-1).text, /Review: đạt/);
  assert.match(tr.at(-1).text, /\n!\[Demo\]\(outputs\/demo\.webm\)/);
});

test('an agent out of quota is replaced by another account and the team still finishes', async () => {
  const chat = createChat(cfg, { cwd: 'D:\\work\\app' });
  chat.team = normalizeTeam({ enabled: true, reviewRounds: 0 }, cfg);
  const log = [];
  const r = await runTeam(cfg, chat, 'Việc nhỏ', { runTurn: fakeRunTurn(log, { quotaOnce: 'claude-main', reviewFails: 0 }), ui: {} });
  assert.equal(r.ok, true);
  assert.equal(log[0].profile, 'claude-main');
  assert.equal(log[1].profile, 'codex-main'); // planner moved to the other platform
});

/* ---------------- modes, commands, auto, stream ---------------- */

test('team mode: chat wins over settings, "inherit" follows settings, /team and /solo pick for one message', () => {
  const c = { ...cfg, team: { mode: 'auto', preset: 'default' } };
  assert.deepEqual(turnTeamMode(c, { team: { mode: 'inherit' } }, 'làm web'), { mode: 'auto', text: 'làm web' });
  assert.equal(turnTeamMode(c, { team: { mode: 'off' } }, 'x').mode, 'solo');
  assert.equal(turnTeamMode(c, { team: { mode: 'always' } }, 'x').mode, 'team');
  assert.equal(turnTeamMode({ ...cfg, team: { mode: 'off' } }, {}, 'x').mode, 'solo');
  // chats saved before modes: "enabled" means always
  assert.equal(turnTeamMode({ ...cfg, team: { mode: 'off' } }, { team: { enabled: true } }, 'x').mode, 'team');
  assert.deepEqual(turnTeamMode(c, { team: { mode: 'off' } }, '/team làm slide'), { mode: 'team', text: 'làm slide' });
  assert.deepEqual(turnTeamMode(c, { team: { mode: 'always' } }, '/SOLO sửa typo'), { mode: 'solo', text: 'sửa typo' });
  assert.equal(turnTeamMode(c, {}, '/teamwork là gì').mode, 'auto', 'only the whole word counts');
  const t = normalizeTeam({ mode: 'inherit' }, c);
  assert.equal(t.effective, 'auto');
  assert.equal(t.enabled, true);
});

test('role commands are plain program prefixes only', () => {
  assert.deepEqual(normalizeCommands('npm, ffmpeg\nnpm run build, npm'), ['npm', 'ffmpeg', 'npm run build']);
  assert.deepEqual(normalizeCommands(['rm -rf /; x', '*', 'a"b', 'curl | sh', '$(x)', 'node']), ['node']);
});

test('a template chosen in settings is what chats start from; web/slides/video put Codex on thinking and drawing', () => {
  const t = normalizeTeam(undefined, { ...cfg, team: { mode: 'auto', preset: 'video' } });
  assert.equal(t.stream, true);
  assert.equal(t.roles.find((r) => r.kind === 'planner').agent, 'codex');
  assert.equal(t.roles.find((r) => r.id === 'artist').agent, 'codex');
  assert.match(t.roles.find((r) => r.id === 'artist').instructions, /dưới 500 KB/);
  const builder = t.roles.find((r) => r.id === 'builder');
  assert.equal(builder.agent, 'claude');
  assert.ok(builder.commands.includes('ffmpeg'));
});

test('auto: the planner calls it small, nothing else runs and the caller gets { simple }', async () => {
  const chat = createChat(cfg, { cwd: 'D:\\work\\app' });
  chat.team = { mode: 'auto' };
  const log = [];
  const runTurn = async ({ profile, prompt }) => {
    log.push({ provider: profile.provider, prompt });
    return { ok: true, vendorSessionId: 's1', text: '```json\n{"simple":true}\n```' };
  };
  const r = await runTeam(cfg, chat, 'giải thích hàm này', { runTurn, ui: {}, auto: true });
  assert.equal(r.simple, true);
  assert.equal(log.length, 1);
  assert.match(log[0].prompt, /"simple":true/);
  assert.equal(readChatTranscript(cfg, chat.id).length, 0, 'nothing written: the single agent turn writes it');
});

test('auto: a real plan still runs as a team ("simple" is ignored once tasks exist)', async () => {
  const chat = createChat(cfg, { cwd: 'D:\\work\\app' });
  chat.team = { mode: 'auto', reviewRounds: 0 };
  const log = [];
  const r = await runTeam(cfg, chat, 'làm tính năng', { runTurn: fakeRunTurn(log, { reviewFails: 0 }), ui: {}, auto: true });
  assert.equal(r.simple, undefined);
  assert.equal(r.ok, true);
  assert.ok(log.length >= 5);
});

test('stream: a task the planner sends early starts before the plan is finished, and is not run twice', async () => {
  const chat = createChat(cfg, { cwd: 'D:\\work\\app' });
  chat.team = { mode: 'always', stream: true, reviewRounds: 0 };
  const order = [];
  let t1Started;
  const t1Seen = new Promise((r) => { t1Started = r; });
  const runTurn = async ({ prompt, onEvent, profile, settings }) => {
    if (prompt.includes('agent LẬP KẾ HOẠCH')) {
      assert.match(prompt, /@@task/);
      order.push('plan:start');
      onEvent?.({ type: 'text', text: 'Ảnh trước đã.\n@@task {"id":"t1","title":"Ảnh hero","role":"coder","detail":"vẽ ảnh","files":["assets/hero.png"]}' });
      await t1Seen; // the planner keeps thinking while t1 already runs
      order.push('plan:end');
      return { ok: true, vendorSessionId: 'p', text: '```json\n{"summary":"ảnh rồi ghép","tasks":[{"id":"t1","title":"Ảnh hero","role":"coder","detail":"vẽ ảnh"},{"id":"t2","title":"Ghép","role":"coder","detail":"ghép","after":["t1"]}]}\n```' };
    }
    if (prompt.includes('agent REVIEW')) return { ok: true, vendorSessionId: 'r', text: '```json\n{"ok":true,"summary":"ổn"}\n```' };
    const id = /TASK CỦA BẠN: (\w+)/.exec(prompt)[1];
    order.push(`${id}:${profile.provider}`);
    if (id === 't1') t1Started();
    return { ok: true, vendorSessionId: id, text: `xong ${id}`, settings };
  };
  const events = [];
  const r = await runTeam(cfg, chat, 'làm trang', { runTurn, ui: { event: (e) => events.push(e) } });
  assert.equal(r.ok, true);
  assert.ok(order.indexOf('t1:codex') < order.indexOf('plan:end'), `t1 ran during planning: ${order}`);
  assert.equal(order.filter((x) => x.startsWith('t1')).length, 1);
  assert.ok(order.indexOf('t2:codex') > order.indexOf('plan:end'));
  assert.ok(events.some((e) => e.type === 'team' && e.phase === 'plan' && e.status === 'task' && e.task.id === 't1'));
});

test('a Claude role with commands gets them allowed; the read-only planner never does', async () => {
  const chat = createChat(cfg, { cwd: 'D:\\work\\app' });
  chat.team = {
    mode: 'always', reviewRounds: 0,
    roles: [
      { id: 'planner', kind: 'planner', agent: 'codex', commands: ['npm'] },
      { id: 'coder', kind: 'worker', agent: 'claude', commands: ['npm', 'ffmpeg'] },
      { id: 'reviewer', kind: 'reviewer', agent: 'claude' },
    ],
  };
  saveState({ profiles: {} }); // an earlier test left claude-main out of quota
  const log = [];
  await runTeam(cfg, chat, 'build', { runTurn: fakeRunTurn(log, { reviewFails: 0 }), ui: {}, approval: { url: 'http://x', token: 't' } });
  const planner = log[0];
  assert.equal(planner.provider, 'codex');
  assert.equal(planner.settings.allowedTools, undefined);
  const coder = log.find((l) => l.head.includes('agent coder'));
  assert.equal(coder.provider, 'claude');
  assert.deepEqual(coder.settings.allowedTools, ['Bash(npm *)', 'Bash(ffmpeg *)']);
});

test('scheduler: tasks added later still run; a wait on an id nobody adds is dropped at close', async () => {
  const ran = [];
  const s = taskScheduler(2, async (t) => { ran.push(t.id); return { id: t.id }; });
  s.add({ id: 'b', after: ['a'] });
  s.add({ id: 'c', after: ['ghost'] });
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(ran, []);
  s.add({ id: 'a', after: [] });
  const done = await s.close();
  // c is free once its unknown wait is dropped; b waits for a
  assert.deepEqual([...ran].sort(), ['a', 'b', 'c']);
  assert.ok(ran.indexOf('a') < ran.indexOf('b'));
  assert.equal(done.size, 3);
  assert.equal(s.add({ id: 'd', after: [] }), false, 'closed');
});

test('MCP tools can be allowed by name; the web template lets Claude open the browser', () => {
  assert.deepEqual(normalizeCommands('npm, mcp__playwright, mcp__x__y, mcp__a b'), ['npm', 'mcp__playwright', 'mcp__x__y']);
  const web = normalizeTeam(undefined, { ...cfg, team: { preset: 'web' } });
  const rc = web.roles.find((r) => r.kind === 'reviewer').commands;
  assert.ok(rc.includes('mcp__playwright__browser_navigate'));
  assert.ok(!rc.includes('mcp__playwright'), 'never the whole server');
  assert.ok(!rc.some((c) => c.includes('unsafe')));
});

test('a review that passes but still lists things: suggestions, no fix round', async () => {
  saveState({ profiles: {} });
  const chat = createChat(cfg, { cwd: 'D:\\work\\app' });
  chat.team = { mode: 'always', reviewRounds: 2 };
  const log = [];
  const base = fakeRunTurn(log, { reviewFails: 0 });
  const runTurn = async (o) => (o.prompt.includes('agent REVIEW')
    ? (log.push({ head: 'review' }), { ok: true, vendorSessionId: 'r', text: '```json\n{"ok":true,"summary":"Đạt","fixes":[{"task":"t1","detail":"Không bắt buộc: nén ảnh thêm"}],"suggestions":["đổi màu nút"]}\n```' })
    : base(o));
  const r = await runTeam(cfg, chat, 'làm', { runTurn, ui: {} });
  assert.equal(r.review.ok, true);
  assert.equal(log.filter((l) => l.head === 'review').length, 1, 'no second review');
  assert.ok(!log.some((l) => l.head?.includes?.('Agent review yêu cầu sửa')));
  assert.deepEqual(r.review.suggestions, ['[t1] Không bắt buộc: nén ảnh thêm', 'đổi màu nút']);
  assert.match(readChatTranscript(cfg, chat.id).at(-1).text, /Góp ý không bắt buộc/);
});
