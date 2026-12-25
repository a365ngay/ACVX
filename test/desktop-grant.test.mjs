/*
 * Review 2, N04 and N05: who may hand an agent this computer's screen, mouse and keyboard, and what a "yes" covers.
 * No real desktop is touched: the host is a fake, the agent is a fake, the settings are those of a sandbox.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { chatPaths, createChat, loadChat, saveChat } from '../src/chats.mjs';
import { loadConfig, saveConfig } from '../src/config.mjs';
import { createDesktop, desktopMissing, desktopSupported, grantNow, isViewTool } from '../src/desktop-mcp.mjs';
import { checkServer } from '../src/library.mjs';
import { addPreset, addServer, desktopConfirm, desktopMode, nameDesktopGrant, presetServer, removeServer } from '../src/mcp.mjs';
import { configFile } from '../src/paths.mjs';
import { initAcm } from '../src/profiles.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { makeSandbox, silent } from './helpers.mjs';

const { env } = makeSandbox();
initAcm({ log: silent });
// adding a preset needs a computer that can have desktop control. On Linux the X11 session is only named here, never
// used: nothing below starts a host. A Mac needs its built host (mac-desktop.yml has it)
if (process.platform === 'linux') { process.env.DISPLAY = env.DISPLAY = ':99'; for (const k of ['WAYLAND_DISPLAY', 'XDG_SESSION_TYPE']) { delete process.env[k]; delete env[k]; } }
const CAN = desktopSupported();
const canAdd = { skip: !CAN && desktopMissing(), timeout: 40_000 };
const ACM = fileURLToPath(new URL('../bin/acm.mjs', import.meta.url));
const SERVER = fileURLToPath(new URL('../src/desktop-mcp.mjs', import.meta.url));
const tick = (ms) => new Promise((ok) => setTimeout(ok, ms));
const until = async (fn, what) => { const end = Date.now() + 20_000; for (;;) { const r = await fn(); if (r) return r; assert.ok(Date.now() < end, `never: ${what}`); await tick(15); } };
let grants = 0;
/** The kinds of what is allowed "always" on the desktop, without the grant they are for. */
const plain = (list) => list.map((x) => x.replace(/^(mcp:desktop:\w+):.+$/, '$1'));
/** What the settings hold for the desktop, written as a preset would, on any system. */
const granted = (mode, targets = ['claude']) => {
  const c = loadConfig();
  if (mode) c.mcp.servers.desktop = { enabled: true, command: process.execPath, args: [SERVER], env: { ...(mode === 'view' ? { ACM_DESKTOP_MODE: 'view' } : {}), ACM_DESKTOP_GRANT: `g${grants += 1}` }, targets };
  else delete c.mcp.servers.desktop;
  saveConfig(c);
};
const fakeHost = () => {
  const calls = [];
  const answers = { screen: { left: 0, top: 0, width: 1280, height: 720 }, shot: () => ({ data: 'AAAA', left: 0, top: 0, width: 1280, height: 720, scale: 1 }), windows: [], foreground: { process: 'notepad' }, at: { process: 'notepad' }, reclaim: { interrupted: false } };
  return { calls, async call(op, args = {}) { calls.push(op); const a = answers[op]; return typeof a === 'function' ? a(args) : (a ?? 'ok'); } };
};

async function serve(t) {
  const todo = []; // what the fake agent asks leave for in its next turn
  const got = [];
  const { server, token } = createAcmServer({ ensure: async (_, b) => b, runTurn: async (o) => {
    for (const tool of todo.splice(0)) {
      const r = await fetch(o.approval.url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-acm-approve-token': o.approval.token }, body: JSON.stringify({ tool_name: tool, input: {} }) });
      got.push([tool, (await r.json()).allow]);
    }
    return { ok: true, text: 'xong', vendorSessionId: 's1' };
  } });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api/`;
  const call = async (method, path, body) => {
    const r = await fetch(base + path, { method, headers: { 'x-acm-token': token, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, body: r.headers.get('content-type')?.includes('ndjson') ? await r.text() : await r.json().catch(() => null) };
  };
  /** One turn in which the agent asks for these tools. `answer(card)`: what you click, for each one you are asked; null: you are not to be asked. */
  const turn = async (chat, tools, answer) => {
    todo.push(...tools);
    got.length = 0;
    const sent = call('POST', `chats/${chat.id}/send`, { text: 'làm' });
    let over = false;
    sent.then(() => { over = true; });
    let asked = 0;
    const done = new Set();
    while (!over) {
      const card = (await call('GET', 'board')).body?.waiting?.find((x) => x.chat === chat.id && x.kind === 'approval' && !done.has(x.id ?? x.approval?.id));
      if (card) {
        const id = card.id ?? card.approval?.id;
        done.add(id);
        asked += 1;
        await call('POST', `chats/${chat.id}/approval`, { id, ...answer });
      }
      await tick(15);
    }
    await sent;
    return { asked, got: [...got] };
  };
  return { call, turn };
}
const rules = (chat) => plain(loadChat(loadConfig(), chat.id).allowRules ?? []);

test('N04: the server adds a desktop preset only with the word of what was confirmed; view never becomes control by the way', canAdd, async (t) => {
  const s = await serve(t);
  granted(null);
  for (const [name, word] of [['desktop', null], ['desktop', 'desktop-view'], ['desktop', 'yes'], ['desktop-view', null], ['desktop-view', 'desktop']]) {
    const r = await s.call('POST', 'mcp/preset', { name, ...(word ? { confirm: word } : {}) });
    assert.deepEqual([r.status, desktopMode(loadConfig())], [409, null], `${name} with ${word}: refused, and nothing is written`);
    assert.match(r.body.error, /xác nhận quyền/);
  }
  assert.equal((await s.call('POST', 'mcp/preset', { name: 'desktop-view', confirm: 'desktop-view' })).status, 200);
  assert.deepEqual([desktopMode(loadConfig()), loadConfig().mcp.servers.desktop.targets], ['view', ['claude', 'codex']]);
  const first = loadConfig().mcp.servers.desktop.env.ACM_DESKTOP_GRANT;
  // from looking to control: asked again, by its own word
  assert.equal((await s.call('POST', 'mcp/preset', { name: 'desktop', confirm: 'desktop-view' })).status, 409);
  assert.equal(desktopMode(loadConfig()), 'view');
  assert.equal((await s.call('POST', 'mcp/preset', { name: 'desktop', confirm: 'desktop' })).status, 200);
  assert.deepEqual([desktopMode(loadConfig()), loadConfig().mcp.servers.desktop.targets], ['control', ['claude']], 'control is for Claude, where each step is asked');
  const second = loadConfig().mcp.servers.desktop.env.ACM_DESKTOP_GRANT;
  assert.ok(first && second && first !== second, 'each grant is one of its own');
  // a preset that hands over nothing sensitive needs no word
  assert.equal((await s.call('POST', 'mcp/preset', { name: 'chrome' })).status, 200);
  await s.call('DELETE', 'mcp/chrome-devtools');
  granted(null);
});

test('N04: control for Codex, which does not ask each step, is a permission of its own; no other name and no other way adds the server', async () => {
  const c = loadConfig();
  granted(null);
  if (CAN) {
    assert.throws(() => addPreset(c, 'desktop', { env, confirm: 'desktop', targets: ['claude', 'codex'] }), (e) => e.code === 'CONFIRM' && e.confirm === 'desktop+codex');
    assert.throws(() => addPreset(c, 'desktop', { env, confirm: 'desktop', targets: ['claude', 'gemini'] }), /chỉ dùng cho Claude và Codex/);
    assert.equal(desktopMode(loadConfig()), null);
    assert.deepEqual([desktopConfirm(presetServer('desktop', c)), desktopConfirm(presetServer('desktop-view', c))], ['desktop', 'desktop-view']);
  }
  for (const name of ['desktop', 'mydesk']) assert.throws(() => addServer(loadConfig(), { name, command: process.execPath, args: [SERVER] }, env), /chỉ thêm được bằng preset/);
  assert.deepEqual(Object.keys(loadConfig().mcp.servers).filter((n) => /desk/.test(n)), []);
  // installed by hand for one platform: the library does not hand it to the other
  assert.ok(checkServer('desktop', { command: 'node', args: [SERVER] }, env).some((p) => p.level === 'skip'));
  assert.ok(!checkServer('other', { command: process.execPath, args: ['server.mjs'] }, env).some((p) => /desktop/.test(p.text)));
});

test('N04: the command line asks too: without an answer and without --yes nothing is added', canAdd, () => {
  granted(null);
  const acm = (...args) => spawnSync(process.execPath, [ACM, ...args], { env, input: '', encoding: 'utf8' });
  const no = acm('mcp', 'preset', 'desktop');
  assert.notEqual(no.status, 0);
  assert.match(no.stdout + no.stderr, /--yes/);
  assert.equal(desktopMode(loadConfig()), null);
  assert.equal(acm('mcp', 'preset', 'desktop-view', '--yes').status, 0);
  assert.equal(desktopMode(loadConfig()), 'view');
  assert.equal(acm('mcp', 'preset', 'desktop', '--targets', 'claude,codex', '--yes').status, 0);
  assert.deepEqual([desktopMode(loadConfig()), loadConfig().mcp.servers.desktop.targets], ['control', ['claude', 'codex']]);
  assert.equal(acm('mcp', 'remove', 'desktop').status, 0);
  assert.equal(desktopMode(loadConfig()), null);
});

test('N05: "always" for looking is no "always" for the mouse and keyboard, and neither outlives the permission it was given for', { timeout: 60_000 }, async (t) => {
  const s = await serve(t);
  granted('control');
  const chat = createChat(loadConfig(), { cwd: mkdtempSync(join(tmpdir(), 'acm-desk-')) });
  const shot = 'mcp__desktop__screenshot';
  const click = 'mcp__desktop__click';
  assert.deepEqual([isViewTool('screenshot'), isViewTool('list_windows'), isViewTool('click'), isViewTool('type'), isViewTool('key'), isViewTool('focus_window'), isViewTool('nothing')], [true, true, false, false, false, false, false]);
  let r = await s.turn(chat, [shot], { allow: true, always: true });
  assert.deepEqual([r.asked, r.got, rules(chat)], [1, [[shot, true]], ['mcp:desktop:view']]);
  // looking is not asked again; the first click is, and refusing it refuses it
  r = await s.turn(chat, [shot, 'mcp__desktop__list_windows', click], { allow: false });
  assert.deepEqual([r.asked, r.got], [1, [[shot, true], ['mcp__desktop__list_windows', true], [click, false]]]);
  r = await s.turn(chat, [click, 'mcp__desktop__type'], { allow: true, always: true });
  assert.deepEqual([r.asked, r.got, rules(chat).sort()], [1, [[click, true], ['mcp__desktop__type', true]], ['mcp:desktop:control', 'mcp:desktop:view']]);
  // a rule of 2.1.0, for the whole server, allows nothing by itself any more
  const other = createChat(loadConfig(), { cwd: mkdtempSync(join(tmpdir(), 'acm-desk-')) });
  saveChat(loadConfig(), { ...loadChat(loadConfig(), other.id), allowRules: ['mcp:desktop', 'Write'] });
  r = await s.turn(other, [shot, click], { allow: false });
  assert.deepEqual([r.asked, r.got], [2, [[shot, false], [click, false]]]);
  // made view only: what was allowed for control is gone, in every chat, and the chats keep their place
  const at = loadChat(loadConfig(), chat.id).updatedAt;
  if (CAN) assert.equal((await s.call('POST', 'mcp/preset', { name: 'desktop-view', confirm: 'desktop-view' })).status, 200);
  else { removeServer(loadConfig(), 'desktop', env); granted('view'); }
  assert.deepEqual([rules(chat), rules(other), loadChat(loadConfig(), chat.id).updatedAt], [[], ['Write'], at]);
  r = await s.turn(chat, [shot], { allow: true, always: true });
  assert.deepEqual([r.asked, rules(chat)], [1, ['mcp:desktop:view']]);
  // removed: gone again; added anew later, it is asked anew
  assert.equal((await s.call('DELETE', 'mcp/desktop')).status, 200);
  assert.deepEqual([desktopMode(loadConfig()), rules(chat)], [null, []]);
  granted('control');
  r = await s.turn(chat, [shot, click], { allow: false });
  assert.equal(r.asked, 2, 'a yes to the one of before is not a yes to this one');
  // a server of your own that happens to be called desktop is one server, as any other
  const c = loadConfig();
  c.mcp.servers.desktop = { enabled: true, command: 'node', args: ['my-own.mjs'], targets: ['claude'] };
  saveConfig(c);
  r = await s.turn(chat, [shot], { allow: true, always: true });
  assert.deepEqual(rules(chat), ['mcp:desktop']);
  granted(null);
});

test('R3-03: a yes of an earlier grant allows nothing, also when an older copy of the chat brings it back', { timeout: 60_000 }, async (t) => {
  const s = await serve(t);
  const click = 'mcp__desktop__click', shot = 'mcp__desktop__screenshot';
  granted('control');
  const chat = createChat(loadConfig(), { cwd: mkdtempSync(join(tmpdir(), 'acm-desk-')) });
  assert.equal((await s.turn(chat, [shot, click], { allow: true, always: true })).asked, 2);
  assert.equal((await s.turn(chat, [shot, click], { allow: false })).asked, 0, 'remembered while the grant lasts');
  // another process has the chat as it is now, and writes it back after the desktop was removed and granted anew
  const file = chatPaths(loadConfig(), chat.id).meta;
  const old = readFileSync(file, 'utf8');
  assert.equal((await s.call('DELETE', 'mcp/desktop')).status, 200);
  assert.deepEqual(rules(chat), []);
  granted('control');
  const wrote = spawnSync(process.execPath, ['-e', 'require("fs").writeFileSync(process.argv[1], process.argv[2])', file, old]);
  assert.equal(wrote.status, 0);
  assert.deepEqual(rules(chat).sort(), ['mcp:desktop:control', 'mcp:desktop:view'], 'the old rules are there again');
  const r = await s.turn(chat, [shot, click], { allow: false });
  assert.deepEqual([r.asked, r.got], [2, [[shot, false], [click, false]]]);
  granted(null);
});

test('R3-03: a desktop server from before there were grant ids: nothing is remembered for it until the next start names its grant', { timeout: 60_000 }, async (t) => {
  const s = await serve(t);
  const click = 'mcp__desktop__click';
  granted('control');
  const c = loadConfig();
  delete c.mcp.servers.desktop.env;
  saveConfig(c);
  const chat = createChat(loadConfig(), { cwd: mkdtempSync(join(tmpdir(), 'acm-desk-')) });
  saveChat(loadConfig(), { ...chat, allowRules: ['mcp:desktop:control'] });
  assert.equal((await s.turn(chat, [click, click], { allow: true, always: true })).asked, 2);
  nameDesktopGrant(loadConfig(), env);
  const id = loadConfig().mcp.servers.desktop.env.ACM_DESKTOP_GRANT;
  assert.match(id, /^[0-9a-f]{16}$/);
  nameDesktopGrant(loadConfig(), env);
  assert.equal(loadConfig().mcp.servers.desktop.env.ACM_DESKTOP_GRANT, id, 'once');
  assert.equal((await s.turn(chat, [click, click], { allow: true, always: true })).asked, 1);
  granted(null);
  nameDesktopGrant(loadConfig(), env);
  assert.equal(desktopMode(loadConfig()), null, 'and it adds none');
});

test('N04: taken back in Settings, an agent that is still running cannot go on: the server asks before every step', async () => {
  const at = { ...env };
  granted('control');
  assert.equal(grantNow(at), 'control');
  const host = fakeHost();
  const d = createDesktop({ host, env: at });
  const said = async (name, args = {}) => { const r = await d.call(name, args); return r.isError ? r.content[0].text : 'ok'; };
  assert.deepEqual([await said('screenshot'), await said('click', { x: 5, y: 5 }), await said('key', { keys: 'enter' })], ['ok', 'ok', 'ok']);
  // made view only while it runs: it can still look, and nothing else; what the screen showed of it is taken down
  granted('view', ['claude', 'codex']);
  host.calls.length = 0;
  assert.match(await said('click', { x: 5, y: 5 }), /chỉ xem/);
  assert.ok(host.calls.includes('release') && !host.calls.includes('click'));
  assert.match(await said('type', { text: 'x' }), /chỉ xem/);
  assert.match(await said('focus_window', { title: 'x' }), /chỉ xem/);
  assert.deepEqual([await said('screenshot'), await said('list_windows')], ['ok', 'ok']);
  // back to control in Settings does not give it back to a server that was started for looking
  const viewer = createDesktop({ host: fakeHost(), env: { ...at, ACM_DESKTOP_MODE: 'view' } });
  granted('control');
  assert.match((await viewer.call('click', { x: 1, y: 1 })).content[0].text, /không có/);
  // removed: not even a screenshot; "done" still gives the screen back
  granted(null);
  host.calls.length = 0;
  assert.equal(grantNow(at), 'none');
  assert.match(await said('screenshot'), /đã gỡ quyền desktop/);
  assert.match(await said('click', { x: 5, y: 5 }), /đã gỡ quyền desktop/);
  assert.ok(!host.calls.includes('shot') && !host.calls.includes('click'));
  assert.equal(await said('done'), 'ok');
  // turned off counts as removed; settings that cannot be read grant nothing
  granted('control');
  const c = loadConfig();
  c.mcp.servers.desktop.enabled = false;
  saveConfig(c);
  assert.equal(grantNow(at), 'none');
  const whole = readFileSync(configFile(at), 'utf8');
  writeFileSync(configFile(at), '{"mcp":');
  assert.equal(grantNow(at), 'none');
  writeFileSync(configFile(at), whole);
  // no ACVX settings at all: the server was started by hand, and its own mode is all there is
  const bare = { ACM_HOME: mkdtempSync(join(tmpdir(), 'acm-nohome-')) };
  assert.equal(grantNow(bare), 'alone');
  assert.equal((await createDesktop({ host: fakeHost(), env: bare }).call('screenshot')).isError, undefined);
  granted(null);
});

test('R4-02: retiring a managed host persists across a new grant', async () => {
  granted('control');
  try {
    const old = { ...env, ...loadConfig().mcp.servers.desktop.env };
    const d = createDesktop({host:fakeHost(),env:old});
    const shot = async () => (await d.call('screenshot')).isError === true;
    assert.equal(await shot(),false);
    granted(null);
    assert.equal(await shot(),true);
    granted('control');
    assert.notEqual(loadConfig().mcp.servers.desktop.env.ACM_DESKTOP_GRANT,old.ACM_DESKTOP_GRANT);
    assert.equal(await shot(),true,'retired host became active');
  } finally { granted(null); }
});
