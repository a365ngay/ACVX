import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { LAZY_MCP, configuredServers, lazyServers } from '../src/lazy-config.mjs';
import { realCommand } from '../src/lazy-mcp.mjs';

const dir = mkdtempSync(join(tmpdir(), 'acm-lazy-'));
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
function client(cache) {
  const p = spawn(process.execPath, [LAZY_MCP, cache, process.execPath, server], { stdio: ['pipe', 'pipe', 'inherit'] });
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

test('lazy-mcp: npx servers run their local copy; other commands resolve as before', () => {
  assert.deepEqual(realCommand(process.execPath, ['a.js']), { command: process.execPath, args: ['a.js'] });
  const viaCmd = realCommand('cmd', ['/c', 'npx', '-y', 'acm-surely-not-installed-pkg@latest', '--x']);
  assert.ok(viaCmd.args.includes('acm-surely-not-installed-pkg@latest') && viaCmd.args.at(-1) === '--x');
});

test('lazy-config: the account\'s stdio servers for a folder, minus disabled, http and acm\'s own', () => {
  const home = mkdtempSync(join(tmpdir(), 'acm-lazy-home-'));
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
  const lazy = lazyServers({ mcp: {} }, profile, folder, env);
  assert.deepEqual(Object.keys(lazy).sort(), ['jira', 'local'], "acm's own server is not wrapped");
  assert.equal(lazy.jira.args[0], LAZY_MCP);
  assert.deepEqual(lazy.jira.args.slice(2), ['uvx', 'mcp-atlassian']);
  assert.deepEqual(lazy.jira.env, { K: 'v' }, 'its env goes along');
  assert.ok(!lazy.jira.args[1].includes('v'.repeat(3)));
  assert.deepEqual(lazyServers({ mcp: { lazy: false } }, profile, folder, env), {});
  assert.deepEqual(Object.keys(lazyServers({ mcp: { eager: ['jira'] } }, profile, folder, env)), ['local']);
});
