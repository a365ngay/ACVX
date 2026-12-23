import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkWatcher } from '../src/team-evidence.mjs';
import { testCounts } from '../src/test-counts.mjs';

test('how many tests ran is read from what the runners print', () => {
  const cases = {
    'node --test': ['ℹ tests 5\nℹ suites 0\nℹ pass 3\nℹ fail 0\nℹ cancelled 1\nℹ skipped 1\nℹ todo 0\n', [3, 1, 1]],
    'node --test, TAP, twice': ['# tests 2\n# pass 2\n# fail 0\n# tests 1\n# pass 0\n# fail 1\n', [2, 1, 0]],
    jest: ['Test Suites: 1 passed, 1 total\nTests:       1 failed, 2 skipped, 4 passed, 7 total\n', [4, 1, 2]],
    vitest: ['\x1b[2m Test Files \x1b[22m 1 passed (1)\n\x1b[2m      Tests \x1b[22m 3 passed | 1 skipped (4)\n', [3, 0, 1]],
    pytest: ['..s\n======= 2 passed, 1 skipped, 3 warnings in 0.12s =======\n', [2, 0, 1]],
    'pytest -q': ['1 failed, 2 passed in 3.01s\n', [2, 1, 0]],
    'pytest, nothing': ['no tests ran in 0.01s\n', [0, 0, 0]],
    mocha: ['  4 passing (20ms)\n  1 pending\n', [4, 0, 1]],
    cargo: ['test result: ok. 3 passed; 0 failed; 1 ignored; 0 measured\ntest result: ok. 2 passed; 0 failed; 0 ignored\n', [5, 0, 1]],
    dotnet: ['Passed!  - Failed:     0, Passed:     3, Skipped:     1, Total:     4\n', [3, 0, 1]],
    go: ['ok  \tx/a\t0.01s\n?   \tx/b\t[no test files]\nok  \tx/c\t0.01s [no tests to run]\n', [1, 0, 0]],
    'jest, nothing': ['No tests found, exiting with code 0\n', [0, 0, 0]],
    'pytest, some left out': ['=== 2 passed, 3 deselected, 1 xfailed in 0.10s ===\n', [2, 0, 4]],
    tape: ['# tests 8\n# pass  7\n# fail  1\n', [7, 1, 0]],
    unittest: ['..s\n----\nRan 3 tests in 0.002s\n\nOK (skipped=1)\n', [2, 0, 1]],
    'unittest, broken': ['Ran 5 tests in 0.002s\n\nFAILED (failures=1, errors=2, skipped=1)\n', [1, 3, 1]],
    phpunit: ['OK (5 tests, 10 assertions)\n', [5, 0, 0]],
    'phpunit, left out': ['OK, but incomplete, skipped, or risky tests!\nTests: 5, Assertions: 4, Skipped: 1, Incomplete: 1.\n', [3, 0, 2]],
    rspec: ['Finished in 0.1 seconds\n5 examples, 0 failures, 1 pending\n', [4, 0, 1]],
    ctest: [' 1/2 Test #1: a ....   Passed    0.01 sec\n 2/2 Test #2: b ....***Skipped   0.01 sec\n\n100% tests passed, 0 tests failed out of 2\n', [1, 0, 1]],
    maven: ['[INFO] Tests run: 2, Failures: 0, Errors: 0, Skipped: 1, Time elapsed: 0.1 s - in a.B\n[INFO] Results:\n[INFO] Tests run: 2, Failures: 0, Errors: 0, Skipped: 1\n', [1, 0, 1]],
    playwright: ['Running 4 tests using 2 workers\n\n  1 skipped\n  3 passed (2.1s)\n', [3, 0, 1]],
    bun: [' 3 pass\n 1 skip\n 0 fail\nRan 4 tests across 1 file. [12.00ms]\n', [3, 0, 1]],
    deno: ['ok | 3 passed | 0 failed | 1 ignored (12ms)\n', [3, 0, 1]],
    flutter: ['00:01 +1: a\n00:02 +5 ~1: All tests passed!\n', [5, 0, 1]],
    swift: ['Executed 2 tests, with 0 failures (0 unexpected) in 0.1 (0.1) seconds\nExecuted 5 tests, with 1 test skipped and 0 failures (0 unexpected) in 0.2 (0.2) seconds\n', [4, 0, 1]],
    'pnpm -r': ['packages/a test: ℹ tests 2\npackages/a test: ℹ pass 2\npackages/a test: ℹ fail 0\n', [2, 0, 0]],
    'two runners in one command': ['ℹ tests 2\nℹ pass 2\nℹ fail 0\nℹ skipped 0\n==== 3 passed, 2 skipped in 0.12s ====\n', [5, 0, 2]],
  };
  for (const [name, [out, [passed, failed, skipped]]] of Object.entries(cases)) assert.deepEqual(testCounts(out), { passed, failed, skipped }, name);
  for (const out of ['', null, 'Build succeeded.', 'compiled 3 files in 2s', 'All good!', '3 warnings', 'BUILD SUCCESSFUL in 3s\n5 actionable tasks: 5 executed']) assert.equal(testCounts(out), null);
});

test('a run in which no test ran is not a pass, one with tests left out is a part', () => {
  const run = (end) => {
    const w = checkWatcher();
    w.event('t', { type: 'tool', id: '1', name: 'Bash', detail: 'npm test' });
    w.event('t', { type: 'tool-end', id: '1', status: 'ok', ...end });
    return w.state();
  };
  assert.deepEqual(run({}), { tests: true, partial: ['tests'], unread: ['tests'] }, 'the command ended well: that is not yet a test that ran');
  assert.deepEqual(run({ counts: { passed: 3, failed: 0, skipped: 0 } }), { tests: true });
  assert.deepEqual(run({ counts: { passed: 3, failed: 0, skipped: 1 } }), { tests: true, partial: ['tests'] });
  assert.deepEqual(run({ counts: { passed: 0, failed: 0, skipped: 0 } }), {});
  assert.deepEqual(run({ counts: { passed: 3, failed: 1, skipped: 0 } }), { tests: false });
  // the runner saw the whole command: the exit code was not the test's
  const w = checkWatcher();
  w.event('t', { type: 'tool', id: '1', name: 'Bash', detail: 'npm test', check: null });
  w.event('t', { type: 'tool-end', id: '1', status: 'ok' });
  assert.deepEqual(w.state(), {});
});
