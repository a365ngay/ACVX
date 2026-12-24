import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, truncateSync, utimesSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { Readable } from 'node:stream';

import { MAX_REMOTE_ATTACHMENT, attachmentNote, attachmentPath, attachmentsDir, linkAttachments, resolveAttachments, safeName, saveAttachment, saveAttachmentStream, saveFolderFileStream, startAttachment, startFolder } from '../src/attachments.mjs';
import { changes, fileDiff, snapshot, snapshotAllowed, undo } from '../src/checkpoint.mjs';
import { loadConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { createAcmServer } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
initAcm({ log: silent });
const cfg = loadConfig();

function project() {
  const dir = mkdtempSync(join(root, 'acm-proj-'));
  writeFileSync(join(dir, 'a.txt'), 'một\nhai\n');
  writeFileSync(join(dir, 'gone.txt'), 'sẽ bị xoá\n');
  mkdirSync(join(dir, 'node_modules', 'x'), { recursive: true });
  writeFileSync(join(dir, 'node_modules', 'x', 'big.js'), 'ignored');
  return dir;
}

test('checkpoint: concurrent chats reuse unchanged trees but capture outside edits', async () => {
  const dir = project();
  const [a, b] = await Promise.all([snapshot(cfg, dir, 'first'), snapshot(cfg, dir, 'second')]);
  assert.equal(a, b);
  assert.deepEqual(await changes(cfg, dir, a, b), []);
  writeFileSync(join(dir, 'a.txt'), 'outside edit');
  const c = await snapshot(cfg, dir);
  assert.notEqual(b, c);
  assert.deepEqual((await changes(cfg, dir, b, c)).map(f => f.path), ['a.txt']);
});

test('checkpoint: changes of a turn, per-file diff, heavy folders left out', async () => {
  const dir = project();
  const pre = await snapshot(cfg, dir);
  writeFileSync(join(dir, 'a.txt'), 'một\nHAI\nba\n');
  writeFileSync(join(dir, 'new.txt'), 'mới\n');
  writeFileSync(join(dir, 'node_modules', 'x', 'big.js'), 'changed');
  const post = await snapshot(cfg, dir);
  const list = await changes(cfg, dir, pre, post);
  assert.deepEqual(list.map((f) => `${f.status} ${f.path}`).sort(), ['A new.txt', 'M a.txt']);
  assert.deepEqual(list.find((f) => f.path === 'a.txt'), { status: 'M', path: 'a.txt', add: 2, del: 1, binary: false });
  const d = await fileDiff(cfg, dir, pre, post, 'a.txt');
  assert.match(d.text, /^\+HAI$/m);
  assert.match(d.text, /^-hai$/m);
  await assert.rejects(() => changes(cfg, dir, 'HEAD', post), /không hợp lệ/);
});

test('checkpoint: undo restores, removes new files, keeps files edited again since', async () => {
  const dir = project();
  const pre = await snapshot(cfg, dir);
  writeFileSync(join(dir, 'a.txt'), 'agent sửa\n');
  writeFileSync(join(dir, 'new.txt'), 'mới\n');
  writeFileSync(join(dir, 'b.txt'), 'agent tạo\n');
  writeFileSync(join(dir, 'gone.txt'), '');
  const { rmSync } = await import('node:fs');
  rmSync(join(dir, 'gone.txt'));
  const post = await snapshot(cfg, dir);
  writeFileSync(join(dir, 'b.txt'), 'bạn sửa tiếp\n'); // edited after the turn: must be kept
  const r = await undo(cfg, dir, pre, post);
  assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'một\nhai\n');
  assert.equal(readFileSync(join(dir, 'gone.txt'), 'utf8'), 'sẽ bị xoá\n');
  assert.equal(existsSync(join(dir, 'new.txt')), false);
  assert.equal(readFileSync(join(dir, 'b.txt'), 'utf8'), 'bạn sửa tiếp\n');
  assert.deepEqual(r.conflicts, ['b.txt']);
  assert.deepEqual(r.removed.sort(), ['new.txt']);
  assert.deepEqual(r.restored.sort(), ['a.txt', 'gone.txt']);
});

test('checkpoint: undo one file literally, then skip it on whole-turn undo', async () => {
  const dir = project();
  const pre = await snapshot(cfg, dir);
  for (const path of ['[a].txt', 'a.txt']) writeFileSync(join(dir, path), 'edit');
  const post = await snapshot(cfg, dir);
  const r = await undo(cfg, dir, pre, post, { onlyPath: '[a].txt' });
  assert.deepEqual(r.removed, ['[a].txt']);
  assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'edit');
  writeFileSync(join(dir, '[a].txt'), 'edit');
  const rest = await undo(cfg, dir, pre, post, { skip: ['[a].txt'] });
  assert.deepEqual(rest.restored, ['a.txt']);
  assert.ok(existsSync(join(dir, '[a].txt')));
});

/* ---- files too large to copy (here: over 1000 bytes, or all new ones together over 3000) ---- */

const small = { limits: { file: 1000, total: 3000 } };
const shown = (list) => list.map((f) => `${f.status} ${f.path}${f.large ? ' (large)' : ''}`).sort();
const stores = () => readdirSync(join(cfg.hub, 'checkpoints')).map((name) => join(cfg.hub, 'checkpoints', name));

test('checkpoint: a file too large is only noted: shown when it changed, never put back or removed', async () => {
  const dir = project();
  const image = 'ảnh đĩa/[1] máy ảo.img'; // a name with glob characters
  mkdirSync(join(dir, 'ảnh đĩa'));
  writeFileSync(join(dir, image), 'x'.repeat(5000));
  writeFileSync(join(dir, 'model.bin'), 'm'.repeat(5000));
  const pre = await snapshot(cfg, dir, 'pre', small);
  assert.equal(await snapshot(cfg, dir, 'again', small), pre, 'nothing changed: the same snapshot');
  writeFileSync(join(dir, image), 'y'.repeat(6000));
  writeFileSync(join(dir, 'a.txt'), 'agent sửa\n');
  writeFileSync(join(dir, 'made.iso'), 'z'.repeat(5000));
  const post = await snapshot(cfg, dir, 'post', small);
  const list = await changes(cfg, dir, pre, post);
  assert.deepEqual(shown(list), ['A made.iso (large)', 'M a.txt', `M ${image} (large)`]);
  assert.deepEqual(list.find((f) => f.large && f.status === 'M'), { status: 'M', path: image, add: 0, del: 0, binary: true, large: true });
  assert.doesNotMatch((await fileDiff(cfg, dir, pre, post, image)).text, /xxxx|yyyy/, 'the content is not in the snapshot');
  const r = await undo(cfg, dir, pre, post);
  assert.deepEqual([r.restored, r.removed, r.conflicts, r.large.sort()], [['a.txt'], [], [], ['made.iso', image].sort()]);
  assert.equal(readFileSync(join(dir, image), 'utf8'), 'y'.repeat(6000));
  assert.equal(readFileSync(join(dir, 'made.iso'), 'utf8'), 'z'.repeat(5000));
  assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'một\nhai\n');
});

test('checkpoint: a file that grows over the limit, shrinks under it or is deleted is not lost by an undo', async () => {
  const dir = project();
  writeFileSync(join(dir, 'grows.log2'), 'nhỏ\n');
  writeFileSync(join(dir, 'shrinks.bin'), 's'.repeat(5000));
  writeFileSync(join(dir, 'goes.bin'), 'g'.repeat(5000));
  const pre = await snapshot(cfg, dir, 'pre', small);
  writeFileSync(join(dir, 'grows.log2'), 'to'.repeat(3000));
  writeFileSync(join(dir, 'shrinks.bin'), 'còn ít\n');
  rmSync(join(dir, 'goes.bin'));
  const post = await snapshot(cfg, dir, 'post', small);
  assert.deepEqual(shown(await changes(cfg, dir, pre, post)), ['D goes.bin (large)', 'M grows.log2 (large)', 'M shrinks.bin (large)']);
  const r = await undo(cfg, dir, pre, post);
  assert.deepEqual([r.restored, r.removed, r.conflicts], [[], [], []]);
  assert.equal(readFileSync(join(dir, 'grows.log2'), 'utf8'), 'to'.repeat(3000));
  assert.equal(readFileSync(join(dir, 'shrinks.bin'), 'utf8'), 'còn ít\n');
  assert.equal(existsSync(join(dir, 'goes.bin')), false, 'no note is written in its place');
  // small from now on: recorded, shown and undone like any other
  writeFileSync(join(dir, 'shrinks.bin'), 'đổi tiếp\n');
  const next = await snapshot(cfg, dir, 'next', small);
  assert.deepEqual(shown(await changes(cfg, dir, post, next)), ['M shrinks.bin']);
  await undo(cfg, dir, post, next);
  assert.equal(readFileSync(join(dir, 'shrinks.bin'), 'utf8'), 'còn ít\n');
});

test('checkpoint: much new content at once: the largest files are left out, and stay so while they do not change', async () => {
  const dir = project();
  for (const [name, size] of [['b900', 900], ['b800', 800], ['b700', 700], ['b600', 600], ['b500', 500]]) writeFileSync(join(dir, name), 'n'.repeat(size));
  const pre = await snapshot(cfg, dir, 'pre', small); // 3500 and the two small texts: the largest one does not fit
  assert.equal(await snapshot(cfg, dir, 'again', small), pre, 'there is room now, but it did not change');
  writeFileSync(join(dir, 'a.txt'), 'agent sửa\n');
  const mid = await snapshot(cfg, dir, 'mid', small);
  assert.deepEqual(shown(await changes(cfg, dir, pre, mid)), ['M a.txt']);
  for (const name of ['b900', 'b800']) writeFileSync(join(dir, name), 'k'.repeat(400));
  const post = await snapshot(cfg, dir, 'post', small);
  assert.deepEqual(shown(await changes(cfg, dir, mid, post)), ['M b800', 'M b900 (large)']);
});

test('checkpoint: a large file an older ACVX recorded whole stays as it is until it changes', async () => {
  const dir = project();
  const all = { limits: { file: Infinity, total: Infinity } };
  writeFileSync(join(dir, 'old.bin'), 'o'.repeat(5000));
  const past = new Date(Date.now() - 60_000);
  utimesSync(join(dir, 'old.bin'), past, past);
  const old = await snapshot(cfg, dir, 'old', all);
  assert.equal(await snapshot(cfg, dir, 'now', small), old, 'not a change');
  rmSync(join(dir, 'old.bin'));
  const post = await snapshot(cfg, dir, 'post', small);
  assert.deepEqual(shown(await changes(cfg, dir, old, post)), ['D old.bin']);
  await undo(cfg, dir, old, post);
  assert.equal(readFileSync(join(dir, 'old.bin'), 'utf8'), 'o'.repeat(5000), 'its content was recorded: undone');
});

test('checkpoint: a large file whose folder went into .gitignore later does not stop the snapshot', async () => {
  const dir = project();
  mkdirSync(join(dir, 'output', 'sub'), { recursive: true });
  writeFileSync(join(dir, 'output', 'film.webm'), 'f'.repeat(5000));
  writeFileSync(join(dir, 'output', 'sub', 'log.txt'), 'một\n');
  await snapshot(cfg, dir, 'before', small);
  writeFileSync(join(dir, '.gitignore'), '/output/\n');
  const pre = await snapshot(cfg, dir, 'pre', small);
  assert.equal(await snapshot(cfg, dir, 'again', small), pre, 'nothing changed: the same snapshot');
  writeFileSync(join(dir, 'a.txt'), 'agent sửa\n');
  writeFileSync(join(dir, 'new.txt'), 'của lượt\n');
  rmSync(join(dir, 'gone.txt'));
  writeFileSync(join(dir, 'output', 'film.webm'), 'g'.repeat(6000));
  writeFileSync(join(dir, 'output', 'sub', 'log.txt'), 'hai\n');
  writeFileSync(join(dir, 'output', 'unseen.txt'), 'bị bỏ qua\n');
  const post = await snapshot(cfg, dir, 'post', small);
  assert.deepEqual(shown(await changes(cfg, dir, pre, post)), ['A new.txt', 'D gone.txt', 'M a.txt', 'M output/film.webm (large)', 'M output/sub/log.txt']);
  const r = await undo(cfg, dir, pre, post);
  assert.deepEqual([r.restored.sort(), r.removed, r.conflicts, r.large], [['a.txt', 'gone.txt', 'output/sub/log.txt'], ['new.txt'], [], ['output/film.webm']]);
  assert.equal(readFileSync(join(dir, 'output', 'film.webm'), 'utf8'), 'g'.repeat(6000));
  assert.equal(readFileSync(join(dir, 'output', 'unseen.txt'), 'utf8'), 'bị bỏ qua\n');
});

test('checkpoint: a git that takes too long is ended for real, and the next snapshot works', async () => {
  const dir = project();
  writeFileSync(join(dir, 'huge.bin'), '');
  truncateSync(join(dir, 'huge.bin'), 2 * 1024 ** 3);
  const before = new Set(existsSync(join(cfg.hub, 'checkpoints')) ? stores() : []);
  await assert.rejects(snapshot(cfg, dir, 'slow', { limits: { file: Infinity, total: Infinity }, timeout: 1500 }), /git chạy quá lâu/);
  const store = stores().find((s) => !before.has(s));
  const left = () => [...readdirSync(store), ...readdirSync(join(store, 'objects', 'pack'))].filter((name) => /\.lock$|^tmp_|^index$/.test(name));
  assert.deepEqual(left(), [], 'no lock and no half-made copy');
  await new Promise((ok) => setTimeout(ok, 1000));
  assert.deepEqual(left(), [], 'nobody is still writing there');
  const pre = await snapshot(cfg, dir);
  writeFileSync(join(dir, 'a.txt'), 'agent sửa\n');
  assert.deepEqual(shown(await changes(cfg, dir, pre, await snapshot(cfg, dir))), ['M a.txt']);
  const size = (d) => readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(join(d, e.name)) : statSync(join(d, e.name)).size), 0);
  assert.ok(size(store) < 1024 * 1024, 'the huge file is not in it');
});

test('checkpoint: refuses a drive root or the home folder', () => {
  assert.equal(snapshotAllowed(process.platform === 'win32' ? 'C:\\' : '/'), false);
  assert.equal(snapshotAllowed(join(tmpdir(), 'does-not-exist-acm')), false);
  assert.equal(snapshotAllowed(project()), true);
});

test('attachments: safe names, only this chat\'s own files, note for the agent', () => {
  assert.equal(safeName('..\\..\\evil:name?.png'), 'evil_name_.png');
  const a = saveAttachment(cfg, 'chat0001', 'ảnh chụp.png', Buffer.from('png'));
  assert.equal(a.image, true);
  const [r] = resolveAttachments(cfg, 'chat0001', [a.id]);
  assert.equal(r.name, 'ảnh chụp.png');
  assert.throws(() => resolveAttachments(cfg, 'chat0002', [a.id]), /Không còn/);
  assert.throws(() => resolveAttachments(cfg, 'chat0001', ['../../x']), /không hợp lệ/);
  assert.match(attachmentNote([r]), /ảnh chụp\.png, image\/png/);
});

test('attachments: written to disk piece by piece, nothing left behind on failure', async () => {
  assert.equal(MAX_REMOTE_ATTACHMENT, 100 * 1024 * 1024);
  const dir = attachmentsDir(cfg, 'chat0003');
  const a = await saveAttachmentStream(cfg, 'chat0003', 'báo cáo.pdf', Readable.from([Buffer.from('%PDF-'), Buffer.from('1.7')]));
  assert.equal(a.size, 8);
  assert.equal(readFileSync(resolveAttachments(cfg, 'chat0003', [a.id])[0].path, 'utf8'), '%PDF-1.7');
  // No size limit from this computer: 101 MB goes through.
  const mb = (n) => Readable.from((function* () { for (let i = 0; i < n; i++) yield Buffer.alloc(1024 * 1024); })());
  const big = await saveAttachmentStream(cfg, 'chat0003', 'to.bin', mb(101));
  assert.equal(big.size, 101 * 1024 * 1024);
  rmSync(resolveAttachments(cfg, 'chat0003', [big.id])[0].path);
  // The phone relay keeps its cap: stops and removes the partial file.
  const phone = startAttachment(cfg, 'chat0003', 'dien-thoai.bin', { max: 4 });
  assert.throws(() => phone.append(Buffer.from('12345')), /lớn hơn/);
  phone.abort();
  await assert.rejects(saveAttachmentStream(cfg, 'chat0003', 'rong.txt', Readable.from([])), /trống/);
  // Chunked (the phone's path), then abandoned.
  const up = startAttachment(cfg, 'chat0003', 'dang-do.bin');
  up.append(Buffer.from('abc'));
  up.abort();
  assert.deepEqual(readdirSync(dir).filter((f) => f.endsWith('.part')), []);
  assert.deepEqual(readdirSync(dir), [a.id]);
});

test('attachments: a dropped folder keeps its tree, is one attachment, and cannot escape', async () => {
  const f = startFolder(cfg, 'chat0004', 'tài liệu');
  const put = (rel, text) => saveFolderFileStream(cfg, 'chat0004', f.id, rel, Readable.from(text ? [Buffer.from(text)] : []));
  await put('a.txt', 'A');
  await put('sub/.env.example', 'B=1');
  await put('sub/sau/rong.txt', '');
  await assert.rejects(put('../thoat.txt', 'x'), /không hợp lệ/);
  await assert.rejects(put('sub/../../x', 'x'), /không hợp lệ/);
  await assert.rejects(put('a.txt', 'again'), /Trùng/);
  const [r] = resolveAttachments(cfg, 'chat0004', [f.id]);
  assert.equal(r.folder, true);
  assert.equal(r.files, 3);
  assert.equal(r.size, 4);
  assert.equal(readFileSync(join(r.path, 'sub', '.env.example'), 'utf8'), 'B=1');
  assert.match(attachmentNote([r]), /thư mục tài liệu, 3 tệp/);
  assert.equal(attachmentPath(cfg, 'chat0004', f.id), null); // a folder is never served as a file
  assert.deepEqual(readdirSync(r.path).filter((x) => x.endsWith('.part')), []);
});

test('attachments: desktop links the original file or folder by path, nothing is copied', () => {
  const src = mkdtempSync(join(tmpdir(), 'acm-link-'));
  writeFileSync(join(src, 'video lớn.mp4'), 'mp4');
  writeFileSync(join(src, 'anh.png'), 'png');
  mkdirSync(join(src, 'du-an', 'sub'), { recursive: true });
  writeFileSync(join(src, 'du-an', 'sub', 'a.txt'), 'abc');
  const [video, pic, folder] = linkAttachments(cfg, 'chat0005', [join(src, 'video lớn.mp4'), join(src, 'anh.png'), join(src, 'du-an')]);
  assert.equal(video.path, join(src, 'video lớn.mp4'));
  assert.equal(video.linked, true);
  assert.equal(folder.folder, true);
  assert.equal(folder.files, 1);
  // the chat keeps only links, and a message resolves them again
  assert.deepEqual(readdirSync(attachmentsDir(cfg, 'chat0005')), ['.links.json']);
  assert.equal(resolveAttachments(cfg, 'chat0005', [folder.id])[0].path, join(src, 'du-an'));
  assert.match(attachmentNote([video]), /bản gốc trên máy người dùng/);
  // a linked picture is shown back; other linked files are not served
  assert.equal(attachmentPath(cfg, 'chat0005', pic.id), join(src, 'anh.png'));
  assert.equal(attachmentPath(cfg, 'chat0005', video.id), null);
  // another chat cannot use these links; bad paths are refused
  assert.throws(() => resolveAttachments(cfg, 'chat0006', [video.id]), /Không còn/);
  assert.throws(() => linkAttachments(cfg, 'chat0005', ['relative/path.txt']), /không hợp lệ/);
  assert.throws(() => linkAttachments(cfg, 'chat0005', [join(src, 'khong-co.txt')]), /Không tìm thấy/);
});

/* ---------------- through the web server ---------------- */

const seen = [];
const runTurn = async (opts) => {
  seen.push(opts);
  writeFileSync(join(opts.cwd, 'by-agent.txt'), 'xin chào\n');
  if (opts.prompt.includes('tạo ảnh đĩa')) { writeFileSync(join(opts.cwd, 'disk.img'), ''); truncateSync(join(opts.cwd, 'disk.img'), 51 * 1024 * 1024); }
  if (opts.prompt.startsWith('preview test')) {
    const base = '/api/chats/' + opts.prompt.split(' ')[2].split('\n')[0] + '/checkpoints/';
    const live = await call('POST', base + 'preview');
    assert.equal(live.status, 200);
    const cp = live.json();
    assert.equal(cp.live, true);
    assert.deepEqual(cp.list.map(f => f.path), ['by-agent.txt']);
    assert.match((await call('GET', base + cp.id + '/diff?path=by-agent.txt')).json().text, /xin chào/);
    assert.equal((await call('POST', base + cp.id + '/undo')).status, 409);
  }
  opts.onEvent?.({ type: 'text', text: 'đã tạo tệp' });
  return { ok: true, text: 'đã tạo tệp', vendorSessionId: opts.vendorSessionId ?? 'sess-1', cost: 0 };
};
const { server, token } = createAcmServer({ runTurn, token: 'cp-token', spawnLogin: () => {} });
let port;
before(async () => { await new Promise((ok) => server.listen(0, '127.0.0.1', ok)); port = server.address().port; });
after(() => server.close());

function call(method, path, { body, raw, headers = {} } = {}) {
  return new Promise((ok, fail) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers: { 'x-acm-token': token, ...(body ? { 'content-type': 'application/json' } : {}), ...headers } }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => ok({ status: res.statusCode, text: data, json: () => JSON.parse(data) }));
    });
    req.on('error', fail);
    if (raw) req.write(raw); else if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

test('web: an attached picture reaches the agent; the turn\'s changes are recorded and undone', async () => {
  const dir = project();
  const chat = (await call('POST', '/api/chats', { body: { cwd: dir } })).json();
  const up = await call('POST', `/api/chats/${chat.id}/attachments`, { raw: Buffer.from('fakepng'), headers: { 'x-file-name': encodeURIComponent('màn hình.png') } });
  assert.equal(up.status, 200);
  const att = up.json();
  assert.equal(att.image, true);

  const stream = await call('POST', `/api/chats/${chat.id}/send`, { body: { text: '', attachments: [att.id] } });
  const events = stream.text.trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(events.at(-1).result.ok, true);
  const opts = seen.at(-1);
  assert.equal(opts.attachments[0].name, 'màn hình.png');
  assert.match(opts.prompt, /màn hình\.png/);
  const cpEv = events.find((e) => e.type === 'checkpoint');
  assert.ok(cpEv, 'checkpoint event');
  assert.deepEqual(cpEv.checkpoint.list.map((f) => f.path), ['by-agent.txt']);

  const d = (await call('GET', `/api/chats/${chat.id}`)).json();
  assert.equal(d.transcript[0].attachments[0].name, 'màn hình.png');
  assert.equal(d.chat.checkpoints.length, 1);
  const img = await call('GET', `${d.chat.attachBase}${encodeURIComponent(att.id)}`, { headers: { 'x-acm-token': '' } });
  assert.equal(img.text, 'fakepng');

  const u = (await call('POST', `/api/chats/${chat.id}/checkpoints/${cpEv.checkpoint.id}/undo`)).json();
  assert.deepEqual(u.removed, ['by-agent.txt']);
  assert.equal(existsSync(join(dir, 'by-agent.txt')), false);
  assert.ok(u.chat.checkpoints[0].undone);
  assert.equal((await call('POST', `/api/chats/${chat.id}/checkpoints/nope/undo`)).status, 404);
});

test('checkpoint: mid-turn preview allows diff, refuses undo and stays out of history', async () => {
  const chat = (await call('POST', '/api/chats', { body: { cwd: project() } })).json();
  const url = '/api/chats/' + chat.id;
  const stream = await call('POST', url + '/send', { body: { text: 'preview test ' + chat.id } });
  assert.equal(JSON.parse(stream.text.trim().split('\n').at(-1)).result?.ok, true, stream.text.slice(-500));
  assert.equal((await call('GET', url)).json().chat.checkpoints.length, 1);
});

test('web: saver preferences and single-file undo validate inputs and persist', async () => {
  const dir = project();
  const chat = (await call('POST', '/api/chats', { body: { cwd: dir } })).json();
  const url = '/api/chats/' + chat.id;
  assert.equal((await call('PUT', '/api/token-saver', { body: { mode: 'fake' } })).status, 400);
  assert.equal((await call('PUT', '/api/token-saver', { body: { mode: 'balanced' } })).status, 200);
  assert.equal((await call('PATCH', url, { body: { tokenBudget: -1 } })).status, 400);
  const prefs = (await call('PATCH', url, { body: { saver: 'maximum', tokenBudget: 3000 } })).json();
  assert.equal(prefs.chat.overrides.tokenBudget, 3000);
  await call('POST', url + '/send', { body: { text: 'edit one file' } });
  assert.match(seen.at(-1).prompt, /Limit logs/);
  const saved = (await call('GET', url)).json().chat;
  assert.equal(saved.overrides.saver, 'maximum');
  const target = url + '/checkpoints/' + saved.checkpoints[0].id + '/undo-file';
  for (const path of [undefined, '../bad', 'a.txt']) {
    assert.equal((await call('POST', target, { body: { path } })).status, 400);
    assert.ok(existsSync(join(dir, 'by-agent.txt')));
  }
  const res = await call('POST', target, { body: { path: 'by-agent.txt' } });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json().chat.checkpoints[0].reverted, ['by-agent.txt']);
  assert.equal(existsSync(join(dir, 'by-agent.txt')), false);
});

test('web: a file too large is marked in the turn\'s changes and kept by an undo, which says so', async () => {
  const dir = project();
  const chat = (await call('POST', '/api/chats', { body: { cwd: dir } })).json();
  const url = '/api/chats/' + chat.id;
  await call('POST', url + '/send', { body: { text: 'tạo ảnh đĩa' } });
  const [cp] = (await call('GET', url)).json().chat.checkpoints;
  assert.deepEqual(shown(cp.list), ['A by-agent.txt', 'A disk.img (large)']);
  const one = (await call('POST', `${url}/checkpoints/${cp.id}/undo-file`, { body: { path: 'disk.img' } })).json();
  assert.deepEqual([one.large, one.chat.checkpoints[0].reverted], [['disk.img'], undefined]);
  const all = (await call('POST', `${url}/checkpoints/${cp.id}/undo`)).json();
  assert.deepEqual([all.removed, all.conflicts, all.large], [['by-agent.txt'], [], ['disk.img']]);
  assert.equal(all.chat.checkpoints[0].undone.large, 1);
  assert.ok(existsSync(join(dir, 'disk.img')));
});

test('web: plan mode takes no snapshot', async () => {
  const dir = project();
  const chat = (await call('POST', '/api/chats', { body: { cwd: dir } })).json();
  await call('PATCH', `/api/chats/${chat.id}`, { body: { permission: 'plan' } });
  const stream = await call('POST', `/api/chats/${chat.id}/send`, { body: { text: 'chỉ đọc' } });
  assert.ok(!stream.text.includes('"checkpoint"'));
});
