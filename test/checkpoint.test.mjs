import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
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

test('web: plan mode takes no snapshot', async () => {
  const dir = project();
  const chat = (await call('POST', '/api/chats', { body: { cwd: dir } })).json();
  await call('PATCH', `/api/chats/${chat.id}`, { body: { permission: 'plan' } });
  const stream = await call('POST', `/api/chats/${chat.id}/send`, { body: { text: 'chỉ đọc' } });
  assert.ok(!stream.text.includes('"checkpoint"'));
});
