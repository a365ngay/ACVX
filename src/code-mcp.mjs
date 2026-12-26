#!/usr/bin/env node
/*
 * Code mode: an MCP server on stdio with one tool, which runs JavaScript the agent wrote over the files of the chat's
 * project (code/run.mjs). Many looks become one call, and only what the code returns goes into the agent's context.
 * It can only read, so nobody is asked first. Given to an agent only while you have it on (code/mode.mjs).
 *
 * Argument: the project folder. Gemini CLI's settings can only name a server for a whole account, so there
 * ACVX_GEMINI_CODE holds this whole command line; without it (Gemini CLI in your terminal) this has no tools.
 */
import { createInterface } from 'node:readline';

import { runCode } from './code/run.mjs';
import { openRequests } from './leave.mjs';

const [, , root] = process.env.ACVX_GEMINI_CODE ? JSON.parse(process.env.ACVX_GEMINI_CODE) : process.argv;

const TOOL = {
  name: 'run',
  description: `Runs JavaScript over the files of this project, read-only, and gives back only what the code returns or prints. Use it instead of many separate searches and file reads: to look through several files, count, compare, or pull out a few lines. For one file or one search use your usual tools.
The code is the body of an async function: use await, and return the result (kept short, at most 30,000 characters). It has no imports, network, timers or writing. What it can call:
- await project.files(glob = "**/*") -> string[] of paths; ignored files are left out
- await project.read(path, { from, to }?) -> string; line numbers from 1, both included
- await project.search(regexOrString, { glob, limit = 200, ignoreCase }?) -> [{ file, line, text }]; a string is a regular expression
- await project.dir(path = ".") -> [{ name, dir }]
- console.log(...)
Example: const hits = await project.search("TODO", { glob: "src/**/*.ts" }); const n = {}; for (const h of hits) n[h.file] = (n[h.file] ?? 0) + 1; return n;`,
  inputSchema: {
    type: 'object',
    properties: {
      description: { type: 'string', description: 'What it looks for, under 12 words, in the user\'s language. The user sees this.' },
      code: { type: 'string', description: 'The body of an async function in JavaScript (not TypeScript).' },
    },
    required: ['description', 'code'],
  },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  _meta: { 'anthropic/alwaysLoad': true }, // else claude is told only its name and has to look it up first
};

const send = (msg) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);
const open = openRequests(send);
const running = new Map(); // call id -> what stops it

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const { id, method, params } = msg ?? {};
  if (method === 'notifications/cancelled') { running.get(params?.requestId)?.abort(); return; }
  if (id === undefined || id === null) return;
  switch (method) {
    case 'initialize': send({ id, result: { protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'acvx_code', version: '1.0.0' } } }); return;
    case 'tools/list': send({ id, result: { tools: root ? [TOOL] : [] } }); return;
    case 'ping': send({ id, result: {} }); return;
    case 'tools/call': {
      if (!root || params?.name !== TOOL.name) { send({ id, error: { code: -32602, message: 'unknown tool' } }); return; }
      const ctrl = new AbortController();
      running.set(id, ctrl);
      open.answer(id, async () => {
        const { error, text } = await runCode(root, params.arguments?.code, { signal: ctrl.signal });
        running.delete(id);
        return { content: [{ type: 'text', text }], ...(error ? { isError: true } : {}) };
      });
      return;
    }
    default: send({ id, error: { code: -32601, message: 'method not found' } });
  }
});
rl.on('close', () => { open.end({ stop: () => { for (const c of running.values()) c.abort(); } }); });
