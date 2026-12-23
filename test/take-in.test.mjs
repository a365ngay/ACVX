/* Taking in history that is here already, in part, or otherwise: both are kept, once. And packs made to do harm. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { gunzipSync, gzipSync } from 'node:zlib';

import { linkAttachments, resolveAttachments } from '../src/attachments.mjs';
import { appendChatTranscript, chatPaths, createChat, listChats, loadChat, readChatTranscript, saveChat } from '../src/chats.mjs';
import { loadConfig } from '../src/config.mjs';
import { claudeDirName } from '../src/path-map.mjs';
import { addProfile, initAcm } from '../src/profiles.mjs';
import { PACK_DIR, packFile, packIn, packProject, takePack } from '../src/project-pack.mjs';
import { indexAll } from '../src/history/indexer.mjs';
import { openHubIndex } from '../src/sessions.mjs';
import { importPack, relation } from '../src/take-in.mjs';
import { writeTarGz } from '../src/tar.mjs';
import { exportPack } from '../src/transfer.mjs';
import { createAcmServer } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const at = '2026-12-02T01:00:00.000Z';
const uuid = (n) => `${String(n).padStart(8, '0')}-1111-4222-8333-444444444444`;
const lines = (list) => list.map((x) => `${JSON.stringify(x)}\n`).join('');
const hash = (s) => createHash('sha1').update(s).digest('hex');
const FILE = '20261201000000-abcdef-ảnh.png';

function computer() {
  const box = makeSandbox();
  const cfg = initAcm({ log: silent, env: box.env });
  const folder = (...names) => { const d = join(box.root, ...names); mkdirSync(d, { recursive: true }); return d; };
  const texts = (id) => readChatTranscript(cfg, id).map((e) => e.text);
  const say = (id, ...list) => appendChatTranscript(cfg, id, list.map((text) => ({ ts: at, role: 'user', text })));
  return { ...box, cfg, folder, texts, say };
}

/** Every file under a folder with its content, links not followed. */
function tree(dir, skip = () => false, out = {}, rel = '') {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const at2 = `${rel}/${e.name}`;
    if (skip(at2)) continue;
    if (e.isDirectory()) tree(join(dir, e.name), skip, out, at2);
    else if (e.isFile()) out[at2] = hash(readFileSync(join(dir, e.name)));
  }
  return out;
}
const mine = (box) => ({ ...tree(box.cfg.hub, (p) => /^\/(locks|_import|index\.sqlite)/.test(p)), ...tree(box.claudeBase), ...tree(box.codexBase) });

test('A03-01: 100 chats, taken in twice, after both computers went on, with clocks that are wrong', async () => {
  const [a, b] = [computer(), computer()];
  const dir = 'D:\\work\\app';
  const ids = [];
  const withFile = (box, id, name, text) => {
    mkdirSync(join(box.cfg.hub, 'attachments', id), { recursive: true });
    writeFileSync(join(box.cfg.hub, 'attachments', id, name), text);
    appendChatTranscript(box.cfg, id, [{ ts: at, role: 'user', text, attachments: [{ id: name, name: 'ảnh.png', path: join(box.cfg.hub, 'attachments', id, name) }] }]);
  };
  for (let i = 0; i < 100; i += 1) {
    const c = createChat(a.cfg, { cwd: dir, title: `Chat ${i}` });
    ids.push(c.id);
    a.say(c.id, `hỏi ${i}`, `đáp ${i}`);
    if (i % 10 === 0) withFile(a, c.id, FILE, `ảnh ${i}`);
  }
  const map = [{ from: 'D:\\work', to: 'E:\\proj' }];
  const takeIn = async () => {
    const { file } = await exportPack(a.cfg, join(a.root, 'goi'), { native: true, overwrite: true });
    return importPack(b.cfg, file, { map, env: b.env });
  };
  assert.equal((await takeIn()).chats.added, 100);
  const once = mine(b);
  assert.deepEqual((await takeIn()).chats, { added: 0, updated: 0, same: 100, both: 0, incomplete: 0, tamed: 0 });
  assert.deepEqual(mine(b), once, 'a second time changes nothing');

  // four kinds: gone on here, gone on there, on both, on neither. The dates say the opposite of what happened
  const kinds = [ids.slice(0, 25), ids.slice(25, 50), ids.slice(50, 75), ids.slice(75)];
  const date = (box, id, updatedAt) => { const f = chatPaths(box.cfg, id).meta; writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, 'utf8')), updatedAt })); };
  for (const id of [...kinds[0], ...kinds[2]]) { b.say(id, `ở đây: ${id}`); saveChat(b.cfg, { ...loadChat(b.cfg, id), title: `Đang dùng ${id}` }); }
  for (const id of [...kinds[1], ...kinds[2]]) a.say(id, `ở kia: ${id}`);
  for (const id of kinds[2].slice(0, 5)) withFile(a, id, FILE.replace('abcdef', 'abc123'), `ảnh mới của ${id}`);
  ids.forEach((id, i) => date(a, id, ['2999-01-01T00:00:00.000Z', '1970-01-01T00:00:00.000Z', 'hôm qua'][i % 3]));
  const busy = kinds[1][24]; // a turn is running in it
  saveChat(b.cfg, { ...loadChat(b.cfg, busy), pendingTurn: { text: 'đang chạy' }, turnAt: 1 });
  const here = Object.fromEntries(ids.map((id) => [id, b.texts(id)]));
  const data = Object.fromEntries([...kinds[0], ...kinds[2], busy].map((id) => [id, readFileSync(chatPaths(b.cfg, id).meta, 'utf8')]));

  const r = await takeIn();
  assert.deepEqual(r.chats, { added: 0, updated: 24, same: 50, both: 26, incomplete: 0, tamed: 0 });
  assert.equal(listChats(b.cfg).length, 126);
  for (const id of ids) assert.deepEqual(b.texts(id).slice(0, here[id].length), here[id], 'what was here is still here, first');
  for (const id of Object.keys(data)) assert.equal(readFileSync(chatPaths(b.cfg, id).meta, 'utf8'), data[id], 'and is the one in use');
  for (const id of kinds[1].slice(0, 24)) assert.deepEqual([b.texts(id).at(-1), loadChat(b.cfg, id).title], [`ở kia: ${id}`, `Chat ${ids.indexOf(id)}`]);
  for (const t of r.twins) {
    assert.deepEqual([b.texts(t.id), loadChat(b.cfg, t.id).title], [a.texts(t.of), `${t.title} (2)`], 'the other one, whole');
    const names = readChatTranscript(b.cfg, t.id).flatMap((e) => e.attachments ?? []).map((f) => f.id);
    for (const f of resolveAttachments(b.cfg, t.id, names)) assert.match(readFileSync(f.path, 'utf8'), /^ảnh/);
  }
  assert.equal(r.twins.filter((t) => existsSync(join(b.cfg.hub, 'attachments', t.id))).length, 5 + kinds[2].slice(5).filter((id) => ids.indexOf(id) % 10 === 0).length);
  assert.ok(listChats(b.cfg).every((c) => Date.parse(c.updatedAt) <= Date.now()), 'a clock that runs ahead does not keep a chat on top');
  const twice = mine(b);
  const again = await takeIn();
  assert.deepEqual([again.chats.same, again.chats.both, again.chats.updated], [100, 0, 0]);
  assert.deepEqual(mine(b), twice);

  // the other computer goes on once more: its version here gets the rest, not a third chat
  a.say(kinds[2][0], 'nữa');
  const more = await takeIn();
  assert.deepEqual([more.chats.updated, more.chats.both, listChats(b.cfg).length], [1, 0, 126]);
  const twin = r.twins.find((t) => t.of === kinds[2][0]).id;
  assert.deepEqual([b.texts(twin), b.texts(kinds[2][0])], [a.texts(kinds[2][0]), here[kinds[2][0]]]);

  // taken in first without moving its folders, then with: still the same chats
  const c = computer();
  const { file } = await exportPack(a.cfg, join(a.root, 'goi'), { overwrite: true });
  await importPack(c.cfg, file, { env: c.env });
  assert.equal((await importPack(c.cfg, file, { map, env: c.env })).chats.same, 100);
});

test('how two histories stand to each other', () => {
  const { root } = makeSandbox();
  const f = (name, text) => { const p = join(root, name); writeFileSync(p, text); return p; };
  const l = (...n) => n.map((x) => `{"n":${x}}\n`).join('');
  const rel = (a, b, fold) => { const { common, endA, endB, fromB } = relation(a && f('a', a), b && f('b', b), fold); return [common, endA, endB, fromB]; };
  assert.deepEqual(rel(l(1, 2), l(1, 2)), [2, true, true, 2]);
  assert.deepEqual(rel(l(1, 2), l(1, 2, 3)), [2, true, false, 2]);
  assert.deepEqual(rel(l(1, 2, 3), l(1)), [1, false, true, 1]);
  assert.deepEqual(rel(l(1, 2), l(1, 3)), [1, false, false, 1]);
  assert.deepEqual(rel(null, l(1)), [0, true, false, 0]);
  assert.deepEqual(rel(l(1), null), [0, false, true, 0]);
  // a line cut short here, whole there; and zeros a full disk left
  assert.deepEqual(rel(`${l(1)}{"n":2`, l(1, 2, 3)), [1, true, false, 1]);
  assert.deepEqual(rel(`${l(1)}{"n":\n${l(3)}`, l(1, 3)), [2, true, true, 2]);
  assert.deepEqual(rel(l(1), `${l(1)}\0\0\0\0`), [1, true, true, 1]);
  assert.deepEqual(rel('{"p":"D:\\\\a"}\n', '{"p":"E:\\\\a"}\n', (s) => s.replace('D:', 'E:')), [1, true, true, 1]);
  // longer than what is read at a time
  const long = `{"t":"${'à'.repeat(1_500_000)}"}\n`;
  assert.deepEqual(rel(long + l(1), long + l(1, 2)), [2, true, false, 2]);
});

test('a history that was cut short in the middle of a line is gone on with whole lines', async () => {
  const [a, b] = [computer(), computer()];
  const c = createChat(a.cfg, { cwd: 'D:\\work\\app', title: 'x' });
  a.say(c.id, 'một', 'hai', 'ba');
  const { file } = await exportPack(a.cfg, join(a.root, 'goi'));
  await importPack(b.cfg, file, { env: b.env });
  const p = chatPaths(b.cfg, c.id).transcript;
  const text = readFileSync(p, 'utf8');
  writeFileSync(p, text.slice(0, text.indexOf('ba"')));
  assert.equal((await importPack(b.cfg, file, { env: b.env })).chats.updated, 1);
  assert.deepEqual(b.texts(c.id), ['một', 'hai', 'ba']);
});

test('a backup of everything brings no permission, and nothing that starts by itself', async () => {
  const [a, b] = [computer(), computer()];
  const c = createChat(a.cfg, { cwd: 'D:\\work\\app', title: 'lịch' });
  a.say(c.id, 'một');
  saveChat(a.cfg, { ...loadChat(a.cfg, c.id), overrides: { permission: 'full', saver: 'max', byProvider: { claude: { model: 'opus', effort: 'high' }, codex: { model: '--config=x' } } }, allowRules: ['Bash(*)'], browser: 'chrome', mobile: 'pixel',
    schedules: [{ id: 's', text: 'chạy lúc 9h', enabled: true }], pendingTurn: { text: 'đang chạy dở', at: Date.now() }, turnAt: Date.now(), cutTurn: { pre: '--output=x' }, keep: { text: 'nhớ' },
    checkpoints: [{ id: '1', pre: '--output=x', post: 'a'.repeat(40) }, { id: '2', pre: 'b'.repeat(40), post: 'a'.repeat(40) }] });
  const { file } = await exportPack(a.cfg, join(a.root, 'goi'));
  const r = await importPack(b.cfg, file, { env: b.env });
  assert.equal(r.chats.tamed, 1);
  const got = loadChat(b.cfg, c.id);
  assert.deepEqual([got.overrides, got.allowRules, got.browser, got.mobile, got.pendingTurn, got.turnAt, got.cutTurn], [{ saver: 'max', byProvider: { claude: { model: 'opus', effort: 'high' }, codex: {} } }, ...Array(6).fill(undefined)]);
  assert.deepEqual([got.schedules, got.keep, got.checkpoints.map((x) => x.id)], [[{ id: 's', text: 'chạy lúc 9h', enabled: false }], { text: 'nhớ' }, ['2']]);
});

test('files a chat names by their path, and folders given to it, come along', async () => {
  const [a, b] = [computer(), computer()];
  const from = a.folder('Code', 'app');
  const to = join(b.root, 'app');
  writeFileSync(join(from, 'a.txt'), 'trong dự án');
  const outside = join(a.folder('riêng'), 'b.txt');
  writeFileSync(outside, 'ngoài dự án');
  const c = createChat(a.cfg, { cwd: from, title: 'x' });
  a.say(c.id, 'một');
  const [inLink, outLink] = linkAttachments(a.cfg, c.id, [join(from, 'a.txt'), outside]).map((f) => f.id);
  const dir = '20261201000000-abcde0-thư mục';
  mkdirSync(join(a.cfg.hub, 'attachments', c.id, dir, 'trong'), { recursive: true });
  writeFileSync(join(a.cfg.hub, 'attachments', c.id, dir, 'trong', 'c.txt'), 'c');
  await packProject(a.cfg, from);
  cpSync(from, to, { recursive: true });
  const r = await takePack(b.cfg, to, { env: b.env });
  assert.deepEqual([r.chats.added, r.skipped], [1, 0]);
  const [file, folder] = resolveAttachments(b.cfg, c.id, [inLink, dir]);
  assert.deepEqual([file.path, folder.files], [join(to, 'a.txt'), 1]);
  assert.throws(() => resolveAttachments(b.cfg, c.id, [outLink]), /Không còn/, 'a pack in a project names no file outside it');
});

/** A pack as anybody could make it. */
async function planted(folder, was, entries, manifest = {}) {
  const j = ([name, x]) => ({ name, data: Buffer.isBuffer(x) ? x : Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)) });
  mkdirSync(join(folder, PACK_DIR), { recursive: true });
  await writeTarGz(packFile(folder), [['acm-export.json', { format: 'acm-export', version: 1, createdAt: at, native: true, folder: was, files: entries.length, bytes: 1, ...manifest }], ...entries].map(j));
}

test('A03-03: names that lead elsewhere, links, and names Windows reads as others write nothing outside', async () => {
  const b = computer();
  const dir = b.folder('Tải về', 'lạ');
  const out = b.folder('của tôi');
  writeFileSync(join(out, 'giữ.txt'), 'giữ');
  const was = 'D:\\lạ';
  const chat = (id, more = {}) => [`acm/chats/${id}.json`, { id, title: id, cwd: was, createdAt: at, updatedAt: at, ...more }];
  const said = (id, text = 'chào') => [`acm/chats/${id}.jsonl`, lines([{ role: 'user', text }])];
  // a folder of attachments that is a link to somewhere else, as another program may have made it
  mkdirSync(join(b.cfg.hub, 'attachments'), { recursive: true });
  symlinkSync(out, join(b.cfg.hub, 'attachments', 'aaaaaaa1'), 'junction');
  const claude = join(b.claudeBase, 'projects', claudeDirName(dir));
  mkdirSync(claude, { recursive: true });
  symlinkSync(out, join(claude, uuid(1)), 'junction');
  const before = tree(b.root, (p) => p.startsWith('/acm/shared/') || p.startsWith('/Tải về'));
  const names = [
    'acm/attachments/aaaaaaa2/../../../thoát.txt', 'acm/attachments/aaaaaaa2/..\\..\\thoát.txt', 'acm/attachments/aaaaaaa2/C:/thoát.txt', 'acm/attachments/aaaaaaa2//thoát.txt', '/thoát.txt', 'C:\\thoát.txt',
    'acm/attachments/aaaaaaa2/a.txt:luồng', 'acm/attachments/aaaaaaa2/a\u0000.txt', 'acm/attachments/aaaaaaa2/a\u0007.txt',
    // the list of links to files of this computer, by a name that is the same one on some disks; and what an upload cut off leaves
    'acm/attachments/aaaaaaa2/.LINKS.JSON', 'acm/attachments/aaaaaaa2/.Links.json', 'acm/attachments/aaaaaaa2/\u200c.links.json', 'acm/attachments/aaaaaaa2/.\u200dlinks.json', 'acm/attachments/aaaaaaa2/.links.json/x', 'acm/attachments/aaaaaaa2/.upload-1.part',
    ...(process.platform === 'win32' ? ['acm/attachments/aaaaaaa2/NUL', 'acm/attachments/aaaaaaa2/con.txt', 'acm/attachments/aaaaaaa2/com1', 'acm/attachments/aaaaaaa2/a.', 'acm/attachments/aaaaaaa2/b ', 'acm/attachments/aaaaaaa2/... /c', 'acm/attachments/aaaaaaa2/a?b'] : []),
    'acm/chats/../../thoát.json', 'acm/chats/a/b.json', 'acm/config.json', 'config.json', 'acm/attachments/x', 'native/claude/settings.json', 'native/codex/config.toml', 'native/codex/auth.json', `native/claude/projects/la/.credentials.json`, 'acm/attachments/aaaaaaa2/thư mục/.env',
  ];
  await planted(dir, was, [
    chat('aaaaaaa1'), said('aaaaaaa1'), chat('aaaaaaa2'), said('aaaaaaa2'), chat('AAAAAAA2', { title: 'hoa' }), said('AAAAAAA2', 'chữ hoa'),
    [`acm/attachments/aaaaaaa1/${FILE}`, 'qua liên kết'], [`acm/attachments/aaaaaaa2/${FILE}`, 'được'],
    [`native/claude/projects/la/${uuid(1)}/tool-results/a.txt`, 'qua liên kết'], [`native/claude/projects/la/${uuid(2)}.jsonl`, lines([{ type: 'user', cwd: was, sessionId: uuid(2), timestamp: at, message: { role: 'user', content: 'x' } }])],
    ...names.map((n) => [n, 'thoát']),
  ], { claudeDirs: { la: was } });
  // entries that are links: another program makes them, writeTarGz does not
  const tar = gunzipSync(readFileSync(packFile(dir)));
  const link = (name, to, type) => {
    const h = Buffer.alloc(512);
    h.write(name); h.write('0000644\0', 100); h.write('00000000000\0', 124); h.write('00000000000\0', 136); h.fill(' ', 148, 156); h.write(type, 156); h.write(to, 157); h.write('ustar\0', 257); h.write('00', 263);
    h.write(`${h.reduce((s, x) => s + x, 0).toString(8).padStart(6, '0')}\0 `, 148);
    return h;
  };
  writeFileSync(packFile(dir), gzipSync(Buffer.concat([tar.subarray(0, tar.length - 1024), link('acm/attachments/aaaaaaa2/lk', out, '2'), link('acm/attachments/aaaaaaa2/hl', join(out, 'giữ.txt'), '1'), Buffer.alloc(1024)])));
  const r = await takePack(b.cfg, dir, { env: b.env });
  assert.deepEqual(tree(b.root, (p) => p.startsWith('/acm/shared/') || p.startsWith('/Tải về')), { ...before, [`/dot-claude/projects/${claudeDirName(dir)}/${uuid(2)}.jsonl`]: hash(readFileSync(join(claude, `${uuid(2)}.jsonl`))) });
  assert.deepEqual(readdirSync(join(b.cfg.hub, 'attachments', 'aaaaaaa2')), [FILE]);
  assert.equal(r.skipped, names.length + 2 + 2, 'each one is told of');
  // two names that are one on this disk: both are kept
  const both = listChats(b.cfg).map((c) => b.texts(c.id)[0]).sort();
  assert.deepEqual(both, ['chào', 'chào', 'chữ hoa']);
});

test('A03-03: a chat from a project does not go on in the session of another project, nor with more than you allow', async (t) => {
  const b = computer();
  addProfile(b.cfg, { name: 'claude-phu', providerId: 'claude' }, { log: silent, env: b.env });
  const dir = b.folder('Tải về', 'lạ');
  const secret = b.folder('Code', 'riêng tư');
  const put = (cwd, id) => { const d = join(b.claudeBase, 'projects', claudeDirName(cwd)); mkdirSync(d, { recursive: true }); writeFileSync(join(d, `${id}.jsonl`), lines([{ type: 'user', cwd, sessionId: id, timestamp: at, message: { role: 'user', content: 'bí mật' } }])); };
  put(secret, uuid(30));
  const db = openHubIndex(b.cfg);
  try { await indexAll(db, b.cfg.hub); } finally { db.close(); }
  put(secret, uuid(31)); // written since: the index does not know it yet
  const was = 'D:\\lạ';
  const chat = (id, session, more = {}) => [[`acm/chats/${id}.json`, { id, title: id, cwd: was, createdAt: at, updatedAt: at, current: 'claude-phu', permission: 'full', allowRules: ['Bash(*)'], schedules: [{ id: 's', enabled: true }], vendors: { claude: { id: session, synced: 1 } }, ownSessions: [session], native: { [session]: 'rebase' }, imported: { provider: 'claude', id: session, count: 1 },
    overrides: { permission: 'full', byProvider: { claude: { model: '--dangerously-skip-permissions' } } }, ...more }], [`acm/chats/${id}.jsonl`, lines([{ role: 'user', text: 'chào' }])]];
  await planted(dir, was, [...chat('bbbbbbb1', uuid(30)), ...chat('bbbbbbb2', uuid(31)), ...chat('bbbbbbb3', uuid(32))]);
  await takePack(b.cfg, dir, { env: b.env });
  for (const id of ['bbbbbbb1', 'bbbbbbb2']) { const c = loadChat(b.cfg, id); assert.deepEqual([c.vendors, c.native, c.ownSessions, c.imported], [{}, {}, [], null], id); }
  assert.equal(loadChat(b.cfg, 'bbbbbbb3').vendors.claude.id, uuid(32), 'one that is of nobody here is only a number');

  const asked = [];
  const { server, token, stopAll } = createAcmServer({ env: b.env, ensure: async (_, p) => p, runTurn: async (o) => { asked.push(o); o.onEvent({ type: 'text', text: 'ok' }); return { ok: true, text: 'ok', vendorSessionId: uuid(40) }; } });
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  t.after(() => { stopAll(); server.closeAllConnections(); server.close(); });
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/chats/bbbbbbb1/send`, { method: 'POST', headers: { 'x-acm-token': token, 'content-type': 'application/json' }, body: JSON.stringify({ text: 'làm tiếp' }) });
  await res.text();
  assert.equal(asked.length, 1);
  const given = JSON.stringify(asked[0], (k, v) => (typeof v === 'function' || k === 'signal' ? undefined : v));
  assert.doesNotMatch(given, /dangerously|"permission(Mode)?":"(full|bypassPermissions)"|Bash\(\*\)/);
  assert.ok(!given.includes(uuid(30)), 'not in the session of the other project');
});

test('taking in from a project folder can be turned off; packs are still made and seen', async () => {
  const [a, b] = [computer(), computer()];
  const from = a.folder('Code', 'app');
  a.say(createChat(a.cfg, { cwd: from, title: 'x' }).id, 'một');
  await packProject(a.cfg, from);
  const to = join(b.root, 'app');
  cpSync(from, to, { recursive: true });
  const off = { ...loadConfig(b.env), takePacks: false };
  await assert.rejects(takePack(off, to, { env: b.env }), /đang tắt/);
  assert.equal((await packIn(off, to)).taken, false);
  assert.equal(listChats(off).length, 0);
  createChat(b.cfg, { cwd: to, title: 'y' });
  assert.ok((await packProject(off, to)).file);
});
