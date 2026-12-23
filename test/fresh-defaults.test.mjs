/*
 * C01-02: what is on when ACVX is new here, what an older setup keeps, and that switching a feature off ends its work.
 * One agent for each message is the start; everything that spends more, listens or updates by itself waits for you.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { loadChat } from '../src/chats.mjs';
import { loadConfig, saveConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { createAcmServer } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const box = makeSandbox();
const env = { ...box.env, LOCALAPPDATA: join(box.root, 'local') }; // the phone's relay is kept there on Windows
initAcm({ log: silent });
const folder = join(box.root, 'du-an');
mkdirSync(folder, { recursive: true });

const calls = []; // every agent that was started, and what for
const { server, token, stopAll } = createAcmServer({ env, ensure: async (_, b) => b, runTurn: async (o) => { calls.push(o.prompt); return { ok: true, text: 'xong', vendorSessionId: 's' }; } });
await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
after(async () => { await stopAll(1000); server.closeAllConnections(); server.close(); });
const at = (path) => `http://127.0.0.1:${server.address().port}/api/${path}`;
const headers = { 'x-acm-token': token, 'content-type': 'application/json' };
const api = async (path, method = 'GET', body) => {
  const r = await fetch(at(path), { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
  assert.equal(r.status, 200, `${method} ${path}: ${r.status} ${r.ok ? '' : await r.text()}`);
  return r.json();
};
const send = async (id, text) => { await (await fetch(at(`chats/${id}/send`), { method: 'POST', headers, body: JSON.stringify({ text }) })).text(); };
const newChat = async () => (await api(`chats/${(await api('chats', 'POST', { cwd: folder })).id}`)).chat;

test('new here: one agent for each message, and nothing that spends, listens or updates by itself', async () => {
  const ov = await api('overview');
  assert.equal(ov.team.mode, 'off');
  const learning = await api('learning/status');
  assert.deepEqual([learning.settings.mode, Boolean(learning.settings.ai)], ['off', false]);
  const { tunnel } = await api('remote');
  assert.deepEqual([tunnel.enabled, tunnel.running, tunnel.starting], [false, false, false]);
  assert.equal(loadConfig(env).ui?.cliAutoUpdate, undefined);
  assert.equal((await api('storage')).auto, false);

  const chat = await newChat();
  assert.deepEqual([chat.team.effective, chat.browser ?? null, chat.mobile ?? null, chat.flow ?? null], ['off', null, null, null]);
  await send(chat.id, 'sửa lỗi ở trang giỏ hàng rồi viết test');
  assert.equal(calls.length, 1, 'one message, one agent');
  assert.doesNotMatch(calls[0], /acm_browser|acm_mobile|nhóm agent/);
});

test('an older setup keeps what was chosen in it', async () => {
  const was = loadConfig(env);
  const c = structuredClone(was);
  c.team = { mode: 'always', preset: 'default' };
  c.ui = { ...c.ui, cliAutoUpdate: true };
  c.workflows = [{ id: 'w1', name: 'Cũ', steps: [{ kind: 'agent', title: 'A', prompt: 'a', permission: 'edits' }, { kind: 'check', title: 'K' }] }];
  saveConfig(c, env);
  assert.deepEqual((await api('overview')).team, { mode: 'always', preset: 'default' });
  assert.equal((await newChat()).team.effective, 'always');
  const kept = loadConfig(env);
  assert.deepEqual([kept.ui.cliAutoUpdate, kept.workflows.map((w) => w.name)], [true, ['Cũ']]);
  saveConfig(was, env);
});

test('team and learning: on, then off again, and nothing of them goes on', async () => {
  const chat = await newChat();
  await api('team', 'PATCH', { mode: 'always' });
  assert.equal((await api(`chats/${chat.id}`)).chat.team.effective, 'always');
  await api('team', 'PATCH', { mode: 'off' });
  calls.length = 0;
  await send(chat.id, 'thêm một cột vào bảng rồi viết test');
  assert.equal(calls.length, 1, 'one agent again');

  const profiles = Object.keys(loadConfig(env).profiles).slice(0, 1);
  const set = async (more) => { const { settings: s } = await api('learning/status'); return api('learning/settings', 'PATCH', { mode: s.mode, profiles: s.profiles, epoch: s.epoch, trial: s.trial, reports: s.reports, muted: s.muted, ...more }); };
  await set({ mode: 'balanced', profiles, ai: true, agentConsent: true });
  const off = await set({ mode: 'off' });
  assert.equal(off.settings.mode, 'off');
  calls.length = 0;
  await send(chat.id, 'đổi màu nút lưu');
  assert.equal(calls.length, 1);
  assert.doesNotMatch(calls[0], /\[acm\][^\n]*(lesson|bài học)/i);
  const left = await api('learning/status');
  assert.equal(left.settings.batchAt, undefined, 'no batch waits');
  assert.deepEqual(process.getActiveResourcesInfo().filter((x) => /Worker|ProcessWrap/i.test(x)), [], 'no worker and no program left');
});

test('phone access: off ends its programs, and the next start does not bring them back', { timeout: 60_000 }, async (t) => {
  const dir = (await import('../remote/tunnel.mjs')).localTunnel({ env }).dir;
  mkdirSync(dir, { recursive: true });
  const kids = [0, 1].map(() => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true }));
  t.after(() => kids.forEach((k) => k.kill()));
  const ended = kids.map((k) => new Promise((ok) => { k.once('exit', ok); }));
  writeFileSync(join(dir, 'relay-token.txt'), 'x'.repeat(43));
  writeFileSync(join(dir, 'relay.json'), JSON.stringify({ enabled: true, url: 'https://demo.trycloudflare.com', port: 8787, relayPid: kids[0].pid, tunnelPid: kids[1].pid, startedAt: new Date().toISOString() }));
  assert.equal((await api('remote')).tunnel.enabled, true);
  assert.equal((await api('remote/tunnel-stop', 'POST', {})).tunnel.enabled, false);
  await Promise.all(ended);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'relay.json'), 'utf8')), { enabled: false });
  const again = (await import('../remote/tunnel.mjs')).localTunnel({ env });
  again.autostart();
  assert.equal(again.status().starting, false);
});

test('a chat keeps its own choice while the default is one agent', async () => {
  const chat = await newChat();
  await api(`chats/${chat.id}`, 'PATCH', { team: { mode: 'inherit', preset: 'default' } });
  assert.equal((await api(`chats/${chat.id}`)).chat.team.effective, 'auto');
  await api(`chats/${chat.id}`, 'PATCH', { team: { mode: 'off', preset: null } });
  assert.equal((await api(`chats/${chat.id}`)).chat.team.effective, 'off');
  assert.ok(existsSync(folder) && loadChat(loadConfig(env), chat.id));
});
