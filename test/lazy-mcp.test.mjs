import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { LAZY_MCP, NATIVE_LAZY, configuredServers, lazyServers, mcpStamp, nativeLazy } from '../src/lazy-config.mjs';
import { realCommand } from '../src/lazy-mcp.mjs';
import { countWaiting, lazyStatus, processes } from '../src/lazy-status.mjs';

const dir = mkdtempSync(join(tmpdir(), 'acm-lazy-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const marker = join(dir, 'started.txt');
// a real MCP server that notes each start; tool "echo" answers with its argument
const server = join(dir, 'server.mjs');
writeFileSync(server, `
import { appendFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(marker)}, 'x');
let buf = '';
const out = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n');
process.stdin.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
  if (m.method === 'initialize') out({ id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'real', version: '1' }, instructions: 'use echo' } });
  else if (m.method === 'tools/list') out({ id: m.id, result: { tools: [{ name: 'echo', inputSchema: { type: 'object' } }] } });
  else if (m.method === 'tools/call') out({ id: m.id, result: { content: [{ type: 'text', text: 'echo:' + m.params.arguments.v }] } });
  else if (m.id !== undefined) out({ id: m.id, result: {} }); } });
`);

/** Runs the stand-in as Claude would and talks to it. */
function client(cache, native = false, direct = []) {
  const args = [LAZY_MCP, cache, ...direct, process.execPath, server];
  const p = spawn(native ? NATIVE_LAZY : process.execPath, native ? [process.execPath, ...args] : args, { stdio: ['pipe', 'pipe', 'inherit'] });
  let buf = '';
  const waiting = new Map();
  const notes = [];
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); if (m.id !== undefined) waiting.get(m.id)?.(m); else notes.push(m); } });
  let n = 0;
  const ask = (method, params) => new Promise((r) => { const id = ++n; waiting.set(id, r); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  const notify = (method) => p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method }) + '\n');
  const end = () => new Promise((r) => { p.on('exit', r); p.stdin.end(); });
  return { ask, notify, end, notes };
}
const starts = () => (existsSync(marker) ? readFileSync(marker, 'utf8').length : 0);
const handshake = async (c) => {
  const init = await c.ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  c.notify('notifications/initialized');
  return { init, tools: await c.ask('tools/list', {}) };
};

test('lazy-mcp: first run passes through and fills the cache; later runs start the server only on a call', async () => {
  const cache = join(dir, 'cache.json');
  const a = client(cache);
  const first = await handshake(a);
  assert.equal(first.tools.result.tools[0].name, 'echo');
  assert.equal(starts(), 1, 'no cache yet: the server runs');
  await a.end();
  assert.ok(existsSync(cache), 'its answers were kept');

  const b = client(cache);
  const second = await handshake(b);
  assert.deepEqual(second.tools.result.tools, first.tools.result.tools, 'same tools, from the cache');
  assert.equal(second.init.result.instructions, 'use echo');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(starts(), 1, 'the agent used nothing: no server');
  const call = await b.ask('tools/call', { name: 'echo', arguments: { v: 'hi' } });
  assert.equal(call.result.content[0].text, 'echo:hi', 'the call reached the real server');
  assert.equal(starts(), 2);
  const again = await b.ask('tools/call', { name: 'echo', arguments: { v: 'two' } });
  assert.equal(again.result.content[0].text, 'echo:two', 'then straight through');
  assert.equal(starts(), 2, 'started once');
  assert.equal(b.notes.filter((m) => m.method === 'notifications/tools/list_changed').length, 0, 'tools did not change');
  await b.end();
});

const DIRECT = ['--direct', '2', process.execPath, server];
for (const [how, direct] of [['through Node', []], ['by itself', DIRECT], ['by itself, but there is no such program: through Node', ['--direct', '1', join(dir, 'no such program')]]])
test(`native lazy: corrupt cache, cached startup and concurrent handoff, ${how}`, { skip: !existsSync(NATIVE_LAZY), timeout: 15000 }, async () => {
  const cache = join(dir, `native đường ${how.length}.json`);
  writeFileSync(cache, '{');
  const initial = starts();
  const a = client(cache, true, direct);
  try { await handshake(a); } finally { await a.end(); }
  const b = client(cache, true, direct);
  try {
    assert.equal((await handshake(b)).tools.result.tools[0].name, 'echo');
    assert.equal(starts(), initial + 1);
    assert.deepEqual((await b.ask('resources/templates/list', {})).result, { resourceTemplates: [] });
    const replies = await Promise.all(['one', 'two'].map(v => b.ask('tools/call', { name: 'echo', arguments: { v } })));
    assert.deepEqual(replies.map(r => r.result.content[0].text), ['echo:one', 'echo:two']);
    await b.ask('ping', {});
    assert.equal(b.notes.length, 0);
    assert.equal(starts(), initial + 2);
  } finally { await b.end(); }
});

test('lazy-mcp: npx servers run their local copy; other commands resolve as before', () => {
  assert.deepEqual(realCommand(process.execPath, ['a.js']), { command: process.execPath, args: ['a.js'] });
  const viaCmd = realCommand('cmd', ['/c', 'npx', '-y', 'acm-surely-not-installed-pkg@latest', '--x']);
  assert.ok(viaCmd.args.includes('acm-surely-not-installed-pkg@latest') && viaCmd.args.at(-1) === '--x');
});

test('lazy-config: the account\'s stdio servers for a folder, minus disabled, http and acm\'s own', () => {
  const home = mkdtempSync(join(dir, 'acm-lazy-home-'));
  const folder = join(home, 'proj');
  writeFileSync(join(home, '.claude.json'), JSON.stringify({
    mcpServers: {
      jira: { type: 'stdio', command: 'uvx', args: ['mcp-atlassian'], env: { K: 'v' } },
      web: { type: 'http', url: 'https://x' },
      off: { command: 'npx', args: ['x'] },
      own: { command: process.execPath, args: [join(LAZY_MCP, '..', 'desktop-mcp.mjs')] },
    },
    projects: { [folder.replace(/\\/g, '/')]: { mcpServers: { local: { command: 'node', args: ['l.js'] } }, disabledMcpServers: ['off'] } },
  }));
  const profile = { name: 'p', provider: 'claude', home };
  assert.deepEqual(Object.keys(configuredServers(profile, folder)).sort(), ['jira', 'local', 'own']);
  const env = { ...process.env, ACM_HOME: join(home, 'acm') };
  const lazy = lazyServers({ mcp: { nativeLazy: false } }, profile, folder, env);
  assert.equal(lazyServers({}, profile, folder, env).jira.command, existsSync(NATIVE_LAZY) ? NATIVE_LAZY : process.execPath);
  assert.deepEqual(Object.keys(lazy).sort(), ['jira', 'local'], "acm's own server is not wrapped");
  assert.equal(lazy.jira.args[0], LAZY_MCP);
  assert.deepEqual(lazy.jira.args.slice(2), ['uvx', 'mcp-atlassian']);
  assert.deepEqual(lazy.jira.env, { K: 'v' }, 'its env goes along');
  assert.ok(!lazy.jira.args[1].includes('v'.repeat(3)));
  assert.deepEqual(lazyServers({ mcp: { lazy: false } }, profile, folder, env), {});
  assert.deepEqual(Object.keys(lazyServers({ mcp: { eager: ['jira'] } }, profile, folder, env)), ['local']);
});

test('lazy-config: the stamp follows the MCP settings of the folder and nothing else in .claude.json', () => {
  const home = mkdtempSync(join(dir, 'acm-stamp-home-'));
  const folder = join(home, 'proj');
  const key = folder.replace(/\\/g, '/');
  const profile = { name: 'p', provider: 'claude', home };
  const write = (j) => writeFileSync(join(home, '.claude.json'), JSON.stringify(j));
  assert.equal(mcpStamp(profile, folder), null, 'no file: nothing to compare with');
  const base = { numStartups: 1, mcpServers: { jira: { command: 'uvx', args: ['x'] } }, projects: { [key]: { lastCost: 1 } } };
  write(base);
  const first = mcpStamp(profile, folder);
  assert.match(first, /^[0-9a-f]{64}$/);
  write({ ...base, numStartups: 2, projects: { [key]: { lastCost: 9 }, '/another': { mcpServers: { x: { command: 'x' } } } } });
  assert.equal(mcpStamp(profile, folder), first, 'what claude writes at every run, and another folder, do not count');
  // acm's own server gets no stand-in: the stamp alone tells a kept claude that it is there now
  write({ ...base, mcpServers: { ...base.mcpServers, desktop: { command: process.execPath, args: [join(LAZY_MCP, '..', 'desktop-mcp.mjs')] } } });
  assert.notEqual(mcpStamp(profile, folder), first);
  write({ ...base, mcpServers: { ...base.mcpServers, web: { type: 'http', url: 'https://x' } } });
  assert.notEqual(mcpStamp(profile, folder), first, 'a server that runs no process here counts too');
  write({ ...base, projects: { [key]: { disabledMcpServers: ['jira'] } } });
  assert.notEqual(mcpStamp(profile, folder), first, 'one turned off in this folder');
});

test('the Rust stand-in is used only when it runs here; else the Node one, and why is known', () => {
  const [bad, gone] = [join(dir, process.platform === 'win32' ? 'bad.exe' : 'bad'), join(dir, 'gone')];
  writeFileSync(bad, 'not a program', { mode: 0o755 });
  assert.deepEqual(nativeLazy({}, [gone]), { file: null, why: 'missing' });
  assert.deepEqual(nativeLazy({}, [gone, bad]), { file: null, why: 'failed' });
  // a program that runs, but is something else
  assert.deepEqual(nativeLazy({}, [process.execPath]), { file: null, why: 'failed' });
  assert.deepEqual(nativeLazy({ mcp: { nativeLazy: false } }, [process.execPath]), { file: null, why: 'off' });
  if (existsSync(NATIVE_LAZY)) assert.deepEqual(nativeLazy({}, [bad, NATIVE_LAZY]), { file: NATIVE_LAZY });
});

test('native lazy: when its Node cannot be started the one who asks is told, once', { skip: !existsSync(NATIVE_LAZY), timeout: 15000 }, async () => {
  const cache = join(dir, 'told đường.json');
  writeFileSync(cache, JSON.stringify({ init: { protocolVersion: '2025-06-18', capabilities: {} }, tools: [] }));
  const p = spawn(NATIVE_LAZY, [join(dir, 'no-node'), LAZY_MCP, cache, 'x'], { stdio: ['pipe', 'pipe', 'ignore'] });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stdin.write('{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{}}\n');
  assert.equal(await new Promise((ok) => { p.on('close', ok); }), 1);
  const said = out.trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual([said.length, said[0].id, said[0].error.code], [1, 7, -32000]);
});

test('waiting stand-ins are counted from the processes there are', async () => {
  const native = process.platform === 'win32' ? 'C:\\ACVX\\bin\\acm-lazy.exe' : '/opt/ACVX/bin/acm-lazy';
  const node = (pid, parent, more = '') => ({ pid, parent, exe: '/usr/bin/node', line: `node ${LAZY_MCP} ${more}` });
  const rust = (pid, parent) => ({ pid, parent, exe: native, line: '' });
  // 2 and 3 wait; 4 has its bridge 5, which has a server; 7 waits in Node; 8 has started its server; 10 is something else
  const list = [rust(2, 1), rust(3, 1), rust(4, 1), node(5, 4, '--resume c'), { pid: 6, parent: 5, exe: 'x', line: '' }, node(7, 1), node(8, 1), { pid: 9, parent: 8, exe: 'x', line: '' }, { pid: 10, parent: 1, exe: '/usr/bin/node', line: 'node other.mjs' }];
  assert.deepEqual(countWaiting(list, native), { rust: 2, node: 1 });
  const seen = await lazyStatus({ mcp: { nativeLazy: false } }, { list: async () => list, now: () => 5 });
  assert.deepEqual([seen.state, seen.node, seen.at, seen.old], ['node', 1, 5, false]);
  const failed = await lazyStatus({ mcp: { nativeLazy: false } }, { list: async () => { throw new Error('no list'); }, now: () => 9 });
  assert.deepEqual([failed.node, failed.at, failed.old], [1, 5, true], 'the last count, with its time');
  // and for real
  const cache = join(dir, 'real count.json');
  writeFileSync(cache, JSON.stringify({ init: { protocolVersion: '2025-06-18', capabilities: {} }, tools: [] }));
  const kinds = existsSync(NATIVE_LAZY) ? [false, true] : [false];
  // of the real list only what this test started: others may start and end meanwhile
  const mine = async () => { const all = await processes(); const own = new Set(all.filter((p) => p.parent === process.pid).map((p) => p.pid)); return all.filter((p) => own.has(p.pid) || own.has(p.parent)); };
  const open = kinds.map((k) => client(cache, k));
  for (const c of open) await c.ask('ping', {});
  const after = await lazyStatus({}, { list: mine });
  assert.deepEqual([after.old, after.node, after.rust], [false, 1, kinds.length - 1]);
  for (const c of open) await c.end();
});

test('native lazy by itself: the rules for the end are those of the Node one', { skip: !existsSync(NATIVE_LAZY), timeout: 60_000 }, async () => {
  const real = join(dir, 'real end.mjs');
  const kids = join(dir, 'kids.txt');
  writeFileSync(kids, '');
  // what it starts stays behind when only the server itself is ended
  writeFileSync(real, `import { createInterface } from 'node:readline'; import { appendFileSync } from 'node:fs'; appendFileSync(${JSON.stringify(kids)}, process.pid + '\\n');
    const say = (m) => console.log(JSON.stringify({ jsonrpc: '2.0', ...m }));
    createInterface({ input: process.stdin }).on('line', (l) => { const m = JSON.parse(l); if (m.method === 'initialize') say({ id: m.id, result: { capabilities: {} } }); if (m.method === 'tools/list') say({ id: m.id, result: { tools: [{ name: 'new' }] } });
      if (m.method === 'late') { console.log('not json'); setTimeout(() => say({ id: m.id, result: { late: true } }), 700); } if (m.method === 'die') process.exit(3); });
    setInterval(() => {}, 1000);`);
  const run = (name, input) => new Promise((ok) => {
    const cache = join(dir, `end-${name}.json`);
    writeFileSync(cache, JSON.stringify({ init: { capabilities: {} }, tools: [] }));
    const p = spawn(NATIVE_LAZY, [process.execPath, LAZY_MCP, cache, '--direct', '2', process.execPath, real, process.execPath, real], { stdio: ['pipe', 'pipe', 'inherit'] });
    let out = ''; const since = performance.now();
    p.stdout.on('data', (d) => { out += d; });
    p.on('close', (code) => { const said = out.trim().split('\n').map((l) => JSON.parse(l)); ok({ code, out, ids: said.filter((m) => m.id !== undefined).map((m) => m.id).sort(), ms: performance.now() - since, cache: JSON.parse(readFileSync(cache, 'utf8')) }); });
    p.stdin.end(input);
  });
  const ask = (id, method) => `${JSON.stringify({ jsonrpc: '2.0', id, method, params: {} })}\n`;
  const [late, never, dies, cancelled] = await Promise.all([
    run('a', ask(1, 'late')), run('b', ask(1, 'late') + ask('two', 'silent')), run('c', ask(1, 'silent') + ask(2, 'die')),
    run('d', `${ask(1, 'late')}${ask(2, 'silent')}${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 2 } })}\n`),
  ]);
  assert.deepEqual([late.code, late.ids], [0, [1]]);
  assert.match(late.out, /list_changed/);
  assert.deepEqual(late.cache.tools, [{ name: 'new' }], 'the next one has the new list');
  assert.deepEqual([never.code, never.ids], [0, [1, 'two']]);
  assert.match(never.out, /not finished/);
  assert.deepEqual([dies.code, dies.ids], [3, [1, 2]]);
  assert.deepEqual([cancelled.code, cancelled.ids], [0, [1]]);
  assert.ok(cancelled.ms < never.ms);
  const left = readFileSync(kids, 'utf8').trim().split('\n').map(Number).filter((pid) => { try { process.kill(pid, 0); return true; } catch { return false; } });
  assert.deepEqual(left, [], 'no server stays behind');
  assert.equal(readFileSync(kids, 'utf8').trim().split('\n').length, 4, 'each was started once');
});
