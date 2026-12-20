import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const dir = new URL('../src/web/public/', import.meta.url);

test("the page asks with its own boxes: the browser's do nothing in the window on macOS", () => {
  const found = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.js') && x !== 'catalog.js')) {
    const code = readFileSync(new URL(f, dir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
    for (const m of code.matchAll(/(?<![.\w])(?:window\.)?(?:confirm|prompt|alert)\(/g)) found.push(`${f}: ${m[0]}`);
  }
  assert.deepEqual(found, []);
});
