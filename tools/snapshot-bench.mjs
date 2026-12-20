/*
 * What the folder snapshot before (and after) a turn costs, in throwaway folders. No agent, no account.
 *   node tools/snapshot-bench.mjs [--files 50,2000,10000] [--rounds 12] [--module path/to/checkpoint.mjs]
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const { snapshot, changes } = await import(arg('module') ? pathToFileURL(resolve(arg('module'))).href : new URL('../src/checkpoint.mjs', import.meta.url).href);
const rounds = Number(arg('rounds', 12));
const stats = (v) => { v.sort((a, b) => a - b); const at = (p) => Math.round(v[Math.max(0, Math.ceil(v.length * p) - 1)]); return { n: v.length, p50: at(0.5), p95: at(0.95) }; };
for (const files of String(arg('files', '50,2000,10000')).split(',').map(Number)) {
  const root = mkdtempSync(join(tmpdir(), 'acvx-snap-'));
  try {
    const cwd = join(root, 'p');
    for (let i = 0; i < files; i += 1) { if (i % 50 === 0) mkdirSync(join(cwd, `d${i / 50}`), { recursive: true }); writeFileSync(join(cwd, `d${Math.floor(i / 50)}`, `f${i}.js`), `export const x${i} = ${i};\n`.repeat(20)); }
    const cfg = { hub: join(root, 'hub') };
    const time = async (f) => { const t = performance.now(); const r = await f(); return [performance.now() - t, r]; };
    const [first, start] = await time(() => snapshot(cfg, cwd, 'x'));
    let last = start;
    const same = []; const edited = [];
    for (let i = 0; i < rounds; i += 1) {
      same.push((await time(() => snapshot(cfg, cwd, 'x')))[0]);
      writeFileSync(join(cwd, 'd0', 'f1.js'), `// ${i}\n`);
      const [ms, post] = await time(() => snapshot(cfg, cwd, 'x'));
      edited.push(ms);
      const diff = await changes(cfg, cwd, last, post);
      if (diff.length !== 1) throw new Error(`expected 1 changed file, got ${diff.length}`);
      last = post;
    }
    console.log(JSON.stringify({ files, firstMs: Math.round(first), unchangedMs: stats(same), oneEditedMs: stats(edited) }));
  } finally { rmSync(root, { recursive: true, force: true, maxRetries: 5 }); }
}
