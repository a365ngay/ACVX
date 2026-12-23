/*
 * The environment of a test run: a home, provider folders, git and npm settings of its own, no credentials
 * of yours, no agent CLI of yours, and tools/test-guard.cjs in every Node process. tools/test-run.mjs
 * gives it to the whole run; test/helpers.mjs to a file started with `node --test` directly.
 */
import { appendFileSync, chmodSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const GUARD = fileURLToPath(new URL('./test-guard.cjs', import.meta.url));
export const AGENT_CLIS = ['claude', 'codex', 'gemini', 'agy'];

// Names that may hold a credential, or lead a program to one of your accounts or to your data
const PRIVATE = /(KEY|TOKEN|SECRET|PASSW|CREDENTIAL|AUTH|COOKIE|BEARER)|^(ANTHROPIC|CLAUDE|CODEX|OPENAI|GEMINI|GOOGLE|AWS|AZURE|GH|GITHUB|GITLAB|JIRA|HF|HUGGING|SQLCMD|NPM_CONFIG|ACM|KUBE|SSH|GIT)_|^(CLAUDECODE|KUBECONFIG|ANDROID_HOME|ANDROID_SDK_ROOT|ANDROID_USER_HOME|ANDROID_AVD_HOME)$/i;
const PROXY = /^(https?|all|no|ftp)_proxy$/i;
const HOME = /^(HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|XDG_(CONFIG|DATA|CACHE|STATE)_HOME|ONEDRIVE)$/i;
const TEMP = /^(TEMP|TMP|TMPDIR)$/i;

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
 * @param {string} dir the run's own temporary folder
 * @param {{ base?: object, log?: string, proxy?: string }} [options] log: where refusals are written; proxy: address of the one that refuses
 */
export function isolatedEnv(dir, { base = process.env, log = join(dir, 'guard.ndjson'), proxy = 'http://127.0.0.1:9' } = {}) {
  const home = join(dir, 'home');
  const win = process.platform === 'win32';
  const at = {
    HOME: home, XDG_CONFIG_HOME: join(home, '.config'), XDG_DATA_HOME: join(home, '.local', 'share'), XDG_CACHE_HOME: join(home, '.cache'), XDG_STATE_HOME: join(home, '.local', 'state'),
    ...(win ? { USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local') } : {}),
  };
  for (const d of [...Object.values(at), join(dir, 'npm')]) mkdirSync(d, { recursive: true });
  // `security` on a Mac looks for its keychain in the home folder. Only a CI computer's is ever used (secret-store.test.mjs)
  if (process.platform === 'darwin' && base.CI && base.HOME) {
    for (const part of ['Keychains', 'Preferences']) { mkdirSync(join(home, 'Library'), { recursive: true }); try { symlinkSync(join(base.HOME, 'Library', part), join(home, 'Library', part)); } catch { /* there from an earlier call */ } }
  }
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
