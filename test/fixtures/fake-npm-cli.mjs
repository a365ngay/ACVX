/*
 * A stand-in for the npm command as cli-install.mjs runs it. `prefix -g` says FAKE_PREFIX. `install -g <package>` takes that
 * program away, works for FAKE_SLOW ms and puts FAKE_VERSION there, with its command FAKE_BIN. It writes down when it was at
 * work (FAKE_LOG), in the way fake-npm.mjs does, so that two at once are seen.
 * FAKE_SCRIPT: a script of the package does that work, through a shell, as npm runs them: on Windows npm itself ends with
 * the ACVX that started it, and such a script is what goes on.
 */
import { spawn } from 'node:child_process';
import { appendFileSync, chmodSync, existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [what, , pkg] = process.argv.slice(2);
const { FAKE_PREFIX: prefix, FAKE_LOG, FAKE_BIN: bin } = process.env;
const version = process.env.FAKE_VERSION ?? '1.0.0';
if (what === 'prefix') {
  console.log(prefix);
  process.exit(0);
}
if (process.env.FAKE_SCRIPT) {
  const line = [process.execPath, fileURLToPath(import.meta.url), ...process.argv.slice(2)].map((a) => `"${a}"`).join(' ');
  spawn(line, { shell: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, FAKE_SCRIPT: '' } }).on('close', (code) => process.exit(code));
} else work();

function work() {
const isWin = process.platform === 'win32';
const dir = join(prefix, ...(isWin ? [] : ['lib']), 'node_modules', ...pkg.split('/'));
const log = (step) => appendFileSync(FAKE_LOG, `${process.pid} ${step} ${version} ${Date.now()}\n`);
log('begin');
mkdirSync(dir, { recursive: true });
rmSync(join(dir, 'package.json'), { force: true });
writeFileSync(join(dir, 'cli.js'), 'process.exit(3);');
setTimeout(() => {
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: pkg, version }));
  writeFileSync(join(dir, 'cli.js'), `#!${process.execPath}\nconsole.log('${version}');\n`);
  const shim = isWin ? join(prefix, `${bin}.cmd`) : join(prefix, 'bin', bin);
  if (!existsSync(shim)) {
    if (isWin) writeFileSync(shim, `@"%dp0%\\node.exe" "%dp0%\\node_modules\\${pkg.replace('/', '\\')}\\cli.js" %*\n`);
    else { mkdirSync(join(prefix, 'bin'), { recursive: true }); chmodSync(join(dir, 'cli.js'), 0o755); symlinkSync(join(dir, 'cli.js'), shim); }
  }
  log('end');
}, Number(process.env.FAKE_SLOW ?? 15));
}
