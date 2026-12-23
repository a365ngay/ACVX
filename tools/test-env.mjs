/*
 * The environment of a test run: a home, provider folders, git and npm settings of its own, no credentials
 * of yours, no agent CLI of yours, and tools/test-guard.cjs in every Node process. tools/test-run.mjs
 * gives it to the whole run; test/helpers.mjs to a file started with `node --test` directly.
 */
import { randomUUID } from 'node:crypto';
import { appendFileSync, chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const GUARD = fileURLToPath(new URL('./test-guard.cjs', import.meta.url));
export const AGENT_CLIS = ['claude', 'codex', 'gemini', 'agy'];

// Names that may hold a credential, or lead a program to one of your accounts or to your data
const PRIVATE = /(KEY|TOKEN|SECRET|PASSW|CREDENTIAL|AUTH|COOKIE|BEARER)|^(ANTHROPIC|CLAUDE|CODEX|OPENAI|GEMINI|GOOGLE|AWS|AZURE|GH|GITHUB|GITLAB|JIRA|HF|HUGGING|SQLCMD|NPM_CONFIG|ACM|KUBE|SSH|GIT)_|^(CLAUDECODE|KUBECONFIG|ANDROID_HOME|ANDROID_SDK_ROOT|ANDROID_USER_HOME|ANDROID_AVD_HOME)$/i;
// NODE_USE_ENV_PROXY: where it is set (a computer behind a proxy), Node's fetch goes to the proxy named below instead of
// to the name it asked for. That proxy refuses it too, but then the guard never sees it: the test is not told
// ENETUNREACH, and the refusal has no test's name on it (review 2, N06). A Node program is refused by the guard itself.
const PROXY = /^((https?|all|no|ftp)_proxy|NODE_USE_ENV_PROXY)$/i;
const HOME = /^(HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|XDG_(CONFIG|DATA|CACHE|STATE)_HOME|ONEDRIVE)$/i;
const TEMP = /^(TEMP|TMP|TMPDIR)$/i;

const ROOT = 'acvx-t'; // short: Windows paths under it hold node_modules of test projects
const OWNER = '.acvx-test-run.json';
const DAY = 24 * 3600_000;
const real = (path) => { try { const st = lstatSync(path); return st.isDirectory() && (!process.getuid || st.uid === process.getuid()); } catch { return false; } }; // a link is not a folder
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const remove = (dir) => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); // links inside go, not what they lead to

/**
 * The folder of one test run, in <temp>/acvx-t, with a note of whose it is: { dir, keep(pid), remove() }.
 * keep: one more process that works in it.
 */
export function runFolder(base = tmpdir()) {
  const root = join(base, ROOT);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  if (!real(root)) throw new Error(`${root} is not a folder of yours: move it away, or set another TEMP`);
  const dir = mkdtempSync(join(root, 'r-'));
  const note = { v: 1, run: dir.slice(root.length + 1), id: randomUUID(), at: Date.now(), pids: [process.pid] };
  const write = () => writeFileSync(join(dir, OWNER), JSON.stringify(note));
  write();
  return { dir, keep(pid) { if (pid) { note.pids.push(pid); write(); } }, remove: () => remove(dir) };
}

/**
 * Clears what runs that ended a day ago could not remove. Only a folder directly in <temp>/acvx-t that has the note of
 * the run that made it, and whose processes are gone. A name or a date says nothing about whose a folder is: anything
 * else, there or elsewhere in the temp folder, stays. Returns the names of what went.
 */
export function clearEnded(base = tmpdir(), now = Date.now()) {
  const root = join(base, ROOT);
  if (!real(root)) return [];
  return readdirSync(root).filter((name) => {
    const dir = join(root, name);
    if (!real(dir)) return false;
    try {
      const note = JSON.parse(readFileSync(join(dir, OWNER), 'utf8'));
      if (note?.v !== 1 || note.run !== name || !note.id || !Number.isFinite(note.at) || !Array.isArray(note.pids)) return false;
      if (now - note.at < DAY || note.pids.some((pid) => !Number.isInteger(pid) || pid <= 0 || alive(pid))) return false;
      remove(dir);
      return true;
    } catch { return false; } // no note, or still held: the next run looks again
  });
}

/** Stand-ins for the agent CLIs that say no, in front of the real ones on PATH. */
export function refusingClis(root) {
  const dir = join(root, 'no-real-cli');
  mkdirSync(dir, { recursive: true });
  for (const name of AGENT_CLIS) {
    const script = join(dir, process.platform === 'win32' ? `${name}.mjs` : name);
    writeFileSync(script, `#!/usr/bin/env node\nconsole.error('a test must not start the real ${name}');\nprocess.exitCode = 1;\n`);
    if (process.platform === 'win32') writeFileSync(join(dir, `${name}.cmd`), `@ECHO off\r\nSET dp0=%~dp0\r\nnode "%dp0%\\${name}.mjs" %*\r\n`);
    else chmodSync(script, 0o755);
  }
  return dir;
}

/**
 * The home folders of a computer of its own in `dir`, made: the variables that say where "yours" is.
 * The run has one, and so has every test file (test/helpers.mjs): what ACVX keeps for the whole computer, such as the
 * locks of the folders npm installs into, would else be one file's doing in the eyes of another.
 */
export function homeAt(dir, base = process.env) {
  const home = join(dir, 'home');
  const win = process.platform === 'win32';
  const at = {
    HOME: home, XDG_CONFIG_HOME: join(home, '.config'), XDG_DATA_HOME: join(home, '.local', 'share'), XDG_CACHE_HOME: join(home, '.cache'), XDG_STATE_HOME: join(home, '.local', 'state'),
    ...(win ? { USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local') } : {}),
  };
  for (const d of Object.values(at)) mkdirSync(d, { recursive: true });
  // `security` on a Mac looks for its keychain in the home folder. Only a CI computer's is ever used (secret-store.test.mjs)
  if (process.platform === 'darwin' && base.CI && base.HOME) {
    for (const part of ['Keychains', 'Preferences']) { mkdirSync(join(home, 'Library'), { recursive: true }); try { symlinkSync(join(base.HOME, 'Library', part), join(home, 'Library', part)); } catch { /* there from an earlier call */ } }
  }
  return at;
}

/**
 * @param {string} dir the run's own temporary folder
 * @param {{ base?: object, log?: string, proxy?: string }} [options] log: where refusals are written; proxy: address of the one that refuses
 */
export function isolatedEnv(dir, { base = process.env, log = join(dir, 'guard.ndjson'), proxy = 'http://127.0.0.1:9' } = {}) {
  const at = homeAt(dir, base);
  mkdirSync(join(dir, 'npm'), { recursive: true });
  for (const f of ['gitconfig', 'npmrc', 'npmrc-global']) writeFileSync(join(dir, f), '');
  const env = Object.fromEntries(Object.entries(base).filter(([k]) => !PRIVATE.test(k) && !PROXY.test(k) && !HOME.test(k) && !TEMP.test(k) && k !== 'NODE_OPTIONS'));
  const path = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
  return Object.assign(env, at, {
    TEMP: dir, TMP: dir, TMPDIR: dir,
    [path]: `${refusingClis(dir)}${delimiter}${env[path] ?? ''}`,
    GIT_CONFIG_GLOBAL: join(dir, 'gitconfig'), GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ALLOW_PROTOCOL: 'file',
    npm_config_userconfig: join(dir, 'npmrc'), npm_config_globalconfig: join(dir, 'npmrc-global'), npm_config_cache: join(dir, 'npm', 'cache'),
    npm_config_registry: 'http://127.0.0.1:9/', npm_config_update_notifier: 'false', npm_config_audit: 'false', npm_config_fund: 'false',
    HTTP_PROXY: proxy, HTTPS_PROXY: proxy, ALL_PROXY: proxy, http_proxy: proxy, https_proxy: proxy, all_proxy: proxy,
    NO_PROXY: '127.0.0.1,localhost,::1', no_proxy: '127.0.0.1,localhost,::1',
    NODE_OPTIONS: `--require ${JSON.stringify(GUARD.replaceAll('\\', '/'))}`,
    ACVX_TEST_GUARD_LOG: log, ACVX_TEST_DIR: dir,
  });
}

/** For programs that are not Node and go by the proxy settings (git, curl): takes down the name of the host, and refuses. */
export async function startTrap(log) {
  const server = createServer((socket) => {
    socket.on('error', () => {});
    socket.once('data', (d) => {
      const m = /^[A-Z]+ (?:[a-z]+:\/\/)?([^\s/:]+)(?::(\d+))?/.exec(d.toString('latin1'));
      appendFileSync(log, `${JSON.stringify({ kind: 'proxy', host: m?.[1] ?? '?', port: Number(m?.[2]) || undefined, test: null, by: 'not a Node program', from: [] })}\n`);
      socket.end('HTTP/1.1 403 Forbidden\r\ncontent-length: 0\r\nconnection: close\r\n\r\n');
    });
  });
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok); });
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

/** What tried to get out, a line for each place: what, which test file, where in the code. Never what it wanted to send. */
export function refusals(log) {
  let text;
  try { text = readFileSync(log, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return []; throw e; } // no file: nothing did
  const lines = text.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return { kind: 'unreadable line', host: '?', from: [] }; } });
  const seen = new Map();
  for (const l of lines) {
    const key = `${l.kind} ${l.host ?? l.command}${l.port ? `:${l.port}` : ''} | ${l.test ?? '?'} (${l.by}) | ${l.from.join(' < ') || '?'}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  return [...seen].map(([key, n]) => `${n}x ${key}`);
}
