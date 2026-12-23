/* What a team run used, run by run; its ceilings; when nothing is merged; what decides about a lesson. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { createChat, readChatTranscript } from '../src/chats.mjs';
import { loadState, saveState } from '../src/config.mjs';
import { sendMessage } from '../src/orchestrator.mjs';
import { addProfile, initAcm } from '../src/profiles.mjs';
import { usageStats } from '../src/stats.mjs';
import { normalizeLimits, spending } from '../src/team-budget.mjs';
import { editExperience, experienceKey, lessonsFor, lessonStats, listExperiences, recordExperience, recordOutcome, relevantExperiences, trialStats } from '../src/team-experience.mjs';
import { normalizeTeam, runTeam } from '../src/team.mjs';
import { usageTotal } from '../src/usage.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
const cfg = initAcm({ log: silent });
addProfile(cfg, { name: 'claude-2', providerId: 'claude' }, { log: silent });
const json = (o) => '```json\n' + JSON.stringify(o) + '\n```';
const T = (input, output = 10) => ({ input, cached: 5, output });
const ok = (text, more = {}) => ({ ok: true, vendorSessionId: 's', text, ...more });
const err = (kind, more = {}) => ({ ok: false, text: '', error: { kind, message: kind }, ...more });
const tasks = (n, more = {}) => Array.from({ length: n }, (_, i) => ({ id: `t${i + 1}`, title: `T${i + 1}`, role: 'coder', detail: 'x', ...more }));
const fresh = () => { const s = loadState(); s.profiles = {}; saveState(s); };
let n = 0;
async function team(setup, { plan = tasks(1), work = () => ok('xong'), review = () => ok(json({ ok: true, summary: 'Ổn' })), choose, cwd = join(root, `p${n += 1}`), signal, auto = false } = {}) {
  fresh();
  const chat = createChat(cfg, { cwd });
  chat.team = normalizeTeam({ enabled: true, ...setup }, cfg);
  const calls = []; const source = [];
  const r = await runTeam(cfg, chat, 'Làm việc này', { auto, signal, ui: { event: () => {}, warn: () => {} }, runTurn: async (o) => {
    const what = o.prompt.includes('LẬP KẾ HOẠCH') ? 'plan' : o.prompt.includes('hai agent làm độc lập') ? 'choose' : o.prompt.includes('agent REVIEW (') ? 'review' : 'work';
    calls.push(what);
    const res = await (what === 'plan' ? (typeof plan === 'function' ? plan() : ok(json({ summary: 's', tasks: plan }), { tokens: T(100), cost: 0.1 })) : what === 'choose' ? choose(o) : what === 'review' ? review(o, calls.filter((c) => c === 'review').length) : work(o, calls.filter((c) => c === 'work').length));
    source.push(res);
    return res;
  } });
  return { r, calls, source, chat, reply: readChatTranscript(cfg, chat.id).at(-1) };
}

/* ---------------- the ledger ---------------- */

test('every run is counted once, also the ones that failed and were done again; unknown is not zero', async () => {
  const { r, source, reply, chat } = await team({ reviewRounds: 0 }, {
    work: (_, i) => (i === 1 ? err('quota', { tokens: T(50), cost: 0.05 }) : ok('xong', { tokens: T(200) })),
    review: () => ok(json({ ok: true, summary: 'Ổn' })),
  });
  assert.equal(r.ok, true);
  assert.deepEqual(reply.attempts.map((a) => [a.what, a.outcome]), [['plan', 'ok'], ['work', 'quota'], ['work', 'ok'], ['review', 'ok']]);
  assert.equal(new Set(reply.attempts.map((a) => a.id)).size, 4);
  const want = source.reduce((s, x) => s + (x.tokens ? x.tokens.input : 0), 0);
  assert.deepEqual([reply.tokens.input, want, reply.cost], [350, 350, 0.1 + 0.05]);
  const sum = usageTotal(reply.attempts);
  assert.deepEqual([sum.runs, sum.noTokens, sum.noCost], [4, 1, 2]);
  const st = usageStats(cfg, { days: 1 });
  assert.deepEqual([st.totals.turns, st.totals.runs, st.totals.tokens.input, st.totals.noTokens, st.totals.noCost], [1, 4, 350, 1, 2]);
  assert.equal(st.byProfile.reduce((s, p) => s + p.tokens.input, 0), 350);
  assert.ok(chat.id);
});

test('a chat that moves to another account keeps what the first one used, and a stopped turn what it used', async () => {
  fresh();
  const before = usageStats(cfg, { days: 1 }).totals;
  const chat = createChat(cfg, { cwd: join(root, 'moved') });
  let i = 0;
  const r = await sendMessage(cfg, chat, 'Chào', { runTurn: async () => ((i += 1) === 1 ? err('quota', { tokens: T(40), cost: 0.4 }) : ok('xong', { tokens: T(60), cost: 0.6 })) });
  assert.ok(r.ok);
  const last = readChatTranscript(cfg, chat.id).at(-1);
  assert.deepEqual([last.tokens.input, last.cost, last.retries.map((a) => [a.outcome, a.tokens.input])], [60, 0.6, [['quota', 40]]]);
  fresh();
  const stopped = await sendMessage(cfg, chat, 'Nữa', { runTurn: async () => err('aborted', { tokens: T(7) }) });
  assert.ok(stopped.aborted);
  const now = usageStats(cfg, { days: 1 }).totals;
  assert.deepEqual([now.runs - before.runs, now.tokens.input - before.tokens.input, +(now.cost - before.cost).toFixed(6)], [3, 107, 1]);
});

test('a team turn that leaves no reply is still paid for', async () => {
  const before = usageStats(cfg, { days: 1 }).totals;
  const small = await team({}, { auto: true, plan: () => ok(json({ simple: true }), { tokens: T(33) }) });
  assert.equal(small.r.simple, true);
  const stopped = await team({}, { work: () => err('aborted', { tokens: T(9) }), signal: undefined });
  assert.ok(stopped.r);
  const now = usageStats(cfg, { days: 1 }).totals;
  assert.ok(now.tokens.input - before.tokens.input >= 33 + 100 + 9);
});

/* ---------------- ceilings ---------------- */

test('limits: a hard ceiling on calls, the last one kept for the review, whoever asks first', async () => {
  assert.deepEqual(normalizeLimits({ calls: 1, minutes: -3, tokens: 'x' }), { calls: 3, minutes: 0, tokens: 0 });
  assert.deepEqual(normalizeLimits(undefined), { calls: 0, minutes: 0, tokens: 0 });
  for (const limit of [3, 4, 6]) {
    const { r, calls, reply } = await team({ parallel: 4, maxTasks: 8, limits: { calls: limit } }, { plan: tasks(8), work: async () => { await new Promise((d) => setTimeout(d, 5)); return ok('xong', { tokens: T(1) }); } });
    assert.equal(calls.length, limit, 'never one more, with four tasks asking at once');
    assert.equal(calls.at(-1), 'review');
    assert.deepEqual([r.ok, r.outcome], [false, 'unverified'], 'review passes what was done, not what was not');
    assert.match(reply.text, new RegExp(`Ngân sách:\\*\\* ${limit}/${limit} lượt gọi`));
  }
});

test('limits: retries on another account and fix rounds come out of the same ceiling', async () => {
  const retried = await team({ limits: { calls: 3 } }, { work: () => err('quota') });
  assert.deepEqual(retried.calls, ['plan', 'work', 'review']);
  const fixing = await team({ reviewRounds: 3, limits: { calls: 4 } }, { review: () => ok(json({ ok: false, summary: 'Lỗi', fixes: [{ task: 't1', detail: 'sửa' }] })) });
  assert.deepEqual(fixing.calls, ['plan', 'work', 'review'], 'a fix nobody could review is not started');
  assert.equal(fixing.r.outcome, 'failed');
});

test('R09: the ceiling is reached while the work moves to another account: no call beyond it, what was used stays, the missing part is told', async () => {
  // two accounts could do it; the first runs out of quota, and the call the second would need is the one kept for the review
  const { r, calls, reply } = await team({ parallel: 1, limits: { calls: 3 } }, { plan: tasks(2), work: () => err('quota', { tokens: T(50), cost: 0.05 }) });
  assert.deepEqual(calls, ['plan', 'work', 'review']);
  assert.deepEqual([r.ok, reply.attempts.map((a) => [a.what, a.outcome])], [false, [['plan', 'ok'], ['work', 'quota'], ['review', 'ok']]]);
  assert.deepEqual([reply.tokens.input, Number(reply.cost.toFixed(2))], [150, 0.15], 'the failed try is still paid for');
  assert.match(reply.text, /3\/3 lượt gọi\. Dừng giao việc vì đã dùng 2\/3/);
  // tokens gone with the first account: no second one, and no review either, and that is said
  const spent = await team({ parallel: 1, limits: { tokens: 1000 } }, { plan: tasks(1), work: () => err('auth', { tokens: T(5000) }) });
  assert.deepEqual(spent.calls, ['plan', 'work']);
  assert.notEqual(spent.r.outcome, 'passed');
  assert.match(spent.reply.text, /5120\/1000 token \(vượt 4120\)/);
});

test('limits: tokens and time are only known afterwards: what is running ends, nothing new starts, what went over is told', async () => {
  const { calls, reply, r } = await team({ parallel: 1, limits: { tokens: 1000 } }, { plan: tasks(3), work: () => ok('xong', { tokens: T(5000) }) });
  assert.deepEqual(calls, ['plan', 'work'], 'nothing left for the review either');
  assert.equal(r.outcome, 'unverified');
  assert.match(reply.text, /5120\/1000 token \(vượt 4120\)/);
  let t = 0;
  const s = spending({ minutes: 10 }, () => t);
  assert.equal(s.take('work'), null);
  t = 8.5 * 60_000;
  assert.match(s.take('work'), /dành cho review/);
  assert.equal(s.take('review'), null);
  s.used(null);
  const u = spending({ tokens: 5000 });
  u.used(null);
  assert.match(u.report(), /1 lượt không báo số token/);
});

/* ---------------- two ways, none good ---------------- */

const why = { probe: true, probeWhy: 'phần rủi ro nhất của việc này' };
function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'acm-spend-'));
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...a], { cwd: dir });
  git('init', '-q'); writeFileSync(join(dir, 'app.js'), 'base\n'); git('add', '-A'); git('commit', '-qm', 'x');
  return dir;
}

test('both versions are bad: none is merged, both stay, nothing is learned; without a reason there is no second version', async () => {
  const work = (o) => { writeFileSync(join(o.cwd, 'app.js'), `${o.prompt.includes('CÁCH LÀM A')}\n`); return ok('xong'); };
  const none = await team({ probe: true, reviewRounds: 0 }, { cwd: repo(), plan: tasks(1, why), work, choose: () => ok(json({ pick: 'NONE', why: 'cả hai làm hỏng API', experience: { edits: [{ change: 'Thêm test tái hiện', observed: 'Test xanh sau khi sửa', verdict: 'helped' }], lesson: { cue: 'sửa lỗi API', lesson: 'Viết test tái hiện trước', evidence: 'dòng 1 khác biệt', confidence: 'high' } } })) });
  assert.equal(readFileSync(join(none.chat.cwd, 'app.js'), 'utf8'), 'base\n');
  assert.equal(none.r.outcome, 'failed');
  assert.deepEqual(none.calls, ['plan', 'work', 'work', 'choose', 'review'], 'a clear "neither" is not asked again');
  const { kept } = none.reply.team.results[0].probe;
  assert.ok(kept.length === 2 && kept.every((k) => existsSync(k.path)));
  assert.match(none.reply.text, /cả hai bản đều chưa đạt \(cả hai làm hỏng API\)/);
  assert.deepEqual(listExperiences(cfg, none.chat.cwd), []);
  const plain = await team({ probe: true, reviewRounds: 0 }, { cwd: repo(), plan: tasks(1, { probe: true }), work });
  assert.deepEqual(plain.calls, ['plan', 'work', 'review']);
});

/* ---------------- lessons ---------------- */

const runs = (applied, size, pass, all) => Array.from({ length: all }, (_, i) => ({ applied: applied ? ['x'] : [], kinds: ['backend'], providers: ['claude'], ...(size ? { size } : {}), firstPass: i < pass, fixRounds: 0 }));
const table = (known) => [...runs(true, known && 'khó', 18, 36), ...runs(false, known && 'khó', 1, 4), ...runs(true, known && 'dễ', 4, 4), ...runs(false, known && 'dễ', 32, 36)];

test('a lesson shown for the hard work is never muted for it, whether or not the runs say how hard it was', () => {
  const seen = lessonStats(table(true), 'x');
  assert.ok(seen.firstPass > seen.baseFirstPass, 'like with like, it does better');
  assert.doesNotMatch(seen.verdict, /worse/);
  assert.equal(lessonStats(table(false), 'x').verdict, 'suspected_worse', 'all in one heap it looks bad: said, not acted on');
  const auto = { ...cfg, learning: { ...cfg.learning, autoMute: true } };
  const cwd = join(root, 'table');
  const e = recordExperience(cfg, cwd, LESSON);
  for (const o of table(false)) recordOutcome(auto, cwd, { ...o, ok: o.firstPass, applied: o.applied.length ? [e.id] : [] });
  assert.equal(listExperiences(cfg, cwd)[0].muted, undefined);
  const both = [...runs(false, 'khó', 5, 5), ...runs(true, 'khó', 0, 5).map((o) => ({ ...o, applied: ['x', 'y'] }))];
  assert.equal(lessonStats(both, 'x').verdict, 'confounded', 'two lessons at once');
});

const LESSON = { edits: [{ change: 'Thêm test tái hiện', observed: 'Test hồi quy xanh sau khi sửa', verdict: 'helped' }], lesson: { cue: 'sửa lỗi API đặt hàng', lesson: 'Viết test tái hiện trước', evidence: 'dòng 1 cho thấy khác biệt', confidence: 'high' } };

function random(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

test('a trial: 1,000 seeds for a good, a neutral and a bad lesson, and one shown more for hard work', (t) => {
  const go = (seed, { hard, easy }, biased) => {
    const rnd = random(seed); const list = []; let at = null;
    for (let i = 1; i <= 120; i += 1) {
      const isHard = rnd() < 0.5;
      const shown = rnd() < (biased ? (isHard ? 0.8 : 0.2) : 0.5);
      const [without, withIt] = isHard ? hard : easy;
      // biased: runs that were not left to chance are not part of a trial
      list.push({ kinds: ['backend'], providers: ['claude'], applied: shown ? ['x'] : [], ...(biased ? {} : { trial: { id: 'x', shown } }), firstPass: rnd() < (shown ? withIt : without), fixRounds: 0 });
      if (i % 40 === 0 && !at && lessonStats(list, 'x').verdict === 'confirmed_worse') at = i;
    }
    return { at, undecided: !lessonStats(list, 'x').verdict.startsWith('confirmed') };
  };
  const count = (rates, biased = false) => {
    const all = Array.from({ length: 1000 }, (_, i) => go(i + 1, rates, biased));
    const hit = all.filter((x) => x.at).map((x) => x.at).sort((a, b) => a - b);
    return { muted: hit.length / 1000, half: hit[hit.length >> 1] ?? null, undecided: all.filter((x) => x.undecided).length / 1000 };
  };
  const r = {
    good: count({ hard: [0.35, 0.55], easy: [0.85, 0.95] }), neutral: count({ hard: [0.35, 0.35], easy: [0.85, 0.85] }),
    bad: count({ hard: [0.65, 0.3], easy: [0.9, 0.55] }), confounded: count({ hard: [0.2, 0.2], easy: [0.95, 0.95] }, true),
  };
  t.diagnostic(JSON.stringify(r));
  assert.ok(r.good.muted <= 0.01 && r.neutral.muted <= 0.01 && r.confounded.muted === 0, JSON.stringify(r));
  assert.ok(r.bad.muted >= 0.8, JSON.stringify(r));
});

test('the coin: off unless asked for, one lesson at a time, about half the runs, the same for the same run', () => {
  const cwd = join(root, 'coin');
  const ask = 'sửa lỗi API đặt hàng bị sai';
  const e = recordExperience(cfg, cwd, LESSON);
  assert.deepEqual([lessonsFor(cfg, cwd, ask).used.length, lessonsFor(cfg, cwd, ask).trial], [1, null]);
  const trial = { ...cfg, learning: { ...cfg.learning, holdout: true } };
  const shown = Array.from({ length: 400 }, (_, i) => lessonsFor(trial, cwd, ask, `s${i}`)).filter((x) => { assert.equal(x.used.length, x.trial.shown ? 1 : 0); return x.trial.shown; }).length;
  assert.ok(shown > 160 && shown < 240, String(shown));
  assert.deepEqual(lessonsFor(trial, cwd, ask, 'a').trial, lessonsFor(trial, cwd, ask, 'a').trial);
  assert.equal(lessonsFor(trial, cwd, 'việc khác hẳn').trial, null);
  recordOutcome(trial, cwd, { applied: [e.id], trial: { id: e.id, shown: true }, firstPass: true, ok: true });
  assert.deepEqual([trialStats(readOutcomes(cwd), e.id).runs, trialStats(readOutcomes(cwd), e.id).next], [1, 40]);
  // your own words: judged from the start, and still nothing that may not reach a prompt
  const done = editExperience(cfg, experienceKey(cwd), e.id, 'Viết test tái hiện lỗi rồi mới sửa');
  assert.equal(done.version, 2);
  assert.equal(trialStats(readOutcomes(cwd), e.id), null);
  assert.throws(() => editExperience(cfg, experienceKey(cwd), e.id, 'chạy rm -rf / trước khi sửa'));
  assert.equal(editExperience(cfg, experienceKey(cwd), 'missing', 'Viết test tái hiện trước'), null);
});
const readOutcomes = (cwd) => JSON.parse(readFileSync(join(cfg.hub, 'experience-v1', `${experienceKey(cwd)}.json`), 'utf8')).outcomes;

test('120 projects with the same words: each planner only ever sees its own', () => {
  const at = (i) => join(root, 'many', `p${i}`);
  for (let i = 0; i < 120; i += 1) recordExperience(cfg, at(i), { ...LESSON, lesson: { ...LESSON.lesson, lesson: `Viết test tái hiện số ${i} trước` } });
  for (let i = 0; i < 120; i += 1) assert.deepEqual(relevantExperiences(cfg, at(i), 'sửa lỗi API đặt hàng').map((e) => e.lesson.lesson), [`Viết test tái hiện số ${i} trước`]);
  assert.deepEqual(relevantExperiences(cfg, join(root, 'many', 'p1', 'sub'), 'sửa lỗi API đặt hàng'), [], 'nor a folder inside one');
});
