/*
 * Secrets in the operating system's own store, when you turn that on (off: the key stays in a file
 * only you can read). A copied folder, a backup or another user of the computer then has no key.
 * A program you run yourself can still ask for it, as with every app that uses these stores.
 *
 *   Windows  DPAPI: the key file keeps what only your Windows account on this computer can open
 *   macOS    your login keychain, through `security`
 *   Linux    the desktop's keyring (libsecret), through `secret-tool`; a server often has none
 *
 * Secrets go in and out through pipes, never on a command line (other programs can read those).
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

const SERVICE = 'ACVX';
const ASYNC_MS = 60_000; // PowerShell on a computer that has just started can need over 20 s; a locked keychain asks you first
const SYNC_MS = 8000; // this one holds up everything else: see openSecret

const dpapi = (verb) => ({
  cmd: join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
  args: ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(`$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security
$b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())
[Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${verb}($b,$null,'CurrentUser')))`, 'utf16le').toString('base64')],
});
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const fromB64 = (s) => Buffer.from(String(s).trim(), 'base64').toString('utf8');

/** How each store is asked: steps are { cmd, args, input }, `read` turns what it printed into the result. */
const STORES = {
  win32: {
    by: 'dpapi',
    seal: (secret) => ({ ...dpapi('Protect'), input: b64(secret), read: (out) => ({ by: 'dpapi', data: out.trim() }) }),
    open: ({ data }) => ({ ...dpapi('Unprotect'), input: data, read: fromB64 }),
    forget: () => null, // it is all in the key file
  },
  darwin: {
    by: 'keychain',
    // `security -i` takes the command itself from the pipe; base64 needs no quoting there
    seal: (secret, id) => ({ cmd: '/usr/bin/security', args: ['-i'], input: `add-generic-password -U -s ${SERVICE} -a ${id} -w ${b64(secret)}\n`, read: () => ({ by: 'keychain', id }) }),
    open: ({ id }) => ({ cmd: '/usr/bin/security', args: ['find-generic-password', '-s', SERVICE, '-a', id, '-w'], read: fromB64 }),
    forget: ({ id }) => ({ cmd: '/usr/bin/security', args: ['delete-generic-password', '-s', SERVICE, '-a', id], gone: 44 }),
  },
  linux: {
    by: 'secret-service',
    seal: (secret, id) => ({ cmd: 'secret-tool', args: ['store', '--label=ACVX API key', 'service', SERVICE, 'account', id], input: b64(secret), read: () => ({ by: 'secret-service', id }) }),
    open: ({ id }) => ({ cmd: 'secret-tool', args: ['lookup', 'service', SERVICE, 'account', id], read: fromB64 }),
    forget: ({ id }) => ({ cmd: 'secret-tool', args: ['clear', 'service', SERVICE, 'account', id] }),
  },
};
/** What to do about it, where that is known: many Linux systems come without the program, a server without the keyring. */
const TOOL = 'thiếu chương trình secret-tool: cài gói libsecret-tools (Ubuntu, Debian) hoặc libsecret (Fedora, Arch)';
const KEYRING = 'không có kho mật khẩu nào đang chạy và mở khoá, như GNOME Keyring hoặc KWallet';
const known = (step, why) => (step.cmd !== 'secret-tool' ? why : why === 'ENOENT' ? TOOL : step.args[0] === 'store' && why !== 'quá lâu' ? KEYRING : why);
let instead = null;
const store = () => instead ?? STORES[process.platform] ?? null;
/** For tests: use this store; null: the system's again. */
export const useStore = (s) => { instead = s; };
const ID = /^[0-9a-f-]{36}$/;
const usable = (sealed) => Boolean(store() && sealed?.by === store().by && (sealed.by === 'dpapi' ? /^[A-Za-z0-9+/=]+$/.test(sealed.data ?? '') : ID.test(sealed.id ?? '')));

// never the store's own words: they could carry what went in
const failed = (why) => new Error(`Kho bí mật của hệ điều hành không trả lời (${why})`);
const result = (step, { status, stdout, why }) => {
  if (why || status !== 0) throw failed(known(step, why ?? `mã ${status}`));
  const value = step.read ? step.read(stdout) : null;
  if (step.read && !value) throw failed('trống');
  return value;
};

function ask(step) {
  return new Promise((ok, no) => {
    const child = spawn(step.cmd, step.args, { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    let stdout = '';
    const timer = setTimeout(() => { child.kill(); no(failed('quá lâu')); }, step.timeoutMs ?? ASYNC_MS);
    child.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; });
    child.stdin.on('error', () => {}); // it ended before reading: its exit code says so
    child.on('error', (e) => { clearTimeout(timer); no(failed(known(step, e.code ?? 'không chạy được'))); });
    child.on('close', (code) => { clearTimeout(timer); const status = code !== null && code === step.gone ? 0 : code; try { ok(result(step, { status, stdout })); } catch (e) { no(e); } });
    child.stdin.end(step.input ?? '');
  });
}

const opened = new Map(); // what was opened already in this run: sealed -> secret
const refused = new Map(); // and what was not: sealed -> { at, error }, so a locked store holds up the app once, not at every look
const RETRY_MS = 30_000;
const keyOf = (sealed) => `${sealed.by}:${sealed.data ?? sealed.id}`;

/** Under which name the next secret goes in: { by, id }. null: the store keeps nothing itself (Windows), so nothing can be left in it. */
export const nextPlace = () => (store()?.forget ? { by: store().by, id: randomUUID() } : null);

/** Put a secret away and make sure it comes back the same. Returns what the key file keeps instead. */
export async function sealSecret(secret, id = randomUUID()) {
  const s = store();
  if (!s) throw failed('hệ điều hành này không có');
  let sealed;
  // told it failed or took too long, it may still have kept it: nothing is left behind
  try { sealed = await ask(s.seal(secret, id)); } catch (e) { await forgetSecret({ by: s.by, id }); throw e; }
  let back = null;
  try { back = await ask(s.open(sealed)); } catch { /* not kept: told below */ }
  if (back !== secret) { await forgetSecret(sealed); throw failed('không đọc lại được'); }
  opened.set(keyOf(sealed), secret);
  return sealed;
}

/** The secret. The first time takes a moment (Windows ~0.5 s) and holds up the app: see preopen. */
export function openSecret(sealed) {
  if (!usable(sealed)) throw failed('khoá thuộc máy khác');
  const key = keyOf(sealed);
  if (!opened.has(key)) {
    const no = refused.get(key);
    if (no && Date.now() - no.at < RETRY_MS) throw no.error;
    const step = store().open(sealed);
    const r = spawnSync(step.cmd, step.args, { input: step.input ?? '', windowsHide: true, encoding: 'utf8', timeout: step.timeoutMs ?? SYNC_MS, stdio: ['pipe', 'pipe', 'ignore'] });
    try {
      opened.set(key, result(step, { status: r.status, stdout: r.stdout, why: r.error ? (r.error.code ?? 'không chạy được') : null }));
      refused.delete(key);
    } catch (error) { refused.set(key, { at: Date.now(), error }); throw error; }
  }
  return opened.get(key);
}

/** Open it ahead of time without holding anything up. */
export async function preopen(sealed) {
  if (!usable(sealed) || opened.has(keyOf(sealed))) return;
  try { opened.set(keyOf(sealed), await ask(store().open(sealed))); refused.delete(keyOf(sealed)); } catch (error) { refused.set(keyOf(sealed), { at: Date.now(), error }); throw error; }
}

/**
 * Can it be read? Only says what was seen already: 'available', 'locked' (the store did not give it),
 * 'reentry' (sealed on another computer, or for another user of this one), 'unchecked' (not tried yet).
 */
export function secretState(sealed) {
  if (!usable(sealed)) return 'reentry';
  if (opened.has(keyOf(sealed))) return 'available';
  if (!refused.has(keyOf(sealed))) return 'unchecked';
  return 'locked';
}

/** Take it out of the store. Returns whether it is gone (false: ask again later). */
export async function forgetSecret(sealed) {
  if (!usable(sealed)) return false;
  opened.delete(keyOf(sealed));
  const step = store().forget?.(sealed);
  return step ? ask(step).then(() => true, () => false) : true;
}

/** For tests: what this process remembers. */
export const forgetOpened = () => { opened.clear(); refused.clear(); };
