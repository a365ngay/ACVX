import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join, sep } from 'node:path';
import { test } from 'node:test';

import { linkAttachments, resolveAttachments } from '../src/attachments.mjs';
import { appendChatTranscript, createChat, deleteChat, listTrash, loadChat, readChatTranscript, restoreChat, saveChat } from '../src/chats.mjs';
import { changes, folderOf, repoFor, snapshot, undo } from '../src/checkpoint.mjs';
import { loadConfig } from '../src/config.mjs';
import { indexAll, recentSessions, searchMessages } from '../src/history/indexer.mjs';
import { learningRequest, ownMemory } from '../src/learning/client.mjs';
import { buildPrompt } from '../src/orchestrator.mjs';
import { claudeDirName, movedPath } from '../src/path-map.mjs';
import { initAcm } from '../src/profiles.mjs';
import { addProject, createFolder, listProjects, normCwd, projectCheck, projectItems, readMeta, setHidden, setProjectAccounts, setProjectCheck, setProjectFolder, setProjectName, setProjectOrder } from '../src/projects.mjs';
import { relocateProject } from '../src/relocate.mjs';
import { importSession, openHubIndex } from '../src/sessions.mjs';
import { listExperiences, recordExperience } from '../src/team-experience.mjs';
import { copyNote, createWorktree } from '../src/worktree.mjs';
import { describe as openFile } from '../src/web/files.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root, claudeBase, codexBase } = makeSandbox();
initAcm({ log: silent });
const cfg = loadConfig();
const account = Object.keys(cfg.profiles).find((n) => cfg.profiles[n].provider === 'claude');

const uuid = (n) => `${String(n).padStart(8, '0')}-1111-4222-8333-444444444444`;
const lines = (list) => `${list.map((x) => JSON.stringify(x)).join('\n')}\n`;
function claudeSession(cwd, id, text, at = '2026-12-02T01:00:00Z') {
  const dir = join(claudeBase, 'projects', claudeDirName(cwd));
  mkdirSync(join(dir, 'memory'), { recursive: true });
  writeFileSync(join(dir, 'memory', 'MEMORY.md'), `ghi nhớ của ${text}\n`);
  writeFileSync(join(dir, `${id}.jsonl`), lines([{ type: 'user', cwd, sessionId: id, timestamp: at, message: { role: 'user', content: text } }]));
}
function codexSession(cwd, id, text, at = '2026-12-02T01:00:00Z') {
  const dir = join(codexBase, 'sessions', '2026', '12', '02');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `rollout-2026-12-02T01-00-00-${id}.jsonl`), lines([
    { timestamp: at, type: 'session_meta', payload: { id, cwd, timestamp: at } },
    { timestamp: at, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } }]));
}
const withDb = async (fn) => { const db = openHubIndex(cfg); try { return await fn(db); } finally { db.close(); } };
const index = () => withDb((db) => indexAll(db, cfg.hub));
const folder = (...names) => { const d = join(root, ...names); mkdirSync(d, { recursive: true }); return d; };
const listed = (cwd) => listProjects(cfg, { includeTemp: true, includeHidden: true }).find((p) => p.key === normCwd(cwd));
const ids = (cwd) => projectItems(cfg, cwd).items.map((i) => i.id).sort();

test('a project moved to another folder keeps its chats, settings, undo points, lessons and every agent\'s history', async () => {
  const from = folder('Code', 'dự án');
  const to = join(root, 'Việc mới', 'tên khác');
  const sub = folder('Code', 'dự án', 'con');
  const near = folder('Code', 'dự án-2'); // only looks like it
  writeFileSync(join(from, 'a.txt'), 'một\n');
  claudeSession(from, uuid(1), 'claude ở gốc');
  claudeSession(sub, uuid(2), 'claude ở thư mục con');
  claudeSession(near, uuid(3), 'claude ở dự án bên cạnh');
  codexSession(from, uuid(4), 'codex ở gốc');
  await index();

  const chat = createChat(cfg, { cwd: from, title: 'Của tôi' });
  const other = createChat(cfg, { cwd: sub });
  const pre = await snapshot(cfg, from, 'trước');
  writeFileSync(join(from, 'a.txt'), 'hai\n');
  const post = await snapshot(cfg, from, 'sau');
  chat.vendors = { claude: { id: uuid(9), synced: 1 }, codex: { id: uuid(8), synced: 1 } };
  chat.checkpoints = [{ id: 'x', pre, post, list: [] }];
  saveChat(cfg, chat);
  appendChatTranscript(cfg, chat.id, [{ ts: '2026-12-02T02:00:00Z', role: 'user', text: `mở ${join(from, 'a.txt')}` }]);
  const { updatedAt } = loadChat(cfg, chat.id);
  const nhom = createFolder(cfg, { name: 'Nhóm' });
  addProject(cfg, from, 'Tên riêng');
  addProject(cfg, near);
  setProjectAccounts(cfg, from, { use: [account], only: true });
  setProjectCheck(cfg, from, { command: 'npm test', auto: true, minutes: 7 });
  setProjectFolder(cfg, from, nhom.id);
  setProjectOrder(cfg, [near, from]);
  recordExperience(cfg, from, { lesson: 'Chạy kiểm tra ở thư mục con trước khi sửa giao diện', triggers: ['giao diện'] }, { chat: chat.id });
  const lessons = listExperiences(cfg, from).length;
  await learningRequest(cfg, 'remember', { text: 'Luôn trả lời ngắn gọn ở dự án này', scope: from });

  // the folder goes elsewhere, as you do it yourself
  mkdirSync(join(root, 'Việc mới'));
  renameSync(from, to);
  assert.equal(listed(from).missing, true);
  assert.equal(listed(near).missing, undefined);
  const r = await relocateProject(cfg, from + sep, to);
  assert.deepEqual([r.key, r.chats, r.undo, r.others], [normCwd(to), 2, true, []]);

  const p = listed(to);
  assert.deepEqual([p.name, p.accounts, p.folder, p.claude, p.codex, p.chats, p.missing], ['Tên riêng', { use: [account], only: true }, nhom.id, 1, 1, 1, undefined]);
  assert.equal(projectCheck(cfg, to).command, 'npm test');
  assert.deepEqual(readMeta(cfg).order, [normCwd(near), normCwd(to)]);
  assert.equal(listed(from), undefined, 'nothing is left under the old folder');
  assert.deepEqual(ids(to), [chat.id, uuid(1), uuid(4)].sort());
  assert.deepEqual(ids(join(to, 'con')), [other.id, uuid(2)].sort());
  assert.deepEqual(ids(near), [uuid(3)], 'the one beside it stays');

  const now = loadChat(cfg, chat.id);
  assert.deepEqual([now.cwd, now.updatedAt, now.title], [to, updatedAt, 'Của tôi']);
  assert.equal(loadChat(cfg, other.id).cwd, join(to, 'con'));
  assert.match(readChatTranscript(cfg, chat.id)[0].text, /dự án/, 'what was said stays as it was said');
  assert.equal(openFile(now.cwd, join(from, 'a.txt'), now.moved).rel, 'a.txt', 'and a link in it opens the file where it is now');
  assert.throws(() => openFile(now.cwd, join(near, 'x'), now.moved));

  // Claude's own folder goes along, with its memory
  const dir = join(claudeBase, 'projects', claudeDirName(to));
  assert.deepEqual(readdirSync(dir).sort(), [`${uuid(1)}.jsonl`, 'memory']);
  assert.ok(existsSync(join(claudeBase, 'projects', claudeDirName(join(to, 'con')), `${uuid(2)}.jsonl`)));
  assert.ok(!existsSync(join(claudeBase, 'projects', claudeDirName(from))));

  // undo still works in the new place
  assert.equal(folderOf(repoFor(cfg, to)), to);
  assert.deepEqual((await changes(cfg, to, pre, post)).map((f) => f.path), ['a.txt']);
  assert.deepEqual((await undo(cfg, to, pre, post)).restored, ['a.txt']);
  assert.equal(readFileSync(join(to, 'a.txt'), 'utf8'), 'một\n');

  assert.equal(listExperiences(cfg, to).length, lessons);
  assert.equal(listExperiences(cfg, from).length, 0);
  assert.deepEqual(ownMemory(cfg, now)?.project, ['Luôn trả lời ngắn gọn ở dự án này']);

  // the index: nothing twice, now and after it is read again
  const count = () => withDb((db) => db.prepare('SELECT count(*) n FROM sessions').get().n);
  const before = await count();
  assert.equal((await index()).indexed, 0);
  await withDb((db) => db.exec('UPDATE sessions SET file_size = NULL'));
  await index();
  assert.equal(await count(), before);
  assert.deepEqual(ids(to), [chat.id, uuid(1), uuid(4)].sort());
  assert.equal(await withDb((db) => searchMessages(db, 'codex ở gốc')[0].cwd), to);
  assert.equal(await withDb((db) => recentSessions(db, { cwd: to }).length), 2);
  assert.equal((await importSession(cfg, uuid(4))).chat.cwd, to);
});

test('each agent is told once that the folder is another one', async () => {
  const [from, to] = [folder('N', 'cũ'), folder('N', 'mới')];
  const chat = createChat(cfg, { cwd: from });
  chat.vendors = { claude: { id: uuid(20), synced: 1 } };
  saveChat(cfg, chat);
  const said = [{ ts: '2026-12-02T02:00:00Z', role: 'user', text: 'chào' }];
  const told = (c, provider) => buildPrompt(cfg, c, said, provider, 'làm tiếp').includes(`từ ${from} sang ${to}`);
  assert.ok(!told(chat, 'claude'));
  await relocateProject(cfg, from, to);
  const now = loadChat(cfg, chat.id);
  assert.ok(told(now, 'claude'), 'the one that knows the old folder');
  assert.ok(told(now, 'codex'), 'one that gets the history, where the old folder is named');
  now.vendors.claude = { id: uuid(20), synced: 1 }; // what a turn that went well leaves
  assert.ok(!told(now, 'claude'));
  // and back: nobody was told, nobody needs to know
  const again = createChat(cfg, { cwd: to });
  again.vendors = { claude: { id: uuid(21), synced: 1 } };
  saveChat(cfg, again);
  await relocateProject(cfg, to, from);
  await relocateProject(cfg, from, to);
  assert.equal(loadChat(cfg, again.id).vendors.claude.from, undefined);
});

test('the old folder can be used again: what is new there stays there', async () => {
  const [a, b] = [folder('L', 'a'), folder('L', 'b')];
  codexSession(a, uuid(30), 'trước khi chuyển');
  await index();
  await relocateProject(cfg, a, b, { now: new Date('2026-12-10T00:00:00Z') });
  codexSession(a, uuid(31), 'dự án mới ở chỗ cũ', '2026-12-11T00:00:00Z');
  codexSession(a, uuid(32), 'cũ, giờ mới đọc tới', '2026-12-09T00:00:00Z');
  await index();
  assert.deepEqual(ids(a), [uuid(31)]);
  assert.deepEqual(ids(b), [uuid(30), uuid(32)]);
  // moved on, and back again
  const c = folder('L', 'c');
  await relocateProject(cfg, b, c, { now: new Date('2026-12-12T00:00:00Z') });
  assert.deepEqual([ids(a), ids(b), ids(c)], [[uuid(31)], [], [uuid(30), uuid(32)]]);
  await withDb((db) => db.exec('DELETE FROM moves; DELETE FROM sessions; DELETE FROM msgs'));
  await index(); // a new index says the same
  assert.deepEqual([ids(a), ids(b), ids(c)], [[uuid(31)], [], [uuid(30), uuid(32)]]);
  assert.equal(movedPath([{ from: a, to: b, at: '2' }, { from: b, to: a, at: '3' }], join(a, 'x'), '1'), join(a, 'x'));
});

test('into a folder that is a project already: both are kept, its own settings stay', async () => {
  const [from, to] = [folder('G', 'cũ'), folder('G', 'có sẵn')];
  for (const d of [from, to]) { writeFileSync(join(d, 'a.txt'), d); await snapshot(cfg, d, 'mốc'); }
  claudeSession(from, uuid(40), 'của dự án cũ');
  claudeSession(to, uuid(41), 'của dự án có sẵn');
  await index();
  setProjectName(cfg, from, 'Tên cũ');
  setProjectName(cfg, to, 'Tên có sẵn');
  setProjectAccounts(cfg, from, { use: [account] });
  setHidden(cfg, { cwd: to });
  const store = readdirSync(repoFor(cfg, to)).length;
  const r = await relocateProject(cfg, from, to);
  assert.equal(r.undo, false);
  assert.ok(readdirSync(repoFor(cfg, to)).length >= store);
  const p = listed(to);
  assert.deepEqual([p.name, p.accounts?.use, p.claude, p.hidden], ['Tên có sẵn', [account], 2, false]);
  assert.match(readFileSync(join(claudeBase, 'projects', claudeDirName(to), 'memory', 'MEMORY.md'), 'utf8'), /có sẵn/);
  assert.match(readFileSync(join(claudeBase, 'projects', claudeDirName(from), 'memory', 'MEMORY.md'), 'utf8'), /cũ/, 'what is in both is not thrown away');
});

test('refused, with nothing changed: no such folder, the same one, one at work', async () => {
  const from = folder('T', 'x');
  const to = folder('T', 'y');
  const chat = createChat(cfg, { cwd: from });
  const file = join(cfg.hub, 'projects.json');
  const before = existsSync(file) ? readFileSync(file, 'utf8') : null;
  await assert.rejects(relocateProject(cfg, from, join(root, 'không có')), /Không tìm thấy/);
  writeFileSync(join(root, 'tệp'), '');
  await assert.rejects(relocateProject(cfg, from, join(root, 'tệp')), /không phải thư mục/);
  await assert.rejects(relocateProject(cfg, from, from), /đã ở thư mục này/);
  for (const key of [from, to]) await assert.rejects(relocateProject(cfg, from, to, { busy: (k) => k === normCwd(key) }), /đang chạy/);
  chat.turnAt = Date.now(); // a turn in the terminal's ACVX
  saveChat(cfg, chat);
  await assert.rejects(relocateProject(cfg, from, to), /đang chạy/);
  assert.equal(loadChat(cfg, chat.id).cwd, from);
  assert.equal(existsSync(file) ? readFileSync(file, 'utf8') : null, before);
});

test('projects that went to the new place together are offered together', async () => {
  const [old, now] = [folder('Ổ D', 'Code'), folder('Ổ E', 'Work')];
  for (const n of ['một', 'hai', 'ba', 'bốn']) { mkdirSync(join(old, n)); addProject(cfg, join(old, n), n); }
  renameSync(join(old, 'một'), join(now, 'một'));
  renameSync(join(old, 'hai'), join(now, 'hai'));
  mkdirSync(join(now, 'bốn')); // is still where it was too
  renameSync(join(old, 'ba'), join(root, 'ba ở chỗ khác'));
  const r = await relocateProject(cfg, join(old, 'một'), join(now, 'một'));
  assert.deepEqual(r.others, [{ cwd: join(old, 'hai'), to: join(now, 'hai'), name: 'hai' }]);
  assert.deepEqual((await relocateProject(cfg, r.others[0].cwd, r.others[0].to)).others, []);
});

test('a copy a team left still belongs to the project, and its git still knows it', async () => {
  const from = folder('W', 'kho');
  const to = join(root, 'W', 'kho mới');
  const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  git(from, 'init', '-q');
  writeFileSync(join(from, 'a.txt'), 'một\n');
  git(from, 'add', '.');
  git(from, 'commit', '-qm', 'đầu');
  const { path } = await createWorktree(cfg, from, 'viec');
  renameSync(from, to);
  assert.throws(() => execFileSync('git', ['status'], { cwd: path, stdio: 'ignore' }));
  await relocateProject(cfg, from, to);
  assert.equal(JSON.parse(readFileSync(copyNote(path), 'utf8')).cwd, to);
  assert.equal(git(path, 'status', '--short'), '');
  assert.ok(git(to, 'worktree', 'list').includes(basename(path)));
});

test('a chat in the trash and a file you attached from the project follow it too', async () => {
  const [from, to] = [folder('R', 'cũ'), folder('R', 'mới')];
  writeFileSync(join(from, 'ghi chú.txt'), 'x');
  const [kept, gone] = [createChat(cfg, { cwd: from }), createChat(cfg, { cwd: from })];
  const [{ id }] = linkAttachments(cfg, kept.id, [join(from, 'ghi chú.txt')]);
  gone.vendors = { claude: { id: uuid(70), synced: 1 } };
  saveChat(cfg, gone);
  deleteChat(cfg, gone.id);
  await new Promise((ok) => { setTimeout(ok, 5); });
  renameSync(join(from, 'ghi chú.txt'), join(to, 'ghi chú.txt'));
  await relocateProject(cfg, from, to);
  assert.equal(resolveAttachments(cfg, kept.id, [id])[0].path, join(to, 'ghi chú.txt'));
  const back = restoreChat(cfg, listTrash(cfg).find((t) => t.id === gone.id).key);
  assert.deepEqual([back.cwd, back.moved.map((m) => [m.from, m.to]), back.vendors.claude.from], [to, [[from, to]], from]);
  assert.equal(loadChat(cfg, gone.id).cwd, to);
  // deleted in the old folder after that: it belongs there
  const later = createChat(cfg, { cwd: from });
  deleteChat(cfg, later.id);
  assert.equal(restoreChat(cfg, listTrash(cfg).find((t) => t.id === later.id).key).cwd, from);
});

test('Claude Code holds its history open: nothing has changed, and you are told what to do', async () => {
  const [from, to] = [folder('K', 'cũ'), folder('K', 'mới')];
  claudeSession(from, uuid(50), 'gốc');
  claudeSession(join(from, 'con'), uuid(51), 'con');
  const chat = createChat(cfg, { cwd: from });
  writeFileSync(join(claudeBase, 'projects', claudeDirName(join(to, 'con'))), 'chắn đường'); // the second folder cannot go
  const moves = readMeta(cfg).moved?.length ?? 0;
  await assert.rejects(relocateProject(cfg, from, to), /Không chuyển được lịch sử Claude Code/);
  for (const [cwd, id] of [[from, 50], [join(from, 'con'), 51]]) assert.ok(existsSync(join(claudeBase, 'projects', claudeDirName(cwd), `${uuid(id)}.jsonl`)));
  assert.ok(!existsSync(join(claudeBase, 'projects', claudeDirName(to))));
  assert.equal(loadChat(cfg, chat.id).cwd, from);
  assert.equal(readMeta(cfg).moved?.length ?? 0, moves);
});

test('something reads the history for a moment: the move waits for it', async () => {
  const [from, to] = [folder('Q', 'cũ'), folder('Q', 'mới')];
  claudeSession(from, uuid(55), 'gốc');
  const held = openSync(join(claudeBase, 'projects', claudeDirName(from), `${uuid(55)}.jsonl`), 'r'); // Windows does not rename the folder now
  setTimeout(() => closeSync(held), 700);
  let asked = 0;
  await assert.rejects(relocateProject(cfg, from, to, { busy: () => { asked += 1; return asked > 2; } }), /Có lượt đang chạy/, 'a turn started meanwhile');
  assert.ok(existsSync(join(claudeBase, 'projects', claudeDirName(from), `${uuid(55)}.jsonl`)));
  await relocateProject(cfg, from, to);
  assert.ok(existsSync(join(claudeBase, 'projects', claudeDirName(to), `${uuid(55)}.jsonl`)));
});

test('Gemini finds the sessions of the project in its new folder', async () => {
  const [from, to] = [folder('M', 'cũ'), folder('M', 'mới')];
  const dir = join(cfg.hub, 'gemini', 'tmp', 'mot-du-an');
  mkdirSync(join(dir, 'chats'), { recursive: true });
  writeFileSync(join(dir, '.project_root'), from);
  const at = '2026-12-02T01:00:00.000Z';
  writeFileSync(join(dir, 'chats', 'session-2026-12-02T01-00-aaaa1111.jsonl'), lines([
    { sessionId: uuid(60), projectHash: 'h', startTime: at, lastUpdated: at, kind: 'main' },
    { id: 'u1', timestamp: at, type: 'user', content: [{ text: 'gemini ở dự án' }] }]));
  await index();
  assert.deepEqual(ids(from), [uuid(60)]);
  await relocateProject(cfg, from, to);
  assert.equal(readFileSync(join(dir, '.project_root'), 'utf8'), to);
  assert.deepEqual(ids(to), [uuid(60)]);
  await withDb((db) => db.exec('UPDATE sessions SET file_size = NULL'));
  await index();
  assert.deepEqual([ids(from), ids(to)], [[], [uuid(60)]]);
});
