import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';

import { createChat, loadChat, saveChat } from '../src/chats.mjs';
import { loadConfig } from '../src/config.mjs';
import { addProfile, initAcm, keyState, profileEnv, setApiKey } from '../src/profiles.mjs';
import { projectPermission, readMeta, setProjectAccounts, setProjectName, setProjectPermission } from '../src/projects.mjs';
import { readTarGz, writeTarGz } from '../src/tar.mjs';
import { exportPack, importPack, inspectPack, normalizeMap, remapPath, rootOf, suggestMap, textRemapper } from '../src/transfer.mjs';

import { makeSandbox, silent } from './helpers.mjs';

test('paths move between roots: whole folder names only, any case and slash style on Windows', () => {
  const map = normalizeMap([{ from: 'D:\\work\\', to: 'E:\\proj' }, { from: 'C:\\x', to: 'C:\\X' }, { from: '', to: 'F:\\' }]);
  assert.deepEqual(map, [{ from: 'D:\\work', to: 'E:\\proj' }]); // case-only and empty pairs dropped
  assert.equal(remapPath('d:/Work/app', map), 'E:\\proj\\app');
  assert.equal(remapPath('D:\\work', map), 'E:\\proj');
  assert.equal(remapPath('D:\\workshop\\a', map), 'D:\\workshop\\a');
  assert.equal(remapPath('/home/a/x', normalizeMap([{ from: '/home/a', to: 'C:\\Users\\b' }])), 'C:\\Users\\b\\x');
  const remap = textRemapper(normalizeMap([{ from: 'D:\\work', to: 'E:\\proj' }, { from: 'E:\\proj', to: 'F:\\z' }]));
  assert.equal(remap('{"cwd":"D:\\\\work\\\\app","b":"d:/work/x","c":"D:\\\\workshop"}'), '{"cwd":"E:\\\\proj\\\\app","b":"E:/proj/x","c":"D:\\\\workshop"}');
  const mac = textRemapper(normalizeMap([{ from: 'D:\\Code', to: '/Users/b/Code' }, { from: '\\\\nas\\kho', to: '/Volumes/kho' }]));
  const there = (x) => JSON.parse(mac(JSON.stringify(x)));
  assert.deepEqual(there({ cwd: 'D:\\Code\\cửa hàng\\con 2', file: 'd:/code/a/b.js', dir: 'D:\\Code\\a\\', root: 'D:\\Code', not: 'D:\\Codex\\a', other: 'C:\\x\\y' }),
    { cwd: '/Users/b/Code/cửa hàng/con 2', file: '/Users/b/Code/a/b.js', dir: '/Users/b/Code/a/', root: '/Users/b/Code', not: 'D:\\Codex\\a', other: 'C:\\x\\y' });
  assert.equal(there('so D:\\Code\\a D:\\Code\\b;D:\\Code\\c \\\\nas\\kho\\d với C:\\x\\y\nnext: D:\\Code\\e\nf "D:\\Code\\g"'),
    'so /Users/b/Code/a /Users/b/Code/b;/Users/b/Code/c /Volumes/kho/d với C:\\x\\y\nnext: /Users/b/Code/e\nf "/Users/b/Code/g"');
  assert.equal(rootOf('C:\\Users\\me\\Documents\\a', 'C:\\Users\\me').path, 'C:\\Users\\me');
  assert.equal(rootOf('D:\\Code\\a\\b', 'C:\\Users\\me').path, 'D:\\Code');
});

test('export on one machine, import on another: chats, projects, accounts and history line up', async () => {
  // ---- old machine
  const a = makeSandbox();
  let cfgA = initAcm({ log: silent });
  addProfile(cfgA, { name: 'claude-2', providerId: 'claude' }, { log: silent });
  cfgA = loadConfig();
  const chat = createChat(cfgA, { cwd: 'D:\\work\\app', profile: 'claude-2' });
  writeFileSync(join(cfgA.hub, 'chats', `${chat.id}.jsonl`), `${JSON.stringify({ role: 'user', text: 'mở D:\\work\\app\\src' })}\n`);
  mkdirSync(join(cfgA.hub, 'attachments', chat.id), { recursive: true });
  writeFileSync(join(cfgA.hub, 'attachments', chat.id, '20261201000000-abcdef-ảnh.png'), 'png');
  setProjectName(cfgA, 'D:\\work\\app', 'App chính');
  setProjectAccounts(cfgA, 'D:\\work\\app', { use: ['claude-2'], only: true });
  setProjectPermission(cfgA, 'd:/work/app/', 'full');
  assert.equal(projectPermission(cfgA, 'D:\\work\\app'), 'full');
  const pack = join(a.root, 'move');
  const out = await exportPack(cfgA, pack, { native: true });
  assert.match(out.file, /\.acm\.tar\.gz$/);

  const names = [];
  await readTarGz(out.file, ({ name }) => { names.push(name); return null; });
  assert.ok(names.includes('acm/projects.json'));
  assert.ok(names.some((n) => n.endsWith('-ảnh.png')), 'non-ASCII names survive');
  assert.ok(names.some((n) => n.startsWith('native/claude/projects/D--work-app/')));
  assert.ok(!names.some((n) => /credentials|auth\.json/.test(n)), 'no logins in the pack');
  await assert.rejects(exportPack(cfgA, pack, { native: true }), /Đã có file/);

  // ---- new machine
  const b = makeSandbox();
  const cfgB0 = initAcm({ log: silent, env: b.env });
  const man = await inspectPack(out.file);
  assert.equal(man.counts.chats, 1);
  assert.equal(man.counts.claude, 1);
  const work = suggestMap(man).find((r) => r.from === 'D:\\work');
  assert.ok(work, 'the D:\\work root is offered for moving');
  const rep = await importPack(cfgB0, out.file, { map: [{ from: 'D:\\work', to: 'E:\\proj' }], env: b.env });
  const cfgB = loadConfig(b.env);

  assert.deepEqual(rep.profiles.created, ['claude-2']);
  assert.equal(cfgB.profiles['claude-2'].base, false);
  const moved = loadChat(cfgB, chat.id);
  assert.equal(moved.cwd, 'E:\\proj\\app');
  assert.equal(moved.current, 'claude-2');
  assert.match(readFileSync(join(cfgB.hub, 'chats', `${chat.id}.jsonl`), 'utf8'), /E:\\\\proj\\\\app\\\\src/);
  assert.equal(readFileSync(join(cfgB.hub, 'attachments', chat.id, '20261201000000-abcdef-ảnh.png'), 'utf8'), 'png');
  const meta = readMeta(cfgB);
  assert.equal(meta.groups['e:\\proj\\app'].name, 'App chính');
  assert.deepEqual(meta.groups['e:\\proj\\app'].accounts, { use: ['claude-2'], only: true });
  assert.equal(projectPermission(cfgB, 'E:\\proj\\app'), null, 'full access given on the old machine is not given here');
  // Claude history goes to the folder Claude uses for the new path, with the path inside moved too
  const moved1 = join(b.claudeBase, 'projects', 'E--proj-app', '11111111-2222-3333-4444-555555555555.jsonl');
  assert.ok(existsSync(moved1));
  assert.match(readFileSync(moved1, 'utf8'), /"cwd":"E:\\\\proj\\\\app"/);
  const rollouts = readdirSync(join(b.codexBase, 'sessions', '2026', '12', '02'));
  assert.equal(rollouts.length, 1);
  // the same rollout already on this machine (same size, other content): this machine's copy stays,
  // the imported one is set aside (remapped), nothing is lost
  assert.match(readFileSync(join(b.codexBase, 'sessions', '2026', '12', '02', rollouts[0]), 'utf8'), /D:\\\\work\\\\api/);
  assert.equal(rep.native.keptAside, 1);
  assert.match(readFileSync(join(rep.conflictsDir, 'codex', 'sessions', '2026', '12', '02', rollouts[0]), 'utf8'), /E:\\\\proj\\\\api/);

  // importing the same pack again changes nothing
  const again = await importPack(cfgB, out.file, { map: [{ from: 'D:\\work', to: 'E:\\proj' }], env: b.env });
  assert.equal(again.chats.same, 1);
  assert.equal(again.native.added, 0);
  assert.equal(again.native.updated, 0);
  assert.equal(again.attachments.same, 1);

  // what you changed for it here stays, whichever of the two has the later date; nothing said in it differs
  const local = loadChat(cfgB, chat.id);
  local.title = 'sửa trên máy mới';
  saveChat(cfgB, local);
  const older = await importPack(cfgB, out.file, { map: [{ from: 'D:\\work', to: 'E:\\proj' }], env: b.env });
  assert.deepEqual([older.chats.same, older.chats.added, older.chats.updated, older.chats.both], [1, 0, 0, 0]);
  assert.equal(loadChat(cfgB, chat.id).title, 'sửa trên máy mới');
  assert.deepEqual([older.native.keptAside, older.conflictsDir], [0, null], 'put aside once, not with every import');
});

test('an API key stays behind: the pack has none, the new machine says whose is missing, and works once it is entered', async () => {
  const KEY = 'sk-test-moving-0123456789';
  const a = makeSandbox();
  const cfgA = initAcm({ log: silent });
  addProfile(cfgA, { name: 'glm1', kind: 'glm', apiKey: KEY }, { log: silent });
  addProfile(cfgA, { name: 'gem1', kind: 'gemini', apiKey: KEY }, { log: silent });
  const out = await exportPack(loadConfig(), join(a.root, 'keys'), { native: true });
  const names = [];
  await readTarGz(out.file, ({ name }) => { names.push(name); return null; });
  assert.ok(!names.some((n) => /acvx-key|credentials|auth\.json/.test(n)), names.join());
  const all = gunzipSync(readFileSync(out.file)).toString('latin1');
  for (const form of [KEY, Buffer.from(KEY).toString('base64')]) assert.ok(!all.includes(form));

  const b = makeSandbox();
  const rep = await importPack(initAcm({ log: silent, env: b.env }), out.file, { env: b.env });
  assert.deepEqual([...rep.profiles.needsKey].sort(), ['gem1', 'glm1']);
  const cfgB = loadConfig(b.env);
  const glm = { name: 'glm1', ...cfgB.profiles.glm1 };
  assert.equal(keyState(glm), 'absent');
  setApiKey(glm, 'sk-entered-again');
  assert.equal(keyState(glm), 'available');
  assert.equal(profileEnv(glm).ANTHROPIC_AUTH_TOKEN, 'sk-entered-again');
});

test('a crafted pack cannot write outside acm\'s folders or plant logins', async () => {
  const s = makeSandbox();
  const cfg = initAcm({ log: silent, env: s.env });
  const evil = join(s.root, 'evil.acm.tar.gz');
  const manifest = { format: 'acm-export', version: 1, files: 3, bytes: 3, native: true, roots: [], profiles: [], claudeDirs: {} };
  await writeTarGz(evil, [
    { name: 'acm-export.json', data: Buffer.from(JSON.stringify(manifest)) },
    { name: 'acm/chats/../../../escape.json', data: Buffer.from('{}') },
    { name: 'native/claude/projects/x/.credentials.json', data: Buffer.from('{}') },
    { name: 'native/claude/projects/C:/abs.jsonl', data: Buffer.from('{}') },
  ]);
  const rep = await importPack(cfg, evil, { env: s.env });
  assert.equal(rep.skipped, 3);
  assert.ok(!existsSync(join(s.root, 'escape.json')));
  assert.ok(!existsSync(join(cfg.hub, 'claude', 'projects', 'x', '.credentials.json')));
  await assert.rejects(inspectPack(join(s.root, 'dot-claude.json')), /định dạng|Không phải/);
});
