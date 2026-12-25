/*
 * Stopping an agent CLI together with everything it started (macOS, Linux; Windows has taskkill /T).
 * A signal reaches one process only, and the CLIs run commands in sessions of their own, so a
 * process group would miss them too: the tree is read from the system instead.
 *
 * Everyone is asked to stop (SIGTERM), then what is still there after a while is killed (SIGKILL).
 * When a parent goes, its children belong to nobody: they are remembered from before, with their
 * start time, so a number the system has given to another process since is never touched.
 */
import { execFile, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';

import { sameFile } from './fsx.mjs';

const GRACE_MS = 3000; // a CLI saves its session in this time
const POLL_MS = 200;
const LIST_MS = 20_000; // for Windows to list its processes (a busy computer needs many seconds); callers wait as long as they like

/** pid -> { parent, start } of every running process (those that ended but are not collected yet are left out). */
export function processTable() {
  const table = new Map();
  if (process.platform === 'linux') {
    for (const name of readdirSync('/proc')) {
      if (!/^\d+$/.test(name)) continue;
      try {
        const stat = readFileSync(`/proc/${name}/stat`, 'utf8');
        const f = stat.slice(stat.lastIndexOf(')') + 2).split(' '); // the name before it can hold anything
        if (f[0] !== 'Z' && f[0] !== 'X') table.set(Number(name), { parent: Number(f[1]), start: f[19] });
      } catch { /* ended meanwhile */ }
    }
    return table;
  }
  const { stdout } = spawnSync('/bin/ps', ['-A', '-o', 'pid=', '-o', 'ppid=', '-o', 'stat=', '-o', 'lstart='], { encoding: 'utf8', env: { LC_ALL: 'C' }, timeout: 5000 });
  for (const line of (stdout ?? '').split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.+?)\s*$/.exec(line);
    if (m && !m[3].startsWith('Z')) table.set(Number(m[1]), { parent: Number(m[2]), start: m[4] });
  }
  return table;
}

/** The members of one tree that are still running; new ones are found as long as their parent is there. */
function follow(root) {
  const known = new Map(); // pid -> start time
  let first = true;
  return () => {
    const table = processTable();
    if (first && table.has(root)) known.set(root, table.get(root).start);
    first = false;
    for (const [pid, start] of known) if (table.get(pid)?.start !== start) known.delete(pid);
    for (let size = -1; size !== known.size;) {
      size = known.size;
      for (const [pid, p] of table) if (known.has(p.parent) && pid !== process.pid) known.set(pid, p.start);
    }
    return [...known.keys()];
  };
}

/** How much earlier than it really was `at` may say a process started (ps on macOS gives whole seconds). */
export const START_SLACK_MS = process.platform === 'darwin' ? 1100 : 100;

/** The same on every system, with `at`: when each process started (ms since 1970). */
async function timedTable() {
  if (process.platform === 'win32') {
    const exe = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const script = "Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate | Where-Object CreationDate | ForEach-Object { '{0} {1} {2}' -f $_.ProcessId, $_.ParentProcessId, ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() }";
    const text = await new Promise((ok, fail) => {
      execFile(exe, ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: LIST_MS, maxBuffer: 8e6 }, (error, stdout) => (error ? fail(error) : ok(stdout)));
    });
    return new Map([...text.matchAll(/^(\d+) (\d+) (\d+)\r?$/gm)].map((m) => [Number(m[1]), { parent: Number(m[2]), start: m[3], at: Number(m[3]) }]));
  }
  const table = processTable();
  const boot = process.platform === 'linux' ? Date.now() - Number(readFileSync('/proc/uptime', 'utf8').split(' ')[0]) * 1000 : 0;
  for (const p of table.values()) p.at = boot ? boot + Number(p.start) * 10 : Date.parse(p.start); // /proc counts in 1/100 s
  return table;
}

/**
 * The processes below `root` (not itself): pid -> { start, at }. `known`: from an earlier call; those
 * still running count even when their parent is gone, as it is after a command was ended. The first
 * call also keeps `root` in it, with its start time: once root is gone, a process the system gives
 * its number to, and what that one starts, are never taken for root's.
 */
export async function processesBelow(root, known = new Map()) {
  const table = await timedTable();
  if (!table.size) throw new Error('No process list');
  return belowIn(table, root, known);
}

/** When each of these processes started (pid -> ms since 1970); one that is not there is left out. */
export async function startsOf(pids) {
  const table = await timedTable();
  if (!table.size) throw new Error('No process list');
  return new Map(pids.filter((pid) => table.has(pid)).map((pid) => [pid, table.get(pid).at]));
}

/** When this process started (ms since 1970); null when there is none with that number. */
export const startOf = async (pid) => (await startsOf([pid])).get(pid) ?? null;

/**
 * What these processes are, to tell one that is to be ended from another that has its number now:
 * pid -> { start, at, id, exe, args, line }. One that is not there is left out.
 * id: the moment it began as the system keeps it (on Linux with the start of the computer it counts from): it stays the
 * same as long as the process lives, and no other process with that number has it. exe: the file of the program, null
 * when it may not be read. args: its arguments one by one (Linux); line: its command line as one text (Windows, macOS),
 * where they cannot be taken apart for sure. Throws when the processes cannot be listed: that is not 'there is none'.
 */
export async function identify(pids) {
  const want = [...new Set(pids)].filter((p) => Number.isSafeInteger(p) && p > 0);
  const out = new Map();
  if (!want.length) return out;
  if (process.platform === 'win32') {
    const exe = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    // texts go as base64: a path may hold any letter, and a command line a line break
    const script = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; $b = { param($s) [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]$s)) }; `
      + `Get-CimInstance Win32_Process -Filter "${want.map((p) => `ProcessId=${p}`).join(' OR ')}" -Property ProcessId,CreationDate,ExecutablePath,CommandLine -ErrorAction Stop | Where-Object CreationDate | `
      + "ForEach-Object { '{0} {1} {2} {3}' -f $_.ProcessId, ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds(), (& $b $_.ExecutablePath), (& $b $_.CommandLine) }; 'end'";
    const text = await new Promise((ok, fail) => {
      execFile(exe, ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: LIST_MS, maxBuffer: 8e6 }, (error, stdout) => (error ? fail(error) : ok(stdout)));
    });
    if (!/(^|\n)end\s*$/.test(text)) throw new Error('No process list');
    const said = (b) => Buffer.from(b, 'base64').toString('utf8') || null;
    for (const m of text.matchAll(/^(\d+) (\d+) (\S*) (\S*)\r?$/gm)) out.set(Number(m[1]), { start: m[2], at: Number(m[2]), id: m[2], exe: said(m[3]), args: null, line: said(m[4]) });
    return out;
  }
  const table = await timedTable();
  if (!table.size) throw new Error('No process list');
  if (process.platform === 'linux') {
    const boot = readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
    for (const pid of want) {
      const p = table.get(pid);
      if (!p) continue;
      let [args, exe] = [null, null];
      try { args = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0'); if (args.at(-1) === '') args.pop(); } catch { /* not ours to read */ }
      try { exe = readlinkSync(`/proc/${pid}/exe`); } catch { /* not ours to read */ }
      // it may have ended meanwhile, and what was read be of another that got its number
      let still = null;
      try { const stat = readFileSync(`/proc/${pid}/stat`, 'utf8'); still = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]; } catch { /* gone */ }
      if (still === p.start) out.set(pid, { start: p.start, at: p.at, id: `${boot}:${p.start}`, exe, args, line: null });
    }
    return out;
  }
  // A name or a command line is asked for in UTF-8: in the C locale ps writes each letter outside ASCII as an escape
  // (\M-…), and a folder with such a letter in its name is then never found in them. The start stays in C: it is
  // compared with the one of the table above.
  const ps = (field, locale = 'C') => {
    const { stdout } = spawnSync('/bin/ps', ['-ww', '-p', want.join(','), '-o', 'pid=', '-o', `${field}=`], { encoding: 'utf8', env: { LC_ALL: locale }, timeout: 5000 });
    return new Map([...(stdout ?? '').matchAll(/^\s*(\d+) (.*)$/gm)].map((m) => [Number(m[1]), m[2].trim()]));
  };
  const [exes, lines, still] = [ps('comm', 'en_US.UTF-8'), ps('command', 'en_US.UTF-8'), ps('lstart')];
  for (const pid of want) {
    const p = table.get(pid);
    if (p && still.get(pid) === p.start) out.set(pid, { start: p.start, at: p.at, id: p.start, exe: exes.get(pid) || null, args: null, line: lines.get(pid) || null });
  }
  return out;
}

/** Is this text one of the process's arguments, whole, never a part of a longer one? null: its arguments cannot be read. */
export function hasArg(p, text) {
  if (p.args) return p.args.includes(text);
  if (!p.line) return null;
  const edge = (c) => c === undefined || /[\s"]/.test(c);
  for (let i = p.line.indexOf(text); i >= 0; i = p.line.indexOf(text, i + 1)) if (edge(p.line[i - 1]) && edge(p.line[i + text.length])) return true;
  return false;
}

/** Is this file the program the process runs? null: that cannot be read. */
export function runsFile(p, file) {
  if (!p.exe) return null;
  return p.exe === file || sameFile(p.exe, file);
}

/** The same from a list already read. */
export function belowIn(table, root, known = new Map(), self = process.pid) {
  if (!known.has(root)) known.set(root, table.get(root) ?? { start: null }); // not there at the first look: never trusted later
  const top = table.get(root)?.start === known.get(root).start ? table.get(root) : undefined;
  const found = new Map();
  for (const [pid, k] of known) if (pid !== root && table.get(pid)?.start === k.start) found.set(pid, table.get(pid));
  for (let size = -1; size !== found.size;) {
    size = found.size;
    for (const [pid, p] of table) {
      const parent = p.parent === root ? top : found.get(p.parent);
      // a parent younger than its child is another process that got the number later
      if (pid !== root && pid !== self && parent && parent.at <= p.at + 1000) found.set(pid, p);
    }
  }
  return found;
}

/** End these at once (pids just seen by processesBelow). */
export function endNow(pids) {
  signal(pids, 'SIGKILL');
}

function signal(pids, name) {
  for (const pid of pids) try { process.kill(pid, name); } catch { /* gone, or not ours */ }
}

const stopping = new Map(); // pid -> { alive, done }

/** Stop `pid` and everything below it. Resolves when all are gone, or were killed. */
export function stopTree(pid, { graceMs = GRACE_MS } = {}) {
  if (stopping.has(pid)) return stopping.get(pid).done;
  const alive = follow(pid);
  const asked = new Set();
  const ask = () => {
    const now = alive();
    signal(now.filter((p) => !asked.has(p)), 'SIGTERM'); // the CLI first: it must not go on when a command ends
    for (const p of now) asked.add(p);
    return now.length;
  };
  const done = (async () => {
    const until = performance.now() + graceMs;
    while (ask() && performance.now() < until) await new Promise((ok) => setTimeout(ok, POLL_MS));
    // once more: one of them may have started another just before it was killed
    for (let i = 0; i < 5; i += 1) {
      const left = alive();
      if (!left.length) break;
      signal(left, 'SIGKILL');
      await new Promise((ok) => setTimeout(ok, 20));
    }
  })().catch(() => {}).finally(() => stopping.delete(pid));
  stopping.set(pid, { alive, done });
  return done;
}

/** Everything being stopped right now is gone (ACVX quitting). */
export async function treesStopped() {
  await Promise.all([...stopping.values()].map((s) => s.done));
}

/** Ask a whole tree to stop, without waiting: for when the program is ending itself. */
export function signalTree(pid) {
  signal(follow(pid)(), 'SIGTERM');
}

process.once('exit', () => {
  for (const s of stopping.values()) signal(s.alive(), 'SIGKILL'); // no time left to wait
});
