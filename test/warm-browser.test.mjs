/*
 * A chat with a browser keeps its Claude process between messages, as other chats do, and that
 * process reaches the browser during a turn of its chat only.
 */
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { disconnect } from '../src/cdp.mjs';
import { createRelay } from '../src/cdp-relay.mjs';
import { saveConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { closeWarmClaude, warmClaudeInfo } from '../src/runners.mjs';
import { acceptWebSocket } from '../src/ws-server.mjs';
import { createAcmServer } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const root = makeSandbox().root;
const cfg = initAcm({ log: silent });
const until = async (f, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end;) { const v = await f(); if (v) return v; await new Promise((ok) => setTimeout(ok, 20)); } return assert.fail(`timeout: ${f}`); };

/** A browser: says where its DevTools are, answers every command, remembers what it was asked. */
function fakeBrowser() {
  const asked = [];
  const srv = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(req.url === '/json/version' ? { Browser: 'Fake/1', webSocketDebuggerUrl: `ws://127.0.0.1:${srv.address().port}/devtools/browser/one` } : []));
  });
  srv.on('upgrade', (req, socket) => {
    const ws = acceptWebSocket(req, socket);
    ws.onMessage((t) => { const m = JSON.parse(t); asked.push(m.method); ws.send(JSON.stringify({ id: m.id, result: { echo: m.method } })); });
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ srv, asked, port: srv.address().port, pt: { ws: `ws://127.0.0.1:${srv.address().port}/devtools/browser/one` } })));
}

/** Try a relay address: does a command get through? */
async function reach(url) {
  const ws = new WebSocket(url);
  return new Promise((ok) => {
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Browser.getVersion' }));
    ws.onmessage = () => { ok(true); ws.close(); };
    ws.onerror = () => ok(false);
    ws.onclose = () => ok(false);
  });
}

/* claude with a browser tool: uses the browser in each turn, keeps the connection open, and tries
 * again by itself once the turn is over. */
const log = join(root, 'claude.log');
const script = join(root, 'fake-claude.mjs');
writeFileSync(script, `#!/usr/bin/env node
import { appendFileSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const args = process.argv.slice(2);
const id = args[Math.max(args.indexOf('--resume'), args.indexOf('--session-id')) + 1];
const servers = JSON.parse(readFileSync(args[args.indexOf('--mcp-config') + 1], 'utf8')).mcpServers;
const url = servers.acm_browser?.args.find((a) => a.startsWith('--wsEndpoint='))?.slice(13);
const note = (o) => appendFileSync(${JSON.stringify(log)}, JSON.stringify({ pid: process.pid, url, ...o }) + '\\n');
const open = () => new Promise((ok) => { const ws = new WebSocket(url); ws.onmessage = () => ok(ws); ws.onerror = ws.onclose = () => ok(null); ws.onopen = () => ws.send('{"id":1,"method":"Browser.getVersion"}'); });
let held = null;
for await (const line of createInterface({ input: process.stdin })) {
  const m = JSON.parse(line);
  if (m.type !== 'user') continue;
  out({ type: 'user', isReplay: true, message: m.message });
  if (url && held?.readyState !== 1) held = await open();
  const text = url ? (held ? 'browser ok' : 'browser refused') : 'no browser';
  note({ turn: text });
  if (m.message.content[0].text.includes('HOLD-TURN')) await new Promise((ok) => setTimeout(ok, 1500));
  out({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
  out({ type: 'result', subtype: 'success', is_error: false, result: text, session_id: id });
  // the turn ends a moment after the result (the folder's snapshot): keep trying till it is shut out
  if (url) (async () => {
    let idle;
    for (let i = 0; i < 80 && (!idle || idle.held || idle.again); i += 1) {
      await new Promise((ok) => setTimeout(ok, 100));
      const ws = await open();
      idle = { held: held?.readyState === 1, again: Boolean(ws) };
      ws?.close();
    }
    note({ idle });
  })();
}
`);
let bin = script;
if (process.platform === 'win32') { bin = join(root, 'claude.cmd'); writeFileSync(bin, '@ECHO off\r\n"%dp0%\\fake-claude.mjs" %*\r\n'); }
else chmodSync(script, 0o755);

let browser; let other; let base;
const { server, token } = createAcmServer({ token: 'test-token', spawnLogin: () => {}, ensure: async (_, b) => b });
before(async () => {
  [browser, other] = await Promise.all([fakeBrowser(), fakeBrowser()]);
  Object.assign(cfg.providers.claude, { bin, keepWarm: { max: 3, idleMinutes: 5 } });
  cfg.browsers = { one: { name: 'One', kind: 'chrome', port: browser.port }, two: { name: 'Two', kind: 'chrome', port: other.port } };
  saveConfig(cfg);
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  closeWarmClaude();
  for (const b of [browser, other]) { disconnect(b.pt); b.srv.closeAllConnections(); b.srv.close(); }
  server.closeAllConnections(); server.close();
});
const call = (method, path, body) => fetch(base + path, { method, headers: { 'x-acm-token': token, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
const newChat = async (name) => {
  const { id } = await (await call('POST', '/api/chats', { cwd: mkdtempSync(join(root, 'project-')) })).json();
  assert.ok((await call('PATCH', `/api/chats/${id}`, { browser: name, profile: 'claude-main' })).ok);
  return id;
};
const say = async (id, text) => {
  const from = entries().length;
  const out = await (await call('POST', `/api/chats/${id}/send`, { text })).text();
  return entries().slice(from).find((e) => e.turn) ?? assert.fail(out.slice(-600));
};
const entries = () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const idleOf = (pid, n) => until(() => entries().filter((e) => e.pid === pid && e.idle)[n]?.idle);

test('the next message of a chat with a browser goes to the same process, which is shut out in between', { timeout: 40_000 }, async () => {
  const id = await newChat('one');
  const a = await say(id, 'một');
  assert.equal(a.turn, 'browser ok');
  assert.deepEqual(await idleOf(a.pid, 0), { held: false, again: false }, 'between turns: cut off, and refused');
  assert.equal(await reach(a.url), false, 'the address is worth nothing to anyone else either');

  const b = await say(id, 'hai');
  assert.equal(b.pid, a.pid, 'warm');
  assert.equal(b.turn, 'browser ok', 'and it has the browser again');
  assert.deepEqual(await idleOf(a.pid, 1), { held: false, again: false });

  // another chat with the same browser: an address of its own
  const c = await say(await newChat('one'), 'khác');
  assert.notEqual(c.url, a.url);
  assert.notEqual(c.pid, a.pid);

  await idleOf(c.pid, 0);
  // while one chat works, the other chat's process is still shut out
  const working = say(id, 'HOLD-TURN');
  await until(() => entries().filter((e) => e.pid === a.pid && e.turn).length === 3);
  assert.equal(await reach(c.url), false);
  await working;
});

test('another browser, no browser, or a process that ended: the old address never works again', { timeout: 40_000 }, async () => {
  const id = await newChat('one');
  const a = await say(id, 'một');
  await call('PATCH', `/api/chats/${id}`, { browser: 'one' });
  assert.equal((await say(id, 'vẫn vậy')).pid, a.pid, 'the same browser picked again changes nothing');

  await call('PATCH', `/api/chats/${id}`, { browser: 'two' });
  const b = await say(id, 'hai');
  assert.notEqual(b.url, a.url);
  assert.notEqual(b.pid, a.pid);

  // changed and changed back between two messages
  await call('PATCH', `/api/chats/${id}`, { browser: 'one' });
  await call('PATCH', `/api/chats/${id}`, { browser: 'two' });
  const c = await say(id, 'ba');
  assert.notEqual(c.url, b.url);

  closeWarmClaude();
  assert.deepEqual(warmClaudeInfo(), []);
  const d = await say(id, 'bốn');
  assert.notEqual(d.url, c.url, 'its process was closed');

  // during a later turn of the same chat none of the old ones work
  const working = say(id, 'HOLD-TURN');
  await until(() => entries().filter((e) => e.pid === d.pid && e.turn).length === 2);
  assert.deepEqual(await Promise.all([a, b, c].map((e) => reach(e.url))), [false, false, false]);
  assert.equal(await reach(d.url), true);
  await working;

  await call('PATCH', `/api/chats/${id}`, { browser: null });
  assert.equal((await say(id, 'năm')).turn, 'no browser');
});

test('relay: what a turn leaves behind is cleaned up without touching the turn after it', async () => {
  const asked = [];
  const fake = createServer();
  fake.on('upgrade', (req, socket) => {
    const ws = acceptWebSocket(req, socket);
    ws.onMessage((t) => {
      const m = JSON.parse(t);
      asked.push(m);
      const slow = /remove\(\)$/.test(m.params?.expression ?? ''); // taking the drawing off the page
      setTimeout(() => ws.send(JSON.stringify({ id: m.id, sessionId: m.sessionId, result: {} })), slow ? 400 : 0);
      if (m.params?.autoAttach) ws.send(JSON.stringify({ method: 'Target.attachedToTarget', params: { sessionId: 'S1', targetInfo: { targetId: 'T1', type: 'page' } } }));
    });
  });
  await new Promise((ok) => fake.listen(0, '127.0.0.1', ok));
  const pt = { ws: `ws://127.0.0.1:${fake.address().port}/devtools/browser/one` };
  const relay = createRelay();
  const acm = createServer();
  acm.on('upgrade', (req, socket) => relay.handle(req, socket, req.url.split('/').pop()));
  await new Promise((ok) => acm.listen(0, '127.0.0.1', ok));
  const turn = async () => {
    const token = relay.open(pt, { key: 'chat' });
    const ws = new WebSocket(`ws://127.0.0.1:${acm.address().port}/cdp/${token}`);
    const got = [];
    ws.onmessage = (e) => got.push(JSON.parse(e.data));
    await new Promise((ok) => { ws.onopen = ok; });
    ws.send(JSON.stringify({ id: 1, method: 'Target.setAutoAttach', params: { autoAttach: true } }));
    await until(() => got.some((m) => m.method === 'Target.attachedToTarget'));
    return { token, ws, got };
  };
  const a = await turn();
  a.ws.send(JSON.stringify({ id: 2, sessionId: 'S1', method: 'Page.navigate', params: { url: 'http://x/' } }));
  await until(() => a.got.some((m) => m.id === 2));
  relay.keep(a.token, {});
  relay.endTurn(a.token);
  const b = await turn(); // at once, as with a message that was waiting
  await new Promise((ok) => setTimeout(ok, 700));
  const auto = () => asked.filter((m) => m.method === 'Target.setAutoAttach').map((m) => m.params.autoAttach);
  assert.deepEqual(auto(), [true, true], 'the new turn still hears about its tabs');
  relay.endTurn(b.token);
  await until(() => auto().at(-1) === false);
  disconnect(pt); acm.closeAllConnections(); acm.close(); fake.closeAllConnections(); fake.close();
});

test('a refused connection that breaks off does not take ACVX down', async () => {
  const sockets = [];
  server.on('upgrade', (_, s) => sockets.push(s));
  for (const path of [`/cdp/${'0'.repeat(48)}`, '/cdp/x', '/ext']) {
    const c = connect(server.address().port, '127.0.0.1');
    c.on('error', () => {});
    c.write(`GET ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: x\r\n\r\n`);
    await until(() => sockets.length);
    const s = sockets.pop();
    s.emit('error', new Error('read ECONNRESET')); // throws when nobody listens
    s.destroy(); c.destroy();
  }
});

test('relay: the token of a chat between, during and after its turns', async () => {
  const { srv, asked, pt } = await fakeBrowser();
  const relay = createRelay();
  const acm = createServer();
  acm.on('upgrade', (req, socket) => relay.handle(req, socket, req.url.split('/').pop()));
  await new Promise((ok) => acm.listen(0, '127.0.0.1', ok));
  const url = (t) => `ws://127.0.0.1:${acm.address().port}/cdp/${t}`;
  const proc = {};

  // nothing kept: the token is gone with the turn
  const one = relay.open(pt, { key: 'chat' });
  assert.equal(await reach(url(one)), true);
  relay.endTurn(one);
  const two = relay.open(pt, { key: 'chat' });
  assert.notEqual(two, one);
  // a connection still being made when the turn ends does not slip through
  disconnect(pt);
  const slow = reach(url(two));
  await new Promise((ok) => acm.once('upgrade', ok));
  relay.keep(two, proc);
  relay.endTurn(two);
  assert.equal(await slow, false);
  assert.equal(await reach(url(two)), false);

  // kept: the same token for this chat and browser, another one for any other
  assert.equal(relay.open(pt, { key: 'chat' }), two);
  assert.equal(await reach(url(two)), true);
  assert.notEqual(relay.open(pt, { key: 'chat 2' }), two);
  relay.endTurn(two);
  const moved = relay.open({ ws: `${pt.ws}-restarted` }, { key: 'chat' });
  assert.notEqual(moved, two, 'the browser was restarted');
  relay.endTurn(moved);

  // the kept process ends between turns, or the chat changes browser during one
  const three = relay.open(pt, { key: 'chat' });
  relay.keep(three, proc); relay.endTurn(three); relay.release(three, proc);
  const four = relay.open(pt, { key: 'chat' });
  assert.notEqual(four, three);
  relay.keep(four, proc);
  relay.forget('chat');
  assert.equal(await reach(url(four)), true, 'the turn that runs keeps its browser');
  relay.endTurn(four);
  const five = relay.open(pt, { key: 'chat' });
  assert.notEqual(five, four);
  assert.deepEqual(await Promise.all([one, two, three, four].map((t) => reach(url(t)))), [false, false, false, false]);

  // commands waiting in line when the turn ends are not carried out
  const ws = new WebSocket(url(five));
  await new Promise((ok) => { ws.onopen = ok; });
  ws.send('{"id":1,"method":"First.one"}');
  await until(() => asked.includes('First.one'));
  relay.endTurn(five);
  try { ws.send('{"id":2,"method":"Too.late"}'); } catch { /* closed */ }
  await new Promise((ok) => setTimeout(ok, 100));
  assert.ok(!asked.includes('Too.late'));

  disconnect(pt); acm.closeAllConnections(); acm.close(); srv.closeAllConnections(); srv.close();
});
