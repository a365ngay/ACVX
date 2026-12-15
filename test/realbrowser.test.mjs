import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { REAL_BROWSERS, browserMcp, browserPoint, realEndpoint } from '../src/chrome.mjs';
import { browserNote, buildPrompt } from '../src/orchestrator.mjs';

test('everyday browser: port read from DevToolsActivePort only when debugging is on', () => {
  const root = mkdtempSync(join(tmpdir(), 'acm-real-'));
  const env = process.platform === 'win32' ? { LOCALAPPDATA: root } : { HOME: root };
  const b = REAL_BROWSERS['real-chrome'];
  assert.equal(realEndpoint(b, env), null, 'off: no file');
  const dir = process.platform === 'win32' ? join(root, 'Google', 'Chrome', 'User Data')
    : join(root, process.platform === 'darwin' ? 'Library/Application Support/Google/Chrome' : '.config/google-chrome');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'DevToolsActivePort'), '9333\n/devtools/browser/abc-123\n');
  assert.equal(realEndpoint(b, env), 'ws://127.0.0.1:9333/devtools/browser/abc-123');
  assert.deepEqual(browserPoint(b, env), { ws: 'ws://127.0.0.1:9333/devtools/browser/abc-123' });
  writeFileSync(join(dir, 'DevToolsActivePort'), 'x\n/../evil\n');
  assert.equal(realEndpoint(b, env), null, 'junk ignored');
});

test('agent tools reach the everyday browser by its socket, and are told to leave your tabs alone', () => {
  for (const real of [true, false]) assert.match(browserNote({ real }), /kiểm tra ngay điều kiện cần/);
  assert.ok(browserMcp({ ws: 'ws://127.0.0.1:9333/devtools/browser/a' }).args.includes('--wsEndpoint=ws://127.0.0.1:9333/devtools/browser/a'));
  assert.ok(browserMcp(9222).args.includes('--browser-url=http://127.0.0.1:9222'));
  assert.match(browserNote({ name: 'Chrome của bạn', real: true, mcpName: 'acm_browser' }), /không đóng hay sửa các tab người dùng/);
  assert.match(browserNote({ name: 'Chrome · Hồng', real: true, profileName: 'Hồng', workTab: { url: 'https://www.youtube.com/', title: 'YouTube' }, mcpName: 'acm_browser' }), /đang ở https:\/\/www\.youtube\.com\/ — "YouTube"/);
});

test('a chat browser that could not be reached is explained to the agent, not left out', () => {
  const cfg = { ui: {}, handoff: {}, hub: mkdtempSync(join(tmpdir(), 'acm-hub-')) };
  const chat = { id: 'x', cwd: '.', vendors: { claude: { id: 's', synced: 0 } } };
  const issue = { name: 'Chrome của bạn', reason: 'chưa bật Remote debugging' };
  const p = buildPrompt(cfg, chat, [], 'claude', 'mở trang', { browserIssue: issue });
  assert.match(p, /gắn trình duyệt Chrome của bạn nhưng ACVX không nối được ở lượt này \(chưa bật Remote debugging\)/);
  const ok = buildPrompt(cfg, chat, [], 'claude', 'mở trang', { browser: { name: 'Edge', port: 9223, mcpName: 'acm_browser' }, browserIssue: issue });
  assert.doesNotMatch(ok, /không nối được/, 'a connected browser wins');
});

test('profiles of your everyday browser: listed by name, and you can name one', async () => {
  const { addBrowser, allBrowsers, realProfiles, removeBrowser } = await import('../src/chrome.mjs');
  const root = mkdtempSync(join(tmpdir(), 'acm-prof-'));
  const env = process.platform === 'win32' ? { ...process.env, LOCALAPPDATA: root } : { ...process.env, HOME: root };
  const dir = process.platform === 'win32' ? join(root, 'Google', 'Chrome', 'User Data')
    : join(root, process.platform === 'darwin' ? 'Library/Application Support/Google/Chrome' : '.config/google-chrome');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'Local State'), JSON.stringify({ os_crypt: { encrypted_key: 'SECRET' }, profile: { info_cache: { 'Profile 14': { name: 'Công việc', user_name: 'x@y.z' }, Default: { name: 'Cá nhân' }, '../x': { name: 'bad' } } } }));
  const profs = realProfiles(REAL_BROWSERS['real-chrome'], env);
  assert.deepEqual(profs, [{ dir: 'Default', name: 'Cá nhân' }, { dir: 'Profile 14', name: 'Công việc' }]);
  assert.ok(!JSON.stringify(profs).includes('SECRET') && !JSON.stringify(profs).includes('x@y.z'));
  const cfg = { browsers: { chrome: { name: 'Chrome', kind: 'chrome', port: 9222, dir: 'chrome-profile' } } };
  const id = addBrowser(cfg, { name: 'Chrome công việc', kind: 'real-chrome', profile: 'Profile 14' }, env);
  assert.throws(() => addBrowser(cfg, { name: 'x', kind: 'real-chrome', profile: 'Profile 99' }, env), /profile có sẵn/);
  const all = allBrowsers(cfg, env);
  if (all['real-chrome']) { // only when Chrome is installed on this machine
    assert.equal(all[id].profile, 'Profile 14');
    assert.equal(all[id].profileName, 'Công việc');
    assert.equal(all['real-chrome:Default'].name, 'Chrome · Cá nhân');
  }
  removeBrowser(cfg, id);
  assert.ok(!cfg.browsers[id]);
});

test('relay: a real DevTools client talks to the browser through acm, ids kept, risky calls refused', async () => {
  const { createServer } = await import('node:http');
  const { acceptWebSocket } = await import('../src/ws-server.mjs');
  const { createRelay } = await import('../src/cdp-relay.mjs');
  // a fake "browser": answers every command with its method name, and sends one event
  const fake = createServer();
  fake.on('upgrade', (req, socket) => {
    const ws = acceptWebSocket(req, socket);
    ws.onMessage((t) => {
      const m = JSON.parse(t);
      ws.send(JSON.stringify({ id: m.id, result: { echo: m.method } }));
      if (m.method === 'Target.setDiscoverTargets') ws.send(JSON.stringify({ method: 'Target.targetCreated', params: { targetInfo: { targetId: 'T1' } } }));
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const pt = { ws: `ws://127.0.0.1:${fake.address().port}/devtools/browser/x` };
  const relay = createRelay();
  const acm = createServer();
  acm.on('upgrade', (req, socket) => relay.handle(req, socket, req.url.split('/').pop()));
  await new Promise((r) => acm.listen(0, '127.0.0.1', r));
  const token = relay.open(pt);
  const client = new WebSocket(`ws://127.0.0.1:${acm.address().port}/cdp/${token}`);
  const got = [];
  client.addEventListener('message', (e) => got.push(JSON.parse(e.data)));
  await new Promise((r) => client.addEventListener('open', r));
  client.send(JSON.stringify({ id: 41, method: 'Target.setDiscoverTargets', params: { discover: true } }));
  client.send(JSON.stringify({ id: 42, method: 'Browser.close' }));
  client.send(JSON.stringify({ id: 43, method: 'Storage.getCookies' }));
  for (let i = 0; i < 50 && got.length < 4; i += 1) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(got.find((m) => m.id === 41)?.result, { echo: 'Target.setDiscoverTargets' });
  assert.match(got.find((m) => m.id === 42)?.error?.message ?? '', /không cho phép/);
  assert.match(got.find((m) => m.id === 43)?.error?.message ?? '', /không cho phép/);
  assert.ok(got.some((m) => m.method === 'Target.targetCreated'), 'events reach the agent');
  relay.revoke(token);
  const bad = new WebSocket(`ws://127.0.0.1:${acm.address().port}/cdp/${token}`);
  await new Promise((r) => { bad.addEventListener('error', r); bad.addEventListener('close', r); });
  assert.notEqual(bad.readyState, 1, 'token valid for one turn only');
  const { disconnect } = await import('../src/cdp.mjs');
  disconnect(pt);
  acm.close(); fake.close();
});
