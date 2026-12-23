/*
 * A stand-in for `npm install -g`: takes the program away, works for a while, puts the new one there. It writes down when
 * it was at work, so that two at once are seen. argv: folder of the package, version, { slow, hang, fail, says, broken }.
 * script: a script of the package does it, through a shell, as npm runs them: it goes on when npm is ended.
 */
import { spawn } from 'node:child_process';
import { appendFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv[2] ? process.argv.slice(2) : JSON.parse(process.env.SCRIPT_ARGS);
const [dir, version, how] = [args[0], args[1], JSON.parse(args[2] ?? '{}')];
const log = (what) => appendFileSync(join(dir, '..', 'npm.log'), `${process.pid} ${what} ${version} ${Date.now()}\n`);
function work() {
  log('begin');
  rmSync(join(dir, 'package.json'), { force: true });
  writeFileSync(join(dir, 'cli.js'), 'process.exit(3);');
  setTimeout(() => {
    if (how.fail) process.exit(1);
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@anthropic-ai/claude-code', version }));
    writeFileSync(join(dir, 'cli.js'), `#!${process.execPath}\n${how.broken ? 'process.exit(3);' : `console.log('${how.says ?? version} (Claude Code)');`}\n`);
    log('end');
  }, how.hang ? 120_000 : how.slow ?? 15);
}
if (how.script) {
  const env = { ...process.env, SCRIPT_ARGS: JSON.stringify([dir, version, JSON.stringify({ ...how, script: false })]) };
  spawn(`"${process.execPath}" "${fileURLToPath(import.meta.url)}"`, { shell: true, stdio: 'ignore', windowsHide: true, env }).on('close', (code) => process.exit(code));
} else work();
