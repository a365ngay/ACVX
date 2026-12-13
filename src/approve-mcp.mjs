#!/usr/bin/env node
/*
 * Tiny stdio MCP server that Claude Code calls as its permission prompt tool
 * (--permission-prompt-tool mcp__acm__approve). Each call is forwarded to the acm app server,
 * which shows an "Allow / Deny" card in the chat and answers when you click.
 *
 * Env (set by acm for one turn): ACM_APPROVE_URL, ACM_APPROVE_TOKEN.
 * No dependencies; newline-delimited JSON-RPC 2.0 on stdin/stdout.
 */
import { createInterface } from 'node:readline';

const URL_ = process.env.ACM_APPROVE_URL;
const TOKEN = process.env.ACM_APPROVE_TOKEN;
const WAIT_MS = Number(process.env.ACM_APPROVE_WAIT_MS ?? 30 * 60_000);

const send = (msg) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);

const TOOL = {
  name: 'approve',
  description: 'Ask the acm user to allow or deny a tool call.',
  inputSchema: {
    type: 'object',
    properties: { tool_name: { type: 'string' }, input: { type: 'object' }, tool_use_id: { type: 'string' } },
    required: ['tool_name', 'input'],
  },
};

async function decide(args) {
  if (!URL_ || !TOKEN) return { behavior: 'deny', message: 'acm không có chỗ hỏi người dùng cho lượt này.' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), WAIT_MS);
  try {
    const res = await fetch(URL_, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-acm-approve-token': TOKEN },
      body: JSON.stringify({ tool_name: args?.tool_name, input: args?.input ?? {}, tool_use_id: args?.tool_use_id ?? null }),
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { behavior: 'deny', message: data.error ?? `acm trả lỗi ${res.status}` };
    if (data.allow) return { behavior: 'allow', updatedInput: args?.input ?? {} };
    return { behavior: 'deny', message: data.message || 'Người dùng đã từ chối thao tác này.' };
  } catch {
    return { behavior: 'deny', message: 'Không có ai duyệt kịp, thao tác bị từ chối.' };
  } finally {
    clearTimeout(timer);
  }
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', async (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.id === undefined || msg.id === null) return; // notifications
  switch (msg.method) {
    case 'initialize':
      return send({ id: msg.id, result: { protocolVersion: msg.params?.protocolVersion ?? '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'acm', version: '1.0.0' } } });
    case 'tools/list':
      return send({ id: msg.id, result: { tools: [TOOL] } });
    case 'tools/call': {
      if (msg.params?.name !== 'approve') return send({ id: msg.id, error: { code: -32602, message: 'unknown tool' } });
      const decision = await decide(msg.params?.arguments ?? {});
      return send({ id: msg.id, result: { content: [{ type: 'text', text: JSON.stringify(decision) }] } });
    }
    case 'ping':
      return send({ id: msg.id, result: {} });
    default:
      return send({ id: msg.id, error: { code: -32601, message: 'method not found' } });
  }
});
