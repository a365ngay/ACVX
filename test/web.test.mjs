import assert from 'node:assert/strict';
import { request } from 'node:http';
import { after, before, test } from 'node:test';

import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { makeIco } from '../src/app.mjs';
import { loadConfig, saveConfig } from '../src/config.mjs';
import { desktopSupported } from '../src/desktop-mcp.mjs';
import { initAcm } from '../src/profiles.mjs';
import { chatPaths, loadChat, readRewound } from '../src/chats.mjs';
import { createAcmServer, recoverInterrupted } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const sandbox = makeSandbox();
initAcm({ log: silent });
const makeProjects = () => {
  for (const dir of ['one', 'two']) mkdirSync(join(sandbox.root, dir), { recursive: true });
  return sandbox;
};

const script = [];
const runTurn = async (opts) => {
  const step = script.shift();
  opts.onEvent?.({ type: 'text', text: `từ ${opts.profile.name}` });
  // like the Claude runner: takes messages mid-turn and reports when it took each in
  step?.onRun?.(opts);
  if (step?.injectable && opts.inject) opts.inject.fn = (text, id) => { setTimeout(() => opts.onEvent?.({ type: 'inject', id, text }), 20); return true; };
  if (step?.gate) await step.gate;
  if (opts.inject) opts.inject.fn = null;
  if (step?.fail) return { ok: false, text: '', vendorSessionId: null, error: { kind: step.fail, message: 'usage limit reached', resetAt: Date.now() + 3_600_000 } };
  // `result`: what else this turn's CLI says of it (the mark its session keeps of the turn, a refusal)
  return { ok: true, text: step?.text ?? 'ok', vendorSessionId: opts.vendorSessionId ?? `sess-${opts.profile.name}`, cost: 0.01, ...step?.result?.(opts) };
};

const logins = [];
const spawnLogin = (name, env, onExit) => { logins.push({ name, onExit }); };
// the providers' quota pages, by a stand-in: this file once asked the real one (with the sandbox's made-up sign-in)
const quotaAsked = [];
const fetchImpl = async (url) => { quotaAsked.push(new URL(url).host); return { ok: true, status: 200, text: async () => JSON.stringify({ five_hour: { utilization: 12, resets_at: null } }) }; };
// heldWaits: how long "Thử lại" / "Sửa" waits between its attempts for a history that is open elsewhere (0.6 s in all here)
const { server, token, status, stopAll } = createAcmServer({ runTurn, token: 'test-token', spawnLogin, fetchImpl, ensure: async (_, bin) => bin, heldWaits: [40, 80, 160, 320] });
let port;

before(async () => {
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  port = server.address().port;
});
after(() => server.close());

function call(method, path, { body, headers = {}, auth = true } = {}) {
  return new Promise((ok, fail) => {
    const req = request({
      host: '127.0.0.1', port, method, path,
      headers: { ...(auth ? { 'x-acm-token': token } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => ok({ status: res.statusCode, text: data, json: () => JSON.parse(data) }));
    });
    req.on('error', fail);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

test('page carries the token; API refuses calls without it or from a foreign Host', async () => {
  const page = await call('GET', '/', { auth: false });
  assert.equal(page.status, 200);
  assert.match(page.text, /content="test-token"/);
  assert.equal((await call('GET', '/api/overview', { auth: false })).status, 401);
  assert.equal((await call('GET', '/api/overview', { headers: { host: 'evil.example:80' } })).status, 403);
  assert.equal((await call('GET', '/../package.json', { auth: false })).status, 404);
});

test('overview lists accounts, providers and pool', async () => {
  const ov = (await call('GET', '/api/overview')).json();
  assert.deepEqual(ov.profiles.map((p) => p.name).sort(), ['claude-main', 'codex-main']);
  assert.ok(ov.providers.claude.efforts.includes('max'));
  assert.equal(ov.pool.strategy, 'priority');
});

test('Settings can add desktop control where it runs; both presets are the one server', async () => {
  const ov = (await call('GET', '/api/overview')).json();
  assert.deepEqual([ov.desktopPreset, ov.mac], [desktopSupported(), process.platform === 'darwin'], 'the page offers the buttons where there is a host for them');
  assert.equal(!!ov.desktopMissing, !ov.desktopPreset, 'and says why where there is none');
  if (!ov.desktopPreset) return;
  assert.equal(ov.mcp.some((s) => s.name === 'desktop'), false, 'not there until you ask for it');
  assert.equal((await call('POST', '/api/mcp/preset', { body: { name: 'desktop-view' } })).status, 409, 'not without the word of what was confirmed (test/desktop-grant.test.mjs)');
  const add = async (name) => (await call('POST', '/api/mcp/preset', { body: { name, confirm: name } })).json().mcp.filter((s) => s.name === 'desktop');
  const view = await add('desktop-view');
  assert.equal(view.length, 1);
  assert.ok(view[0].args[0].endsWith('desktop-mcp.mjs'));
  assert.deepEqual(view[0].targets, ['claude', 'codex']);
  assert.equal(loadConfig().mcp.servers.desktop.env.ACM_DESKTOP_MODE, 'view');
  assert.equal((await add('desktop')).length, 1, 'full control takes the place of view only');
  assert.deepEqual(Object.keys(loadConfig().mcp.servers.desktop.env), ['ACM_DESKTOP_GRANT'], 'nothing is left of view only: just which grant this is');
  const left = (await call('DELETE', '/api/mcp/desktop')).json();
  assert.equal(left.mcp.some((s) => s.name === 'desktop'), false);
});

test('a new chat starts with the permission last picked in its project; other projects and chats keep theirs', async () => {
  const { root } = makeProjects();
  const open = async (dir) => (await call('POST', '/api/chats', { body: { cwd: join(root, dir) } })).json();
  const pick = (chat, permission) => call('PATCH', `/api/chats/${chat.id}`, { body: { permission } });
  const first = await open('one');
  assert.equal(first.permission, null, 'nothing picked yet: the account default');
  await pick(first, 'full');
  const second = await open('one');
  assert.equal(second.permission, 'full');
  assert.equal(loadChat(loadConfig(), second.id).overrides.permission, 'full', 'its turns run with it');
  assert.equal((await open('two')).permission, null, 'another project is not touched');
  await pick(second, 'ask');
  assert.equal((await open('one')).permission, 'ask');
  assert.equal(loadChat(loadConfig(), first.id).overrides.permission, 'full', 'a chat already open keeps its own');
  // the project's other choices stay; a mode that does not exist clears the memory instead of being stored
  await call('PATCH', '/api/projects', { body: { cwd: join(root, 'one'), name: 'Một' } });
  await pick(second, 'constructor-x');
  assert.equal((await open('one')).permission, null);
  const row = (await call('GET', '/api/projects?temp=1')).json().find((p) => p.name === 'Một');
  assert.ok(row, 'the name given to the project is still there');
});

test('settings: platform, account and chat overrides are saved and normalized', async () => {
  await call('PATCH', '/api/providers/claude', { body: { effort: 'ultra' } });
  assert.equal(loadConfig().providers.claude.effort, 'max');
  await call('PATCH', '/api/providers/claude', { body: { effort: null } });
  await call('PATCH', '/api/profiles/claude-main', { body: { model: 'opus', priority: 5 } });
  assert.equal(loadConfig().profiles['claude-main'].model, 'opus');
  const chat = (await call('POST', '/api/chats', { body: { cwd: process.cwd() } })).json();
  const r = (await call('PATCH', `/api/chats/${chat.id}`, { body: { overrides: { claude: { model: 'sonnet', effort: 'high' } } } })).json();
  assert.equal(r.chat.next.model, 'sonnet');
  assert.equal(r.chat.next.effort, 'high');
  const bad = await call('PATCH', `/api/chats/${chat.id}`, { body: { profile: 'nope' } });
  assert.equal(bad.status, 400);
});

test('send streams events and fails over to the next account on quota', async () => {
  const cfg = loadConfig();
  cfg.pool.order = ['claude-main', 'codex-main'];
  saveConfig(cfg);
  const chat = (await call('POST', '/api/chats', { body: { cwd: process.cwd() } })).json();
  script.push({ fail: 'quota' }, { text: 'xong' });
  const res = await call('POST', `/api/chats/${chat.id}/send`, { body: { text: 'làm việc này' } });
  const events = res.text.trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(events.some((e) => e.type === 'warn' && /codex-main/.test(e.text)));
  const done = events.at(-1);
  assert.equal(done.type, 'done');
  assert.equal(done.result.ok, true);
  assert.equal(done.result.profile, 'codex-main');
  const after = (await call('GET', `/api/chats/${chat.id}`)).json();
  assert.equal(after.transcript.length, 2);
  assert.equal(after.chat.current, 'codex-main');
  const ov = (await call('POST', '/api/reset', { body: { names: ['claude-main'] } })).json();
  assert.equal(ov.profiles.find((p) => p.name === 'claude-main').unavailable, null);
  assert.deepEqual(quotaAsked, ['api.anthropic.com'], 'only that account is asked about, and only the stand-in hears it');
  assert.equal(ov.profiles.find((p) => p.name === 'claude-main').quota.windows[0].usedPercent, 12);
});

test('reconnect receives one preview and only final text is saved', async () => {
  const chat = (await call('POST', '/api/chats', { body: { cwd: process.cwd() } })).json();
  let ready, release;
  const started = new Promise(resolve => { ready = resolve; });
  script.push({ text: 'final', gate: new Promise(resolve => { release = resolve; }),
    onRun: opts => { opts.onPreview?.('dra'); opts.onPreview?.('ft'); ready(); } });
  const send = call('POST', `/api/chats/${chat.id}/send`, { body: { text: '/solo hello' } });
  await started;
  const follow = call('GET', `/api/chats/${chat.id}/stream`);
  await new Promise(resolve => setTimeout(resolve, 100));
  release();
  await send;
  const events = (await follow).text.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(events.filter(e => e.type === 'preview').map(e => e.text), ['draft']);
  assert.ok(events.some(e => e.type === 'preview-end'));
  const saved = (await call('GET', `/api/chats/${chat.id}`)).json().transcript;
  assert.equal(saved.at(-1).text, 'final');
  assert.ok(!JSON.stringify(saved).includes('draft'));
});

test('a turn outlives the page that started it; another page attaches and follows it', async () => {
  const chat = (await call('POST', '/api/chats', { body: { cwd: process.cwd() } })).json();
  let release;
  script.push({ text: 'xong', gate: new Promise((ok) => { release = ok; }) });
  // send, read the first event, then drop the connection (window closed / reloaded)
  await new Promise((ok, fail) => {
    const req = request({ host: '127.0.0.1', port, method: 'POST', path: `/api/chats/${chat.id}/send`, headers: { 'x-acm-token': token, 'content-type': 'application/json' } }, (res) => {
      res.once('data', () => { req.destroy(); ok(); });
    });
    req.on('error', () => {});
    req.on('error', fail);
    req.end(JSON.stringify({ text: 'việc dài' }));
  });
  await new Promise((ok) => setTimeout(ok, 50));
  const view = (await call('GET', `/api/chats/${chat.id}`)).json();
  assert.equal(view.chat.running, true, 'closing the page must not stop the turn');
  assert.ok(view.chat.runningSince);
  const listed = (await call('GET', '/api/chats')).json().find((c) => c.id === chat.id);
  assert.equal(listed.running, true);
  assert.equal(status().updateBlocked, false);
  assert.equal(status().busy, true);
  // a new page attaches: replay (your message first) then the rest
  const follow = call('GET', `/api/chats/${chat.id}/stream`);
  await new Promise((ok) => setTimeout(ok, 50));
  release();
  const events = (await follow).text.trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(events[0], { ...events[0], type: 'user', text: 'việc dài' });
  assert.ok(events.some((e) => e.type === 'text'));
  assert.equal(events.at(-1).type, 'done');
  assert.equal(events.at(-1).result.ok, true);
  // nothing running any more
  const idle = (await call('GET', `/api/chats/${chat.id}/stream`)).text.trim();
  assert.deepEqual(JSON.parse(idle), { type: 'idle' });
  assert.equal((await call('GET', `/api/chats/${chat.id}`)).json().chat.running, false);
});

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function settled(chatId) {
  for (let i = 0; i < 200; i++) {
    const v = (await call('GET', `/api/chats/${chatId}`)).json().chat;
    if (!v.running) return v;
    await sleep(25);
  }
  throw new Error('turn did not end');
}
async function startGated(chatId, text) {
  let release;
  // running means that the agent has been called: one stopped before that is never called (stop-first.test.mjs)
  const called = Promise.withResolvers();
  script.push({ text: 'xong', onRun: () => called.resolve(), gate: new Promise((ok) => { release = ok; }) });
  await new Promise((ok) => {
    const req = request({ host: '127.0.0.1', port, method: 'POST', path: `/api/chats/${chatId}/send`, headers: { 'x-acm-token': token, 'content-type': 'application/json' } }, (res) => {
      res.once('data', () => { req.destroy(); ok(); });
    });
    req.on('error', () => {});
    req.end(JSON.stringify({ text }));
  });
  await called.promise;
  return () => release();
}

test('update stops a running chat and startup recovers its request once', async () => {
  const chat = (await call('POST', '/api/chats', { body: { cwd: process.cwd() } })).json();
  const started = Promise.withResolvers();
  const gate = Promise.withResolvers();
  script.push({ gate: gate.promise, fail: true, onRun({ signal }) {
    signal.addEventListener('abort', () => gate.resolve(), { once: true });
    started.resolve();
  } });
  const sending = call('POST', '/api/chats/' + chat.id + '/send', { body: { text: 'resume me' } });
  await started.promise;
  assert.equal(status().updateBlocked, false);
  await stopAll(2000, { forUpdate: true });
  await sending;
  assert.equal(status().turns, 0);
  const cfg = loadConfig();
  assert.ok((await recoverInterrupted(cfg)).includes(chat.id));
  assert.equal(loadChat(cfg, chat.id).interrupted.text, 'resume me');
  const told = (await call('GET', `/api/chats/${chat.id}`)).json().transcript;
  assert.equal(told.filter((e) => e.role === 'user' && e.text === 'resume me').length, 1, 'in the history once');
  assert.ok(!(await recoverInterrupted(cfg)).includes(chat.id));
});

test('messages sent while a turn runs wait in the queue and go out as the next turn', async () => {
  const chat = (await call('POST', '/api/chats', { body: { cwd: process.cwd() } })).json();
  const release = await startGated(chat.id, 'việc đầu');
  assert.equal((await call('POST', `/api/chats/${chat.id}/send`, { body: { text: 'x' } })).status, 409, 'send still refuses a running chat');
  const follow = call('GET', `/api/chats/${chat.id}/stream`);
  await sleep(30);
  const a = (await call('POST', `/api/chats/${chat.id}/queue`, { body: { text: 'thêm một' } })).json();
  assert.equal(a.started, false);
  const b = (await call('POST', `/api/chats/${chat.id}/queue`, { body: { text: 'bỏ cái này' } })).json();
  await call('POST', `/api/chats/${chat.id}/queue`, { body: { text: 'thêm hai' } });
  assert.equal((await call('POST', `/api/chats/${chat.id}/queue`, { body: { text: '  ' } })).status, 400);
  const left = (await call('DELETE', `/api/chats/${chat.id}/queue?id=${b.item.id}`)).json().queued;
  assert.deepEqual(left.map((q) => q.text), ['thêm một', 'thêm hai']);
  assert.deepEqual((await call('GET', `/api/chats/${chat.id}`)).json().chat.queued.map((q) => q.text), ['thêm một', 'thêm hai']);
  // a waiting message can be changed in place: same place in the queue, same id
  const edited = (await call('PATCH', `/api/chats/${chat.id}/queue`, { body: { id: a.item.id, text: '  thêm một, đã sửa ' } })).json().queued;
  assert.deepEqual(edited.map((q) => [q.id === a.item.id, q.text]), [[true, 'thêm một, đã sửa'], [false, 'thêm hai']]);
  assert.equal((await call('PATCH', `/api/chats/${chat.id}/queue`, { body: { id: a.item.id, text: ' ' } })).status, 400, 'not emptied');
  assert.equal((await call('PATCH', `/api/chats/${chat.id}/queue`, { body: { id: b.item.id, text: 'đã bỏ' } })).status, 404, 'no longer waiting');
  // the next turn starts as soon as this one ends: make it wait so it can be followed
  let release2;
  script.push({ text: 'xong 2', gate: new Promise((ok) => { release2 = ok; }) });
  release();
  const first = (await follow).text.trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(first.some((e) => e.type === 'queue' && e.queued.length === 2), 'open pages hear about the queue');
  assert.equal(first.at(-1).type, 'done');
  const view = (await call('GET', `/api/chats/${chat.id}`)).json().chat;
  assert.equal(view.running, true, 'the queued messages went out as the next turn');
  assert.deepEqual(view.queued, []);
  const next = call('GET', `/api/chats/${chat.id}/stream`);
  await sleep(30);
  release2();
  const events = (await next).text.trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(events[0].type, 'user');
  assert.equal(events[0].text, 'thêm một, đã sửa\n\nthêm hai', 'what goes out is what you changed it to');
  assert.equal(events.at(-1).result.ok, true);
});

test('while Claude runs, a message you send goes in mid-turn (not after the turn)', async () => {
  const chat = (await call('POST', '/api/chats', { body: { cwd: process.cwd() } })).json();
  let release;
  let running;
  const ran = new Promise((ok) => { running = ok; });
  script.push({ text: 'xong', injectable: true, onRun: () => running(), gate: new Promise((ok) => { release = ok; }) });
  await new Promise((ok) => {
    const req = request({ host: '127.0.0.1', port, method: 'POST', path: `/api/chats/${chat.id}/send`, headers: { 'x-acm-token': token, 'content-type': 'application/json' } }, (res) => {
      res.once('data', () => { req.destroy(); ok(); });
    });
    req.on('error', () => {});
    req.end(JSON.stringify({ text: 'việc đầu' }));
  });
  await ran; // the agent is working
  const follow = call('GET', `/api/chats/${chat.id}/stream`);
  try {
    await sleep(30);
    const r = (await call('POST', `/api/chats/${chat.id}/queue`, { body: { text: 'chèn vào' } })).json();
    assert.equal(r.item.inject, true, 'handed to the running agent');
    await sleep(80);
    assert.deepEqual((await call('GET', `/api/chats/${chat.id}`)).json().chat.queued, [], 'taken in: no longer waiting');
  } finally {
    release();
  }
  const events = (await follow).text.trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(events.some((e) => e.type === 'inject' && e.text === 'chèn vào'));
  assert.ok(events.some((e) => e.type === 'queue' && e.queued.length === 0));
  const view = await settled(chat.id);
  assert.deepEqual(view.queued, [], 'nothing left for a next turn');
  const d = (await call('GET', `/api/chats/${chat.id}`)).json();
  assert.deepEqual(d.transcript.filter((e) => e.role === 'user').map((e) => [e.text, Boolean(e.injected)]), [['việc đầu', false], ['chèn vào', true]]);
});

test('after Stop the queue waits for you; queue-send sends it, queueing into an idle chat sends at once', async () => {
  const chat = (await call('POST', '/api/chats', { body: { cwd: process.cwd() } })).json();
  const release = await startGated(chat.id, 'việc dài');
  await call('POST', `/api/chats/${chat.id}/queue`, { body: { text: 'sau đó' } });
  await call('POST', `/api/chats/${chat.id}/abort`);
  release();
  let view = await settled(chat.id);
  await sleep(50);
  view = (await call('GET', `/api/chats/${chat.id}`)).json().chat;
  assert.equal(view.running, false, 'a stopped turn does not send the queue');
  assert.deepEqual(view.queued.map((q) => q.text), ['sau đó']);
  script.push({ text: 'ok' });
  assert.equal((await call('POST', `/api/chats/${chat.id}/queue-send`)).status, 200);
  view = await settled(chat.id);
  assert.deepEqual(view.queued, []);
  assert.equal((await call('POST', `/api/chats/${chat.id}/queue-send`)).status, 404, 'nothing left');
  // the turn ended before the message reached the server: it is sent right away
  script.push({ text: 'ok' });
  const r = (await call('POST', `/api/chats/${chat.id}/queue`, { body: { text: 'muộn' } })).json();
  assert.equal(r.started, true);
  assert.deepEqual(r.queued, []);
  await settled(chat.id);
});

test('"stop and send now" stops the running turn and sends the queue right after', async () => {
  const chat = (await call('POST', '/api/chats', { body: { cwd: process.cwd() } })).json();
  assert.equal((await call('POST', `/api/chats/${chat.id}/queue-send?stop=1`)).status, 404, 'nothing to send');
  const release = await startGated(chat.id, 'việc dài');
  try {
    await call('POST', `/api/chats/${chat.id}/queue`, { body: { text: 'tắt replica' } });
    assert.equal((await call('POST', `/api/chats/${chat.id}/queue-send`)).status, 409, 'without stop=1 it still waits');
    script.push({ text: 'đã tắt' });
    const r = await call('POST', `/api/chats/${chat.id}/queue-send?stop=1`);
    assert.equal(r.status, 200);
    assert.equal(r.json().stopping, true);
  } finally { release(); }
  for (let i = 0; i < 200 && !(await call('GET', `/api/chats/${chat.id}`)).json().transcript.some((e) => e.text === 'tắt replica'); i++) await sleep(25);
  const view = await settled(chat.id);
  assert.deepEqual(view.queued, []);
  const t = (await call('GET', `/api/chats/${chat.id}`)).json().transcript;
  assert.ok(t.some((e) => e.role === 'user' && e.text === 'tắt replica'), 'sent as the next turn');
});

test('a message sent after changing model or browser mid-turn starts a new turn with the new settings', async () => {
  const chat = (await call('POST', '/api/chats', { body: { cwd: process.cwd() } })).json();
  let release;
  let running;
  const ran = new Promise((ok) => { running = ok; });
  script.push({ text: 'xong', injectable: true, onRun: () => running(), gate: new Promise((ok) => { release = ok; }) });
  await new Promise((ok) => {
    const req = request({ host: '127.0.0.1', port, method: 'POST', path: `/api/chats/${chat.id}/send`, headers: { 'x-acm-token': token, 'content-type': 'application/json' } }, (res) => {
      res.once('data', () => { req.destroy(); ok(); });
    });
    req.on('error', () => {});
    req.end(JSON.stringify({ text: 'việc đầu' }));
  });
  await ran;
  let seen = null;
  script.push({ text: 'theo model mới', onRun: (o) => { seen = o.settings.model; } });
  try {
    await call('PATCH', `/api/chats/${chat.id}`, { body: { overrides: { claude: { model: 'haiku' } } } });
    const r = (await call('POST', `/api/chats/${chat.id}/queue`, { body: { text: 'tiếp nhé' } })).json();
    assert.notEqual(r.item.inject, true, 'not handed to the run started with the old model');
  } finally { release(); }
  for (let i = 0; i < 200 && !(await call('GET', `/api/chats/${chat.id}`)).json().transcript.some((e) => e.text === 'tiếp nhé'); i++) await sleep(25);
  const view = await settled(chat.id);
  assert.deepEqual(view.queued, []);
  assert.equal(seen, 'haiku', 'the follow-up ran with the model picked mid-turn');
  await call('PATCH', `/api/chats/${chat.id}`, { body: { overrides: { claude: { model: null } } } });
});

test('history search works through the API', async () => {
  const r = (await call('GET', '/api/history?q=dang%20nhap')).json();
  assert.equal(typeof r.indexed, 'boolean');
});

test('healthz is public; status tracks activity', async () => {
  const r = await call('GET', '/healthz', { auth: false });
  const h = r.json();
  assert.equal(h.app, 'acm');
  assert.match(h.build, /^[0-9a-f]{16}$/, 'which code this backend runs (a newer ACVX replaces it)');
  assert.equal(h.pid, process.pid);
  await call('GET', '/api/overview');
  assert.ok(Date.now() - status().lastSeen < 5000);
});

test('add an account from the UI starts a web login and shows its identity', async () => {
  const bad = await call('POST', '/api/profiles', { body: { name: '../x', provider: 'claude' } });
  assert.equal(bad.status, 400);
  const ov = (await call('POST', '/api/profiles', { body: { name: 'codex-2', provider: 'codex', login: true } })).json();
  const p = ov.profiles.find((x) => x.name === 'codex-2');
  assert.equal(p.loggedIn, false);
  assert.equal(p.loggingIn, true);
  assert.equal(logins.at(-1).name, 'codex-2');
  assert.equal(status().busy, true);
  assert.equal(status().updateBlocked, true);
  // the login window writes auth.json, then exits
  const home = join(process.env.ACM_HOME, 'profiles', 'codex-2');
  const payload = Buffer.from(JSON.stringify({ email: 'b@example.test', 'https://api.openai.com/auth': { chatgpt_plan_type: 'team' } })).toString('base64url');
  writeFileSync(join(home, 'auth.json'), JSON.stringify({ tokens: { id_token: `h.${payload}.s`, access_token: 'x' } }));
  logins.at(-1).onExit(0);
  const after = (await call('GET', '/api/overview')).json().profiles.find((x) => x.name === 'codex-2');
  assert.equal(after.loggedIn, true);
  assert.equal(after.loggingIn, false);
  assert.deepEqual(after.identity, { email: 'b@example.test', org: 'team' });
  assert.equal((await call('DELETE', '/api/profiles/codex-main')).status, 400); // base account is refused
  const removed = (await call('DELETE', '/api/profiles/codex-2')).json();
  assert.ok(!removed.profiles.some((x) => x.name === 'codex-2'));
});

test('app icon is a valid multi-size .ico', () => {
  const ico = makeIco();
  assert.equal(ico.readUInt16LE(2), 1);
  const n = ico.readUInt16LE(4);
  assert.equal(n, 6);
  assert.equal(ico.readUInt8(6), 16); // first entry: 16 px for the tray
  const last = 6 + 16 * (n - 1);
  assert.equal(ico.readUInt32LE(last + 12) + ico.readUInt32LE(last + 8), ico.length);
});

test('model lists: Codex catalogue from models_cache.json, effort clamped to the model', async () => {
  writeFileSync(join(process.env.ACM_CODEX_BASE, 'models_cache.json'), JSON.stringify({ models: [
    { slug: 'gpt-big', display_name: 'GPT Big', visibility: 'list', supported_reasoning_levels: [{ effort: 'low' }, { effort: 'max' }, { effort: 'ultra' }] },
    { slug: 'gpt-small', display_name: 'GPT Small', visibility: 'list', supported_reasoning_levels: [{ effort: 'low' }, { effort: 'medium' }, { effort: 'high' }] },
    { slug: 'gpt-hidden', visibility: 'hide', supported_reasoning_levels: [] },
  ] }));
  const ov = (await call('GET', '/api/overview')).json();
  assert.deepEqual(ov.models.codex.map((m) => m.id), ['gpt-big', 'gpt-small']);
  assert.ok(ov.models.claude.some((m) => m.id === 'opus'));
  assert.ok(ov.providers.codex.efforts.includes('ultra'));
  const chat = (await call('POST', '/api/chats', { body: { cwd: process.cwd() } })).json();
  await call('PATCH', `/api/chats/${chat.id}`, { body: { profile: 'codex-main', overrides: { codex: { model: 'gpt-small', effort: 'ultra' } } } });
  const r = (await call('GET', `/api/chats/${chat.id}`)).json();
  assert.equal(r.chat.next.model, 'gpt-small');
  assert.equal(r.chat.next.effort, 'high'); // gpt-small stops at high
});

test('rename an account: config, quota state, pool order and chats follow; login folder stays', async () => {
  const cfg = loadConfig();
  cfg.pool.order = ['claude-main', 'codex-main'];
  saveConfig(cfg);
  const home = loadConfig().profiles['codex-main'].home;
  const chat = (await call('POST', '/api/chats', { body: { cwd: process.cwd() } })).json();
  await call('PATCH', `/api/chats/${chat.id}`, { body: { profile: 'codex-main' } });
  assert.equal((await call('POST', '/api/profiles/codex-main/rename', { body: { name: 'bad name!' } })).status, 400);
  assert.equal((await call('POST', '/api/profiles/codex-main/rename', { body: { name: 'claude-main' } })).status, 400);
  const ov = (await call('POST', '/api/profiles/codex-main/rename', { body: { name: 'codex-work' } })).json();
  assert.ok(ov.profiles.some((p) => p.name === 'codex-work' && p.base));
  assert.ok(!ov.profiles.some((p) => p.name === 'codex-main'));
  const after = loadConfig();
  assert.equal(after.profiles['codex-work'].home, home);
  assert.deepEqual(after.pool.order, ['claude-main', 'codex-work']);
  assert.equal((await call('GET', `/api/chats/${chat.id}`)).json().chat.current, 'codex-work');
  await call('POST', '/api/profiles/codex-work/rename', { body: { name: 'codex-main' } });
});

test('team mode in settings: auto lets the planner hand a small message to one agent; /solo skips the team', async () => {
  assert.equal((await call('PATCH', '/api/team', { body: { mode: 'sometimes' } })).status, 400);
  assert.equal((await call('PATCH', '/api/team', { body: { preset: 'nope' } })).status, 400);
  const ov = (await call('PATCH', '/api/team', { body: { mode: 'auto', preset: 'web' } })).json();
  assert.deepEqual(ov.team, { mode: 'auto', preset: 'web' });
  try {
    const chat = (await call('POST', '/api/chats', { body: { cwd: process.cwd() } })).json();
    const view = (await call('GET', `/api/chats/${chat.id}`)).json().chat;
    assert.equal(view.team.mode, 'inherit');
    assert.equal(view.team.effective, 'auto');
    assert.ok(view.team.roles.some((r) => r.id === 'artist'), 'starts from the template chosen in settings');
    // the planner answers {"simple":true}, then one agent does the message as a normal turn
    script.length = 0;
    script.push({ text: '```json\n{"simple":true}\n```' }, { text: 'câu trả lời' });
    const res = await call('POST', `/api/chats/${chat.id}/send`, { body: { text: 'giải thích hàm này' } });
    const events = res.text.trim().split('\n').map((l) => JSON.parse(l));
    assert.ok(events.some((e) => e.type === 'team' && e.phase === 'plan' && e.status === 'skipped'));
    assert.equal(events.at(-1).result.ok, true);
    let tr = (await call('GET', `/api/chats/${chat.id}`)).json().transcript;
    assert.equal(tr.at(-1).text, 'câu trả lời');
    // /solo: straight to one agent, the prefix is not part of the message
    script.push({ text: 'một mình' });
    await call('POST', `/api/chats/${chat.id}/send`, { body: { text: '/solo sửa typo' } });
    tr = (await call('GET', `/api/chats/${chat.id}`)).json().transcript;
    assert.equal(tr.at(-2).text, 'sửa typo');
    assert.equal(tr.at(-1).text, 'một mình');
    assert.equal(script.length, 0);
    // a chat's own choice wins over settings
    const patched = (await call('PATCH', `/api/chats/${chat.id}`, { body: { team: { mode: 'off' } } })).json().chat;
    assert.equal(patched.team.effective, 'off');
    assert.equal((await call('PATCH', `/api/chats/${chat.id}`, { body: { team: { mode: 'x' } } })).status, 400);
  } finally {
    await call('PATCH', '/api/team', { body: { mode: 'off', preset: 'default' } });
  }
});

test('gemini accounts are API-key only: no key is refused, a key turns Google sign-in off', async () => {
  const { readFileSync } = await import('node:fs');
  const noKey = await call('POST', '/api/profiles', { body: { name: 'gem-nokey', kind: 'gemini', login: true } });
  assert.equal(noKey.status, 400);
  assert.match(noKey.text, /API key/);
  assert.match(noKey.text, /Antigravity/);
  const ok = await call('POST', '/api/profiles', { body: { name: 'gem-key', kind: 'gemini', apiKey: 'AIza-test', login: true } });
  assert.equal(ok.status, 200);
  const p = ok.json().profiles.find((x) => x.name === 'gem-key');
  assert.equal(p.hasKey, true);
  assert.equal(p.loggedIn, true);
  assert.ok(!logins.some((l) => l.name === 'gem-key'), 'no sign-in window for a key account');
  const home = loadConfig().profiles['gem-key'].home;
  assert.equal(JSON.parse(readFileSync(join(home, 'settings.json'), 'utf8')).security.auth.selectedType, 'gemini-api-key');
  const kind = ok.json().kinds.find((k) => k.id === 'gemini');
  assert.equal(kind.auth, 'key');
});

test('Rẽ nhánh (and what the branch endpoint does for a message that is sent again): a new chat with the earlier messages, the old one untouched, a new agent session given them', async () => {
  const chat = (await call('POST', '/api/chats', { body: { cwd: process.cwd() } })).json();
  for (const [text, reply] of [['tin một', 'đáp một'], ['tin hai', 'đáp hai']]) {
    script.push({ text: reply });
    await call('POST', `/api/chats/${chat.id}/send`, { body: { text } });
  }
  const { transcript } = (await call('GET', `/api/chats/${chat.id}`)).json();
  assert.deepEqual(transcript.map((e) => e.role), ['user', 'assistant', 'user', 'assistant']);
  const branch = (at, keep, ts = transcript[at].ts) => call('POST', `/api/chats/${chat.id}/branch`, { body: { at, ts, keep } });

  // a message that is not yours, or not the one the page showed, is refused
  assert.equal((await branch(1, 'before')).status, 409);
  assert.equal((await branch(2, 'before', '2000-01-01T00:00:00.000Z')).status, 409);
  assert.equal((await branch(9, 'before', 'x')).status, 409);

  // Rẽ nhánh from your first message keeps it and its reply
  const fork = (await branch(0, 'reply')).json();
  assert.notEqual(fork.chat.id, chat.id);
  assert.deepEqual((await call('GET', `/api/chats/${fork.chat.id}`)).json().transcript.map((e) => e.text), ['tin một', 'đáp một']);

  // from before the second (the page's own Thử lại / Sửa stay in the chat: see below): the branch holds what came before, and the message comes back to be sent
  const retry = (await branch(2, 'before')).json();
  assert.equal(retry.message.text, 'tin hai');
  assert.equal(retry.chat.cwd, chat.cwd);
  assert.deepEqual((await call('GET', `/api/chats/${retry.chat.id}`)).json().transcript.map((e) => e.text), ['tin một', 'đáp một']);
  let seen;
  script.push({ text: 'đáp mới', onRun: (opts) => { seen = opts; } });
  await call('POST', `/api/chats/${retry.chat.id}/send`, { body: { text: 'tin hai, đã sửa' } });
  assert.ok(!seen.vendorSessionId, 'the branch starts a new agent session');
  assert.match(seen.prompt, /tin một/, 'and the agent is given the earlier messages');
  assert.match(seen.prompt, /tin hai, đã sửa/);
  assert.deepEqual((await call('GET', `/api/chats/${retry.chat.id}`)).json().transcript.map((e) => e.text), ['tin một', 'đáp một', 'tin hai, đã sửa', 'đáp mới']);

  // the chat it came from is as it was
  assert.deepEqual((await call('GET', `/api/chats/${chat.id}`)).json().transcript.map((e) => e.text), ['tin một', 'đáp một', 'tin hai', 'đáp hai']);
});

/** A chat with the exchanges `said` ([yours, the reply]); `more(n)`: what else the stand-in CLI says of turn n. */
async function chatOf(said, more = () => ({})) {
  const chat = (await call('POST', '/api/chats', { body: { cwd: process.cwd() } })).json();
  const seen = []; // what each turn was started with
  const say = async (text, reply, { rewind, result = more(seen.length + 1) } = {}) => {
    script.push({ text: reply, onRun: (opts) => seen.push(opts), result: () => result });
    return call('POST', `/api/chats/${chat.id}/send`, { body: { text, ...(rewind ? { rewind } : {}) } });
  };
  for (const [text, reply] of said) await say(text, reply);
  const read = async () => (await call('GET', `/api/chats/${chat.id}`)).json().transcript;
  const vendor = () => Object.values(loadChat(loadConfig(), chat.id).vendors)[0];
  return { chat, seen, say, read, vendor };
}
const THREE = [['tin một', 'đáp một'], ['tin hai', 'đáp hai'], ['tin ba', 'đáp ba']];

test('Thử lại / Sửa in the chat itself: it goes back to before the message, which is sent again there', async () => {
  const { chat, seen, say, read } = await chatOf(THREE);
  const was = await read();
  // not your message, not the one the page showed, none at all: refused, and nothing leaves the chat
  for (const rewind of [{ at: 1, ts: was[1].ts }, { at: 2, ts: '2000-01-01T00:00:00.000Z' }, { at: 9, ts: 'x' }, { at: '2', ts: was[2].ts }, 'x']) {
    assert.equal((await say('tin hai, đã sửa', 'không', { rewind })).status, 409, JSON.stringify(rewind));
    script.pop();
  }
  assert.deepEqual([(await read()).length, seen.length, readRewound(loadConfig(), chat.id).length], [6, 3, 0]);

  // Sửa of the second message
  const sent = await say('tin hai, đã sửa', 'đáp mới', { rewind: { at: 2, ts: was[2].ts } });
  assert.equal(sent.status, 200);
  assert.deepEqual((await read()).map((e) => e.text), ['tin một', 'đáp một', 'tin hai, đã sửa', 'đáp mới']);
  // a page that shows this chat elsewhere is told where it went back to
  assert.deepEqual(sent.text.trim().split('\n').map((l) => JSON.parse(l)).filter((e) => e.type === 'rewound').map((e) => e.at), [2]);
  // the stand-in CLI keeps no mark of a turn, like one that cannot take its session back: a new session, given what stays
  assert.equal(seen.at(-1).vendorSessionId, null);
  assert.equal(seen.at(-1).rewind, undefined);
  assert.match(seen.at(-1).prompt, /tin một/);
  assert.match(seen.at(-1).prompt, /tin hai, đã sửa/);
  assert.doesNotMatch(seen.at(-1).prompt, /đáp hai|tin ba/, 'nothing of what left the chat');
  // what left it is kept beside it
  assert.deepEqual(readRewound(loadConfig(), chat.id).map((r) => [r.from, r.entries.map((e) => e.text)]), [[2, ['tin hai', 'đáp hai', 'tin ba', 'đáp ba']]]);

  // Thử lại of the very first message: the chat begins again
  const now = await read();
  assert.equal((await say('tin một', 'đáp đầu', { rewind: { at: 0, ts: now[0].ts } })).status, 200);
  assert.deepEqual((await read()).map((e) => e.text), ['tin một', 'đáp đầu']);
  assert.equal(seen.at(-1).vendorSessionId, null);
  assert.doesNotMatch(seen.at(-1).prompt, /đáp một|đã sửa/);
});

test('Thử lại / Sửa: an agent whose CLI keeps a mark of each turn is resumed in its own session, taken back to before that turn', async () => {
  const { chat, seen, say, read, vendor } = await chatOf(THREE, (n) => ({ mark: `m${n}` }));
  const was = await read();
  const session = vendor().id;
  assert.deepEqual(was.filter((e) => e.role === 'user').map((e) => e.native.map((n) => [n.id, n.mark, n.seen])), [[[session, 'm1', undefined]], [[session, 'm2', 2]], [[session, 'm3', 4]]]);

  // Thử lại of the third: the same session, taken back to before the turn it began with; it knows the rest already
  await say('tin ba', 'đáp ba mới', { rewind: { at: 4, ts: was[4].ts }, result: { mark: 'm4', rewound: true } });
  assert.deepEqual([seen.at(-1).vendorSessionId, seen.at(-1).rewind], [session, { before: 'm3' }]);
  assert.doesNotMatch(seen.at(-1).prompt, /tin một|tin hai/, 'not told again what its session holds');
  assert.deepEqual([vendor().id, vendor().synced, vendor().rewind], [session, 6, undefined]);
  assert.deepEqual((await read()).map((e) => e.text), ['tin một', 'đáp một', 'tin hai', 'đáp hai', 'tin ba', 'đáp ba mới']);

  // Stop before the CLI got as far as taking the session back: that is still to be done, by the next turn
  let now = await read();
  await say('tin ba, lần ba', '', { rewind: { at: 4, ts: now[4].ts }, result: { ok: false, text: '', error: { kind: 'aborted', message: 'Đã dừng' } } });
  assert.deepEqual([vendor().id, vendor().rewind, vendor().synced], [session, { before: 'm4' }, 4]);
  await say('tiếp', 'đáp tiếp', { result: { mark: 'm5', rewound: true } });
  assert.deepEqual(seen.at(-1).rewind, { before: 'm4' });
  assert.match(seen.at(-1).prompt, /tin ba, lần ba/, 'what the chat has and the session never got is told');
  assert.equal(vendor().rewind, undefined);

  // The CLI says it cannot take this session back (an older one): the session is let go, the turn goes on in a new one
  now = await read();
  const at = now.findLastIndex((e) => e.role === 'user');
  script.push({ onRun: (opts) => seen.push(opts), result: () => ({ ok: false, text: '', cannotRewind: true, error: { kind: 'resume-missing', message: 'cannot' } }) });
  await say('tiếp, đã sửa', 'đáp cuối', { rewind: { at, ts: now[at].ts }, result: { mark: 'm6' } });
  assert.deepEqual([seen.at(-2).vendorSessionId, seen.at(-2).rewind, seen.at(-1).vendorSessionId, seen.at(-1).rewind], [session, { before: 'm5' }, null, undefined]);
  assert.match(seen.at(-1).prompt, /tin một/, 'the new session is given what stays');
  const last = (await read()).at(-1);
  assert.deepEqual([last.text, last.retries, last.cut], ['đáp cuối', undefined, undefined], 'no failed try is counted: nothing was sent');

  // back to the first message: the session began with that turn, there is nothing before it to go back to
  now = await read();
  await say('tin một', 'đáp đầu', { rewind: { at: 0, ts: now[0].ts }, result: { mark: 'm7' } });
  assert.deepEqual([seen.at(-1).vendorSessionId, seen.at(-1).rewind], [null, undefined]);
  assert.equal(readRewound(loadConfig(), chat.id).length, 4);
});

test('Thử lại / Sửa: an agent that goes on in a fork of its session (Codex) is taken back to before a turn from before the fork too', async () => {
  const { seen, say, read, vendor } = await chatOf(THREE, (n) => ({ mark: `m${n}` }));
  const was = await read();
  const thread = vendor().id;
  // Thử lại of the third: the chat goes on in a fork of the thread, another session. Where it came from is written down
  await say('tin ba', 'đáp ba mới', { rewind: { at: 4, ts: was[4].ts }, result: { mark: 'f3', rewound: true, vendorSessionId: 'fork-1' } });
  assert.deepEqual([seen.at(-1).vendorSessionId, seen.at(-1).rewind], [thread, { before: 'm3' }]);
  assert.deepEqual([vendor().id, vendor().synced, vendor().rewind], ['fork-1', 6, undefined]);
  let now = await read();
  assert.deepEqual(now[4].native.map((n) => [n.id, n.mark, n.seen, n.of]), [['fork-1', 'f3', 4, thread]]);

  // Sửa of the second, which was said in the thread: the fork holds that turn under the id it had there
  await say('tin hai, đã sửa', 'đáp hai mới', { rewind: { at: 2, ts: now[2].ts }, result: { mark: 'g2', rewound: true, vendorSessionId: 'fork-2' } });
  assert.deepEqual([seen.at(-1).vendorSessionId, seen.at(-1).rewind], ['fork-1', { before: 'm2' }]);
  assert.doesNotMatch(seen.at(-1).prompt, /tin một/, 'not told again what its session holds');
  assert.deepEqual([vendor().id, vendor().synced], ['fork-2', 4]);
  now = await read();
  assert.deepEqual(now[2].native.map((n) => [n.id, n.mark, n.seen, n.of]), [['fork-2', 'g2', 2, 'fork-1']]);

  // A fork was made, and you stopped the turn before it began: nothing says which turn of the fork that was. One more
  // turn there, then Sửa of the second message again: taken back to before the only turn of it that is known, that
  // session would still hold the second message. It is let go, and a new one is given what stays.
  await say('tin ba', '', { result: { ok: false, text: '', rewound: true, vendorSessionId: 'fork-3', error: { kind: 'aborted', message: 'Đã dừng' } }, rewind: { at: 2, ts: now[2].ts } });
  assert.deepEqual([seen.at(-1).vendorSessionId, seen.at(-1).rewind, vendor().id, vendor().rewind], ['fork-2', { before: 'g2' }, 'fork-3', undefined]);
  await say('tin bốn', 'đáp bốn', { result: { mark: 'h4' } });
  assert.deepEqual([seen.at(-1).vendorSessionId, seen.at(-1).rewind], ['fork-3', undefined]);
  now = await read();
  const at = now.findIndex((e) => e.role === 'user' && e.text === 'tin ba');
  assert.equal(now[at].native, undefined);
  await say('tin ba, đã sửa', 'đáp cuối', { rewind: { at, ts: now[at].ts }, result: { mark: 'n1' } });
  assert.deepEqual([seen.at(-1).vendorSessionId, seen.at(-1).rewind], [null, undefined]);
  assert.match(seen.at(-1).prompt, /tin một/, 'the new session is given what stays');
  assert.deepEqual((await read()).map((e) => e.text), ['tin một', 'đáp một', 'tin ba, đã sửa', 'đáp cuối']);
});

test('Thử lại / Sửa is refused while the chat runs a turn, and nothing leaves it', async () => {
  const { chat, say, read } = await chatOf(THREE.slice(0, 1));
  const [first] = await read();
  let open;
  const called = Promise.withResolvers();
  script.push({ text: 'đáp hai', onRun: () => called.resolve(), gate: new Promise((ok) => { open = ok; }) });
  const running = call('POST', `/api/chats/${chat.id}/send`, { body: { text: 'tin hai' } });
  await called.promise;
  assert.equal((await say('tin một', 'không', { rewind: { at: 0, ts: first.ts } })).status, 409);
  script.pop();
  open();
  await running;
  assert.deepEqual((await read()).map((e) => e.text), ['tin một', 'đáp một', 'tin hai', 'đáp hai']);
  assert.deepEqual(readRewound(loadConfig(), chat.id), []);
});

// On Windows a file that is open cannot be given another file's place, and "Thử lại" / "Sửa" gives the history a new
// file. Who reads it at that moment is most often ACVX itself: the second copy of the chat, made right after a turn
// (chat-copies.mjs). The readers of these tests are in this very program too, as that one is.
const onlyWindows = { skip: process.platform !== 'win32' && 'here a file that is open is replaced all the same' };
const leftovers = (chat) => readdirSync(dirname(chatPaths(loadConfig(), chat.id).transcript)).filter((f) => f.includes('.acm-tmp-'));

test('Thử lại / Sửa while the history is still being read (its second copy, just after a turn): it is sent once the reader lets go', async () => {
  const { chat, say, read } = await chatOf(THREE.slice(0, 2));
  const was = await read();
  const reader = await open(chatPaths(loadConfig(), chat.id).transcript, 'r');
  const letGo = setTimeout(() => reader.close(), 250);
  try {
    const sent = await say('tin hai, đã sửa', 'đáp mới', { rewind: { at: 2, ts: was[2].ts } });
    assert.equal(sent.status, 200, sent.text.slice(0, 300));
  } finally {
    clearTimeout(letGo);
    await reader.close();
  }
  assert.deepEqual((await read()).map((e) => e.text), ['tin một', 'đáp một', 'tin hai, đã sửa', 'đáp mới']);
  // what left the chat is kept once, however many attempts it took, and no attempt left a file
  assert.deepEqual(readRewound(loadConfig(), chat.id).map((r) => r.entries.map((e) => e.text)), [['tin hai', 'đáp hai']]);
  assert.deepEqual(leftovers(chat), []);
});

test('Thử lại / Sửa while a reader keeps the history open: refused with what is the matter, nothing leaves the chat, and it works once the reader is gone', onlyWindows, async () => {
  const { chat, say, read } = await chatOf(THREE.slice(0, 2));
  const was = await read();
  const reader = await open(chatPaths(loadConfig(), chat.id).transcript, 'r');
  try {
    const refused = await say('tin hai, đã sửa', 'không', { rewind: { at: 2, ts: was[2].ts } });
    script.pop();
    assert.equal(refused.status, 409, refused.text.slice(0, 300));
    // not "check the free disk space": the disk is not what is the matter
    assert.match(refused.json().error, /^Chưa gửi lại được: tệp lịch sử của chat này đang được mở ở nơi khác nên chưa thay được \(E[A-Z]+\)/);
    assert.deepEqual((await read()).map((e) => e.text), ['tin một', 'đáp một', 'tin hai', 'đáp hai']);
    assert.deepEqual(readRewound(loadConfig(), chat.id), []);
    assert.deepEqual(leftovers(chat), []);
  } finally {
    await reader.close();
  }
  assert.equal((await say('tin hai, đã sửa', 'đáp mới', { rewind: { at: 2, ts: was[2].ts } })).status, 200);
  assert.deepEqual((await read()).map((e) => e.text), ['tin một', 'đáp một', 'tin hai, đã sửa', 'đáp mới']);
  assert.equal(readRewound(loadConfig(), chat.id).length, 1);
});

test('Thử lại / Sửa that waits for a reader, and another turn takes the chat meanwhile: refused like any message to a chat that runs', onlyWindows, async () => {
  const { chat, read } = await chatOf(THREE.slice(0, 1));
  const [first] = await read();
  const reader = await open(chatPaths(loadConfig(), chat.id).transcript, 'r');
  let go;
  const called = Promise.withResolvers();
  script.push({ text: 'đáp hai', onRun: () => called.resolve(), gate: new Promise((ok) => { go = ok; }) });
  try {
    const waiting = call('POST', `/api/chats/${chat.id}/send`, { body: { text: 'tin một', rewind: { at: 0, ts: first.ts } } });
    await new Promise((ok) => setTimeout(ok, 60)); // it has tried and waits for the reader
    const running = call('POST', `/api/chats/${chat.id}/send`, { body: { text: 'tin hai' } });
    await called.promise;
    const refused = await waiting;
    assert.equal(refused.status, 409, refused.text.slice(0, 300));
    assert.match(refused.json().error, /đang chạy một lượt khác/);
    go();
    await running;
  } finally {
    go();
    await reader.close();
  }
  assert.deepEqual((await read()).map((e) => e.text), ['tin một', 'đáp một', 'tin hai', 'đáp hai']);
  assert.deepEqual(readRewound(loadConfig(), chat.id), []);
});
