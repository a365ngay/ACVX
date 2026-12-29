/*
 * How ACVX's server came to its end, written down on this computer only, and only while you have it on (off by default;
 * a file named `on` in <home>/exit-log is the switch, read each time, so the desktop shell and the server agree).
 * Two write here: the server (this file) and the shell that started it (src-tauri/src/exits.rs), one line of JSON for
 * each thing that took place, tied by `gen`, the number of that start.
 *
 * Nothing here changes how the server ends or starts it again. A line holds words from a list, numbers, error codes from
 * a list and the name of a module of ACVX's own: never a message, a stack, a path, an address, an argument or a setting.
 * Only Node's own modules are used: this is loaded before anything of ACVX that may fail.
 */
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { constants } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { acmHome } from './paths.mjs';

export const MAX_FILE = 256 * 1024;
export const FILES = ['exits.jsonl', 'exits.1.jsonl', 'exits.2.jsonl']; // the newest first; never more
export const KEEP_MS = 7 * 86_400_000;
const SRC = dirname(fileURLToPath(import.meta.url));

const NAMES = new Set(['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'EvalError', 'URIError', 'AggregateError', 'AbortError', 'TimeoutError', 'AssertionError']);
const CODES = new Set([...Object.keys(constants.errno), ...Object.keys(constants.dlopen ?? {}), 'ENOTFOUND', 'EAI_AGAIN',
  'ERR_MODULE_NOT_FOUND', 'ERR_UNSUPPORTED_DIR_IMPORT', 'ERR_PACKAGE_PATH_NOT_EXPORTED', 'ERR_UNKNOWN_BUILTIN_MODULE', 'ERR_REQUIRE_ESM', 'ERR_DLOPEN_FAILED',
  'ERR_INVALID_ARG_TYPE', 'ERR_INVALID_ARG_VALUE', 'ERR_OUT_OF_RANGE', 'ERR_INVALID_STATE', 'ERR_INVALID_URL', 'ERR_ASSERTION', 'ERR_UNHANDLED_REJECTION', 'ERR_UNHANDLED_ERROR',
  'ERR_STREAM_DESTROYED', 'ERR_STREAM_WRITE_AFTER_END', 'ERR_STREAM_PREMATURE_CLOSE', 'ERR_STREAM_PUSH_AFTER_EOF', 'ERR_HTTP_HEADERS_SENT', 'ERR_HTTP_INVALID_HEADER_VALUE', 'ERR_INVALID_CHAR',
  'ERR_SERVER_ALREADY_LISTEN', 'ERR_SERVER_NOT_RUNNING', 'ERR_SOCKET_CLOSED', 'ERR_IPC_CHANNEL_CLOSED', 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER', 'ERR_STRING_TOO_LONG', 'ERR_WORKER_OUT_OF_MEMORY', 'ERR_SQLITE_ERROR']);
const WHYS = new Set(['quit', 'update', 'idle']);
const GEN = /^[0-9a-f]{8}$/;
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

export const exitDir = (env = process.env) => join(acmHome(env), 'exit-log');
export const recording = (env = process.env) => { try { return existsSync(join(exitDir(env), 'on')); } catch { return false; } };

/** You turn it on or off. What was written stays until it is a week old. */
export function setRecording(on, env = process.env) {
  if (!on) { rmSync(join(exitDir(env), 'on'), { force: true }); return; }
  mkdirSync(exitDir(env), { recursive: true, mode: 0o700 });
  writeFileSync(join(exitDir(env), 'on'), '', { mode: 0o600 });
}

/** The module of ACVX an error began in, as `web.server`; null: none, or not to be told. The name is taken from the disk, never from the text. */
function moduleOf(stack) {
  for (const [, at] of String(stack).slice(0, 20_000).matchAll(/((?:file:\/\/|[A-Za-z]:[\\/]|\/)[^\n()]*?\.mjs):\d+:\d+/g)) {
    try {
      const file = resolve(at.startsWith('file:') ? fileURLToPath(at) : at);
      if (!file.startsWith(SRC)) continue;
      const parts = file.slice(SRC.length + 1).split(/[\\/]/);
      let dir = SRC;
      for (const p of parts) { if (!readdirSync(dir).includes(p)) throw new Error('no'); dir = join(dir, p); }
      return parts.join('.').slice(0, -4);
    } catch { /* the next one */ }
  }
  return null;
}

/** What may be told of anything that was thrown. */
export function kindOf(error) {
  const read = (key) => { try { return error?.[key]; } catch { return undefined; } };
  const [name, code] = [read('name'), read('code')];
  let from = null;
  try { from = moduleOf(read('stack')); } catch { /* not told */ }
  return { error: NAMES.has(name) ? name : 'other', ...(CODES.has(code) ? { code } : {}), ...(from ? { module: from } : {}) };
}

/** Before a line that does not fit: the newest file becomes the second, the oldest goes. */
function makeRoom(dir, bytes) {
  let size = 0;
  try { size = statSync(join(dir, FILES[0])).size; } catch { return; }
  if (size + bytes <= MAX_FILE) return;
  rmSync(join(dir, FILES[2]), { force: true });
  for (const i of [1, 0]) try { renameSync(join(dir, FILES[i]), join(dir, FILES[i + 1])); } catch { /* not there */ }
}

/** Lines of more than a week ago go; also while it is off. */
export function dropOld(env = process.env, now = Date.now()) {
  for (const name of FILES) {
    const file = join(exitDir(env), name);
    try {
      const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
      const left = lines.filter((l) => { try { return JSON.parse(l).at > now - KEEP_MS; } catch { return false; } });
      if (!left.length) rmSync(file, { force: true });
      else if (left.length < lines.length) { writeFileSync(`${file}.new`, `${left.join('\n')}\n`, { mode: 0o600 }); renameSync(`${file}.new`, file); }
    } catch { /* not there */ }
  }
}

let me = null; // { env, gen }

/** One line, at once: the program may be about to end. That it cannot be written changes nothing. */
export function noteExit(what, more = {}) {
  if (!me) return;
  try {
    if (!recording(me.env)) return;
    const line = `${JSON.stringify({ v: 1, who: 'server', what, gen: me.gen, at: Date.now(), up: Math.round(performance.now()), ...more })}\n`;
    makeRoom(exitDir(me.env), Buffer.byteLength(line));
    appendFileSync(join(exitDir(me.env), FILES[0]), line, { mode: 0o600 });
  } catch { /* a full disk, no permission: ACVX goes on, or ends, as it would */ }
}
export const noteQuit = (why) => noteExit('intent', { why: WHYS.has(why) ? why : 'quit' });

/** From the first moment of the server. It only looks on: an error nobody catches ends the program as Node does it. */
export function watchExit({ env = process.env } = {}) {
  const given = env.ACVX_GEN;
  delete env.ACVX_GEN; // of this program, not of the agents it starts
  me = { env, gen: GEN.test(given ?? '') ? given : randomBytes(4).toString('hex') };
  let version = null;
  try { version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version; } catch { /* not told */ }
  dropOld(env);
  noteExit('start', { ...(VERSION.test(version ?? '') ? { version } : {}), owner: given ? 'shell' : 'other' });
  process.on('uncaughtExceptionMonitor', (error, origin) => {
    noteExit('fatal', { origin: origin === 'unhandledRejection' ? 'rejection' : 'exception', ...kindOf(error) });
  });
  process.on('exit', (code) => { noteExit('end', { code: Number.isInteger(code) ? code : null }); });
}

const whole = (v) => (Number.isSafeInteger(v) ? v : null);
const one = (v, list) => (list.includes(v) ? v : null);
/**
 * The last starts and how each ended, newest first. `end`: 'asked' (you quit, an update, nobody was there), 'fatal' (an
 * error nobody caught), 'reused' (another ACVX was running and was used), 'running', or 'unknown': no more than the exit
 * code is known then. What a code may mean is not guessed.
 */
export function exitView(env = process.env, { now = Date.now(), most = 20 } = {}) {
  const runs = new Map();
  for (const name of [...FILES].reverse()) {
    let text = '';
    try { text = readFileSync(join(exitDir(env), name), 'utf8'); } catch { continue; }
    for (const l of text.split('\n')) {
      let r;
      try { r = JSON.parse(l); } catch { continue; }
      if (r?.v !== 1 || !GEN.test(r.gen) || !(r.at > now - KEEP_MS)) continue;
      if (!runs.has(r.gen)) runs.set(r.gen, {});
      runs.get(r.gen)[`${r.who === 'shell' ? 'shell' : 'server'}:${r.what}`] ??= r;
    }
  }
  const out = [...runs].map(([gen, r]) => {
    const [start, ready, fatal, intent, end, exit] = ['server:start', 'server:ready', 'server:fatal', 'server:intent', 'server:end', 'shell:exit'].map((k) => r[k]);
    const code = whole(exit ? exit.code : end?.code);
    // the shell asks for an update, a new start and an end in the same words: it knows which it was
    const why = one(exit?.asked, ['quit', 'restart', 'update']) ?? one(intent?.why, [...WHYS]);
    const over = Boolean(exit || end);
    return {
      gen, at: whole((start ?? exit ?? end)?.at), version: VERSION.test(start?.version ?? exit?.version ?? '') ? start?.version ?? exit.version : null, build: /^[0-9a-f]{16}$/.test(ready?.build ?? '') ? ready.build : null,
      owner: r['server:reused'] ? 'reused' : one(start?.owner, ['shell', 'other']), readyMs: whole(ready?.up), ranMs: whole((exit ?? end ?? fatal)?.up),
      end: fatal ? 'fatal' : r['server:reused'] && code === 0 ? 'reused' : why && code === 0 ? 'asked' : !over && me?.gen === gen ? 'running' : 'unknown',
      ...(why ? { why } : {}), code, signal: whole(exit?.signal), seenBy: exit ? 'shell' : end ? 'server' : null,
      ...(fatal ? { fatal: { origin: one(fatal.origin, ['exception', 'rejection']), error: NAMES.has(fatal.error) ? fatal.error : 'other', ...(CODES.has(fatal.code) ? { code: fatal.code } : {}), ...(/^[\w.-]{1,80}$/.test(fatal.module ?? '') ? { module: fatal.module } : {}) } } : {}),
    };
  });
  return { on: recording(env), runs: out.sort((a, b) => b.at - a.at).slice(0, most) };
}
