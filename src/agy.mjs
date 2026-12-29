// Antigravity CLI (agy): what acm reads from it by running it. Its sign-in sits in the OS keyring,
// so "is this account signed in" is asked from agy itself (agy login --status), never from files.
import { spawn, spawnSync } from 'node:child_process';
import { resolveBin } from './spawnx.mjs';

const STATUS_TTL_MS = 30_000;
const MODELS_TTL_MS = 10 * 60_000;
let status = null; // { at, bin, loggedIn, email }
let models = null; // { at, bin, list }
const refreshing = new Set(); // what is being asked in the background now

const binOf = (cfg) => cfg?.providers?.agy?.bin || 'agy';

function run(bin, args, env, timeout) {
  const { command, prefix } = resolveBin(bin, env);
  return spawnSync(command, [...prefix, ...args], { env, encoding: 'utf8', windowsHide: true, timeout });
}

/** Same as run without blocking: resolves { status, stdout, stderr } (status null when it could not start). */
function runAsync(bin, args, env, timeout) {
  return new Promise((resolve) => {
    let command, prefix;
    try { ({ command, prefix } = resolveBin(bin, env)); } catch { resolve({ status: null, stdout: '', stderr: '' }); return; }
    const child = spawn(command, [...prefix, ...args], { env, windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill(), timeout);
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', () => { clearTimeout(timer); resolve({ status: null, stdout, stderr }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ status: code, stdout, stderr }); });
  });
}

/** "Signed in as someone@gmail.com (Google OAuth)." -> { loggedIn, email } */
export function readAgyStatus(r) {
  const out = `${r?.stdout ?? ''}\n${r?.stderr ?? ''}`;
  const loggedIn = r?.status === 0;
  const email = loggedIn ? out.match(/signed in as\s+([^\s()]+@[^\s()]+)/i)?.[1]?.replace(/[.,;:]+$/, '') ?? null : null;
  return { loggedIn, email };
}

/** `agy models` prints "<id>\t<label>" lines (after a progress spinner on stderr). */
export function readAgyModels(r, efforts = []) {
  if (r?.status !== 0) return [];
  return String(r.stdout ?? '').split(/\r?\n/).map((l) => l.split('\t'))
    .filter((p) => p.length >= 2 && /^[\w.-]+$/.test(p[0].trim()))
    .map(([id, label]) => ({ id: id.trim(), label: label.trim(), efforts }));
}

/**
 * { loggedIn, email } of the computer's Antigravity sign-in. The first ask waits (~0.5 s); after
 * that the last answer comes back at once and is refreshed in the background every 30 s, so the
 * account list never blocks the server. A missing CLI counts as not signed in.
 */
export function agyStatus(cfg, { env = process.env, fresh = false } = {}) {
  const bin = binOf(cfg);
  if (!fresh && status && status.bin === bin) {
    if (Date.now() - status.at >= STATUS_TTL_MS && !refreshing.has('status')) {
      refreshing.add('status');
      runAsync(bin, ['login', '--status'], env, 15_000)
        .then((r) => { status = { at: Date.now(), bin, ...readAgyStatus(r) }; })
        .finally(() => refreshing.delete('status'));
    }
    return status;
  }
  let r = { status: null };
  try { r = run(bin, ['login', '--status'], env, 15_000); } catch { /* not installed */ }
  status = { at: Date.now(), bin, ...readAgyStatus(r) };
  return status;
}

/** Forget the cached sign-in (after a login window closes). */
export function forgetAgyStatus() {
  status = null;
}

/**
 * Models agy offers this account: [{ id, label, efforts }]. Asking takes ~2 s (it goes online), so
 * this answers with what is known and fills the list in the background; kept for 10 minutes.
 */
export function agyModels(cfg, { env = process.env, efforts = [] } = {}) {
  const bin = binOf(cfg);
  if (models && models.bin === bin && Date.now() - models.at < MODELS_TTL_MS) return models.list;
  if (!refreshing.has('models')) {
    refreshing.add('models');
    runAsync(bin, ['models'], env, 30_000)
      .then((r) => { const list = readAgyModels(r, efforts); if (list.length) models = { at: Date.now(), bin, list }; })
      .finally(() => refreshing.delete('models'));
  }
  return models?.list ?? [];
}

/**
 * Quota from `agy usage --json`: every bucket becomes a window with the share used and its reset.
 * Shape as the other platforms': { plan, windows: [{ name, usedPercent, resetsAt, active }] }.
 */
export function parseAgyUsage(json) {
  const groups = json?.command?.data?.groups;
  if (!Array.isArray(groups)) return null;
  const windows = [];
  for (const g of groups) {
    for (const b of g?.buckets ?? []) {
      const left = b?.remaining_fraction;
      if (typeof left !== 'number' || !Number.isFinite(left)) continue;
      const reset = Date.parse(b.reset_time);
      const span = b.window === 'weekly' ? 'tuần' : b.window === 'daily' ? 'ngày' : String(b.window ?? b.name ?? '');
      windows.push({
        name: groups.length > 1 ? `${span} ${g.name}` : span,
        usedPercent: Math.max(0, Math.min(100, (1 - left) * 100)),
        resetsAt: Number.isFinite(reset) ? reset : null,
        active: left < 1,
      });
    }
  }
  return { plan: 'Google', windows };
}

/** Rejects when agy cannot tell (not installed, signed out, unreadable answer). */
export async function fetchAgyQuota(cfg, { env = process.env } = {}) {
  resolveBin(binOf(cfg), env); // a missing CLI is a plain error, not an empty quota
  const r = await runAsync(binOf(cfg), ['usage', '--json'], env, 30_000);
  let parsed = null;
  try { parsed = parseAgyUsage(JSON.parse(r.stdout)); } catch { /* not JSON */ }
  if (parsed) return parsed;
  throw new Error((r.stderr || r.stdout || `agy usage thoát với mã ${r.status}`).trim().slice(0, 300));
}
