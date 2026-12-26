/*
 * Runs one piece of an agent's JavaScript for code-mcp.mjs, in a process of its own that can do nothing by itself:
 * node --permission (no files, programs, workers or addons), an empty environment, no code from strings, and nothing
 * of this realm in reach of the code. It gets data only by asking its parent, which checks every request.
 *
 * node:vm alone is no wall: one object of this realm in the hands of the code would lead to all of it. So only
 * strings pass: the code leaves its requests in a queue inside its own context, which is read from here, and answers
 * go in as a string. The network is what --permission of Node 22 and 24 does not close; without a way out of the
 * context there is nothing to open it with, and what could is taken out of this realm too, before the code runs.
 *
 * Code that never pauses keeps this process from seeing that its parent is gone (the CLI was ended by force). So
 * everything of the code runs under a time limit of vm's own: its promises go on only inside such a run (`tick`).
 *
 * Lines of JSON on stdin and stdout. In: { code, timeMs }, then { id, value } or { id, error }. Out: { id, call, args },
 * { log }, and at last { done } or { failed }.
 */
import { createInterface } from 'node:readline';
import vm from 'node:vm';

/* Runs inside the context, before the code. Nothing in it is from outside. */
const PRELUDE = `(() => {
  'use strict';
  const { stringify, parse } = JSON;
  const out = [], waiting = new Map();
  let seq = 0;
  const push = Array.prototype.push, shift = Array.prototype.shift, apply = Reflect.apply;
  const say = (x) => { apply(push, out, [stringify(x)]); };
  const call = (name, args) => new Promise((ok, no) => { const id = ++seq; waiting.set(id, [ok, no]); say({ id, call: name, args }); });
  const show = (v) => { if (typeof v === 'string') return v; if (v instanceof Error) return [String(v), ...String(v.stack || '').split('\\n').filter((l) => l.includes('code.js:'))].join('\\n'); try { return stringify(v, null, 1) ?? String(v); } catch { return String(v); } };
  const text = (v, what) => { if (typeof v !== 'string') throw new TypeError(what + ' must be a string'); return v; };
  const project = {
    files: (glob = '**/*') => call('files', { glob: text(glob, 'glob') }),
    dir: (path = '.') => call('dir', { path: text(path, 'path') }),
    read: (path, { from = 1, to = null } = {}) => call('read', { path: text(path, 'path') }).then((t) => {
      if (from === 1 && to === null) return t;
      return t.split('\\n').slice(Math.max(0, from - 1), to ?? undefined).join('\\n');
    }),
    async search(pattern, { glob = '**/*', limit = 200, ignoreCase = false } = {}) {
      const re = pattern instanceof RegExp ? new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, '')) : new RegExp(text(pattern, 'pattern'), ignoreCase ? 'i' : '');
      const files = await project.files(glob), found = [];
      for (let at = 0; at < files.length && found.length < limit;) {
        const got = await call('some', { paths: files.slice(at, at + 200) });
        at += got.next;
        for (const [file, all] of got.texts) {
          const lines = all.split('\\n');
          for (let i = 0; i < lines.length && found.length < limit; i++) if (re.test(lines[i])) found.push({ file, line: i + 1, text: lines[i].trim().slice(0, 300) });
        }
      }
      return found;
    },
  };
  const log = (...a) => say({ log: a.map(show).join(' ') });
  for (const name of ['WebAssembly', 'SharedArrayBuffer', 'Atomics']) delete globalThis[name];
  Object.defineProperty(globalThis, 'project', { value: Object.freeze(project) });
  Object.defineProperty(globalThis, 'console', { value: Object.freeze({ log, info: log, warn: log, error: log }) });
  return {
    take: () => (out.length ? apply(shift, out, []) : ''),
    give: (line) => { const m = parse(line); const w = waiting.get(m.id); waiting.delete(m.id); if (w) m.error ? w[1](new Error(m.error)) : w[0](m.value); },
    waits: () => waiting.size,
    end: (p) => { p.then((v) => say({ done: v === undefined ? '' : show(v) }), (e) => say({ failed: show(e) })); },
  };
})()`;

const { stdin, stdout } = process;
const exit = process.exit.bind(process);
const write = stdout.write.bind(stdout);
const later = setImmediate;
const { stringify, parse } = JSON;
for (const name of ['process', 'fetch', 'WebSocket', 'EventSource', 'Request', 'Response', 'Worker', 'BroadcastChannel', 'MessageChannel', 'navigator', 'localStorage', 'sessionStorage', 'WebAssembly', 'Buffer', 'require']) {
  try { delete globalThis[name]; } catch { /* not in this Node */ }
}

const nothing = new vm.Script('0');
let inside = null;
let over = false;
let context = null;
let timeMs = 60_000;

function fail(e) {
  if (over) return;
  over = true;
  write(`${stringify({ failed: String(e) })}\n`, () => exit(0));
}

/** Lets the code go on with what it got. */
function tick() {
  try { nothing.runInContext(context, { timeout: timeMs }); return true; } catch (e) { fail(e); return false; }
}

function drain() {
  if (over || !tick()) return;
  for (;;) {
    const s = inside.take();
    if (typeof s !== 'string' || !s) break;
    write(`${s}\n`);
    if (s.startsWith('{"done":') || s.startsWith('{"failed":')) { over = true; break; }
  }
  if (!over && inside.waits() === 0) {
    over = true;
    write(`${stringify({ failed: 'The code waits for something that never comes.' })}\n`);
  }
  if (over) write('', () => exit(0));
}

function begin(code) {
  context = vm.createContext(vm.constants.DONT_CONTEXTIFY, { microtaskMode: 'afterEvaluate', codeGeneration: { strings: false, wasm: false } });
  inside = vm.runInContext(PRELUDE, context, { filename: 'project.js' });
  try {
    const script = new vm.Script(`(async () => {\n${code}\n})()`, {
      filename: 'code.js', lineOffset: -1,
      importModuleDynamically: () => { throw 'import is not available here'; }, // a string: an Error would be of this realm
    });
    inside.end(script.runInContext(context, { timeout: timeMs }));
  } catch (e) { fail(e); return; }
  later(drain);
}

createInterface({ input: stdin, crlfDelay: Infinity }).on('line', (line) => {
  if (over) return;
  if (!inside) { const m = parse(line); timeMs = m.timeMs ?? timeMs; begin(m.code); return; }
  inside.give(line);
  later(drain);
}).on('close', () => exit(0));
