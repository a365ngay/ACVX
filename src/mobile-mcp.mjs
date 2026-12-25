#!/usr/bin/env node
/*
 * The chat's Android emulator as an MCP server on stdio. ACVX does the work and asks you first where the chat's
 * permission mode says so (src/mobile/desk.mjs); this only carries each call there and the answer back.
 *
 * Arguments: ACVX's address and the chat's token, which is good only while a turn of that chat runs. Gemini CLI's
 * settings can only name a server for a whole account, so there ACVX_GEMINI_MOBILE holds this whole command line;
 * without it (Gemini CLI in your terminal) this is a server with no tools.
 */
import { request } from 'node:http';
import { createInterface } from 'node:readline';

import { openRequests } from './leave.mjs';
import { mcpTools } from './mobile/tools.mjs';

const [, , url, token] = process.env.ACVX_GEMINI_MOBILE ? JSON.parse(process.env.ACVX_GEMINI_MOBILE) : process.argv;
const under = new Map(); // call id -> its request

const send = (msg) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);
const failed = (text) => ({ isError: true, content: [{ type: 'text', text }] });

/** http.request, as fetch gives up after 5 minutes without an answer: you may take longer to allow a step. */
const call = (id, { name, arguments: args }) => new Promise((done) => {
  const body = JSON.stringify({ tool: name, args: args ?? {} });
  const req = request(url, { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'x-acm-mobile-token': token } }, (res) => {
    const chunks = [];
    res.on('data', (d) => chunks.push(d)).on('error', (e) => done(failed(e.message))).on('end', () => {
      let answer = null;
      try { answer = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* not ACVX's */ }
      done(answer?.content ? answer : failed(answer?.error ?? `ACVX answered with ${res.statusCode}.`));
    });
  });
  req.on('error', () => done(failed('ACVX does not answer: it was closed, or this turn is over.')));
  under.set(id, req);
  req.end(body);
}).finally(() => under.delete(id));

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
const asked = openRequests(send);
lines.on('close', () => asked.end({ stop: () => { for (const req of under.values()) req.destroy(); } }));
lines.on('line', async (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.method === 'notifications/cancelled') { under.get(msg.params?.requestId)?.destroy(); return; }
  if (msg.id === undefined || msg.id === null) return; // another notification
  switch (msg.method) {
    case 'initialize':
      return send({ id: msg.id, result: { protocolVersion: msg.params?.protocolVersion ?? '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'acvx-android', version: '1.0.0' } } });
    case 'tools/list':
      return send({ id: msg.id, result: { tools: url ? mcpTools() : [] } });
    case 'tools/call':
      return asked.answer(msg.id, () => (url ? call(msg.id, msg.params ?? {}) : failed('This turn has no Android emulator.')));
    case 'ping':
      return send({ id: msg.id, result: {} });
    default:
      return send({ id: msg.id, error: { code: -32601, message: 'method not found' } });
  }
});
