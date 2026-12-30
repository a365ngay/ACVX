/* What a turn waits for: measured step by step, told while it lasts, and shown over many turns. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { El } from './fake-page.mjs';
import { createChat, loadChat } from '../src/chats.mjs';
import { repoFor, snapshot } from '../src/checkpoint.mjs';
import { loadConfig, saveConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { inStore } from '../src/store-lock.mjs';
import { STEPS, STEP_TURNS, clearSteps, saveSteps, stepStats, stepsFile } from '../src/turn-steps.mjs';
import { clearTimings, createTiming, saveTiming, timingsFile } from '../src/turn-timing.mjs';
import { followPage } from '../src/web/follower.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { createTurnLog } from '../src/web/turn-log.mjs';
import { makeSandbox, silent } from './helpers.mjs';
const { waitStatus } = await import('../src/web/public/wait-status.js');
const { waitsSection } = await import('../src/web/public/stats.js');

makeSandbox();
initAcm({ log: silent });
const cfg = loadConfig();

/** A clock and its timers: `go(ms)` lets both run. */
function clock() {
  let at = 0; let n = 0; const due = new Map();
  return {
    now: () => at,
    setTimeout: (fn, ms) => { due.set(n += 1, { at: at + Math.max(0, ms), fn }); return n; },
    clearTimeout: (id) => due.delete(id),
    go(ms) {
      const end = at + ms;
      for (;;) {
        const next = [...due].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        due.delete(next[0]); at = next[1].at; next[1].fn();
      }
      at = end;
    },
    get waiting() { return due.size; },
  };
}
const near = (a, b) => assert.ok(Math.abs(a - b) <= Math.max(10, b / 100), `${a}, not ${b}`);

test('steps inside each other and side by side count once; what no step accounts for is the rest', () => {
  const c = clock(); const t = createTiming(c.now);
  c.go(100);
  const lock = t.open('lock'); c.go(400); lock(); lock(); // closed twice: once
  const browser = t.open('browser'); c.go(50);
  const probe = t.open('probe', { quiet: true }); c.go(1000); probe();
  const mcp = t.open('mcp'); c.go(200); browser(); c.go(300); mcp(); // side by side for 200
  c.go(70);
  t.call('claude'); t.warm('new'); c.go(2500); t.mark('ready'); c.go(900); t.mark('first'); c.go(5000);
  t.over('ok'); t.mark('over'); c.go(99);
  const rows = t.steps({ outcome: 'ok', painted: 5570, flags: { browser: true } });
  assert.deepEqual(rows, [{ provider: 'claude', warm: 'new', browser: true, outcome: 'ok', prepare: 2120, rest: 170,
    steps: { lock: 400, browser: 1250, probe: 1000, mcp: 500, agent: 2500, reply: 900, paint: 50 } }]);
  near(rows[0].prepare, 100 + 400 + 1250 + 300 + 70);
  assert.equal(t.result({ ok: true }).prepare, 2120, 'what was measured before is what it was: prepare ends at the call');
});

test('every try of an agent is kept, one that failed, one that was stopped, and one that was still being prepared', () => {
  const c = clock(); const t = createTiming(c.now);
  const say = (step, ms) => { const over = t.open(step); c.go(ms); over(); };
  say('snapshot', 300); say('context', 20); t.call('codex'); c.go(700); t.over('limit');
  c.go(10); say('context', 40); say('mcp', 5); t.call('claude'); t.warm('hit'); c.go(1); t.mark('ready'); c.go(800); t.over('failed');
  say('context', 60);
  const rows = t.steps({ outcome: 'stopped' });
  assert.deepEqual(rows.map((r) => [r.provider, r.outcome, r.prepare, r.rest, r.steps]), [
    ['codex', 'limit', 320, 0, { snapshot: 300, context: 20, agent: 700 }],
    ['claude', 'failed', 55, 10, { context: 40, mcp: 5, agent: 1 }],
    [null, 'stopped', 60, 0, { context: 60 }]]);
  // nothing was called at all: stopped while it waited, the step still open
  const u = createTiming(c.now); u.open('first'); c.go(7000);
  assert.deepEqual(u.steps({ outcome: 'stopped' }).map((r) => [r.prepare, r.rest, r.steps]), [[7000, 0, { first: 7000 }]]);
  // a team: only what came before it
  const v = createTiming(c.now); const s = v.open('snapshot'); c.go(80); s(); v.hand(); const plan = v.open('plan', { quiet: true }); c.go(9000); plan(); v.mark('over');
  assert.deepEqual(v.steps({ outcome: 'ok', team: true }), [{ provider: 'team', outcome: 'ok', prepare: 80, rest: 0, steps: { snapshot: 80 } }]);
});

test('five seconds in each step: told after two, counted on the page, never backwards, and over when it is over', () => {
  const c = clock(); const t = createTiming(c.now); const page = waitStatus(c.now);
  const sent = []; t.watch((s) => { sent.push(s); page.take({ ...s, turnId: 'a' }, 'a'); }, { timers: c });
  const says = { lock: 'Đang đợi lượt chụp', first: 'Đang ghi trạng thái lần đầu', browser: 'Đang nối trình duyệt', agent: 'Đang khởi động agent' };
  for (const [step, words] of Object.entries(says)) {
    const over = step === 'agent' ? (t.call('claude'), () => t.mark('ready')) : t.open(step);
    c.go(1900); assert.equal(page.text(), null, 'not yet');
    c.go(200); assert.equal(page.text(), `${words} · 2 giây`);
    let last = 2;
    for (let i = 0; i < 28; i += 1) { c.go(100); const n = Number(/(\d+) giây/.exec(page.text())[1]); assert.ok(n >= last); last = n; }
    assert.equal(last, 4);
    c.go(100); assert.equal(page.text(), `${words} · 5 giây`);
    over(); assert.equal(page.text(), null);
  }
  assert.equal(c.waiting, 0);
  assert.deepEqual(sent.map((s) => s.sequence), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.ok(sent.every((s) => s.step === null || s.elapsedMs === 2000));
  const b = t.open('browser'); c.go(1000); const p = t.open('probe', { quiet: true }); c.go(5000); p(); c.go(1000);
  assert.equal(page.text(), 'Đang nối trình duyệt · 7 giây', 'its parts do not begin a new count');
  const m = t.open('mobile'); c.go(3000); assert.equal(page.text(), 'Đang mở Android · 3 giây'); m();
  assert.equal(page.text(), 'Đang nối trình duyệt · 10 giây'); b();
});

test('Stop ends what is told and its timer; so does the end of the turn', () => {
  for (const end of [(t) => t.stop(), (_, live) => live.end()]) {
    const c = clock(); const t = createTiming(c.now); const sent = [];
    const live = t.watch((s) => sent.push(s.step), { timers: c });
    t.open('snapshot'); c.go(3000); end(t, live); t.open('mcp'); c.go(9000);
    assert.deepEqual(sent, ['snapshot', null]); assert.equal(c.waiting, 0);
    const never = createTiming(c.now); const l2 = never.watch((s) => sent.push(s.step), { timers: c }); never.open('lock'); c.go(500); end(never, l2); c.go(9000);
    assert.equal(sent.length, 2); assert.equal(c.waiting, 0);
  }
});

test('the page: old events, those of another turn, a lost connection and one that is back', () => {
  const c = clock(); const w = waitStatus(c.now);
  assert.equal(w.take({ step: 'lock', turnId: 'x', elapsedMs: 2000, sequence: 3 }, 'x'), true);
  assert.equal(w.take({ step: 'browser', turnId: 'x', elapsedMs: 9000, sequence: 2 }, 'x'), false);
  assert.equal(w.take({ step: 'browser', turnId: 'y', elapsedMs: 9000, sequence: 9 }, 'x'), false);
  c.go(4000); assert.equal(w.text(), 'Đang đợi lượt chụp · 6 giây');
  w.take({ step: 'lock', turnId: 'x', elapsedMs: 2000, sequence: 3 }, 'x');
  assert.equal(w.text(), 'Đang đợi lượt chụp · 6 giây', 'told again, it does not count backwards');
  w.gone(); c.go(60_000); assert.equal(w.text(), 'Mất kết nối · chưa rõ trạng thái');
  w.back(); assert.equal(w.text(), null, 'not known until it is told');
  w.take({ step: 'lock', turnId: 'x', elapsedMs: 66_000, sequence: 3 }, 'x'); assert.equal(w.text(), 'Đang đợi lượt chụp · 1 phút 6 giây');
  w.take({ step: null, turnId: 'x', elapsedMs: 0, sequence: 4 }, 'x'); assert.equal(w.text(), null);
  assert.equal(w.take({ step: 'a-later-one', turnId: 'x', elapsedMs: 0, sequence: 5 }, 'x'), true); assert.equal(w.text(), null);
});

test('a page that opens later, or comes back, is told how long it has been by then', () => {
  let ms = 2000;
  const log = createTurnLog([]);
  const turn = { log, draft: { no: 0, text: '' }, waiting: (ev) => ({ type: 'status', step: 'first', sequence: 1, elapsedMs: ms, ...(ev?.seq ? { seq: ev.seq } : {}) }) };
  log.add({ type: 'status', text: 'codex-1 · Codex' });
  log.add({ type: 'status', step: 'first', sequence: 1, elapsedMs: 2000 });
  const page = (from) => { let out = ''; followPage({ write(x) { out += x; return true; }, on() {}, end() {} }, turn, { from }); return out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); };
  ms = 9000;
  assert.deepEqual(page(0).map((e) => [e.seq, e.elapsedMs]), [[1, undefined], [2, 9000]]);
  assert.deepEqual(page(2).map((e) => [e.seq, e.elapsedMs]), [[undefined, 9000]]);
  assert.deepEqual(log.recent(0).length, 2, 'which account it is stays known beside what it waits for');
});

const line = (steps, more = {}) => ({ provider: 'claude', warm: 'hit', browser: false, outcome: 'ok', prepare: 10, rest: 1, steps, ...more });
test('kept: only names of steps, times, yes or no; seven days or 5,000 turns; what cannot be written costs only the measurement', () => {
  clearSteps(cfg);
  const now = Date.now();
  assert.equal(stepStats(cfg).state, 'empty');
  assert.equal(saveSteps(cfg, [line({ agent: 5 }, { outcome: 'limit' }), line({ agent: 7 })], { now }), true);
  const [a, b] = readFileSync(stepsFile(cfg), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(Object.keys(a).sort(), ['at', 'browser', 'outcome', 'prepare', 'provider', 'rest', 'steps', 'try', 'turn', 'v', 'warm']);
  assert.equal(a.turn, b.turn); assert.deepEqual([a.try, b.try], [1, 2]);
  const old = (i, at) => `${JSON.stringify({ v: 1, at, turn: `t${i}`, try: 1, ...line({ agent: 1 }) })}\n`;
  writeFileSync(stepsFile(cfg), old('x', now - 8 * 86_400_000) + Array.from({ length: STEP_TURNS + 50 }, (_, i) => old(i, now - 1000)).join('') + 'torn {"v":1');
  const s = stepStats(cfg, { now });
  assert.equal(s.turns, STEP_TURNS); assert.equal(s.groups.all.steps.find((x) => x.step === 'agent').n, STEP_TURNS);
  rmSync(dirname(stepsFile(cfg)), { recursive: true }); writeFileSync(dirname(stepsFile(cfg)), 'a file where the folder goes');
  assert.equal(saveSteps(cfg, [line({ agent: 5 })]), false);
  assert.equal(stepStats(cfg).state === 'ok', false);
  rmSync(dirname(stepsFile(cfg)));
  saveSteps(cfg, [line({ agent: 5 })]); saveTiming({ provider: 'claude', ok: true });
  clearTimings(process.env, cfg);
  assert.equal(existsSync(stepsFile(cfg)), false); assert.equal(existsSync(timingsFile()), false);
});

test('where turns wait: by group, few are not ranked, none is a dash and never 0', () => {
  clearSteps(cfg);
  const now = Date.now();
  for (let i = 0; i < 40; i += 1) saveSteps(cfg, [line({ snapshot: 100, agent: i < 20 ? 1000 : i < 36 ? 3000 : 12_000, ...(i < 5 ? { browser: 60_000 } : {}) }, { warm: i % 2 ? 'hit' : 'new', browser: i < 5, outcome: i < 3 ? 'failed' : 'ok' })], { now: now - 2 * 3_600_000 });
  const s = stepStats(cfg, { now });
  const of = (g, step) => s.groups[g].steps.find((x) => x.step === step);
  assert.deepEqual(of('all', 'agent'), { step: 'agent', n: 40, p50: 1000, p90: 3000, over2: 0.5, over10: 0.1, sum: 116_000 });
  assert.deepEqual([of('warm', 'agent').n, of('cold', 'agent').n, of('browser', 'browser').n, of('plain', 'agent').n, of('bad', 'agent').n], [20, 20, 5, 35, 3]);
  assert.deepEqual(of('all', 'mcp'), { step: 'mcp', n: 0 });
  assert.equal(s.groups.all.steps.length, STEPS.length);
  const el = waitsSection(s, 'all', now);
  const rows = []; const walk = (x) => { if (x.tag === 'tr') rows.push(x.text); for (const k of x.kids) if (k instanceof El) walk(k); }; walk(el);
  assert.match(rows[1], /^Khởi động agent401\.0 s \/ 3\.0 s50%10%$/, 'most waiting first');
  assert.match(rows[2], /^Ghi trạng thái dự án40100 ms/);
  assert.match(rows[3], /^Nối trình duyệt · Ít mẫu5/, 'the longest of all, but only five: not compared');
  assert.ok(rows.includes('Chuẩn bị công cụ————'));
  assert.match(el.text, /Đến \d\d:\d\d/);
  for (const g of Object.keys(s.groups)) for (const at of [now, now - 2 * 3_600_000]) assert.doesNotMatch(waitsSection(s, g, at).text, /null|undefined|NaN|\[object/);
  assert.match(waitsSection({ state: 'empty' }).text, /Chưa có lượt được đo/); assert.match(waitsSection({ state: 'error' }).text, /Không đọc được số liệu/); assert.match(waitsSection(undefined).text, /Không đọc được/);
});

test('through the server: two chats of one folder, one waits for the other; a page that comes back; nothing kept when measuring is off', async (t) => {
  clearSteps(cfg);
  const app = createAcmServer({ token: 't', ensure: async (_, b) => b, fetchImpl: async () => { throw new Error('offline'); }, awake: { want: (x) => x, end() {} }, runTurn: async () => ({ ok: true, text: 'xong' }) });
  await new Promise((ok) => { app.server.listen(0, '127.0.0.1', ok); });
  t.after(async () => { await app.stopAll(200); app.server.closeAllConnections(); app.server.close(); });
  const url = (p) => `http://127.0.0.1:${app.server.address().port}/api/${p}`;
  const headers = { 'content-type': 'application/json', 'x-acm-token': 't' };
  const cwd = mkdtempSync(join(tmpdir(), 'steps-')); writeFileSync(join(cwd, 'a.txt'), 'a');
  await snapshot(cfg, cwd);
  const send = (id) => fetch(url(`chats/${id}/send`), { method: 'POST', headers, body: JSON.stringify({ text: 'làm đi' }) });
  const events = async (res) => (await res.text()).trim().split('\n').map((l) => JSON.parse(l));
  const one = createChat(cfg, { cwd, title: 'một' }); const two = createChat(cfg, { cwd, title: 'hai' });
  let free; const held = inStore(repoFor(cfg, cwd), 'test', () => new Promise((ok) => { free = ok; }));
  const [a, b] = await Promise.all([send(one.id), send(two.id)]);
  const turn = a.headers.get('x-acm-turn');
  await new Promise((r) => { setTimeout(r, 2600); });
  const back = await fetch(url(`chats/${one.id}/stream?turn=${turn}&from=2`), { headers });
  setTimeout(() => free(), 300);
  const [ea, eb, ec] = await Promise.all([events(a), events(b), events(back)]);
  await held;
  for (const [ev, id] of [[ea, turn], [eb, b.headers.get('x-acm-turn')]]) {
    const steps = ev.filter((e) => e.type === 'status' && 'step' in e);
    assert.equal(steps[0].step, 'lock'); assert.ok(steps[0].elapsedMs >= 1990 && steps[0].elapsedMs < 3000, `${steps[0].elapsedMs}`);
    assert.equal(steps[0].turnId, id); assert.equal(steps[0].attempt, 1);
    assert.equal(steps.at(-1).step, null); assert.ok(steps.every((s, i) => !i || s.sequence > steps[i - 1].sequence));
    assert.equal(ev.at(-1).type, 'done'); assert.equal(ev.at(-1).result.ok, true);
  }
  assert.equal(ec[0].step, 'lock'); assert.ok(ec[0].elapsedMs >= 2400, 'as long as it has been, not as it was told first');
  for (const end = performance.now() + 5000; (stepStats(cfg).turns ?? 0) < 2 && performance.now() < end;) await new Promise((r) => { setTimeout(r, 50); });
  const s = stepStats(cfg);
  assert.equal(s.turns, 2); assert.ok(s.groups.all.steps.find((x) => x.step === 'lock').p50 >= 2500);
  assert.ok(!/một|hai|steps-|làm đi/.test(readFileSync(stepsFile(cfg), 'utf8')) && !readFileSync(stepsFile(cfg), 'utf8').includes(turn));
  // off: nothing is kept, and it is told as before
  clearSteps(cfg); const off = loadConfig(); off.ui = { ...off.ui, measure: false }; saveConfig(off);
  let free2; const held2 = inStore(repoFor(cfg, cwd), 'test', () => new Promise((ok) => { free2 = ok; }));
  setTimeout(() => free2(), 2400);
  const quiet = await events(await send(one.id)); await held2;
  assert.ok(quiet.some((e) => e.step === 'lock')); await new Promise((r) => { setTimeout(r, 100); });
  assert.equal(existsSync(stepsFile(cfg)), false);
  assert.equal(loadChat(cfg, one.id).turnAt, undefined);
});
