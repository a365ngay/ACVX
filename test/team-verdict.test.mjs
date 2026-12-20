// A team run never reports work as passed, merged or built upon without evidence for it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { appendChatTranscript, createChat, readChatTranscript } from '../src/chats.mjs';
import { readJson } from '../src/fsx.mjs';
import { initAcm } from '../src/profiles.mjs';
import { usageStats } from '../src/stats.mjs';
import { normalizeTeam, parseReview, runTeam } from '../src/team.mjs';
import { experienceFile } from '../src/team-experience.mjs';

import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
const cfg = initAcm({ log: silent });
const json = (o) => '```json\n' + JSON.stringify(o) + '\n```';
const ok = (text, id = 's') => ({ ok: true, vendorSessionId: id, text });

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'acm-verdict-'));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { cwd: dir });
  git('init', '-q');
  writeFileSync(join(dir, 'app.js'), 'base\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  return dir;
}

/** One team run with scripted agents: plan tasks, worker(task id, prompt, cwd), review(n), select(n). */
async function run({ cwd = mkdtempSync(join(tmpdir(), 'acm-verdict-')), team = {}, tasks, worker = () => ok('xong'), review = () => ok(json({ ok: true, summary: 'Ổn' })), select }) {
  const chat = createChat(cfg, { cwd });
  chat.team = normalizeTeam({ enabled: true, reviewRounds: 1, parallel: 2, ...team }, cfg);
  const log = { events: [], work: [], review: [], repair: [], select: [] };
  const r = await runTeam(cfg, chat, 'Sửa API đặt hàng', {
    ui: { event: (e) => log.events.push(e), warn: () => {} },
    runTurn: async (o) => {
      const { prompt } = o;
      if (prompt.includes('agent LẬP KẾ HOẠCH')) return ok(json({ summary: 'kế hoạch', tasks }));
      if (prompt.includes('vừa được hai agent làm độc lập')) { log.select.push(o); return select(log.select.length); }
      if (prompt.includes('chưa có kết luận đọc được')) { log.repair.push(o); return review(log.review.length, log.repair.length); }
      if (prompt.includes('agent REVIEW (')) { log.review.push(o); return review(log.review.length, 0); }
      const id = /(?:TASK CỦA BẠN:|yêu cầu sửa task) (t\d)/.exec(prompt)?.[1];
      log.work.push({ id, prompt });
      return worker(id, prompt, o.cwd);
    },
  });
  return { r, log, cwd, reply: readChatTranscript(cfg, chat.id).at(-1)?.text, outcomes: readJson(experienceFile(cfg, cwd))?.outcomes ?? [] };
}
const one = [{ id: 't1', title: 'API', role: 'coder', kind: 'backend', detail: 'viec-mot' }];

test('parseReview: only a clear verdict counts', () => {
  assert.equal(parseReview(null), null);
  assert.equal(parseReview([]), null);
  assert.equal(parseReview({ summary: 'Còn lỗi' }), null, 'ok missing');
  assert.equal(parseReview({ ok: 'false' }), null, 'ok of the wrong type');
  assert.equal(parseReview({ ok: null, fixes: [] }), null);
  assert.equal(parseReview({ ok: true }).ok, true);
  assert.equal(parseReview({ ok: false }).ok, false);
  assert.equal(parseReview({ fixes: [{ task: 't1', detail: 'sửa' }] }), null, 'fixes without a verdict are no verdict: it is asked for');
});

test('review without a readable verdict is asked once more, then stays unverified', async () => {
  for (const bad of ['KHÔNG ĐẠT. Còn lỗi nghiêm trọng.', json({ summary: 'Còn lỗi' }), json({ ok: 'true', summary: 'x' })]) {
    const { r, log, reply, outcomes } = await run({ tasks: one, review: () => ok(bad) });
    assert.equal(r.review.ok, null, bad);
    assert.equal(log.review.length, 1);
    assert.equal(log.repair.length, 1, 'asked exactly once more');
    assert.match(reply, /Review: chưa kiểm chứng/);
    assert.doesNotMatch(reply, /Review: đạt/);
    assert.equal(outcomes.length, 0, 'nothing learned from an unknown result');
    const last = log.events.filter((e) => e.phase === 'review').at(-1);
    assert.equal(last.status, 'unverified');
    assert.ok(last.error);
  }
});

test('the repeated question gets the verdict: the run goes on with it, read-only and in the same session', async () => {
  const pass = await run({ tasks: one, review: (n, again) => ok(again ? json({ ok: true, summary: 'Ổn' }) : 'Mọi thứ ổn', 'rv') });
  assert.equal(pass.r.review.ok, true);
  assert.equal(pass.log.repair[0].vendorSessionId, 'rv');
  assert.equal(pass.outcomes.length, 1);
  const fail = await run({ tasks: one, review: (n, again) => ok(n === 1 && !again ? 'Còn lỗi' : json(n === 1 ? { ok: false, summary: 'Lỗi', fixes: [{ task: 't1', detail: 'thiếu kiểm tra' }] } : { ok: true, summary: 'Ổn' })) });
  assert.equal(fail.r.review.ok, true);
  assert.equal(fail.log.work.length, 2, 'the fix round ran');
  assert.equal(fail.outcomes[0].firstPass, false);
});

test('a failed re-ask is unverified, a stopped one stops the run', async () => {
  const failed = await run({ tasks: one, review: (n, again) => (again ? { ok: false, error: { kind: 'error', message: 'mất mạng' } } : ok('Ổn')) });
  assert.equal(failed.r.review.ok, null);
  const stopped = await run({ tasks: one, review: (n, again) => (again ? { ok: false, error: { kind: 'aborted' } } : ok('Ổn')) });
  assert.equal(stopped.r.aborted, true);
});

const probeTask = [{ ...one[0], probe: true, probeWhy: 'task rủi ro nhất của lượt' }];
const twoWays = (id, prompt, cwd) => { writeFileSync(join(cwd, 'app.js'), prompt.includes('CÁCH LÀM A') ? 'A\n' : prompt.includes('CÁCH LÀM B') ? 'B\n' : 'fix\n'); return ok('xong'); };

test('probe: no valid choice between two finished versions merges nothing and keeps both worktrees', async () => {
  for (const answer of [ok('Bản B tốt hơn hẳn.'), ok(json({ pick: 'C', why: 'x' })), { ok: false, error: { kind: 'error', message: 'hết quota' } }]) {
    const { r, log, cwd, reply } = await run({ cwd: repo(), team: { probe: true, reviewRounds: 0 }, tasks: probeTask, worker: twoWays, select: () => answer, review: () => ok(json({ ok: false, summary: 'Chưa chọn bản' })) });
    assert.equal(readFileSync(join(cwd, 'app.js'), 'utf8'), 'base\n', 'the project is untouched');
    assert.equal(log.select.length, 2, 'asked one more agent');
    assert.equal(r.ok, false);
    const done = log.events.find((e) => e.phase === 'probe' && e.status === 'done');
    assert.equal(done.pick, null);
    assert.equal(done.kept.length, 2);
    for (const k of done.kept) { assert.ok(existsSync(k.path)); assert.ok(reply.includes(k.path), 'the report says where each version is'); }
    assert.doesNotMatch(reply, /không bản nào hoàn tất/);
  }
});

test('probe: the second reviewer can still choose; one finished version needs no choice', async () => {
  const second = await run({ cwd: repo(), team: { probe: true }, tasks: probeTask, worker: twoWays, select: (n) => ok(n === 1 ? 'B' : json({ pick: 'B', why: 'đủ hơn' })) });
  assert.equal(second.r.ok, true);
  assert.equal(readFileSync(join(second.cwd, 'app.js'), 'utf8'), 'B\n');
  const single = await run({ cwd: repo(), team: { probe: true }, tasks: probeTask, worker: (id, p, cwd) => (p.includes('CÁCH LÀM A') ? { ok: false, error: { kind: 'error', message: 'x' } } : twoWays(id, p, cwd)), select: () => assert.fail('nothing to choose') });
  assert.equal(single.r.ok, true);
  assert.equal(readFileSync(join(single.cwd, 'app.js'), 'utf8'), 'B\n');
});

const chain = [
  { id: 't1', title: 'Một', role: 'coder', detail: 'viec-mot' },
  { id: 't2', title: 'Hai', role: 'coder', detail: 'viec-hai', after: ['t1'] },
  { id: 't3', title: 'Ba', role: 'coder', detail: 'viec-ba', after: ['t2'] },
  { id: 't4', title: 'Bốn', role: 'coder', detail: 'viec-bon' },
];
const fails = (bad) => (id) => (bad(id) ? { ok: false, error: { kind: 'error', message: 'hỏng' } } : ok('xong'));

test('tasks after a failed one are blocked, independent ones still run', async () => {
  const { r, log, reply } = await run({ team: { reviewRounds: 0 }, tasks: chain, worker: fails((id) => id === 't1'), review: () => ok(json({ ok: false, summary: 'Thiếu' })) });
  assert.deepEqual([...new Set(log.work.map((w) => w.id))].sort(), ['t1', 't4']);
  assert.equal(r.ok, false);
  const last = (id) => log.events.filter((e) => e.phase === 'task' && e.id === id).at(-1);
  assert.equal(last('t2').status, 'blocked');
  assert.match(last('t2').error, /t1/);
  assert.match(last('t3').error, /t2/);
  assert.match(log.review[0].prompt, /t2 · Hai \(\?\) — CHƯA CHẠY/);
  assert.match(reply, /✗ t2/);
});

test('once the failed task is fixed, the tasks it blocked run in order before the next review', async () => {
  let t1 = 0;
  const { r, log } = await run({
    tasks: chain,
    worker: (id) => (id === 't1' && ++t1 === 1 ? { ok: false, error: { kind: 'error', message: 'hỏng' } } : ok('xong')),
    review: (n) => ok(json(n === 1 ? { ok: false, summary: 'Lỗi', fixes: [{ task: 't1', detail: 'làm lại' }, { task: 't2', detail: 'nhớ phân trang' }] } : { ok: true, summary: 'Ổn' })),
  });
  assert.equal(r.ok, true);
  assert.deepEqual(log.work.slice(-3).map((w) => w.id), ['t1', 't2', 't3']);
  const t2 = log.work.find((w) => w.id === 't2').prompt;
  assert.match(t2, /viec-hai/, 'a first run, with its whole task');
  assert.match(t2, /nhớ phân trang/, 'and what review asked of it');
});

test('a fix that fails again leaves the blocked tasks blocked', async () => {
  const { r, log } = await run({ tasks: chain, worker: fails((id) => id === 't1'), review: () => ok(json({ ok: false, summary: 'Lỗi', fixes: [{ task: 't1', detail: 'làm lại' }] })) });
  assert.equal(r.ok, false);
  assert.ok(!log.work.some((w) => ['t2', 't3'].includes(w.id)));
});

test('the run ends passed only when every task is done and a readable review says so', async () => {
  const boom = () => ({ ok: false, error: { kind: 'error', message: 'hỏng' } });
  const reviews = {
    true: json({ ok: true, summary: 'Ổn' }),
    false: json({ ok: false, summary: 'Thiếu', fixes: [{ task: 't1', detail: 'sửa' }] }),
    null: 'không có kết luận',
    'wrong type': json({ ok: 'true' }),
    'fixes without ok': json({ fixes: [{ task: 't1', detail: 'thiếu phân trang' }] }),
  };
  const expected = { true: 'passed', false: 'failed', null: 'unverified', 'wrong type': 'unverified', 'fixes without ok': 'unverified' };
  for (const [name, text] of Object.entries(reviews)) {
    for (const [how, tasks, worker] of [['done', one, undefined], ['failed', one, boom], ['blocked', chain, fails((id) => id === 't1')]]) {
      const { r, log, reply, outcomes } = await run({ team: { reviewRounds: 0 }, tasks, ...(worker ? { worker } : {}), review: () => ok(text) });
      const want = how === 'done' ? expected[name] : 'failed';
      assert.equal(r.outcome, want, `${how} × ${name}`);
      assert.equal(r.ok, want === 'passed', `${how} × ${name}`);
      assert.equal(r.executionOk, how === 'done');
      assert.equal(Boolean(r.error), want !== 'passed', 'why it did not pass is said');
      assert.equal(log.repair.length, ['null', 'wrong type', 'fixes without ok'].includes(name) ? 1 : 0);
      assert.equal(log.work.length, how === 'blocked' ? 2 : 1, 'no task is run again because the review gave no verdict');
      if (expected[name] === 'unverified') assert.equal(outcomes.length, 0, 'nothing learned from an unknown result');
      else assert.equal(outcomes.at(-1).ok, want === 'passed', 'learning gets the same conclusion');
      if (name === 'fixes without ok') assert.match(reply, /thiếu phân trang/, 'what it listed is still shown');
    }
  }
});

test('reports count a run by the same conclusion, older history included', () => {
  const chat = createChat(cfg, { cwd: mkdtempSync(join(tmpdir(), 'acm-verdict-')) });
  const before = usageStats(cfg).team;
  const done = { id: 't1', ok: true };
  const bad = { id: 't1', ok: false };
  const entry = (team) => ({ ts: new Date().toISOString(), role: 'assistant', text: 'x', provider: 'team', profile: 'nhóm agent', team });
  appendChatTranscript(cfg, chat.id, [
    entry({ outcome: 'passed', review: { ok: true }, results: [done] }),
    entry({ outcome: 'unverified', review: { ok: null }, results: [done] }),
    entry({ review: { ok: true }, results: [done] }), // 1.4.31 and older: no outcome kept
    entry({ review: { ok: true }, results: [bad] }),
    entry({ results: [done] }),
  ]);
  const t = usageStats(cfg).team;
  assert.deepEqual([t.runs - before.runs, t.passed - before.passed, t.failed - before.failed, t.unverified - before.unverified], [5, 2, 1, 2]);
});
