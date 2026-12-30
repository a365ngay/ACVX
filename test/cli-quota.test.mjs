/* What `acm quota` says is what the page says: how much is left, and little of it stands out. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { loadConfig, loadState, profileState, saveState } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
initAcm({ log: silent });
const path = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));

test('acm quota: the share left, never "0%" while something is, and no number where none was told', () => {
  const names = Object.keys(loadConfig().profiles).filter((n) => loadConfig().profiles[n].enabled !== false);
  const st = loadState();
  for (const n of names) {
    // asked a moment ago, and to wait: nobody is asked now
    Object.assign(profileState(st, n), { cooldownUntil: 0, needsLogin: false, quotaPause: { until: Date.now() + 3_600_000, n: 1 },
      quota: { fetchedAt: Date.now(), askedAt: Date.now(), error: null, windows: [['w-most', 5], ['w-tiny', 99.6], ['w-none', 100], ['w-new', 0.2], ['w-untold', null]].map(([name, usedPercent]) => ({ name, usedPercent })) } });
  }
  saveState(st);
  const out = execFileSync(process.execPath, [path('bin/acm.mjs'), 'quota'], { encoding: 'utf8' });
  assert.match(out, /còn lại/);
  assert.doesNotMatch(out, /đã dùng/);
  for (const [name, says] of [['w-most', 'Còn 95%'], ['w-tiny', 'Còn <1%'], ['w-none', 'Còn 0%'], ['w-new', 'Còn 99%'], ['w-untold', 'Chưa rõ']]) {
    assert.match(out, new RegExp(`${name} +${says}(\\s|$)`), `${name}: ${out}`);
  }
});

test('in the command line much left is green, little is red: not the other way round', () => {
  const code = `process.stdout.isTTY = true; const { leftPct } = await import(${JSON.stringify(new URL('../src/ui.mjs', import.meta.url).href)});
    console.log(JSON.stringify([0, 69, 75, 95, 100].map((usedPercent) => leftPct({ usedPercent }))));`;
  const env = { ...process.env }; delete env.NO_COLOR;
  const said = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', env }));
  const paint = (n, s) => `\x1b[${n}m${s}\x1b[0m`;
  assert.deepEqual(said, [paint(32, '100%'), paint(32, '31%'), paint(33, '25%'), paint(31, '5%'), paint(31, '0%')]);
});
