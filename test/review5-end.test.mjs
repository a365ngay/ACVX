/*
 * Review 5, the other side of R5-05, 06 and 09: a server answers what it was asked before it ends, what is to be done at the
 * end is done, and a permission that is taken back ends whatever was not handed to the desktop yet. No real desktop.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createDesktop } from '../src/desktop-mcp.mjs';

const src = (f) => fileURLToPath(new URL(`../src/${f}`, import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'acm-end-'));
const ask = (id, method, params) => `${JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) })}\n`;
const wait = (id, seconds) => ask(id, 'tools/call', { name: 'wait', arguments: { seconds } });
const DESK = { ...process.env, ACM_HOME: join(dir, 'none'), DISPLAY: ':99' };

/** A server that is asked this and then nothing more: { code, ids, out, ms }. `slow`: its answers are read only after so long. */
async function until(args, input, { env = process.env, slow = 0, close = false } = {}) {
  const since = Date.now();
  const p = spawn(process.execPath, args, { env });
  let out = '';
  p.stdout.setEncoding('utf8');
  if (close) p.stdout.destroy();
  else p.stdout.on('data', (d) => { out += d; });
  if (slow) { p.stdout.pause(); setTimeout(() => p.stdout.resume(), slow); }
  p.stdin.on('error', () => {});
  p.stdin.end(input);
  const [code] = await once(p, close ? 'exit' : 'close');
  return { code, ms: Date.now() - since, out, ids: out.split('\n').filter(Boolean).map((l) => JSON.parse(l)).map((m) => m.id) };
}

test('R5-05: the desktop server answers all it was asked, each once, also to one who reads late', { timeout: 60_000 }, async () => {
  const input = ask(1, 'ping') + wait(2, 1) + wait(3, 0.2) + ask(4, 'tools/list');
  const more = Array.from({ length: 100 }, (_, i) => 5 + i); // more than a pipe holds
  const [fast, slow] = await Promise.all([until([src('desktop-mcp.mjs')], input, { env: DESK }), until([src('desktop-mcp.mjs')], input + more.map((id) => ask(id, 'tools/list')).join(''), { env: DESK, slow: 2500 })]);
  assert.deepEqual([fast.code, fast.ids.sort()], [0, [1, 2, 3, 4]]);
  assert.deepEqual([slow.code, slow.ids.sort((a, b) => a - b)], [0, [1, 2, 3, 4, ...more]]);
  assert.ok(slow.out.length > 200_000 && slow.ms >= 2500, `${slow.out.length} characters, ${slow.ms} ms`);
});

test('R5-05: nobody reads any more: it ends all the same', { timeout: 60_000 }, async () => {
  const r = await until([src('desktop-mcp.mjs')], ask(1, 'ping') + wait(2, 0.5), { env: DESK, close: true });
  assert.ok(r.ms < 25_000, `${r.ms} ms`);
});

test('R5-05: the Android server: what is still being worked on is answered', { timeout: 60_000 }, async (t) => {
  const http = createServer((_, res) => setTimeout(() => res.end(JSON.stringify({ content: [{ type: 'text', text: 'xong' }] })), 800));
  await new Promise((ok) => { http.listen(0, '127.0.0.1', ok); });
  t.after(() => http.close());
  const r = await until([src('mobile-mcp.mjs'), `http://127.0.0.1:${http.address().port}/`, 'mã'], ask(1, 'tools/call', { name: 'x' }) + ask(2, 'ping'));
  assert.deepEqual([r.code, r.ids.sort(), /xong/.test(r.out)], [0, [1, 2], true]);
});

test('R5-05: behind the stand-in: a late answer goes through, one that never comes is told, one that was cancelled is not waited for', { timeout: 60_000 }, async () => {
  const real = join(dir, 'real.mjs');
  writeFileSync(real, `import { createInterface } from 'node:readline';
    createInterface({ input: process.stdin }).on('line', (l) => { const m = JSON.parse(l); if (m.method === 'late') setTimeout(() => console.log(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { late: true } })), 700); if (m.method === 'die') process.exit(3); });
    setInterval(() => {}, 1000);`);
  const run = (name, input) => until([src('lazy-mcp.mjs'), join(dir, name), process.execPath, real], input);
  const [late, never, dies, cancelled] = await Promise.all([
    run('a', ask(1, 'late')), run('b', ask(1, 'late') + ask(2, 'silent')), run('c', ask(1, 'silent') + ask(2, 'die')),
    run('d', `${ask(1, 'late')}${ask(2, 'silent')}${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 2 } })}\n`),
  ]);
  assert.deepEqual([late.code, late.ids], [0, [1]]);
  assert.deepEqual([never.code, never.ids], [0, [1, 2]]);
  assert.match(never.out, /not finished/);
  assert.ok(never.ms < 30_000, 'no longer than before');
  assert.deepEqual([dies.code, dies.ids], [3, [1, 2]]);
  assert.deepEqual([cancelled.code, cancelled.ids], [0, [1]]);
  assert.ok(cancelled.ms < never.ms);
});

test('R5-06: at the end each is done once, whatever another does: throws, adds one, or ends the program itself', () => {
  for (const exec of ['', 'process.execve = undefined;']) {
    const run = (body) => { const r = spawnSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', `import { writeSync } from 'node:fs'; import { leave } from ${JSON.stringify(new URL('../src/leave.mjs', import.meta.url).href)}; ${exec} const say = (s) => writeSync(1, s); ${body}`], { encoding: 'utf8', timeout: 20_000 }); return [r.status, r.stdout]; };
    assert.deepEqual(run("process.on('exit', () => { throw null; }); process.once('exit', () => say('a')); process.on('exit', (c) => say('b' + c)); leave(7);"), [7, 'ab7']);
    assert.deepEqual(run("process.on('exit', () => { process.once('exit', () => say('added')); say('a'); }); leave(7);"), [7, 'aadded']);
    assert.deepEqual(run("process.on('exit', () => { say('a'); process.exit(9); }); process.on('exit', () => say('b')); leave(7);"), [9, 'ab']);
  }
});

/* ---------- R5-09 ---------- */

const ACTS = ['focus', 'click', 'move', 'drag', 'scroll', 'type', 'paste', 'keys'];
/** The grant changes while the host is at its `turn`-th request. */
function desk({ turn = Infinity, after = { now: 'control', ids: ['second'] }, slow = {}, env = { ACM_DESKTOP_GRANT: 'first' }, first = { now: 'control', ids: ['first'] } } = {}) {
  let grant = first;
  const calls = [];
  const answers = { window: { process: 'fake', title: 'x', foreground: true }, focus: { title: 'x', foreground: true }, windows: [{ hwnd: 1, title: 'x', process: 'fake' }], shot: { data: 'AAAA', left: 0, top: 0, width: 100, height: 100, scale: 1 }, shotwin: { data: 'AAAA', left: 0, top: 0, width: 100, height: 100, scale: 1 }, at: { hwnd: 1, process: 'fake' }, foreground: { hwnd: 1, process: 'fake' }, reclaim: { interrupted: false } };
  const out = { calls, changedAt: Infinity, busy: 0, most: 0, interrupted: 0, take() { grant = after; out.changedAt = calls.length; } };
  out.d = createDesktop({ platform: 'win32', env, grant: () => grant, host: {
    async call(op) {
      calls.push(op);
      out.busy += 1; out.most = Math.max(out.most, out.busy);
      if (calls.length === turn) out.take();
      if (slow[op]) await new Promise((ok) => { setTimeout(ok, slow[op]); });
      out.busy -= 1;
      return answers[op] ?? 'ok';
    },
    interrupt() { out.interrupted += 1; },
  } });
  return out;
}
const TOOLS = [['focus_window', { title: 'x' }], ['focus_window', { hwnd: 1 }], ['click', { x: 1, y: 1 }], ['move', { x: 1, y: 1 }], ['drag', { x: 1, y: 1, x2: 2, y2: 2 }], ['scroll', { x: 1, y: 1, dy: 1 }], ['type', { text: 'a'.repeat(120) }], ['type', { text: 'chữ' }], ['key', { keys: 'enter tab enter' }], ['screenshot', {}], ['screenshot', { hwnd: 1 }], ['list_windows', {}]];

test('R5-09: whatever it waits for when the permission changes: no further step goes to the desktop, and no picture to the agent', async () => {
  let looked = 0;
  for (const after of [{ now: 'control', ids: ['second'] }, { now: 'none' }, { now: 'view', ids: ['look'] }]) {
    for (const [name, args] of TOOLS) {
      const whole = desk();
      await whole.d.call('screenshot');
      assert.ok(!(await whole.d.call(name, args)).isError, name);
      for (let turn = 2; turn <= whole.calls.length; turn += 1) {
        const x = desk({ turn, after });
        await x.d.call('screenshot');
        const r = await x.d.call(name, args);
        const later = x.calls.slice(x.changedAt).filter((op) => op !== 'release');
        assert.deepEqual(later, [], `${name}, changed at ${turn}`);
        // the last step had been handed over when it changed: that cannot be taken back, and it is told as done
        if (turn < whole.calls.length || !ACTS.includes(whole.calls.at(-1))) { assert.ok(r.isError, `${name}, changed at ${turn}`); assert.ok(!r.content.some((c) => c.type === 'image')); }
        looked += 1;
      }
    }
  }
  assert.ok(looked > 60);
});

test('R5-09: several tools at once: the host has one request at a time, and those that wait are ended with the permission', async () => {
  const x = desk({ slow: { focus: 60 } });
  const all = [1, 2, 3, 4].map(() => x.d.call('focus_window', { hwnd: 1 }));
  while (!x.calls.includes('focus')) await new Promise((ok) => { setTimeout(ok, 5); });
  x.take();
  const r = await Promise.all(all);
  assert.deepEqual([x.calls.filter((op) => op === 'focus').length, x.most, r.filter((y) => y.isError).length], [1, 1, 3]);
});

test('R5-09: while the host waits for your hands to rest, taking the permission back ends that wait', { timeout: 20_000 }, async () => {
  const x = desk({ slow: { reclaim: 5000 } });
  await x.d.call('screenshot');
  const since = Date.now();
  const r = x.d.call('click', { x: 1, y: 1 });
  setTimeout(() => x.take(), 50);
  assert.ok((await r).isError);
  assert.ok(Date.now() - since < 3000);
  assert.deepEqual([x.interrupted, x.calls.includes('click')], [1, false]);
});

test('R5-09: a grant without an id: once it is taken back, the same words given again are another grant, also when nothing was done meanwhile', async () => {
  const legacy = { now: 'control', ids: [null] };
  for (const look of [true, false]) {
    let grant = legacy;
    const calls = [];
    const d = createDesktop({ platform: 'win32', env: {}, grant: () => grant, host: { async call(op) { calls.push(op); return { shot: { data: 'AAAA', left: 0, top: 0, width: 100, height: 100, scale: 1 }, at: { hwnd: 1, process: 'fake' }, reclaim: { interrupted: false } }[op] ?? 'ok'; } } });
    await d.call('screenshot');
    assert.ok(!(await d.call('click', { x: 1, y: 1 })).isError, 'as before: settings an ACVX up to 2.1.0 wrote');
    grant = { now: 'none' };
    if (look) assert.ok((await d.call('click', { x: 1, y: 1 })).isError); else await new Promise((ok) => { setTimeout(ok, 700); });
    grant = legacy;
    calls.length = 0;
    for (const [name, args] of [['screenshot', {}], ['click', { x: 1, y: 1 }], ['type', { text: 'a' }]]) assert.ok((await d.call(name, args)).isError, name);
    assert.deepEqual(calls.filter((op) => op !== 'release'), []);
    d.stop();
  }
});
