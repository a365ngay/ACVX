#!/usr/bin/env node
/*
 * The same 20 tasks done by the plain CLI, ACVX, ACVX with the token saver and an ACVX team, so a
 * claim about quality or tokens can be checked:
 *
 *   node tools/acvx-eval.mjs --out result.json [--provider claude|codex] [--model id]
 *        [--modes cli,acvx,saver,team] [--tasks id,id] [--repeat 1] [--slots 4]
 *
 * It uses the quota of the account you are signed in with (80 runs of small tasks, the team ones
 * several agents each). Nothing of yours is read or written: ACVX gets a data folder of its own, the
 * work happens in a temporary folder, your instructions, skills and MCP servers stay out (they would
 * count the same in every mode), and the sessions it made are removed at the end. A result file that
 * exists is continued: runs already in it are not done again.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { TASKS, VERSION } from './eval-tasks.mjs';

export const MODES = ['cli', 'acvx', 'saver', 'team'];
const NAMES = { cli: 'CLI gốc', acvx: 'ACVX', saver: 'ACVX + Saver', team: 'ACVX + Team' };
const RUN_MS = 15 * 60_000;
const COMMANDS = ['Bash(node *)', 'Bash(npm test)', 'Bash(npm test *)', 'PowerShell(node *)', 'PowerShell(npm test)'];

export function writeFiles(dir, files) {
  for (const [name, text] of Object.entries(files ?? {})) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
}

/** Runs the task's hidden check in the folder: { ok, why }. */
export function checkTask(dir, task) {
  const file = join(dir, '.acvx-eval-check.mjs');
  writeFileSync(file, task.check);
  return new Promise((done) => {
    const child = spawn(process.execPath, [file], { cwd: dir, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, timeout: 20_000 });
    let err = '';
    child.stderr.on('data', (d) => { err = (err + d).slice(0, 4000); });
    child.on('error', (e) => done({ ok: false, why: e.message }));
    child.on('close', (code) => {
      rmSync(file, { force: true });
      done({ ok: code === 0, why: code === 0 ? '' : /^\w*Error.*$/m.exec(err)?.[0].slice(0, 200) ?? `code ${code}` });
    });
  });
}

const add = (a, b) => ({ input: (a?.input ?? 0) + (b?.input ?? 0), cached: (a?.cached ?? 0) + (b?.cached ?? 0), output: (a?.output ?? 0) + (b?.output ?? 0) });

/**
 * Per mode: runs, how many passed, and what one success costs. Failed runs are paid for too, so
 * their tokens count: fresh = input not read from the cache + output.
 */
export function summarize(runs) {
  const out = {};
  for (const mode of MODES) {
    const mine = runs.filter((r) => r.mode === mode);
    if (!mine.length) continue;
    const passed = mine.filter((r) => r.ok).length;
    const t = mine.reduce((s, r) => add(s, r.tokens), null);
    const sum = (k) => mine.reduce((s, r) => s + (r[k] ?? 0), 0);
    const per = (n) => Math.round(n / passed);
    out[mode] = {
      runs: mine.length, passed, tokens: t, cost: sum('cost'), seconds: Math.round(sum('ms') / mine.length / 1000),
      perSuccess: passed ? { fresh: per(t.input + t.output), all: per(t.input + t.cached + t.output), output: per(t.output), cost: sum('cost') / passed } : null,
    };
  }
  return out;
}

export function table(summary) {
  const n = (x) => Math.round(x).toLocaleString('vi-VN');
  return ['| Chế độ | Đạt | Token mới / task đạt | Token ra / task đạt | Tổng kể cả cache / task đạt | USD quy đổi / task đạt | Giây / task |', '|---|---|---|---|---|---|---|',
    ...Object.entries(summary).map(([m, s]) => `| ${NAMES[m]} | ${s.passed}/${s.runs} | ${s.perSuccess ? [n(s.perSuccess.fresh), n(s.perSuccess.output), n(s.perSuccess.all), s.perSuccess.cost.toFixed(4)].join(' | ') : '— | — | — | —'} | ${s.seconds} |`)].join('\n');
}

async function main(argv) {
  const opt = { provider: 'claude', modes: MODES.join(','), repeat: '1', slots: '4', out: '' };
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i].replace(/^--/, '');
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new Error(`? ${argv[i]}`);
    opt[k] = argv[i + 1];
  }
  if (!opt.out) throw new Error('--out result.json');
  if (!['claude', 'codex'].includes(opt.provider)) throw new Error('--provider claude | codex');
  const modes = opt.modes.split(',').filter((m) => MODES.includes(m));
  const tasks = opt.tasks ? TASKS.filter((t) => opt.tasks.split(',').includes(t.id)) : TASKS;

  // what the program that started this set for itself must not reach the agents
  for (const k of Object.keys(process.env)) if (/^(CLAUDE|ANTHROPIC_|ACM_|ACVX_|CODEX_)/.test(k)) delete process.env[k];
  Object.assign(process.env, { CLAUDE_CODE_SAFE_MODE: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' });
  const root = mkdtempSync(join(tmpdir(), 'acvxeval'));
  process.env.ACM_HOME = join(root, 'home');

  const { initAcm } = await import('../src/profiles.mjs');
  const { saveConfig } = await import('../src/config.mjs');
  const { createChat, readChatTranscript } = await import('../src/chats.mjs');
  const { sendMessage } = await import('../src/orchestrator.mjs');
  const { normalizeTeam, runTeam } = await import('../src/team.mjs');
  const { runJsonLines } = await import('../src/spawnx.mjs');
  const { claudeTurnCost, turnTokens } = await import('../src/runners.mjs');

  const cfg = initAcm({ adopt: false, log: () => {} });
  const cliHome = join(homedir(), opt.provider === 'codex' ? '.codex' : '.claude');
  // pilotReference: the CLI's own home is only borrowed, ACVX syncs nothing into it
  cfg.profiles.eval = { provider: opt.provider, home: cliHome, base: true, pilotReference: true, enabled: true, priority: 10, ...(opt.model ? { model: opt.model } : {}) };
  Object.assign(cfg.providers[opt.provider], opt.provider === 'claude'
    ? { permissionMode: 'acceptEdits', extraArgs: [`--allowedTools=${COMMANDS.join(',')}`] } : { sandbox: 'workspace-write' });
  saveConfig(cfg);

  async function plain(cwd, messages) {
    let id = null; let tokens = null; let cost = 0; let error = '';
    for (const text of messages) {
      const args = opt.provider === 'claude'
        ? ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits', `--allowedTools=${COMMANDS.join(',')}`, ...(opt.model ? ['--model', opt.model] : []), ...(id ? ['--resume', id] : [])]
        : ['exec', ...(id ? ['resume', id] : []), '--json', '--skip-git-repo-check', '-c', 'sandbox_mode="workspace-write"', ...(opt.model ? ['-m', opt.model] : []), '-'];
      let usage = null;
      const run = runJsonLines(opt.provider, args, { env: process.env, cwd, stdin: text, onLine(ev) {
        if (ev.type === 'system' && ev.session_id) id ??= ev.session_id;
        if (ev.type === 'thread.started') id ??= ev.thread_id;
        if (ev.type === 'result') { usage = ev.usage; cost += claudeTurnCost(ev.session_id, ev) ?? 0; if (ev.is_error) error = String(ev.result).slice(0, 200); }
        if (ev.type === 'turn.completed') usage = ev.usage;
        if (ev.type === 'turn.failed') error = String(ev.error?.message).slice(0, 200);
      } });
      const r = await (run.done ?? run);
      if (!usage && !error) error = `code ${r?.code}: ${String(r?.stderr ?? '').slice(-200)}`;
      tokens = add(tokens, turnTokens(opt.provider, usage));
      if (error) break;
    }
    return { tokens, cost, error };
  }

  async function viaAcvx(cwd, messages, mode, signal) {
    const chat = createChat(cfg, { cwd });
    chat.overrides = { saver: mode === 'saver' ? 'maximum' : 'normal' };
    if (mode === 'team') {
      const t = normalizeTeam({ enabled: true, experience: 'off' }, cfg);
      chat.team = { ...t, roles: t.roles.map((r) => ({ ...r, agent: opt.provider, commands: r.kind === 'planner' ? [] : ['node', 'npm test'] })) };
    }
    let error = '';
    for (const text of messages) {
      const r = await (mode === 'team' ? runTeam : sendMessage)(cfg, chat, text, { signal, learning: false });
      if (!r.ok) { error = String(r.error?.message ?? 'stopped').slice(0, 200); if (mode !== 'team') break; }
    }
    const said = readChatTranscript(cfg, chat.id).filter((e) => e.role === 'assistant');
    return { tokens: said.reduce((s, e) => add(s, e.tokens), null), cost: said.reduce((s, e) => s + (e.cost ?? 0), 0), error };
  }

  const saved = existsSync(opt.out) ? JSON.parse(readFileSync(opt.out, 'utf8')) : { version: VERSION, provider: opt.provider, model: opt.model ?? null, at: new Date().toISOString(), runs: [] };
  if (saved.version !== VERSION || saved.provider !== opt.provider || saved.model !== (opt.model ?? null)) throw new Error(`${opt.out}: other tasks, provider or model`);
  const key = (r) => `${r.mode} ${r.task} ${r.n}`;
  const have = new Set(saved.runs.map(key));
  const todo = [];
  // the modes take turns, so a slow hour or a nearly empty cache does not hit only one of them
  for (let n = 1; n <= Number(opt.repeat); n++) for (const t of tasks) for (const mode of modes) if (!have.has(key({ mode, task: t.id, n }))) todo.push({ mode, t, n });

  let stopped = '';
  const slot = async (i) => {
    const cwd = join(root, `slot${i}`);
    for (let job; !stopped && (job = todo.shift());) {
      rmSync(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      mkdirSync(cwd, { recursive: true });
      writeFiles(cwd, job.t.files);
      const from = Date.now();
      const abort = AbortSignal.timeout(RUN_MS);
      const messages = [job.t.prompt, ...(job.t.then ?? [])];
      const r = await (job.mode === 'cli' ? plain(cwd, messages) : viaAcvx(cwd, messages, job.mode, abort)).catch((e) => ({ error: e.message }));
      const ms = Date.now() - from;
      const c = await checkTask(cwd, job.t);
      // out of quota or signed out says nothing about the mode: stop, the next start goes on from here
      if (!c.ok && /quota|limit|hết|login|đăng nhập|401|429/i.test(r.error ?? '')) { stopped = r.error; break; }
      saved.runs.push({ mode: job.mode, task: job.t.id, n: job.n, ok: c.ok, ...(c.why ? { why: c.why } : {}), ...(r.error ? { error: r.error } : {}), tokens: r.tokens ?? add(), cost: r.cost ?? 0, ms });
      writeFileSync(opt.out, `${JSON.stringify(saved, null, 1)}\n`);
      console.log(`${c.ok ? '✓' : '✗'} ${job.mode.padEnd(5)} ${job.t.id.padEnd(18)} ${Math.round(ms / 1000)}s ${JSON.stringify(r.tokens)} ${c.why}${r.error ? ` [${r.error}]` : ''}`);
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.max(1, Math.min(8, Number(opt.slots))) }, (_, i) => slot(i + 1)));
  } finally {
    // only the sessions of this run's own folders, named after its temporary folder
    const sessions = join(cliHome, 'projects');
    if (opt.provider === 'claude' && existsSync(sessions)) for (const d of readdirSync(sessions)) if (d.includes(basename(root))) rmSync(join(sessions, d), { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  console.log(`\n${table(summarize(saved.runs))}${stopped ? `\n\nDừng sớm: ${stopped}` : ''}`);
  process.exit(stopped ? 1 : 0); // warm processes may still be open
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(2); });
