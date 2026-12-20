/*
 * What is known of each account (spent until when, quota, signed out) is one file that chats, teams and the quota
 * watcher write. A turn takes minutes: what others wrote meanwhile must be seen, and still be there when it ends.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createChat, loadChat } from '../src/chats.mjs';
import { loadState, profileState, saveState } from '../src/config.mjs';
import { addProfile, initAcm } from '../src/profiles.mjs';
import { sendMessage } from '../src/orchestrator.mjs';
import { budgetNote, teamBudget } from '../src/team-budget.mjs';
import { normalizeTeam, runTeam } from '../src/team.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root, env } = makeSandbox();
const cfg = initAcm({ log: silent });
addProfile(cfg, { name: 'claude-2', kind: 'claude' }, { log: silent });
addProfile(cfg, { name: 'claude-3', kind: 'claude' }, { log: silent });
const others = (change) => { const st = loadState(env); change((name) => profileState(st, name)); saveState(st, env); };
const quota = (usedPercent) => ({ windows: [{ key: 'w', label: '5 giờ', usedPercent, resetsAt: Date.now() + 3_600_000 }], fetchedAt: Date.now(), askedAt: Date.now(), error: null });
const ok = { ok: true, text: 'xong', vendorSessionId: 'v' };

test('a turn that ends leaves what was written while it ran', async () => {
  const until = Date.now() + 3_600_000;
  others((of) => { of('claude-3').cooldownUntil = until; });
  const chat = createChat(cfg, { cwd: root });
  let used;
  const r = await sendMessage(cfg, chat, 'làm đi', { runTurn: async ({ profile }) => {
    used = profile.name;
    others((of) => { of('claude-2').cooldownUntil = until; of('claude-2').cooldownReason = 'chat khác dùng hết'; of('claude-3').cooldownUntil = 0; of(used).quota = quota(42); });
    return ok;
  } });
  assert.ok(r.ok);
  const { profiles } = loadState(env);
  assert.equal(profiles['claude-2'].cooldownUntil, until, 'spent, as another chat found out');
  assert.equal(profiles['claude-3'].cooldownUntil, 0, 'your Reset');
  assert.equal(profiles[used].quota?.windows[0].usedPercent, 42);
  assert.ok(profiles[used].lastUsedAt, 'and its own part is written');
});

test('an account found spent by another chat meanwhile is not the one gone on with', async () => {
  others((of) => { for (const n of Object.keys(cfg.profiles)) Object.assign(of(n), { cooldownUntil: 0, quota: null }); });
  const tried = [];
  const chat = createChat(cfg, { cwd: root });
  const names = Object.entries(cfg.profiles).filter(([, p]) => p.provider === 'claude').map(([n]) => n);
  await sendMessage(cfg, chat, 'làm đi', { runTurn: async ({ profile }) => {
    tried.push(profile.name);
    if (tried.length > 1) return ok;
    const next = names.filter((n) => n !== profile.name)[0];
    others((of) => { of(next).cooldownUntil = Date.now() + 3_600_000; });
    tried.spent = next;
    return { ok: false, text: '', error: { kind: 'quota', message: 'hết', resetAt: Date.now() + 1000 } };
  } });
  assert.equal(tried.length, 2);
  assert.notEqual(tried[1], tried.spent);
  assert.ok(loadState(env).profiles[tried[0]].cooldownUntil > Date.now() - 1000, 'what this chat found out is written too');
});

test('a team goes by the quota of now, not of when it began', async () => {
  others((of) => { for (const n of Object.keys(cfg.profiles)) Object.assign(of(n), { cooldownUntil: 0, quota: quota(5) }); });
  const chat = createChat(cfg, { cwd: 'D:\\work\\x' });
  chat.team = normalizeTeam({ enabled: true, parallel: 3, maxTasks: 6, probe: false }, cfg);
  let active = 0; const at = []; const warns = [];
  await runTeam(cfg, loadChat(cfg, chat.id).team ? loadChat(cfg, chat.id) : chat, 'Làm nhiều việc', { env, ui: { warn: (w) => warns.push(w) }, runTurn: async ({ prompt }) => {
    const json = (o) => ({ ...ok, text: `\`\`\`json\n${JSON.stringify(o)}\n\`\`\`` });
    if (prompt.includes('agent LẬP KẾ HOẠCH')) return json({ summary: 's', tasks: Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, title: `T${i}`, role: 'coder', detail: 'x' })) });
    if (prompt.includes('agent REVIEW')) return json({ ok: true, summary: 'Ổn' });
    active += 1; at.push(active);
    if (at.length === 3) others((of) => { for (const n of Object.keys(cfg.profiles)) of(n).quota = quota(90); });
    await new Promise((r) => setTimeout(r, 20));
    active -= 1;
    return ok;
  } });
  assert.equal(at.length, 6);
  assert.equal(Math.max(...at.slice(0, 3)), 3);
  assert.deepEqual(at.slice(3), [1, 1, 1], 'one at a time once every account is nearly spent');
  assert.match(warns.join(), /Quota gần hết/);
});

test('numbers that could not be asked again are old: they hold back as before, but do not say there is plenty', () => {
  const team = { parallel: 3, probe: true, maxTasks: 6 };
  const at = (q) => teamBudget(team, [{ name: 'a' }], { profiles: { a: { quota: q } } });
  assert.equal(at(quota(10)).unknown, false);
  assert.equal(at({ ...quota(10), stale: true }).unknown, true);
  assert.equal(at({ ...quota(10), fetchedAt: Date.now() - 2 * 3_600_000 }).unknown, true);
  assert.match(budgetNote(at({ ...quota(10), stale: true }), team), /Chưa biết các tài khoản còn bao nhiêu quota/);
  assert.deepEqual([at({ ...quota(90), stale: true }).parallel, at({ ...quota(90), stale: true }).probe], [1, false], 'use only grows until it resets');
});
