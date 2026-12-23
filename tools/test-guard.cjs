/*
 * Loaded into every Node process of a test run (NODE_OPTIONS --require, so worker threads and the
 * programs a test starts have it too; tools/test-env.mjs sets it). It refuses, before anything is sent:
 *
 *   - a connection, a name lookup or a datagram that is not for this computer itself
 *   - the ports of real programs that may be running here (your ACVX, Ollama, adb)
 *   - the real agent CLIs
 *
 * Each refusal is one line in ACVX_TEST_GUARD_LOG: which test file, where in the code, and the host and
 * port. Never a path, a header, a body or an argument. tools/test-run.mjs fails the run when there is one.
 * Programs that are not Node (git, curl, npm's children) get a proxy that refuses and writes the same line.
 */
'use strict';
if (!process.env.ACVX_TEST_GUARD_OFF && !globalThis.__acvxTestGuard) {
  globalThis.__acvxTestGuard = true;
  const { appendFileSync } = require('node:fs');
  const { basename, resolve, sep } = require('node:path');
  const { tmpdir } = require('node:os');
  const { syncBuiltinESMExports } = require('node:module');
  const net = require('node:net');
  const dns = require('node:dns');
  const dgram = require('node:dgram');
  const cp = require('node:child_process');

  const LOG = process.env.ACVX_TEST_GUARD_LOG;
  // node --test runs one process per file; what that process starts inherits the name
  if (process.env.NODE_TEST_CONTEXT && process.argv[1] && /\.test\.mjs$/.test(process.argv[1])) process.env.ACVX_TEST_FILE = basename(process.argv[1]);
  const REAL_PORTS = new Set([4317, 5037, 11434]);
  const REAL_CLIS = /^(claude|codex|gemini|agy|zcode|ollama)(\.(exe|cmd|bat))?$/i;

  const isLocal = (host) => {
    const h = String(host ?? 'localhost').toLowerCase().replace(/^\[|\]$/g, '').replace(/^::ffff:/, '');
    return h === '' || h === 'localhost' || h === '::1' || (net.isIP(h) === 4 && h.startsWith('127.'));
  };
  /** Where in this project it came from: file and line only. */
  const from = () => {
    const limit = Error.stackTraceLimit;
    Error.stackTraceLimit = 40;
    const lines = String(new Error().stack).split('\n');
    Error.stackTraceLimit = limit;
    return [...new Set(lines.map((l) => /[\\/]((?:src|bin|test|tools)[\\/][\w./\\-]+:\d+)/.exec(l)?.[1].replaceAll('\\', '/')).filter((l) => l && !l.includes('test-guard.cjs')))].slice(0, 6);
  };
  const refuse = (kind, what) => {
    const line = { kind, ...what, test: process.env.ACVX_TEST_FILE ?? null, by: basename(process.argv[1] ?? 'node'), from: from() };
    if (LOG) try { appendFileSync(LOG, `${JSON.stringify(line)}\n`); } catch { /* the refusal itself counts */ }
    const name = what.host ? `${what.host}${what.port ? `:${what.port}` : ''}` : what.command;
    return Object.assign(new Error(`ACVX test guard: ${kind} ${name} refused`), { code: 'ENETUNREACH', acvxTestGuard: true });
  };

  const connect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function guarded(...args) {
    const first = Array.isArray(args[0]) ? args[0][0] : args[0]; // net.connect hands over its arguments already read
    const o = first && typeof first === 'object' ? first
      : typeof first === 'number' || /^\d+$/.test(String(first)) ? { port: first, host: typeof args[1] === 'string' ? args[1] : undefined } : { path: first };
    if (!o.path) {
      const port = Number(o.port);
      if (!isLocal(o.host) || REAL_PORTS.has(port)) {
        const error = refuse('connect', { host: String(o.host ?? 'localhost'), port });
        process.nextTick(() => this.destroy(error));
        return this;
      }
    }
    return connect.apply(this, args);
  };

  const wrapLookup = (api, name, promised) => {
    const real = api[name];
    if (typeof real !== 'function') return;
    api[name] = function guarded(host, ...rest) {
      if (isLocal(host) || (name === 'lookup' && net.isIP(String(host)))) return real.call(this, host, ...rest);
      const error = refuse('dns', { host: String(host) });
      if (promised) return Promise.reject(error);
      const done = rest.findLast((x) => typeof x === 'function');
      process.nextTick(() => done?.(error));
      return undefined;
    };
  };
  const LOOKUPS = ['lookup', 'resolve', 'resolve4', 'resolve6', 'resolveAny', 'resolveCaa', 'resolveCname', 'resolveMx', 'resolveNaptr', 'resolveNs', 'resolvePtr', 'resolveSoa', 'resolveSrv', 'resolveTxt', 'reverse'];
  for (const name of LOOKUPS) {
    wrapLookup(dns, name, false);
    wrapLookup(dns.promises, name, true);
    wrapLookup(dns.Resolver.prototype, name, false);
    wrapLookup(dns.promises.Resolver.prototype, name, true);
  }

  const send = dgram.Socket.prototype.send;
  dgram.Socket.prototype.send = function guarded(...args) {
    const host = args.slice(1).find((x) => typeof x === 'string');
    if (host !== undefined && !isLocal(host)) {
      const error = refuse('datagram', { host });
      const done = args.findLast((x) => typeof x === 'function');
      if (done) process.nextTick(done, error); else process.nextTick(() => this.emit('error', error));
      return undefined;
    }
    return send.apply(this, args);
  };

  // An agent CLI may only be a stand-in, which a test puts in a temporary folder
  const temp = (process.platform === 'win32' ? (s) => s.toLowerCase() : (s) => s);
  const inTemp = (file) => [process.env.ACVX_TEST_DIR, tmpdir()].filter(Boolean).some((d) => temp(resolve(file)).startsWith(temp(resolve(d)) + sep));
  const realCli = (file) => REAL_CLIS.test(basename(String(file ?? ''))) && !inTemp(String(file));
  const spawn = cp.ChildProcess.prototype.spawn;
  cp.ChildProcess.prototype.spawn = function guarded(options) {
    if (realCli(options?.file)) throw refuse('real-cli', { command: basename(options.file) });
    return spawn.call(this, options);
  };
  for (const name of ['spawnSync', 'execFileSync']) {
    const real = cp[name];
    cp[name] = function guarded(file, ...rest) {
      if (realCli(file)) throw refuse('real-cli', { command: basename(file) });
      return real.call(this, file, ...rest);
    };
  }
  syncBuiltinESMExports();
}
