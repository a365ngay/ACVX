import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { createChat } from '../src/chats.mjs';
import { indexAll } from '../src/history/indexer.mjs';
import { initAcm } from '../src/profiles.mjs';
import { chatForSession, codexCopies, isTempFolder, listProjects, normCwd, projectItems } from '../src/projects.mjs';
import { importSession, openHubIndex } from '../src/sessions.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root, claudeBase } = makeSandbox();
const cfg = initAcm({ log: silent });

test('folder keys ignore case, slash style, trailing separators and the \\\\?\\ prefix', () => {
  assert.equal(normCwd('D:\\Work\\App\\'), 'd:\\work\\app');
  assert.equal(normCwd('d:/work/app'), 'd:\\work\\app');
  assert.equal(normCwd('\\\\?\\D:\\work\\app'), 'd:\\work\\app');
  assert.equal(normCwd('D:\\'), 'd:\\');
  assert.equal(normCwd('/home/me/app/'), '/home/me/app');
  assert.equal(normCwd(null), null);
  assert.equal(normCwd('D:\\Repo\\.claude\\worktrees\\happy-edison-1'), 'd:\\repo');
  assert.equal(normCwd('D:\\Repo\\.claude\\worktrees\\x\\src'), 'd:\\repo');
  assert.equal(normCwd('/home/me/repo/.claude/worktrees/x'), '/home/me/repo');
  assert.ok(isTempFolder(normCwd('C:\\Users\\me\\AppData\\Local\\Temp\\x')));
  assert.ok(!isTempFolder(normCwd('D:\\Code\\app')));
});

test('history of every platform is grouped by folder, acm chats included', async () => {
  const db = openHubIndex(cfg);
  await indexAll(db, cfg.hub);
  db.close();
  createChat(cfg, { cwd: 'd:/work/app/' }); // same folder, written differently
  const projects = listProjects(cfg);
  const app = projects.find((p) => p.key === 'd:\\work\\app');
  const api = projects.find((p) => p.key === 'd:\\work\\api');
  assert.equal(app.claude, 1);
  assert.equal(app.chats, 1);
  assert.equal(api.codex, 1);
  const items = projectItems(cfg, 'D:\\WORK\\APP').items;
  assert.deepEqual(items.map((i) => i.type).sort(), ['chat', 'session']);
});

test('a native session continued in an acm chat is listed once, under that chat', async () => {
  const before = projectItems(cfg, 'D:\\work\\api');
  assert.equal(before.sessions, 1);
  const { chat } = await importSession(cfg, 'aaaaaaaa');
  const after = projectItems(cfg, 'D:\\work\\api');
  assert.equal(after.sessions, 0);
  const row = after.items.find((i) => i.type === 'chat' && i.id === chat.id);
  assert.equal(row.sessions[0].provider, 'codex');
  assert.equal(listProjects(cfg).find((p) => p.key === 'd:\\work\\api').codex, 0);
  assert.equal(chatForSession(cfg, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee').id, chat.id);
});

test('project groups can be named; the name is shared and cleared with an empty name', async () => {
  const { setProjectName } = await import('../src/projects.mjs');
  setProjectName(cfg, 'd:/WORK/app', '  Ứng dụng   chính ');
  assert.equal(listProjects(cfg).find((p) => p.key === 'd:\\work\\app').name, 'Ứng dụng chính');
  setProjectName(cfg, 'D:\\work\\app', '');
  assert.equal(listProjects(cfg).find((p) => p.key === 'd:\\work\\app').name, null);
});

test('groups keep a manual order; unlisted groups follow by latest activity; names survive', async () => {
  const { setProjectName, setProjectOrder } = await import('../src/projects.mjs');
  setProjectName(cfg, 'd:\\work\\api', 'API');
  setProjectOrder(cfg, ['D:/work/api/', 'd:\\work\\api']);
  const list = listProjects(cfg);
  assert.equal(list[0].key, 'd:\\work\\api');
  assert.equal(list[0].pinned, true);
  assert.equal(list[0].name, 'API');
  setProjectOrder(cfg, []);
  assert.ok(listProjects(cfg).every((p) => !p.pinned));
  assert.equal(listProjects(cfg).find((p) => p.key === 'd:\\work\\api').name, 'API');
});

test('sessions show the title the Claude desktop app gave them', async () => {
  const { mkdirSync, writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { resetClaudeAppTitles } = await import('../src/claude-app.mjs');
  const dir = join(process.env.ACM_CLAUDE_APP_DATA, 'claude-code-sessions', 'acc', 'org');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'local_x.json'), JSON.stringify({ cliSessionId: '11111111-2222-3333-4444-555555555555', title: 'Sửa đăng nhập admin', titleSource: 'auto', lastActivityAt: '1' }));
  resetClaudeAppTitles();
  const it = projectItems(cfg, 'D:\\work\\app').items.find((i) => i.type === 'session');
  assert.equal(it.title, 'Sửa đăng nhập admin');
  // another name of the same length is seen; a file that is gone or cannot be read hides nothing else
  writeFileSync(join(dir, 'local_x.json'), JSON.stringify({ cliSessionId: '11111111-2222-3333-4444-555555555555', title: 'Sửa đăng nhập ADMIN', titleSource: 'auto', lastActivityAt: '1' }));
  writeFileSync(join(dir, 'local_y.json'), '{ half');
  resetClaudeAppTitles();
  const title = () => projectItems(cfg, 'D:\\work\\app').items.find((i) => i.type === 'session').title;
  assert.equal(title(), 'Sửa đăng nhập ADMIN');
  resetClaudeAppTitles();
  assert.equal(title(), 'Sửa đăng nhập ADMIN'); // kept: the file did not change
  rmSync(join(dir, 'local_x.json'));
  resetClaudeAppTitles();
  assert.notEqual(title(), 'Sửa đăng nhập ADMIN');
  writeFileSync(join(dir, 'local_x.json'), JSON.stringify({ cliSessionId: '11111111-2222-3333-4444-555555555555', title: 'Sửa đăng nhập admin', titleSource: 'auto', lastActivityAt: '1' }));
  rmSync(join(dir, 'local_y.json'));
  resetClaudeAppTitles();
});

test('groups take the name set in the Claude app sidebar; an acm name wins', async () => {
  const { writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { resetClaudeAppGroupNames } = await import('../src/claude-app.mjs');
  const { setProjectName } = await import('../src/projects.mjs');
  writeFileSync(join(process.env.ACM_CLAUDE_APP_DATA, 'ccd-session-presets.json'), JSON.stringify({ byAccount: { a: { presets: [
    { name: 'APP  - Quản trị', lastUsedAt: 2, target: { kind: 'local', cwd: 'D:\\Work\\App' } },
    { name: 'Mới', lastUsedAt: 1, target: { kind: 'local', cwd: 'D:\\work\\new-one' } },
  ] } } }));
  resetClaudeAppGroupNames();
  const g = listProjects(cfg).find((p) => p.key === 'd:\\work\\app');
  assert.equal(g.name, null);
  assert.equal(g.autoName, 'APP - Quản trị');
  assert.ok(listProjects(cfg).some((p) => p.key === 'd:\\work\\new-one')); // named in Claude, no history yet
  setProjectName(cfg, 'D:\\work\\app', 'Tên của tôi');
  assert.equal(listProjects(cfg).find((p) => p.key === 'd:\\work\\app').name, 'Tên của tôi');
  setProjectName(cfg, 'D:\\work\\app', '');
});

test('a deleted chat can be restored from the trash', async () => {
  const { deleteChat, listTrash, restoreChat, readChatTranscript, appendChatTranscript } = await import('../src/chats.mjs');
  const chat = createChat(cfg, { cwd: 'D:\\work\\app', title: 'Giữ lại' });
  appendChatTranscript(cfg, chat.id, [{ role: 'user', text: 'xin chào' }]);
  deleteChat(cfg, chat.id);
  const item = listTrash(cfg).find((t) => t.id === chat.id);
  assert.equal(item.title, 'Giữ lại');
  assert.equal(item.messages, 1);
  assert.ok(item.deletedAt.endsWith('Z') && !Number.isNaN(Date.parse(item.deletedAt)));
  const back = restoreChat(cfg, item.key);
  assert.equal(back.id, chat.id);
  assert.equal(readChatTranscript(cfg, chat.id)[0].text, 'xin chào');
  assert.ok(!listTrash(cfg).some((t) => t.id === chat.id));
  assert.throws(() => restoreChat(cfg, '../x'), /không hợp lệ/);
});

test('delete a chat (to the trash), hide/unhide a session and a group', async () => {
  const { deleteChat, listChats } = await import('../src/chats.mjs');
  const { setHidden } = await import('../src/projects.mjs');
  const { existsSync, readdirSync } = await import('node:fs');
  const { join } = await import('node:path');
  const chat = createChat(cfg, { cwd: 'D:\\work\\tmp-del' });
  const r = deleteChat(cfg, chat.id);
  assert.ok(!listChats(cfg).some((c) => c.id === chat.id));
  assert.ok(readdirSync(r.trash).some((f) => f.endsWith(`${chat.id}.json`)));
  assert.ok(existsSync(join(cfg.hub, 'trash', 'chats')));

  const sid = '11111111-2222-3333-4444-555555555555';
  setHidden(cfg, { session: sid });
  assert.ok(!projectItems(cfg, 'D:\\work\\app').items.some((i) => i.id === sid));
  assert.ok(projectItems(cfg, 'D:\\work\\app', { includeHidden: true }).items.find((i) => i.id === sid).hidden);
  setHidden(cfg, { session: sid, hidden: false });
  assert.ok(projectItems(cfg, 'D:\\work\\app').items.some((i) => i.id === sid));

  setHidden(cfg, { cwd: 'd:/work/app' });
  assert.ok(!listProjects(cfg).some((p) => p.key === 'd:\\work\\app'));
  assert.ok(listProjects(cfg, { includeHidden: true }).find((p) => p.key === 'd:\\work\\app').hidden);
  setHidden(cfg, { cwd: 'D:\\work\\app', hidden: false });
  assert.ok(listProjects(cfg).some((p) => p.key === 'd:\\work\\app'));
  assert.equal(listProjects(cfg).find((p) => p.key === 'd:\\work\\api').name, 'API'); // other metadata kept
});

test('a project folder can be added by hand and shows before it has history', async () => {
  const { mkdirSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { addProject, normCwd: norm } = await import('../src/projects.mjs');
  const dir = join(process.env.ACM_HOME ?? cfg.hub, '..', 'new-project');
  mkdirSync(dir, { recursive: true });
  const r = addProject(cfg, dir, 'Dự án mới');
  assert.equal(r.name, 'Dự án mới');
  const g = listProjects(cfg).find((p) => p.key === norm(dir));
  assert.ok(g, 'listed');
  assert.equal(g.name, 'Dự án mới');
  assert.throws(() => addProject(cfg, join(dir, 'missing')), /Không tìm thấy/);
});

test('a Codex copy of a Claude session is folded into the original, not listed as its own chat', async () => {
  const { mkdirSync, writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const claudeId = '77777777-2222-3333-4444-555555555555';
  const copyId = '88888888-bbbb-cccc-dddd-eeeeeeeeeeee';
  const otherId = '99999999-bbbb-cccc-dddd-eeeeeeeeeeee';
  const prompt = 'đọc chat bên  dự án cũ để hiểu cần làm gì';
  mkdirSync(join(cfg.hub, 'claude', 'projects', 'D--work-copy'), { recursive: true });
  writeFileSync(join(cfg.hub, 'claude', 'projects', 'D--work-copy', `${claudeId}.jsonl`), [
    JSON.stringify({ type: 'user', cwd: 'D:\\work\\copy', sessionId: claudeId, timestamp: '2026-12-10T16:15:26.886Z', message: { role: 'user', content: prompt } }),
    JSON.stringify({ type: 'assistant', cwd: 'D:\\work\\copy', timestamp: '2026-12-10T16:15:46Z', message: { role: 'assistant', content: [{ type: 'text', text: 'Đã đọc.' }] } }),
  ].join('\n'));
  const dir = join(cfg.hub, 'codex', 'sessions', '2026', '12', '11');
  mkdirSync(dir, { recursive: true });
  const ts = '2026-12-10T20:32:38.084Z';
  const rollout = (id, imported) => [
    JSON.stringify({ timestamp: ts, type: 'session_meta', payload: { id, cwd: 'D:\\work\\copy', timestamp: ts } }),
    JSON.stringify({ timestamp: ts, type: 'event_msg', payload: { type: 'task_started', turn_id: imported ? 'external-import-turn-1' : 'turn-1', started_at: 1796919326 } }),
    JSON.stringify({ timestamp: ts, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: prompt }] } }),
    JSON.stringify({ timestamp: ts, type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '[external_agent_tool_call: Read]' }] } }),
  ].join('\n');
  writeFileSync(join(dir, `rollout-2026-12-11T03-32-38-${copyId}.jsonl`), rollout(copyId, true));
  // the same prompt typed into Codex by hand is a conversation of its own
  writeFileSync(join(dir, `rollout-2026-12-11T04-00-00-${otherId}.jsonl`), rollout(otherId, false));
  const db = openHubIndex(cfg);
  await indexAll(db, cfg.hub);
  db.close();

  const group = () => listProjects(cfg).find((p) => p.key === 'd:\\work\\copy');
  assert.equal(group().claude, 1);
  assert.equal(group().codex, 1); // only the hand-typed one
  let items = projectItems(cfg, 'D:\\work\\copy').items;
  assert.deepEqual(items.map((i) => i.id).sort(), [claudeId, otherId].sort());
  assert.deepEqual(items.find((i) => i.id === claudeId).copies, [{ id: copyId, provider: 'codex' }]);

  const { chat } = await importSession(cfg, claudeId);
  items = projectItems(cfg, 'D:\\work\\copy').items;
  const row = items.find((i) => i.type === 'chat');
  assert.equal(row.id, chat.id);
  assert.deepEqual(row.sessions.map((s) => s.id).sort(), [claudeId, copyId].sort());
  assert.ok(!items.some((i) => i.id === copyId));
  assert.equal(chatForSession(cfg, copyId).id, chat.id); // clicking the copy opens the same chat
  assert.equal(chatForSession(cfg, otherId), null);
});

test('first prompts are read once, and again for a session whose file was indexed anew', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const file = join(cfg.hub, 'claude', 'projects', 'D--work-copy', '77777777-2222-3333-4444-555555555555.jsonl');
  const copyId = '88888888-bbbb-cccc-dddd-eeeeeeeeeeee';
  const kept = readFileSync(file, 'utf8');
  const prepare = DatabaseSync.prototype.prepare;
  let reads = 0;
  DatabaseSync.prototype.prepare = function (sql) {
    const statement = prepare.call(this, sql);
    if (!sql.startsWith('SELECT text FROM msgs')) return statement;
    return { get: (...args) => { reads += 1; return statement.get(...args); } };
  };
  const look = () => { reads = 0; const db = openHubIndex(cfg); try { return codexCopies(db).has(copyId); } finally { db.close(); } };
  const index = async () => { const db = openHubIndex(cfg); try { await indexAll(db, cfg.hub); } finally { db.close(); } };
  try {
    assert.equal(look(), true);
    assert.equal(look(), true);
    assert.equal(reads, 0); // another connection, nothing changed
    writeFileSync(file, kept.replace('đọc chat bên', 'một câu mở đầu khác, không phải'));
    await index();
    assert.equal(look(), false); // what is kept does not outlive the text it was read from
    assert.equal(reads, 1); // only the session that changed
    writeFileSync(file, kept);
    await index();
    assert.equal(look(), true);
  } finally {
    DatabaseSync.prototype.prepare = prepare;
  }
});

test('nhóm: a user tree of folders (cha › con) holds projects; delete moves children up; loops are refused', async () => {
  const { createFolder, updateFolder, deleteFolder, listFolders, setFolderOrder, setProjectFolder, setProjectName, readMeta, FOLDER_DEPTH } = await import('../src/projects.mjs');
  const ioc = createFolder(cfg, { name: '  IOC  ' });
  const web = createFolder(cfg, { name: 'Web', parent: ioc.id });
  const ai = createFolder(cfg, { name: 'AI' });
  assert.equal(ioc.name, 'IOC');
  assert.equal(web.parent, ioc.id);
  assert.throws(() => createFolder(cfg, { name: '' }), /Thiếu tên/);
  assert.throws(() => createFolder(cfg, { name: 'x', parent: 'f_missing' }), /nhóm cha/);

  // a project filed under a sub-folder keeps its name and other settings
  setProjectName(cfg, 'd:\\work\\app', 'App');
  setProjectFolder(cfg, 'D:/work/app/', web.id);
  let app = listProjects(cfg, { includeHidden: true, includeTemp: true }).find((p) => p.key === 'd:\\work\\app');
  assert.equal(app.folder, web.id);
  assert.equal(app.name, 'App');
  assert.throws(() => setProjectFolder(cfg, 'd:\\work\\app', 'f_missing'), /Không tìm thấy nhóm/);

  // moving a folder under its own child is refused
  assert.throws(() => updateFolder(cfg, ioc.id, { parent: web.id }), /chính nó/);
  assert.throws(() => updateFolder(cfg, ioc.id, { parent: ioc.id }), /chính nó/);
  updateFolder(cfg, ai.id, { parent: ioc.id, name: 'AI lab' });
  assert.deepEqual(listFolders(cfg).find((f) => f.id === ai.id), { id: ai.id, name: 'AI lab', parent: ioc.id });

  // manual order of folders
  setFolderOrder(cfg, [ai.id, web.id]);
  assert.deepEqual(listFolders(cfg).filter((f) => f.parent === ioc.id).map((f) => f.id), [ai.id, web.id]);

  // other writers keep the tree
  setProjectName(cfg, 'd:\\work\\api', 'API');
  assert.equal(listFolders(cfg).length, 3);

  // deleting IOC moves Web and AI to the top, and Web's project stays in Web
  deleteFolder(cfg, ioc.id);
  assert.ok(listFolders(cfg).every((f) => f.parent === null));
  assert.equal(listProjects(cfg, { includeHidden: true, includeTemp: true }).find((p) => p.key === 'd:\\work\\app').folder, web.id);
  // deleting Web moves its project to the top level
  deleteFolder(cfg, web.id);
  app = listProjects(cfg, { includeHidden: true, includeTemp: true }).find((p) => p.key === 'd:\\work\\app');
  assert.equal(app.folder, null);
  assert.equal(app.name, 'App');
  assert.ok(!readMeta(cfg).folderOrder.includes(web.id));

  // depth limit
  let parent = null;
  for (let i = 0; i < FOLDER_DEPTH; i++) parent = createFolder(cfg, { name: `L${i}`, parent }).id;
  assert.throws(() => createFolder(cfg, { name: 'too deep', parent }), /tầng/);
  for (const f of listFolders(cfg)) deleteFolder(cfg, f.id);
  setProjectName(cfg, 'd:\\work\\app', '');
  setProjectName(cfg, 'd:\\work\\api', '');
});

test('a project whose folder and sessions are all gone leaves the list, not the history', async () => {
  const { setProjectName } = await import('../src/projects.mjs');
  const make = async (name, cwd = join(root, name)) => {
    mkdirSync(cwd, { recursive: true });
    const dir = join(claudeBase, 'projects', `gone-${name}`);
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${name}.jsonl`);
    writeFileSync(file, `${JSON.stringify({ type: 'user', cwd, sessionId: name, timestamp: '2026-12-02T01:00:00Z', message: { role: 'user', content: `việc của ${name}` } })}\n`);
    const db = openHubIndex(cfg);
    try { await indexAll(db, cfg.hub); } finally { db.close(); }
    return { cwd, file, key: normCwd(cwd) };
  };
  const listed = (p, more = {}) => listProjects(cfg, { includeTemp: true, ...more }).some((x) => x.key === p.key);

  const a = await make('mot');
  assert.ok(listed(a));
  rmSync(a.cwd, { recursive: true });
  assert.ok(listed(a), 'its session can still be read');
  rmSync(a.file);
  assert.ok(!listed(a));
  assert.ok(listed(a, { includeHidden: true }));
  const db = openHubIndex(cfg);
  assert.equal(db.prepare('SELECT count(*) n FROM sessions WHERE id = ?').get('mot').n, 1, 'search still finds it');
  db.close();
  setProjectName(cfg, a.cwd, 'Của tôi');
  assert.ok(listed(a), 'you named it');
  setProjectName(cfg, a.cwd, '');
  assert.ok(!listed(a));
  mkdirSync(a.cwd);
  assert.ok(listed(a), 'the folder is back');

  const b = await make('hai');
  rmSync(b.file); // Claude clears old sessions away: the project is still yours
  assert.ok(listed(b));

  // the only session ran in a worktree that is gone; the project is there
  const repo = join(root, 'kho');
  const c = await make('ba', join(repo, '.claude', 'worktrees', 'x-1'));
  rmSync(join(repo, '.claude'), { recursive: true });
  rmSync(c.file);
  assert.ok(listed(c));
  rmSync(repo, { recursive: true });
  assert.ok(!listed(c));

  // nobody can tell about a drive that is not there or a network folder
  for (const [name, cwd] of process.platform === 'win32' ? [['bon', 'B:\\khong-co\\du-an'], ['nam', '\\\\may-khong-co\\chung\\du-an']] : [['bon', '/Volumes/khong-co/du-an'], ['nam', '/mnt/khong-co/du-an']]) {
    const x = await make(name);
    const other = openHubIndex(cfg);
    other.prepare('UPDATE sessions SET cwd = ? WHERE id = ?').run(cwd, name);
    other.close();
    rmSync(x.file);
    assert.ok(listed({ key: normCwd(cwd) }), cwd);
  }
});
