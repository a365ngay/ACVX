// The READMEs name the current version: a release does not go out with the one before in them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const root = join(import.meta.dirname, '..');
const read = (name) => readFileSync(join(root, name), 'utf8');

test('both READMEs name the version of this release', () => {
  const { version } = JSON.parse(read('package.json'));
  for (const name of ['README.md', 'README.vi.md']) {
    assert.deepEqual([...read(name).matchAll(/ACVX\/releases\/tag\/v([\d.]+)/g)].map((m) => m[1]), [version], name);
    assert.ok(read(name).includes(`[v${version}](`), name);
  }
});
