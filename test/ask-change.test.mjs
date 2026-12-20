/* What the permission card shows of an edit Claude asks for. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { askedChange, oneHunk } from '../src/ask-change.mjs';

import { makeSandbox } from './helpers.mjs';

const cwd = mkdtempSync(join(makeSandbox().root, 'project-'));
const file = (name, text) => { writeFileSync(join(cwd, name), text); return name; };

test('an edit is shown with its place in the file, and the file is left alone', () => {
  const text = `${Array.from({ length: 20 }, (_, i) => `dòng ${i + 1}`).join('\r\n')}\r\n`;
  file('a.txt', text);
  const [f] = askedChange('Edit', { file_path: join(cwd, 'a.txt'), old_string: 'dòng 10\n', new_string: 'mới $& 10\nthêm\n' }, cwd);
  assert.deepEqual([f.kind, f.add, f.del], ['update', 2, 1]);
  assert.equal(f.diff, '@@ -7,7 +7,8 @@\n dòng 7\n dòng 8\n dòng 9\n-dòng 10\n+mới $& 10\n+thêm\n dòng 11\n dòng 12\n dòng 13');
  assert.equal(readFileSync(join(cwd, 'a.txt'), 'utf8'), text);
});

test('every place, several edits, a new file, a file written over', () => {
  file('b.txt', 'x\ny\nx\n');
  assert.deepEqual(((f) => [f.add, f.del])(askedChange('Edit', { file_path: 'b.txt', old_string: 'x', new_string: 'z', replace_all: true }, cwd)[0]), [3, 3]);
  assert.equal(askedChange('MultiEdit', { file_path: 'b.txt', edits: [{ old_string: 'y', new_string: 'y1' }, { old_string: 'y1', new_string: 'y2' }] }, cwd)[0].diff, '@@ -1,3 +1,3 @@\n x\n-y\n+y2\n x');
  assert.deepEqual(askedChange('Write', { file_path: 'new.txt', content: 'một\nhai\n' }, cwd)[0], { path: 'new.txt', kind: 'add', add: 2, del: 0, diff: '@@ -0,0 +1,2 @@\n+một\n+hai' });
  assert.deepEqual(((f) => [f.kind, f.add, f.del])(askedChange('Write', { file_path: 'b.txt', content: 'x\ny\nw\n' }, cwd)[0]), ['update', 1, 1]);
  assert.equal(oneHunk('a\n', ''), '@@ -1,1 +0,0 @@\n-a');
});

test('what cannot be shown for sure is not made up', () => {
  file('c.bin', 'a\0b');
  for (const [tool, input] of [['Bash', { command: 'x' }], ['Edit', { file_path: 'b.txt', old_string: 'not there', new_string: 'z' }], ['Edit', { file_path: 'gone.txt', old_string: 'x', new_string: 'z' }],
    ['Edit', { file_path: 'c.bin', old_string: 'a', new_string: 'z' }], ['Edit', { file_path: '.', old_string: 'a', new_string: 'z' }], ['Write', { file_path: 'b.txt' }], ['Edit', {}], ['Write', null]]) assert.equal(askedChange(tool, input, cwd), null, JSON.stringify(input));
});
