// The page's own scripts are only ever run in a browser: one missing bracket left a blank page, and no test saw it.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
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

test('what one script takes from another is imported: a missing name shows only when its button is pressed', () => {
  const dir = fileURLToPath(new URL('../src/web/public/', import.meta.url));
  const src = new Map(readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => [f, readFileSync(join(dir, f), 'utf8')]));
  const names = new Map(); // short everyday words (h, tr, messages) also stand in texts: only names no text has
  for (const [f, text] of src) for (const [, n] of text.matchAll(/^export (?:async )?(?:function\*?|const|let|class) (\w+)/gm)) if (/[a-z][A-Z]|_/.test(n)) names.set(n, f);
  assert.ok(names.size > 100, `${names.size}`);
  const bad = [];
  for (const [f, text] of src) {
    const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '').replace(/'(?:\\.|[^'\\\n])*'/g, "''");
    for (const [n, from] of names) {
      if (from === f || !new RegExp(`(?<![.\\w$])${n}(?![\\w$]|\\s*:)`).test(code)) continue;
      if (!new RegExp(`(?:import|export)[^;]*\\b${n}\\b[^;]*from|(?:const|let|function|class)\\s+${n}\\b|(?:const|let)\\s*[{\\[][^;=]*\\b${n}\\b|[(,{]\\s*${n}\\s*[,)}][^;\\n]*(?:=>|\\{)`).test(code)) bad.push(`${f}: ${n} (${from})`);
    }
  }
  assert.deepEqual(bad, []);
});
