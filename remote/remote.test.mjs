import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { makeSandbox, silent } from '../test/helpers.mjs';
import { initAcm } from '../src/profiles.mjs';
import { appendChatTranscript, createChat, loadChat, readChatTranscript, readQueue, saveChat, writeQueue } from '../src/chats.mjs';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { createAcmServer } from '../src/web/server.mjs';
import { desktopRemote } from './desktop.mjs';
import { createRelay } from './relay.mjs';
import { localTunnel } from './tunnel.mjs';
import { identify } from '../src/proc-tree.mjs';
import { remoteImage, subscriptionOf, webPush } from './capabilities.mjs';
import { saveAttachment } from '../src/attachments.mjs';
import { agree, endpoint, identity, importKey, inviteRoom, nonce, open, seal } from './public/wire.js';

test('local tunnel only supplies its key to the matching origin on explicit request', async t => {
  const { root, env } = makeSandbox();
  const dir = join(root, 'ACVX', 'relay');
  mkdirSync(dir, { recursive: true });
  const url = 'https://demo.trycloudflare.com';
  const key = randomBytes(32).toString('hex');
  writeFileSync(join(dir, 'relay.json'), '\uFEFF' + JSON.stringify({ url, relayPid: process.pid, tunnelPid: process.pid }));
  writeFileSync(join(dir, 'relay-token.txt'), key);
  const remote = desktopRemote({ env: { ...env, LOCALAPPDATA: root }, describe() { throw Error('validated'); } });
  t.after(() => remote.close());
  assert.equal(remote.state().localOrigin, url);
  assert.ok(!JSON.stringify(remote.state()).includes(key));
  await assert.rejects(remote.command('pair', { origin: url }), /Relay/);
  await assert.rejects(remote.command('pair', { origin: 'https://other.trycloudflare.com', useLocal: true }), /Relay/);
  await assert.rejects(remote.command('pair', { origin: url, useLocal: true }), /validated/);
  writeFileSync(join(dir, 'relay.json'), '{');
  assert.equal(remote.state().localOrigin, undefined);
});

test('built-in phone access reports, stops and remembers its switch without exposing the key', async t => {
  const { root, env } = makeSandbox();
  const dir = join(root, 'ACVX', 'relay');
  mkdirSync(dir, { recursive: true });
  const url = 'https://demo.trycloudflare.com';
  writeFileSync(join(dir, 'relay-token.txt'), randomBytes(32).toString('base64url'));
  // a relay.json written by the older start.ps1 (no "enabled") whose processes are running
  writeFileSync(join(dir, 'relay.json'), JSON.stringify({ url, relayPid: process.pid, tunnelPid: process.pid }));
  const tunnel = localTunnel({ env: { ...env, LOCALAPPDATA: root } });
  assert.deepEqual([tunnel.status().running, tunnel.status().enabled, tunnel.status().origin], [true, true, url]);
  // processes gone (reboot): off, and autostart does nothing because the user never switched it on here
  writeFileSync(join(dir, 'relay.json'), JSON.stringify({ url, relayPid: 2 ** 31 - 2, tunnelPid: 2 ** 31 - 2 }));
  assert.deepEqual([tunnel.status().running, tunnel.status().enabled], [false, false]);
  tunnel.autostart();
  assert.equal(tunnel.status().starting, false);
  const remote = desktopRemote({ env: { ...env, LOCALAPPDATA: root }, describe() { throw Error('unused'); } });
  t.after(() => remote.close());
  const state = await remote.command('tunnel-stop');
  assert.deepEqual(state.tunnel, { running: false, starting: false, phase: '', error: null, warning: null, domain: null, origin: undefined, enabled: false });
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'relay.json'), 'utf8')), { enabled: false });
  assert.ok(!JSON.stringify(state).includes(readFileSync(join(dir, 'relay-token.txt'), 'utf8')));
});

test('C01-02, F10-01, 02, 04: switching phone access off ends its two programs when they are proven to be the ones on record, and never another program', { timeout: 120_000 }, async t => {
  const { root, env } = makeSandbox();
  const dir = join(root, 'ACVX', 'relay');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'relay-token.txt'), randomBytes(32).toString('base64url'));
  const here = { ...env, LOCALAPPDATA: root };
  // stand-ins this test starts itself. The tunnel is the program in ACVX's own folder (a node under that name);
  // the relay is a node that was given ACVX's relay.mjs; another program is a node that was given neither.
  const exe = join(dir, process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
  copyFileSync(process.execPath, exe); // a file of its own: a link would be the very same program as node
  if (process.platform !== 'win32') chmodSync(exe, 0o755);
  const RELAY = fileURLToPath(new URL('relay.mjs', import.meta.url));
  const idle = 'setInterval(() => {}, 1000)';
  const kids = [];
  t.after(() => kids.forEach(k => k.kill()));
  const start = (file, ...args) => { const k = spawn(file, ['-e', idle, ...args], { stdio: 'ignore', windowsHide: true }); kids.push(k); k.ended = new Promise(ok => k.once('exit', () => ok('ended'))); return k; };
  const tunnel = () => start(exe, '--', 'tunnel', '--no-autoupdate');
  const relay = () => start(process.execPath, RELAY);
  const other = () => start(process.execPath);
  const there = async (...list) => { await delay(300); return list.map(k => k.exitCode === null && k.signalCode === null); }; // one that was ended is told a moment later
  const ids = async (...list) => { const now = await identify(list.map(k => k.pid)); return list.map(k => now.get(k.pid).id); };
  // as ACVX writes it now (with the moment each began), and as ACVX up to 2.0 wrote it (without)
  const record = (r, tn, more = {}) => writeFileSync(join(dir, 'relay.json'), JSON.stringify({ enabled: true, url: 'https://demo.trycloudflare.com', port: 8787, relayPid: r.pid, tunnelPid: tn.pid, startedAt: new Date().toISOString(), ...more }));
  const stamped = async (r, tn, change = x => x) => { const [a, b] = await ids(r, tn); record(r, tn, { relay: { id: change(a), script: RELAY }, tunnel: { id: change(b) } }); };
  const off = async (o = {}) => { const said = await localTunnel({ env: here, ...o }).stop(); return [said.enabled, said.running, said.error]; };

  // F10-01: the numbers and the moments are right, the programs are not what ACVX runs: never ended
  const [o1, o2] = [other(), other()];
  await stamped(o1, o2);
  assert.deepEqual([...await off(), ...await there(o1, o2)], [false, false, null, true, true]);
  // F10-02: a record of ACVX up to 2.0, and other programs that began in the minutes before it: the time alone proves nothing
  record(o1, o2);
  assert.deepEqual([...await off(), ...await there(o1, o2)], [false, false, null, true, true]);

  // which programs run cannot be read: nothing is ended, it says so, and it is shown as still on
  const [r1, t1] = [relay(), tunnel()];
  await stamped(r1, t1);
  let [enabled, running, error] = await off({ who: async () => { throw Error('no list'); } });
  assert.match(error, /^Không thể xác nhận tiến trình truy cập từ xa thuộc ACVX\. Tiến trình được giữ nguyên để tránh đóng nhầm chương trình\./);
  assert.ok(error.includes(String(r1.pid)) && error.includes(String(t1.pid)), 'which ones, so that you can look yourself');
  assert.deepEqual([enabled, running, ...await there(r1, t1)], [true, true, true, true]);
  // what they run cannot be read (another user's, say): the same
  const real = await identify([r1.pid, t1.pid]);
  [enabled, running, error] = await off({ who: async () => new Map([...real].map(([pid, p]) => [pid, { ...p, exe: null, args: null, line: null }])) });
  assert.match(error, /^Không thể xác nhận/);
  assert.deepEqual([enabled, ...await there(r1, t1)], [true, true, true]);

  // F10-04: started by an ACVX that has been closed since, and on record with the moment they began: ended
  assert.deepEqual([...await off(), await r1.ended, await t1.ended], [false, false, null, 'ended', 'ended']);
  // the same for a record of ACVX up to 2.0: they run ACVX's programs and began right before it was written
  const [r2, t2] = [relay(), tunnel()];
  record(r2, t2);
  assert.deepEqual([...await off(), await r2.ended, await t2.ended], [false, false, null, 'ended', 'ended']);

  // the computer was restarted, and the same programs happen to have those numbers: they began at another moment
  const [r3, t3] = [relay(), tunnel()];
  await stamped(r3, t3, id => `${id}0`);
  assert.deepEqual([...await off(), ...await there(r3, t3)], [false, false, null, true, true]);
  // on record from yesterday, without the moment: these began long after it
  record(r3, t3, { startedAt: new Date(Date.now() - 24 * 3600_000).toISOString() });
  assert.deepEqual([...await off(), ...await there(r3, t3)], [false, false, null, true, true]);
  // a relay.mjs somewhere else may be ACVX's from before it was moved: not known, so it is kept and said
  const moved = start(process.execPath, join(root, 'older', 'relay.mjs'));
  record(moved, t3);
  [enabled, running, error] = await off();
  assert.match(error, /^Không thể xác nhận/);
  assert.ok(error.includes(String(moved.pid)) && !error.includes(String(t3.pid)));
  assert.deepEqual([enabled, ...await there(moved, t3)], [true, true, true]);
});

test('own domain is optional, validated, keeps its token private and becomes the local relay origin', async t => {
  const { root, env } = makeSandbox();
  const dir = join(root, 'ACVX', 'relay');
  mkdirSync(dir, { recursive: true });
  const tunnelToken = Buffer.from(JSON.stringify({ a: 'acct', t: 'tunnel-id', s: randomBytes(32).toString('base64') })).toString('base64');
  const relayKey = randomBytes(32).toString('base64url');
  writeFileSync(join(dir, 'relay-token.txt'), relayKey);
  const remote = desktopRemote({ env: { ...env, LOCALAPPDATA: root }, describe() { throw Error('unused'); } });
  t.after(() => remote.close());
  assert.equal(remote.state().tunnel.domain, null);
  await assert.rejects(remote.command('tunnel-domain', { origin: 'http://acvx.example.com', token: tunnelToken }), /https:/);
  await assert.rejects(remote.command('tunnel-domain', { origin: 'https://acvx.example.com/path', token: tunnelToken }), /https:/);
  await assert.rejects(remote.command('tunnel-domain', { origin: 'https://x.trycloudflare.com', token: tunnelToken }), /trycloudflare/);
  await assert.rejects(remote.command('tunnel-domain', { origin: 'https://acvx.example.com', token: 'not-a-token' }), /token/);
  const saved = await remote.command('tunnel-domain', { origin: 'https://ACVX.example.com/', token: tunnelToken });
  assert.deepEqual(saved.tunnel.domain, { origin: 'https://acvx.example.com', port: 8787 });
  assert.equal(saved.tunnel.running, false, 'saving while off does not start anything');
  assert.ok(!JSON.stringify(saved).includes(tunnelToken) && !JSON.stringify(saved).includes(relayKey));
  // a blank token keeps the saved one when only the address changes
  const moved = await remote.command('tunnel-domain', { origin: 'https://phone.example.com', token: '' });
  assert.equal(moved.tunnel.domain.origin, 'https://phone.example.com');
  assert.equal(readFileSync(join(dir, 'tunnel-token.txt'), 'utf8'), tunnelToken);
  // a running named tunnel is the relay the pairing form fills in
  writeFileSync(join(dir, 'relay.json'), JSON.stringify({ enabled: true, url: 'https://phone.example.com', relayPid: process.pid, tunnelPid: process.pid }));
  assert.equal(remote.state().localOrigin, 'https://phone.example.com');
  assert.equal(remote.state().tunnel.running, true);
  // an address that is neither the domain nor a quick tunnel is never trusted
  writeFileSync(join(dir, 'relay.json'), JSON.stringify({ enabled: true, url: 'https://evil.example.com', relayPid: process.pid, tunnelPid: process.pid }));
  assert.equal(remote.state().localOrigin, undefined);
  // clearing goes back to the default quick tunnel (relay.json off so nothing restarts in the test)
  writeFileSync(join(dir, 'relay.json'), JSON.stringify({ enabled: false }));
  const cleared = await remote.command('tunnel-domain', { origin: '' });
  assert.equal(cleared.tunnel.domain, null);
  assert.ok(!existsSync(join(dir, 'tunnel-token.txt')));
});

async function serve(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  return 'http://127.0.0.1:' + server.address().port;
}
async function wait(check) {
  for (let i = 0; i < 100; i++) {
    const value = await check();
    if (value) return value;
    await delay(30);
  }
  assert.fail('Timed out waiting for state');
}
async function dial(t, origin, room) {
  const socket = new WebSocket(endpoint(origin, room, 'phone'));
  t.after(() => socket.close());
  await once(socket, 'open');
  return socket;
}
async function setup(t, relayToken) {
  const { root, env } = makeSandbox();
  const cfg = initAcm({ log: silent });
  const chat = createChat(cfg, { cwd: root, title: 'Demo', profile: 'codex-main' });
  appendChatTranscript(cfg, chat.id, [{ role: 'user', text: 'hello', attachments: [{ path: 'SECRET' }] }]);
  const other = createChat(cfg, { cwd: root, title: 'SECRET' });
  const calls = [], decisions = [], uploads = [];
  const app = createAcmServer({ env, runTurn: async opts => {
    calls.push(opts.prompt);
    uploads.push(opts.attachments);
    if (opts.prompt.includes('approval-fixture-123')) {
      for (const command of ['echo demo', 'echo again', 'x'.repeat(6010)]) {
        const result = await fetch(opts.approval.url, {
          method: 'POST', headers: { 'x-acm-approve-token': opts.approval.token, 'content-type': 'application/json' },
          body: JSON.stringify({ tool_name: 'Shell', input: { command } }),
        });
        decisions.push(await result.json());
      }
    }
    if (opts.prompt.includes('write file')) writeFileSync(join(opts.cwd, 'by-agent.txt'), 'xin chào\n');
    if (opts.prompt.includes('steps')) {
      opts.onEvent({ type: 'tool', name: 'Read', detail: 'src/app.js' });
      opts.onEvent({ type: 'todos', todos: [{ text: 'Check', status: 'completed' }, { text: 'Fix', status: 'in_progress' }] });
    }
    opts.onEvent({ type: 'text', text: 'working' });
    if (opts.prompt.startsWith('long')) {
      opts.inject.fn = (text, id) => {
        setTimeout(() => opts.onEvent({ type: 'inject', text, id }), 10);
        return true;
      };
      await once(opts.signal, 'abort');
      return { ok: false, error: { kind: 'aborted' } };
    }
    return { ok: true, text: 'answer', vendorSessionId: 'demo-session' };
  } });
  const base = await serve(t, app.server);
  const origin = await serve(t, createRelay({ token: relayToken }));
  const api = async (path = '', body, status = 200) => {
    const res = await fetch(base + '/api/remote' + path, {
      method: body ? 'POST' : 'GET', headers: { 'x-acm-token': app.token, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(res.status, status);
    return res.json();
  };
  async function pair(control, options = {}) {
    const { invite } = await api('/pair', { origin, token: relayToken, chat: chat.id, control, ...options });
    if (relayToken) assert.ok(!JSON.stringify(invite).includes(relayToken));
    assert.match(invite.qr, /^data:image\/gif;base64,/);
    const pub = invite.url.split('#pair=')[1];
    const phone = await identity();
    const shared = await agree(phone.privateKey, pub);
    const key = await importKey(shared.secret);
    await wait(async () => (await api()).invite.connected);
    const candidate = await dial(t, origin, await inviteRoom(pub));
    candidate.send(phone.pub);
    assert.equal(await wait(async () => (await api()).invite.code), shared.code);
    await api('/approve', { id: invite.id, code: 'wrong' }, 400);
    const state = await api('/approve', { id: invite.id, code: shared.code });
    assert.ok(!JSON.stringify(state).includes(shared.secret));
    assert.ok(!state.invite);
    await api('/approve', { id: invite.id, code: shared.code }, 400);
    await delay(50);
    const ws = await dial(t, origin, shared.room);
    let challenge;
    let lastFrame, sentAt = 0;
    // The Relay drops a side that sends over 16 frames in a second; the phone app paces itself, and so does this one
    const send = async frame => {
      await delay(Math.max(0, sentAt + 80 - Date.now()));
      sentAt = Date.now();
      ws.send(frame);
    };
    async function request(op, fields = {}) {
      const id = nonce();
      lastFrame = await seal(key, 'phone', { op, id, challenge, ...fields });
      await send(lastFrame);
      const [event] = await once(ws, 'message', { signal: AbortSignal.timeout(2500) })
        .catch(() => assert.fail('No reply to ' + op + ' after ' + calls.length + ' agent runs'));
      assert.ok(!event.data.includes('hello'));
      const answer = await open(key, 'desktop', event.data);
      assert.equal(answer.id, id);
      assert.ok(!JSON.stringify(answer).includes('SECRET'));
      challenge = answer.challenge;
      return answer;
    }
    return { request, ws, replay: () => send(lastFrame), id: invite.id, room: shared.room, key };
  }
  return { cfg, base, app, chat, other, origin, api, pair, calls, env, decisions, uploads };
}

test('private relay rejects anonymous PCs, keeps its token private and reconnects after a desktop restart', { timeout: 15000 }, async t => {
  const token = randomBytes(32).toString('base64url');
  assert.throws(() => createRelay({ origin: 'https://example.org' }));
  const { origin, pair, app, api, env } = await setup(t, token);
  const anonymous = new WebSocket(endpoint(origin, 'A'.repeat(43), 'pc'));
  await once(anonymous, 'error');
  const phone = await pair(false);
  assert.ok(!JSON.stringify(await api()).includes(token));
  assert.equal((await phone.request('hello')).title, 'Demo');
  const closed = once(phone.ws, 'close');
  app.server.closeAllConnections();
  app.server.close();
  await closed;
  const next = createAcmServer({ env });
  const base = await serve(t, next.server);
  await delay(100);
  const ws = await dial(t, origin, phone.room);
  ws.send(await seal(phone.key, 'phone', { op: 'hello', id: nonce() }));
  const [e] = await once(ws, 'message');
  assert.equal((await open(phone.key, 'desktop', e.data)).title, 'Demo');
  const gone = once(ws, 'close');
  const res = await fetch(base + '/api/remote/revoke', {
    method: 'POST', headers: { 'x-acm-token': next.token, 'content-type': 'application/json' },
    body: JSON.stringify({ id: phone.id }),
  });
  assert.equal(res.status, 200);
  await gone;
  assert.equal(next.status().busy, false);
});

test('relay serves only the PWA and the desktop API requires local authentication', async t => {
  const { origin, base, api, chat } = await setup(t);
  for (const path of ['/', '/i18n.js', '/catalog.js', '/server-text.js', '/mobile.js', '/wire.js', '/actions.js', '/view.js', '/markdown.js', '/highlight.js', '/sw.js', '/manifest.webmanifest', '/192.png', '/512.png']) {
    const res = await fetch(origin + path);
    assert.equal(res.status, 200);
    assert.ok(res.headers.get('content-security-policy'));
    assert.ok((await res.arrayBuffer()).byteLength);
  }
  assert.equal((await fetch(origin + '/api/overview')).status, 404);
  assert.equal((await fetch(base + '/api/remote')).status, 401);
  await api('/pair', { origin: 'http://example.org', chat: chat.id }, 400);
  await api('/pair', { origin, chat: '../bad' }, 400);
  await api('/pair', { origin, chat: chat.id });
  assert.ok(!(await api('/cancel', {})).invite);
});

test('read-only pairing, single-use approval, chat scoping and revocation', { timeout: 15000 }, async t => {
  const { pair, api, calls, app, other } = await setup(t);
  const phone = await pair(false);
  assert.equal(app.status().busy, true);
  const state = await phone.request('hello', { chat: other.id });
  assert.deepEqual(state.messages, [{ role: 'user', text: 'hello' }]);
  assert.equal(state.control, false);
  assert.ok((await phone.request('send', { text: 'blocked' })).error);
  assert.ok((await phone.request('stop')).error);
  assert.equal((await phone.request('read', { version: state.version })).messages, undefined);
  await api('/revoke', { id: phone.id });
  assert.equal(app.status().busy, false);
  assert.deepEqual((await api()).devices, []);
  assert.equal(calls.length, 0);
});

test('control sends once, rejects replay, follows a running turn and stops only the matching turn', { timeout: 20000 }, async t => {
  const { pair, calls, cfg, chat, other, api } = await setup(t);
  const phone = await pair(true);
  await phone.request('hello');
  await phone.request('send', { text: 'short', chat: other.id });
  await phone.replay();
  await wait(() => readChatTranscript(cfg, chat.id).some(m => m.text === 'answer'));
  await wait(async () => {
    await delay(300);
    return !(await phone.request('read')).turn;
  });
  assert.equal(readChatTranscript(cfg, other.id).length, 0);
  assert.equal(calls.length, 1);
  const state = await phone.request('send', { text: 'long' });
  assert.ok(state.turn);
  await wait(() => calls.length === 2);
  assert.ok((await phone.request('stop', { turn: 'stale' })).error);
  await phone.request('send', { text: 'more' });
  await delay(80);
  const live = await phone.request('read');
  assert.equal(live.turn, state.turn);
  assert.ok(live.messages.some(m => m.text === 'more'));
  assert.equal(live.queued, 0);
  assert.ok(!(await phone.request('stop', { turn: state.turn })).error);
  await wait(async () => {
    await delay(300);
    return !(await phone.request('read')).turn;
  });
  await api('/revoke', { id: phone.id });
});

test('expired invite cannot be approved, wrong keys and reflected packets are rejected', async t => {
  const { env } = makeSandbox();
  const origin = await serve(t, createRelay());
  const remote = desktopRemote({ env, describe: () => ({ chat: 'demo' }), ttl: 60 });
  t.after(remote.close);
  const { invite } = await remote.command('pair', { origin });
  await delay(100);
  assert.ok(!remote.active());
  await assert.rejects(remote.command('approve', { id: invite.id }));
  const key = await importKey('A'.repeat(43));
  const frame = await seal(key, 'phone', { text: 'hello' });
  await assert.rejects(open(key, 'desktop', frame));
  await assert.rejects(open(await importKey('B'.repeat(43)), 'phone', frame));
});

// 1 x 1 JPEG fixture
const pixel = '_9j_4AAQSkZJRgABAQEAYABgAAD_2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT_2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT_wAARCAABAAEDASIAAhEBAxEB_8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL_8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4-Tl5ufo6erx8vP09fb3-Pn6_8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL_8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3-Pn6_9oADAMBAAIRAxEAPwD8qqKKKAP_2Q';

test('PC adds recent chats to a paired phone without changing control rights', async t => {
  const { cfg, chat, pair, api } = await setup(t);
  const phone = await pair(false);
  const { id } = (await api()).devices[0];
  const chats = Array.from({ length: 10 }, (_, i) => createChat(cfg, { cwd: chat.cwd, title: 'Recent ' + i, profile: 'codex-main' }).id);
  await phone.request('hello');
  await api('/extend', { id, chats: [...chats, 'invalid'] }, 400);
  assert.equal((await api()).devices[0].titles.length, 1);
  await api('/extend', { id, chats: [...chats, chat.id] });
  const result = await phone.request('read', { scope: chats[9] });
  assert.equal(result.scopes.length, 11);
  assert.equal(result.title, 'Recent 9');
  assert.ok((await phone.request('send', { scope: chats[9], text: 'blocked' })).error);
});

test('a phone switches only between approved chats and attaches a validated JPEG to the chosen chat', { timeout: 20000 }, async t => {
  const { cfg, chat, other, pair, calls, uploads, api } = await setup(t);
  const second = createChat(cfg, { cwd: chat.cwd, title: 'Second', profile: 'codex-main' });
  const phone = await pair(true, { chats: [second.id] });
  const home = await phone.request('hello');
  assert.deepEqual(home.scopes.map(s => s.chat), [chat.id, second.id]);
  assert.ok((await phone.request('send', { scope: other.id, text: 'blocked' })).error);
  assert.ok((await phone.request('read', { scope: other.id })).error);
  const selected = await phone.request('read', { scope: second.id, version: home.version });
  assert.equal(selected.title, 'Second');
  assert.ok((await phone.request('send', { scope: second.id, text: 'bad', image: 'AAA' })).error);
  assert.throws(() => remoteImage('x'.repeat(1400000)));
  assert.equal(calls.length, 0);
  const sent = await phone.request('send', { scope: second.id, text: 'picture', image: pixel });
  assert.ok(sent.turn);
  await wait(() => uploads.length);
  assert.equal(uploads[0][0].mime, 'image/jpeg');
  assert.equal(uploads[0][0].image, true);
  assert.equal(uploads[0][0].size, Buffer.from(pixel, 'base64url').length);
  await wait(() => readChatTranscript(cfg, second.id).some(m => m.attachments?.length));
  assert.equal(readChatTranscript(cfg, chat.id).length, 1);
  assert.equal(readChatTranscript(cfg, other.id).length, 0);
  await api('/revoke', { id: phone.id });
});

test('a viewer loads only pictures and videos the chat shows, in chunks', { timeout: 20000 }, async t => {
  const { cfg, chat, pair } = await setup(t);
  const root = chat.cwd;
  const clip = randomBytes(900 * 1024);
  mkdirSync(join(root, 'out'));
  writeFileSync(join(root, 'out', 'demo.mp4'), clip);
  writeFileSync(join(root, 'shot.png'), Buffer.from(pixel, 'base64url'));
  writeFileSync(join(root, 'hidden.png'), 'not shown in chat');
  writeFileSync(join(root, 'big.png'), Buffer.alloc(21 * 1024 * 1024));
  const picture = saveAttachment(cfg, chat.id, 'photo.png', Buffer.from(pixel, 'base64url'));
  const doc = saveAttachment(cfg, chat.id, 'notes.txt', Buffer.from('plain'));
  appendChatTranscript(cfg, chat.id, [
    { role: 'user', text: '', attachments: [{ id: picture.id }, { id: doc.id }] },
    { role: 'assistant', text: 'Xem:\n\n![Video](out/demo.mp4)\n\n![Ảnh](shot.png)\n\n![Lớn](big.png)\n\n![Ngoài](../outside.png)' },
  ]);
  const phone = await pair(false);
  const state = await phone.request('hello');
  assert.deepEqual(state.messages.at(-2), { role: 'user', text: '', files: [picture.id], docs: ['notes.txt'] });
  const parts = [];
  for (let offset = 0; offset < clip.length;) {
    const part = await phone.request('file', { path: 'out/demo.mp4', offset });
    assert.equal(part.size, clip.length);
    assert.equal(part.mime, 'video/mp4');
    parts.push(Buffer.from(part.data, 'base64url'));
    offset += parts.at(-1).length;
  }
  assert.ok(parts.length > 1);
  assert.ok(Buffer.concat(parts).equals(clip));
  assert.equal((await phone.request('file', { path: 'shot.png' })).data, Buffer.from(pixel, 'base64url').toString('base64url'));
  assert.equal((await phone.request('file', { attachment: picture.id })).mime, 'image/png');
  assert.deepEqual((await phone.request('file', { path: 'big.png' })).tooLarge, true);
  for (const bad of [{ path: 'hidden.png' }, { path: '../outside.png' }, { attachment: doc.id }, { path: 'shot.png', offset: -1 }, {}]) {
    const answer = await phone.request('file', bad);
    assert.ok(answer.error && !answer.data, JSON.stringify(bad));
  }
});

test('a controlling phone sees tool steps, picks agent, model and effort, and manages the queue', { timeout: 20000 }, async t => {
  const { cfg, chat, pair, calls, api } = await setup(t);
  const viewer = await pair(false);
  const seen = await viewer.request('hello');
  assert.equal(seen.options, undefined);
  assert.equal(seen.queue, undefined);
  assert.ok((await viewer.request('settings', { profile: 'codex-main' })).error);
  await api('/revoke', { id: viewer.id });

  const phone = await pair(true);
  const home = await phone.request('hello');
  assert.equal(home.options.pinned, true);
  assert.equal((await phone.request('settings', { profile: '' })).options.pinned, false);
  assert.ok(home.options.profiles.some(p => p.name === 'codex-main'));
  assert.ok(!JSON.stringify(home.options).includes('@'));
  const provider = home.options.profiles.find(p => p.name === 'codex-main').provider;
  const effort = home.options.providers[provider].efforts[0];
  for (const bad of [{ profile: 'nobody' }, { provider: 'nope', model: 'x' }, { provider, model: 'bad model;' }, { provider, effort: 'turbo' }]) {
    assert.ok((await phone.request('settings', bad)).error, JSON.stringify(bad));
  }
  await phone.request('settings', { profile: 'codex-main' });
  const set = await phone.request('settings', { provider, model: 'demo-model', effort });
  assert.equal(set.options.pinned, true);
  assert.deepEqual(set.options.overrides[provider], { model: 'demo-model', effort });
  assert.equal(loadChat(cfg, chat.id).overrides.byProvider[provider].model, 'demo-model');
  await phone.request('settings', { provider, model: null, effort: null });
  assert.deepEqual(loadChat(cfg, chat.id).overrides.byProvider[provider], {});

  await phone.request('send', { text: 'show steps' });
  await wait(() => readChatTranscript(cfg, chat.id).some(m => m.text === 'answer'));
  const done = await wait(async () => {
    await delay(200);
    const r = await phone.request('read');
    return !r.turn && r;
  });
  const reply = done.messages.findLast(m => m.role === 'assistant');
  assert.deepEqual(reply.steps.find(s => s.k === 'tool'), { k: 'tool', name: 'Read', detail: 'src/app.js' });
  assert.equal(reply.steps.find(s => s.k === 'todos').todos.length, 2);
  assert.equal(reply.steps.find(s => s.k === 'todos').ended, true, 'the turn ended with a step still open');

  writeQueue(cfg, chat.id, [{ id: 'q1', text: 'first', at: new Date().toISOString() }, { id: 'q2', text: 'second', at: new Date().toISOString() }]);
  const queued = await phone.request('read');
  assert.deepEqual(queued.queue.map(q => q.id), ['q1', 'q2']);
  assert.ok((await phone.request('unqueue', { queueId: 'missing' })).error);
  assert.deepEqual((await phone.request('unqueue', { queueId: 'q1' })).queue.map(q => q.id), ['q2']);
  const before = calls.length;
  await phone.request('flush');
  await wait(() => calls.length === before + 1);
  assert.ok(calls.at(-1).includes('second'));
  await wait(() => !readQueue(cfg, chat.id).length);
  assert.ok((await phone.request('flush')).error);

  // a turn cut off on the PC that waits for you: the phone sees why, without its text, and goes on with it
  // the turn the queue started has ended first: no reply overlaps its end
  await wait(async () => { await delay(200); return !(await phone.request('read')).turn; });
  assert.ok((await phone.request('resume')).error, 'nothing to go on with');
  const cut = loadChat(cfg, chat.id);
  cut.interrupted = { text: 'resume me please', at: Date.now(), auto: 1, ask: 'step', steps: ['Bash'] };
  saveChat(cfg, cut);
  const shown = await phone.request('read');
  assert.deepEqual(shown.interrupted, { at: cut.interrupted.at, ask: 'step', steps: ['Bash'] });
  const runs = calls.length;
  assert.ok(!(await phone.request('resume')).error);
  await wait(() => calls.length === runs + 1);
  assert.ok(calls.at(-1).includes('resume me please'));
  assert.ok(calls.at(-1).includes('Bash'), 'the agent hears which step is in doubt');
  const after = await wait(async () => {
    await delay(200);
    const r = await phone.request('read');
    return !r.turn && r;
  });
  assert.equal(after.interrupted, undefined);
  assert.ok((await phone.request('resume')).error, 'only once');
  await api('/revoke', { id: phone.id });
});

test('a controlling phone uploads any file in chunks, sends it, and opens a new chat in the same project', { timeout: 20000 }, async t => {
  const { cfg, chat, other, pair, uploads, api } = await setup(t);
  const viewer = await pair(false);
  await viewer.request('hello');
  assert.ok((await viewer.request('upload', { name: 'a.txt', size: 1, offset: 0, data: 'QQ' })).error);
  assert.ok((await viewer.request('newchat')).error);
  await api('/revoke', { id: viewer.id });

  const phone = await pair(true);
  await phone.request('hello');
  const doc = randomBytes(900 * 1024);
  const step = 384 * 1024;
  let uploadId = null, attachment;
  for (let offset = 0; offset < doc.length; offset += step) {
    const r = await phone.request('upload', { name: 'báo cáo.pdf', size: doc.length, offset, uploadId, data: doc.subarray(offset, offset + step).toString('base64url') });
    assert.ok(!r.error);
    uploadId = r.upload.uploadId;
    attachment = r.upload.attachment;
  }
  assert.equal(attachment.name, 'báo cáo.pdf');
  assert.equal(attachment.size, doc.length);
  for (const bad of [
    { name: 'x.bin', size: 101 * 1024 * 1024, offset: 0, data: 'QQ' },
    { name: 'x.bin', size: 1, offset: 0, data: 'QUJD' },
    { name: 'x.bin', size: 4, offset: 2, uploadId: 'nope', data: 'QQ' },
  ]) assert.ok((await phone.request('upload', bad)).error, JSON.stringify(bad));
  assert.ok((await phone.request('send', { text: 'x', attachments: ['../../SECRET'] })).error);
  assert.ok((await phone.request('send', { scope: other.id, text: 'x', attachments: [attachment.id] })).error);
  await phone.request('send', { text: 'read this', attachments: [attachment.id] });
  await wait(() => uploads.length);
  assert.equal(uploads[0][0].size, doc.length);
  assert.equal(uploads[0][0].name, 'báo cáo.pdf');
  const shown = await wait(async () => {
    await delay(200);
    const r = await phone.request('read');
    return !r.turn && r;
  });
  assert.deepEqual(shown.messages.findLast(m => m.role === 'user').docs, ['báo cáo.pdf']);

  const made = await phone.request('newchat');
  assert.notEqual(made.scope, chat.id);
  assert.deepEqual(made.messages, []);
  assert.equal(loadChat(cfg, made.scope).cwd, chat.cwd);
  assert.deepEqual(made.scopes.map(s => s.chat), [chat.id, made.scope]);
  assert.equal(made.control, true);
  assert.deepEqual((await api()).devices[0].titles.length, 2);
  await api('/revoke', { id: phone.id });
});

test('a phone sees what a turn changed; only control opens diffs and undoes it', { timeout: 30000 }, async t => {
  const { cfg, chat, pair, api } = await setup(t);
  const dir = join(chat.cwd, 'project');
  mkdirSync(dir);
  writeFileSync(join(dir, 'keep.txt'), 'giữ\n');
  const work = createChat(cfg, { cwd: dir, title: 'Work', profile: 'codex-main' });
  const phone = await pair(true, { chats: [work.id] });
  await phone.request('hello');
  await phone.request('send', { scope: work.id, text: 'please write file' });
  const shown = await wait(async () => {
    await delay(200);
    const r = await phone.request('read', { scope: work.id });
    return !r.turn && r.messages.some(m => m.checkpoints) && r;
  });
  const [cp] = shown.messages.find(m => m.checkpoints).checkpoints;
  assert.deepEqual(cp.list.map(f => [f.path, f.status]), [['by-agent.txt', 'A']]);
  assert.ok(!JSON.stringify(cp).includes(dir));
  assert.deepEqual(cp.check, { state: 'unverified', label: 'chưa kiểm chứng', why: 'chưa chạy test nào' });
  const diff = await phone.request('diff', { scope: work.id, checkpointId: cp.id, path: 'by-agent.txt' });
  assert.match(diff.diff.text, /\+xin chào/);
  for (const bad of [{ checkpointId: cp.id, path: 'keep.txt' }, { checkpointId: cp.id, path: '../x' }, { checkpointId: 'nope', path: 'by-agent.txt' }]) {
    assert.ok((await phone.request('diff', { scope: work.id, ...bad })).error, JSON.stringify(bad));
  }
  const undone = await phone.request('undo', { scope: work.id, checkpointId: cp.id });
  assert.deepEqual(undone.undo, { files: 1, conflicts: [] });
  assert.ok(!existsSync(join(dir, 'by-agent.txt')));
  assert.ok(existsSync(join(dir, 'keep.txt')));
  assert.ok((await phone.request('undo', { scope: work.id, checkpointId: cp.id })).error);
  const after = await phone.request('read', { scope: work.id, version: null });
  assert.deepEqual(after.messages.find(m => m.checkpoints).checkpoints[0].undone, { conflicts: 0 });
  await api('/revoke', { id: phone.id });

  const viewer = await pair(false, { chats: [work.id] });
  const seen = await viewer.request('hello', { scope: work.id });
  assert.ok(seen.messages.some(m => m.checkpoints));
  assert.ok((await viewer.request('diff', { scope: work.id, checkpointId: cp.id, path: 'by-agent.txt' })).error);
  assert.ok((await viewer.request('undo', { scope: work.id, checkpointId: cp.id })).error);
});

test('the phone renders replies with the desktop Markdown renderer', async () => {
  for (const name of ['markdown.js', 'highlight.js']) {
    assert.equal(readFileSync(new URL('./public/' + name, import.meta.url), 'utf8'),
      readFileSync(new URL('../src/web/public/' + name, import.meta.url), 'utf8'), name + ' must match the desktop copy');
  }
});

test('approval is a separate grant, scoped, single use and never permanent', { timeout: 20000 }, async t => {
  const { pair, chat, api, decisions, cfg } = await setup(t);
  const sender = await pair(true);
  const reviewer = await pair(false, { approval: true });
  await sender.request('hello');
  await reviewer.request('hello');
  const started = await sender.request('send', { text: 'approval-fixture-123' });
  assert.ok(started.turn, JSON.stringify(started));
  const readApproval = () => wait(async () => {
    await delay(180);
    const state = await reviewer.request('read');
    if (!state.turn || state.error) assert.fail(JSON.stringify({ state, decisions }));
    return state.approval && { approvalId: state.approval.id, turn: state.turn, info: state.approval };
  });
  const first = await readApproval();
  assert.match(first.info.input, /echo demo/);
  assert.equal((await sender.request('read')).approval, null);
  assert.ok((await sender.request('approve', { ...first, allow: true })).error);
  assert.ok((await reviewer.request('approve', { ...first, always: true, allow: true })).error);
  assert.ok((await reviewer.request('approve', { ...first, turn: 1, allow: true })).error);
  assert.ok((await reviewer.request('send', { text: 'forbidden' })).error);
  assert.ok(!(await reviewer.request('approve', { ...first, allow: true })).error);
  const second = await readApproval();
  assert.notEqual(first.approvalId, second.approvalId);
  assert.ok((await reviewer.request('approve', { ...first, allow: true })).error);
  assert.ok(!(await reviewer.request('approve', { ...second, allow: false })).error);
  const third = await readApproval();
  assert.ok(third.info.truncated);
  assert.ok((await reviewer.request('approve', { ...third, allow: true })).error);
  assert.ok(!(await reviewer.request('approve', { ...third, allow: false })).error);
  await wait(() => decisions.length === 3);
  assert.deepEqual(decisions.map(d => d.allow), [true, false, false]);
  assert.ok(!decisions[0].always);
  assert.equal(loadChat(cfg, chat.id).allowRules, undefined);
  await api('/revoke', { id: reviewer.id });
  await api('/revoke', { id: sender.id });
});

test('background notifications show generic labels and focus an existing PWA', async () => {
  const handlers = {}, messages = [];
  let focused = false;
  const self = {
    addEventListener: (name, fn) => { handlers[name] = fn; },
    registration: { showNotification: async (title, opts) => messages.push({ title, ...opts }) },
    clients: { matchAll: async () => [{ focus: () => { focused = true; } }] },
  };
  runInNewContext(readFileSync(new URL('./public/sw.js', import.meta.url), 'utf8'), { self });
  let pending;
  const waitUntil = promise => { pending = promise; };
  for (const kind of ['approval', 'done', 'failed']) {
    handlers.push({ waitUntil, data: { json: () => ({ kind, text: 'private content' }) } });
    await pending;
  }
  assert.deepEqual(messages.map(m => m.body), ['Có thao tác đang chờ bạn duyệt.', 'Agent đã hoàn thành.', 'Lượt chạy gặp lỗi.']);
  assert.ok(!JSON.stringify(messages).includes('private content'));
  handlers.notificationclick({ waitUntil, notification: { close() {} } });
  await pending;
  assert.ok(focused);
});

test('Web Push opt-in uses validated endpoints, generic content and stops after unsubscribe', { timeout: 20000 }, async t => {
  const { pair, api } = await setup(t);
  const sender = await pair(true);
  const state = await sender.request('hello');
  const messages = [];
  const push = webPush();
  t.mock.method(push, 'sendNotification', async (sub, payload, options) => {
    messages.push({ sub, payload, options });
  });
  const keys = { auth: randomBytes(16).toString('base64url'), p256dh: (await identity()).pub };
  for (const endpoint of ['https://127.0.0.1/private', 'https://fcm.googleapis.com.attacker.invalid/', 'http://fcm.googleapis.com/path']) {
    assert.throws(() => subscriptionOf({ endpoint, keys }));
  }
  const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/demo', keys };
  assert.ok((await sender.request('push', { subscription })).subscribed);
  await sender.request('send', { text: 'private message' });
  await wait(() => messages.length);
  assert.equal(messages[0].payload, '{"kind":"done"}');
  assert.equal(messages[0].options.vapidDetails.publicKey, state.pushKey);
  assert.ok(!JSON.stringify(await api()).includes(keys.auth));
  assert.equal((await sender.request('push', { subscription: null })).subscribed, false);
  await sender.request('send', { text: 'another message' });
  await wait(async () => { await delay(300); return !(await sender.request('read')).turn; });
  assert.equal(messages.length, 1);
  await api('/revoke', { id: sender.id });
});
