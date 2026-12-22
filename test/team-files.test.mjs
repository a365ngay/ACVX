// 1.8.0: two agents of a team on one file never overwrite each other in silence, and unfinished work can be brought back.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as run } from 'node:test';

import { createChat, loadChat, readChatTranscript } from '../src/chats.mjs';
import { initAcm } from '../src/profiles.mjs';
import { copyDiff, deleteCopy, listCopies, restoreCopy, restorePlan } from '../src/team-copies.mjs';
import { fileLedger, inProject, overlap } from '../src/team-files.mjs';
import { runTeam, taskScheduler } from '../src/team.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { copiesDir, createWorktree, keepWorktree, setAside } from '../src/worktree.mjs';
import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
const test = (name, fn) => run(name, { timeout: 30_000 }, fn); // agents that wait for each other must not wait forever
const cfg = initAcm({ log: silent });
const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8' });
const LINES = Array.from({ length: 20 }, (_, i) => `dòng ${i + 1}`).join('\n') + '\n';
function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'acm-files-'));
  git(dir, 'init', '-q');
  writeFileSync(join(dir, 'a.txt'), LINES);
  writeFileSync(join(dir, 'b.txt'), 'b\n');
  git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'init');
  return dir;
}
const clear = async () => { for (const c of listCopies(cfg)) { keepWorktree(c.path); await deleteCopy(cfg, c.name); } };
const tick = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** A team of two tasks; `work(id, o)` is what their agent does. */
async function team(dir, work, { files = [['x.txt'], ['y.txt']], isolate = false, after = [], rounds = 0, review = () => '{"ok":true,"summary":"Ổn"}', signal } = {}) {
  const chat = createChat(cfg, { cwd: dir });
  chat.team = { enabled: true, isolate, parallel: 2, maxTasks: 4, reviewRounds: rounds };
  const seen = { warns: [], review: [] };
  const plan = { summary: 's', tasks: [1, 2].map((n) => ({ id: `t${n}`, title: `T${n}`, role: 'coder', detail: `làm ${n}`, files: files[n - 1], after: n === 2 ? after : [] })) };
  const runTurn = async (o) => {
    if (o.prompt.includes('agent LẬP KẾ HOẠCH')) return { ok: true, vendorSessionId: 'p', text: `\`\`\`json\n${JSON.stringify(plan)}\n\`\`\`` };
    if (o.prompt.includes('agent REVIEW')) { seen.review.push(o.prompt); return { ok: true, vendorSessionId: 'r', text: `\`\`\`json\n${review(seen.review.length)}\n\`\`\`` }; }
    const id = /TASK CỦA BẠN: (t\d)/.exec(o.prompt)?.[1] ?? /sửa task (t\d)/.exec(o.prompt)[1];
    return await work(id, o) ?? { ok: true, vendorSessionId: `s-${id}`, text: `xong ${id}` };
  };
  const result = await runTeam(cfg, chat, 'Yêu cầu', { runTurn, ui: { warn: (t) => seen.warns.push(t) }, signal });
  return { ...seen, result, chat, said: readChatTranscript(cfg, chat.id).at(-1)?.text ?? '' };
}
/** What a CLI reports when it edits a file. */
const edit = (o, path, text, id = path + Math.random()) => {
  o.onEvent({ type: 'tool', id, name: 'Edit', detail: path });
  writeFileSync(join(o.cwd, path), text);
  o.onEvent({ type: 'tool-end', id, status: 'ok' });
};

test('files a plan names: the same one, a folder with it inside, a pattern', () => {
  assert.equal(overlap(['src/a.js'], ['./src/a.js']), true);
  assert.equal(overlap(['src\\a.js:12-40'], ['src/a.js']), true);
  assert.equal(overlap(['src/'], ['src/x/b.js']), true);
  assert.equal(overlap(['src/x/*.js'], ['src/x/b.css']), true, 'better one wait too many');
  assert.equal(overlap(['src/a.js'], ['src/a.jsx', 'src/ab/']), false);
  assert.equal(overlap(['**/*.js', '...'], ['src/a.js']), false, 'says nothing about where');
  assert.equal(overlap([], ['a']), false);
  assert.equal(overlap(['A.js'], ['a.js']), process.platform !== 'linux');
  const root = mkdtempSync(join(tmpdir(), 'acm-in-'));
  assert.deepEqual([inProject('src/a.js', root), inProject(join(root, 'b.js'), root), inProject('../c.js', root), inProject(root, root)], ['src/a.js', 'b.js', null, null]);
});

test('scheduler: two tasks on one file wait for each other, a third does not wait, and nothing gets stuck', async () => {
  let now = 0; const log = []; const both = [];
  const s = taskScheduler(3, async (t) => {
    now += 1; log.push(`+${t.id}`); both.push(log.filter((x) => x === '+a' || x === '-a' || x === '+b' || x === '-b').join(''));
    await tick(20); log.push(`-${t.id}`); now -= 1; return { id: t.id, ok: true };
  }, (a, b) => overlap(a.files, b.files));
  for (const [id, files, after] of [['a', ['f'], []], ['b', ['f'], []], ['c', ['g'], []], ['d', ['f'], ['b']]]) s.add({ id, files, after });
  const done = await s.close();
  assert.equal(done.size, 4);
  assert.ok(log.indexOf('+c') < log.indexOf('-a'), 'c ran beside a');
  assert.ok(log.indexOf('-a') < log.indexOf('+b') && log.indexOf('-b') < log.indexOf('+d'), log.join(' '));
});

test('ledger: only a file another task changed since this one started counts, each pair once', () => {
  const l = fileLedger();
  l.start('t1'); assert.deepEqual(l.change('t1', ['a', 'a', null]), []);
  l.start('t2'); assert.deepEqual(l.change('t2', ['a']), [], 't2 started after it: it saw the change');
  assert.deepEqual(l.change('t1', ['a']), [{ path: 'a', tasks: ['t2', 't1'], merged: false }], 't1 did not see that of t2');
  assert.deepEqual(l.change('t1', ['a']), [], 'said once');
  const m = fileLedger();
  m.start('t1'); m.start('t2'); m.change('t1', ['a', 'b'], { merged: true });
  assert.deepEqual(m.change('t2', ['a'], { merged: true }), [{ path: 'a', tasks: ['t1', 't2'], merged: true }]);
  m.start('t3'); m.change('t2', ['b']);
  assert.deepEqual(m.shared().map((s) => [s.path, s.merged]), [['a', true], ['b', false]]);
  assert.deepEqual(m.of('t2'), ['a', 'b']);
});

test('one folder: a file the plan names twice is worked on one after the other, without a warning', async () => {
  const dir = repo(); let now = 0; let most = 0;
  const r = await team(dir, async (id, o) => {
    now += 1; most = Math.max(most, now); await tick(30);
    edit(o, 'a.txt', readFileSync(join(dir, 'a.txt'), 'utf8') + `${id}\n`);
    now -= 1;
  }, { files: [['a.txt'], ['./a.txt']] });
  assert.equal(most, 1);
  assert.deepEqual(r.warns.filter((w) => /cùng sửa/.test(w)), []);
  assert.match(readFileSync(join(dir, 'a.txt'), 'utf8'), /t1\nt2\n$/);
});

test('one folder: two tasks on a file the plan did not name are told, to you and to the reviewer', async () => {
  const dir = repo(); let ready = 0;
  const r = await team(dir, async (id, o) => {
    ready += 1; while (ready < 2) await tick(5);
    if (id === 't2') await tick(40);
    edit(o, 'a.txt', `chỉ có ${id}\n`);
  });
  assert.equal(r.warns.filter((w) => /t1, t2 cùng sửa a\.txt trong một thư mục\. .*ghi đè/.test(w)).length, 1, r.warns.join('\n'));
  assert.match(r.review[0], /thay đổi của MỌI task còn đủ[\s\S]*- a\.txt: t1, t2/);
  assert.match(r.said, /Nhiều task cùng sửa một tệp, nên xem lại:\*\*\n- a\.txt \(t1, t2\): có thể đã ghi đè/);
});

test('a refused or failed edit is no change; Codex names its files itself', async () => {
  const dir = repo(); let ready = 0;
  const r = await team(dir, async (id, o) => {
    ready += 1; while (ready < 2) await tick(5);
    o.onEvent({ type: 'tool', id: `${id}x`, name: 'Write', detail: 'b.txt' }); o.onEvent({ type: 'tool-end', id: `${id}x`, status: id === 't1' ? 'refused' : 'ok' });
    if (id === 't2') await tick(30);
    o.onEvent({ type: 'tool', id: `${id}y`, name: 'edit', detail: 'a.txt, c.txt' });
    o.onEvent({ type: 'tool-end', id: `${id}y`, status: 'ok', files: [{ path: join(dir, 'a.txt'), kind: 'update' }, { path: `${id}.txt`, kind: 'add' }] });
  });
  assert.deepEqual(r.warns.filter((w) => /cùng sửa/.test(w)).map((w) => /sửa (\S+)/.exec(w)[1]), ['a.txt']);
});

test('own copies: changes at different places of one file both come in, and that is said', async () => {
  const dir = repo(); let ready = 0;
  const r = await team(dir, async (id, o) => {
    ready += 1; while (ready < 2) await tick(5);
    writeFileSync(join(o.cwd, 'a.txt'), LINES.replace(id === 't1' ? 'dòng 1\n' : 'dòng 20\n', `${id} sửa\n`));
  }, { isolate: true });
  const text = readFileSync(join(dir, 'a.txt'), 'utf8');
  assert.match(text, /^t1 sửa\n/); assert.match(text, /t2 sửa\n$/);
  assert.equal(r.warns.filter((w) => /cùng sửa a\.txt\. Đã gộp/.test(w)).length, 1);
  assert.match(r.review[0], /- a\.txt: t[12], t[12]/);
  assert.equal(listCopies(cfg).length, 0);
});

test('own copies: the same place of a file: the first stays, the second is kept apart and never written over it', async () => {
  const dir = repo(); let ready = 0;
  const r = await team(dir, async (id, o) => {
    ready += 1; while (ready < 2) await tick(5);
    writeFileSync(join(o.cwd, 'a.txt'), LINES.replace('dòng 5\n', `${id} sửa\n`));
  }, { isolate: true });
  const text = readFileSync(join(dir, 'a.txt'), 'utf8');
  const [first, second] = /t1 sửa/.test(text) ? ['t1', 't2'] : ['t2', 't1'];
  assert.equal(text, LINES.replace('dòng 5\n', `${first} sửa\n`));
  const [c] = listCopies(cfg);
  assert.equal(c.why, 'conflict');
  assert.match((await copyDiff(cfg, c.name)).text, new RegExp(`\\+${second} sửa`));
  assert.deepEqual((await restorePlan(cfg, c.name)).files, [{ path: 'a.txt', state: 'clash' }]);
  assert.equal(r.result.ok, false);
  await clear();
});

test('a task that fails leaves its work as a patch, not as a whole copy; one without changes leaves nothing', async () => {
  const dir = repo();
  const r = await team(dir, async (id, o) => {
    if (id === 't1') { writeFileSync(join(o.cwd, 'b.txt'), 'dở dang\n'); writeFileSync(join(o.cwd, 'mới.txt'), 'mới\n'); }
    return { ok: false, error: { kind: 'other', message: 'hỏng' } };
  }, { isolate: true });
  assert.equal(r.warns.filter((w) => /^t1: phần việc dở được giữ lại \(2 tệp\)/.test(w)).length, 1, r.warns.join('\n'));
  const all = listCopies(cfg);
  assert.deepEqual(all.map((c) => [c.why, c.patchOnly, c.busy, c.task]), [['unfinished', true, false, 'T1']]);
  assert.equal(existsSync(all[0].path), false, 'the copy itself is gone');
  assert.equal(git(dir, 'worktree', 'list').trim().split('\n').length, 1);
  assert.equal(readFileSync(join(dir, 'b.txt'), 'utf8'), 'b\n');
  const d = await copyDiff(cfg, all[0].name);
  assert.equal(d.files, 2); assert.match(d.text, /\+dở dang/);

  assert.deepEqual((await restorePlan(cfg, all[0].name)).files.map((f) => [f.path, f.state]).sort(), [['b.txt', 'fits'], ['mới.txt', 'fits']]);
  await assert.rejects(restoreCopy(cfg, all[0].name, { files: 1 }), { status: 409 });
  assert.equal(existsSync(join(dir, 'mới.txt')), false, 'nothing is done with a number you were not told');
  await restoreCopy(cfg, all[0].name, { files: 2 });
  assert.equal(readFileSync(join(dir, 'b.txt'), 'utf8'), 'dở dang\n'); assert.equal(readFileSync(join(dir, 'mới.txt'), 'utf8'), 'mới\n');
  assert.ok(listCopies(cfg)[0].restored);
  assert.deepEqual((await restorePlan(cfg, all[0].name)).files.map((f) => f.state), ['there', 'there']);
  // deleting it keeps the patch, like that of a whole copy
  const { saved } = await deleteCopy(cfg, all[0].name, { files: 2 });
  assert.match(readFileSync(saved, 'utf8'), /\+dở dang/);
  assert.equal(listCopies(cfg).length, 0);
});

test('Stop keeps what every task had done so far', async () => {
  const dir = repo(); const stop = new AbortController(); let ready = 0;
  await team(dir, async (id, o) => {
    writeFileSync(join(o.cwd, `${id}.txt`), id);
    ready += 1; if (ready === 2) stop.abort();
    while (!stop.signal.aborted) await tick(5);
    return { ok: false, aborted: true, error: { kind: 'aborted', message: 'x' } };
  }, { isolate: true, signal: stop.signal });
  const texts = await Promise.all(listCopies(cfg).map(async (c) => (await copyDiff(cfg, c.name)).text));
  assert.equal(texts.length, 2);
  assert.ok(texts.some((t) => /t1\.txt/.test(t)) && texts.some((t) => /t2\.txt/.test(t)));
  await clear();
});

test('bringing in takes the files that fit whole, names the others, and copies bytes as they are', async () => {
  const dir = repo();
  const bytes = Buffer.from(Array.from({ length: 1024 }, (_, i) => (i * 7) % 256));
  const wt = await createWorktree(cfg, dir, 't1');
  writeFileSync(join(wt.path, 'a.txt'), LINES.replace('dòng 5\n', 'của agent\n').replace('dòng 15\n', 'của agent\n'));
  writeFileSync(join(wt.path, 'ảnh.bin'), bytes);
  writeFileSync(join(wt.path, 'crlf.txt'), 'một\r\ndiff --git a/x b/x\r\n');
  assert.equal(await setAside(dir, wt.path, wt.base), 3);
  writeFileSync(join(dir, 'a.txt'), LINES.replace('dòng 5\n', 'của bạn\n'));
  const [c] = listCopies(cfg);
  assert.doesNotMatch((await copyDiff(cfg, c.name)).text, /GIT binary patch/);
  const plan = await restorePlan(cfg, c.name);
  assert.deepEqual(Object.fromEntries(plan.files.map((f) => [f.path, f.state])), { 'a.txt': 'clash', 'ảnh.bin': 'fits', 'crlf.txt': 'fits' });
  await restoreCopy(cfg, c.name, { files: 2 });
  assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), LINES.replace('dòng 5\n', 'của bạn\n'), 'not half of it either');
  assert.deepEqual(readFileSync(join(dir, 'ảnh.bin')), bytes);
  assert.equal(readFileSync(join(dir, 'crlf.txt'), 'utf8'), 'một\r\ndiff --git a/x b/x\r\n');
  await clear();
});

test('from the page: brought in while nothing runs there, and undone from the chat it came from', async (t) => {
  const dir = repo();
  let finish;
  const { server, token } = createAcmServer({ runTurn: () => new Promise((ok) => { finish = () => ok({ ok: true, text: 'xong', vendorSessionId: 's' }); }), ensure: async (_, b) => b });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => server.close());
  const call = async (method, path, body) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, { method, headers: { 'x-acm-token': token, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const chat = createChat(cfg, { cwd: dir });
  const wt = await createWorktree(cfg, dir, 't1', { task: 'Sửa b', chat: chat.id });
  writeFileSync(join(wt.path, 'b.txt'), 'phần dở\n');
  await setAside(dir, wt.path, wt.base);
  const [{ name }] = (await call('GET', 'team-copies')).body.copies;

  const other = createChat(cfg, { cwd: dir });
  const turn = fetch(`http://127.0.0.1:${server.address().port}/api/chats/${other.id}/send`, { method: 'POST', headers: { 'x-acm-token': token, 'content-type': 'application/json' }, body: JSON.stringify({ text: 'x' }) }).then((r) => r.text());
  while (!finish) await tick(10);
  assert.equal((await call('POST', `team-copies/${name}/restore`, { files: 1 })).status, 409);
  assert.equal(readFileSync(join(dir, 'b.txt'), 'utf8'), 'b\n');
  finish(); await turn;

  assert.deepEqual((await call('GET', `team-copies/${name}/restore`)).body.files, [{ path: 'b.txt', state: 'fits' }]);
  const r = await call('POST', `team-copies/${name}/restore`, { files: 1 });
  assert.deepEqual([r.status, r.body.undo], [200, true]);
  assert.equal(readFileSync(join(dir, 'b.txt'), 'utf8'), 'phần dở\n');
  const cp = loadChat(cfg, chat.id).checkpoints.at(-1);
  assert.deepEqual([cp.copy, cp.files], [name, 1]);
  assert.equal((await call('POST', `chats/${chat.id}/checkpoints/${cp.id}/undo`)).status, 200);
  assert.equal(readFileSync(join(dir, 'b.txt'), 'utf8'), 'b\n');
  await clear();
  assert.deepEqual(readdirSync(copiesDir(cfg)).filter((f) => f !== 'removed'), []);
});
