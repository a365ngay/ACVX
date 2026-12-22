import { spawn } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { delimiter, dirname, extname, join } from 'node:path';

import { signalTree, stopTree } from './proc-tree.mjs';

const cache = new Map();

/** Look the commands up again: one of them was just replaced. */
export const forgetBins = () => cache.clear();

function pathDirs(env) {
  const raw = env.PATH ?? env.Path ?? '';
  const dirs = raw.split(delimiter).filter(Boolean);
  // Where per-user installers put commands. A CLI acm (or the user) installed after this process
  // started is on the new PATH only, so look there too, after the real PATH.
  if (process.platform === 'win32') {
    const local = env.LOCALAPPDATA ?? process.env.LOCALAPPDATA;
    const roaming = env.APPDATA ?? process.env.APPDATA;
    if (local) dirs.push(join(local, 'Microsoft', 'WinGet', 'Links'), join(local, 'agy', 'bin'));
    if (roaming) dirs.push(join(roaming, 'npm'));
    const programFiles = env.ProgramFiles ?? env.PROGRAMFILES ?? process.env.ProgramFiles;
    if (programFiles) dirs.push(join(programFiles, 'WinGet', 'Links')); // winget --scope machine
  } else {
    const home = env.HOME ?? process.env.HOME;
    if (home) dirs.push(join(home, '.local', 'bin'), join(home, '.npm-global', 'bin'));
  }
  return dirs;
}

/**
 * npm on Windows installs `.cmd` shims. Node refuses to spawn .cmd without a shell, and a shell
 * mangles prompts with quotes or newlines, so read the shim and run its real target directly.
 */
export function parseCmdShim(shimPath) {
  const text = readFileSync(shimPath, 'utf8');
  const dir = dirname(shimPath);
  const matches = [...text.matchAll(/"%dp0%\\([^"]+?\.(?:js|cjs|mjs|exe))"/gi)];
  if (matches.length === 0) return null;
  const target = join(dir, matches.at(-1)[1]);
  if (!existsSync(target)) return null;
  if (extname(target).toLowerCase() === '.exe') return { command: target, prefix: [] };
  const localNode = join(dir, 'node.exe');
  return { command: existsSync(localNode) ? localNode : process.execPath, prefix: [target] };
}

/**
 * Windows app execution aliases (WindowsApps/winget.exe, WinGet/Links/agy.exe) are reparse points
 * that stat cannot follow, so existsSync calls them missing; they still start like any .exe.
 */
function isExecAlias(file) {
  try { return lstatSync(file).isSymbolicLink(); } catch { return false; }
}

/**
 * winget keeps each portable package under WinGetPackages<id>_<source> and only links it from
 * WinGetLinks. That link can be missing (machine-scope install, an elevated install for another
 * user, or a CLI's self-update that renamed the link and failed), while winget still reports the
 * package as installed: find the exe in the package folder itself.
 */
function wingetPackageExe(name, env) {
  const roots = [env.LOCALAPPDATA ?? process.env.LOCALAPPDATA, env.ProgramFiles ?? env.PROGRAMFILES ?? process.env.ProgramFiles]
    .filter(Boolean).map((base, i) => (i === 0 ? join(base, 'Microsoft', 'WinGet', 'Packages') : join(base, 'WinGet', 'Packages')));
  for (const root of roots) {
    let entries;
    try { entries = readdirSync(root, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const exe = join(root, e.name, `${name}.exe`);
      if (existsSync(exe)) return exe;
    }
  }
  return null;
}

/** Name acm uses for the agent CLI inside the ZCode app (it has no command of its own on PATH). */
export const ZCODE_BIN = 'zcode';

/**
 * ZCode (Z.ai's desktop app) carries its agent CLI as resources/glm/zcode.cjs, run by the app's own
 * Electron binary in Node mode (ELECTRON_RUN_AS_NODE=1, set by profileEnv). Returns
 * { command, prefix, resources } or null when ZCode is not installed. ACM_ZCODE_APP names the
 * app's executable (or its folder) when it lives elsewhere.
 */
export function findZcodeApp(env = process.env) {
  const dirs = [];
  if (env.ACM_ZCODE_APP) dirs.push(/\.exe$|[\\/]ZCode$/i.test(env.ACM_ZCODE_APP) ? dirname(env.ACM_ZCODE_APP) : env.ACM_ZCODE_APP);
  if (process.platform === 'win32') {
    const programFiles = env.ProgramFiles ?? env.PROGRAMFILES ?? process.env.ProgramFiles;
    const local = env.LOCALAPPDATA ?? process.env.LOCALAPPDATA;
    if (programFiles) dirs.push(join(programFiles, 'ZCode'));
    if (local) dirs.push(join(local, 'Programs', 'ZCode'));
  } else if (process.platform === 'darwin') {
    dirs.push('/Applications/ZCode.app/Contents/MacOS');
  } else {
    dirs.push('/opt/ZCode', '/usr/lib/zcode');
  }
  for (const dir of dirs) {
    const exe = join(dir, process.platform === 'win32' ? 'ZCode.exe' : 'ZCode');
    // macOS keeps resources beside MacOS; Windows and Linux in the app folder
    const resources = process.platform === 'darwin' ? join(dir, '..', 'Resources') : join(dir, 'resources');
    const script = join(resources, 'glm', 'zcode.cjs');
    if (existsSync(exe) && existsSync(script)) return { command: exe, prefix: [script], resources };
  }
  return null;
}

/** Resolve a CLI name (or explicit path) to {command, prefix} runnable with shell:false. */
export function resolveBin(nameOrPath, env = process.env) {
  const key = `${nameOrPath}|${env.PATH ?? env.Path ?? ''}|${nameOrPath === ZCODE_BIN ? env.ACM_ZCODE_APP ?? '' : ''}`;
  if (cache.has(key)) return cache.get(key);
  let found = null;
  if (nameOrPath === ZCODE_BIN) {
    const app = findZcodeApp(env);
    if (!app) throw new Error('Không tìm thấy ứng dụng ZCode. Cài ZCode từ z.ai, hoặc đặt ACM_ZCODE_APP là đường dẫn tới ZCode.exe');
    found = { command: app.command, prefix: app.prefix };
  } else if (/[\\/]/.test(nameOrPath)) {
    found = nameOrPath.toLowerCase().endsWith('.cmd') ? parseCmdShim(nameOrPath) : { command: nameOrPath, prefix: [] };
  } else if (process.platform === 'win32') {
    for (const dir of pathDirs(env)) {
      const exe = join(dir, `${nameOrPath}.exe`);
      if (existsSync(exe) || isExecAlias(exe)) { found = { command: exe, prefix: [] }; break; }
      const cmd = join(dir, `${nameOrPath}.cmd`);
      if (existsSync(cmd)) { found = parseCmdShim(cmd); if (found) break; }
    }
    if (!found) {
      const exe = wingetPackageExe(nameOrPath, env);
      if (exe) found = { command: exe, prefix: [] };
    }
  } else {
    for (const dir of pathDirs(env)) {
      const p = join(dir, nameOrPath);
      if (existsSync(p)) { found = { command: p, prefix: [] }; break; }
    }
  }
  if (!found) throw new Error(`Không tìm thấy lệnh "${nameOrPath}" trong PATH. Cài nó, hoặc đặt providers.<tên>.bin trong acm.json`);
  cache.set(key, found);
  return found;
}

/** Spawn with inherited terminal (interactive login, plain run). Resolves with the exit code. */
export function runInteractive(bin, args, { env, cwd } = {}) {
  const { command, prefix } = resolveBin(bin, env);
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, [...prefix, ...args], { env, cwd, stdio: 'inherit', windowsHide: false });
    child.on('error', reject);
    child.on('exit', (code) => resolvePromise(code ?? 1));
  });
}

/**
 * Spawn headless: prompt on stdin, JSON lines from stdout handed to onLine, stderr collected.
 * Returns {child, done} where done resolves to {code, stderr}.
 */
export function runJsonLines(bin, args, { env, cwd, stdin, keepStdin = false, onLine } = {}) {
  const { command, prefix } = resolveBin(bin, env);
  const child = spawn(command, [...prefix, ...args], { env, cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let buffer = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let nl;
    while ((nl = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      let event = null;
      try { event = JSON.parse(line); } catch { event = { type: '_text', text: line }; }
      onLine?.(event);
    }
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
    if (stderr.length > 200_000) stderr = stderr.slice(-100_000);
  });
  const done = new Promise((resolvePromise) => {
    child.on('error', (error) => resolvePromise({ code: -1, stderr: `${stderr}\n${error.message}` }));
    // Descendants can keep inherited pipes open after the CLI has exited.
    // Allow buffered output to drain, but never wait for those descendants.
    let drainTimer;
    const finish = (code) => {
      clearTimeout(drainTimer);
      child.off('close', finish);
      const rest = buffer.trim();
      if (rest) {
        try { onLine?.(JSON.parse(rest)); } catch { onLine?.({ type: '_text', text: rest }); }
      }
      // stopped: the turn is over when what the CLI had started is gone too, not while it still writes files
      const stopped = stops.get(child);
      if (stopped) stopped.then(() => resolvePromise({ code: code ?? 1, stderr }));
      else resolvePromise({ code: code ?? 1, stderr });
    };
    child.once('close', finish);
    child.once('exit', (code) => {
      drainTimer = setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
        finish(code);
      }, 1000);
    });
  });
  if (stdin !== undefined) {
    child.stdin.on('error', () => {});
    if (keepStdin) child.stdin.write(stdin); // the caller writes more and ends it
    else child.stdin.end(stdin);
  }
  return { child, done };
}

const stops = new WeakMap(); // child -> promise: its whole tree is gone

/**
 * Stop a CLI and everything it started, and close its input.
 * On Windows taskkill goes by number and needs some 300 ms to start: a CLI whose input ended first is gone by
 * then, what it had started is no longer found, and the number may already belong to the next turn's process.
 * So the input stays open until taskkill is done; callers do not end it before.
 */
export function killTree(child) {
  const endInput = () => { try { child?.stdin?.end(); } catch { /* gone */ } };
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) { endInput(); return; }
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).once('exit', endInput).once('error', endInput);
  } else {
    endInput();
    stops.set(child, stopTree(child.pid));
  }
}

/** The same while this program is exiting: nothing can be waited for. */
export function killTreeOnExit(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  try { if (process.platform === 'win32') child.kill(); else signalTree(child.pid); } catch { /* gone */ }
}
