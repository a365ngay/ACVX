/* How many tests ran, read from what a test runner printed. */
import { plainText } from './tool-output.mjs';

const TAIL = 24_000; // the sums are at the end

const total = (text, re) => {
  let n = null;
  for (const m of text.matchAll(re)) n = (n ?? 0) + Number(m[1]);
  return n;
};

/** { passed, failed, skipped } from what a test runner printed, or null when it does not say. */
export function testCounts(output) {
  const s = plainText(String(output ?? '').slice(-TAIL));
  if (!s) return null;
  const of = (passed, failed, skipped) => ({ passed: passed ?? 0, failed: failed ?? 0, skipped: skipped ?? 0 });
  // node --test
  if (/^[#ℹ] tests \d+$/m.test(s)) {
    const line = (k) => total(s, new RegExp(String.raw`^[#ℹ] ${k} (\d+)$`, 'gm')) ?? 0;
    return of(line('pass'), line('fail') + line('cancelled'), line('skipped') + line('todo'));
  }
  // cargo: "test result: ok. 3 passed; 0 failed; 1 ignored; …"
  if (/^test result: /m.test(s)) return of(total(s, /^test result: .*?(\d+) passed/gm), total(s, /^test result: .*?(\d+) failed/gm), total(s, /^test result: .*?(\d+) ignored/gm));
  // dotnet: "Passed!  - Failed: 0, Passed: 3, Skipped: 1, …"
  if (/^\s*(?:Passed|Failed|Skipped)!\s+-\s+Failed:/m.test(s)) return of(total(s, /Passed:\s+(\d+)/g), total(s, /Failed:\s+(\d+)/g), total(s, /Skipped:\s+(\d+)/g));
  // jest, vitest: "Tests: 1 skipped, 3 passed, 4 total"; pytest: "== 3 passed, 1 skipped in 0.12s =="
  const sums = s.split('\n').filter((l) => /^\s*Tests:?\s+.*\d+ (?:passed|failed|skipped|todo)/.test(l) || /\d+ (?:passed|failed|skipped|errors?)\b.* in [\d.]+ ?s/.test(l)).join('\n');
  if (sums) return of(total(sums, /(\d+) passed/g), (total(sums, /(\d+) failed/g) ?? 0) + (total(sums, /(\d+) errors?\b/g) ?? 0), (total(sums, /(\d+) skipped/g) ?? 0) + (total(sums, /(\d+) todo/g) ?? 0));
  // mocha
  if (/^\s*\d+ passing\b/m.test(s)) return of(total(s, /^\s*(\d+) passing\b/gm), total(s, /^\s*(\d+) failing\b/gm), total(s, /^\s*(\d+) pending\b/gm));
  // go
  if (/^(?:ok|FAIL)\s+\S+\s+(?:[\d.]+s|\(cached\))/m.test(s)) {
    const lines = s.split('\n');
    const ran = lines.filter((l) => /^ok\s+\S+/.test(l) && !/no tests to run/.test(l)).length;
    return of(ran, lines.filter((l) => /^FAIL\s+\S+/.test(l)).length, lines.filter((l) => /^\s*--- SKIP/.test(l)).length);
  }
  if (/no tests? (?:files? )?(?:found|ran|to run)|no test files/i.test(s)) return of(0, 0, 0);
  return null;
}
