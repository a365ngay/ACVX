#!/usr/bin/env node
/*
 * ACVX killed at a chosen moment and opened safely, again and again (U4, H43): does anything go on by itself, is a
 * second server there, is a request lost? The real desktop/server.mjs, a home and a port of its own for each round, a
 * stand-in for the agent. No account, no CLI, nothing of yours.
 *
 *   node tools/recovery-soak.mjs [--rounds 30] [--at-once 5] [--old <folder of an older ACVX's source>]
 *
 * Moments: before the turn is written down, after it, after the agent was started, after it changed a file. In turn also:
 * two presses at once, a server that is still there, a port another program has, the exit record on and off.
 * --old: at the end of each round that ACVX is opened on the same data as from its icon; it may not send anything either.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { loadChat, readQueue, saveChat } from '../src/chats.mjs';
import { setRecording } from '../src/exit-record.mjs';
import { safeMark } from '../src/reopen.mjs';
import { freePort, home, page, start } from '../test/reopen-home.mjs';

const arg = (name, or) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? or : process.argv[i + 1]; };
const [rounds, atOnce, old] = [Number(arg('rounds', 30)), Number(arg('at-once', 5)), arg('old', null)];
const MOMENTS = ['accepted', 'written', 'spawned', 'changed'];
const WAYS = ['one', 'twice', 'reused', 'port'];
const until = async (what, ok, ms = 20_000) => { const end = Date.now() + ms; while (!ok()) { assert.ok(Date.now() < end, `waited in vain: ${what}`); await sleep(10); } };

const at = new Map(); // round -> what it waits for: told when the program runs out of things to wait for
process.on('beforeExit', () => { console.error(JSON.stringify([...at])); });
async function round(n) {
  const now = (what) => at.set(n, what);
  const [moment, way, record] = [MOMENTS[n % 4], WAYS[Math.floor(n / 4) % 4], n % 2 === 0];
  const kids = [];
  const pids = () => (existsSync(pidFile) ? readFileSync(pidFile, 'utf8').split('\n').filter(Boolean).map(Number) : []);
  const h = home({ agent: `
    import { writeFileSync } from 'node:fs'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';
    const here = dirname(fileURLToPath(import.meta.url)); appendFileSync(join(here, 'pids.txt'), process.pid + '\\n');
    const say = (m) => process.stdout.write(JSON.stringify(m) + '\\n');
    say({ type: 'thread.started', thread_id: 't1' });
    say({ type: 'item.started', item: { id: 'i1', type: 'command_execution', command: 'make deploy' } });
    setTimeout(() => { writeFileSync(join(process.cwd(), 'made.txt'), 'x'); }, 400);` });
  const pidFile = join(h.dir, 'pids.txt');
  try {
    setRecording(record, h.env);
    let port = await freePort();
    const open = (o) => { const x = start(null, h, port, o); kids.push(x); return x; };
    const a = open();
    now('first start');
    assert.equal(await a.said(), 'READY', a.err);
    let api = await page(port);
    const chat = await api('chats', { cwd: h.cwd });
    const file = (id) => { try { return loadChat(h.cfg(), id); } catch { return null; } };
    const sent = api.begun(`chats/${chat.id}/send`, { text: 'deploy it' }).catch(() => 0);
    let accepted = false;
    if (moment === 'accepted') { accepted = true; assert.equal(await sent, 200); }
    if (moment === 'written') await until('the turn on disk', () => file(chat.id)?.pendingTurn);
    if (moment === 'spawned') await until('the agent', () => h.calls() > 0);
    if (moment === 'changed') await until('a changed file', () => existsSync(join(h.cwd, 'made.txt')));
    if (['spawned', 'changed'].includes(moment)) { accepted = true; assert.equal((await api(`chats/${chat.id}/queue`, { text: 'and then this' })).status, 200); }
    now('kill');
    a.kid.kill('SIGKILL'); await a.gone;
    const before = h.calls();
    // what else waits: a time that is due now
    const c = h.cfg();
    const { createChat } = await import('../src/chats.mjs');
    const timed = createChat(c, { cwd: h.cwd });
    timed.schedules = [{ id: 's1', enabled: true, kind: 'daily', at: '03:00', prompt: 'every day', nextAt: Date.now() - 60_000 }];
    saveChat(c, timed);

    let other = null;
    if (way === 'port') {
      other = net.createServer((s) => s.destroy());
      now('listen');
      await new Promise((ok) => { other.listen(port, '127.0.0.1', ok); });
      const x = open({ safe: 'bbbb0001' });
      now('foreign port');
      assert.equal(await x.said(), 'GONE');
      assert.equal(other.listening, true);
      now('close port');
      await new Promise((ok) => { other.close(ok); });
    }
    const tries = way === 'twice' ? [open({ safe: 'bbbb0002' }), open({ safe: 'bbbb0003' })] : [open({ safe: 'bbbb0004' })];
    now('safe start');
    const said = await Promise.all(tries.map((x) => x.said()));
    assert.equal(said.filter((s) => s === 'READY').length, 1, `${said} ${tries.map((x) => x.err).join('\n')}`);
    if (way === 'reused') assert.equal(await open({ safe: 'bbbb0005' }).said(), 'REUSED');
    now('quiet');
    api = await page(port);
    await sleep(8000); // cut off turns are looked at after 2 s, schedules after 5 s, quota after 6 s
    assert.equal(h.calls(), before, 'an agent was called by itself');
    const d = await api('recovery');
    assert.equal(d.safe, true);
    const it = d.items.find((x) => x.chat === chat.id);
    const kept = JSON.stringify([it ? loadChat(h.cfg(), chat.id).interrupted?.text : null, readQueue(h.cfg(), chat.id), (await api(`chats/${chat.id}`)).transcript]);
    if (accepted) assert.match(kept, /deploy it/, 'a request that was accepted is lost');
    if (before) assert.notEqual(it?.ran, 'no', 'the agent had it, and it is told as not run');
    if (it) assert.ok(['maybe', 'unknown', 'no'].includes(it.ran));
    if (['spawned', 'changed'].includes(moment)) assert.match(kept, /and then this/, 'a queued message is lost');
    assert.ok(readQueue(h.cfg(), chat.id).every((q) => ['held', 'unknown'].includes(q.state)));
    if (old) {
      for (const x of kids) x.kid.kill('SIGKILL');
      now('all gone');
      await Promise.all(kids.map((x) => x.gone));
      const t = loadChat(h.cfg(), timed.id); t.schedules[0].enabled = false; saveChat(h.cfg(), t); // a schedule is yours to run: an older one catches up on it
      const x = open({ from: resolve(old) });
      now('older start');
      assert.equal(await x.said(), 'READY', x.err);
      await sleep(8000);
      assert.equal(h.calls(), before, 'the older ACVX sent something by itself');
      assert.ok(safeMark(h.env), 'the mark is still there for the way back');
    }
    return { moment, way, record, calls: before, ran: it?.ran ?? null };
  } finally {
    now('ending');
    for (const x of kids) x.kid.kill('SIGKILL');
    await Promise.all(kids.map((x) => x.gone));
    for (const pid of pids()) try { process.kill(pid, 'SIGKILL'); } catch { /* ended */ }
    at.delete(n);
  }
}

const done = []; const failed = [];
let next = 0;
await Promise.all(Array.from({ length: atOnce }, async () => {
  while (next < rounds) {
    const n = next; next += 1;
    try { done.push(await round(n)); } catch (e) { failed.push({ n, moment: MOMENTS[n % 4], way: WAYS[Math.floor(n / 4) % 4], why: String(e.stack ?? e).slice(0, 1500) }); }
  }
}));
const count = (k) => Object.fromEntries([...new Set(done.map((x) => x[k]))].map((v) => [v, done.filter((x) => x[k] === v).length]));
console.log(JSON.stringify({ system: `${process.platform} ${process.arch}`, rounds, passed: done.length, moment: count('moment'), way: count('way'), record: count('record'), ran: count('ran'), old: Boolean(old), failed }, null, 1));
process.exit(failed.length ? 1 : 0);
