// Install a platform's CLI with npm when it is missing, so adding an account can sign in at once.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { canAutoInstallProvider, provider } from './providers.mjs';
import { resolveBin } from './spawnx.mjs';
import { aloneIn } from './store-lock.mjs';

const isWin = process.platform === 'win32';
const WAIT_MS = 5 * 60_000; // for another ACVX that has npm at work in the same folder

function pathDirs(env) {
  return String(env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean);
}

/** npm as {command, prefix}: npm-cli.js run by node (npm.cmd cannot be spawned without a shell). */
export function findNpm(env = process.env) {
  // The desktop app runs its own node without npm, so also look next to every node on PATH.
  for (const dir of [dirname(process.execPath), ...pathDirs(env)]) {
    const cli = join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js');
    if (!existsSync(cli)) continue;
    const node = join(dir, isWin ? 'node.exe' : 'node');
    return { command: existsSync(node) ? node : process.execPath, prefix: [cli] };
  }
  if (!isWin) {
    try { return resolveBin('npm', env); } catch { /* none */ }
  }
  return null;
}

/** winget as {command, prefix}, or null (not Windows, or App Installer missing). */
export function findWinget(env = process.env) {
  if (!isWin) return null;
  try { return resolveBin('winget', env); } catch { return null; }
}

/** True when the platform names an installer acm can run on this machine right now. */
export function canAutoInstall(providerId, env = process.env) {
  if (!canAutoInstallProvider(providerId)) return false;
  const desc = provider(providerId);
  if (desc.npmPackage && findNpm(env)) return true;
  if (isWin) return Boolean(desc.wingetId && findWinget(env));
  if (!desc.installScript) return false;
  try { resolveBin('bash', env); resolveBin('curl', env); return true; } catch { return false; }
}

/**
 * Run an installer in this terminal (its output shows); resolves with the exit code.
 * It gets our stdin only when that is a terminal: in the desktop app it is a pipe we are reading, and on
 * Windows a child given such a pipe stops for ever before it runs its first line.
 * started(pid, running): it has begun; running() says whether it still is.
 */
export function runVisible({ command, prefix = [] }, args, env, started = () => {}) {
  return new Promise((ok, fail) => {
    const child = spawn(command, [...prefix, ...args], { env, stdio: [process.stdin.isTTY ? 'inherit' : 'ignore', 'inherit', 'inherit'], windowsHide: false });
    if (child.pid) started(child.pid, () => child.exitCode === null && child.signalCode === null);
    child.on('error', fail);
    child.on('exit', (c) => ok(c ?? 1));
  });
}

/** The command to run an installed CLI: its name when found (PATH or user install dirs), else null. */
function installedBin(desc, env) {
  try { resolveBin(desc.bin, env); return desc.bin; } catch { return null; }
}

/** Antigravity CLI and the like: winget on Windows, the vendor's install script elsewhere. */
async function installNative(desc, env, log) {
  let code;
  if (isWin) {
    const winget = findWinget(env);
    if (!winget) throw new Error(`Không có winget để cài ${desc.label}. Cài "App Installer" từ Microsoft Store, hoặc cài ${desc.label} theo hướng dẫn của hãng.`);
    const args = ['install', '--id', desc.wingetId, '-e', '--source', 'winget', '--scope', 'user', '--accept-source-agreements', '--accept-package-agreements', '--disable-interactivity'];
    log(`Đang cài ${desc.label}: winget ${args.join(' ')}`);
    code = await runVisible(winget, args, env);
    // winget answers "already installed" with a non-zero code; the CLI being there is what counts
    if (code !== 0 && installedBin(desc, env)) code = 0;
    // 0x8A15002B "no applicable upgrade": winget has the package on record but its files are gone
    if (code === 0x8A15002B) throw new Error(`winget ghi là đã cài ${desc.label} nhưng không thấy lệnh ${desc.bin}. Chạy: winget uninstall --id ${desc.wingetId} rồi thử lại.`);
  } else {
    log(`Đang cài ${desc.label}: curl -fsSL ${desc.installScript} | bash`);
    code = await runVisible(resolveBin('bash', env), ['-c', 'curl -fsSL "$1" | bash', 'acm-install', desc.installScript], env);
  }
  if (code !== 0) throw new Error(`Cài ${desc.label} không thành công (mã ${code})`);
  const bin = installedBin(desc, env);
  if (!bin) throw new Error(`Đã cài ${desc.label} nhưng chưa thấy lệnh ${desc.bin}. Mở lại ACVX rồi thử lại.`);
  return bin;
}

/** Where a global prefix puts its command shims. */
const binDir = (prefix) => (isWin ? prefix : join(prefix, 'bin'));

/** May files be made in this folder? Tried, not asked: Windows answers from the read-only mark alone. */
export function writable(dir) {
  const probe = join(dir, `.acm-write-${process.pid}`);
  try {
    writeFileSync(probe, '');
    rmSync(probe, { force: true });
    return true;
  } catch {
    return false;
  }
}

/** Where the locks of npm's folders lie: one place for the whole user, whatever data an ACVX runs on. */
export const npmLocks = () => join(homedir(), '.acm', 'npm');
/** The lock of one npm folder (its prefix), by whatever path it is reached: one ACVX at a time has npm at work there. */
export function npmLock(prefix) {
  let real = resolve(prefix);
  try { real = realpathSync.native(prefix); } catch { /* not there yet: by its name */ }
  return join(npmLocks(), `${createHash('sha1').update(process.platform === 'linux' ? real : real.toLowerCase()).digest('hex').slice(0, 16)}.lock`);
}

/** npm's global prefix, or a per-user one when that needs admin rights (e.g. C:\Program Files\nodejs). */
function installPrefix(npm, env) {
  const r = spawnSync(npm.command, [...npm.prefix, 'prefix', '-g'], { env, encoding: 'utf8', windowsHide: true });
  const global = r.status === 0 ? r.stdout.trim() : '';
  const globalModules = global && (isWin ? join(global, 'node_modules') : join(global, 'lib', 'node_modules'));
  if (global && existsSync(globalModules) && writable(globalModules)) return { prefix: global, custom: false };
  const user = isWin ? join(env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'npm') : join(homedir(), '.npm-global');
  return { prefix: user, custom: true };
}

/**
 * Install the platform's CLI in this terminal (npm's output shows), then return the command to run
 * it: its name when PATH finds it, else the full path of the installed shim. Throws on failure.
 */
export async function installCli(providerId, { env = process.env, log = console.log, npm = findNpm(env) } = {}) {
  const desc = provider(providerId);
  if (!desc.npmPackage) {
    if (!canAutoInstallProvider(providerId)) throw new Error(`${desc.label} không cài tự động được`);
    return installNative(desc, env, log);
  }
  if (!npm && isWin && desc.wingetId) return installNative(desc, env, log);
  if (!npm) throw new Error(`Không tìm thấy npm để cài ${desc.label}. Cài Node.js (https://nodejs.org) rồi thử lại.`);
  const { prefix, custom } = installPrefix(npm, env);
  const args = ['install', '-g', desc.npmPackage, ...(custom ? ['--prefix', prefix] : [])];
  log(`Đang cài ${desc.label}: npm ${args.join(' ')}`);
  const text = `Một ACVX khác đang cài hoặc cập nhật trong ${prefix}. Chờ xong rồi thử lại.`;
  const { installing, leftOver } = await import('./cli-update.mjs'); // it needs this file itself
  const code = await aloneIn(npmLock(prefix), async () => {
    // an ACVX that ended in the middle of an update or an install lets go of the lock, and its npm may work on
    if (!await leftOver(prefix, env)) throw new Error(text);
    // the same note as an update writes: if this ACVX ends now, the next one waits for this npm
    const note = installing(providerId, prefix);
    try { return await runVisible(npm, args, env, note.started); } finally { note.over(); }
  }, { wait: WAIT_MS, text });
  if (code !== 0) throw new Error(`Cài ${desc.label} không thành công (npm mã ${code})`);
  try {
    resolveBin(desc.bin, env);
    return desc.bin;
  } catch { /* not on this PATH: use the installed shim directly */ }
  const shim = join(binDir(prefix), isWin ? `${desc.bin}.cmd` : desc.bin);
  if (!existsSync(shim)) throw new Error(`Đã cài ${desc.npmPackage} nhưng không thấy lệnh ${desc.bin} trong ${binDir(prefix)}`);
  resolveBin(shim, env); // a shim acm cannot run is a failure now, not at the first chat
  return shim;
}

const pendingInstalls = new WeakMap();

// Accounts sharing a runtime (including Claude API backends) share one installation.
export async function ensureCli(id, bin, { env = process.env, log, install = installCli } = {}) {
  const desc = provider(id);
  try {
    resolveBin(bin, env);
    return bin;
  } catch {
    if (bin !== desc.bin) throw new Error(`Không tìm thấy lệnh đã cấu hình cho ${desc.label}: ${bin}`);
  }
  let pending = pendingInstalls.get(env);
  if (!pending) {
    pending = new Map();
    pendingInstalls.set(env, pending);
  }
  if (!pending.has(id)) {
    pending.set(id, install(id, { env, log }).finally(() => pending.delete(id)));
  }
  return pending.get(id);
}
