/*
 * D11: the events the daily brief counts. The same one is never counted twice, whatever order it comes in; what could not
 * be written is a gap that is told; a program ended at any moment leaves a file that opens; a file that is damaged or
 * newer stays as it is; and no chat ever notices any of it.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

import { createChat, loadChat, readChatTranscript } from '../src/chats.mjs';
import { loadConfig, saveConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { createEvents, eventsFile } from '../src/proactive/events.mjs';
import { planExport } from '../src/transfer.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
initAcm({ log: silent });
const fresh = () => join(mkdtempSync(join(tmpdir(), 'acm-events-')), 'p', 'events.sqlite');
const T = 1_800_000_000_000;
const clock = (t = T) => Object.assign(() => clock.t, { set: (x) => { clock.t = x; } }, (clock.t = t, {}));
const turn = (n, more = {}) => ({ chat: `c${n % 7}`, turn: `t${n}`, kind: 'turn', state: 'ok', at: T + n, ...more });

test('1,000 events, repeated and in any order: each counts once', () => {
  const now = clock(T + 5000);
  const e = createEvents({ file: fresh(), now });
  const list = Array.from({ length: 400 }, (_, n) => turn(n));
  const told = [...list, ...list, ...list.slice(0, 200)];
  assert.equal(told.length, 1000);
  // shuffled the same way each time
  let seed = 7;
  for (let i = told.length - 1; i > 0; i -= 1) { seed = (seed * 48271) % 2147483647; const j = seed % (i + 1); [told[i], told[j]] = [told[j], told[i]]; }
  for (const x of told) assert.equal(e.record(x), true);
  const { events, gaps } = e.between(T - 1, T + 5000);
  assert.deepEqual(events.map((x) => x.turn), list.map((x) => x.turn));
  assert.deepEqual(gaps, []);
  // what makes it another one: its turn, kind or revision, and not when it was seen or what it says
  e.record(turn(1, { at: T + 900, state: 'failed' }));
  e.record(turn(1, { kind: 'check', revision: 'a' }));
  e.record(turn(1, { kind: 'check', revision: 'b' }));
  assert.equal(e.between(T - 1, T + 5000).events.length, 402);
  e.close();
});

test('closed and opened again: all there and no gap; not closed: a gap from what it saw last', () => {
  const file = fresh();
  const now = clock();
  let e = createEvents({ file, now });
  e.record(turn(1)); e.close();
  now.set(T + 10_000);
  e = createEvents({ file, now });
  assert.deepEqual(e.between(0, T + 10_000).gaps, []);
  assert.equal(e.between(0, T + 10_000).events.length, 1);
  e.close();
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `import { createEvents } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, '../src/proactive/events.mjs')).href)};
    const e = createEvents({ file: ${JSON.stringify(file)}, now: () => ${T + 20_000} }); e.record({ chat: 'c', turn: 'x', kind: 'turn', state: 'ok' }); process.kill(process.pid, 'SIGKILL');`]);
  assert.notEqual(child.status, 0);
  now.set(T + 50_000);
  e = createEvents({ file, now });
  assert.deepEqual(e.between(0, T + 50_000).gaps, [{ start: T + 20_000, stop: T + 50_000 }]);
  assert.equal(e.between(0, T + 50_000).events.length, 2);
  e.close();
});

test('ended before and after every commit: the file opens, an event is there whole or not at all, and told again it counts once', () => {
  const code = `import { createEvents } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, '../src/proactive/events.mjs')).href)};
    const [file, stop] = process.argv.slice(1); let n = 0;
    const e = createEvents({ file, now: () => ${T}, at: () => { n += 1; if (n === Number(stop)) process.kill(process.pid, 'SIGKILL'); } });
    e.watch(['p']); e.record({ chat: 'c', turn: '1', kind: 'turn', state: 'ok' }); e.keep({ day: '2027-01-15', zone: 'UTC', at: ${T}, body: { a: 1 } }); e.close(); console.log('steps ' + n);`;
  const run = (file, stop) => spawnSync(process.execPath, ['--input-type=module', '-e', code, file, String(stop)], { encoding: 'utf8' });
  const steps = Number(/steps (\d+)/.exec(run(fresh(), 0).stdout)[1]);
  assert.equal(steps, 10, 'opening, three writes and closing, each before and after');
  for (let stop = 1; stop <= steps; stop += 1) {
    const file = fresh();
    run(file, stop);
    const again = run(file, 0);
    assert.match(again.stdout, /steps/, `ended at ${stop}`);
    const e = createEvents({ file, now: () => T });
    assert.equal(e.between(0, T).events.length, 1, `ended at ${stop}`);
    assert.equal(e.briefs().length, 1, `ended at ${stop}`);
    assert.equal(e.trouble(), null);
    e.close();
  }
});

test('damaged, or written by a newer ACVX: said, never made anew, not a byte changed', () => {
  for (const [what, make] of [
    ['damaged', (f) => writeFileSync(f, 'not a database, whatever its name says'.repeat(40))],
    ['damaged', (f) => writeFileSync(f, Buffer.alloc(8192))],
    ['newer', (f) => { const d = new DatabaseSync(f); d.exec('CREATE TABLE later(x); PRAGMA user_version=2'); d.close(); }],
  ]) {
    const file = fresh();
    mkdirSync(dirname(file), { recursive: true });
    make(file);
    const was = readFileSync(file);
    const e = createEvents({ file, now: () => T });
    assert.equal(e.record(turn(1)), false);
    assert.equal(e.between(0, T), null);
    assert.equal(e.trouble(), what);
    e.close();
    assert.ok(readFileSync(file).equals(was));
    assert.deepEqual(readdirSync(dirname(file)), ['events.sqlite']);
  }
});

test('another ACVX has the file: this one writes nothing into it, and says so', () => {
  const file = fresh();
  const one = createEvents({ file, now: () => T });
  one.record(turn(1));
  const two = createEvents({ file, now: () => T });
  assert.equal(two.record(turn(2)), false);
  assert.equal(two.trouble(), 'busy');
  one.close();
  assert.equal(two.open(true), true);
  assert.equal(two.record(turn(3)), true);
  assert.equal(two.between(0, T + 10).gaps.length, 1, 'what it could not write meanwhile is a gap');
  two.close();
});

test('a write that fails: a gap from then on, and it goes on afterwards', () => {
  const now = clock();
  let full = false;
  const e = createEvents({ file: fresh(), now, at: (l) => { if (full && l === 'commit <') throw Object.assign(new Error('full'), { errcode: 5 }); } });
  assert.equal(e.record(turn(1)), true);
  full = true; now.set(T + 1000);
  assert.equal(e.record(turn(2)), false);
  assert.equal(e.between(0, T + 1000).gaps.length, 1, 'told at once');
  full = false; now.set(T + 9000);
  assert.equal(e.record(turn(3)), true);
  const x = e.between(0, T + 9000);
  assert.deepEqual(x.gaps, [{ start: T + 1000, stop: T + 9000 }]);
  assert.deepEqual(x.events.map((v) => v.turn), ['t1', 't3']);
  e.close();
});

test('projects: one that is chosen later has no past; none chosen, no past at all', () => {
  const now = clock();
  const e = createEvents({ file: fresh(), now });
  e.watch(['a']); now.set(T + 100); e.watch(['a', 'b']);
  assert.deepEqual(e.since(), { first: T, last: T + 100 });
  e.watch([]);
  assert.equal(e.since(), null);
  e.close();
});

test('closed for good: nothing opens the file again, neither the timer nor a turn that ends late', async () => {
  const { createBrief } = await import('../src/web/api-brief.mjs');
  const { eventsFile } = await import('../src/proactive/events.mjs');
  const hub = mkdtempSync(join(tmpdir(), 'acm-brief-end-'));
  const c = { hub, brief: { on: true, projects: [hub] } };
  const brief = createBrief({ cfg: () => c, env: { ACM_HOME: hub }, board: () => ({ waiting: [], running: [], done: [] }), accounts: () => [] });
  brief.tick();
  assert.ok(existsSync(eventsFile(hub)));
  brief.end();
  rmSync(eventsFile(hub));
  brief.tick();
  brief.record({ id: 'c1', cwd: hub }, { turn: 't', kind: 'turn', state: 'ok' });
  assert.equal(existsSync(eventsFile(hub)), false);
  rmSync(hub, { recursive: true, force: true });
});

test('in ACVX: off, no file; on, turns of the chosen projects only; a broken file harms no chat; in no export', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'acm-brief-p-'));
  const other = mkdtempSync(join(tmpdir(), 'acm-brief-q-'));
  let fails = false;
  const start = async () => {
    const x = createAcmServer({ token: 't', ensure: async (_, b) => b, runTurn: async () => (fails ? { ok: false, text: '', error: { kind: 'other', message: 'x' } } : { ok: true, text: 'xong' }) });
    await new Promise((ok) => x.server.listen(0, '127.0.0.1', ok));
    t.after(() => new Promise((ok) => { x.server.close(ok); x.server.closeAllConnections(); }));
    return x;
  };
  let app = await start();
  const send = async (id, text) => { const r = await fetch(`http://127.0.0.1:${app.server.address().port}/api/chats/${id}/send`, { method: 'POST', headers: { 'x-acm-token': 't', 'content-type': 'application/json' }, body: JSON.stringify({ text }) }); await r.text(); return r.status; };
  const cfg = loadConfig();
  const file = eventsFile(cfg.hub);
  const mine = createChat(cfg, { cwd }); const theirs = createChat(cfg, { cwd: other });
  try {
    await send(mine.id, 'một');
    assert.equal(existsSync(join(cfg.hub, 'proactive-v1')), false);
    saveConfig({ ...loadConfig(), brief: { on: true, projects: [cwd] } });
    app.tickBrief();
    await send(mine.id, 'hai'); fails = true; await send(mine.id, 'hỏng'); fails = false; await send(theirs.id, 'ba');
  } finally { await app.stopAll(100); }
  const db = new DatabaseSync(file, { readOnly: true });
  const rows = db.prepare('SELECT * FROM events ORDER BY at').all();
  const kept = JSON.stringify(['events', 'watched', 'briefs', 'gaps', 'runs'].map((n) => db.prepare(`SELECT * FROM ${n}`).all()));
  db.close();
  assert.deepEqual(rows.map((x) => [x.chat, x.kind, x.state]), [[mine.id, 'turn', 'ok'], [mine.id, 'turn', 'failed']]);
  for (const word of ['hai', 'hỏng', 'xong', cwd]) assert.ok(!kept.includes(JSON.stringify(word).slice(1, -1)), word);
  assert.ok(planExport(cfg, { native: true }).entries.every((x) => !/proactive/.test(x.name) && !/proactive/.test(x.file)));

  writeFileSync(file, 'broken'.repeat(500));
  app = await start();
  try {
    app.tickBrief();
    assert.equal(await send(mine.id, 'bốn'), 200);
    assert.equal(readChatTranscript(cfg, mine.id).at(-1).text, 'xong');
    assert.equal(loadChat(cfg, mine.id).pendingTurn, undefined);
    assert.equal(readFileSync(file, 'utf8'), 'broken'.repeat(500));
  } finally { await app.stopAll(100); }
});
