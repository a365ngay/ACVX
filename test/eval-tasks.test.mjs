/* The fixed evaluation tasks: every check fails on the untouched folder and passes on a right answer. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { aiRelevant, sensitive, unsafe } from '../src/learning/ai.mjs';
import { breakdown, ceiling, checkTask, compare, comparisons, errorKind, fits, options, outOfScope, overhead, partsOf, partsTable, planRuns, snapshotOf, summarize, table, writeFiles } from '../tools/acvx-eval.mjs';
import { TASKS } from '../tools/eval-tasks.mjs';

test('50 tasks, each with a check that can tell right from not done', async () => {
  assert.equal(TASKS.length, 50);
  assert.equal(new Set(TASKS.map((t) => t.id)).size, 50);
  const groups = Object.groupBy(TASKS, (t) => t.group ?? 'first');
  assert.deepEqual(Object.entries(groups).map(([k, l]) => [k, l.length]), [['first', 20], ['files', 8], ['refactor', 5], ['chat', 5], ['failover', 5], ['hard', 7]]);
  assert.ok(TASKS.filter((t) => t.holdout).length >= 10);
  assert.ok(groups.chat.every((t) => t.then.length >= 9 && t.then.length <= 19));
  for (const t of groups.failover) assert.ok(t.handoffAt >= 1 && t.handoffAt <= t.then.length, t.id);
  for (const t of TASKS.filter((x) => x.lesson)) {
    assert.ok([t.prompt, ...(t.then ?? [])].some((m) => aiRelevant(t.lesson.trigger, m)), `${t.id}: its lesson is never handed out`);
    assert.ok(!sensitive.test(t.lesson.content) && !unsafe.test(t.lesson.content));
  }
  const one = async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'acvx-eval-test-'));
    try {
      writeFiles(dir, t.files);
      assert.equal((await checkTask(dir, t)).ok, false, `${t.id}: passes before any work`);
      writeFiles(dir, t.solution);
      const r = await checkTask(dir, t);
      assert.equal(r.ok, true, `${t.id}: ${r.why}`);
      // right, but with something touched that the request forbids
      if (t.keep) { writeFileSync(join(dir, t.keep[0]), `${t.files[t.keep[0]]}\n// x\n`); assert.deepEqual(outOfScope(dir, t), [t.keep[0]]); writeFiles(dir, t.files); writeFiles(dir, t.solution); }
      if (t.only) { writeFileSync(join(dir, 'extra.js'), ''); assert.equal((await checkTask(dir, t)).ok, false, `${t.id}: a file nobody asked for`); }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  for (let i = 0; i < TASKS.length; i += 4) await Promise.all(TASKS.slice(i, i + 4).map(one));
});

test('the quote page: an old price is found, a sum that ends like one is not taken for it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'acvx-eval-test-'));
  try {
    const t = TASKS.find((x) => x.id === 'fo-mind');
    const page = (more) => writeFiles(dir, { 'bao-gia.html': t.solution['bao-gia.html'].replace('<footer>', `<p>${more}</p><footer>`) });
    for (const [more, ok] of [['Tổng thanh toán 8.250.000', true], ['Tổng 250.000.000 đ', true], ['Chuẩn: 250.000 đ', false], ['Giá 600.000.', false], ['Gói Cao cấp', false]]) {
      page(more);
      assert.equal((await checkTask(dir, t)).ok, ok, more);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('tokens per successful task count what failed runs cost too', () => {
  const run = (mode, task, ok, input, output) => ({ mode, task, ok, tokens: { input, cached: 1000, output }, ms: 10, cost: 0.01 });
  const s = summarize([run('cli', 'a', true, 100, 10), run('cli', 'b', false, 100, 10), run('saver', 'a', true, 50, 10), run('saver', 'b', true, 50, 10)]);
  assert.deepEqual([s.cli.passed, s.cli.runs, s.cli.perSuccess.fresh], [1, 2, 220]);
  assert.deepEqual([s.saver.passed, s.saver.perSuccess.fresh, s.saver.perSuccess.all], [2, 60, 1060]);
  assert.equal(summarize([run('cli', 'a', false, 1, 1)]).cli.perSuccess, null);
});

test('the plan: the same for the same seed, each block with its modes side by side, only what a mode can do', () => {
  const tasks = TASKS.filter((t) => !t.holdout);
  const modes = ['cli', 'acvx', 'saver', 'learn'];
  const plan = planRuns({ tasks, modes, repeat: 2, seed: 7 });
  assert.deepEqual(plan, planRuns({ tasks, modes, repeat: 2, seed: 7 }));
  assert.notDeepEqual(plan, planRuns({ tasks, modes, repeat: 2, seed: 8 }));
  assert.equal(plan.length, 2 * modes.reduce((n, m) => n + tasks.filter((t) => fits(m, t)).length, 0));
  assert.ok(!plan.some((r) => r.mode === 'cli' && r.task.startsWith('fo-')));
  const blocks = plan.filter((r, i) => i === 0 || `${r.task}${r.n}` !== `${plan[i - 1].task}${plan[i - 1].n}`).length;
  assert.equal(blocks, 2 * tasks.length);
  const first = plan.filter((r, i) => i === 0 || r.task !== plan[i - 1].task).map((r) => r.mode);
  assert.ok(new Set(first).size >= 3, 'no mode always goes first');
});

test('holdout tasks only when asked for; a real run needs a ceiling, and it holds', () => {
  assert.ok(options(['--dry-run']).tasks.every((t) => !t.holdout));
  assert.ok(options(['--dry-run', '--holdout']).tasks.every((t) => t.holdout));
  assert.deepEqual(options(['--group', 'failover', '--modes', 'acvx,saver']).tasks.map((t) => t.id), ['fo-math', 'fo-facts', 'fo-mind']);
  for (const bad of [['--modes', 'x'], ['--max-runs', '0'], ['--tasks', 'none'], ['x'], ['--provider', 'gemini']]) assert.throws(() => options(bad));
  const c = ceiling({ runs: 3 });
  assert.deepEqual([c.take(), c.take(), c.take()], [null, null, null]);
  assert.match(c.take(), /3 lần chạy/);
  const t = ceiling({ runs: 9, tokens: 100 });
  assert.equal(t.take(), null);
  t.used(null); t.used({ input: 90, cached: 999, output: 20 });
  assert.match(t.take(), /110\/100/);
});

test('C01-01: work after a review and tries that failed are counted apart; an unknown number stays unknown', () => {
  const t = (n) => ({ input: n, cached: 0, output: 0 });
  assert.deepEqual(partsOf([
    { what: 'plan', outcome: 'ok', tokens: t(1) }, { what: 'work', outcome: 'ok', tokens: t(10) }, { what: 'work', outcome: 'quota', tokens: t(100) },
    { what: 'choose', outcome: 'ok', tokens: t(1000) }, { what: 'review', outcome: 'ok', tokens: t(2000) }, { what: 'work', outcome: 'ok', tokens: t(20_000) }, { what: 'review', outcome: 'ok', tokens: t(3000) },
  ]), { plan: 1, work: 10, redo: 20_100, review: 6000 });
  assert.deepEqual(partsOf([{ what: 'work', outcome: 'ok', tokens: null }, { what: 'work', outcome: 'ok', tokens: t(5) }]), { work: null });
  const solo = (mode, notes, more = {}) => ({ mode, task: 'a', ok: true, tokens: t(9), added: { notes, handoff: 50 }, ...more });
  const runs = [solo('acvx', 100), solo('balanced', 25), { mode: 'team', task: 'a', ok: true, tokens: t(9), parts: { plan: 1, work: null, review: 3 } }];
  const p = breakdown(runs);
  assert.deepEqual([p.acvx.added, p.acvx.history, p.team.added, p.team.redo, p.team.review], [100, 50, null, 0, 3]);
  assert.match(partsTable(p, false), /ACVX \+ Team \| không tách được \| không tách được/);
  assert.deepEqual(overhead(runs, 'acvx', 'balanced'), { tasks: 1, ratio: 0.5 });
  assert.equal(overhead(runs, 'acvx', 'team'), null);
  assert.equal(snapshotOf(TASKS), snapshotOf(TASKS.toReversed()));
  assert.notEqual(snapshotOf(TASKS), snapshotOf(TASKS.map((x, i) => (i ? x : { ...x, prompt: `${x.prompt} ` }))));
});

test('comparison: paired by task, repeatable, and honest about what it cannot say', () => {
  const runs = [];
  for (let i = 0; i < 20; i += 1) for (let n = 1; n <= 3; n += 1) {
    const size = 100 * (i + 1); // tasks differ far more than modes do
    runs.push({ mode: 'acvx', task: `t${i}`, n, ok: i % 4 !== 0, tokens: { input: size, cached: 0, output: 0 } });
    runs.push({ mode: 'saver', task: `t${i}`, n, ok: i % 4 !== 0, tokens: { input: size * 0.7, cached: 0, output: 0 } });
    runs.push({ mode: 'team', task: `t${i}`, n, ok: (i + n) % 4 !== 0, tokens: i === 0 ? null : { input: size * (n === 2 ? 2 : 1), cached: 0, output: 0 } });
  }
  const s = compare(runs, 'acvx', 'saver');
  assert.deepEqual(s, compare(runs, 'acvx', 'saver'));
  assert.deepEqual([s.tasks, s.least, s.passed], [20, 3, [0, 0, 0]]);
  assert.ok(Math.abs(s.tokens[0] - 0.7) < 1e-9 && s.tokens[2] < 0.71);
  const t = compare(runs, 'acvx', 'team');
  assert.deepEqual([t.tasks, t.tokenTasks], [20, 19]);
  assert.ok(t.passed[1] < 0 && t.passed[2] > 0);
  const text = comparisons(runs);
  assert.match(text, /ACVX \+ Saver so với ACVX .*khác biệt rõ/);
  assert.match(text, /ACVX \+ Team so với ACVX .*chưa thấy khác biệt;.*1 task thiếu số token/);
  assert.match(comparisons(runs.filter((r) => r.n === 1)), /ACVX \+ Saver so với ACVX .*chỉ để thăm dò.*mẫu nhỏ, chưa kết luận/);
  assert.doesNotMatch(comparisons(runs.filter((r) => r.n === 1 || r.task === 't0')), /khác biệt rõ/, 'a small sample is never enough to conclude');
  assert.equal(compare(runs, 'cli', 'acvx'), null);
  assert.equal(summarize(runs).team.unknown, 3);
  assert.match(table(summarize(runs)), /3\/60 \|$/m);
  assert.deepEqual(['', 'usage limit reached', 'Cần đăng nhập lại', 'C:\\Users\\someone\\x failed'].map(errorKind), ['', 'quota', 'auth', 'error']);
});
