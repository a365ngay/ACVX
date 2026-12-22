// The page's own scripts are only ever run in a browser: one missing bracket left a blank page, and no test saw it.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('every script of the page and of the phone page can be read by the browser', async () => {
  const files = ['../src/web/public/', '../remote/public/'].flatMap((d) => { const dir = fileURLToPath(new URL(d, import.meta.url)); return readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => join(dir, f)); });
  assert.ok(files.length > 30);
  const bad = [];
  const next = async () => {
    for (let f = files.pop(); f; f = files.pop()) await new Promise((r) => execFile(process.execPath, ['--check', f], (e, _, err) => { if (e) bad.push(err.split('\n').slice(0, 5).join('\n')); r(); }));
  };
  await Promise.all([next(), next(), next(), next()]);
  assert.deepEqual(bad, []);
});
