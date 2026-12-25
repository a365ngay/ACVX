#!/usr/bin/env node
/*
 * Lazy stand-in for a stdio MCP server: the real server starts only when the agent uses it.
 *
 *   node lazy-mcp.mjs <cache file> <command> [args...]
 *
 * Claude starts every configured MCP server with each session (Atlassian through uvx, Figma,
 * Playwright through npx…: ~700 MB per session measured here) though most turns call none of them.
 * acm hands Claude this script under the same server name instead (see lazy-config.mjs). With a
 * cache of what the real server said last time (its initialize result and tool list) it answers
 * Claude's start-up questions itself, so the agent sees the same tools; the first request that
 * needs the server (a tool call, reading a resource…) starts it, replays the handshake and from
 * then on passes every message through untouched. Without a cache (the first time, or after the
 * server changed) the real server starts at once and passes through, and its answers fill the cache.
 * After a lazy start the tool list is read again: if it changed, the cache is updated and Claude
 * told (notifications/tools/list_changed).
 *
 * Newline-delimited JSON-RPC 2.0 on stdin/stdout, as the MCP stdio transport. No dependencies.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { leaveWritten, openRequests } from './leave.mjs';
import { npxCommand } from './npx-local.mjs';
import { resolveBin } from './spawnx.mjs';

const INIT_ID = '__acm_lazy_init';
const TOOLS_ID = '__acm_lazy_tools';

/** The cache when it can stand in for the server (one page of tools, an initialize result). */
export function readCache(file) {
  try {
    const c = JSON.parse(readFileSync(file, 'utf8'));
    return c?.init?.capabilities && Array.isArray(c.tools) ? c : null;
  } catch {
    return null;
  }
}

function writeCache(file, cache) {
  try {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(cache));
    renameSync(tmp, file);
  } catch { /* next start fills it */ }
}

/** `cmd /c npx -y pkg …` and `npx -y pkg …` run the local copy when there is one (npx-local.mjs). */
export function realCommand(command, args) {
  const base = String(command).split(/[\\/]/).pop().toLowerCase().replace(/\.(exe|cmd)$/, '');
  let rest = null;
  if (base === 'cmd' && /^\/c$/i.test(args[0] ?? '') && /^npx(\.cmd)?$/i.test(args[1] ?? '')) rest = args.slice(2);
  else if (base === 'npx') rest = args;
  if (rest) {
    rest = [...rest];
    while (/^(-y|--yes|--quiet|-q)$/.test(rest[0] ?? '')) rest.shift();
    if (rest[0] && !rest[0].startsWith('-')) return npxCommand(rest[0], rest.slice(1));
  }
  const { command: cmd, prefix } = resolveBin(command);
  return { command: cmd, args: [...prefix, ...args] };
}

/**
 * The stand-in itself, on any streams (tests drive it directly). `send` writes one message to the
 * client; returns { onMessage, close }.
 */
export function createLazyServer({ cacheFile, command, args, send, onExit, spawnServer = spawnReal, resume }) {
  let cache = resume?.cache ?? readCache(cacheFile);
  let child = null;
  let ready = false; // messages go straight through
  const queue = [];
  let clientInit = resume?.init ?? null;
  const asked = new Map(); // id -> method of the client's requests while filling the cache

  const reply = (id, result) => send({ jsonrpc: '2.0', id, result });

  function fromServer(msg) {
    if (msg.id === INIT_ID) {
      // our replay of the handshake: the client already had its answer
      child.write({ jsonrpc: '2.0', method: 'notifications/initialized' });
      ready = true;
      for (const m of queue.splice(0)) child.write(m);
      child.write({ jsonrpc: '2.0', id: TOOLS_ID, method: 'tools/list' });
      if (msg.result) cache = { ...cache, init: msg.result };
      return;
    }
    if (msg.id === TOOLS_ID) {
      if (Array.isArray(msg.result?.tools) && !msg.result.nextCursor) {
        const changed = !isDeepStrictEqual(msg.result.tools, cache?.tools);
        cache = { ...cache, tools: msg.result.tools, at: Date.now() };
        writeCache(cacheFile, cache);
        if (changed) send({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' });
      }
      return;
    }
    // filling the cache from the client's own start-up questions
    const method = msg.id !== undefined ? asked.get(msg.id) : null;
    if (method) {
      asked.delete(msg.id);
      if (method === 'initialize' && msg.result) cache = { ...cache, init: msg.result };
      if (method === 'tools/list' && Array.isArray(msg.result?.tools) && !msg.result.nextCursor) {
        cache = { ...cache, tools: msg.result.tools, at: Date.now() };
        if (cache.init) writeCache(cacheFile, cache);
      }
    }
    send(msg);
  }

  function start({ replay }) {
    if (child) return;
    child = spawnServer(command, args, { onMessage: fromServer, onExit: (code) => onExit?.(code) });
    if (replay) child.write({ jsonrpc: '2.0', id: INIT_ID, method: 'initialize', params: clientInit });
    else ready = true;
  }

  function onMessage(msg) {
    if (ready) {
      // a later page of tools is not the whole list: not cached
      if (msg.id !== undefined && msg.method && !cache?.tools) asked.set(msg.id, msg.params?.cursor ? 'page' : msg.method);
      child.write(msg);
      return;
    }
    if (!cache) {
      // nothing to answer from: the real server, now
      start({ replay: false });
      onMessage(msg);
      return;
    }
    switch (msg.method) {
      case 'initialize':
        clientInit = msg.params ?? {};
        return reply(msg.id, { ...cache.init, protocolVersion: cache.init.protocolVersion ?? clientInit.protocolVersion });
      case 'tools/list':
        return reply(msg.id, { tools: cache.tools });
      case 'prompts/list':
        return reply(msg.id, { prompts: cache.prompts ?? [] });
      case 'resources/list':
        return reply(msg.id, { resources: cache.resources ?? [] });
      case 'resources/templates/list':
        return reply(msg.id, { resourceTemplates: cache.resourceTemplates ?? [] });
      case 'ping':
      case 'logging/setLevel':
        return reply(msg.id, {});
      default:
        if (msg.id === undefined) return; // a notification (initialized, cancelled…): nothing is running yet
        // a tool call or anything else only the server can answer: start it, then this goes through
        queue.push(msg);
        start({ replay: true });
    }
  }

  return { onMessage, close: () => child?.kill(), started: () => Boolean(child) };
}

function spawnReal(command, args, { onMessage, onExit }) {
  const real = realCommand(command, args);
  const p = spawn(real.command, real.args, { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  let buf = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      try { onMessage(JSON.parse(line)); } catch { /* not JSON-RPC: a server printing to stdout */ }
    }
  });
  p.stdin.on('error', () => {});
  p.on('error', (e) => { process.stderr.write(`acm lazy-mcp: cannot start ${command}: ${e.message}\n`); onExit(1); });
  p.on('exit', (code) => onExit(code ?? 0));
  return {
    write: (m) => { try { p.stdin.write(`${JSON.stringify(m)}\n`); } catch { /* gone */ } },
    kill: () => {
      if (p.exitCode !== null) return;
      if (process.platform === 'win32') spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      else p.kill();
    },
  };
}

// run as a program (not when imported by tests)
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const resumed = process.argv[2] === '--resume';
  const [cacheFile, command, ...args] = process.argv.slice(resumed ? 3 : 2);
  // what the client asked and has no answer to yet; an answer goes out as it came
  const write = (m) => process.stdout.write(`${JSON.stringify(m)}\n`);
  const asked = openRequests((m) => write({ jsonrpc: '2.0', ...m }));
  const waits = new Map(); // id -> what notes that it is answered
  let ending = false;
  const create = (resume) => createLazyServer({
    cacheFile, command, args, resume,
    send: (m) => {
      if (m.id === undefined || m.method || !waits.has(m.id)) { write(m); return; }
      const done = waits.get(m.id);
      waits.delete(m.id);
      done(m);
    },
    onExit: (code) => {
      if (ending) return; // it was told to
      asked.giveUp(`The MCP server ended (code ${code}) before it answered.`);
      leaveWritten(code);
    },
  });
  const note = (msg) => {
    const gone = msg.method === 'notifications/cancelled' ? msg.params?.requestId : undefined; // the server need not answer it
    if (waits.has(gone)) { waits.get(gone)(); waits.delete(gone); }
    if (msg.method && msg.id !== undefined && msg.id !== null) waits.set(msg.id, asked.begin(msg.id));
  };
  let buf = '';
  let server = resumed ? null : create();
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (!server) { server = create(msg); continue; }
      note(msg);
      server.onMessage(msg);
    }
  });
  process.stdin.on('end', () => asked.end({ stop: async () => { ending = true; server?.close(); await new Promise((ok) => { setTimeout(ok, 200); }); } }));
}
