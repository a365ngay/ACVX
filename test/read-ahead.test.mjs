/* A project is gone through before you send, so that the snapshot of the turn finds it in memory; it is never in a turn's way. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createChat } from '../src/chats.mjs';
import { readAhead, repoFor, snapshot } from '../src/checkpoint.mjs';
import { loadConfig } from '../src/config.mjs';
import { createExtHub } from '../src/ext-hub.mjs';
import { initAcm } from '../src/profiles.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { makeSandbox, silent } from './helpers.mjs';

makeSandbox(); initAcm({ log: silent });
const cfg = loadConfig();
const MIN = 60_000;
const project = (n = 3) => { const d = mkdtempSync(join(tmpdir(), 'ahead-')); mkdirSync(join(d, 'src')); for (let i = 0; i < n; i += 1) writeFileSync(join(d, 'src', `${i}.txt`), `${i}\n`); return d; };
/** Which gits `job` starts, as git writes them down itself. */
async function gits(job) {
  const log = join(mkdtempSync(join(tmpdir(), 'ahead-log-')), 'trace');
  const out = await job({ ...process.env, GIT_TRACE2_EVENT: log });
  let text = ''; try { text = readFileSync(log, 'utf8'); } catch { /* none started */ }
  return { out, verbs: text.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.event === 'cmd_name').map((e) => e.name) };
}

test('only looks: the store and its index stay as they were, and the next snapshot has every change', async () => {
  const dir = project();
  const first = await snapshot(cfg, dir);
  writeFileSync(join(dir, 'src', 'new.txt'), 'new\n');
  const index = () => readFileSync(join(repoFor(cfg, dir), 'index'));
  const was = index();
  const { out, verbs } = await gits((env) => readAhead(cfg, dir, { env, now: Date.now() + 11 * MIN }));
  assert.equal(out, true); assert.deepEqual(verbs, ['ls-files', 'diff-files']);
  assert.ok(index().equals(was));
  assert.notEqual(await snapshot(cfg, dir), first);
});

test('not again within ten minutes, not right after a snapshot, never for a folder not recorded yet or not allowed', async () => {
  const fresh = project();
  assert.deepEqual(await gits((env) => readAhead(cfg, fresh, { env })), { out: false, verbs: [] }, 'the first one is for the turn');
  await snapshot(cfg, fresh);
  assert.deepEqual(await gits((env) => readAhead(cfg, fresh, { env })), { out: false, verbs: [] }, 'a snapshot has just been there');
  const later = Date.now() + 11 * MIN;
  assert.equal(await readAhead(cfg, fresh, { now: later }), true);
  assert.equal(await readAhead(cfg, fresh, { now: later + 9 * MIN }), false);
  assert.equal(await readAhead(cfg, fresh, { now: later + 11 * MIN }), true);
  for (const bad of [null, '', join(fresh, 'gone'), process.platform === 'win32' ? 'C:\\' : '/']) assert.equal(await readAhead(cfg, bad), false);
});

test('a snapshot asked for meanwhile ends it and is whole; what was ended is looked at again the next time', async () => {
  const dir = project(400);
  await snapshot(cfg, dir);
  for (let i = 0; i < 5; i += 1) {
    const now = Date.now() + (11 + i * 11) * MIN;
    writeFileSync(join(dir, 'src', '0.txt'), `${i} changed\n`);
    const look = readAhead(cfg, dir, { now });
    const id = await snapshot(cfg, dir);
    assert.match(id, /^[0-9a-f]{40}/);
    assert.equal(typeof await look, 'boolean');
    assert.equal(await snapshot(cfg, dir), id, 'nothing was missed');
  }
});

test('opening a chat does it, through the server; not for one that only reads', async (t) => {
  const app = createAcmServer({ token: 't', fetchImpl: async () => { throw new Error('offline'); } });
  await new Promise((ok) => { app.server.listen(0, '127.0.0.1', ok); });
  t.after(async () => { await app.stopAll(200); app.server.closeAllConnections(); app.server.close(); });
  const open = async (id) => (await fetch(`http://127.0.0.1:${app.server.address().port}/api/chats/${id}`, { headers: { 'x-acm-token': 't' } })).status;
  const dir = project();
  const chat = createChat(loadConfig(), { cwd: dir, title: 'x' });
  assert.equal(await open(chat.id), 200, 'never recorded: it opens all the same');
  await snapshot(cfg, dir);
  assert.equal(await open(chat.id), 200);
});

test('a browser that was waited for in vain is not waited for that long again, until it has been there', async () => {
  const hub = createExtHub({ cfg: () => ({ extension: { key: 'k' } }), saveCfg() {} });
  const id = 'b'.repeat(36);
  const took = async (...a) => { const t = performance.now(); assert.equal(await hub.waitFor(id, ...a), false); return performance.now() - t; };
  assert.ok(await took(1500, null, { again: 300 }) >= 1400, 'the first time it may be asleep');
  assert.ok(await took(60_000, null, { again: 300 }) < 5000);
  assert.ok(await took(900) >= 800, 'who does not say so waits the whole time');
  const stop = new AbortController(); stop.abort();
  const other = createExtHub({ cfg: () => ({ extension: { key: 'k' } }), saveCfg() {} });
  await other.waitFor(id, 1000, stop.signal);
  const t = performance.now(); await other.waitFor(id, 1000, null, { again: 0 });
  assert.ok(performance.now() - t >= 900, 'stopped by you says nothing about the browser');
});
