/*
 * Stopping an agent CLI together with everything it started (macOS, Linux; Windows has taskkill /T).
 * A signal reaches one process only, and the CLIs run commands in sessions of their own, so a
 * process group would miss them too: the tree is read from the system instead.
 *
 * Everyone is asked to stop (SIGTERM), then what is still there after a while is killed (SIGKILL).
 * When a parent goes, its children belong to nobody: they are remembered from before, with their
 * start time, so a number the system has given to another process since is never touched.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';

const GRACE_MS = 3000; // a CLI saves its session in this time
const POLL_MS = 200;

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
    const until = Date.now() + graceMs;
    while (ask() && Date.now() < until) await new Promise((ok) => setTimeout(ok, POLL_MS));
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
