import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';

import { createRelay } from '../src/cdp-relay.mjs';
import { listTabs, setExtHub } from '../src/cdp.mjs';
import { createExtHub } from '../src/ext-hub.mjs';

const KEY = 'k'.repeat(48);
const ID = '11111111-2222-4333-8444-555555555555';
const wait = async (f) => { for (let i = 0; i < 100 && !f(); i += 1) await new Promise((r) => setTimeout(r, 20)); };

async function setup() {
  let conf = { extension: { key: KEY } };
  const hub = createExtHub({ cfg: () => conf, saveCfg: (c) => { conf = c; } });
  setExtHub(hub);
  const relay = createRelay({ hub });
  const srv = createServer();
  srv.on('upgrade', (req, socket) => {
    if (req.url === '/ext') hub.handle(req, socket);
    else relay.handle(req, socket, req.url.split('/').pop());
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `ws://127.0.0.1:${srv.address().port}`;
  return { hub, relay, srv, base, conf: () => conf };
}

// a fake extension: your tabs 1 (mail) and 2 (the chat's tab); "create" opens tab 3
function fakeExtension(base, key = KEY) {
  const ext = new WebSocket(`${base}/ext`);
  const seen = [];
  const tabs = [{ tabId: 1, url: 'https://mail.example/', title: 'Mail' }, { tabId: 2, url: 'about:blank', title: '' }];
  ext.addEventListener('open', () => ext.send(JSON.stringify({ type: 'hello', key, id: ID, kind: 'chrome', version: '1.0.0' })));
  ext.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.type !== 'call') return;
    seen.push(m);
    const reply = (result) => ext.send(JSON.stringify({ type: 'reply', id: m.id, result }));
    if (m.cmd === 'tabs') reply(tabs);
    else if (m.cmd === 'create') { const t = { tabId: 3, url: m.args.url, title: '' }; tabs.push(t); reply(t); }
    else if (m.cmd === 'cdp') reply({ echo: m.args.method, tab: m.args.tabId });
    else reply(true);
  });
  return { ext, seen };
}

test('extension: a wrong key is refused; the right one makes the profile a browser of acm', async () => {
  const { hub, srv, base } = await setup();
  const bad = fakeExtension(base, 'x'.repeat(48));
  await new Promise((r) => bad.ext.addEventListener('close', r));
  assert.deepEqual(hub.browsers(), {});
  const { ext } = fakeExtension(base);
  await wait(() => hub.connected(ID));
  const b = hub.browsers()[`ext:${ID}`];
  assert.equal(b.connected, true);
  assert.match(b.name, /Chrome/);
  hub.rename(ID, 'Chrome công việc');
  assert.equal(hub.browsers()[`ext:${ID}`].name, 'Chrome công việc');
  assert.deepEqual((await listTabs({ ext: ID })).map((t) => t.id), ['1', '2']);
  ext.close(); srv.close();
});

test('extension: the agent sees only the chat tab and tabs it opens, commands reach that tab', async () => {
  const { hub, relay, srv, base } = await setup();
  const { ext, seen } = fakeExtension(base);
  await wait(() => hub.connected(ID));
  const token = relay.open({ ext: ID }, { workTab: { tabId: 2, url: 'about:blank', title: '' } });
  const agent = new WebSocket(`${base}/cdp/${token}`);
  const got = [];
  agent.addEventListener('message', (e) => got.push(JSON.parse(e.data)));
  await new Promise((r) => agent.addEventListener('open', r));
  const ask = async (m) => { agent.send(JSON.stringify(m)); await wait(() => got.some((x) => x.id === m.id)); return got.find((x) => x.id === m.id); };

  const list = await ask({ id: 1, method: 'Target.getTargets' });
  assert.deepEqual(list.result.targetInfos.map((t) => t.targetId), ['tab-2'], 'your mail tab is not shown');
  assert.ok((await ask({ id: 2, method: 'Target.attachToTarget', params: { targetId: 'tab-1', flatten: true } })).error, 'cannot attach to your tab');
  const att = await ask({ id: 3, method: 'Target.attachToTarget', params: { targetId: 'tab-2', flatten: true } });
  const sid = att.result.sessionId;
  const nav = await ask({ id: 4, sessionId: sid, method: 'Page.navigate', params: { url: 'https://example.com/' } });
  assert.deepEqual(nav.result, { echo: 'Page.navigate', tab: 2 });
  assert.equal(nav.sessionId, sid);
  const made = await ask({ id: 5, method: 'Target.createTarget', params: { url: 'https://example.org/' } });
  assert.equal(made.result.targetId, 'tab-3');
  const list2 = await ask({ id: 6, method: 'Target.getTargets' });
  assert.deepEqual(list2.result.targetInfos.map((t) => t.targetId).sort(), ['tab-2', 'tab-3']);
  assert.ok(!seen.some((m) => m.cmd === 'cdp' && m.args.tabId === 1), 'nothing was sent to your tab');
  relay.revoke(token);
  await wait(() => agent.readyState === 3);
  ext.close(); srv.close();
});

test('extension: the profile it lives in is found once with a marked tab, then used without asking', async () => {
  const { routeViaExtension } = await import('../src/chrome.mjs');
  const { hub, srv, base, conf } = await setup();
  const { ext, seen } = fakeExtension(base);
  await wait(() => hub.connected(ID));
  const tabsCall = seen.length;
  // the browser opens the marked tab in that profile: the fake extension starts listing it
  const opened = [];
  const id = await hub.identify('real-chrome:Profile 14', 'chrome', 'http://127.0.0.1:1/ext-probe', (url) => {
    opened.push(url);
    ext.dispatchEvent?.(new Event('noop'));
  }, { timeout: 300 });
  assert.equal(id, null, 'tab not seen: no link');
  assert.equal(opened.length, 1);
  assert.ok(seen.length > tabsCall);
  assert.equal(hub.linkedTo('real-chrome:Profile 14'), null);
  // a probe that found nothing is not repeated right away
  assert.equal(await hub.identify('real-chrome:Profile 14', 'chrome', 'http://x/ext-probe', () => opened.push('again'), { timeout: 100 }), null);
  assert.equal(opened.length, 1);

  hub.link(ID, 'real-chrome:Profile 14');
  assert.equal(conf().extension.links[ID], 'real-chrome:Profile 14');
  const b = { real: true, kind: 'chrome', parent: 'real-chrome', profile: 'Profile 14' };
  assert.equal(await routeViaExtension(b, hub, { probe: false }), `ext:${ID}`);
  assert.equal(await routeViaExtension({ ...b, profile: 'Profile 2' }, hub, { probe: false }), null);
  assert.equal(await routeViaExtension({ kind: 'chrome', port: 9222 }, hub), null, 'acm profiles keep their port');
  ext.close(); srv.close();
});

test('extension: identify links the extension that shows the marked tab and closes it', async () => {
  const { hub, srv, base, conf } = await setup();
  // an extension whose tab list gains the marked tab once the browser opens it
  const ext = new WebSocket(`${base}/ext`);
  const tabs = [{ tabId: 1, url: 'https://mail.example/', title: 'Mail' }];
  const closed = [];
  ext.addEventListener('open', () => ext.send(JSON.stringify({ type: 'hello', key: KEY, id: ID, kind: 'chrome', version: '1.0.0' })));
  ext.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.type !== 'call') return;
    const reply = (result) => ext.send(JSON.stringify({ type: 'reply', id: m.id, result }));
    if (m.cmd === 'tabs') reply(tabs);
    else { if (m.cmd === 'close') closed.push(m.args.tabId); reply(true); }
  });
  await wait(() => hub.connected(ID));
  const id = await hub.identify('real-chrome:Profile 3', 'chrome', 'http://127.0.0.1:1/ext-probe', (url) => tabs.push({ tabId: 9, url, title: 'acm' }), { timeout: 3000 });
  assert.equal(id, ID);
  assert.equal(conf().extension.links[ID], 'real-chrome:Profile 3');
  await wait(() => closed.length);
  assert.deepEqual(closed, [9]);
  // an Edge extension is never matched to a Chrome profile
  assert.equal(await hub.identify('real-edge:Default', 'edge', 'http://x/ext-probe', () => {}, { timeout: 100 }), null);
  ext.close(); srv.close();
});

test('extension: puppeteer reaches the page through its "tab" target; the agent\'s tabs sit in an acm group', async () => {
  const { hub, relay, srv, base } = await setup();
  const { ext, seen } = fakeExtension(base);
  await wait(() => hub.connected(ID));
  const token = relay.open({ ext: ID }, { workTab: { tabId: 2, url: 'about:blank', title: '' } });
  const agent = new WebSocket(`${base}/cdp/${token}`);
  const got = [];
  agent.addEventListener('message', (e) => got.push(JSON.parse(e.data)));
  await new Promise((r) => agent.addEventListener('open', r));
  const ask = async (m) => { agent.send(JSON.stringify(m)); await wait(() => got.some((x) => x.id === m.id && x.sessionId === m.sessionId)); return got.find((x) => x.id === m.id && x.sessionId === m.sessionId); };

  await ask({ id: 1, method: 'Target.setDiscoverTargets', params: { discover: true, filter: [{}] } });
  const replyAt = got.findIndex((x) => x.id === 1);
  const created = got.slice(0, replyAt).filter((x) => x.method === 'Target.targetCreated').map((x) => x.params.targetInfo.type).sort();
  assert.deepEqual(created, ['page', 'tab'], 'targets announced before the reply, as the browser does');
  await ask({ id: 2, method: 'Target.setAutoAttach', params: { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: 'page', exclude: true }, {}] } });
  const tabAtt = got.find((x) => x.method === 'Target.attachedToTarget');
  assert.equal(tabAtt.params.targetInfo.type, 'tab', 'pages are not attached when the filter leaves them out');
  const tabSid = tabAtt.params.sessionId;
  await ask({ id: 3, sessionId: tabSid, method: 'Target.setAutoAttach', params: { autoAttach: true, waitForDebuggerOnStart: true, flatten: true } });
  const pageAtt = got.find((x) => x.method === 'Target.attachedToTarget' && x.params.targetInfo.type === 'page');
  assert.equal(pageAtt.sessionId, tabSid, 'the page is attached inside its tab target');
  const r = await ask({ id: 4, sessionId: pageAtt.params.sessionId, method: 'DOM.getDocument', params: {} });
  assert.deepEqual(r.result, { echo: 'DOM.getDocument', tab: 2 });

  await wait(() => seen.some((m) => m.cmd === 'group'));
  const g = seen.find((m) => m.cmd === 'group');
  assert.equal(g.args.tabId, 2, 'the chat tab is grouped');
  agent.close();
  await wait(() => seen.some((m) => m.cmd === 'ungroup'));
  const u = seen.find((m) => m.cmd === 'ungroup');
  assert.equal(u.args.key, g.args.key);
  assert.deepEqual(u.args.tabIds, [2]);
  assert.ok(!seen.some((m) => (m.cmd === 'group' || m.cmd === 'cdp') && m.args.tabId === 1), 'your tab is left alone');
  relay.revoke(token);
  ext.close(); srv.close();
});

test('extension: frames in their own process reach the agent as child sessions; auto-attach is switched off when it leaves', async () => {
  const { hub, relay, srv, base } = await setup();
  const { ext, seen } = fakeExtension(base);
  await wait(() => hub.connected(ID));
  const token = relay.open({ ext: ID }, { workTab: { tabId: 2, url: 'about:blank', title: '' } });
  const agent = new WebSocket(`${base}/cdp/${token}`);
  const got = [];
  agent.addEventListener('message', (e) => got.push(JSON.parse(e.data)));
  await new Promise((r) => agent.addEventListener('open', r));
  const ask = async (m) => { agent.send(JSON.stringify(m)); await wait(() => got.some((x) => x.id === m.id && x.sessionId === m.sessionId)); return got.find((x) => x.id === m.id && x.sessionId === m.sessionId); };
  const sid = (await ask({ id: 1, method: 'Target.attachToTarget', params: { targetId: 'tab-2', flatten: true } })).result.sessionId;
  await ask({ id: 2, sessionId: sid, method: 'Target.setAutoAttach', params: { autoAttach: true, waitForDebuggerOnStart: true, flatten: true } });
  assert.ok(seen.some((m) => m.cmd === 'cdp' && m.args.method === 'Target.setAutoAttach' && m.args.tabId === 2), 'passed on to the tab');
  // the browser attaches an out-of-process iframe and sends its events on the child session
  const send = (m) => ext.send(JSON.stringify(m));
  send({ type: 'event', tabId: 2, sessionId: null, method: 'Target.attachedToTarget', params: { sessionId: 'CHILD', targetInfo: { targetId: 'F1', type: 'iframe' }, waitingForDebugger: true } });
  send({ type: 'event', tabId: 2, sessionId: 'CHILD', method: 'Page.lifecycleEvent', params: { name: 'load' } });
  send({ type: 'event', tabId: 2, sessionId: 'OTHER', method: 'Page.lifecycleEvent', params: { name: 'x' } });
  await wait(() => got.some((x) => x.sessionId === 'CHILD'));
  assert.equal(got.find((x) => x.method === 'Target.attachedToTarget' && x.params.sessionId === 'CHILD').sessionId, sid);
  assert.ok(!got.some((x) => x.sessionId === 'OTHER'), 'unknown sessions are not passed on');
  const r = await ask({ id: 3, sessionId: 'CHILD', method: 'Runtime.runIfWaitingForDebugger', params: {} });
  assert.ok(r.result);
  assert.ok(seen.some((m) => m.cmd === 'cdp' && m.args.sessionId === 'CHILD' && m.args.method === 'Runtime.runIfWaitingForDebugger'), 'the child is resumed in the browser');
  agent.close();
  await wait(() => seen.some((m) => m.cmd === 'cdp' && m.args.method === 'Target.setAutoAttach' && m.args.params.autoAttach === false));
  relay.revoke(token);
  ext.close(); srv.close();
});

test('extension: a profile that is waking up is waited for; Stop ends the wait', async () => {
  const { hub, srv, base } = await setup();
  const stop = new AbortController();
  const t0 = Date.now();
  setTimeout(() => stop.abort(), 100);
  assert.equal(await hub.waitFor(ID, 10_000, stop.signal), false, 'stopped: no 10 s wait');
  assert.ok(Date.now() - t0 < 2000);
  // it connects a moment later (its service worker woke up): the wait sees it
  const later = new Promise((r) => setTimeout(() => r(fakeExtension(base)), 200));
  assert.equal(await hub.waitFor(ID, 5000), true);
  (await later).ext.close(); srv.close();
});
