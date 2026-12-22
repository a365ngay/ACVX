import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createExtHub } from '../src/ext-hub.mjs';
const id = 'a'.repeat(36);
function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const cfg = { extension: { key: 'test' } };
  const h = createExtHub({ cfg: () => cfg, saveCfg() {} });
  function connect() {
    const s = new EventEmitter(),
      calls = [];
    s.setNoDelay = () => {};
    s.destroy = () => {};
    s.write = (x) => {
      if (Buffer.isBuffer(x) && x[0] === 129) {
        const m = JSON.parse(x.subarray(x[1] === 126 ? 4 : 2));
        if (m.type === 'call') calls.push(m.id);
      }
    };
    h.handle({ headers: { upgrade: 'websocket', 'sec-websocket-key': 'test' } }, s);
    const emit = (m) => {
      let b = Buffer.from(JSON.stringify(m));
      assert.ok(b.length < 126);
      s.emit('data', Buffer.concat([Buffer.from([129, b.length]), b]));
    };
    emit({ type: 'hello', id, key: 'test' });
    return { calls, emit, reply: (i, result) => emit({ type: 'reply', id: i, result }) };
  }
  return { h, connect, ...connect(), tick: (n) => t.mock.timers.tick(n) };
}
test('retry tabs once and keep deadline', async (t) => {
  const { h, tick, calls, reply } = setup(t);
  const p = h.call(id, 'tabs');
  tick(5001);
  reply(calls.at(-1), 'ok');
  assert.equal(await p, 'ok');
  assert.equal(calls.length, 2);
  const q = assert.rejects(h.call(id, 'tabs'), /thời gian/);
  tick(20000);
  await q;
  assert.equal(calls.length, 4);
});
test('old reply cannot complete new request', async (t) => {
  const { h, connect, calls } = setup(t);
  const p = assert.rejects(h.call(id, 'cdp'), /ngắt/);
  const n = connect();
  await p;
  const q = h.call(id, 'tabs');
  n.reply(calls[0], 'wrong');
  n.reply(n.calls[0], 'right');
  assert.equal(await q, 'right');
});
test('silent socket goes offline; new connection works', async (t) => {
  const { h, tick, connect } = setup(t);
  tick(50001);
  assert.equal(h.connected(id), false);
  const n = connect();
  const p = h.call(id, 'tabs');
  n.reply(n.calls[0], []);
  assert.deepEqual(await p, []);
});
test('heartbeat keeps connection; no replay of CDP', async (t) => {
  const { h, tick, emit, calls } = setup(t);
  const p = assert.rejects(h.call(id, 'cdp', { method: 'Runtime.callFunctionOn' }, 60000), /thời gian/);
  for (let i = 0; i < 3; i++) {
    tick(20000);
    emit({ type: 'ping' });
  }
  await p;
  assert.ok(h.connected(id));
  assert.equal(calls.length, 1);
});
test('fast tabs not repeated', async (t) => {
  const { h, tick, calls, reply } = setup(t);
  const p = h.call(id, 'tabs');
  reply(calls[0], []);
  await p;
  tick(10000);
  assert.equal(calls.length, 1);
});

test('late first tabs response wins and second cannot affect next command', async (t) => {
  const { h, tick, calls, reply } = setup(t);
  const a = h.call(id, 'tabs');
  tick(5000);
  const second = calls[1];
  reply(calls[0], ['a']);
  assert.deepEqual(await a, ['a']);
  const p = h.call(id, 'cdp', { method: 'Input.dispatchMouseEvent' });
  reply(second, 'old');
  reply(calls.at(-1), 'current');
  assert.equal(await p, 'current');
});
test('close cancels pending retry without crossing sessions', async (t) => {
  const { h, tick, calls, connect } = setup(t);
  const q = assert.rejects(h.call(id, 'tabs'), /ngắt/);
  const n = connect();
  tick(6000);
  await q;
  assert.equal(calls.length, 1);
  assert.equal(n.calls.length, 0);
});
test('idle heartbeat renews, then expires', (t) => {
  const { h, tick, emit } = setup(t);
  tick(19000);
  emit({ type: 'ping' });
  tick(32000);
  assert.ok(h.connected(id));
  tick(18001);
  assert.equal(h.connected(id), false);
});
