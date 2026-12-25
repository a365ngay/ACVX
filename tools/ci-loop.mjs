/*
 * Runs one test file again and again, in new processes, and says how often it failed.
 *   node tools/ci-loop.mjs <times> <side by side> <file> [name pattern]
 * A failure does not end it: how often is the answer.
 */
import { spawn, spawnSync } from 'node:child_process';

const [times, side, file, pattern] = process.argv.slice(2);
const args = ['tools/test-run.mjs', '--test-reporter=spec', ...(pattern ? [`--test-name-pattern=${pattern}`] : []), file];
const tell = (kind, title, text) => console.log(`::${kind} title=${title}::${text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')}`);
let started = 0;
let failed = 0;
let least = Infinity; // tests that passed in a round: a pattern that fits nothing is not a success
const run = () => new Promise((ok) => {
  let out = '';
  const p = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { out += d; });
  const limit = setTimeout(() => { out += '\n(ended after 150 s)\n'; if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(p.pid), '/t', '/f']); else p.kill('SIGKILL'); }, 150_000);
  p.on('close', (code) => { clearTimeout(limit); ok({ code, out, pass: Number(/^\S+ pass (\d+)/m.exec(out)?.[1] ?? 0) }); });
});
const from = Date.now();
await Promise.all(Array.from({ length: Number(side) }, async () => {
  while (started < Number(times)) {
    const no = started += 1;
    const { code, out, pass } = await run();
    least = Math.min(least, pass);
    const zz = out.split('\n').filter((l) => l.includes('ZZ ')).slice(0, 3).join('\n');
    if (zz) tell('notice', `Round ${no}`, zz.slice(0, 3000));
    if (!code && pass) continue;
    failed += 1;
    console.log(`\n---- round ${no}, exit ${code}\n${out}`);
    if (failed <= 5) tell('error', `Round ${no} failed`, out.slice(Math.max(0, out.indexOf('failing tests:'))).slice(0, 3000));
  }
}));
tell(failed ? 'error' : 'notice', 'Loop', `${file} ${pattern ?? ''}: ${started} rounds, ${failed} failed, at least ${least} tests passed in each, ${Math.round((Date.now() - from) / 1000)} s`);
process.exitCode = failed ? 1 : 0;
