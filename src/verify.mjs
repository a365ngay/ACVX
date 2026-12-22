/*
 * Whether what a turn changed was checked, from commands that ran and how they ended; never from what
 * an agent says about them. Two sources: the tests and builds the agent ran itself (team-evidence.mjs
 * follows them), and the project's own check command, which you set and ACVX runs.
 *
 * A result belongs to the content it looked at: a snapshot of the folder (checkpoint.mjs). Once a file
 * is different, it no longer counts. Out of time, stopped, or no test that ran is not a pass.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { killTree, killTreeOnExit } from './spawnx.mjs';
import { checkScope } from './team-evidence.mjs';
import { testCounts } from './test-counts.mjs';
import { plainText } from './tool-output.mjs';

export const CHECK_MINUTES = 15;
export const CHECK_MINUTES_MAX = 120;
const TAIL = 24_000; // of the output, in memory: never kept with the chat

export { judgeRun, standing, verdict } from './web/public/verdict.js';

/** What is wrong with a check command, or null. Its exit code must be the check's own. */
export function commandProblem(command) {
  const s = typeof command === 'string' ? command.trim() : '';
  if (!s) return 'Chưa nhập lệnh kiểm tra';
  if (s.length > 500) return 'Lệnh kiểm tra quá dài';
  if (/[\r\n]/.test(s)) return 'Lệnh kiểm tra phải nằm trên một dòng';
  if (/\||;|(^|[^&>])&($|[^&\d])/.test(s)) return 'Không dùng "|", ";" hay "&" đơn trong lệnh kiểm tra: mã thoát sẽ là của lệnh khác. Nối bằng "&&".';
  return null;
}

/** Check commands the project itself defines, for you to choose from. Nothing is run. */
export function suggestChecks(cwd) {
  const has = (f) => existsSync(join(cwd, f));
  const read = (f) => { try { return readFileSync(join(cwd, f), 'utf8').slice(0, 400_000); } catch { return ''; } };
  const out = [];
  try {
    const scripts = JSON.parse(read('package.json') || '{}').scripts ?? {};
    const pm = has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : has('bun.lockb') || has('bun.lock') ? 'bun run' : 'npm';
    if (scripts.test && !/no test specified/.test(scripts.test)) out.push(pm === 'bun run' ? 'bun run test' : `${pm} test`);
    for (const k of ['typecheck', 'lint', 'build']) if (scripts[k]) out.push(`${pm === 'npm' ? 'npm run' : pm} ${k}`);
  } catch { /* not readable as JSON */ }
  if (has('pytest.ini') || has('conftest.py') || has('tests/conftest.py') || /\[tool\.pytest/.test(read('pyproject.toml'))) out.push('python -m pytest');
  if (has('go.mod')) out.push('go test ./...');
  if (has('Cargo.toml')) out.push('cargo test');
  if (has('pubspec.yaml')) out.push('flutter test');
  if (has('mvnw') || has('pom.xml')) out.push(has('mvnw') ? (process.platform === 'win32' ? 'mvnw.cmd test' : './mvnw test') : 'mvn test');
  if (has('gradlew')) out.push(process.platform === 'win32' ? 'gradlew.bat test' : './gradlew test');
  return [...new Set(out)].slice(0, 8);
}

const alive = new Set();
process.once('exit', () => { for (const child of alive) killTreeOnExit(child); });

/**
 * Runs the check command in the project folder, in the system's shell, and everything it starts is
 * ended with it. Resolves to { by, kind, wide, command, exit, end?, at, ms, counts?, output }.
 */
export function runCheck({ command, cwd, env = process.env, minutes = CHECK_MINUTES, signal, onOutput }) {
  const at = Date.now();
  const scope = checkScope(command);
  const base = { by: 'acvx', kind: scope?.kind ?? null, wide: scope ? scope.wide : true, command, at: new Date(at).toISOString() };
  return new Promise((done) => {
    let out = '';
    let end = null;
    let timer = null;
    let over = false;
    let child = null;
    const finish = (exit) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      alive.delete(child);
      const counts = base.kind === 'build' ? null : testCounts(out);
      done({ ...base, exit: end ? null : exit, ...(end ? { end } : {}), ms: Date.now() - at, ...(counts ? { counts } : {}), output: plainText(out) });
    };
    const quit = (why) => { end ??= why; killTree(child); setTimeout(() => finish(null), 5000).unref(); };
    const stop = () => quit('stopped');
    if (signal?.aborted) { end = 'stopped'; finish(null); return; }
    const win = process.platform === 'win32';
    child = spawn(win ? env.ComSpec || 'cmd.exe' : '/bin/sh', win ? ['/d', '/s', '/c', `"${command}"`] : ['-c', command], {
      cwd, env: { ...env, CI: env.CI ?? '1', FORCE_COLOR: '0' }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, windowsVerbatimArguments: win,
    });
    alive.add(child);
    timer = setTimeout(() => quit('timeout'), Math.min(Math.max(Number(minutes) || CHECK_MINUTES, 0.001), CHECK_MINUTES_MAX) * 60_000);
    signal?.addEventListener('abort', stop, { once: true });
    child.stdin.on('error', () => {});
    child.stdin.end(); // nobody is there to answer a question
    for (const s of [child.stdout, child.stderr]) {
      s.setEncoding('utf8');
      s.on('data', (d) => { out = (out + d).slice(-4 * TAIL); onOutput?.(d); });
    }
    child.once('error', () => { end ??= 'start'; finish(null); });
    child.once('exit', (code) => {
      // something it left running may keep the pipes open: its last words get a second
      const t = setTimeout(() => finish(code), 1000);
      child.once('close', () => { clearTimeout(t); finish(code); });
    });
  });
}
