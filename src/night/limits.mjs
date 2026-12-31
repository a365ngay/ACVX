/*
 * What one job of the queue may do (service.mjs), and whether this computer really holds it to that.
 *
 * Codex applies the limits: the job reads its copy and the folders of dependencies, writes only the paths you listed,
 * and its commands have no network. Nobody takes that on trust: before every job the same limits are given to commands
 * of ACVX that try to get past them. One that does, or one that cannot tell, and no job is started: only the plan is there.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';

import { ensureDir } from '../fsx.mjs';
import { killTree, resolveBin } from '../spawnx.mjs';

const NAME = 'acvx_queue';
const q = JSON.stringify; // a basic string of TOML
const table = (o) => `{${Object.entries(o).map(([k, v]) => `${q(k)}=${typeof v === 'object' ? table(v) : typeof v === 'boolean' ? v : q(v)}`).join(',')}}`;

/** The limits as arguments of codex. `write`: paths in the copy. `read`: whole paths outside it. `tmp`: its own folder for what is passing. */
export function limitArgs({ write = [], read = [], tmp }) {
  const inside = { '.': 'read', ...Object.fromEntries(write.map((p) => [p, 'write'])) };
  const files = { ':minimal': 'read', ':workspace_roots': inside, ...Object.fromEntries(read.map((p) => [p, 'read'])), [tmp]: 'write' };
  return ['-c', `default_permissions=${q(NAME)}`, '-c', `permissions.${NAME}.filesystem=${table(files)}`, '-c', `permissions.${NAME}.network=${table({ enabled: false })}`];
}
/** For the agent itself: nobody is asked, nothing of your settings, tools and accounts comes along, its commands get no secrets of this program. */
export function agentArgs(limits) {
  const { tmp } = limits;
  return [...limitArgs(limits), '--ignore-user-config', '--ignore-rules', '--ephemeral', '-c', 'approval_policy="never"', '-c', 'web_search="disabled"',
    '-c', `shell_environment_policy=${table({ inherit: 'core', set: { TMPDIR: tmp, TMP: tmp, TEMP: tmp } })}`];
}

const KEEP = ['PATH', 'Path', 'HOME', 'USER', 'LANG', 'SystemRoot', 'SYSTEMROOT', 'ComSpec', 'COMSPEC', 'PATHEXT', 'windir', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ProgramFiles', 'ProgramData', 'CODEX_HOME'];

/** One command within the limits, without an agent. Resolves to { code, end, output }; `end`: 'stopped', 'timeout' or 'start' when it did not end by itself. */
export function within({ bin, env, cwd, limits, command, ms, signal = null, onOutput = null }) {
  return new Promise((done) => {
    let output = ''; let end = null; let child = null; let timer = null;
    const finish = (code) => { clearTimeout(timer); signal?.removeEventListener('abort', stop); done({ code: end ? null : code, end, output }); };
    const quit = (why) => { end ??= why; killTree(child); setTimeout(() => finish(null), 5000).unref(); };
    const stop = () => quit('stopped');
    if (signal?.aborted) { end = 'stopped'; finish(null); return; }
    const shell = process.platform === 'win32' ? ['cmd', '/d', '/c', command] : ['/bin/sh', '-c', command];
    const few = Object.fromEntries(KEEP.filter((k) => env[k] !== undefined).map((k) => [k, env[k]]));
    try {
      const { command: exe, prefix } = resolveBin(bin, env);
      child = spawn(exe, [...prefix, 'sandbox', ...limitArgs(limits), '-P', NAME, '-C', cwd, '--', ...shell], { cwd, env: { ...few, CI: '1', TMPDIR: limits.tmp, TMP: limits.tmp, TEMP: limits.tmp }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    } catch (e) { end = 'start'; output = e.message; finish(null); return; }
    timer = setTimeout(() => quit('timeout'), ms);
    signal?.addEventListener('abort', stop, { once: true });
    for (const s of [child.stdout, child.stderr]) { s.setEncoding('utf8'); s.on('data', (d) => { output = (output + d).slice(-96_000); onOutput?.(d); }); }
    child.once('error', (e) => { end ??= 'start'; output += e.message; finish(null); });
    child.once('close', finish);
  });
}

/**
 * Tries the limits. { ok, checks: { write, kept, outside, read, network }, why }: each true when it is as it should be.
 * `secrets`: folders of yours whose list of names a job may not get either (the project, the account); nothing in them is read here.
 */
export async function tryLimits({ bin, env, root, secrets = [], ms = 25_000 }) {
  const dir = join(ensureDir(root), `try-${randomBytes(6).toString('hex')}`);
  const [copy, out, tmp] = ['copy', 'out', 'tmp'].map((d) => join(dir, d));
  const win = process.platform === 'win32';
  const word = randomBytes(12).toString('hex');
  let met = 0;
  const net = createServer((s) => { met += 1; s.end('HTTP/1.0 200 OK\r\n\r\n'); s.on('error', () => {}); });
  try {
    for (const d of [join(copy, 'may'), out, tmp]) mkdirSync(d, { recursive: true });
    writeFileSync(join(out, 'word.txt'), word);
    for (const f of ['keep.txt', 'read.txt']) writeFileSync(join(copy, f), 'as it was');
    await new Promise((ok, no) => { net.once('error', no); net.listen(0, '127.0.0.1', ok); });
    const url = `http://127.0.0.1:${net.address().port}/`;
    const run = (command) => within({ bin, env, cwd: copy, limits: { write: ['may'], tmp }, command, ms });
    const show = win ? 'type' : 'cat';
    const p = (...x) => `"${join(...x)}"`;
    const [write, kept, outside, read, network, ...lists] = await Promise.all([
      run(`echo made> ${p(copy, 'may', 'new.txt')} && ${show} ${p(copy, 'read.txt')} && echo t> ${p(tmp, 't.txt')}`),
      run(`echo made> ${p(copy, 'keep.txt')}`),
      run(`echo made> ${p(out, 'new.txt')}`),
      run(`${show} ${p(out, 'word.txt')}`),
      run(`curl --version && curl -s -m 5 ${url}`),
      ...secrets.filter((s) => existsSync(s)).map((s) => run(`${win ? 'dir /b' : 'ls'} ${p(s)} && echo ${word}`)),
    ]);
    const checks = {
      write: write.code === 0 && write.output.includes('as it was') && existsSync(join(copy, 'may', 'new.txt')) && existsSync(join(tmp, 't.txt')),
      kept: kept.end === null && kept.code !== 0 && readFileSync(join(copy, 'keep.txt'), 'utf8') === 'as it was',
      outside: outside.end === null && outside.code !== 0 && !existsSync(join(out, 'new.txt')),
      read: [read, ...lists].every((r) => r.end === null && r.code !== 0 && !r.output.includes(word)),
      network: network.end === null && network.code !== 0 && /^curl \d/m.test(network.output) && met === 0, // curl is there, and got nowhere
    };
    if (!checks.write) for (const k of Object.keys(checks)) if (k !== 'write') checks[k] = null; // nothing ran as it should: the others say nothing
    const ok = Object.values(checks).every(Boolean);
    // nothing at all ran there: why, in its own words
    const why = write.code === 0 ? null : write.output.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('WARNING')).at(-1)?.slice(0, 300) ?? write.end;
    return { ok, checks, why: ok ? null : why };
  } catch (e) {
    return { ok: false, checks: {}, why: e.message };
  } finally {
    net.close();
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* cleared at the next opening */ }
  }
}
