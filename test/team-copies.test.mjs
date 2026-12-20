// Copies a team left behind: listed, shown and deleted one at a time, never the project or what is linked in.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { after, test } from 'node:test';

import { appendChatTranscript, createChat, readChatTranscript } from '../src/chats.mjs';
import { linkDir, readJson, writeJsonAtomic } from '../src/fsx.mjs';
import { initAcm } from '../src/profiles.mjs';
import { usageStats } from '../src/stats.mjs';
import { copyDiff, deleteCopy, listCopies } from '../src/team-copies.mjs';
import { normalizeTeam, runTeam } from '../src/team.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { copiesDir, copyNote, createWorktree, keepWorktree } from '../src/worktree.mjs';

import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
const cfg = initAcm({ log: silent });
const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8' });

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'acm-copies-'));
  git(dir, 'init', '-q');
  writeFileSync(join(dir, '.gitignore'), 'node_modules\n');
  writeFileSync(join(dir, 'app.js'), 'base\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'init');
  mkdirSync(join(dir, 'node_modules'));
  writeFileSync(join(dir, 'node_modules', 'dep.js'), 'dep');
  return dir;
}
const clear = async () => { for (const c of listCopies(cfg)) { keepWorktree(c.path); await deleteCopy(cfg, c.name); } };

test('a copy in use cannot be deleted; once kept it can, and the project stays as it was', async () => {
  const dir = repo();
  const wt = await createWorktree(cfg, dir, 't1-a', { task: 'Sửa API · A', chat: 'c1' });
  writeFileSync(join(wt.path, 'app.js'), 'của agent\n');
  writeFileSync(join(wt.path, 'new.js'), 'mới\n');
  const outside = mkdtempSync(join(tmpdir(), 'acm-outside-'));
  writeFileSync(join(outside, 'mine.txt'), 'giữ');
  linkDir(outside, join(wt.path, 'linked')); // one an agent made itself
  let [c] = listCopies(cfg);
  assert.deepEqual([c.name, c.task, c.chat, c.busy, basename(c.project)], [basename(wt.path), 'Sửa API · A', 'c1', true, basename(dir)]);
  await assert.rejects(deleteCopy(cfg, c.name), { status: 409 });
  await assert.rejects(copyDiff(cfg, c.name), { status: 409 });

  keepWorktree(wt.path);
  [c] = listCopies(cfg);
  assert.equal(c.busy, false);
  const { text } = await copyDiff(cfg, c.name);
  assert.match(text, /-base\n\+của agent/);
  assert.match(text, /\+mới/);
  assert.doesNotMatch(text, /dep\.js/);

  const gone = await deleteCopy(cfg, c.name);
  // what the agent wrote can still be brought into the project by hand
  const again = repo();
  git(again, 'apply', gone.saved);
  assert.equal(readFileSync(join(again, 'app.js'), 'utf8'), 'của agent\n');
  assert.equal(readFileSync(join(again, 'new.js'), 'utf8'), 'mới\n');
  assert.equal(existsSync(wt.path) || existsSync(copyNote(wt.path)), false);
  assert.equal(readFileSync(join(dir, 'app.js'), 'utf8'), 'base\n');
  assert.equal(readFileSync(join(dir, 'node_modules', 'dep.js'), 'utf8'), 'dep', 'linked in, not deleted with the copy');
  assert.equal(readFileSync(join(outside, 'mine.txt'), 'utf8'), 'giữ', 'nor what another link leads to');
  assert.equal(git(dir, 'worktree', 'list').trim().split('\n').length, 1);
  assert.deepEqual(listCopies(cfg), []);
});

test('one from an older ACVX, without a note, and one whose project is gone', async () => {
  const dir = repo();
  const wt = await createWorktree(cfg, dir, 't2');
  writeFileSync(join(wt.path, 'app.js'), 'cũ\n');
  git(wt.path, 'commit', '-q', '-a', '-m', 'the agent committed its work');
  rmSync(copyNote(wt.path));
  const [c] = listCopies(cfg);
  assert.deepEqual([c.task, c.busy, basename(c.project)], [null, false, basename(dir)]);
  assert.match((await copyDiff(cfg, c.name)).text, /\+cũ/, 'also what it committed');
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  assert.equal((await copyDiff(cfg, c.name)).lost, true);
  const gone = await deleteCopy(cfg, c.name, { files: 0 });
  assert.equal(existsSync(wt.path), false);
  assert.equal(readFileSync(join(gone.saved, 'app.js'), 'utf8'), 'cũ\n', 'git cannot read it any more, so it is kept whole');
  assert.deepEqual(listCopies(cfg), []);
});

test('a run cut off by ACVX closing is no longer in use', async () => {
  const wt = await createWorktree(cfg, repo(), 't3');
  const child = spawn(process.execPath, ['-e', '']);
  const { pid } = child;
  await once(child, 'exit');
  writeJsonAtomic(copyNote(wt.path), { ...readJson(copyNote(wt.path)), pid });
  assert.equal(listCopies(cfg)[0].busy, false);
  await clear();
});

test('nothing but a copy can be named', async () => {
  const root = copiesDir(cfg);
  mkdirSync(join(root, 'mine'), { recursive: true });
  const target = mkdtempSync(join(tmpdir(), 'acm-target-'));
  writeFileSync(join(target, 'x'), 'x');
  symlinkSync(target, join(root, 'link-abcdef'), process.platform === 'win32' ? 'junction' : 'dir');
  for (const name of ['mine', 'link-abcdef', '..', '../shared', 'a/../mine', '', null, 't1-abcdef']) assert.equal(await deleteCopy(cfg, name), false, String(name));
  assert.ok(existsSync(join(root, 'mine')) && existsSync(join(target, 'x')));
  assert.deepEqual(listCopies(cfg), []);
  rmSync(join(root, 'link-abcdef'));
});

const json = (o) => '```json\n' + JSON.stringify(o) + '\n```';
const ok = (text) => ({ ok: true, vendorSessionId: 's', text });
async function team(cwd, review, select = null) {
  const chat = createChat(cfg, { cwd });
  chat.team = normalizeTeam({ enabled: true, reviewRounds: 0, probe: Boolean(select) }, cfg);
  await runTeam(cfg, chat, 'Sửa API', { ui: { event() {}, warn() {} }, runTurn: async ({ prompt, cwd: at }) => {
    if (prompt.includes('agent LẬP KẾ HOẠCH')) return ok(json({ summary: 'k', tasks: [{ id: 't1', title: 'API', role: 'coder', kind: 'backend', detail: 'd', probe: Boolean(select), probeWhy: 'task rủi ro nhất của lượt' }] }));
    if (prompt.includes('vừa được hai agent làm độc lập')) return ok(select);
    if (prompt.includes('agent REVIEW (') || prompt.includes('chưa có kết luận đọc được')) return ok(review);
    if (select) writeFileSync(join(at, 'app.js'), prompt.includes('CÁCH LÀM A') ? 'A\n' : 'B\n');
    return ok('xong');
  } });
  return chat;
}

test('reports count what team reviews concluded, and no verdict is its own number', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'acm-copies-'));
  await team(cwd, json({ ok: true, summary: 'Ổn' }));
  await team(cwd, json({ ok: false, summary: 'Lỗi', fixes: [{ task: 't1', detail: 'x' }] }));
  const last = await team(cwd, 'KHÔNG ĐẠT, không có JSON');
  const [entry] = readChatTranscript(cfg, last.id).slice(-1);
  appendChatTranscript(cfg, last.id, [{ ...entry, ts: '2020-01-01T00:00:00Z' }]);
  assert.deepEqual(usageStats(cfg).team, { runs: 3, passed: 1, failed: 1, unverified: 1 });
});

const { server, token } = createAcmServer({ spawnLogin() {}, ensure: async (_, b) => b, token: 'tok' });
after(() => server.close());

test('two versions nobody could choose between show up in the settings, and go one at a time', async () => {
  const dir = repo();
  await team(dir, json({ ok: true, summary: 'Ổn' }), 'không chọn được');
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const call = async (path, method = 'GET') => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api/team-copies${path}`, { method, headers: { 'x-acm-token': token ?? 'tok' } });
    return { status: r.status, ...await r.json() };
  };
  const { copies } = await call('');
  assert.deepEqual(copies.map((c) => [c.task, c.busy]).sort(), [['API · A', false], ['API · B', false]]);
  assert.match((await call(`/${copies[0].name}/diff`)).text, /\+[AB]/);
  assert.equal((await call(`/${copies[0].name}`, 'DELETE')).status, 409, 'it holds a change you were not told of');
  assert.equal((await call(`/${copies[0].name}/diff`)).files, 1);
  assert.deepEqual(copies.map((c) => c.why), ['undecided', 'undecided']);
  assert.deepEqual((await call(`/${copies[0].name}?files=1`, 'DELETE')).copies.map((c) => c.name), [copies[1].name]);
  assert.equal((await call(`/${copies[0].name}`, 'DELETE')).status, 404);
  assert.equal((await call('/..%2F..%2Fchats', 'DELETE')).status, 404);
  assert.equal(readFileSync(join(dir, 'app.js'), 'utf8'), 'base\n');
  await clear();
});
