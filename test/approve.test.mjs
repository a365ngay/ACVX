import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { permissionSettings } from '../src/config.mjs';

const MCP = fileURLToPath(new URL('../src/approve-mcp.mjs', import.meta.url));

test('Codex chat relay asks ACM before forwarding browser calls and fails closed', { timeout: 10000 }, async () => {
  const { codexBrowserArgs } = await import('../src/runners.mjs');
  const seen = [];
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    seen.push([req.url, req.headers['x-acm-approve-token'], body.tool_name, body.input]);
    res.end(JSON.stringify({ allow: body.tool_name === 'mcp__acm_browser__take_snapshot' }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const token = 'a'.repeat(48);
  const endpoint = `--wsEndpoint=ws://127.0.0.1:${server.address().port}/cdp/${token}`;
  const echo = 'process.stdin.pipe(process.stdout)';
  const browser = { mcpName: 'acm_browser', mcp: { command: process.execPath, args: ['-e', echo, '--', endpoint] } };
  assert.equal(codexBrowserArgs(browser).length, 4);
  const flags = codexBrowserArgs({ ...browser, approvalRelay: true });
  assert.ok(flags.includes('mcp_servers.acm_browser.default_tools_approval_mode="approve"'));
  const child = spawn(process.execPath, JSON.parse(flags[3].split('.args=')[1]));
  const call = rpc(child);
  const invoke = name => call('tools/call', { name, arguments: { pageId: 1 } });
  try {
    assert.equal((await call('initialize', {})).method, 'initialize');
    for (const name of ['list_pages', 'select_page']) assert.equal((await invoke(name)).params.name, name);
    assert.equal(seen.length, 0);
    assert.equal((await invoke('take_snapshot')).params.name, 'take_snapshot');
    assert.deepEqual(seen[0], ['/api/approvals', token, 'mcp__acm_browser__take_snapshot', { pageId: 1 }]);
    assert.equal((await invoke('navigate_page')).result.isError, true);
    assert.equal((await invoke('evaluate_script')).result.isError, true);
    server.close();
    server.closeAllConnections();
    assert.equal((await invoke('take_snapshot')).result.isError, true);
  } finally {
    child.stdin.end();
    server.close();
  }
});

function rpc(child) {
  let buf = '';
  const waiting = new Map();
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) !== -1) {
      const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
      waiting.get(m.id)?.(m); waiting.delete(m.id);
    }
  });
  let id = 0;
  return (method, params) => new Promise((r) => { id += 1; waiting.set(id, r); child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`); });
}

test('approve MCP forwards the request and returns allow / deny', async () => {
  const seen = [];
  const server = createServer((req, res) => {
    let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => {
      const body = JSON.parse(b);
      seen.push({ token: req.headers['x-acm-approve-token'], body });
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(body.input.command === 'ok' ? { allow: true } : { allow: false, message: 'không' }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const child = spawn(process.execPath, [MCP], { env: { ...process.env, ACM_APPROVE_URL: `http://127.0.0.1:${server.address().port}/api/approvals`, ACM_APPROVE_TOKEN: 'tok' } });
  const call = rpc(child);
  try {
    const init = await call('initialize', { protocolVersion: '2025-06-18' });
    assert.equal(init.result.serverInfo.name, 'acm');
    const list = await call('tools/list', {});
    assert.equal(list.result.tools[0].name, 'approve');
    const yes = await call('tools/call', { name: 'approve', arguments: { tool_name: 'Bash', input: { command: 'ok' } } });
    assert.deepEqual(JSON.parse(yes.result.content[0].text), { behavior: 'allow', updatedInput: { command: 'ok' } });
    const no = await call('tools/call', { name: 'approve', arguments: { tool_name: 'Bash', input: { command: 'rm' } } });
    assert.deepEqual(JSON.parse(no.result.content[0].text), { behavior: 'deny', message: 'không' });
    assert.equal(seen[0].token, 'tok');
    assert.equal(seen[0].body.tool_name, 'Bash');
  } finally {
    child.kill();
    server.close();
  }
});

test('permission modes map to each platform', () => {
  assert.deepEqual(permissionSettings('claude', 'ask', 'acceptEdits', null), { permissionMode: 'default', sandbox: null });
  assert.deepEqual(permissionSettings('claude', 'full', 'acceptEdits', null), { permissionMode: 'bypassPermissions', sandbox: null });
  assert.deepEqual(permissionSettings('codex', 'plan', null, 'workspace-write'), { permissionMode: null, sandbox: 'read-only' });
  assert.deepEqual(permissionSettings('claude', undefined, 'acceptEdits', null), { permissionMode: 'acceptEdits', sandbox: null });
});

test('a chat browser: own profile per browser, prompt note not kept in history', async () => {
  const { addBrowser, listBrowsers, browserMcp } = await import('../src/chrome.mjs');
  const { browserNote } = await import('../src/orchestrator.mjs');
  const { stripAcmNotes } = await import('../src/history/parse.mjs');
  const cfg = { chrome: { port: 9222 } };
  assert.deepEqual(Object.keys(listBrowsers(cfg)), ['chrome', 'edge']);
  const id = addBrowser(cfg, { name: 'Chrome công việc', kind: 'chrome' });
  assert.equal(id, 'chrome-cong-viec');
  assert.equal(cfg.browsers[id].port, 9224);
  assert.notEqual(cfg.browsers[id].dir, cfg.browsers.chrome.dir);
  assert.ok(browserMcp(9224).args.includes('--browser-url=http://127.0.0.1:9224'));
  const sent = `mở trang chủ\n\n${browserNote({ name: 'Edge', port: 9223, mcpName: 'acm_browser' })}`;
  assert.equal(stripAcmNotes(sent), 'mở trang chủ');
});
