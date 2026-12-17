// Built-in phone access: runs ACVX Relay on this PC and a Cloudflare quick tunnel that gives it a public
// HTTPS address (*.trycloudflare.com). Only the relay port is exposed, never the ACVX UI. Both run as
// detached processes so they survive an ACVX restart; relay.json records them for desktop.mjs.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { acmHome } from '../src/paths.mjs';
import { findNpm } from '../src/cli-install.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const isWin = process.platform === 'win32';
const URL_RE = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/;
const sleep = ms => new Promise(ok => setTimeout(ok, ms));

export function relayDir(env = process.env) {
  return env.LOCALAPPDATA ? join(env.LOCALAPPDATA, 'ACVX', 'relay') : join(acmHome(env), 'relay');
}

function readConfig(dir) {
  try { return JSON.parse(readFileSync(join(dir, 'relay.json'), 'utf8').replace(/^﻿/, '')); }
  catch { return {}; }
}

function alive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

function kill(pid) {
  if (!alive(pid)) return;
  try { process.kill(pid); } catch { /* already gone */ }
}

function freePort(preferred) {
  return new Promise(ok => {
    const probe = createServer();
    probe.once('error', () => preferred ? freePort(0).then(ok) : ok(0));
    probe.listen(preferred, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => ok(port));
    });
  });
}

/** The cloudflared asset GitHub publishes for this machine. macOS ships as .tgz. */
function asset() {
  const arch = process.arch;
  if (isWin) return arch === 'ia32' ? 'cloudflared-windows-386.exe' : 'cloudflared-windows-amd64.exe';
  if (process.platform === 'linux') return { x64: 'cloudflared-linux-amd64', arm64: 'cloudflared-linux-arm64', arm: 'cloudflared-linux-arm' }[arch];
  if (process.platform === 'darwin') return arch === 'arm64' ? 'cloudflared-darwin-arm64.tgz' : 'cloudflared-darwin-amd64.tgz';
}

export function localTunnel({ env = process.env, download = fetch, timeoutMs = 90_000 } = {}) {
  const dir = relayDir(env);
  let pending = null, error = null, phase = '';

  function status() {
    const config = readConfig(dir);
    const running = typeof config.url === 'string' && URL_RE.test(config.url) && alive(config.relayPid) && alive(config.tunnelPid);
    return { running, starting: Boolean(pending), phase: pending ? phase : '', error: pending ? null : error,
      // relay.json from the older start.ps1 has no "enabled": treat a running one as on.
      origin: running ? config.url : undefined, enabled: config.enabled === true || (config.enabled === undefined && running) };
  }

  async function ensureDeps() {
    if (existsSync(join(HERE, 'node_modules', 'ws', 'package.json')) && existsSync(join(HERE, 'node_modules', 'qrcode-generator', 'package.json'))) return;
    phase = 'deps';
    const npm = findNpm(env);
    if (!npm) throw Error('Không tìm thấy npm để cài thư viện cho điện thoại. Cài Node.js rồi thử lại.');
    const run = spawnSync(npm.command, [...npm.prefix, 'ci', '--ignore-scripts', '--no-audit', '--no-fund', '--omit=dev'],
      { cwd: HERE, env, windowsHide: true, encoding: 'utf8', timeout: 300_000 });
    if (run.status !== 0) throw Error('Cài thư viện cho điện thoại thất bại: ' + String(run.stderr || run.error?.message || '').trim().split('\n').slice(-2).join(' '));
  }

  async function ensureCloudflared() {
    const exe = join(dir, isWin ? 'cloudflared.exe' : 'cloudflared');
    if (existsSync(exe)) return exe;
    const name = asset();
    if (!name) throw Error('Máy này chưa hỗ trợ tự tải cloudflared.');
    phase = 'download';
    const res = await download('https://github.com/cloudflare/cloudflared/releases/latest/download/' + name, { redirect: 'follow' });
    if (!res.ok) throw Error('Tải cloudflared thất bại (HTTP ' + res.status + ').');
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length < 5_000_000) throw Error('Tệp cloudflared tải về không hợp lệ.');
    const tmp = exe + '.download';
    if (name.endsWith('.tgz')) {
      writeFileSync(tmp + '.tgz', data);
      const out = spawnSync('tar', ['-xzf', tmp + '.tgz', '-C', dir, 'cloudflared'], { encoding: 'utf8' });
      rmSync(tmp + '.tgz', { force: true });
      if (out.status !== 0 || !existsSync(exe)) throw Error('Giải nén cloudflared thất bại.');
    } else {
      writeFileSync(tmp, data);
      renameSync(tmp, exe);
    }
    if (!isWin) chmodSync(exe, 0o755);
    return exe;
  }

  function ensureToken() {
    const file = join(dir, 'relay-token.txt');
    try {
      const token = readFileSync(file, 'utf8').trim();
      if (/^[\w-]{32,128}$/.test(token)) return token;
    } catch { /* create below */ }
    const token = randomBytes(32).toString('base64url');
    writeFileSync(file, token, { mode: 0o600 });
    return token;
  }

  function write(config) {
    writeFileSync(join(dir, 'relay.json'), JSON.stringify(config, null, 2));
  }

  async function launch() {
    mkdirSync(dir, { recursive: true });
    await ensureDeps();
    const exe = await ensureCloudflared();
    const token = ensureToken();
    stopProcesses();
    phase = 'tunnel';
    const port = await freePort(8787);
    const tunnelLog = join(dir, 'tunnel.log');
    rmSync(tunnelLog, { force: true });
    const tunnel = spawn(exe, ['tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:' + port, '--logfile', tunnelLog],
      { detached: true, stdio: 'ignore', windowsHide: true });
    tunnel.unref();
    let url, exited = false;
    tunnel.once('exit', () => { exited = true; });
    for (const end = Date.now() + timeoutMs; !url && !exited && Date.now() < end;) {
      await sleep(500);
      try { url = URL_RE.exec(readFileSync(tunnelLog, 'utf8'))?.[0]; } catch { /* not yet written */ }
    }
    if (!url) {
      kill(tunnel.pid);
      throw Error('Cloudflare không cấp địa chỉ. Kiểm tra mạng rồi thử lại (chi tiết trong tunnel.log).');
    }
    phase = 'relay';
    const out = openSync(join(dir, 'relay.log'), 'w'), err = openSync(join(dir, 'relay.err.log'), 'w');
    const relay = spawn(process.execPath, [join(HERE, 'relay.mjs')], {
      cwd: HERE, detached: true, stdio: ['ignore', out, err], windowsHide: true,
      env: { ...env, PORT: String(port), ACVX_ORIGIN: url, ACVX_RELAY_TOKEN: token },
    });
    relay.unref();
    closeSync(out); closeSync(err);
    let ready = false;
    for (let i = 0; i < 40 && !ready && alive(relay.pid); i++) {
      await sleep(250);
      ready = await fetch('http://127.0.0.1:' + port + '/', { signal: AbortSignal.timeout(2000) }).then(r => r.ok, () => false);
    }
    if (!ready) {
      kill(relay.pid); kill(tunnel.pid);
      let detail = '';
      try { detail = readFileSync(join(dir, 'relay.err.log'), 'utf8').trim().split('\n').slice(-1)[0]; } catch { /* none */ }
      throw Error('Relay không khởi động được.' + (detail ? ' ' + detail : ''));
    }
    write({ enabled: true, url, port, relayPid: relay.pid, tunnelPid: tunnel.pid, startedAt: new Date().toISOString() });
  }

  function start() {
    if (status().running) return Promise.resolve(status());
    pending ??= launch().then(() => { error = null; }, e => { error = e.message; })
      .finally(() => { pending = null; phase = ''; });
    return pending.then(status);
  }

  function stopProcesses() {
    const config = readConfig(dir);
    kill(config.relayPid);
    kill(config.tunnelPid);
  }

  function stop() {
    stopProcesses();
    try { mkdirSync(dir, { recursive: true }); write({ enabled: false }); } catch { /* nothing to record */ }
    error = null;
    return status();
  }

  /** At ACVX start: bring access back after a reboot when the user left it on. */
  function autostart() {
    const config = readConfig(dir);
    if (config.enabled === true && !status().running) start().catch(() => {});
  }

  return { status, start, stop, autostart, dir };
}
