/*
 * Memory of long turns, without an agent or an account: 4 turns at once, each followed by 3 pages
 * (one reads, one reads slowly, one never). The same workload repeats; the log and follower are real.
 *
 *   node --expose-gc tools/stream-soak.mjs [--minutes 1] [--events 100000] [--log path/to/turn-log.mjs --follower path/to/follower.mjs]
 *
 * Eight hours: --minutes 480. Prints one JSON line per round and a summary; keeps nothing.
 */
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const load = (name, own) => import(arg(name) ? pathToFileURL(resolve(arg(name))).href : new URL(own, import.meta.url).href);
const { createTurnLog } = await load('log', '../src/web/turn-log.mjs');
const { followPage } = await load('follower', '../src/web/follower.mjs');
const N = Number(arg('events', 100_000));
const until = Date.now() + Number(arg('minutes', 1)) * 60_000;
const dir = mkdtempSync(join(tmpdir(), 'acvx-soak-'));
const MB = (n) => Math.round(n / 1048576 * 10) / 10;

function page(every) {
  let full = false; let text = 0;
  const res = new EventEmitter();
  return Object.assign(res, {
    got: () => text,
    write(s) { for (const l of s.split('\n')) if (l.startsWith('{"type":"text"')) text += JSON.parse(l).text.length; full = every !== 1; return !full; },
    read() { if (full) { full = false; res.emit('drain'); } }, every, end() {}, destroy() {},
  });
}

async function round(no) {
  let peak = 0; const pools = { events: 0, head: 0, file: 0 }; const started = performance.now(); let text = 0;
  const turns = Array.from({ length: 4 }, (_, k) => {
    const turn = { log: createTurnLog([{ type: 'user', text: 'x' }], undefined, { file: join(dir, `${no}-${k}`) }), draft: { no: 0, text: '' } };
    const pages = [page(1), page(40), page(Infinity)];
    return { turn, pages, follow: pages.map((p) => followPage(p, turn)) };
  });
  for (let i = 0; i < N; i += 1) {
    for (const { turn, pages, follow } of turns) {
      if (i % 2) turn.log.add({ type: 'text', text: `Đoạn ${i}: ${'chữ '.repeat(60)}` });
      else turn.log.add({ type: i % 4 ? 'tool' : 'tool-end', id: `t${i >> 2}`, name: 'Read', output: 'x'.repeat(i % 4 ? 0 : 400) });
      if (i % 50 === 0) for (const f of follow) f.pump();
      if (i % 500 === 0) for (const p of pages) if (i % (p.every * 500) === 0) p.read();
    }
    if (i % 2) text += `Đoạn ${i}: `.length + 240;
    if (i % 2000 === 0) {
      const rss = process.memoryUsage().rss; peak = Math.max(peak, rss);
      for (const { turn } of turns) for (const k in pools) pools[k] = Math.max(pools[k], turn.log.size?.[k] ?? 0);
      await new Promise((ok) => setImmediate(ok));
    }
  }
  for (const { follow } of turns) for (const f of follow) f.pump();
  const whole = turns.every(({ pages }) => pages[0].got() === text);
  globalThis.gc?.();
  const held = process.memoryUsage().heapUsed;
  for (const { turn } of turns) turn.log.close?.();
  return { round: no, seconds: Math.round((performance.now() - started) / 100) / 10, peakRssMB: MB(peak), heapHeldMB: MB(held), poolsMB: Object.fromEntries(Object.entries(pools).map(([k, v]) => [k, MB(v)])), replyWhole: whole };
}

// Only numbers, in room taken beforehand: a list of results that grows for eight hours would itself be the growth measured
const rss = new Float64Array(200_000);
let rounds = 0;
let broken = 0;
try {
  do {
    const row = await round(rounds);
    globalThis.gc?.();
    row.heapAfterMB = MB(process.memoryUsage().heapUsed); row.rssAfterMB = MB(process.memoryUsage().rss);
    if (!row.replyWhole) broken += 1;
    rss[rounds] = row.rssAfterMB; rounds += 1;
    console.log(JSON.stringify(row));
  } while (Date.now() < until && rounds < rss.length);
} finally { rmSync(dir, { recursive: true, force: true }); }
const percent = (from, to) => Math.round((to / from - 1) * 1000) / 10;
const middle = (from, to) => rss.slice(from, to).sort()[(to - from) >> 1];
const tenth = Math.floor(rounds / 10);
console.log(JSON.stringify({
  rounds, broken, turns: 4, pages: 3, events: N, node: process.version, platform: process.platform,
  // from the second round, which is mostly Node still warming up, and from the first tenth of the run to the last
  ...(rounds > 2 ? { rssGrowthPercent: percent(rss[1], rss[rounds - 1]) } : {}),
  ...(tenth ? { rssGrowthTenthsPercent: percent(middle(0, tenth), middle(rounds - tenth, rounds)) } : {}),
}));
