/*
 * Review 7, D1: how the server ended is written down on this computer when you turned that on, and changes nothing else.
 * The real desktop/server.mjs runs here, on a port of its own (the one it has may be your ACVX's).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { exitDir, exitView, FILES, KEEP_MS, kindOf, MAX_FILE, setRecording } from '../src/exit-record.mjs';
import { diagnostics } from '../src/diagnostics.mjs';
import { initAcm } from '../src/profiles.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
const cfg = initAcm({ log: silent });
const url = (p) => JSON.stringify(new URL(`../${p}`, import.meta.url).href);
const SECRET = 'sk-SECRETcanary9f3a';
const freePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

/** desktop/server.mjs as it is, but for its port; `before` and `after`: code around it. */
function program(home, port, { before = '', after = '' } = {}) {
  const real = readFileSync(new URL('../desktop/server.mjs', import.meta.url), 'utf8');
  const text = real.replaceAll(/'\.\.\/src\/([\w-]+\.mjs)'/g, (_, f) => url(`src/${f}`)).replace('runApp({ window', `runApp({ port: ${port}, window`);
  assert.ok(text.includes(`port: ${port}`) && !text.includes("'../src"));
  const file = join(home, `host-${port}.mjs`);
  // nothing there may ask a provider, also with the fake sign-ins of a test
  writeFileSync(file, `globalThis.fetch = ((real) => (u, o) => (String(u).startsWith('http://127.0.0.1') ? real(u, o) : Promise.reject(new Error('offline'))))(globalThis.fetch);\n${before}\n${text}\n${after}`);
  return file;
}
async function host(t, { on = true, home = mkdtempSync(join(tmpdir(), 'r7e-')), port, env = {}, ...code } = {}) {
  const e = { ...process.env, ACM_HOME: home, ACVX_GEN: '0123abcd', ...env };
  if (on) setRecording(true, e);
  port ??= await freePort();
  const kid = spawn(process.execPath, [program(home, port, code)], { env: e, stdio: ['pipe', 'pipe', 'pipe'] });
  t.after(() => { kid.kill('SIGKILL'); });
  const x = { kid, home, port, env: e, out: '', err: '', code: undefined };
  kid.stdout.on('data', (d) => { x.out += d; }); kid.stderr.on('data', (d) => { x.err += d; });
  x.gone = new Promise((ok) => { kid.on('exit', (c, s) => { x.code = c; x.signal = s; ok(c); }); });
  x.ready = async () => { while (!/ACVX_(READY|REUSED)\n/.test(x.out) && x.code === undefined) await new Promise((r) => { setTimeout(r, 15); }); return x; };
  x.run = () => exitView(e).runs.find((r) => r.gen === '0123abcd');
  x.raw = () => { try { return readFileSync(join(exitDir(e), FILES[0]), 'utf8'); } catch { return ''; } };
  return x;
}
const throwing = (what) => ({ after: `setTimeout(() => { ${what} }, 50);` });

test('closing for an update: answered as before, the end is one you asked for', async (t) => {
  const x = await (await host(t)).ready();
  x.kid.stdin.write('prepare-update\n');
  assert.equal(await x.gone, 0);
  const r = x.run();
  assert.deepEqual([r.end, r.why, r.code, r.owner, r.fatal], ['asked', 'update', 0, 'shell', undefined]);
  assert.match(r.build, /^[0-9a-f]{16}$/); assert.match(r.version, /^\d+\.\d+\.\d+$/); assert.ok(r.readyMs > 0 && r.ranMs >= r.readyMs);
  assert.equal(x.out, 'ACVX_READY\n');
});

for (const [name, what, origin, error, code] of [
  ['an error nobody catches', `throw Object.assign(new TypeError(${JSON.stringify(SECRET)}), { code: 'ENOSPC', path: ${JSON.stringify(SECRET)} })`, 'exception', 'TypeError', 'ENOSPC'],
  ['a promise nobody looks after', `Promise.reject(Object.assign(new Error('${SECRET}'), { code: '${SECRET}', name: '${SECRET}' }))`, 'rejection', 'other', undefined],
]) test(`${name}: it ends as Node does it, with only the kind told`, async (t) => {
  const plain = await (await host(t, { on: false, ...throwing(what) })).ready(); await plain.gone;
  const x = await (await host(t, throwing(what))).ready(); await x.gone;
  assert.deepEqual([x.code, x.signal], [plain.code, plain.signal]); assert.equal(x.code, 1);
  assert.ok(x.err.includes(SECRET) && plain.err.includes(SECRET), 'Node still says it where it always did');
  const r = x.run();
  assert.deepEqual([r.end, r.code, r.fatal.origin, r.fatal.error, r.fatal.code], ['fatal', 1, origin, error, code]);
  assert.equal((x.raw() + JSON.stringify(exitView(x.env))).includes('SECRET'), false);
  assert.equal(existsSync(join(plain.home, 'exit-log')), false, 'off: nothing is written');
});

test('ACVX itself cannot be loaded: told too', async (t) => {
  const x = await host(t, { before: `import { registerHooks } from 'node:module'; registerHooks({ load(u, c, n) { if (u.endsWith('/src/app.mjs')) throw Object.assign(new Error('${SECRET}'), { code: 'ERR_MODULE_NOT_FOUND' }); return n(u, c); } });` });
  assert.equal(await x.gone, 1);
  assert.deepEqual([x.run().end, x.run().fatal.code, x.run().readyMs], ['fatal', 'ERR_MODULE_NOT_FOUND', null]);
  assert.equal(x.raw().includes('SECRET'), false);
});

test('ended from outside: nothing is made up', async (t) => {
  const x = await (await host(t)).ready();
  x.kid.kill('SIGKILL'); await x.gone;
  assert.deepEqual([x.run().end, x.run().code, x.run().fatal], ['unknown', null, undefined]);
});

test('another ACVX is running: it is used, and so it says; the running one is not disturbed', async (t) => {
  const first = await (await host(t)).ready();
  const second = await (await host(t, { home: mkdtempSync(join(tmpdir(), 'r7e-')), port: first.port })).ready();
  assert.equal(second.out, 'ACVX_REUSED\n'); assert.equal(await second.gone, 0);
  assert.deepEqual([second.run().end, second.run().owner], ['reused', 'reused']);
  assert.equal((await fetch(`http://127.0.0.1:${first.port}/healthz`)).status, 200);
  first.kid.stdin.write('prepare-update\n'); assert.equal(await first.gone, 0);
});

test('it cannot be written: ACVX starts, runs and ends all the same', async (t) => {
  const full = `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module'; { const real = fs.appendFileSync; fs.appendFileSync = (f, ...a) => { if (String(f).includes('exit-log')) throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }); return real(f, ...a); }; syncBuiltinESMExports(); }`;
  const x = await (await host(t, { before: full })).ready();
  assert.equal(x.out, 'ACVX_READY\n');
  x.kid.stdin.write('prepare-update\n'); assert.equal(await x.gone, 0);
  assert.equal(x.raw(), '');
});

test('the agents it starts do not get the number of its start', async (t) => {
  const x = await (await host(t, { after: "process.stdout.write(`GEN ${process.env.ACVX_GEN}\\n`);" })).ready();
  while (!/GEN /.test(x.out)) await new Promise((r) => { setTimeout(r, 10); });
  assert.match(x.out, /GEN undefined/);
});

test('of an error only words from a list are told, whatever it is', () => {
  const bad = { get name() { throw new Error(SECRET); }, get stack() { throw new Error(SECRET); }, code: { toString() { throw new Error(SECRET); } } };
  for (const e of [null, undefined, SECRET, 7, bad, { name: SECRET, code: `ERR_${SECRET}`, stack: `at x (C:\\Users\\${SECRET}\\a.mjs:1:1)` }]) assert.deepEqual(kindOf(e), { error: 'other' });
  const root = new URL('../src/', import.meta.url).href;
  assert.deepEqual(kindOf(Object.assign(new Error('x'), { stack: `Error: x\n    at f (${root}web/${SECRET}.mjs:1:1)\n    at g (${root}web/server.mjs:5:9)` })), { error: 'Error', module: 'web.server' });
});

test('three files of 256 KiB at most, a week at most, and what somebody else wrote there is not shown', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'r7e-')); const env = { ACM_HOME: home };
  setRecording(true, env);
  const now = Date.now();
  const l = (more) => JSON.stringify({ v: 1, who: 'server', what: 'start', gen: 'aaaaaaaa', at: now, ...more });
  writeFileSync(join(exitDir(env), FILES[0]), ['{', 'null', l({ at: now - KEEP_MS - 1, gen: 'bbbbbbbb' }), l({ version: SECRET, owner: SECRET, extra: SECRET }), l({ what: 'fatal', error: SECRET, code: SECRET, module: `../${SECRET}`, origin: SECRET }), l({ gen: SECRET })].join('\n'));
  const view = exitView(env);
  assert.equal(view.runs.length, 1); assert.equal(JSON.stringify(view).includes('SECRET'), false);
  mkdirSync(exitDir(env), { recursive: true });
  for (const f of FILES) writeFileSync(join(exitDir(env), f), `${l({ pad: 'x'.repeat(1000) })}\n`.repeat(240));
  const x = await (await host(t, { home })).ready();
  x.kid.stdin.write('prepare-update\n'); await x.gone;
  const files = readdirSync(exitDir(env)).filter((f) => f !== 'on');
  assert.deepEqual(files.sort(), [...FILES].sort());
  for (const f of files) assert.ok(statSync(join(exitDir(env), f)).size <= MAX_FILE);
  assert.equal(x.run().end, 'asked');
});

test('the page: off until you turn it on, seen in the diagnostics', async (t) => {
  assert.deepEqual(diagnostics(cfg).exits, { on: false, runs: [] });
  const { server, token } = createAcmServer({ token: 't', ensure: async (_, b) => b, spawnLogin() {} });
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  const set = (exits) => fetch(`http://127.0.0.1:${server.address().port}/api/diagnostics`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-acm-token': token }, body: JSON.stringify({ exits }) });
  assert.equal((await set('yes')).status, 400);
  assert.equal((await (await set(true)).json()).on, true); assert.equal(diagnostics(cfg).exits.on, true);
  assert.equal((await (await set(false)).json()).on, false);
});
