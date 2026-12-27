/*
 * M1: review packages. A change is checked on a clean copy of exactly its files; what ran half, or on other files than
 * the ones there now, never counts as passed; of two decisions one wins; the project's folder and its Git stay as they are.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { snapshot, turnChanges } from '../src/checkpoint.mjs';
import { createChat, loadChat, saveChat } from '../src/chats.mjs';
import { loadConfig, saveConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { setProjectCheck } from '../src/projects.mjs';
import { evidence } from '../src/review/evidence.mjs';
import { createReviews } from '../src/review/service.mjs';
import { openReviews, reviewDir } from '../src/review/store.mjs';
import { clearLeft, makeWorkspace } from '../src/review/workspace.mjs';
import { planExport } from '../src/transfer.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { labelled } from '../tools/review-bench.mjs';
import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
delete process.env.NODE_TEST_CONTEXT; // the projects' own node --test is one of its own, not a part of this one
initAcm({ log: silent });
const on = (is = true) => { const c = loadConfig(); c.review = { on: is }; saveConfig(c); return c; };
const cfg = on();

/** What the check does is in a file of the project: a test file for node --test. */
const PASS = "require('node:test')('một', () => {});\n";
const FAIL = "require('node:test')('một', () => { throw new Error('sai'); });\n";
const COMMAND = 'node --test';
const gitIn = (dir, ...args) => execFileSync('git', ['-c', 'core.autocrlf=false', '-C', dir, ...args], { encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });

/** A project with Git, a turn that changed a.test.js and added one file, and uncommitted work of yours beside it. */
async function project(body = PASS, { check = COMMAND, more = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'acm-review-'));
  gitIn(dir, 'init', '-q');
  writeFileSync(join(dir, 'a.test.js'), '// trước\n');
  writeFileSync(join(dir, '.gitignore'), 'bi-mat.txt\n');
  gitIn(dir, 'add', '-A');
  gitIn(dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'một');
  writeFileSync(join(dir, 'cua-toi.txt'), 'đang sửa dở');
  writeFileSync(join(dir, 'bi-mat.txt'), 'khoá');
  const { id } = createChat(cfg, { cwd: dir });
  const pre = await snapshot(cfg, dir);
  writeFileSync(join(dir, 'a.test.js'), body);
  writeFileSync(join(dir, 'mới.txt'), 'ữ');
  const cp = await turnChanges(cfg, dir, pre, await snapshot(cfg, dir), { ok: true, idx: 0 });
  const chat = loadChat(cfg, id); chat.checkpoints = [cp]; chat.title = 'Việc'; saveChat(cfg, chat);
  setProjectCheck(cfg, dir, { command: check, minutes: 1, ...more });
  return { dir, chat: id, change: cp.id };
}
const service = (t, more = {}) => { const s = createReviews({ cfg: loadConfig, ...more }); t.after(() => s.close()); return s; };
const work = () => { try { return readdirSync(join(reviewDir(cfg.hub), 'work')); } catch { return []; } };
const seen = (v) => [v.now.state, v.now.why, v.canApprove];

test('twelve results: three passed, three failed, three old, three cut off; each is called what it is, and only the passed can be approved', () => {
  const ran = (exit, counts, more = {}) => ({ state: 'ended', command: 'x', result: { kind: 'test', wide: true, exit, counts, ...more } });
  const n = (passed, failed) => ({ passed, failed, skipped: 0 });
  const now = { moved: [], command: 'x' };
  const cases = [
    ['passed', ran(0, n(3, 0)), now], ['passed', ran(0, n(1, 0)), now], ['passed', ran(0, n(900, 0)), now],
    ['failed', ran(1, n(2, 1)), now], ['failed', ran(0, n(2, 1)), now], ['failed', ran(2, undefined), now],
    ['stale', ran(0, n(3, 0)), { ...now, moved: ['a'] }], ['stale', ran(0, n(3, 0)), { ...now, command: 'y' }], ['stale', ran(0, n(3, 0)), { ...now, moved: null }],
    ['cut', { state: 'cut', command: 'x', result: null }, now], ['unverified', ran(null, n(3, 0), { end: 'stopped' }), now], ['unverified', ran(null, n(3, 0), { end: 'timeout' }), now],
  ];
  assert.deepEqual(cases.map(([, run, more]) => evidence(run, more).state), cases.map(([is]) => is));
  assert.equal(evidence(ran(0, n(3, 0))).state, 'stale', 'nobody looked: not passed');
  assert.equal(evidence(ran(0, n(3, 0), { changed: true }), now).state, 'unverified');
  assert.equal(evidence(null, now).state, 'none');
});

test('the same twelve with real commands on real copies', { timeout: 100_000 }, async () => {
  const all = await labelled();
  assert.deepEqual(all.filter((c) => !c.right), []);
  assert.equal(all.length, 12);
});

test('checked on a clean copy: the files of the package and no others; the project, its Git and its undo store stay as they are', async (t) => {
  const p = await project("const fs = require('fs');\nrequire('node:test')('một', () => { fs.writeFileSync('rác.txt', process.cwd()); fs.writeFileSync('a.test.js', 'khác'); if (fs.existsSync('bi-mat.txt')) throw 1; });\n");
  const s = service(t);
  const look = () => [gitIn(p.dir, 'status', '--porcelain=v2', '--branch'), gitIn(p.dir, 'count-objects', '-v'), gitIn(p.dir, 'worktree', 'list'), readdirSync(p.dir).map((f) => [f, statSync(join(p.dir, f)).mtimeMs])];
  const { id } = s.create(p.chat, p.change);
  await s.view(id);
  const before = look();
  s.run(id);
  await s.idle();
  const v = await s.view(id);
  assert.deepEqual(look(), before);
  assert.equal(existsSync(join(p.dir, 'rác.txt')), false);
  assert.deepEqual(seen(v), ['unverified', 'changed', false], 'it changed the files it looked at');
  assert.deepEqual(work(), [], 'the copy is gone');
  assert.equal(readFileSync(join(p.dir, 'cua-toi.txt'), 'utf8'), 'đang sửa dở');
});

test('passed: approved on exactly what you saw; failed: only returned; a decision is the last one', async (t) => {
  const s = service(t);
  const good = await project();
  const { id } = s.create(good.chat, good.change);
  assert.equal(s.create(good.chat, good.change).id, id, 'one package for a change');
  assert.deepEqual(seen(await s.view(id)), ['none', undefined, false]);
  await assert.rejects(s.decide(id, { decision: 'approve', version: (await s.view(id)).version }), /Chưa có kết quả/);
  const old = (await s.view(id)).version;
  s.run(id);
  assert.throws(() => s.run(id), /vừa thay đổi/, 'one check at a time');
  await s.idle();
  const v = await s.view(id);
  assert.deepEqual(seen(v), ['passed', undefined, true]);
  assert.equal(v.run.result.counts.passed, 1);
  assert.deepEqual(v.files.map((f) => f.path).sort(), ['a.test.js', 'mới.txt']);
  assert.match((await s.diff(id, 'mới.txt')).text, /\+ữ/);
  await assert.rejects(s.diff(id, 'cua-toi.txt'), /không có trong gói/);
  await assert.rejects(s.decide(id, { decision: 'approve', version: old }), /vừa thay đổi/);
  // you here and you in another window, at once
  const both = await Promise.allSettled([s.decide(id, { decision: 'approve', version: v.version }), s.decide(id, { decision: 'return', version: v.version })]);
  assert.deepEqual(both.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
  const done = await s.view(id);
  assert.ok(['approved', 'returned'].includes(done.state));
  assert.equal(done.canApprove, false);
  assert.throws(() => s.run(id), /vừa thay đổi/);

  const bad = await project(FAIL);
  const b = s.create(bad.chat, bad.change).id;
  s.run(b); await s.idle();
  const w = await s.view(b);
  assert.deepEqual(seen(w), ['failed', undefined, false]);
  assert.match(w.output, /sai/);
  await assert.rejects(s.decide(b, { decision: 'approve', version: w.version }), /không duyệt được/);
  await s.decide(b, { decision: 'return', version: w.version });
  assert.equal((await s.view(b)).state, 'returned');
});

test('old at once: a file, the command or a file outside Git changed; back as it was, it counts again', async (t) => {
  const s = service(t);
  const p = await project(PASS, { more: { inputs: ['bi-mat.txt'] } });
  const { id } = s.create(p.chat, p.change);
  s.run(id); await s.idle();
  const { version } = await s.view(id);
  const file = join(p.dir, 'a.test.js');
  for (const [change, back, why] of [
    [() => writeFileSync(file, FAIL), () => writeFileSync(file, PASS), 'files'],
    [() => writeFileSync(join(p.dir, 'thêm.txt'), ''), async () => (await import('node:fs')).rmSync(join(p.dir, 'thêm.txt')), 'files'],
    [() => writeFileSync(join(p.dir, 'bi-mat.txt'), 'khác'), () => writeFileSync(join(p.dir, 'bi-mat.txt'), 'khoá'), 'files'],
    [() => setProjectCheck(cfg, p.dir, { command: 'node -v', minutes: 1, inputs: ['bi-mat.txt'] }), () => setProjectCheck(cfg, p.dir, { command: COMMAND, minutes: 1, inputs: ['bi-mat.txt'] }), 'command'],
  ]) {
    change();
    assert.deepEqual(seen(await s.view(id)), ['stale', why, false]);
    await assert.rejects(s.decide(id, { decision: 'approve', version }), /đã cũ/);
    await back();
    assert.deepEqual(seen(await s.view(id)), ['passed', undefined, true]);
  }
  // approved, and changed after: the package says so
  await s.decide(id, { decision: 'approve', version });
  writeFileSync(file, FAIL);
  const v = await s.view(id);
  assert.deepEqual([v.state, v.now.state, v.given.state], ['approved', 'stale', 'passed']);
});

test('dependencies that lead back into the project: a pass on files other than the package\'s does not count', async (t) => {
  const s = service(t);
  const p = await project("require('node:test')('một', () => { if (require('foo') !== 1) throw 1; });\n");
  mkdirSync(join(p.dir, 'packages', 'foo'), { recursive: true }); mkdirSync(join(p.dir, 'node_modules'));
  const source = join(p.dir, 'packages', 'foo', 'index.js');
  symlinkSync(join(p.dir, 'packages', 'foo'), join(p.dir, 'node_modules', 'foo'), process.platform === 'win32' ? 'junction' : 'dir');
  writeFileSync(source, 'module.exports = 2;');
  const chat = loadChat(cfg, p.chat);
  const pre = chat.checkpoints[0].pre;
  chat.checkpoints = [await turnChanges(cfg, p.dir, pre, await snapshot(cfg, p.dir), { ok: true, idx: 0 })]; saveChat(cfg, chat);
  const { id } = s.create(p.chat, chat.checkpoints[0].id);
  writeFileSync(source, 'module.exports = 1;');
  s.run(id); await s.idle();
  writeFileSync(source, 'module.exports = 2;');
  assert.equal((await s.view(id)).canApprove, false);
  assert.equal((await s.view(id)).now.state, 'unverified');
  s.run(id); await s.idle();
  assert.equal((await s.view(id)).now.state, 'failed');
});

test('a folder named with the command, partly in the package: what is missing is added, what is there stays', async () => {
  const p = await project();
  mkdirSync(join(p.dir, 'cfg'));
  writeFileSync(join(p.dir, 'cfg', 'a.txt'), 'gói');
  const id = await snapshot(cfg, p.dir);
  writeFileSync(join(p.dir, 'cfg', 'a.txt'), 'sau');
  writeFileSync(join(p.dir, 'cfg', 'bi-mat.txt'), 'k');
  const ws = await makeWorkspace(cfg, p.dir, id, { root: mkdtempSync(join(tmpdir(), 'acm-review-work-')), tag: 'x', inputs: ['cfg'] });
  assert.deepEqual(['a.txt', 'bi-mat.txt'].map((f) => readFileSync(join(ws.path, 'cfg', f), 'utf8')), ['gói', 'k']);
  ws.remove();
});

test('turned off while you decide: refused, and the file is let go; one that was replaced can be asked for again', async (t) => {
  const s = service(t);
  const p = await project();
  const a = s.create(p.chat, p.change);
  const chat = loadChat(cfg, p.chat);
  chat.checkpoints.push({ ...chat.checkpoints[0], id: 'khac' }); saveChat(cfg, chat);
  const b = s.create(p.chat, 'khac');
  assert.equal((await s.view(a.id)).state, 'replaced');
  assert.deepEqual([s.create(p.chat, p.change).id, (await s.view(a.id)).state, (await s.view(b.id)).state], [a.id, 'open', 'replaced']);
  const { version } = await s.view(a.id);
  const deciding = s.decide(a.id, { decision: 'return', version });
  on(false);
  try { await s.off(); await assert.rejects(deciding, /đang tắt/); openReviews({ dir: reviewDir(cfg.hub) }).close(); } finally { on(); }
  assert.equal((await s.view(a.id)).state, 'open');
});

test('replaced and asked for again: what was checked before does not count, it is checked anew', async (t) => {
  const s = service(t);
  const p = await project();
  const { id } = s.create(p.chat, p.change);
  s.run(id); await s.idle();
  assert.equal((await s.view(id)).canApprove, true);
  const chat = loadChat(cfg, p.chat);
  chat.checkpoints.push({ ...chat.checkpoints[0], id: 'khac' }); saveChat(cfg, chat);
  s.create(p.chat, 'khac');
  s.create(p.chat, p.change);
  const v = await s.view(id);
  assert.deepEqual([v.state, v.canApprove, v.run, v.output], ['open', false, null, '']);
  await assert.rejects(s.decide(id, { decision: 'approve', version: v.version }), /Chưa có kết quả kiểm tra đạt/);
  s.run(id); await s.idle();
  assert.equal((await s.view(id)).canApprove, true);
});

test('while a turn runs there, or a check runs: not approved; stopped: no result', async (t) => {
  let busy = false;
  const s = service(t, { busy: () => busy });
  const p = await project("require('node:test')('một', () => new Promise((r) => setTimeout(r, 60000)));\n");
  const { id } = s.create(p.chat, p.change);
  s.run(id);
  const running = await s.view(id);
  assert.equal(running.now.state, 'running');
  await assert.rejects(s.decide(id, { decision: 'return', version: running.version }), /Đang kiểm tra/);
  s.stop(id);
  await s.idle();
  assert.equal((await s.view(id)).canApprove, false);
  assert.notEqual((await s.view(id)).now.state, 'passed');
  assert.deepEqual(work(), []);
  const q = await project();
  const other = s.create(q.chat, q.change).id;
  s.run(other); await s.idle();
  busy = true;
  const v = await s.view(other);
  assert.deepEqual([v.now.state, v.canApprove], ['passed', false]);
  await assert.rejects(s.decide(other, { decision: 'approve', version: v.version }), /Có lượt đang chạy/);
});

test('ended before and after every write: the file opens, no half-done check has a result, no decision is half there', () => {
  const mod = JSON.stringify(new URL('../src/review/store.mjs', import.meta.url).href);
  const states = new Set();
  for (let kill = 1; kill <= 12; kill += 1) {
    const dir = mkdtempSync(join(tmpdir(), 'acm-review-db-'));
    const r = spawnSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', `import { openReviews } from ${mod};
      let n = 0;
      const s = openReviews({ dir: ${JSON.stringify(dir)}, at: () => { n += 1; if (n === ${kill}) { process.kill(process.pid, 'SIGKILL'); for (;;) ; } } });
      const { id } = s.create({ chat: 'c', change: 'x', base: 'a', tree: 'b' });
      const run = s.begin(id, 'npm test');
      s.end(run, { exit: 0, kind: 'test', wide: true, counts: { passed: 1, failed: 0, skipped: 0 } });
      s.decide(id, s.get(id).version, 'approved', { state: 'passed' });
      process.stdout.write('whole');`], { encoding: 'utf8' });
    const whole = r.stdout === 'whole';
    const s = openReviews({ dir });
    const [x] = s.all();
    if (x) {
      assert.ok(!x.run || (x.run.state === 'ended') === Boolean(x.run.result), `killed at ${kill}`);
      assert.notEqual(x.run?.state, 'running');
      if (x.state === 'approved') assert.equal(x.evidence.state, 'passed');
      states.add([x.state, x.run?.state].join());
    }
    s.close();
    if (whole) { assert.ok(kill > 10); break; }
  }
  assert.deepEqual([...states].sort(), ['approved,ended', 'open,', 'open,cut', 'open,ended']);
});

test('another ACVX has it, damaged or newer: said, and not a byte changed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'acm-review-db-'));
  const first = openReviews({ dir });
  assert.throws(() => openReviews({ dir }), /ACVX khác/);
  first.close();
  const broken = mkdtempSync(join(tmpdir(), 'acm-review-db-'));
  const file = join(broken, 'reviews.sqlite');
  writeFileSync(file, 'không phải SQLite'.repeat(300));
  const was = readFileSync(file);
  assert.throws(() => openReviews({ dir: broken }), /bị hỏng/);
  assert.deepEqual(readFileSync(file), was);
});

test('copies a program left are cleared, what is not ours stays; what a link leads to stays', async () => {
  const p = await project();
  mkdirSync(join(p.dir, 'node_modules', 'x'), { recursive: true });
  writeFileSync(join(p.dir, 'node_modules', 'x', 'y.js'), 'của dự án');
  const root = mkdtempSync(join(tmpdir(), 'acm-review-work-'));
  const cp = loadChat(cfg, p.chat).checkpoints[0];
  const ws = await makeWorkspace(cfg, p.dir, cp.post, { root, tag: 'x' });
  assert.equal(readFileSync(join(ws.path, 'node_modules', 'x', 'y.js'), 'utf8'), 'của dự án');
  assert.equal(await ws.tree(), await ws.tree());
  mkdirSync(join(root, 'aaaaaaaaaaaa'));
  assert.equal(clearLeft(root), 1);
  assert.deepEqual(readdirSync(root), ['aaaaaaaaaaaa']);
  assert.equal(readFileSync(join(p.dir, 'node_modules', 'x', 'y.js'), 'utf8'), 'của dự án');
});

test('in ACVX: off, nothing is made; only this computer\'s own page; on the board and in no export', async (t) => {
  on(false);
  const p = await project();
  const dir = reviewDir(mkdtempSync(join(tmpdir(), 'x-')));
  assert.equal(existsSync(dir), false);
  const app = createAcmServer({ token: 't', runTurn: async () => ({ ok: true, text: 'ok' }) });
  await new Promise((r) => { app.server.listen(0, '127.0.0.1', r); });
  t.after(async () => { await app.stopAll(); app.server.closeAllConnections(); app.server.close(); });
  const call = async (method, path, body, headers = { 'x-acm-token': 't' }) => {
    const r = await fetch(`http://127.0.0.1:${app.server.address().port}/api/${path}`, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return [r.status, await r.json()];
  };
  assert.deepEqual((await call('GET', 'reviews'))[1], { on: false, items: [] });
  assert.equal((await call('POST', 'reviews', { chat: p.chat, change: p.change }))[0], 409);
  assert.equal((await call('POST', 'reviews/settings', { on: 'yes' }))[0], 400);
  assert.equal((await call('POST', 'reviews/settings', { on: true }))[1].on, true);
  const [, v] = await call('POST', 'reviews', { chat: p.chat, change: p.change });
  for (const headers of [{}, { 'x-acm-token': 'x' }, { 'x-acm-approve-token': 't' }, { 'x-acm-mobile-token': 't' }]) {
    for (const [m, path, body] of [['GET', 'reviews'], ['GET', `reviews/${v.id}`], ['POST', `reviews/${v.id}/run`], ['POST', `reviews/${v.id}/decide`, { decision: 'return', version: v.version }]]) assert.equal((await call(m, path, body, headers))[0], 401);
  }
  assert.deepEqual((await call('GET', 'board'))[1].waiting.filter((x) => x.kind === 'review' && x.chat === p.chat).map((x) => [x.id, x.chat]), [[v.id, p.chat]]);
  await call('POST', `reviews/${v.id}/run`);
  let now;
  for (;;) { [, now] = await call('GET', `reviews/${v.id}`); if (now.now.state !== 'running') break; await new Promise((r) => { setTimeout(r, 50); }); }
  assert.deepEqual(seen(now), ['passed', undefined, true]);
  // two windows at once
  const both = await Promise.all(['approve', 'approve'].map((decision) => call('POST', `reviews/${v.id}/decide`, { decision, version: now.version })));
  assert.deepEqual(both.map(([s]) => s).sort(), [200, 409]);
  assert.equal((await call('GET', 'board'))[1].waiting.some((x) => x.kind === 'review' && x.chat === p.chat), false);
  assert.equal((await call('GET', 'reviews/không-có'))[0], 404);
  assert.equal(JSON.stringify(await planExport(loadConfig())).includes('review-v1'), false);
  assert.equal((await call('POST', 'reviews/settings', { on: false }))[1].on, false);
  assert.ok(existsSync(join(reviewDir(cfg.hub), 'reviews.sqlite')), 'kept');
});
