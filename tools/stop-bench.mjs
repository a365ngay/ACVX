/*
 * How long Stop takes for a Codex turn that runs a command, with a stand-in for Codex (no account,
 * no quota): node tools/stop-bench.mjs [turns=100] [at once=5]. "clean": Codex ends the whole command;
 * "normal": it leaves what the command started; "silent": cleaning up is never answered. Says how many processes of the test were left 5 s after the last Stop.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'acvx-stop-'));
process.env.ACM_HOME = join(root, 'acm'); // never the real one
const { defaultConfig } = await import('../src/config.mjs');
const { closeWarmCodex, warmCodexInfo } = await import('../src/codex-server.mjs');
const { runTurn } = await import('../src/runners.mjs');

const [turns, atOnce] = [Number(process.argv[2] ?? 100), Number(process.argv[3] ?? 5)];
const pids = join(root, 'pids');
const fake = join(root, 'fake.mjs');
writeFileSync(pids, '');
writeFileSync(fake, `#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const th = 'th' + process.pid; const path = ${JSON.stringify(join(root, 'h'))} + process.pid; writeFileSync(path, 'x');
appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n');
let c = null; let silent = false; let clean = false;
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params: p } = JSON.parse(line);
  if (method === 'initialize') out({ id, result: {} });
  if (method === 'thread/start') out({ id, result: { thread: { id: th, path }, cwd: p.cwd, approvalPolicy: p.approvalPolicy, sandbox: { type: 'workspaceWrite' } } });
  if (method === 'turn/start') {
    silent = /silent/.test(p.input.at(-1).text); clean = /clean/.test(p.input.at(-1).text);
    out({ id, result: { turn: { id: 'tu' } } }); out({ method: 'turn/started', params: { threadId: th, turn: { id: 'tu' } } });
    await new Promise((ok) => setTimeout(ok, 400)); // a real command never comes right after Codex started
    out({ method: 'item/started', params: { threadId: th, turnId: 'tu', item: { type: 'commandExecution', id: 'x', command: 'x' } } });
    // the command starts another one, as a shell does
    c = spawn(process.execPath, ['-e', "const c=require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});require('fs').appendFileSync(" + JSON.stringify(${JSON.stringify(pids)}) + ",process.pid+'\\\\n'+c.pid+'\\\\n');setInterval(()=>{},1000)"], { stdio: 'ignore', detached: process.platform !== 'win32' });
  }
  if (method === 'turn/interrupt') { out({ id, result: {} }); out({ method: 'turn/completed', params: { threadId: th, turn: { id: 'tu', status: 'interrupted' } } }); }
  if (method === 'thread/backgroundTerminals/clean' && !silent) {
    // "clean": the whole command goes, as the real one does; "normal": only its first process
    if (!clean) c?.kill('SIGKILL');
    else if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
    else try { process.kill(-c.pid, 'SIGKILL'); } catch {}
    out({ id, result: {} });
  }
}
`);
chmodSync(fake, 0o755);
const bin = process.platform === 'win32' ? join(root, 'fake.cmd') : fake;
if (bin !== fake) writeFileSync(bin, '@ECHO off\r\n"%dp0%\\fake.mjs" %*\r\n');
const cfg = defaultConfig();
cfg.providers.codex = { ...cfg.providers.codex, bin, appServer: true, keepWarm: { max: 2, idleMinutes: 5 } };

async function one(kind) {
  const stop = new AbortController();
  let at;
  await runTurn({ cfg, profile: { name: 'x', provider: 'codex', home: root }, settings: { extraArgs: [], sandbox: 'workspace-write' }, cwd: root, prompt: kind, vendorSessionId: null, inject: {}, signal: stop.signal,
    onEvent: (e) => { if (e.type === 'tool') setTimeout(() => { at = performance.now(); stop.abort(); }, 400); } });
  return performance.now() - at;
}
/** Ours and still running: the number alone can belong to another process by now. */
function alive(list) {
  const set = new Set(list);
  const text = process.platform === 'win32'
    ? execFileSync('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | ForEach-Object { '{0} {1}' -f $_.ProcessId, $_.CommandLine }"], { encoding: 'utf8', maxBuffer: 1e7 })
    : execFileSync('ps', ['-A', '-o', 'pid=', '-o', 'args='], { encoding: 'utf8', maxBuffer: 1e7 });
  return text.split('\n').map((l) => l.trim()).filter((l) => set.has(parseInt(l, 10)) && /setInterval\(\(\)=>|fake\.mjs/.test(l));
}
for (const kind of ['clean', 'normal', 'silent']) {
  const ms = [];
  let kept = 0;
  let left = Math.ceil(turns / 3);
  await Promise.all(Array.from({ length: atOnce }, async () => {
    while (left-- > 0) { ms.push(await one(kind)); kept += warmCodexInfo().length; closeWarmCodex(); }
  }));
  ms.sort((a, b) => a - b);
  const p = (q) => Math.round(ms[Math.min(ms.length - 1, Math.ceil(ms.length * q) - 1)]);
  console.log(`${kind}: n=${ms.length} p50=${p(0.5)} p95=${p(0.95)} max=${p(1)} ms, kept warm ${kept}`);
}
await new Promise((ok) => setTimeout(ok, 5000));
const all = readFileSync(pids, 'utf8').trim().split('\n').map(Number);
const still = alive(all);
for (const l of still) console.log(`left: ${l.slice(0, 160)}`);
console.log(`${process.platform}: ${still.length} of ${all.length} processes left after 5 s`);
// a process still left keeps its files: what can go goes
try { rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still held by a process left above */ }
process.exit(still.length ? 1 : 0);
