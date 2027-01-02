/* What the quota did lately (quota-history.mjs): seen side by side with ACVX's own turns, never joined over a gap, private, and never in a turn's way. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { box } from './fake-page.mjs';
import { createChat, loadChat } from '../src/chats.mjs';
import { loadConfig, loadState, saveConfig, saveState } from '../src/config.mjs';
import { addProfile, initAcm, removeProfile, renameProfile } from '../src/profiles.mjs';
import { pickProfile, poolProfiles, refreshQuotas } from '../src/orchestrator.mjs';
import { KEEP_SAMPLES, clearHistory, historyDir, historyView, recordSample, recordTurn, retrySample, setHistory, summarizeWindow, tidyHistory, whoOf } from '../src/quota-history.mjs';
import { aloneSync } from '../src/store-lock.mjs';
import { planExport } from '../src/transfer.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { makeSandbox, silent } from './helpers.mjs';
const { app: page, fmtTime, S } = await import('../src/web/public/ui.js');
const { historyDetails, renderAccounts, usedLately } = await import('../src/web/public/accounts.js');

page.renderAgentBtn = () => {};
makeSandbox();
initAcm({ log: silent });
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const EMAIL = 'someone@example.test';
/** Signed in there, as Codex keeps it. */
function signIn(p, email = EMAIL, account = 'acc-1') {
  const part = (x) => Buffer.from(JSON.stringify(x)).toString('base64url');
  mkdirSync(p.home, { recursive: true });
  writeFileSync(join(p.home, 'auth.json'), JSON.stringify({ tokens: { access_token: 'SECRET-TOKEN', account_id: account, id_token: `${part({})}.${part({ email })}.x` } }));
}
let cfg = loadConfig();
const codex = () => poolProfiles(cfg).filter((p) => p.provider === 'codex');
if (codex().length < 2) { addProfile(cfg, { name: 'cx-2', kind: 'codex' }, { log: silent }); cfg = loadConfig(); }
codex().forEach((p, i) => signIn(p, `${i}${EMAIL}`, `acc-${i}`));
const [one, two] = codex();
const files = () => (existsSync(historyDir(cfg)) ? readdirSync(historyDir(cfg)).filter((f) => f.endsWith('.json')) : []);
const start = (since = 0) => { clearHistory(cfg); cfg.quotaHistory = { on: true, since }; saveConfig(cfg); };
const T = new Date(2026, 5, 10, 15, 0).getTime(); // 15:00 here
const quota = (at, five, week = null, more = {}) => ({ plan: 'plus', fetchedAt: at, windows: [{ name: '5h', usedPercent: five, resetsAt: T + 2 * HOUR }, ...(week === null ? [] : [{ name: 'tuần', usedPercent: week, resetsAt: T + 3 * DAY }])], ...more });
const put = (p, q, now = T) => recordSample(cfg, p, q, { who: whoOf(p), now });
const view = (p, now = T, q = quota(T, 0, 0)) => historyView(cfg, p, q, { now }).windows;
const tokens = { input: 100, cached: 900, output: 10 };

const sample = (at, usedPercent, more = {}) => ({ windowId: '5h', plan: 'plus', resetAt: T + 2 * HOUR, fetchedAt: at, usedPercent, ...more });
const sum = (samples, turns = [], now = T, since = 0) => summarizeWindow({ samples, turns }, '5h', { now, since });

test('28% at 14:00, 40% at 15:00 and ten turns: said as it was seen, on the card and in its explanation', () => {
  start();
  put(one, quota(T - HOUR, 28)); put(one, quota(T, 40));
  recordTurn(cfg, one, { turn: 'before', tokens, at: T - HOUR }); // over as the first number was taken: in it already
  for (let i = 1; i <= 10; i += 1) recordTurn(cfg, one, { turn: `t${i}`, tokens, at: T - HOUR + i * 6 * MIN });
  recordTurn(cfg, one, { turn: 'after', tokens, at: T + 1 });
  const s = view(one)['5h'];
  assert.deepEqual(s, { from: T - HOUR, to: T, first: 28, last: 40, old: false, delta: 12, turns: 10, tokens: { input: 1000, cached: 9000, output: 100 } });
  assert.equal(usedLately(s), '14:00–15:00 · quota giảm 12 điểm % · ACVX ghi nhận 10 lượt');
  const q = quota(Date.now(), 40); q.windows[0].resetsAt = Date.now() + HOUR;
  const p = { name: 'a', provider: 'codex', enabled: true, loggedIn: true, effective: {}, quota: q, history: { on: true, supported: true, failed: false, windows: { '5h': s } } };
  S.ov = { providers: {}, profiles: [p] };
  renderAccounts();
  assert.equal(box.all('gauge-lately')[0].text, '14:00–15:00 · quota giảm 12 điểm % · ACVX ghi nhận 10 lượt');
  assert.match(box.all('acct-lately')[0].text, /^Cách tính$/);
  assert.match(box.all('gauge-val')[0].text, /còn 60%/, 'what is left stays what it was');
  const told = historyDetails(p).map((x) => x.text).join('\n');
  assert.match(told, /vào 1\.000, cache 9\.000, ra 100/); assert.match(told, /Có thể gồm hoạt động ngoài ACVX/);
  assert.doesNotMatch(told, /còn lại \d|còn \d+ lượt/);
});

test('the card in its other states', () => {
  const card = (history, provider = 'codex') => {
    S.ov = { providers: {}, profiles: [{ name: 'a', provider, enabled: true, loggedIn: true, effective: {}, quota: { fetchedAt: Date.now(), windows: [{ name: '5h', usedPercent: 40 }] }, history }] };
    renderAccounts();
    return [...box.all('gauge-lately'), ...box.all('acct-lately')].map((x) => x.text).join(' | ');
  };
  const on = (w, more) => ({ on: true, supported: true, failed: false, windows: { '5h': w }, ...more });
  assert.equal(card({ on: false, supported: true, windows: {} }), 'Xem mức dùng gần đây · Bật lịch sử');
  assert.equal(card({ on: true, supported: false, windows: {} }, 'claude'), 'Chưa có lịch sử cho nhà cung cấp này');
  assert.equal(card(on({ from: null, to: T, last: 40, old: false })), 'Đang thu thập · 1 mốc | Cách tính');
  assert.equal(card(on(null, { failed: true })), 'Không lưu được mẫu · Thử lại · Cách tính');
  assert.equal(card(on({ from: T - HOUR, to: T - 50 * MIN, delta: 3, turns: 1, old: true })), `Cập nhật lần cuối ${fmtTime(T - 50 * MIN)} · số cũ | Cách tính`);
  assert.equal(card(on({ from: T - HOUR, to: T, delta: 0, turns: 2, old: false })), '14:00–15:00 · Chưa thấy thay đổi · ACVX ghi nhận 2 lượt | Cách tính');
  assert.match(usedLately({ from: T - 20 * HOUR, to: T, delta: 1, turns: 0 }), /^19:00 09[/-]06–15:00/, 'began on another day');
});

test('never joined over a reset, a drop, another plan, a window that does not say its end, a day, or the time it was off', () => {
  const near = sample(T - HOUR, 30), last = sample(T, 40);
  assert.equal(sum([sample(T - 2 * HOUR, 20), near, last]).from, T - 2 * HOUR, 'it goes back as far as it may');
  assert.equal(sum([sample(T - 2 * HOUR, 20, { resetAt: T - 90 * MIN }), near, last]).from, near.fetchedAt);
  assert.equal(sum([sample(T - 2 * HOUR, 90), near, last]).from, near.fetchedAt, 'a number that went down');
  assert.equal(sum([sample(T - 3 * HOUR, 10), sample(T - 2 * HOUR, 90), near, last]).from, near.fetchedAt, 'nor to what is before that');
  assert.equal(sum([near, sample(T, 20)]).from, null);
  assert.equal(sum([sample(T - HOUR, 30, { plan: 'pro' }), last]).from, null);
  assert.equal(sum([sample(T - HOUR, 30, { resetAt: null }), sample(T, 40, { resetAt: null })]).from, null);
  assert.equal(sum([near, last], [], T, T - 30 * MIN).from, null, 'kept anew since');
  const week = (at, n) => sample(at, n, { resetAt: T + 3 * DAY });
  assert.equal(sum([week(T - 25 * HOUR, 1), week(T - 23 * HOUR, 5), week(T, 9)]).from, T - 23 * HOUR);
  assert.equal(sum([sample(T - HOUR, 30, { resetAt: T + 2 * HOUR + 3000 }), last]).delta, 10, 'the same end, told with some seconds between');
});

test('only the newest number has to be fresh; times out of order, twice, still to come, or no numbers', () => {
  assert.equal(sum([sample(T - 2 * HOUR, 20), sample(T, 40)]).old, false);
  assert.equal(sum([sample(T - 2 * HOUR, 20), sample(T, 40)], [], T + 30 * MIN).old, true);
  assert.equal(sum([sample(T, 40)], [], T + 3 * HOUR).old, true, 'that window is over');
  assert.deepEqual(sum([sample(T, 40), sample(T - HOUR, 28), sample(T, 40), sample(T - HOUR, 28)]), sum([sample(T - HOUR, 28), sample(T, 40)]));
  assert.equal(sum([sample(T - HOUR, 28), sample(T, 40), sample(T + HOUR, 90)]).last, 40);
  for (const bad of [null, NaN, -1, 101, '40', undefined]) assert.equal(sum([sample(T, bad)]), null);
  assert.equal(sum([]), null);
});

test('turns: side by side ones each count, runs of one turn are one, and a run without its numbers makes the sum unknown', () => {
  const two2 = [sample(T - HOUR, 28), sample(T, 40)];
  const run = (turn, t, at = T - 10 * MIN) => ({ turn, at, tokens: t });
  const r = sum(two2, [run('a', tokens), run('b', tokens), run('a', tokens)]);
  assert.equal(r.turns, 2); assert.deepEqual(r.tokens, { input: 300, cached: 2700, output: 30 });
  assert.equal(sum(two2, [run('a', tokens), run('b', null)]).tokens, null);
  assert.equal(sum(two2, [run('a', { input: 1, cached: null, output: 1 })]).tokens, null);
  const none = sum(two2, []);
  assert.equal(none.delta, 12); assert.equal(none.turns, 0, 'somebody else used it: said as it is');
});

test('two accounts and two windows are kept apart; a later look, another process, sees the same', () => {
  start();
  put(one, quota(T - HOUR, 28, 10)); put(two, quota(T - HOUR, 1, 1)); put(one, quota(T, 40, 11)); put(two, quota(T, 3, 1));
  recordTurn(cfg, two, { turn: 'x', tokens, at: T - MIN });
  assert.deepEqual([view(one)['5h'].delta, view(one)['tuần'].delta, view(one)['5h'].turns], [12, 1, 0]);
  assert.deepEqual([view(two)['5h'].delta, view(two)['tuần'].delta, view(two)['5h'].turns], [2, 0, 1]);
  const code = `import { historyView } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, '../src/quota-history.mjs')).href)};
    console.log(JSON.stringify(historyView(${JSON.stringify(cfg)}, ${JSON.stringify(one)}, { windows: [{ name: '5h' }] }, { now: ${T} }).windows['5h']));`;
  const out = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(out.stdout), view(one)['5h'], out.stderr);
});

test('written once for a time; a stretch without change keeps its two ends; no more than the limit, nothing older than 30 days', () => {
  start();
  const kept = () => JSON.parse(readFileSync(join(historyDir(cfg), files().find((f) => f !== 'accounts.json')), 'utf8')).samples;
  put(one, quota(T - HOUR, 28)); put(one, quota(T - HOUR, 28));
  assert.equal(kept().length, 1);
  for (let i = 1; i <= 20; i += 1) put(one, quota(T - HOUR + i * MIN, 28));
  assert.deepEqual(kept().map((s) => s.fetchedAt), [T - HOUR, T - 40 * MIN]);
  assert.deepEqual(Object.keys(kept()[0]).sort(), ['accountId', 'fetchedAt', 'plan', 'provider', 'resetAt', 'usedPercent', 'v', 'windowId']);
  const file = join(historyDir(cfg), files().find((f) => f !== 'accounts.json'));
  const all = JSON.parse(readFileSync(file, 'utf8'));
  all.samples = Array.from({ length: 2500 }, (_, i) => ({ ...all.samples[0], fetchedAt: T - DAY + i * 1000, usedPercent: i % 100 }));
  all.samples.unshift({ ...all.samples[0], fetchedAt: T - 31 * DAY });
  writeFileSync(file, JSON.stringify(all));
  put(one, quota(T, 40));
  assert.equal(kept().length, KEEP_SAMPLES); assert.equal(kept().at(-1).fetchedAt, T);
});

test('nothing that names you or opens an account is in it, and nothing of it is packed for another computer', () => {
  start();
  put(one, quota(T - HOUR, 28)); recordTurn(cfg, one, { turn: 'x', tokens, at: T });
  const text = files().map((f) => readFileSync(join(historyDir(cfg), f), 'utf8')).join('\n');
  assert.ok(text.includes('"usedPercent":28'));
  for (const s of [EMAIL, 'SECRET-TOKEN', 'acc-0', one.home]) assert.ok(!text.includes(s), s);
  assert.ok(!JSON.stringify(planExport(cfg, { native: true })).includes('quota-history'));
});

test('off by default: nothing is written; somebody else signing in, a rename, a removal', () => {
  clearHistory(cfg); delete cfg.quotaHistory;
  assert.equal(put(one, quota(T, 1)), null); assert.equal(recordTurn(cfg, one, { turn: 'x', tokens }), null);
  assert.deepEqual(files(), []);
  start();
  put(one, quota(T - HOUR, 28));
  const was = whoOf(one);
  signIn(one, 'other@example.test');
  assert.equal(recordSample(cfg, one, quota(T, 40), { who: was, now: T }), null, 'asked as one, answered as another: whose is it?');
  put(one, quota(T, 40));
  assert.equal(view(one)['5h'].from, null, 'not joined to who was there before');
  assert.equal(files().length, 2, 'and that history is gone');
  put(one, quota(T + MIN, 41), T + MIN);
  renameProfile(cfg, two.name, 'cx-new', {}); put({ ...two, name: 'cx-new' }, quota(T, 5)); renameProfile(cfg, 'cx-new', two.name, {});
  assert.equal(view(two)['5h'].last, 5);
  addProfile(cfg, { name: 'cx-3', kind: 'codex' }, { log: silent });
  const three = { name: 'cx-3', ...cfg.profiles['cx-3'] }; signIn(three, 'three@example.test', 'acc-3');
  put(three, quota(T, 7));
  assert.equal(files().length, 4);
  removeProfile(cfg, 'cx-3');
  assert.equal(files().length, 3);
  assert.equal(view(one, T + MIN)['5h'].last, 41);
});

test('it cannot be written: said, tried again without asking the provider, and the turn goes on', () => {
  start();
  put(one, quota(T - HOUR, 28));
  const failed = () => historyView(cfg, one, quota(T, 0), { now: T }).failed;
  aloneSync(join(historyDir(cfg), 'lock'), () => {
    assert.equal(put(one, quota(T, 40)), false);
    assert.equal(recordTurn(cfg, one, { turn: 'x', tokens, at: T }), false);
  });
  assert.equal(failed(), true); assert.equal(view(one)['5h'].last, 28, 'what was there is whole');
  assert.equal(retrySample(cfg, one, { now: T }), true);
  assert.equal(failed(), false); assert.equal(view(one)['5h'].last, 40);
  // damaged by a power cut: begins anew. Written by a later ACVX: left alone.
  const file = join(historyDir(cfg), files().find((f) => f !== 'accounts.json'));
  writeFileSync(file, '\0\0\0');
  assert.equal(put(one, quota(T, 40)), true); assert.equal(view(one)['5h'].from, null);
  const later = JSON.stringify({ v: 2, whatever: 1 });
  writeFileSync(file, later);
  assert.equal(put(one, quota(T + MIN, 41), T + MIN), false); assert.equal(readFileSync(file, 'utf8'), later);
});

test('turned off it stays until it is deleted, or nobody wrote to it for 30 days', () => {
  start();
  put(one, quota(T, 40));
  setHistory(cfg, false);
  assert.equal(files().length, 2); assert.deepEqual(historyView(cfg, one, quota(T, 1)).windows, {});
  tidyHistory(cfg, T); assert.equal(files().length, 2);
  tidyHistory(cfg, Date.now() + 31 * DAY); assert.deepEqual(files(), ['accounts.json']);
  setHistory(cfg, true); put(one, quota(T, 40)); clearHistory(cfg);
  assert.deepEqual(files(), []); assert.doesNotThrow(() => clearHistory(cfg));
});

test('nothing older than 30 days stays, whichever of the two goes on, or neither', () => {
  const file = () => join(historyDir(cfg), files().find((f) => f !== 'accounts.json'));
  const kept = () => { const r = JSON.parse(readFileSync(file(), 'utf8')); return [r.samples.map((s) => s.fetchedAt), r.turns.map((x) => x.at)]; };
  const old = T - 31 * DAY;
  start();
  recordTurn(cfg, one, { turn: 'old', tokens, at: old }); put(one, quota(T, 40));
  assert.deepEqual(kept(), [[T], []], 'an old turn, and only the provider answers since');
  start();
  put(one, quota(old, 28), old); recordTurn(cfg, one, { turn: 'new', tokens, at: T });
  assert.deepEqual(kept(), [[], [T]], 'an old sample, and only turns since');
  // nobody writes any more, and the file itself is young
  start();
  put(one, quota(old, 28), old); put(one, quota(T - DAY, 30), old + DAY);
  recordTurn(cfg, one, { turn: 'old', tokens, at: old });
  setHistory(cfg, false);
  tidyHistory(cfg, T - 2 * DAY); assert.deepEqual(kept(), [[old, T - DAY], [old]], 'not before its time');
  tidyHistory(cfg, T); assert.deepEqual(kept(), [[T - DAY], []]);
  // one that cannot be read does not keep the others from it
  writeFileSync(join(historyDir(cfg), '00000000-0000-4000-8000-000000000000.json'), JSON.stringify({ v: 2 }));
  tidyHistory(cfg, T + 30 * DAY);
  assert.deepEqual(files().sort(), ['00000000-0000-4000-8000-000000000000.json', 'accounts.json']);
});

test('somebody else signed in outside ACVX and not asked about yet: never the numbers of the one before', () => {
  start();
  const now = () => historyView(cfg, one, quota(T, 25), { now: T });
  const a = ['a@example.test', 'acc-a'];
  signIn(one, ...a); put(one, quota(T, 25));
  assert.equal(now().windows['5h'].last, 25);
  signIn(one, 'b@example.test', 'acc-b'); assert.deepEqual(now().windows, {}, 'another person');
  signIn(one, a[0], 'acc-b'); assert.deepEqual(now().windows, {}, 'another workspace of the same one');
  writeFileSync(join(one.home, 'auth.json'), '{"tok'); assert.deepEqual(now().windows, {}, 'it cannot be told');
  signIn(one, ...a); assert.equal(now().windows['5h'].last, 25, 'back again before anything was written');
  aloneSync(join(historyDir(cfg), 'lock'), () => { assert.equal(put(one, quota(T, 26)), false); });
  assert.equal(now().failed, true);
  signIn(one, 'b@example.test', 'acc-b'); assert.equal(now().failed, false, 'nor what could not be written of it');
});

test('through the server: a turn between two answers of the provider, not one question more, and nothing chosen by it', async (t) => {
  clearHistory(cfg); cfg = loadConfig(); delete cfg.quotaHistory; saveConfig(cfg);
  let used = 28; let asked = 0;
  const fetchImpl = async (url) => { asked += 1; if (!String(url).includes('wham/usage')) throw new Error('offline');
    return new Response(JSON.stringify({ plan_type: 'plus', rate_limit: { primary_window: { used_percent: used, limit_window_seconds: 18000, reset_at: Math.round(Date.now() / 1000) + 7200 } } })); };
  const app = createAcmServer({ token: 't', ensure: async (_, b) => b, fetchImpl, awake: { want: (x) => x, end() {} },
    runTurn: async () => ({ ok: true, text: 'xong', vendorSessionId: 's1', tokens: { input: 5, cached: 6, output: 7 } }) });
  await new Promise((ok) => { app.server.listen(0, '127.0.0.1', ok); });
  t.after(async () => { await app.stopAll(200); app.server.closeAllConnections(); app.server.close(); });
  const call = async (path, method = 'GET', body) => { const r = await fetch(`http://127.0.0.1:${app.server.address().port}/api/${path}`, { method, headers: { 'content-type': 'application/json', 'x-acm-token': 't' }, body: body && JSON.stringify(body) }); const text = await r.text(); assert.ok(r.ok, text); try { return JSON.parse(text); } catch { return text; } };
  const later = () => { const st = loadState(); for (const p of Object.values(st.profiles)) if (p.quota) p.quota.askedAt -= HOUR; saveState(st); };
  const own = (ov) => ov.profiles.find((p) => p.name === one.name);
  assert.equal(own(await call('overview')).history.on, false);
  await call('quota/refresh', 'POST'); const round = asked; later();
  assert.equal(existsSync(join(historyDir(cfg), 'accounts.json')), false);
  await call('quota-history', 'PUT', { on: true });
  asked = 0; await call('quota/refresh', 'POST'); later();
  assert.equal(asked, round, 'as many questions as without it');
  const chat = createChat(loadConfig(), { cwd: mkdtempSync(join(tmpdir(), 'qh-')), title: 'x' });
  chat.current = one.name; const { saveChat } = await import('../src/chats.mjs'); saveChat(loadConfig(), chat);
  asked = 0;
  await call(`chats/${chat.id}/send`, 'POST', { text: 'làm đi' });
  for (const end = performance.now() + 15_000; app.status().turns && performance.now() < end;) await new Promise((r) => { setTimeout(r, 20); });
  assert.equal(loadChat(loadConfig(), chat.id).current, one.name);
  used = 40; await new Promise((r) => { setTimeout(r, 5); });
  await call('quota/refresh', 'POST');
  const s = own(await call('overview')).history.windows['5h'];
  assert.deepEqual([s.first, s.last, s.delta, s.turns, s.tokens], [28, 40, 12, 1, { input: 5, cached: 6, output: 7 }]);
  // which account takes the next turn: the same with and without what was seen
  const c = loadConfig(); const pick = () => pickProfile(c, loadState(), {})?.name;
  const before = pick(); clearHistory(c); assert.equal(pick(), before);
  await call('quota-history', 'DELETE'); assert.equal(own(await call('overview')).history.windows['5h'], undefined);
});

test('neither the phone page nor Telegram has any of it', () => {
  const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  for (const f of ['web/remote-view.mjs', 'web/api-telegram.mjs', ...readdirSync(new URL('../src/channels/', import.meta.url)).map((x) => `channels/${x}`)]) assert.doesNotMatch(src(f), /quota-history|historyView|usedPercent/, f);
  for (const f of ['mobile.js', 'view.js']) assert.doesNotMatch(readFileSync(new URL(`../remote/public/${f}`, import.meta.url), 'utf8'), /usedPercent|\.history\?\.windows/, f);
});

test('somebody else signed in there: the numbers of the one before go at the next round, not after the gap, and a limit on asking is not theirs', async () => {
  signIn(one, 'a@example.test', 'acc-a');
  const state = { profiles: {} };
  let asked = 0; let status = 200;
  const fetchImpl = async () => { asked += 1; return new Response(JSON.stringify({ plan_type: 'plus', rate_limit: { primary_window: { used_percent: 90, limit_window_seconds: 18000, reset_at: Math.floor(Date.now() / 1000) + 3600 } } }), { status, headers: { 'content-type': 'application/json' } }); };
  const ask = () => refreshQuotas(cfg, state, { names: [one.name], fetchImpl });
  await ask(); await ask();
  const q = () => state.profiles[one.name].quota;
  assert.equal(asked, 1, 'asked a moment ago'); assert.equal(q().windows[0].usedPercent, 90);
  assert.ok(!JSON.stringify(q()).includes('example.test'), 'the mark tells no name');
  signIn(one, 'b@example.test', 'acc-b'); status = 429;
  await ask();
  assert.equal(asked, 2, 'asked at once'); assert.deepEqual(q().windows, [], 'no number of the one before is kept');
  signIn(one, 'c@example.test', 'acc-c'); status = 200;
  await ask();
  assert.equal(asked, 3, 'the wait was the other one’s'); assert.equal(state.profiles[one.name].quotaPause, undefined);
});
