import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { createChat, deleteChat } from '../src/chats.mjs';
import { folderOf, repoFor, snapshot } from '../src/checkpoint.mjs';
import { loadConfig, saveConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { normCwd } from '../src/projects.mjs';
import { createUpkeep, sizeOf, storageUse } from '../src/storage.mjs';
import { createAcmServer } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
initAcm({ log: silent });
const cfg = loadConfig();
const HOUR = 3_600_000;
const mark = () => JSON.parse(readFileSync(join(cfg.hub, 'storage.json'), 'utf8'));

const dirs = [];
for (const n of [0, 1, 2]) {
  const dir = mkdtempSync(join(root, `p${n}-`));
  writeFileSync(join(dir, 'a.txt'), `${n}`);
  await snapshot(cfg, dir);
  dirs.push(dir);
}

test('upkeep: once a day, after a while, and only when nothing runs', async () => {
  let at = Date.now();
  let turn = false;
  const seen = [];
  const u = createUpkeep({ cfg: () => cfg, now: () => at, busy: (key) => (key ? false : turn), tidy: async (dir, how) => { seen.push([dir, how.cwd, how.days]); return null; } });
  const rounds = async () => { u.tick(); while (u.view(cfg).working) await new Promise((ok) => setTimeout(ok, 5)); return seen.splice(0).length; };
  assert.equal(await rounds(), 0, 'ACVX was opened just now');
  at += 11 * 60_000;
  turn = true;
  assert.equal(await rounds(), 0, 'a turn runs');
  turn = false;
  u.tick();
  while (u.view(cfg).working) await new Promise((ok) => setTimeout(ok, 5));
  assert.deepEqual(seen.splice(0).sort(), dirs.map((d) => [repoFor(cfg, d), d, 30]).sort());
  at += 23 * HOUR;
  assert.equal(await rounds(), 0);
  at += 2 * HOUR;
  assert.equal(await rounds(), 3, 'the next day');
  turn = true;
  at += 30 * HOUR;
  assert.equal(await rounds(), 0, 'it waits for the turn');
  at += 10 * HOUR;
  assert.equal(await rounds(), 3, 'but not for ever');
  turn = false;
  cfg.storage = { auto: false };
  at += 48 * HOUR;
  assert.equal(await rounds(), 0, 'turned off');
  delete cfg.storage;
});

test('upkeep: a store in use is left and taken up again an hour later; what was freed adds up', async () => {
  let at = Date.now() + 1000 * HOUR;
  let used = normCwd(dirs[1]);
  const seen = [];
  const u = createUpkeep({ cfg: () => cfg, now: () => at, busy: (key) => key === used, tidy: async (dir, { cwd }) => { seen.push(cwd); if (cwd === dirs[2]) throw new Error('đĩa hỏng'); return null; } });
  at += HOUR;
  await u.start().over;
  assert.deepEqual([seen.splice(0).sort(), mark().left, mark().error], [[dirs[0], dirs[2]].sort(), 2, 'đĩa hỏng']);
  used = null;
  at += HOUR / 2;
  u.tick();
  assert.equal(u.view(cfg).working, null);
  at += HOUR;
  u.tick();
  assert.ok(u.view(cfg).working);
  await u.close();
  assert.equal(u.view(cfg).working, null, 'ACVX quits');
});

test('upkeep: a store made by an older ACVX is known by the chats of its folder, deleted ones too', async () => {
  const other = mkdtempSync(join(root, 'cũ-'));
  writeFileSync(join(other, 'a.txt'), '1');
  await snapshot(cfg, other);
  const store = repoFor(cfg, other);
  assert.equal(folderOf(store), other);
  writeFileSync(join(store, 'acvx-folder'), '');
  const seen = new Map();
  const round = () => createUpkeep({ cfg: () => cfg, busy: () => false, tidy: async (dir, { cwd }) => { seen.set(dir, cwd); return null; } }).start().over;
  await round();
  assert.equal(seen.get(store), null);
  deleteChat(cfg, createChat(cfg, { cwd: other }).id);
  await round();
  assert.equal(seen.get(store), other);
});

test('storage: sizes, settings and the round through the page’s requests', async () => {
  mkdirSync(join(cfg.hub, 'attachments', 'x'), { recursive: true });
  writeFileSync(join(cfg.hub, 'attachments', 'x', 'tệp'), 'a'.repeat(5000));
  assert.equal(await sizeOf(join(cfg.hub, 'attachments')), 5000);
  assert.equal(await sizeOf(join(cfg.hub, 'không có')), 0);
  const use = await storageUse(cfg);
  assert.ok(use.undo > 1000 && use.attachments === 5000 && use.chats > 0, JSON.stringify(use));

  saveConfig(cfg);
  const { server, token, stopAll } = createAcmServer();
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const call = async (method, path, body) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, { method, headers: { 'x-acm-token': token, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, ...(await r.json()) };
  };
  try {
    const first = await call('GET', 'storage?use=1');
    assert.deepEqual([first.status, first.auto, first.days, first.use.attachments], [200, true, 30, 5000]);
    assert.equal((await call('PATCH', 'storage', { days: 5 })).status, 400);
    const set = await call('PATCH', 'storage', { days: 90, auto: false });
    assert.deepEqual([set.auto, set.days, loadConfig().storage], [false, 90, { auto: false, days: 90 }]);
    assert.equal((await call('POST', 'storage/tidy')).status, 202);
    let v;
    do v = await call('GET', 'storage'); while (v.working);
    assert.deepEqual([v.last.left, v.last.error], [0, null]);
    assert.ok(Date.now() - v.last.at < 60_000);
    assert.ok(dirs.every((d) => existsSync(repoFor(cfg, d))));
  } finally { await stopAll(100); server.closeAllConnections(); server.close(); }
});
