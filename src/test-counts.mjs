/*
 * How many tests ran, read from what a test runner printed. A command that ends well and says nothing here has
 * only shown that it ended well (verdict.js): its tests may have run, been left out, or not be there at all.
 */
import { plainText } from './tool-output.mjs';

const TAIL = 24_000; // the sums are at the end

const total = (text, re) => {
  let n = null;
  for (const m of text.matchAll(re)) n = (n ?? 0) + Number(m[1]);
  return n;
};
const of = (passed, failed, skipped) => ({ passed: passed ?? 0, failed: failed ?? 0, skipped: skipped ?? 0 });

/** What each kind of runner says, or null. */
const READERS = [
  // node --test, tape and others that end with the sums of TAP
  (s) => {
    if (!/^[#ℹ] tests +\d+$/m.test(s)) return null;
    const line = (k) => total(s, new RegExp(String.raw`^[#ℹ] ${k} +(\d+)$`, 'gm')) ?? 0;
    return of(line('pass'), line('fail') + line('cancelled'), line('skipped') + line('todo'));
  },
  // cargo: "test result: ok. 3 passed; 0 failed; 1 ignored; …"
  (s) => (/^test result: /m.test(s) ? of(total(s, /^test result: .*?(\d+) passed/gm), total(s, /^test result: .*?(\d+) failed/gm), total(s, /^test result: .*?(\d+) ignored/gm)) : null),
  // dotnet: "Passed!  - Failed: 0, Passed: 3, Skipped: 1, …"
  (s) => {
    const l = s.split('\n').filter((x) => /^\s*(?:Passed|Failed|Skipped)!\s+-\s+Failed:/.test(x)).join('\n');
    return l ? of(total(l, /Passed:\s+(\d+)/g), total(l, /Failed:\s+(\d+)/g), total(l, /Skipped:\s+(\d+)/g)) : null;
  },
  // jest, vitest: "Tests: 1 skipped, 3 passed, 4 total"; pytest: "== 3 passed, 1 skipped in 0.12s =="
  (s) => {
    const l = s.split('\n').filter((x) => /^\s*Tests:?\s+.*\d+ (?:passed|failed|skipped|todo)/.test(x) || /\d+ (?:passed|failed|skipped|deselected|xfailed|errors?)\b.* in [\d.]+ ?s/.test(x)).join('\n');
    const n = (re) => total(l, re) ?? 0;
    return l ? of(n(/(\d+) passed/g), n(/(\d+) failed/g) + n(/(\d+) errors?\b/g), n(/(\d+) skipped/g) + n(/(\d+) todo/g) + n(/(\d+) deselected/g) + n(/(\d+) xfailed/g)) : null;
  },
  // playwright: "  1 skipped\n  3 passed (2.1s)"
  (s) => {
    if (!/^ +\d+ (?:passed|failed|skipped|flaky)(?: \([\d.]+m?s?\))?$/m.test(s) || !/^ +\d+ (?:passed|failed)\b/m.test(s)) return null;
    const n = (k) => total(s, new RegExp(String.raw`^ +(\d+) ${k}(?: \([\d.]+m?s?\))?$`, 'gm')) ?? 0;
    return of(n('passed') + n('flaky'), n('failed') + n('interrupted'), n('skipped') + n('did not run'));
  },
  // mocha
  (s) => (/^\s*\d+ passing\b/m.test(s) ? of(total(s, /^\s*(\d+) passing\b/gm), total(s, /^\s*(\d+) failing\b/gm), total(s, /^\s*(\d+) pending\b/gm)) : null),
  // go: one line for each package; "[no tests to run]" is not a test that ran
  (s) => {
    if (!/^(?:ok|FAIL)\s+\S+\s+(?:[\d.]+s|\(cached\))/m.test(s)) return null;
    const lines = s.split('\n');
    return of(lines.filter((l) => /^ok\s+\S+/.test(l) && !/no tests to run/.test(l)).length, lines.filter((l) => /^FAIL\s+\S+/.test(l)).length, lines.filter((l) => /^\s*--- SKIP/.test(l)).length);
  },
  // python -m unittest: "Ran 5 tests in 0.001s\n\nOK (skipped=1)"
  (s) => {
    const ran = total(s, /^Ran (\d+) tests? in [\d.]+s$/gm);
    if (ran === null) return null;
    const n = (k) => total(s, new RegExp(String.raw`^(?:OK|FAILED) \(.*?\b${k}=(\d+)`, 'gm')) ?? 0;
    const [bad, skipped] = [n('failures') + n('errors') + n('unexpected successes'), n('skipped') + n('expected failures')];
    return of(Math.max(0, ran - bad - skipped), bad, skipped);
  },
  // phpunit: "OK (5 tests, 10 assertions)", or "Tests: 5, Assertions: 10, Failures: 1, Skipped: 1."
  (s) => {
    const good = total(s, /^OK \((\d+) tests?, \d+ assertions?\)$/gm);
    const l = s.split('\n').filter((x) => /^Tests: \d+, Assertions: \d+/.test(x)).join('\n');
    if (good === null && !l) return null;
    const n = (k) => total(l, new RegExp(String.raw`\b${k}: (\d+)`, 'g')) ?? 0;
    const [bad, skipped] = [n('Errors') + n('Failures'), n('Skipped') + n('Incomplete')];
    return of((good ?? 0) + Math.max(0, n('Tests') - bad - skipped), bad, skipped);
  },
  // rspec: "5 examples, 0 failures, 1 pending"
  (s) => {
    const all = total(s, /^(\d+) examples?, \d+ failures?/gm);
    if (all === null) return null;
    const [bad, skipped] = [total(s, /^\d+ examples?, (\d+) failures?/gm) ?? 0, total(s, /^\d+ examples?, \d+ failures?, (\d+) pending/gm) ?? 0];
    return of(Math.max(0, all - bad - skipped), bad, skipped);
  },
  // ctest: "100% tests passed, 0 tests failed out of 12"
  (s) => {
    const all = total(s, /^\d+% tests passed, \d+ tests? failed out of (\d+)$/gm);
    if (all === null) return null;
    const bad = total(s, /^\d+% tests passed, (\d+) tests? failed out of/gm) ?? 0;
    const skipped = (s.match(/^ *\d+\/\d+ Test +#\d+: .*\*\*\*(?:Skipped|Not Run)/gm) ?? []).length;
    return of(Math.max(0, all - bad - skipped), bad, skipped);
  },
  // maven: the sum of each module, not the line of each class
  (s) => {
    const l = s.split('\n').filter((x) => /Tests run: \d+, Failures: \d+/.test(x) && !/Time elapsed| - in /.test(x)).join('\n');
    if (!l) return null;
    const n = (k) => total(l, new RegExp(String.raw`${k}: (\d+)`, 'g')) ?? 0;
    const [bad, skipped] = [n('Failures') + n('Errors'), n('Skipped')];
    return of(Math.max(0, n('Tests run') - bad - skipped), bad, skipped);
  },
  // bun: " 3 pass\n 1 skip\n 0 fail\nRan 4 tests across 1 file."
  (s) => (/^Ran \d+ tests? across \d+ files?\./m.test(s) ? of(total(s, /^ *(\d+) pass$/gm), total(s, /^ *(\d+) fail$/gm), (total(s, /^ *(\d+) skip$/gm) ?? 0) + (total(s, /^ *(\d+) todo$/gm) ?? 0)) : null),
  // deno: "ok | 3 passed | 0 failed | 1 ignored (12ms)"
  (s) => (/^(?:ok|FAILED) \| \d+ passed/m.test(s) ? of(total(s, /^(?:ok|FAILED) \| (\d+) passed/gm), total(s, /^(?:ok|FAILED) \|.*? (\d+) failed/gm), total(s, /^(?:ok|FAILED) \|.*? (\d+) ignored/gm)) : null),
  // flutter, dart: "00:02 +5 ~1: All tests passed!"
  (s) => {
    const last = [...s.matchAll(/^\d+:\d+ \+(\d+)(?: ~(\d+))?(?: -(\d+))?: (?:All tests passed|Some tests failed|All tests skipped)/gm)].at(-1);
    return last ? of(Number(last[1]), Number(last[3] ?? 0), Number(last[2] ?? 0)) : null;
  },
  // swift: "Executed 5 tests, with 1 test skipped and 0 failures": the last line is the sum of all
  (s) => {
    const last = [...s.matchAll(/Executed (\d+) tests?, with (?:(\d+) tests? skipped and )?(\d+) failures?/g)].at(-1);
    return last ? of(Math.max(0, last[1] - (last[2] ?? 0) - last[3]), Number(last[3]), Number(last[2] ?? 0)) : null;
  },
];

/** { passed, failed, skipped } from what the test runners printed, together, or null when they do not say. */
export function testCounts(output) {
  const s = plainText(String(output ?? '').slice(-TAIL))
    .replace(/^[\w@./-]+[ :]test[\w:-]*: /gm, ''); // which package it is, as pnpm and turbo write before each line
  if (!s) return null;
  const said = READERS.map((read) => read(s)).filter(Boolean);
  if (said.length) return said.reduce((a, b) => of(a.passed + b.passed, a.failed + b.failed, a.skipped + b.skipped));
  if (/no tests? (?:files? )?(?:found|ran|to run)|no test files/i.test(s)) return of(0, 0, 0);
  return null;
}
