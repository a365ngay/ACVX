/*
 * How many stand-ins for MCP servers wait on this computer now, and of which kind: read from the processes there are,
 * never from which file exists. Looked at only when you ask. One that has started its server no longer waits.
 */
import { execFile } from 'node:child_process';
import { readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { LAZY_MCP, nativeLazy } from './lazy-config.mjs';

const run = promisify(execFile);
const LIMIT = { timeout: 20_000, maxBuffer: 16e6, windowsHide: true };
const flat = (p) => { const s = String(p ?? '').replaceAll('\\', '/'); return process.platform === 'win32' ? s.toLowerCase() : s; };

/** [{ pid, parent, exe, line }] of every process; `line` only where it can be read. */
export async function processes() {
  if (process.platform === 'win32') {
    const exe = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const script = "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; ConvertTo-Json -Compress @(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,ExecutablePath,CommandLine | "
      + "Where-Object Name -ne 'conhost.exe' | ForEach-Object { ,@($_.ProcessId, $_.ParentProcessId, [string]$_.ExecutablePath, $(if ($_.Name -eq 'node.exe') { [string]$_.CommandLine } else { '' })) })";
    const { stdout } = await run(exe, ['-NoProfile', '-NonInteractive', '-Command', script], LIMIT);
    return JSON.parse(stdout).map(([pid, parent, file, line]) => ({ pid, parent, exe: file, line }));
  }
  if (process.platform === 'linux') {
    return readdirSync('/proc').filter((n) => /^\d+$/.test(n)).flatMap((n) => {
      try {
        const stat = readFileSync(`/proc/${n}/stat`, 'utf8');
        let exe = '';
        try { exe = readlinkSync(`/proc/${n}/exe`).replace(/ \(deleted\)$/, ''); } catch { /* of another user */ }
        return [{ pid: Number(n), parent: Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]), exe, line: readFileSync(`/proc/${n}/cmdline`, 'utf8').replaceAll('\0', ' ') }];
      } catch { return []; }
    });
  }
  const { stdout } = await run('/bin/ps', ['-A', '-ww', '-o', 'pid=', '-o', 'ppid=', '-o', 'command='], { ...LIMIT, env: { LC_ALL: 'en_US.UTF-8' } });
  return [...stdout.matchAll(/^\s*(\d+)\s+(\d+)\s+(.*)$/gm)].map((m) => ({ pid: Number(m[1]), parent: Number(m[2]), exe: m[3], line: m[3] }));
}

/** Of a list of processes: those that wait. `native`: the file of the Rust one. */
export function countWaiting(list, native, script = LAZY_MCP) {
  const busy = new Set(list.map((p) => p.parent));
  const [n, s] = [flat(native), flat(script)];
  const isRust = (p) => Boolean(n) && (process.platform === 'darwin' ? flat(p.exe).startsWith(`${n} `) || flat(p.exe) === n : flat(p.exe) === n);
  const rust = list.filter((p) => isRust(p) && !busy.has(p.pid)).length;
  // the Rust one has the script among its arguments as well; `--resume`: a bridge that has work
  const node = list.filter((p) => !isRust(p) && flat(p.line).includes(s) && !p.line.includes('--resume') && !busy.has(p.pid)).length;
  return { rust, node };
}

let last = null; // the newest count there is
/** { state: 'rust' | 'node' | 'failed' | 'off', rust, node, at, old }; `at` null: never counted. `old`: this time it could not be. */
export async function lazyStatus(cfg, { list = processes, now = Date.now } = {}) {
  const { file, why } = nativeLazy(cfg);
  const state = cfg?.mcp?.lazy === false ? 'off' : file ? 'rust' : why === 'failed' ? 'failed' : 'node';
  let old = false;
  try { last = { ...countWaiting(await list(), file ?? nativeLazy.path()), at: now() }; } catch { old = true; }
  return { state, rust: last?.rust ?? null, node: last?.node ?? null, at: last?.at ?? null, old };
}
