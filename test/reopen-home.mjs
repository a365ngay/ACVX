/*
 * The real desktop/server.mjs on a port and a home of its own, with a Codex account whose program writes down each time
 * it is called: for test/reopen.test.mjs and tools/recovery-soak.mjs.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { chatPaths, createChat, saveChat, writeQueue } from '../src/chats.mjs';
import { loadConfig, saveConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';
import { makeSandbox, silent } from './helpers.mjs';

export const { root } = makeSandbox();
export const url = (p) => JSON.stringify(new URL(`../${p}`, import.meta.url).href);
export const freePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

/** A home with a Codex account whose program writes down each time it is called. */
export function home({ agent = null } = {}) {
  const dir = mkdtempSync(join(root, 'home-'));
  const env = { ...process.env, ACM_HOME: join(dir, 'acm') };
  initAcm({ env, log: silent });
  const calls = join(dir, 'calls.txt');
  writeFileSync(calls, '');
  const bin = join(dir, process.platform === 'win32' ? 'agent.cmd' : 'agent');
  if (process.platform === 'win32') writeFileSync(bin, '"%dp0%\\agent.mjs"');
  else writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${join(dir, 'agent.mjs')}"\n`, { mode: 0o755 });
  writeFileSync(join(dir, 'agent.mjs'), `import { appendFileSync } from 'node:fs'; appendFileSync(${JSON.stringify(calls)}, 'called\\n'); setTimeout(() => {}, 60000);\n${agent ?? ''}`);
  const c = loadConfig(env);
  for (const p of Object.keys(c.providers)) c.providers[p].bin = bin;
  c.pool.autoContinue = true;
  c.telegram = { on: true };
  saveConfig(c, env);
  const cwd = join(dir, 'project');
  mkdirSync(cwd);
  return { dir, env, cwd, calls: () => readFileSync(calls, 'utf8').split('\n').filter(Boolean).length, cfg: () => loadConfig(env) };
}
/** `from`: the folder of another ACVX's source. */
export function program(h, port, from = null) {
  const at = (p) => (from ? JSON.stringify(pathToFileURL(join(from, p)).href) : url(p));
  const real = readFileSync(from ? join(from, 'desktop', 'server.mjs') : new URL('../desktop/server.mjs', import.meta.url), 'utf8');
  const text = real.replaceAll(/'\.\.\/src\/([\w-]+\.mjs)'/g, (_, f) => at(`src/${f}`)).replace('runApp({ window', `runApp({ port: ${port}, window`);
  assert.ok(text.includes(`port: ${port}`));
  const file = join(h.dir, `host-${port}.mjs`);
  writeFileSync(file, `globalThis.fetch = ((real) => (u, o) => (String(u).startsWith('http://127.0.0.1') ? real(u, o) : Promise.reject(new Error('offline'))))(globalThis.fetch);\n${text}`);
  return file;
}
export function start(t, h, port, { safe = null, from = null } = {}) {
  const kid = spawn(process.execPath, [program(h, port, from)], { env: { ...h.env, ACVX_GEN: '0123abcd', ...(safe ? { ACVX_SAFE: safe } : {}) }, stdio: ['pipe', 'pipe', 'pipe'] });
  const x = { kid, out: '', err: '', over: false };
  kid.stdout.on('data', (d) => { x.out += d; }); kid.stderr.on('data', (d) => { x.err += d; });
  x.gone = new Promise((ok) => { kid.on('exit', (code) => { x.over = true; ok(code); }); });
  t?.after(async () => { kid.kill('SIGKILL'); await x.gone; });
  x.said = async () => { while (!/ACVX_(READY|REUSED)\n/.test(x.out) && !x.over) await new Promise((r) => { setTimeout(r, 15); }); return /ACVX_(\w+)\n/.exec(x.out)?.[1] ?? 'GONE'; };
  return x;
}
export async function page(port) {
  const base = `http://127.0.0.1:${port}/`;
  const token = /name="acm-token" content="([^"]+)"/.exec(await (await fetch(base)).text())[1];
  const raw = (path, body) => fetch(`${base}api/${path}`, { method: body ? 'POST' : 'GET', headers: { 'x-acm-token': token, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  /** `begun`: the status as soon as it is there; the answer to a message goes on for as long as its turn. */
  return Object.assign(async (path, body) => { const r = await raw(path, body); return { status: r.status, ...(await r.json()) }; }, { begun: async (path, body) => { const r = await raw(path, body); r.body.pipeTo(new WritableStream()).catch(() => {}); return r.status; } });
}
/** A turn that ran when the server was killed, messages behind it, one waiting for quota and a schedule that is due. */
export function cut(h, { phase = 'run', open = ['Bash'] } = {}) {
  const c = h.cfg();
  const chat = createChat(c, { cwd: h.cwd });
  Object.assign(chat, { title: 'Cut off', turnAt: Date.now(), pendingTurn: { turn: 'T1', text: 'deploy it', at: Date.now() - 1000 } });
  saveChat(c, chat);
  if (phase) writeFileSync(chatPaths(c, chat.id).run, JSON.stringify({ turn: 'T1', phase, open }));
  writeQueue(c, chat.id, [{ id: 'q1', text: 'and then this', at: new Date().toISOString() }, { id: 'q2', text: 'unsure', state: 'unknown', at: new Date().toISOString() }]);
  const waits = createChat(c, { cwd: h.cwd });
  waits.interrupted = { text: 'later', at: Date.now() - 5000, stoppedAt: Date.now() - 4000, wait: true, why: 'quota', until: Date.now() - 1000, waitSince: Date.now() - 4000 };
  saveChat(c, waits);
  const timed = createChat(c, { cwd: h.cwd });
  timed.schedules = [{ id: 's1', enabled: true, kind: 'daily', at: '03:00', prompt: 'every day', nextAt: Date.now() - 60_000 }];
  saveChat(c, timed);
  return { chat: chat.id, waits: waits.id, timed: timed.id };
}
