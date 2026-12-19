/* Where the time of a turn goes: measured on this machine, without anything of yours in it. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { addProfile, initAcm } from '../src/profiles.mjs';
import { saveConfig } from '../src/config.mjs';
import { closeWarmCodex } from '../src/codex-server.mjs';
import { closeWarmClaude, runTurn } from '../src/runners.mjs';
import { createTiming, saveTiming, timingsFile, timingStats, withTiming } from '../src/turn-timing.mjs';
import { createAcmServer } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
const cfg = initAcm({ log: silent });
const script = join(root, 'fake-claude.mjs');
writeFileSync(script, `#!/usr/bin/env node
import { createInterface } from 'node:readline';
const out = (o) => console.log(JSON.stringify(o));
const id = process.argv[process.argv.findIndex((a) => a === '--session-id' || a === '--resume') + 1];
out({ type: 'system', subtype: 'init', session_id: id });
for await (const line of createInterface({ input: process.stdin })) {
  out({ ...JSON.parse(line), isReplay: true });
  out({ type: 'assistant', message: { content: [{ type: 'text', text: 'secret answer' }] } });
  out({ type: 'result', subtype: 'success', session_id: id, result: 'secret answer' });
}
`, { mode: 0o755 });
const bin = process.platform === 'win32' ? join(root, 'claude.cmd') : script;
if (bin !== script) writeFileSync(bin, '@ECHO off\r\n"%dp0%\\fake-claude.mjs" %*\r\n');
Object.assign(cfg.providers.claude, { bin, keepWarm: { max: 1, idleMinutes: 5 } });
const profile = addProfile(cfg, { name: 'c2', kind: 'claude' }, { log: silent });
after(() => { closeWarmClaude(); closeWarmCodex(); });

const rows = () => readFileSync(timingsFile(), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

test('the parts add up, and what is missing stays empty', () => {
  let clock = 0;
  const t = createTiming(() => clock);
  clock = 40; t.call('claude');
  clock = 540; t.mark('ready');
  clock = 1540; t.mark('first');
  clock = 1600; t.mark('first'); t.mark('ready');
  clock = 3000;
  t.warm('expired');
  t.warm('hit'); // the same turn going on: how it began counts
  assert.deepEqual(t.result({ ok: true, painted: 1565 }), { provider: 'claude', ok: true, warm: 'expired', prepare: 40, start: 500, wait: 1000, show: 25, total: 3000 });
  t.mark('over');
  clock = 9000;
  assert.equal(t.result({ ok: true }).total, 3000);
  assert.equal(t.result({ ok: true }).show, null);
  t.call('codex');
  assert.equal(t.result({ ok: true }), null, 'went on with another account');
  assert.equal(createTiming().result({ ok: true }), null, 'no CLI ran');
});

test('a real run: why it had a kept process or not', async () => {
  const turn = async (vendorSessionId, extraArgs = []) => {
    const timing = createTiming();
    const r = await withTiming(timing, () => runTurn({ cfg, profile, settings: { extraArgs }, prompt: 'secret prompt', cwd: root, inject: {}, vendorSessionId, onEvent() {}, onPreview() {} }));
    assert.ok(r.ok, JSON.stringify(r));
    return { id: r.vendorSessionId, ...timing.result({ ok: r.ok }) };
  };
  const first = await turn(null);
  assert.equal(first.warm, 'new');
  for (const part of ['prepare', 'start', 'wait', 'total']) assert.ok(Number.isInteger(first[part]), part);
  const again = await turn(first.id);
  assert.equal(again.warm, 'hit');
  assert.ok(again.start < 50, `${again.start} ms`);
  assert.equal((await turn(first.id, ['--x'])).warm, 'changed');
  const other = await turn(null); // one is kept: the older goes
  assert.equal((await turn(first.id, ['--x'])).warm, 'limit');
  assert.equal((await turn(other.id)).warm, 'limit');
  closeWarmClaude();
  assert.equal((await turn(other.id)).warm, 'ended');
  assert.equal((await turn('00000000-0000-4000-8000-000000000000')).warm, 'none');
});

test('p50, p95 and the share of kept processes; old lines go away', () => {
  const now = Date.now();
  saveTiming({ provider: 'codex', ok: true, total: 1 }, { now: now - 40 * 86_400_000 });
  for (let i = 1; i <= 100; i += 1) saveTiming({ provider: 'codex', ok: i !== 100, warm: i <= 80 ? 'hit' : i <= 90 ? 'expired' : 'new', prepare: i, start: null, total: i * 10 }, { now });
  saveTiming(null);
  const [codex] = timingStats({ now }).providers;
  assert.deepEqual(codex, { provider: 'codex', turns: 100, parts: { prepare: { n: 99, p50: 50, p95: 95 }, start: null, wait: null, show: null, total: { n: 99, p50: 500, p95: 950 } }, warm: { hits: 80, could: 90, cold: { expired: 10, new: 10 } } });
  assert.equal(rows().length, 100);
  writeFileSync(timingsFile(), 'not json\n{"at":"x"}\n');
  assert.deepEqual(timingStats({ now }).providers, []);
});

test('a chat turn is kept with its time on screen, and nothing that tells what it was', async () => {
  writeFileSync(timingsFile(), '');
  saveConfig(cfg);
  const cwd = mkdtempSync(join(root, 'my-secret-project-'));
  const { server } = createAcmServer({ spawnLogin() {}, ensure: async (_, b) => b });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const token = /name="acm-token" content="([^"]+)"/.exec(await (await fetch(base)).text())[1];
    const call = async (path, body) => fetch(`${base}/api/${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-acm-token': token }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const chat = await (await call('chats', { cwd, profile: 'c2' })).json();
    await (await call(`chats/${chat.id}/send`, { text: 'secret prompt' })).text();
    assert.equal((await call(`chats/${chat.id}/painted`, { ms: 60_000 })).status, 200);
    assert.equal((await call(`chats/${chat.id}/painted`, { ms: 'x' })).status, 400);
    const [row] = rows();
    assert.equal(rows().length, 1);
    assert.deepEqual(Object.keys(row).sort(), ['at', 'ok', 'prepare', 'provider', 'show', 'start', 'total', 'wait', 'warm']);
    assert.ok(row.show > 0);
    assert.doesNotMatch(readFileSync(timingsFile(), 'utf8'), /secret|c2/);
    assert.equal((await (await call('timings?days=7')).json()).providers[0].turns, 1);
  } finally { server.closeAllConnections(); server.close(); }
});
