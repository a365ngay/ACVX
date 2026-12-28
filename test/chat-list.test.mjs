import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';

import { chatPaths, createChat, deleteChat, listChats, loadChat, saveChat, viewChats } from '../src/chats.mjs';
import { initAcm } from '../src/profiles.mjs';

import { makeSandbox, silent } from './helpers.mjs';

makeSandbox();
const cfg = initAcm({ log: silent });

test('the list of chats keeps what it read, and never shows an older chat than the disk has', () => {
  const a = createChat(cfg, { cwd: 'D:\\work\\app', title: 'một' });
  const b = createChat(cfg, { cwd: 'D:\\work\\app', title: 'hai' });
  const find = (list, id) => list.find((c) => c.id === id);
  assert.equal(find(viewChats(cfg), a.id), find(viewChats(cfg), a.id)); // the same object: not read again

  // each caller of listChats has its own: what one changes without saving, nobody else sees
  const mine = find(listChats(cfg), a.id);
  mine.title = 'chưa lưu';
  mine.vendors.claude = { id: 'x' };
  assert.equal(find(listChats(cfg), a.id).title, 'một');
  assert.deepEqual(find(viewChats(cfg), a.id).vendors, {});
  assert.throws(() => { find(viewChats(cfg), a.id).title = 'x'; }, TypeError);
  assert.throws(() => { find(viewChats(cfg), a.id).vendors.claude = {}; }, TypeError);

  // saved here
  const saved = loadChat(cfg, a.id);
  saved.title = 'ba';
  saveChat(cfg, saved);
  assert.equal(find(viewChats(cfg), a.id).title, 'ba');
  assert.equal(viewChats(cfg)[0].id, a.id); // the newest first
  // written by another program, in place and as long as before
  const { meta } = chatPaths(cfg, b.id);
  writeFileSync(meta, readFileSync(meta, 'utf8').replace('hai', 'bon'));
  assert.equal(find(viewChats(cfg), b.id).title, 'bon');
  assert.equal(find(listChats(cfg), b.id).title, 'bon');

  // damaged: as it was at its last copy, and right again once the file is
  const good = readFileSync(meta, 'utf8');
  writeFileSync(meta, '{ half');
  assert.equal(find(viewChats(cfg), b.id).title, 'hai');
  writeFileSync(meta, good);
  assert.equal(find(viewChats(cfg), b.id).title, 'bon');

  deleteChat(cfg, b.id);
  assert.equal(find(viewChats(cfg), b.id), undefined);
  assert.equal(find(listChats(cfg), b.id), undefined);
});
