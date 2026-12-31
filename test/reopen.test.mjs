/*
 * U4: ACVX opened again after its server ended by itself. The real desktop/server.mjs runs here on a port and a home of
 * its own, is killed in the middle, and opened again the way the shell does it. Nothing may go on by itself then.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';

import { loadChat, readQueue } from '../src/chats.mjs';
import { buttonOn, markSafe, recoveryDir, safeMark, setButton, takeBackend } from '../src/reopen.mjs';
import { setApart, skipDue } from '../src/web/safe.mjs';
import { cut, freePort, home, page, start, url } from './reopen-home.mjs';

test('only one server of a port; the system lets go of it when the program is killed', async (t) => {
  const h = home();
  const mine = takeBackend(5001, h.env);
  assert.equal(takeBackend(5001, h.env), 'held');
  takeBackend(5002, h.env).release(); // another port is another server
  mine.release();
  const kid = spawn(process.execPath, ['--expose-gc', '--input-type=module', '-e', `const { takeBackend } = await import(${url('src/reopen.mjs')}); takeBackend(5001); globalThis.gc(); await new Promise((r) => { setTimeout(r, 50); }); globalThis.gc(); console.log('has it'); setInterval(() => {}, 1000);`], { env: h.env, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => { kid.kill('SIGKILL'); });
  await new Promise((ok) => { kid.stdout.once('data', ok); });
  assert.equal(takeBackend(5001, h.env), 'held');
  kid.kill('SIGKILL');
  await new Promise((ok) => { kid.on('exit', ok); });
  let again;
  for (let i = 0; i < 50 && (again = takeBackend(5001, h.env)) === 'held'; i += 1) await new Promise((r) => { setTimeout(r, 100); });
  again.release();
});

test('the mark: nothing of a message in it, and one that cannot be read keeps ACVX waiting for you', () => {
  const h = home();
  assert.equal(safeMark(h.env), null);
  markSafe('0123abcd', h.env, 5);
  assert.deepEqual(JSON.parse(readFileSync(join(recoveryDir(h.env), 'state.json'), 'utf8')), { generation: '0123abcd', startedAt: 5, state: 'safe' });
  writeFileSync(join(recoveryDir(h.env), 'state.json'), '{"gen');
  assert.deepEqual(safeMark(h.env), { generation: null, startedAt: null, state: 'safe' });
  assert.equal(buttonOn(h.env), true); setButton(false, h.env); assert.equal(buttonOn(h.env), false); setButton(true, h.env); assert.equal(buttonOn(h.env), true);
});

test('what cannot be copied first is not touched', () => {
  const h = home();
  const ids = cut(h);
  mkdirSync(join(recoveryDir(h.env), 'copy-77.json'), { recursive: true });
  assert.throws(() => setApart(h.cfg(), h.env, { now: 77 }));
  assert.equal(readQueue(h.cfg(), ids.chat)[0].state, undefined);
  assert.equal(loadChat(h.cfg(), ids.waits).interrupted.wait, true);
});

test('killed in the middle and opened safely: nothing runs, nothing is lost, and it is told what may have run', async (t) => {
  const h = home();
  const ids = cut(h);
  const port = await freePort();
  const a = start(t, h, port, { safe: 'aaaa0001' });
  assert.equal(await a.said(), 'READY', a.err);
  const api = await page(port);
  const d = await api('recovery');
  assert.equal(d.safe, true);
  const it = d.items.find((x) => x.chat === ids.chat);
  assert.deepEqual([it.ran, it.steps, it.queued], ['maybe', ['Bash'], 2]);
  await new Promise((r) => { setTimeout(r, 8000); }); // schedules look after 5 s, quota after 6 s, cut off turns after 2 s
  assert.equal(h.calls(), 0, 'no agent was called');
  const queue = readQueue(h.cfg(), ids.chat);
  assert.deepEqual(queue.map((x) => [x.id, x.text, x.state]), [['q1', 'and then this', 'held'], ['q2', 'unsure', 'unknown']]);
  assert.equal(loadChat(h.cfg(), ids.waits).interrupted.wait, undefined);
  assert.equal(loadChat(h.cfg(), ids.waits).interrupted.text, 'later');
  const copy = readdirSync(recoveryDir(h.env)).find((f) => f.startsWith('copy-'));
  const kept = JSON.parse(readFileSync(join(recoveryDir(h.env), copy), 'utf8')).waits;
  assert.equal(kept.find((x) => x.chat === ids.waits).interrupted.wait, true, 'the copy has it as it was');
  assert.equal((await api('telegram/settings', { on: true })).status, 409);

  // killed again, and opened from its icon this time: it still waits for you
  a.kid.kill('SIGKILL'); await a.gone;
  const b = start(t, h, port);
  assert.equal(await b.said(), 'READY', b.err);
  const api2 = await page(port);
  assert.equal((await api2('recovery')).safe, true);
  // you end it: the time that passed is not caught up on, and what was cut off still waits
  const ended = await api2('recovery/end', {});
  assert.deepEqual([ended.status, ended.safe, ended.skipped], [200, false, 1]);
  assert.equal(safeMark(h.env), null);
  await new Promise((r) => { setTimeout(r, 7000); });
  assert.equal(h.calls(), 0);
  const s = loadChat(h.cfg(), ids.timed).schedules[0];
  assert.ok(s.missedAt && s.nextAt > Date.now());
  // and what you ask for runs, once
  assert.equal((await api2(`chats/${ids.chat}/resume`, {})).status, 200);
  for (let i = 0; i < 100 && !h.calls(); i += 1) await new Promise((r) => { setTimeout(r, 100); });
  assert.equal(h.calls(), 1);
});

test('the same data opened as always: there an agent is called by itself (what the test above rules out)', async (t) => {
  const h = home();
  cut(h, { phase: 'prepare', open: [] });
  const x = start(t, h, await freePort());
  assert.equal(await x.said(), 'READY', x.err);
  for (let i = 0; i < 150 && !h.calls(); i += 1) await new Promise((r) => { setTimeout(r, 100); });
  assert.ok(h.calls() > 0);
});

test('what the agent never had is told so, and what nobody knows is not known', async (t) => {
  for (const [how, ran] of [[{ phase: 'prepare', open: [] }, 'no'], [{ phase: null }, 'unknown'], [{ phase: 'run', open: [] }, 'maybe']]) {
    const h = home();
    const ids = cut(h, how);
    const port = await freePort();
    const x = start(t, h, port, { safe: 'aaaa0002' });
    assert.equal(await x.said(), 'READY', x.err);
    assert.equal((await (await page(port))('recovery')).items.find((i) => i.chat === ids.chat).ran, ran);
    x.kid.kill('SIGKILL'); await x.gone;
  }
});

test('two presses at once: one server, the other joins it', async (t) => {
  const h = home();
  cut(h);
  const port = await freePort();
  const both = [start(t, h, port, { safe: 'aaaa0003' }), start(t, h, port, { safe: 'aaaa0004' })];
  assert.deepEqual((await Promise.all(both.map((x) => x.said()))).sort(), ['READY', 'REUSED'], both.map((x) => x.err).join('\n'));
  assert.equal(h.calls(), 0);
});

test('the port belongs to another program: no server, and it is not ended', async (t) => {
  const h = home();
  const other = net.createServer((s) => s.end());
  await new Promise((ok) => { other.listen(0, '127.0.0.1', ok); });
  t.after(() => other.close());
  const x = start(t, h, other.address().port, { safe: 'aaaa0005' });
  assert.equal(await x.said(), 'GONE');
  assert.equal(other.listening, true);
});

test('a time that passed is skipped once and the others stay', () => {
  const h = home();
  const { timed } = cut(h);
  assert.equal(skipDue(h.cfg()), 1);
  assert.equal(skipDue(h.cfg()), 0);
  assert.equal(loadChat(h.cfg(), timed).schedules[0].enabled, true);
});
