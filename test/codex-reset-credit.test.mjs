import test from 'node:test';
import assert from 'node:assert/strict';
import { consumeCodexResetCredit } from '../src/codex-server.mjs';

const cfg = { providers: { codex: {} } };
const profile = { name: 'cx', provider: 'codex', home: '/tmp/acm-test-cx' };

function fakeLaunch(answer) {
  const calls = [];
  const proc = {
    closed: false,
    child: { stdin: { end() {} }, pid: null, exitCode: 0, signalCode: null },
    send(msg) { calls.push(['send', msg.method]); },
    async call(method, params) {
      calls.push([method, params]);
      if (method === 'initialize') return {};
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  return { calls, proc, launchImpl: (bin) => { calls.push(['launch', bin]); return proc; } };
}

test('spends a pass with the given idempotency key and returns the outcome', async () => {
  const f = fakeLaunch({ outcome: 'reset' });
  const out = await consumeCodexResetCredit(cfg, profile, { idempotencyKey: 'k-12345678', launchImpl: f.launchImpl });
  assert.equal(out, 'reset');
  assert.deepEqual(f.calls.map((c) => c[0]), ['launch', 'initialize', 'send', 'account/rateLimitResetCredit/consume']);
  assert.deepEqual(f.calls[3][1], { idempotencyKey: 'k-12345678' });
  assert.equal(f.proc.closed, true, 'the app-server is closed afterwards');
});

test('passes every documented outcome through and rejects unknown answers', async () => {
  for (const outcome of ['nothingToReset', 'noCredit', 'alreadyRedeemed']) {
    const f = fakeLaunch({ outcome });
    assert.equal(await consumeCodexResetCredit(cfg, profile, { idempotencyKey: 'k-12345678', launchImpl: f.launchImpl }), outcome);
  }
  const bad = fakeLaunch({ outcome: 'weird' });
  await assert.rejects(consumeCodexResetCredit(cfg, profile, { idempotencyKey: 'k-12345678', launchImpl: bad.launchImpl }), /kết quả lạ/);
  assert.equal(bad.proc.closed, true);
});

test('closes the app-server when Codex reports an error, and needs a key', async () => {
  const f = fakeLaunch(new Error('Method not found'));
  await assert.rejects(consumeCodexResetCredit(cfg, profile, { idempotencyKey: 'k-12345678', launchImpl: f.launchImpl }), /Method not found/);
  assert.equal(f.proc.closed, true);
  await assert.rejects(consumeCodexResetCredit(cfg, profile, {}), /idempotencyKey/);
});
