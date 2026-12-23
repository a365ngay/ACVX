/*
 * What the copies of the chats cost (src/chat-copies.mjs), on this computer and with made-up chats: the time to add what
 * was said to a chat with and without them, the bytes written for them, the time to restore, and the memory.
 *
 *   node tools/chat-copies-bench.mjs [--chats 100] [--messages 1000] [--turns 400] [--runs 3]
 *
 * It works in a temporary folder of its own, starts no agent and calls nobody.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const arg = (name, or) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? Number(process.argv[i + 1]) : or; };
const [CHATS, MESSAGES, TURNS, RUNS] = [arg('chats', 100), arg('messages', 1000), arg('turns', 400), arg('runs', 3)];
const mode = process.env.BENCH_MODE;

if (!mode) {
  const rows = [];
  for (let run = 1; run <= RUNS; run += 1) for (const which of run % 2 ? ['without', 'with'] : ['with', 'without']) { // the order changes, so that a warm disk helps neither
    const home = mkdtempSync(join(tmpdir(), 'acvx-copies-bench-'));
    try {
      const r = spawnSync(process.execPath, ['--no-warnings', fileURLToPath(import.meta.url), ...process.argv.slice(2)], { env: { ...process.env, BENCH_MODE: which, ACM_HOME: home }, encoding: 'utf8' });
      if (r.status !== 0) { console.error(r.stderr); process.exit(1); }
      rows.push({ run, copies: which, ...JSON.parse(r.stdout) });
    } finally { rmSync(home, { recursive: true, force: true }); }
  }
  console.table(rows);
  const mid = (which, key) => rows.filter((r) => r.copies === which).map((r) => r[key]).sort((a, b) => a - b)[RUNS >> 1];
  for (const key of ['p50', 'p95', 'p99', 'rssMB']) console.log(`${key}: ${mid('without', key)} -> ${mid('with', key)} (${((mid('with', key) / mid('without', key) - 1) * 100).toFixed(1)}%)`);
} else {
  const { appendChatTranscript, chatPaths, createChat } = await import('../src/chats.mjs');
  const { createCopies, readCopy } = await import('../src/chat-copies.mjs');
  const { mkdirSync, statSync } = await import('node:fs');
  const cfg = { hub: join(process.env.ACM_HOME, 'hub'), chatCopies: { on: mode === 'with' } };
  mkdirSync(cfg.hub, { recursive: true });
  const words = Array.from({ length: 4000 }, (_, i) => (i * 2654435761 >>> 0).toString(36));
  const said = (n, at) => Array.from({ length: n }, (_, i) => ({ ts: new Date(1.7e12 + (at + i) * 1000).toISOString(), role: (at + i) % 2 ? 'assistant' : 'user', text: Array.from({ length: 80 }, (__, k) => words[((at + i) * 31 + k * 17) % 4000]).join(' ') }));
  const ids = Array.from({ length: CHATS }, () => createChat(cfg, { cwd: cfg.hub }).id);
  for (const id of ids) appendChatTranscript(cfg, id, said(MESSAGES, 0));
  const copies = createCopies({ cfg: () => cfg });
  const t0 = performance.now();
  await copies.tick();
  const first = performance.now() - t0;
  const before = mode === 'with' ? (await copies.view()).wrote : 0;
  // turns that end one after the other, in chats of all sizes: each adds a question and an answer
  const took = [];
  let added = 0;
  for (let i = 0; i < TURNS; i += 1) {
    const id = ids[(i * 7) % ids.length];
    const was = statSync(chatPaths(cfg, id).transcript).size;
    const t = performance.now();
    appendChatTranscript(cfg, id, said(2, MESSAGES + i * 2));
    took.push(performance.now() - t);
    added += statSync(chatPaths(cfg, id).transcript).size - was;
    copies.touched(id);
    await new Promise((ok) => { setTimeout(ok, 5); }); // the copy is still at work when the next one comes
  }
  await copies.close();
  took.sort((a, b) => a - b);
  const at = (q) => Number(took[Math.floor(took.length * q)].toFixed(2));
  const out = { p50: at(0.5), p95: at(0.95), p99: at(0.99), rssMB: Math.round(process.memoryUsage.rss() / 1e6) };
  if (mode === 'with') {
    const v = await copies.view();
    const t = performance.now();
    let back = 0;
    for (const id of ids) back += (await readCopy(cfg, id)).messages;
    Object.assign(out, { firstMs: Math.round(first), chatsMB: Math.round(ids.reduce((s, id) => s + statSync(chatPaths(cfg, id).transcript).size, 0) / 1e5) / 10, copiesMB: Math.round(v.bytes / 1e5) / 10, addedKB: Math.round(added / 1e3), writtenKB: Math.round((v.wrote - before) / 1e3), restoreMs: Math.round(performance.now() - t), restored: back, waiting: v.waiting });
  }
  process.stdout.write(JSON.stringify(out));
}
