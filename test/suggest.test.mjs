// 1.7.2: a better account for a chat, with reasons. Never switches, never leaves what you allow.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { appendChatTranscript, createChat, loadChat, saveChat } from '../src/chats.mjs';
import { loadConfig } from '../src/config.mjs';
import { pickProfile } from '../src/orchestrator.mjs';
import { initAcm } from '../src/profiles.mjs';
import { setProjectAccounts } from '../src/projects.mjs';
import { accountHistory, suggestAgent } from '../src/suggest.mjs';
import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
initAcm({ log: silent });

const PASS = { by: 'agent', kind: 'test', wide: true, exit: 0, counts: { passed: 3, failed: 0 } };
const FAIL = { ...PASS, exit: 1, counts: { passed: 1, failed: 2 } };

function setup({ profiles = { a: 'claude', b: 'codex' }, pool = {} } = {}) {
  const cfg = structuredClone(loadConfig());
  cfg.hub = join(root, randomUUID());
  mkdirSync(join(cfg.hub, 'chats'), { recursive: true });
  cfg.profiles = Object.fromEntries(Object.entries(profiles).map(([n, provider], i) => [n, { provider, home: join(root, n), enabled: true, priority: i }]));
  cfg.pool = { ...cfg.pool, order: [], ...pool };
  const cwd = join(cfg.hub, 'repo');
  mkdirSync(cwd);
  const state = { profiles: {} };
  const quota = (name, usedPercent) => { state.profiles[name] = { quota: { windows: [{ name: '5h', usedPercent, resetsAt: Date.now() + 3_600_000 }] } }; };
  /** `list`: one change per item: { ok, undone, cost, days, concurrent }. */
  const did = (name, list, where = cwd) => {
    const chat = createChat(cfg, { cwd: where, profile: null });
    const cps = list.map((x, i) => {
      appendChatTranscript(cfg, chat.id, [{ role: 'user', text: 'x' }, { role: 'assistant', text: 'y', profile: name, provider: profiles[name], ...(x.cost ? { cost: x.cost } : {}) }]);
      return { id: String(i), idx: i * 2 + 1, at: new Date(Date.now() - (x.days ?? 0) * 86_400_000).toISOString(), files: 1,
        ...(x.ok === undefined ? {} : { checks: [x.ok ? PASS : FAIL] }), ...(x.undone ? { undone: { at: 'x' } } : {}), concurrent: Boolean(x.concurrent) };
    });
    saveChat(cfg, { ...loadChat(cfg, chat.id), checkpoints: cps });
  };
  const chat = (more = {}) => ({ id: randomUUID(), cwd, current: null, pinned: false, overrides: {}, ...more });
  return { cfg, state, cwd, quota, did, chat, ask: (c = chat()) => suggestAgent(cfg, state, c) };
}
const times = (n, x) => Array.from({ length: n }, () => ({ ...x }));

test('nothing to say without a reason, and too few results are no reason', () => {
  const s = setup();
  assert.equal(s.ask(), null);
  s.did('a', times(7, { ok: false })); s.did('b', times(20, { ok: true }));
  assert.equal(s.ask(), null, 'seven results of the next account are not enough');
  s.did('a', [{ ok: false }]);
  assert.deepEqual(s.ask(), { name: 'b', provider: 'codex', instead: 'a', handoff: false,
    reasons: [{ code: 'history', good: 20, judged: 20, nextGood: 0, nextJudged: 8 }] });
});

test('a difference that chance explains is not one', () => {
  const s = setup();
  s.did('a', [...times(6, { ok: true }), ...times(2, { ok: false })]); s.did('b', times(8, { ok: true }));
  assert.equal(s.ask(), null);
});

test('untested changes are not counted as good, undone ones count against, shared folders and old ones not at all', () => {
  const s = setup();
  s.did('a', [{}, {}, { ok: true, undone: true }, { undone: true }, { ok: true }, { ok: true, concurrent: true }, { ok: true, days: 90 }]);
  s.did('a', times(3, { ok: true }), join(root, 'elsewhere'));
  assert.deepEqual(accountHistory(s.cfg, s.cwd).get('a'), { judged: 3, good: 1, priced: 0, cost: 0 });
});

test('undoing a change later is seen: the counts kept in memory follow the files', () => {
  const s = setup();
  s.did('a', times(2, { ok: true }));
  assert.equal(accountHistory(s.cfg, s.cwd).get('a').good, 2);
  s.did('a', times(1, { undone: true }));
  assert.deepEqual([accountHistory(s.cfg, s.cwd).get('a').good, accountHistory(s.cfg, s.cwd).get('a').judged], [2, 3]);
});

test('quota and cost: only when clearly different and known for both', () => {
  const s = setup();
  s.quota('a', 85);
  assert.equal(s.ask(), null, 'the other one is not known');
  s.quota('b', 60); assert.equal(s.ask(), null);
  s.quota('b', 20); assert.deepEqual(s.ask().reasons, [{ code: 'quota', used: 20, nextUsed: 85 }]);
  const c = setup();
  c.did('a', times(8, { cost: 1 })); c.did('b', times(8, {}));
  assert.equal(c.ask(), null, 'Codex reports no price');
  c.did('b', times(8, { cost: 0.5 }));
  assert.deepEqual(c.ask().reasons, [{ code: 'cost', cost: 0.5, nextCost: 1 }]);
  c.quota('b', 90);
  assert.equal(c.ask(), null, 'cheap but nearly used up');
});

test('cheaper or emptier never beats clearly worse results', () => {
  const s = setup();
  s.did('a', times(10, { ok: true, cost: 1 })); s.did('b', times(10, { ok: false, cost: 0.1 }));
  s.quota('a', 90); s.quota('b', 5);
  assert.equal(s.ask(), null);
});

test('what the chat is set to: its browser, and asking first', () => {
  const s = setup({ profiles: { a: 'agy', b: 'claude', c: 'gemini' } });
  assert.deepEqual(s.ask(s.chat({ browser: 'chrome' })).reasons, [{ code: 'can', what: ['browser'] }]);
  const both = s.ask(s.chat({ browser: 'chrome', overrides: { permission: 'ask' } }));
  assert.deepEqual([both.name, both.reasons], ['b', [{ code: 'can', what: ['browser', 'ask'] }]]);
  const t = setup({ profiles: { a: 'claude', b: 'agy' } });
  t.quota('a', 95); t.quota('b', 0);
  assert.equal(t.ask(t.chat({ browser: 'chrome' })), null, 'the other cannot use the browser');
  assert.equal(t.ask().name, 'b');
});

test('your own choice stands, and only accounts this chat may use are named', () => {
  const s = setup({ profiles: { a: 'claude', b: 'codex', c: 'claude' } });
  s.quota('a', 90); s.quota('b', 0); s.quota('c', 40);
  assert.equal(s.ask(s.chat({ current: 'a', pinned: true })), null);
  assert.deepEqual([s.ask(s.chat({ current: 'a' })).name, s.ask(s.chat({ current: 'a' })).handoff], ['b', true]);
  s.cfg.pool.crossProvider = false;
  assert.deepEqual([s.ask(s.chat({ current: 'a' })).name, s.ask(s.chat({ current: 'a' })).handoff], ['c', false]);
  s.cfg.pool.crossProvider = true;
  setProjectAccounts(s.cfg, s.cwd, { use: ['a', 'c'], only: true });
  assert.equal(s.ask(s.chat({ current: 'a' })).name, 'c');
  s.state.profiles.c.needsLogin = true;
  assert.equal(s.ask(s.chat({ current: 'a' })), null);
  s.state.profiles.c.needsLogin = false; s.cfg.profiles.c.enabled = false;
  assert.equal(s.ask(s.chat({ current: 'a' })), null);
});

test('asking changes nothing: the same account still runs next', () => {
  const s = setup();
  s.quota('a', 90); s.quota('b', 0);
  const chat = s.chat({ current: 'a' });
  const before = JSON.stringify([chat, s.state, s.cfg]);
  assert.equal(s.ask(chat).name, 'b');
  assert.equal(JSON.stringify([chat, s.state, s.cfg]), before);
  assert.equal(pickProfile(s.cfg, s.state, chat).name, 'a');
});
