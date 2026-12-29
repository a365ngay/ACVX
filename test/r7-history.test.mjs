/* Review 7, F72: a history that somebody writes over while it is cut back keeps what they wrote, whatever its size and time say. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs, { appendFileSync, existsSync, readdirSync, readFileSync, renameSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';

import { makeSandbox, silent } from './helpers.mjs';
import { chatPaths, createChat, cutChatTranscript, readChatTranscript, readRewound } from '../src/chats.mjs';
import { keepOld, leftDir, settle } from '../src/history-journal.mjs';
import { initAcm } from '../src/profiles.mjs';

makeSandbox();
const cfg = initAcm({ log: silent });
const TIME = 1_700_000_000;
const line = (role, text) => `${JSON.stringify({ role, text })}\n`;
const OLD = line('user', 'AAA') + line('assistant', 'one') + line('user', 'two') + line('assistant', 'end');
const put = (file, text) => { writeFileSync(file, text); utimesSync(file, TIME, TIME); };
function history() {
  const { id } = createChat(cfg, { cwd: cfg.hub });
  const file = chatPaths(cfg, id).transcript;
  put(file, OLD);
  return { id, file, left: () => readdirSync(leftDir(file)).filter((n) => n.startsWith(id)), aside: () => { try { return readdirSync(join(leftDir(file), 'aside')).filter((n) => n.startsWith(id)); } catch { return []; } } };
}
/** `before` and `after` the rename that gives the history its new file. `links` false: a disk without second names. */
function between(file, { before = () => {}, after = () => {}, links = true }, work) {
  const real = { rename: fs.renameSync, link: fs.linkSync };
  let once = true;
  fs.renameSync = (from, to) => {
    if (to !== file || !once) return real.rename(from, to);
    once = false;
    before(); real.rename(from, to); after();
  };
  if (!links) fs.linkSync = () => { throw Object.assign(new Error('ENOTSUP'), { code: 'ENOTSUP' }); };
  syncBuiltinESMExports();
  try { return work(); } finally { fs.renameSync = real.rename; fs.linkSync = real.link; syncBuiltinESMExports(); }
}
const texts = (id) => readChatTranscript(cfg, id).map((e) => e.text);

for (const links of [true, false]) {
  test(`written over after it was read, same size and time${links ? '' : ', on a disk without second names'}: refused, nothing changed`, () => {
    const h = history(); const fresh = OLD.replace('AAA', 'BBB');
    between(h.file, { links }, () => assert.throws(() => cutChatTranscript(cfg, h.id, 2, { check: () => put(h.file, fresh) }), { status: 409 }));
    assert.equal(readFileSync(h.file, 'utf8'), fresh);
    assert.equal(statSync(h.file).mtimeMs, TIME * 1000);
    assert.deepEqual([readRewound(cfg, h.id), h.left()], [[], []]);
    // and it can be cut once nobody is at it
    assert.equal(cutChatTranscript(cfg, h.id, 2).removed.length, 2);
    assert.deepEqual(texts(h.id), ['BBB', 'one']);
  });
}

test('written over in the last moment before the new file: the file is put back whole, and it is refused', () => {
  const h = history(); const fresh = OLD.replace('AAA', 'CCC') + line('user', 'more');
  between(h.file, { before: () => put(h.file, fresh) }, () => assert.throws(() => cutChatTranscript(cfg, h.id, 2), { status: 409 }));
  assert.equal(readFileSync(h.file, 'utf8'), fresh);
  assert.deepEqual([readRewound(cfg, h.id), h.left(), h.aside()], [[], [], []]);
});

test('the same, and something is in the new file already: the old one is kept whole, both messages are in the history', () => {
  const h = history(); const fresh = OLD.replace('AAA', 'DDD') + line('user', 'late');
  between(h.file, { before: () => put(h.file, fresh), after: () => appendFileSync(h.file, line('user', 'new')) },
    () => assert.throws(() => cutChatTranscript(cfg, h.id, 2), { status: 409 }));
  assert.deepEqual(texts(h.id), ['AAA', 'one', 'new', 'late']);
  assert.equal(h.aside().length, 1);
  assert.equal(readFileSync(join(leftDir(h.file), 'aside', h.aside()[0]), 'utf8'), fresh);
  assert.deepEqual(h.left(), []);
});

test('lines added in the last moment go into the new file, once, and the cut stands', () => {
  const h = history();
  between(h.file, { before: () => appendFileSync(h.file, line('user', 'late')) }, () => assert.equal(cutChatTranscript(cfg, h.id, 2).removed.length, 2));
  assert.deepEqual(texts(h.id), ['AAA', 'one', 'late']);
  assert.deepEqual([h.left(), h.aside()], [[], []]);
});

for (const renamed of [false, true]) {
  test(`ACVX ended ${renamed ? 'after' : 'before'} the new file was in place, and the old one was written over: nothing of it is lost`, () => {
    const h = history(); const fresh = OLD.replace('AAA', 'EEE') + line('user', 'late');
    const old = keepOld(h.file, Buffer.from(OLD));
    put(h.file, fresh);
    assert.equal(readFileSync(old, 'utf8'), fresh, 'one file, two names');
    if (renamed) { writeFileSync(`${h.file}.new`, line('user', 'AAA')); renameSync(`${h.file}.new`, h.file); }
    settle(h.file, { cutting: true });
    settle(h.file, { cutting: true });
    assert.deepEqual(texts(h.id), renamed ? ['AAA', 'late'] : ['EEE', 'one', 'two', 'end', 'late']);
    assert.equal(h.aside().length, renamed ? 1 : 0);
    if (renamed) assert.equal(readFileSync(join(leftDir(h.file), 'aside', h.aside()[0]), 'utf8'), fresh);
    assert.equal(existsSync(old), false);
  });
}
