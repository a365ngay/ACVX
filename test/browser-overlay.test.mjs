import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';

import { PAGE_SCRIPT, createPageOverlay } from '../src/browser-overlay.mjs';

const fakeSend = () => {
  const calls = [];
  const send = async (method, params) => { calls.push({ method, params }); return method === 'Page.addScriptToEvaluateOnNewDocument' ? { identifier: '7' } : {}; };
  return { calls, send };
};

test('overlay: the page script is valid JavaScript and stays out of frames and the a11y tree', () => {
  assert.doesNotThrow(() => new Function(PAGE_SCRIPT));
  assert.match(PAGE_SCRIPT, /window\.top !== window/);
  assert.match(PAGE_SCRIPT, /aria-hidden/);
  assert.match(PAGE_SCRIPT, /pointer-events:none/);
});

test('overlay: pointer glides before a move, click shows a ripple, screenshots hide it, end removes it', async () => {
  const { calls, send } = fakeSend();
  const ov = createPageOverlay(send, { env: {} });
  await ov.before('Runtime.callFunctionOn', {});
  assert.equal(calls.length, 0, 'nothing drawn until the agent acts');
  await ov.before('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 100, y: 50 });
  assert.equal(calls[0].method, 'Page.addScriptToEvaluateOnNewDocument', 'drawn again on each new page');
  assert.match(calls[1].params.expression, /\.move\(null,null,100,50,\d+,"đang di chuột"\)/);
  assert.equal(calls[1].params.awaitPromise, true);
  await ov.before('Input.dispatchMouseEvent', { type: 'mousePressed', x: 100, y: 50, button: 'left', clickCount: 1 });
  assert.match(calls.at(-1).params.expression, /\.press\(100,50,"đang bấm"\)/);
  await ov.before('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 300, y: 200 });
  assert.match(calls.at(-1).params.expression, /\.move\(100,50,300,200,/);
  await ov.before('Page.captureScreenshot', {});
  assert.match(calls.at(-1).params.expression, /\.hide\(\)/);
  ov.after('Page.captureScreenshot');
  await new Promise((r) => setTimeout(r, 10));
  assert.match(calls.at(-1).params.expression, /\.show\(\)/);
  await ov.before('Page.navigate', { url: 'https://example.com/a' });
  assert.match(calls.at(-1).params.expression, /đang mở example\.com/);
  assert.equal(calls.filter((c) => c.method === 'Page.addScriptToEvaluateOnNewDocument').length, 1);
  await ov.end();
  assert.ok(calls.some((c) => c.method === 'Page.removeScriptToEvaluateOnNewDocument' && c.params.identifier === '7'));
  assert.match(calls.find((c) => /remove\(\)/.test(c.params?.expression ?? '')).params.expression, /__acmOverlay/);
});

test('overlay: a stuck page does not hold the agent back; ACM_BROWSER_OVERLAY=off draws nothing', async (t) => {
  const alive = setInterval(() => {}, 1000); // the overlay's own timers never keep a process running
  t.after(() => clearInterval(alive));
  const ov = createPageOverlay(() => new Promise(() => {}), { env: {} });
  const t0 = Date.now();
  await ov.before('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
  assert.ok(Date.now() - t0 < 3500, 'bounded wait');
  const { calls, send } = fakeSend();
  const off = createPageOverlay(send, { env: { ACM_BROWSER_OVERLAY: 'off' } });
  await off.before('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
  await off.end();
  assert.equal(calls.length, 0);
});

test('relay: the overlay step goes before the agent\'s click and is taken off before its sessions are let go', async () => {
  const { acceptWebSocket } = await import('../src/ws-server.mjs');
  const { createRelay } = await import('../src/cdp-relay.mjs');
  const { disconnect } = await import('../src/cdp.mjs');
  const order = [];
  const fake = createServer();
  fake.on('upgrade', (req, socket) => {
    const ws = acceptWebSocket(req, socket);
    ws.onMessage((t) => {
      const m = JSON.parse(t);
      order.push(`${m.sessionId ?? '-'} ${m.method}`);
      ws.send(JSON.stringify({ id: m.id, ...(m.sessionId ? { sessionId: m.sessionId } : {}), result: m.method === 'Page.addScriptToEvaluateOnNewDocument' ? { identifier: '9' } : {} }));
      if (m.method === 'Target.setAutoAttach' && m.params.autoAttach) {
        ws.send(JSON.stringify({ method: 'Target.attachedToTarget', params: { sessionId: 'S1', targetInfo: { targetId: 'T1', type: 'page' }, waitingForDebugger: false } }));
      }
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const pt = { ws: `ws://127.0.0.1:${fake.address().port}/devtools/browser/y` };
  const relay = createRelay();
  const acm = createServer();
  acm.on('upgrade', (req, socket) => relay.handle(req, socket, req.url.split('/').pop()));
  await new Promise((r) => acm.listen(0, '127.0.0.1', r));
  const token = relay.open(pt);
  const client = new WebSocket(`ws://127.0.0.1:${acm.address().port}/cdp/${token}`);
  const got = [];
  client.addEventListener('message', (e) => got.push(JSON.parse(e.data)));
  await new Promise((r) => client.addEventListener('open', r));
  const until = async (f) => { for (let i = 0; i < 150 && !f(); i += 1) await new Promise((r) => setTimeout(r, 20)); };
  client.send(JSON.stringify({ id: 1, method: 'Target.setAutoAttach', params: { autoAttach: true, waitForDebuggerOnStart: false, flatten: true } }));
  await until(() => got.some((m) => m.method === 'Target.attachedToTarget'));
  client.send(JSON.stringify({ id: 2, sessionId: 'S1', method: 'Input.dispatchMouseEvent', params: { type: 'mouseMoved', x: 10, y: 20 } }));
  client.send(JSON.stringify({ id: 3, sessionId: 'S1', method: 'DOM.getDocument', params: {} }));
  await until(() => got.some((m) => m.id === 3));
  const s1 = order.filter((o) => o.startsWith('S1 '));
  assert.deepEqual(s1, ['S1 Page.addScriptToEvaluateOnNewDocument', 'S1 Runtime.evaluate', 'S1 Input.dispatchMouseEvent', 'S1 DOM.getDocument'], 'overlay first, then the agent\'s commands in order');
  assert.equal(got.find((m) => m.id === 2)?.sessionId, 'S1');
  client.close();
  await until(() => order.some((o) => o.endsWith('Target.detachFromTarget')));
  const removeAt = order.indexOf('S1 Page.removeScriptToEvaluateOnNewDocument');
  assert.ok(removeAt > 0 && removeAt < order.findIndex((o) => o.endsWith('Target.detachFromTarget')), 'overlay removed before detaching');
  relay.revoke(token);
  disconnect(pt);
  acm.close(); fake.close();
});
