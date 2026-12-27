/*
 * D12: when the daily brief is made and what it says, with a clock of the test's own: the days the clocks change, three
 * days asleep, a clock that was put back or was wrong, another time zone, old quota numbers.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { due, makeBrief, normalizeBrief, quotaNow, slot, standingBrief, timeAt } from '../src/proactive/brief.mjs';
import { answerOf, CASES, HOME, inputOf } from '../tools/brief-cases.mjs';

const at = (iso) => Date.parse(iso);
const HOUR = 3_600_000;
const S = (more = {}) => normalizeBrief({ on: true, projects: ['p'], at: '08:30', zone: 'Asia/Ho_Chi_Minh', ...more });

/** ACVX open from `from` to `to`, looking every `step`: the days that got a brief, and when. */
function live(settings, from, to, { made = [], since = from, step = HOUR / 4, zoneAt = null } = {}) {
  for (let t = from; t <= to; t += step) {
    const day = due(zoneAt ? { ...settings, zone: zoneAt(t) } : settings, t, { since, made });
    if (day) made.push({ day, at: t });
  }
  return made;
}

test('settings: what may be set, and what is said of the rest', () => {
  assert.deepEqual(normalizeBrief({}), { on: false, projects: [], at: '08:30', zone: null, days: [0, 1, 2, 3, 4, 5, 6] });
  assert.equal(S({ at: '7:05' }).at, '07:05');
  assert.deepEqual(S({ days: [5, 1, 1, 9, 'x'] }).days, [1, 5]);
  for (const bad of [{ on: 'yes' }, { projects: 'p' }, { projects: [1] }, { at: '25:00' }, { zone: 'Hanoi/Nowhere' }, { zone: 7 }, { days: [] }, { projects: [] }]) assert.throws(() => S(bad), /bản tin|ngày trong tuần/, JSON.stringify(bad));
});

test('the days the clocks change: a time that is not there comes later that day, one that is there twice comes once', () => {
  // New York 2027: forward on 14 March (02:30 is not there), back on 7 November (01:30 is there twice)
  assert.equal(timeAt('2027-03-14', '02:30', 'America/New_York'), at('2027-03-14T07:30:00Z')); // 03:30 on the wall
  assert.equal(timeAt('2027-03-15', '02:30', 'America/New_York'), at('2027-03-15T06:30:00Z'));
  assert.equal(timeAt('2027-11-07', '01:30', 'America/New_York'), at('2027-11-07T05:30:00Z')); // the first of the two
  assert.equal(timeAt('2027-11-08', '01:30', 'America/New_York'), at('2027-11-08T06:30:00Z'));
  for (const [when, from] of [['02:30', '2027-03-12T00:00:00Z'], ['01:30', '2027-11-05T00:00:00Z']]) {
    const made = live(S({ at: when, zone: 'America/New_York' }), at(from), at(from) + 5 * 24 * HOUR);
    assert.equal(made.length, 5, when);
    assert.equal(new Set(made.map((x) => x.day)).size, 5);
  }
});

test('one a day, on the chosen days only, and none for a time before it was turned on', () => {
  const monday = at('2027-01-18T00:00:00Z'); // 07:00 in Vietnam
  const made = live(S({ days: [1, 3] }), monday, monday + 7 * 24 * HOUR - HOUR);
  assert.deepEqual(made.map((x) => x.day), ['2027-01-18', '2027-01-20']);
  assert.equal(made[0].at, at('2027-01-18T01:30:00Z'));
  assert.equal(due(S(), monday + 5 * HOUR, { since: monday + 4 * HOUR, made: [] }), null, 'turned on at 11:00');
  assert.deepEqual(slot(S(), monday + 5 * HOUR, true), { day: '2027-01-19', at: at('2027-01-19T01:30:00Z') });
});

test('asleep for three days: one brief on waking, not three', () => {
  const start = at('2027-01-18T00:00:00Z');
  const made = live(S(), start, start + 4 * HOUR);
  live(S(), start + 76 * HOUR, start + 80 * HOUR, { made, since: start });
  assert.deepEqual(made.map((x) => x.day), ['2027-01-18', '2027-01-21']);
});

test('the clock is put back, or another time zone chosen: still one for each day', () => {
  const start = at('2027-01-18T00:00:00Z');
  const made = live(S(), start, start + 30 * HOUR); // the 18th and the 19th
  assert.equal(made.length, 2);
  live(S(), start, start + 30 * HOUR, { made, since: start }); // the same hours over again
  assert.equal(made.length, 2);
  live(S(), start + 30 * HOUR, start + 60 * HOUR, { made, since: start, zoneAt: (t) => (Math.floor(t / HOUR) % 2 ? 'America/Los_Angeles' : 'Pacific/Auckland') });
  assert.equal(new Set(made.map((x) => x.day)).size, made.length);
  assert.ok(made.length <= 5, String(made.length));
});

test('the clock stood in 2030 for a moment: the days until then are not left without', () => {
  const start = at('2027-01-18T00:00:00Z');
  const made = live(S(), at('2030-05-01T00:00:00Z'), at('2030-05-01T04:00:00Z'), { since: start });
  assert.deepEqual(made.map((x) => x.day), ['2030-04-30', '2030-05-01']); // the one missed, then that day's
  live(S(), start, start + 30 * HOUR, { made, since: start });
  assert.deepEqual(made.slice(2).map((x) => x.day), ['2027-01-18', '2027-01-19']);
});

test('twelve situations: every approval and every failure is found, and nothing else', () => {
  assert.equal(CASES.length, 12);
  const now = at('2027-01-18T01:30:00Z');
  for (const c of CASES) {
    const { accounts, ...input } = inputOf(c, now);
    const b = makeBrief({ ...input, quota: quotaNow(accounts, now) });
    assert.deepEqual(answerOf(b), { needs: c.needs, failed: c.failed }, c.name);
    assert.equal(b.counts.done, c.done, c.name);
    assert.deepEqual([b.counts.waiting, b.counts.failed], [c.needs.length, c.failed.length], c.name);
    if (c.quota) assert.deepEqual(b.quota, c.quota, c.name);
    assert.ok(!JSON.stringify(b).includes('Việc') && !JSON.stringify(b).includes(JSON.stringify(HOME).slice(1, -1)), 'ids only');
  }
});

test('a check is about one state of the files: a failure the board no longer shows is told as old, not as a failure of now', () => {
  const now = at('2027-01-18T01:30:00Z');
  const base = inputOf(CASES[7], now);
  const check = (tree, state, ago) => ({ source: 'acvx', chat: '08', turn: tree, kind: 'check', revision: String(ago), state, tree, at: now - ago });
  const b = makeBrief({ ...base, events: [check('x', 'failed', 5000), check('x', 'failed', 4000)], quota: {} });
  assert.deepEqual(b.rows.map((r) => r.kind), ['old-failed']);
  assert.equal(b.counts.failed, 0);
});

test('waiting since a time to come: the clock was put back, so it is told rather than left out', () => {
  const now = at('2027-01-18T01:30:00Z');
  const input = inputOf(CASES[1], now);
  input.view.waiting[0].at = now + HOUR;
  assert.equal(makeBrief({ ...input, quota: {} }).counts.waiting, 1);
});

test('gaps, and projects chosen meanwhile: the brief says that it may not have everything', () => {
  const now = at('2027-01-18T01:30:00Z');
  const input = { ...inputOf(CASES[8], now), quota: {} };
  assert.equal(makeBrief(input).partial, false);
  assert.equal(makeBrief({ ...input, gaps: [{ start: now - 5, stop: now }] }).partial, true);
  assert.equal(makeBrief({ ...input, since: now - HOUR }).partial, true);
  assert.equal(makeBrief({ ...input, from: 0 }).from, now - 7 * 24 * HOUR, 'a week at most');
});

test('quota: old, stale, failed, without a time or from the future is not known; what has reset does not count', () => {
  const now = at('2027-01-18T01:30:00Z');
  const q = (more = {}, used = 95, resetsAt = now + HOUR) => ({ quota: { fetchedAt: now - 60_000, windows: [{ usedPercent: used, resetsAt }], ...more } });
  for (const bad of [q({ fetchedAt: now - HOUR }), q({ stale: true }), q({ error: 'x' }), q({ fetchedAt: null }), q({ fetchedAt: now + HOUR }), q({}, 95, now - 1), {}, { quota: null }]) assert.deepEqual(quotaNow([bad], now), { known: 0, unknown: 1, low: 0 }, JSON.stringify(bad));
  assert.deepEqual(quotaNow([q(), q({}, 90), q({}, 10)], now), { known: 3, unknown: 0, low: 1 });
});

test('what you have dealt with since is left out, and counted as such', () => {
  const now = at('2027-01-18T01:30:00Z');
  const input = inputOf({ build: (t) => ({ waiting: [...CASES[0].build(t).waiting, ...CASES[9].build(t).waiting], events: [...CASES[7].build(t).events, ...CASES[2].build(t).events] }) }, now);
  const b = makeBrief({ ...input, quota: {} });
  assert.deepEqual([b.counts.waiting, b.counts.failed], [5, 1]);
  // another request in the same chat is not the one that was told
  const later = { waiting: [{ ...input.view.waiting[0], id: 'another' }, input.view.waiting[1]], running: [], done: [], shared: [] };
  const s = standingBrief(b, { view: later, mine: input.mine, chats: input.chats, after: new Set(['08']) });
  assert.deepEqual(answerOf(s), { needs: ['03', '10'], failed: [] });
  assert.equal(s.handled, 4);
  assert.equal(s.counts.done, b.counts.done);
  assert.equal(standingBrief(b, { view: later, mine: () => false, chats: input.chats, after: new Set() }).rows.length, 0, 'a project taken out');
});
