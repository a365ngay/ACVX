/*
 * One rule for what is left of a quota (quota-left.js): the account cards, the list of agents and `acm quota` say the same,
 * numbers of an earlier time are never shown as today's, and which account is chosen still goes by what is used.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { loadConfig, loadState, profileState, saveState } from '../src/config.mjs';
import { pickProfile } from '../src/orchestrator.mjs';
import { initAcm } from '../src/profiles.mjs';
import { blockingWindow } from '../src/quota.mjs';
import { leftLine } from '../src/ui.mjs';
import { isOld, leftNumber, leftShare, scarcest, toldAt } from '../src/web/public/quota-left.js';
import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
initAcm({ log: silent });
const MIN = 60_000;
const NOW = Date.UTC(2026, 11, 30, 12);
const clock = (ms) => new Date(ms).toISOString().slice(11, 16);

test('used to left, at every edge', () => {
  const says = (usedPercent) => { const left = leftShare({ usedPercent }); return left === null ? null : leftNumber(left); };
  assert.deepEqual([0, 0.1, 1, 70, 90, 99.5, 100].map(says), ['100', '99', '99', '30', '10', '<1', '0']);
  for (const bad of [null, undefined, '', '40', NaN, Infinity, -0.1, 100.1, true, {}]) assert.equal(says(bad), null, String(bad));
});

test('whose numbers are old: asked half an hour ago or more, a time that is still to come or is none, the last question failed, the window is over', () => {
  const old = (q, w) => isOld({ fetchedAt: NOW, ...q }, w, NOW);
  for (const [min, is] of [[0, false], [29.9, false], [30, true], [600, true], [-1, false], [-1.1, true], [-24 * 60, true]]) assert.equal(old({ fetchedAt: NOW - min * MIN }), is, `${min} min ago`);
  for (const bad of [null, undefined, NaN, Infinity, -Infinity, 0, '5', {}]) { assert.equal(old({ fetchedAt: bad }), true, String(bad)); assert.equal(toldAt({ fetchedAt: bad }, NOW), null); }
  assert.equal(old({ stale: true }), true);
  assert.equal(old({}, { resetsAt: NOW }), true);
  assert.equal(old({}, { resetsAt: NOW + 1 }), false);
});

test('the scarcest window: a lately told one before an old one, the old one only when there is no other, and it says when some are unknown', () => {
  const at = (windows, q = {}) => scarcest({ fetchedAt: NOW, windows, ...q }, NOW);
  const over = NOW - MIN;
  assert.deepEqual(at([{ usedPercent: 95, resetsAt: over }, { usedPercent: 40 }]), { left: 60, old: false, partial: false }, 'that one has begun anew since');
  assert.deepEqual(at([{ usedPercent: 40 }, { usedPercent: 95, resetsAt: over }]), { left: 60, old: false, partial: false }, 'in any order');
  assert.deepEqual(at([{ usedPercent: 95, resetsAt: over }, { usedPercent: 40, resetsAt: over }]), { left: 5, old: true, partial: false });
  assert.deepEqual(at([{ usedPercent: 40 }, { usedPercent: null }]), { left: 60, old: false, partial: true });
  assert.equal(at([{ usedPercent: null }]), null); assert.equal(scarcest(null), null);
});

test('the sentence of the command line', () => {
  const says = (w, q = {}) => leftLine({ usedPercent: 40, ...w }, { fetchedAt: NOW, ...q }, clock, NOW);
  assert.equal(says({ resetsAt: NOW + 9 * 60 * MIN }), 'Còn 60% · đặt lại 21:00');
  assert.equal(says({}), 'Còn 60%');
  assert.equal(says({ active: false, usedPercent: 0 }), 'Còn 100% · chưa dùng');
  assert.equal(says({}, { stale: true, fetchedAt: NOW - 10 * MIN }), 'Còn 60% · số cũ lúc 11:50');
  assert.equal(says({ resetsAt: NOW - MIN }), 'Còn 60% · số cũ lúc 12:00', 'a reset that is past is not named');
  assert.equal(says({}, { fetchedAt: NOW + 24 * 60 * MIN }), 'Còn 60% · số cũ', 'no time that is still to come');
  assert.equal(says({ usedPercent: null }), 'Chưa rõ');
});

test('acm quota: a failed question says so, and --json is what it was', () => {
  const names = Object.keys(loadConfig().profiles).filter((n) => loadConfig().profiles[n].enabled !== false);
  const st = loadState();
  const quota = [{ windows: [], fetchedAt: Date.now(), askedAt: Date.now(), error: 'HTTP 500: x', errorKind: 'http' },
    { windows: [{ name: '5h', usedPercent: 40, resetsAt: Date.now() + 3_600_000 }], fetchedAt: Date.now() - 40 * MIN, askedAt: Date.now(), stale: true, note: 'n', error: null }];
  names.forEach((n, i) => Object.assign(profileState(st, n), { cooldownUntil: 0, needsLogin: false, quotaPause: { until: Date.now() + 3_600_000, n: 1 }, quota: quota[i % 2] }));
  saveState(st);
  const run = (...more) => execFileSync(process.execPath, [fileURLToPath(new URL('../bin/acm.mjs', import.meta.url)), 'quota', ...more], { encoding: 'utf8' });
  const out = run();
  assert.match(out, /Không lấy được quota · thử lại sau · HTTP 500/);
  assert.match(out, /5h +Còn 60% · số cũ lúc \d\d:\d\d.* · đặt lại \d\d:\d\d/);
  const json = JSON.parse(run('--json'));
  names.forEach((n, i) => assert.deepEqual(json[n].quota, quota[i % 2]));
});

test('which account is chosen still goes by what is used: with 98 as the limit one with 2% left is passed over, one with 2.1% is not', () => {
  const cfg = loadConfig(); cfg.pool.switchAtPercent = 98;
  const q = (usedPercent) => ({ fetchedAt: Date.now(), windows: [{ name: '5h', usedPercent, resetsAt: Date.now() + 3_600_000 }] });
  assert.equal(leftShare(blockingWindow(q(98), 98).usedPercent === 98 ? { usedPercent: 98 } : null), 2);
  assert.equal(blockingWindow(q(97.9), 98), null);
  const [a, b] = Object.keys(cfg.profiles).filter((n) => cfg.profiles[n].enabled !== false);
  cfg.pool.order = [a, b];
  const st = { profiles: { [a]: { quota: q(98) }, [b]: { quota: q(10) } } };
  assert.equal(pickProfile(cfg, st, {})?.name, b);
  st.profiles[a].quota = q(97.9);
  assert.equal(pickProfile(cfg, st, {})?.name, a);
});
