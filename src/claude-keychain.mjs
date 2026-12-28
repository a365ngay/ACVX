/*
 * Claude Code on macOS keeps its sign-in in the login keychain, not in <home>/.credentials.json (it writes
 * that file only when the keychain cannot be used). ACVX looks there too, or an account that works is shown
 * as signed out and has no quota. It only reads: Claude Code alone writes and renews that entry.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { userInfo } from 'node:os';

import { homeEnvValue } from './providers.mjs';

const NOT_THERE = 44; // errSecItemNotFound, as `security` says it
const LOOK_MS = 5000; // how long an answer to "is there a sign-in" is used
const TIMEOUT_MS = 10_000;

/** The base account runs without CLAUDE_CONFIG_DIR, unless it was set up to have one. */
export const runsAtDefaultHome = (profile) => Boolean(profile.base && !(profile.pilotReference && profile.setEnv));

/** The name Claude Code gives the entry: one for its default home, one for each CLAUDE_CONFIG_DIR. */
export function keychainService(profile) {
  if (runsAtDefaultHome(profile)) return 'Claude Code-credentials';
  const dir = homeEnvValue('claude', profile.home).normalize('NFC');
  return `Claude Code-credentials-${createHash('sha256').update(dir).digest('hex').slice(0, 8)}`;
}

function user(env = process.env) {
  if (env.USER) return env.USER;
  try { return userInfo().username; } catch { return 'claude-code-user'; }
}

const args = (service, secret) => ['find-generic-password', '-a', user(), ...(secret ? ['-w'] : []), '-s', service];
const CMD = '/usr/bin/security';

const SYSTEM = {
  /** Exit code only. Asks for the entry, not for what is in it, so macOS never puts up a question. */
  lookNow: (service) => spawnSync(CMD, args(service), { stdio: 'ignore', timeout: TIMEOUT_MS }).status,
  look: (service) => run(args(service)).then((r) => r.status),
  read: (service) => run(args(service, true)),
};

function run(argv) {
  return new Promise((done) => {
    const child = spawn(CMD, argv, { stdio: ['ignore', 'pipe', 'ignore'] });
    let stdout = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), TIMEOUT_MS);
    child.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; });
    child.on('error', () => { clearTimeout(timer); done({ status: null, stdout: '' }); });
    child.on('close', (status) => { clearTimeout(timer); done({ status, stdout }); });
  });
}

let instead = null;
const keychain = () => instead ?? (process.platform === 'darwin' ? SYSTEM : null);
const seen = new Map(); // service -> { at, there, asking }

/** For tests: use this keychain; null: the system's again. */
export function useKeychain(k) { instead = k; seen.clear(); }

/**
 * Is there a sign-in of this Claude account in the keychain? The page asks again and again: the first look waits
 * (some 20 ms), later ones answer with what is known and look again behind it.
 */
export function keychainHasLogin(profile, now = Date.now()) {
  const k = keychain();
  if (!k) return false;
  const service = keychainService(profile);
  const known = seen.get(service);
  // no clear answer (a busy computer): what was known stays
  const told = (status, before) => (status === 0 ? true : status === NOT_THERE ? false : before);
  if (!known) {
    const there = told(k.lookNow(service), false);
    seen.set(service, { at: now, there });
    return there;
  }
  if (now - known.at >= LOOK_MS && !known.asking) {
    known.asking = true;
    k.look(service).then((status) => { known.there = told(status, known.there); }, () => {})
      .finally(() => { known.at = Date.now(); known.asking = false; });
  }
  return known.there;
}

/** What Claude Code keeps there ({ claudeAiOauth, … }), or null: no entry, or another system. Throws when it cannot be read. */
export async function readKeychainLogin(profile) {
  const k = keychain();
  if (!k) return null;
  const { status, stdout } = await k.read(keychainService(profile));
  if (status === NOT_THERE) return null;
  try {
    if (status !== 0) throw new Error();
    const text = stdout.trim();
    // `security` prints anything that is not plain ASCII as hex
    return JSON.parse(/^(?:[0-9a-f]{2})+$/i.test(text) ? Buffer.from(text, 'hex').toString('utf8') : text);
  } catch {
    // never its own words: they could carry the sign-in
    throw Object.assign(new Error('không đọc được đăng nhập Claude trong Keychain của máy Mac'), { kind: 'keychain' });
  }
}
