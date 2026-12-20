import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { acmHealth, replaceStale } from '../src/app.mjs';
import { buildId } from '../src/build-id.mjs';

// A stand-in for a running backend: answers /healthz and quits on an authenticated prepare-update.
async function fakeBackend({ build, pid = 4242, token = 'secret', accept = true, cut = false, slow = 0 } = {}) {
  const calls = [];
  const server = createServer((req, res) => {
    if (req.url === '/healthz') {
      setTimeout(() => res.end(JSON.stringify({ app: 'acm', ...(build ? { build } : {}), pid })), slow);
      return;
    }
    if (req.url === '/api/app/prepare-update' && req.method === 'POST') {
      calls.push(req.headers['x-acm-token']);
      const ok = accept && req.headers['x-acm-token'] === token;
      if (cut) res.destroy(); else res.end(JSON.stringify({ ok }));
      if (ok) setTimeout(() => { server.close(); server.closeAllConnections(); }, 50);
      return;
    }
    res.statusCode = 404;
    res.end();
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { server, port: server.address().port, calls, pid, token };
}

function home(t) {
  const dir = mkdtempSync(join(tmpdir(), 'acm-takeover-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { ACM_HOME: dir };
}

const control = (env, info) => writeFileSync(join(env.ACM_HOME, 'app-control.json'), JSON.stringify(info));

test('a backend running older code is asked to quit and the port frees', async (t) => {
  const env = home(t);
  const b = await fakeBackend({ build: 'old' });
  t.after(() => b.server.close());
  control(env, { pid: b.pid, port: b.port, token: b.token });
  assert.equal(await replaceStale(b.port, { env, build: 'new', waitMs: 3000 }), true);
  assert.deepEqual(b.calls, ['secret']);
});

test('a backend that quits before its answer is out was still replaced', async (t) => {
  const env = home(t);
  const b = await fakeBackend({ build: 'old', cut: true });
  t.after(() => b.server.close());
  control(env, { pid: b.pid, port: b.port, token: b.token });
  assert.equal(await replaceStale(b.port, { env, build: 'new', waitMs: 3000 }), true);
});

test('a backend that takes more than a second to answer is there, not gone', async (t) => {
  const env = home(t);
  const b = await fakeBackend({ build: 'old', slow: 1200 });
  t.after(() => b.server.close());
  control(env, { pid: b.pid, port: b.port, token: b.token });
  assert.equal((await acmHealth(b.port))?.build, 'old');
  assert.equal(await replaceStale(b.port, { env, build: 'new', waitMs: 3000 }), true);
  assert.deepEqual(b.calls, ['secret']);
  await assert.rejects(fetch(`http://127.0.0.1:${b.port}/healthz`), 'and it is gone when that is said');
});

test('a backend running this code is reused, never stopped', async (t) => {
  const env = home(t);
  const b = await fakeBackend({ build: 'same' });
  t.after(() => b.server.close());
  control(env, { pid: b.pid, port: b.port, token: b.token });
  assert.equal(await replaceStale(b.port, { env, build: 'same' }), false);
  assert.deepEqual(b.calls, []);
});

test('an older backend without a control file, or a busy one, is reused', async (t) => {
  const env = home(t);
  const legacy = await fakeBackend({}); // predates build ids: wrote no control file
  t.after(() => legacy.server.close());
  assert.equal(await replaceStale(legacy.port, { env, build: 'new' }), false);
  assert.deepEqual(legacy.calls, []);

  const busy = await fakeBackend({ build: 'old', accept: false }); // a login in progress
  t.after(() => busy.server.close());
  control(env, { pid: busy.pid, port: busy.port, token: busy.token });
  assert.equal(await replaceStale(busy.port, { env, build: 'new' }), false);
  assert.equal(busy.calls.length, 1);
});

test('a control file left by another process is not used against this backend', async (t) => {
  const env = home(t);
  const b = await fakeBackend({ build: 'old', pid: 100 });
  t.after(() => b.server.close());
  control(env, { pid: 999, port: b.port, token: b.token });
  assert.equal(await replaceStale(b.port, { env, build: 'new' }), false);
  assert.deepEqual(b.calls, []);
});

test('build id changes when a module changes', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'acm-build-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'a.mjs'), 'export const a = 1;');
  writeFileSync(join(dir, 'notes.txt'), 'ignored');
  const before = buildId(dir);
  assert.equal(buildId(dir), before);
  writeFileSync(join(dir, 'notes.txt'), 'still ignored');
  assert.equal(buildId(dir), before);
  writeFileSync(join(dir, 'a.mjs'), 'export const a = 22;');
  assert.notEqual(buildId(dir), before);
});
