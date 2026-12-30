/* Review 7, F71: what runs from a timer never ends the server, and one chat does not keep another from its schedule. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs, { mkdtempSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { makeSandbox, silent } from './helpers.mjs';
import { chatPaths, chatsDir, createChat, loadChat, saveChat } from '../src/chats.mjs';
import { container } from '../src/contain.mjs';
import { initAcm } from '../src/profiles.mjs';
import { createAcmServer } from '../src/web/server.mjs';

const { root } = makeSandbox();
const cfg = initAcm({ log: silent });
const sent = [];
const app = createAcmServer({ token: 'fake', ensure: async (_, b) => b, fetchImpl: async () => { throw Error('offline'); },
  runTurn: async (x) => { sent.push(x.prompt ?? ''); return { ok: true, text: 'done' }; } });
await new Promise((ok) => { app.server.listen(0, '127.0.0.1', ok); });
test.after(async () => { await app.stopAll(); app.server.close(); });

const due = (name) => {
  const chat = createChat(cfg, { cwd: mkdtempSync(join(tmpdir(), 'r7t-')) });
  chat.schedules = [{ id: name, prompt: `việc ${name}`, kind: 'interval', every: 60, enabled: true, nextAt: 1 }];
  saveChat(cfg, chat);
  return chat.id;
};
const off = (id) => { const c = loadChat(cfg, id); c.schedules = []; saveChat(cfg, c); };
const over = async () => { while (app.status().turns) await new Promise((ok) => { setTimeout(ok, 10); }); };
const schedule = (id) => loadChat(cfg, id).schedules[0];
const call = async (method, path, body) => {
  const res = await fetch(`http://127.0.0.1:${app.server.address().port}/api/${path}`, { method, headers: { 'x-acm-token': 'fake', 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
/** fs.renameSync fails for the files that `hit` names: before the new file is in place, or after. */
async function failing(hit, code, after, work) {
  const real = fs.renameSync;
  fs.renameSync = (from, to) => {
    if (!hit(String(to))) return real(from, to);
    if (after) real(from, to);
    throw Object.assign(new Error(code), { code });
  };
  syncBuiltinESMExports();
  try { return await work(); } finally { fs.renameSync = real; syncBuiltinESMExports(); }
}

test('a job that throws or whose promise fails ends nothing; it is written down once, without its text', async () => {
  const lines = [];
  const contain = container({ log: (l) => lines.push(l), now: () => 0 });
  const bad = contain('one', () => { throw Object.assign(new Error('C:\\secret\\path'), { code: 'EACCES' }); });
  const late = contain('two', async () => { throw new TypeError('secret'); });
  for (let i = 0; i < 100; i += 1) { assert.equal(bad(), undefined); assert.equal(await late(), undefined); }
  assert.equal(contain('three', () => 7)(), 7);
  assert.equal(lines.length, 2);
  assert.match(lines[0], /one EACCES$/); assert.match(lines[1], /two TypeError$/);
  assert.doesNotMatch(lines.join(), /secret/);
});

for (const code of ['EACCES', 'ENOSPC']) {
  test(`${code} before the save: that chat has nothing started and is due again; the other one runs`, async () => {
    const [a, b] = [due(`a${code}`), due(`b${code}`)];
    const file = chatPaths(cfg, a).meta;
    sent.length = 0;
    await failing((to) => to === file, code, false, () => {
      const got = app.tickSchedules();
      assert.deepEqual(got.map((x) => x.chat), [b]);
    });
    await over();
    assert.equal(sent.length, 1);
    assert.equal(schedule(a).nextAt, 1); assert.equal(schedule(a).stuck, undefined);
    assert.deepEqual(app.tickSchedules().map((x) => x.chat), [a], 'the disk works again: it has its time, once');
    await over();
    assert.equal(sent.length, 2);
    assert.deepEqual(app.tickSchedules(), []);
    off(a); off(b);
  });
  test(`${code} after the save: nobody knows, so nothing goes out until you looked`, async () => {
    const a = due(`c${code}`);
    const file = chatPaths(cfg, a).meta;
    sent.length = 0;
    await failing((to) => to === file, code, true, () => { assert.deepEqual(app.tickSchedules(), []); });
    // long after its next time, over and over
    for (let i = 0; i < 100; i += 1) assert.deepEqual(app.tickSchedules(Date.now() + 5 * 3_600_000), []);
    assert.equal(sent.length, 0);
    // a server started anew does not run it either once that is on disk
    await new Promise((ok) => { setTimeout(ok, 3500); });
    assert.ok(schedule(a).stuck);
    const r = await call('PATCH', `chats/${a}/schedules/${schedule(a).id}`, { enabled: true });
    assert.equal(r.status, 200); assert.equal(r.body.chat.schedules[0].stuck, undefined);
    assert.equal(app.tickSchedules(Date.now() + 5 * 3_600_000).length, 1, 'you looked: it goes on');
    await over();
    assert.equal(sent.length, 1);
    off(a);
  });
}

test('a damaged chat, or a damaged schedule, does not keep the others from their time', async () => {
  const [a, b, c] = [due('d1'), due('d2'), due('d3')];
  const broken = loadChat(cfg, a); broken.schedules = [null, { id: 'x', enabled: true, nextAt: 1, kind: 'daily', prompt: 'x' }]; saveChat(cfg, broken);
  writeFileSync(chatPaths(cfg, b).meta, '{"id":');
  sent.length = 0;
  assert.deepEqual(app.tickSchedules().map((x) => x.chat), [c]);
  await over();
  assert.equal(sent.length, 1);
  unlinkSync(chatPaths(cfg, b).meta);
  off(a); off(c);
});

test('a run that could not begin is said, not sent again', async () => {
  const a = due('m1');
  const chat = loadChat(cfg, a); chat.placeAsk = true; saveChat(cfg, chat); // refused before anything of it began
  sent.length = 0;
  assert.deepEqual(app.tickSchedules(), []);
  await new Promise((ok) => { setTimeout(ok, 50); });
  assert.ok(schedule(a).missedAt); assert.ok(schedule(a).nextAt > Date.now());
  assert.deepEqual(app.tickSchedules(), []); assert.equal(sent.length, 0);
  off(a);
});

test('100 rounds while the folder of the chats is not readable; how many schedules are on is not forgotten', async () => {
  const a = due('n1'); const c = loadChat(cfg, a); c.schedules[0].nextAt = Date.now() + 3_600_000; saveChat(cfg, c);
  app.tickSchedules();
  assert.equal(app.status().busy, true);
  const dir = chatsDir(cfg);
  renameSync(dir, `${dir}.held`);
  try {
    writeFileSync(dir, 'not a folder');
    for (let i = 0; i < 100; i += 1) { assert.deepEqual(app.tickSchedules(), []); app.tickQuotaWait(); app.tickClis(); app.tickBrief(); app.tickTelegram(); app.tickUpkeep(); app.tickCopies(); }
    assert.equal(app.status().busy, true, 'ACVX does not close for want of schedules');
  } finally { unlinkSync(dir); renameSync(`${dir}.held`, dir); }
  off(a);
});

test('the real server, with its own timers, outlives the folder of its chats', { timeout: 60_000 }, async () => {
  // timers run 100 times as fast there; everything else is as it is
  const file = join(root, 'child.mjs');
  const url = (p) => new URL(`../${p}`, import.meta.url).href;
  writeFileSync(file, `
    const every = globalThis.setInterval, once = globalThis.setTimeout;
    globalThis.setInterval = (f, ms, ...a) => every(f, ms >= 5000 ? ms / 100 : ms, ...a);
    globalThis.setTimeout = (f, ms, ...a) => once(f, ms >= 1500 && ms <= 6000 ? ms / 100 : ms, ...a);
    globalThis.fetch = async () => { throw new Error('offline'); }; // nobody is asked for quota
    const { startWebUi } = await import(${JSON.stringify(url('src/web/server.mjs'))});
    const s = await startWebUi({ port: 0 });
    console.log('UP ' + s.url);
    process.stdin.on('data', () => { process.exit(0); });
  `);
  const kid = spawn(process.execPath, [file], { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = ''; let err = ''; let ended = null;
  kid.stdout.on('data', (d) => { out += d; }); kid.stderr.on('data', (d) => { err += d; });
  const gone = new Promise((ok) => { kid.on('exit', (code) => { ended = code; ok(code); }); });
  while (!/UP http/.test(out) && ended === null) await new Promise((ok) => { setTimeout(ok, 20); });
  assert.equal(ended, null, err);
  const dir = chatsDir(cfg);
  // the server goes on meanwhile: it may have made the folder anew, empty, or be looking into it at this moment
  const inPlace = async (step, clear = () => {}) => {
    for (const end = performance.now() + 10_000; ;) {
      try { step(); return; } catch (e) { if (performance.now() > end) throw e; }
      await new Promise((ok) => { setTimeout(ok, 5); });
      try { clear(); } catch { /* not there, or in use: once more */ }
    }
  };
  try {
    await inPlace(() => renameSync(dir, `${dir}.held`));
    await inPlace(() => writeFileSync(dir, 'not a folder'), () => rmdirSync(dir));
    await new Promise((ok) => { setTimeout(ok, 4000); }); // more than ten rounds of the schedules
    assert.equal(ended, null, err);
    await inPlace(() => unlinkSync(dir));
    await inPlace(() => renameSync(`${dir}.held`, dir), () => rmdirSync(dir));
  } catch (e) { kid.kill(); throw e; }
  const port = /:(\d+)\//.exec(out)[1];
  assert.equal((await (await fetch(`http://127.0.0.1:${port}/healthz`)).json()).app, 'acm');
  kid.stdin.write('x');
  assert.equal(await gone, 0);
});
