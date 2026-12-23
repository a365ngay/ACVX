import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { createChat, deleteChat } from '../src/chats.mjs';
import { folderOf, repoFor, snapshot } from '../src/checkpoint.mjs';
import { loadConfig, saveConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { normCwd } from '../src/projects.mjs';
import { createUpkeep, sizeOf, storageSettings, storageUse } from '../src/storage.mjs';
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

test('A02-01: nothing is cleared by itself unless you turned it on: not on a new ACVX, not with settings that never said so', async () => {
  let shift = 0; // each a day of its own: the last round is written down
  for (const [storage, auto] of [[undefined, false], [{}, false], [{ days: 90 }, false], [{ auto: false }, false], [{ auto: 'yes' }, false], [{ auto: true }, true], [{ auto: true, days: 7 }, true]]) {
    assert.equal(storageSettings({ storage }).auto, auto, JSON.stringify(storage));
    let at = Date.now() + (shift += 100 * HOUR);
    const c = { ...cfg, storage };
    let rounds = 0;
    const written = [];
    const u = createUpkeep({ cfg: () => c, keep: (x) => written.push({ ...x.storage }), now: () => at, busy: () => false, tidy: async () => { rounds += 1; return null; } });
    for (const h of [0, 1, 30, 60]) { at += h * HOUR; const { tick } = u; tick(); while (u.view(c).working) await new Promise((ok) => setTimeout(ok, 2)); }
    assert.equal(rounds > 0, auto, JSON.stringify(storage));
    // ACVX 2.0 takes a missing answer for a yes: so it is written down, once, beside what you did choose
    assert.deepEqual(written, typeof storage?.auto === 'boolean' ? [] : [{ ...storage, auto: false }]);
  }
});

test('A02-01: a look clears nothing; a yes counts for that look only, and a store goes whole only when it is named', async () => {
  let at = Date.now();
  const ran = [];
  const what = (dir) => ({ key: `k${dirs.findIndex((d) => repoFor(cfg, d) === dir)}`, points: 5, oldPoints: 2, turns: 1, bytes: 1000, files: [], fileCount: 1, over: 0, used: 1, unused: dir === repoFor(cfg, dirs[2]), something: dir !== repoFor(cfg, dirs[2]) });
  const u = createUpkeep({ cfg: () => cfg, now: () => at, busy: () => false, preview: async (dir) => what(dir), tidy: async (dir, how) => { ran.push([dir, how.agreed?.key, how.whole]); return dir === repoFor(cfg, dirs[1]) ? 'changed' : 'less'; } });
  const look = async () => { await u.look().over; return u.view(cfg).look; };
  let l = await look();
  assert.deepEqual([l.projects, l.points, l.turns, l.files, l.bytes, l.unused.map((s) => s.folder)], [2, 4, 2, 2, 2000, [dirs[2]]]);
  assert.equal(u.agree({ id: 'x' }), null);
  assert.equal(u.agree({ id: l.id, whole: [l.stores[0].key] }), null, 'one in use cannot be named');
  u.forget();
  assert.equal(u.agree({ id: l.id }), null, 'you closed it');
  assert.equal(u.view(cfg).look, null);
  l = await look();
  at += 2 * HOUR;
  assert.equal(u.agree({ id: l.id }), null, 'too long ago');
  assert.deepEqual(ran, []);
  l = await look();
  await u.agree({ id: l.id }).over;
  assert.deepEqual(ran.splice(0).sort(), [[repoFor(cfg, dirs[0]), 'k0', false], [repoFor(cfg, dirs[1]), 'k1', false]].sort());
  assert.deepEqual([mark().changed, u.view(cfg).last.changed, u.agree({ id: l.id })], [1, 1, null]);
  l = await look();
  await u.agree({ id: l.id, whole: [l.unused[0].key] }).over;
  assert.deepEqual(ran.find((r) => r[2]), [repoFor(cfg, dirs[2]), 'k2', true]);
});

test('upkeep: once a day, after a while, and only when nothing runs', async () => {
  cfg.storage = { auto: true };
  let at = Date.now() + 1000 * HOUR;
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
  cfg.storage = { auto: true };
});

test('upkeep: a store in use is left and taken up again an hour later; what was freed adds up', async () => {
  let at = Date.now() + 2000 * HOUR;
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

  delete cfg.storage;
  saveConfig(cfg);
  // one nobody used for two months
  const store = repoFor(cfg, dirs[0]);
  const DAY = 24 * HOUR;
  const env = { ...process.env, GIT_AUTHOR_DATE: `${Math.floor((Date.now() - 60 * DAY) / 1000)} +0700`, GIT_COMMITTER_DATE: `${Math.floor((Date.now() - 60 * DAY) / 1000)} +0700` };
  writeFileSync(join(dirs[0], 'a.txt'), 'lâu rồi');
  await snapshot(cfg, dirs[0], 'cũ', { env });
  for (const f of ['index', 'acvx-folder']) utimesSync(join(store, f), new Date(Date.now() - 59 * DAY), new Date(Date.now() - 59 * DAY));
  const { server, token, stopAll } = createAcmServer();
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const call = async (method, path, body) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, { method, headers: { 'x-acm-token': token, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, ...(await r.json()) };
  };
  try {
    const first = await call('GET', 'storage?use=1');
    assert.deepEqual([first.status, first.auto, first.days, first.use.attachments], [200, false, 30, 5000]);
    assert.equal((await call('PATCH', 'storage', { days: 5 })).status, 400);
    const set = await call('PATCH', 'storage', { days: 90, auto: false });
    assert.deepEqual([set.auto, set.days, loadConfig().storage], [false, 90, { auto: false, days: 90 }]);
    const rest = async () => { let v; do { await new Promise((ok) => setTimeout(ok, 30)); v = await call('GET', 'storage'); } while (v.working); return v; };
    await call('PATCH', 'storage', { days: 30 });
    assert.equal((await call('POST', 'storage/tidy', {})).status, 400, 'not without a look');
    assert.equal((await call('POST', 'storage/tidy', { look: 'x' })).status, 409);
    assert.equal((await call('POST', 'storage/look')).status, 202);
    const { look, last } = await rest();
    assert.deepEqual([last?.at ?? 0, look.projects, look.unused.map((s) => [s.folder, s.points])], [mark().at, 0, [[dirs[0], 2]]]);
    assert.equal((await call('POST', 'storage/tidy', { look: look.id, whole: ['../x'] })).status, 409);
    assert.ok(existsSync(store), 'looking changed nothing');
    assert.equal((await call('POST', 'storage/tidy', { look: look.id, whole: [look.unused[0].key] })).status, 202);
    const v = await rest();
    assert.deepEqual([v.last.left, v.last.error, v.look], [0, null, null]);
    assert.ok(v.last.freed > 0 && Date.now() - v.last.at < 60_000);
    assert.deepEqual(dirs.map((d) => existsSync(repoFor(cfg, d))), [false, true, true]);
  } finally { await stopAll(100); server.closeAllConnections(); server.close(); }
});
