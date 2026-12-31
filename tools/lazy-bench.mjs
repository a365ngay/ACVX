#!/usr/bin/env node
/*
 * What the two stand-ins for MCP servers cost while they wait, and what the first call costs: node tools/lazy-bench.mjs
 * [--rounds 5] [--wait 60] [--sizes 1,14,35]. Both kinds run at the same time, so that whatever else the computer does
 * meets both. The server behind them is a stand-in: as quick as Node starts, or one that needs 700 ms, as npx ones do.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { LAZY_MCP, nativeLazy } from '../src/lazy-config.mjs';

const arg = (name, or) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? or : process.argv[i + 1]; };
const [rounds, wait, sizes] = [Number(arg('rounds', 5)), Number(arg('wait', 60)), String(arg('sizes', '1,14,35')).split(',').map(Number)];
const { file } = nativeLazy({});
if (!file) throw new Error('Build native/lazy-mcp first (native/README.md)');
const dir = mkdtempSync(join(tmpdir(), 'lazy-bench-'));
const server = join(dir, 'server.mjs');
writeFileSync(server, `await new Promise((r) => setTimeout(r, Number(process.argv[2]))); let b = ''; const out = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n');
process.stdin.on('data', (d) => { b += d; let i; while ((i = b.indexOf('\\n')) >= 0) { const m = JSON.parse(b.slice(0, i)); b = b.slice(i + 1); if (m.id !== undefined) out({ id: m.id, result: m.method === 'initialize' ? { protocolVersion: '1', capabilities: {} } : m.method === 'tools/list' ? { tools: [] } : { content: [] } }); } });
process.stdin.on('end', () => process.exit(0));`);
const cache = join(dir, 'cache.json');
writeFileSync(cache, JSON.stringify({ init: { protocolVersion: '1', capabilities: {} }, tools: [] }));

function open(kind, slow) {
  const args = [LAZY_MCP, cache, process.execPath, server, String(slow)];
  const p = spawn(kind === 'rust' ? file : process.execPath, kind === 'rust' ? [process.execPath, ...args.slice(0, 2), '--direct', '3', ...args.slice(2), ...args.slice(2)] : args, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  let b = ''; const asked = new Map(); let id = 0; let answers = 0;
  p.stdout.on('data', (d) => { b += d; let i; while ((i = b.indexOf('\n')) >= 0) { const m = JSON.parse(b.slice(0, i)); b = b.slice(i + 1); if (m.id !== undefined) { answers += 1; asked.get(m.id)?.(m); } } });
  const gone = new Promise((ok) => { p.on('exit', ok); });
  return { kind, slow, pid: p.pid, ask: (method) => new Promise((ok) => { id += 1; asked.set(id, ok); p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params: {} })}\n`); }), answers: () => answers, end: () => { p.stdin.end(); return gone; } };
}
/** pid -> { own, rss } in bytes; `own`: private bytes (Windows), Private_* of smaps_rollup (Linux); none on macOS. */
function memory(pids) {
  if (process.platform === 'win32') {
    const { stdout } = spawnSync('powershell.exe', ['-NoProfile', '-Command', `Get-Process -Id ${pids.join(',')} | ForEach-Object { '{0} {1} {2}' -f $_.Id, $_.PrivateMemorySize64, $_.WorkingSet64 }`], { encoding: 'utf8' });
    return new Map([...stdout.matchAll(/^(\d+) (\d+) (\d+)/gm)].map((m) => [Number(m[1]), { own: Number(m[2]), rss: Number(m[3]) }]));
  }
  if (process.platform === 'linux') return new Map(pids.map((pid) => { const s = readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'); const kb = (re) => [...s.matchAll(re)].reduce((n, m) => n + Number(m[1]) * 1024, 0); return [pid, { own: kb(/^Private_\w+:\s+(\d+)/gm), rss: kb(/^Rss:\s+(\d+)/gm) }]; }));
  const { stdout } = spawnSync('/bin/ps', ['-o', 'pid=,rss=', '-p', pids.join(',')], { encoding: 'utf8' });
  return new Map([...stdout.matchAll(/^\s*(\d+)\s+(\d+)/gm)].map((m) => [Number(m[1]), { own: null, rss: Number(m[2]) * 1024 }]));
}
const at = (list, q) => { const s = [...list].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)]; };
const rows = [];
const calls = { node: { 0: [], 700: [] }, rust: { 0: [], 700: [] } };
let wrong = 0;
for (let r = 0; r < rounds; r += 1) {
  const groups = sizes.flatMap((n) => ['node', 'rust'].map((kind) => ({ n, kind, all: Array.from({ length: n }, (_, i) => open(kind, i % 2 ? 700 : 0)) })));
  if (r % 2) groups.reverse();
  await Promise.all(groups.flatMap((g) => g.all.map(async (x) => { await x.ask('initialize'); await x.ask('tools/list'); })));
  await new Promise((ok) => { setTimeout(ok, wait * 1000); });
  const mem = memory(groups.flatMap((g) => g.all.map((x) => x.pid)));
  for (const g of groups) rows.push({ n: g.n, kind: g.kind, own: g.all.reduce((s, x) => s + (mem.get(x.pid)?.own ?? NaN), 0), rss: g.all.reduce((s, x) => s + (mem.get(x.pid)?.rss ?? NaN), 0) });
  // one of each kind in turn, so that neither has the quieter moment
  const all = { node: groups.filter((g) => g.kind === 'node').flatMap((g) => g.all), rust: groups.filter((g) => g.kind === 'rust').flatMap((g) => g.all) };
  for (let i = 0; i < all.node.length; i += 1) for (const kind of i % 2 ? ['rust', 'node'] : ['node', 'rust']) { const x = all[kind][i]; const t = performance.now(); await x.ask('tools/call'); calls[kind][x.slow].push(performance.now() - t); }
  const open2 = [...all.node, ...all.rust];
  await Promise.all(open2.map((x) => x.end()));
  wrong += open2.filter((x) => x.answers() !== 3).length;
}
const mb = (v) => Math.round(v / 1e5) / 10;
const out = { system: `${process.platform} ${process.arch}`, node: process.version, rounds, wait, wrong, memory: sizes.map((n) => { const of = (kind, k) => at(rows.filter((x) => x.n === n && x.kind === kind).map((x) => x[k]), 0.5); return { n, ownMB: { node: mb(of('node', 'own')), rust: mb(of('rust', 'own')) }, less: `${Math.round(100 * (1 - of('rust', 'own') / of('node', 'own')))}%`, rssMB: { node: mb(of('node', 'rss')), rust: mb(of('rust', 'rss')) } }; }),
  firstCall: [0, 700].map((s) => ({ server: `${s} ms`, n: calls.node[s].length, p50: { node: Math.round(at(calls.node[s], 0.5)), rust: Math.round(at(calls.rust[s], 0.5)) }, p90: { node: Math.round(at(calls.node[s], 0.9)), rust: Math.round(at(calls.rust[s], 0.9)) }, moreP90: `${Math.round(100 * (at(calls.rust[s], 0.9) / at(calls.node[s], 0.9) - 1))}%` })) };
console.log(JSON.stringify(out, null, 1));
rmSync(dir, { recursive: true, force: true });
