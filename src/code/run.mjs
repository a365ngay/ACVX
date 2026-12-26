/* One run of an agent's code: starts sandbox.mjs, answers what it asks (files.mjs), and gives what came out as text. */
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { projectCalls } from './files.mjs';

const SANDBOX = join(dirname(fileURLToPath(import.meta.url)), 'sandbox.mjs');
export const OUT_MAX = 30_000; // characters the agent gets back
const CODE_MAX = 100_000;
const LINE_MAX = 16 * 1024 * 1024;
const TIME_MS = 60_000;

const cut = (s) => (s.length <= OUT_MAX ? s : `${s.slice(0, OUT_MAX)}\n[${s.length - OUT_MAX} more characters were cut off. Return less: filter or summarize in the code.]`);

/** Resolves with { text, error }. Never rejects. */
export function runCode(root, code, { timeMs = TIME_MS, signal } = {}) {
  if (typeof code !== 'string' || !code.trim()) return Promise.resolve({ error: true, text: 'code is missing.' });
  if (code.length > CODE_MAX) return Promise.resolve({ error: true, text: `The code is too long (at most ${CODE_MAX} characters).` });
  if (signal?.aborted) return Promise.resolve({ error: true, text: 'Stopped.' });
  return new Promise((resolve) => {
    const calls = projectCalls(root);
    const child = spawn(process.execPath, ['--permission', `--allow-fs-read=${SANDBOX}`, '--disallow-code-generation-from-strings', '--frozen-intrinsics',
      '--experimental-vm-modules', '--no-warnings', '--max-old-space-size=512', SANDBOX], {
      cwd: dirname(SANDBOX), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
      env: process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}, // Node does not start on Windows without it
    });
    const logs = [];
    let logged = 0;
    let buffer = '';
    let stderr = '';
    let ended = false;
    let queue = Promise.resolve();
    const end = (error, last) => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      child.kill('SIGKILL');
      resolve({ error, text: cut([...logs, last].filter(Boolean).join('\n')) || '(no output: return a value or use console.log)' });
    };
    const stop = () => end(true, 'Stopped.');
    const timer = setTimeout(() => end(true, `Stopped: the code ran longer than ${timeMs / 1000} seconds.`), timeMs);
    signal?.addEventListener('abort', stop, { once: true });

    const take = async (m) => {
      if (ended) return;
      if (typeof m.log === 'string') { if (logged <= OUT_MAX) logs.push(m.log); logged += m.log.length; return; }
      if (typeof m.done === 'string') { end(false, m.done); return; }
      if (typeof m.failed === 'string') { end(true, m.failed); return; }
      let answer;
      try {
        if (!Object.hasOwn(calls, m.call)) throw new Error(`There is no ${m.call}.`);
        answer = { id: m.id, value: await calls[m.call](m.args ?? {}) };
      } catch (e) { answer = { id: m.id, error: String(e.message || e) }; }
      if (!ended) child.stdin.write(`${JSON.stringify(answer)}\n`);
    };
    child.stdout.setEncoding('utf8').on('data', (d) => {
      if (ended) return;
      buffer += d;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      if (buffer.length > LINE_MAX) { end(true, 'Stopped: too much output at once.'); return; }
      for (const line of lines) {
        let m;
        try { m = JSON.parse(line); } catch { continue; }
        if (m && typeof m === 'object') queue = queue.then(() => take(m));
      }
    });
    child.stderr.setEncoding('utf8').on('data', (d) => { if (stderr.length < 4000) stderr += d; });
    child.stdin.on('error', () => {}); // it is over: 'close' tells
    child.on('error', (e) => end(true, `The code could not be run: ${e.message}`));
    child.on('close', () => { queue.then(() => end(true, /out of memory|allocation failed/i.test(stderr) ? 'Stopped: the code used too much memory.' : `The code could not be run. ${stderr.slice(0, 500)}`)); });
    child.stdin.write(`${JSON.stringify({ code, timeMs })}\n`);
  });
}
