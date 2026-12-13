// Stdio bridge for the chat's Chrome DevTools MCP. Never forward an unapproved call.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

const [command, ...args] = process.argv.slice(2);
const endpoint = args.find(a => a.startsWith('--wsEndpoint='));
const relay = /^--wsEndpoint=ws:\/\/127\.0\.0\.1:(\d+)\/cdp\/([a-f0-9]{48})$/.exec(endpoint);
if (!relay || !command) throw new Error('Missing ACM browser relay');

const child = spawn(command, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
child.stdout.pipe(process.stdout);
const pending = new Map();
const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
function stop() {
  for (const controller of pending.values()) controller.abort();
  pending.clear();
  child.stdin.end();
  child.kill();
}
input.once('close', stop);
child.once('exit', code => {
  input.close();
  process.stdin.destroy();
  process.exitCode = code ?? 1;
});
child.stdin.on('error', stop);

async function decide(msg, controller) {
  const { name, arguments: args = {} } = msg.params ?? {};
  if (typeof name !== 'string' || !/^[a-z_]+$/.test(name)) return false;
  if (name === 'list_pages' || name === 'select_page') return true;
  const response = await fetch(`http://127.0.0.1:${relay[1]}/api/approvals`, {
    method: 'POST', redirect: 'error',
    headers: { 'content-type': 'application/json', 'x-acm-approve-token': relay[2] },
    body: JSON.stringify({ tool_name: 'mcp__acm_browser__' + name, input: args, tool_use_id: String(msg.id) }),
    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(1810000)]),
  });
  return response.ok && (await response.json()).allow === true;
}

input.on('line', async line => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (!msg || Array.isArray(msg) || msg.jsonrpc !== '2.0') return;
  if (msg.method === 'notifications/cancelled') {
    pending.get(msg.params?.requestId)?.abort();
  }
  if (msg.method === 'tools/call') {
    if (msg.id == null || pending.has(msg.id)) return;
    const controller = new AbortController();
    pending.set(msg.id, controller);
    const allowed = await decide(msg, controller).catch(() => false);
    pending.delete(msg.id);
    if (controller.signal.aborted) return;
    if (!allowed) {
      const result = { isError: true, content: [{ type: 'text', text: 'ACM không nhận được sự chấp thuận cho thao tác trình duyệt.' }] };
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\n');
      return;
    }
  }
  child.stdin.write(JSON.stringify(msg) + '\n');
});
