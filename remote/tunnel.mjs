// Built-in phone access: runs ACVX Relay on this PC and a Cloudflare quick tunnel that gives it a public
// HTTPS address (*.trycloudflare.com). Only the relay port is exposed, never the ACVX UI. Both run as
// detached processes so they survive an ACVX restart; relay.json records them for desktop.mjs.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { acmHome } from '../src/paths.mjs';
import { findNpm } from '../src/cli-install.mjs';
import { hasArg, identify, runsFile } from '../src/proc-tree.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const isWin = process.platform === 'win32';
const URL_RE = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/;
const QUICK_RE = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/;
const ORIGIN_RE = /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
// Named tunnels route a fixed hostname to a fixed local port, configured once in Cloudflare.
export const DOMAIN_PORT = 8787;
const sleep = ms => new Promise(ok => setTimeout(ok, ms));

export function relayDir(env = process.env) {
  return env.LOCALAPPDATA ? join(env.LOCALAPPDATA, 'ACVX', 'relay') : join(acmHome(env), 'relay');
}

function readConfig(dir) {
  try { return JSON.parse(readFileSync(join(dir, 'relay.json'), 'utf8').replace(/^﻿/, '')); }
  catch { return {}; }
}

/** A Cloudflare tunnel token is base64 JSON holding the account tag (a), tunnel id (t) and secret (s). */
export function validTunnelToken(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9+/=_-]{40,4096}$/.test(token)) return false;
  try {
    const j = JSON.parse(Buffer.from(token, 'base64').toString('utf8'));
    return typeof j.a === 'string' && typeof j.t === 'string' && typeof j.s === 'string';
  } catch { return false; }
}

/** The optional own-domain setup: { origin, port, token }, or undefined for the quick tunnel. */
export function readDomain(dir) {
  try {
    const d = JSON.parse(readFileSync(join(dir, 'domain.json'), 'utf8'));
    const token = readFileSync(join(dir, 'tunnel-token.txt'), 'utf8').trim();
    if (ORIGIN_RE.test(d.origin) && Number.isSafeInteger(d.port) && validTunnelToken(token)) return { origin: d.origin, port: d.port, token };
  } catch { /* not configured */ }
}

function usable(url, dir) {
  return typeof url === 'string' && (QUICK_RE.test(url) || url === readDomain(dir)?.origin);
}

/** The relay this PC runs (built-in or the older start.ps1): its public origin and key, or undefined. */
export function runningRelay(env = process.env) {
  const dir = relayDir(env);
  const config = readConfig(dir);
  if (!usable(config.url, dir) || !alive(config.relayPid) || !alive(config.tunnelPid)) return;
  try {
    const token = readFileSync(join(dir, 'relay-token.txt'), 'utf8').trim();
    if (/^[\w-]{32,128}$/.test(token)) return { origin: config.url, token };
  } catch { /* manual setup remains available */ }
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

const reachable = url => fetch(url + '/', { signal: AbortSignal.timeout(8000) }).then(r => r.ok, () => false);

/** The two programs start this long before their record is written, at most: waiting for an address, then for the relay. */
const STARTING_MS = 5 * 60_000;
const RELAY = join(HERE, 'relay.mjs');
const UNSURE = 'Không thể xác nhận tiến trình truy cập từ xa thuộc ACVX. Tiến trình được giữ nguyên để tránh đóng nhầm chương trình.';

/**
 * Is the process that has this number now the relay, or the tunnel, on record? true: proven; false: it is another
 * program, or none; null: that cannot be told. `p`: what the system says of it (identify), `rec`: what was written
 * down when it was started, `at`: when the record was written.
 * Proven means: the very process that was started (its number and the moment it began, as read then), and it runs
 * ACVX's program. A record of ACVX up to 2.0 has no such moment: then the program it runs counts, and only together
 * with having begun in the minutes before the record. Neither a number nor a time is enough by itself.
 */
export function onRecord(kind, p, rec, at, tunnelExe) {
  if (!p) return false;
  let runs = kind === 'tunnel' ? runsFile(p, tunnelExe) : hasArg(p, basename(rec?.script ?? '') === 'relay.mjs' ? rec.script : RELAY);
  // a relay.mjs somewhere else may be ACVX's from before it was moved: not known
  if (kind === 'relay' && runs === false && !rec?.id && (p.args ?? [p.line]).some((a) => /(^|[\\/])relay\.mjs(?=["\s]|$)/.test(a))) runs = null;
  if (rec?.id) return rec.id === p.id ? runs : false;
  return p.at >= at - STARTING_MS && p.at <= at + 1000 ? runs : false;
}

export function localTunnel({ env = process.env, download = fetch, timeoutMs = 90_000, probe = reachable, who = identify } = {}) {
  const dir = relayDir(env);
  const cloudflared = join(dir, isWin ? 'cloudflared.exe' : 'cloudflared');
  const mine = new Set(); // started by this ACVX and still running: no need to ask whose they are
  let pending = null, error = null, phase = '', warning = null, checking = null;

  function status() {
    const config = readConfig(dir);
    const running = usable(config.url, dir) && alive(config.relayPid) && alive(config.tunnelPid);
    const domain = readDomain(dir);
    return { running, starting: Boolean(pending), phase: pending ? phase : '', error: pending ? null : error,
      warning: running && checking === config.url ? warning : null,
      domain: domain ? { origin: domain.origin, port: domain.port } : null,
      // relay.json from the older start.ps1 has no "enabled": treat a running one as on.
      origin: running ? config.url : undefined, enabled: config.enabled === true || (config.enabled === undefined && running) };
  }

  /** After start: can this PC reach the public address? Warn instead of failing (DNS may lag). */
  async function verify(url, domain) {
    checking = url;
    warning = null;
    for (let i = 0; i < 6 && checking === url; i++) {
      if (await probe(url)) return;
      await sleep(5000);
    }
    if (checking !== url) return;
    warning = domain
      ? 'Chưa truy cập được ' + url + ' từ máy này. Kiểm tra Public Hostname trong Cloudflare trỏ tới http://127.0.0.1:' + domain.port + '.'
      : 'Chưa truy cập được ' + url + ' từ máy này. Cloudflare có thể chưa cấp xong tên miền tạm; chờ một lúc, bật lại, hoặc dùng tên miền riêng.';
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
    const exe = cloudflared;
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
    await stopProcesses();
    phase = 'tunnel';
    const domain = readDomain(dir);
    let port;
    if (domain) {
      // Cloudflare forwards the hostname to this exact port: it must be ours.
      for (let i = 0; i < 12 && port !== domain.port; i++) {
        port = await freePort(domain.port);
        if (port !== domain.port) await sleep(250);
      }
      if (port !== domain.port) throw Error('Cổng ' + domain.port + ' đang bận. Đóng chương trình đang dùng cổng này rồi thử lại.');
    } else port = await freePort(8787);
    const tunnelLog = join(dir, 'tunnel.log');
    rmSync(tunnelLog, { force: true });
    // The token goes through the environment, never the command line other processes can read.
    const tunnel = domain
      ? spawn(exe, ['tunnel', '--no-autoupdate', '--logfile', tunnelLog, 'run'],
        { detached: true, stdio: 'ignore', windowsHide: true, env: { ...env, TUNNEL_TOKEN: domain.token } })
      : spawn(exe, ['tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:' + port, '--logfile', tunnelLog],
        { detached: true, stdio: 'ignore', windowsHide: true });
    tunnel.unref();
    hold(tunnel);
    let url, exited = false, refused = false;
    tunnel.once('exit', () => { exited = true; });
    for (const end = Date.now() + timeoutMs; !url && !exited && !refused && Date.now() < end;) {
      await sleep(500);
      let log = '';
      try { log = readFileSync(tunnelLog, 'utf8'); } catch { /* not yet written */ }
      url = domain ? (/Registered tunnel connection/.test(log) ? domain.origin : undefined) : URL_RE.exec(log)?.[0];
      // cloudflared keeps retrying a token Cloudflare rejects: report it instead of waiting it out
      refused = Boolean(domain && !url && /Register tunnel error from server side|Unauthorized/.test(log));
    }
    if (!url) {
      kill(tunnel.pid);
      throw Error(refused ? 'Cloudflare từ chối tunnel token. Sao chép lại token của đúng tunnel rồi lưu lại.'
        : domain ? 'Tunnel với tên miền riêng không kết nối được. Kiểm tra tunnel token và mạng (chi tiết trong tunnel.log).'
        : 'Cloudflare không cấp địa chỉ. Kiểm tra mạng rồi thử lại (chi tiết trong tunnel.log).');
    }
    phase = 'relay';
    const out = openSync(join(dir, 'relay.log'), 'w'), err = openSync(join(dir, 'relay.err.log'), 'w');
    const relay = spawn(process.execPath, [join(HERE, 'relay.mjs')], {
      cwd: HERE, detached: true, stdio: ['ignore', out, err], windowsHide: true,
      env: { ...env, PORT: String(port), ACVX_ORIGIN: url, ACVX_RELAY_TOKEN: token },
    });
    relay.unref();
    hold(relay);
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
    // the moment each began, as the system has it: read while they are this ACVX's own, so that the numbers are surely theirs
    let seen = new Map();
    try { seen = await who([relay.pid, tunnel.pid]); } catch { /* then they are told as those of 2.0 are */ }
    const began = (child) => (mine.has(child.pid) ? seen.get(child.pid)?.id ?? null : null);
    write({ enabled: true, url, port, relayPid: relay.pid, tunnelPid: tunnel.pid, startedAt: new Date().toISOString(),
      relay: { id: began(relay), script: RELAY }, tunnel: { id: began(tunnel) } });
    void verify(url, domain);
  }

  function start(force = false) {
    if (!force && status().running) return Promise.resolve(status());
    pending ??= launch().then(() => { error = null; }, e => { error = e.message; })
      .finally(() => { pending = null; phase = ''; });
    return pending.then(status);
  }

  function hold(child) {
    if (child.pid) mine.add(child.pid);
    child.once('exit', () => mine.delete(child.pid));
  }

  /**
   * Ends the relay and the tunnel on record. They may be from before the computer restarted, and their
   * numbers given to other programs since: one this ACVX did not start itself is only ended when it is
   * proven to be the one on record (onRecord). Throws when that cannot be told of one of them, and ends nothing.
   */
  async function stopProcesses() {
    const config = readConfig(dir);
    const there = [['relay', config.relayPid], ['tunnel', config.tunnelPid]].filter(([, pid]) => alive(pid));
    const asked = there.filter(([, pid]) => !mine.has(pid));
    const hint = pids => ` Nếu đó đúng là chương trình của ACVX, hãy tự kết thúc tiến trình số ${pids.join(', ')} rồi tắt lại.`;
    let now = new Map();
    if (asked.length) {
      try { now = await who(asked.map(([, pid]) => pid)); } catch { throw Error(UNSURE + hint(asked.map(([, pid]) => pid))); }
    }
    let at = Date.parse(config.startedAt);
    if (!Number.isFinite(at)) at = asked.length ? statSync(join(dir, 'relay.json')).mtimeMs : 0; // from the older start.ps1
    const ours = new Map(asked.map(([kind, pid]) => [pid, onRecord(kind, now.get(pid), config[kind], at, cloudflared)]));
    const unsure = [...ours].filter(([, is]) => is === null).map(([pid]) => pid);
    if (unsure.length) throw Error(UNSURE + hint(unsure));
    for (const [, pid] of there) if (mine.has(pid) || ours.get(pid) === true) kill(pid);
  }

  async function stop() {
    try { await stopProcesses(); } catch (e) { error = e.message; return status(); } // still on, and shown as on
    checking = warning = null;
    try { mkdirSync(dir, { recursive: true }); write({ enabled: false }); } catch { /* nothing to record */ }
    error = null;
    return status();
  }

  /** At ACVX start: bring access back after a reboot when the user left it on. */
  function autostart() {
    const config = readConfig(dir);
    if (config.enabled === true && !status().running) start().catch(() => {});
  }

  /** Save or clear the own-domain setup; a running relay restarts on the new address. */
  function setDomain(body = {}) {
    if (pending) throw Error('Đang bật truy cập. Chờ xong rồi thử lại.');
    const origin = String(body.origin ?? '').trim().toLowerCase().replace(/\/+$/, '');
    mkdirSync(dir, { recursive: true });
    if (!origin) {
      rmSync(join(dir, 'domain.json'), { force: true });
      rmSync(join(dir, 'tunnel-token.txt'), { force: true });
    } else {
      if (!ORIGIN_RE.test(origin)) throw Error('Nhập địa chỉ dạng https://acvx.ten-mien-cua-ban.com, không có đường dẫn hay cổng.');
      if (QUICK_RE.test(origin)) throw Error('Nhập tên miền của bạn, không dùng địa chỉ trycloudflare.com.');
      // A blank token keeps the saved one, so the address can change without pasting it again.
      const token = String(body.token ?? '').trim() || readDomain(dir)?.token || '';
      if (!validTunnelToken(token)) throw Error('Tunnel token không hợp lệ. Sao chép token của tunnel trong Cloudflare Zero Trust → Networks → Tunnels.');
      writeFileSync(join(dir, 'tunnel-token.txt'), token, { mode: 0o600 });
      writeFileSync(join(dir, 'domain.json'), JSON.stringify({ origin, port: DOMAIN_PORT }, null, 2));
    }
    const wasOn = readConfig(dir).enabled === true || status().running;
    error = null;
    if (wasOn) start(true); // ends the old ones first
    return status();
  }

  return { status, start, stop, autostart, setDomain, dir };
}
