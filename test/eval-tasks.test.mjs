/* The fixed evaluation tasks: every check fails on the untouched folder and passes on a right answer. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { checkTask, summarize, writeFiles } from '../tools/acvx-eval.mjs';
import { TASKS } from '../tools/eval-tasks.mjs';

test('20 tasks, each with a check that can tell right from not done', async () => {
  assert.equal(TASKS.length, 20);
  assert.equal(new Set(TASKS.map((t) => t.id)).size, 20);
  const one = async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'acvx-eval-test-'));
    try {
      writeFiles(dir, t.files);
      assert.equal((await checkTask(dir, t)).ok, false, `${t.id}: passes before any work`);
      writeFiles(dir, t.solution);
      const r = await checkTask(dir, t);
      assert.equal(r.ok, true, `${t.id}: ${r.why}`);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  for (let i = 0; i < TASKS.length; i += 4) await Promise.all(TASKS.slice(i, i + 4).map(one));
});

test('tokens per successful task count what failed runs cost too', () => {
  const run = (mode, task, ok, input, output) => ({ mode, task, ok, tokens: { input, cached: 1000, output }, ms: 10, cost: 0.01 });
  const s = summarize([run('cli', 'a', true, 100, 10), run('cli', 'b', false, 100, 10), run('saver', 'a', true, 50, 10), run('saver', 'b', true, 50, 10)]);
  assert.deepEqual([s.cli.passed, s.cli.runs, s.cli.perSuccess.fresh], [1, 2, 220]);
  assert.deepEqual([s.saver.passed, s.saver.perSuccess.fresh, s.saver.perSuccess.all], [2, 60, 1060]);
  assert.equal(summarize([run('cli', 'a', false, 1, 1)]).cli.perSuccess, null);
});
