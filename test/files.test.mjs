import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { describe, resolveInside } from '../src/web/files.mjs';

test('viewer only reads inside the project folder and never secrets', () => {
  const base = mkdtempSync(join(tmpdir(), 'acm-files-'));
  const root = join(base, 'proj');
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'src', 'a.js'), 'x');
  writeFileSync(join(root, '.env'), 'SECRET=1');
  writeFileSync(join(base, 'outside.txt'), 'no');
  assert.equal(resolveInside(root, 'src/a.js').rel, 'src/a.js');
  assert.equal(resolveInside(root, join(root, 'src', 'a.js')).rel, 'src/a.js');
  assert.throws(() => resolveInside(root, '../outside.txt'), /ngoài thư mục/);
  assert.throws(() => resolveInside(root, join(base, 'outside.txt')), /ngoài thư mục/);
  assert.throws(() => resolveInside(root, '.env'), /bí mật/);
  const d = describe(root, '');
  assert.deepEqual(d.entries.map((e) => e.name), ['src']);
  assert.equal(describe(root, 'src/a.js').kind, 'text');
});

test('saving text files: inside the project, no secrets, no lost edits', async () => {
  const { saveText, describe } = await import('../src/web/files.mjs');
  const { mkdtempSync, writeFileSync, readFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const root = mkdtempSync(join(tmpdir(), 'acm-save-'));
  writeFileSync(join(root, 'a.md'), 'x');
  const d = describe(root, 'a.md');
  const r = saveText(root, 'a.md', 'y', { mtime: d.mtime });
  assert.equal(readFileSync(join(root, 'a.md'), 'utf8'), 'y');
  assert.throws(() => saveText(root, 'a.md', 'z', { mtime: d.mtime - 5000 }), /thay đổi/);
  assert.ok(r.mtime);
  saveText(root, 'CLAUDE.md', '# h', { create: true });
  assert.throws(() => saveText(root, 'CLAUDE.md', '# h', { create: true }), /đã có/);
  assert.throws(() => saveText(root, '.env', 'K=1', { create: true }));
  assert.throws(() => saveText(root, '../x.md', 'K=1', { create: true }));
});
