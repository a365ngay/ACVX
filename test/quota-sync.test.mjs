import assert from 'node:assert/strict';
import { test } from 'node:test';

import { refreshQuotas } from '../src/orchestrator.mjs';
import { initAcm } from '../src/profiles.mjs';

import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
const cfg = initAcm({ log: silent });
import { poolProfiles } from '../src/orchestrator.mjs';
const claudeName = poolProfiles(cfg).find((p) => p.provider === 'claude').name;

const ok = () => new Response(JSON.stringify({ five_hour: { utilization: 12, resets_at: '2026-12-11T15:00:00Z' } }), { status: 200 });
const limited = () => new Response('{"error":{"type":"rate_limit_error"}}', { status: 429 });

test('quota: at most one request per account per interval; 429 pauses and keeps the last numbers', async () => {
  let calls = 0;
  const state = { profiles: {} };
  const t0 = Date.now();
  await refreshQuotas(cfg, state, { names: [claudeName], fetchImpl: async () => { calls++; return ok(); }, now: t0 });
  assert.equal(calls, 1);
  assert.equal(state.profiles[claudeName].quota.windows[0].usedPercent, 12);

  await refreshQuotas(cfg, state, { names: [claudeName], fetchImpl: async () => { calls++; return ok(); }, now: t0 + 60_000 });
  assert.equal(calls, 1, 'Claude is asked every 5 minutes, not every minute');

  await refreshQuotas(cfg, state, { names: [claudeName], fetchImpl: async () => { calls++; return limited(); }, now: Date.now() + 5 * 60_000 });
  const ps = state.profiles[claudeName];
  assert.equal(calls, 2);
  assert.equal(ps.quota.windows[0].usedPercent, 12, 'last numbers kept');
  assert.ok(ps.quota.stale);
  assert.match(ps.quota.note, /giới hạn/);
  assert.doesNotMatch(ps.quota.note, /rate_limit_error/);
  assert.ok(ps.quotaPause.until > Date.now() + 4 * 60_000);

  await refreshQuotas(cfg, state, { names: [claudeName], fetchImpl: async () => { calls++; return ok(); }, now: Date.now() + 2 * 60_000, force: true });
  assert.equal(calls, 2, 'paused account is not asked, even from the button');
});
