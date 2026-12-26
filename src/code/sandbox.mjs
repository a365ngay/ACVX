/*
 * Runs one piece of an agent's JavaScript for code-mcp.mjs, in a process of its own that can do nothing by itself:
 * node --permission (no files, programs or addons; one worker, the guard below), an empty environment, no code from strings, and nothing
 * of this realm in reach of the code. It gets data only by asking its parent, which checks every request.
 *
 * node:vm alone is no wall: an object of this realm in the hands of the code can lead to all of it. So only
 * strings pass: the code leaves its requests in a queue inside its own context, which is read from here, and answers
 * go in as a string. The network is what --permission of Node 22 and 24 does not close; without a way out of the
 * context there is nothing to open it with, and what could is taken out of this realm too, before the code runs.
 * Node itself lets one kind through (an error of import() when the stack is full): what that leads to is frozen, and
 * makes no function from text.
 *
 * Code that never pauses keeps this process from seeing that its parent is gone (the CLI was ended by force). So
 * everything of the code runs under a time limit of vm's own: its promises go on only inside such a run (`tick`).
 * Node itself may still look at something of the code outside of one (a promise it rejected, with a prototype of its
 * own making). So a guard on another thread ends the whole process a little after the time is up, whatever happens here.
 *
 * Lines of JSON on stdin and stdout. In: { code, timeMs }, then { id, value } or { id, error }. Out: { id, call, args },
 * { log }, and at last { done } or { failed }.
 */
import { createInterface } from 'node:readline';
import vm from 'node:vm';
import { Worker } from 'node:worker_threads';

/*
 * Runs inside the context, before the code. Nothing in it is from outside. take, give, waits and end are called from
 * outside, with no time limit: they use nothing the code can have changed (a built-in, a setter on a prototype), and
 * what an answer sets off waits in a microtask for the next tick().
 */
const PRELUDE = `(() => {
  'use strict';
  const { stringify, parse } = JSON;
  const { apply, defineProperty } = Reflect, { then } = Promise.prototype;
  const waiting = { __proto__: null }, out = { __proto__: null }, came = { __proto__: null };
  let seq = 0, open = 0, said = 0, taken = 0, last = 0, first = 0;
  const say = (x) => { const s = stringify(x); out[said] = s; said += 1; };
  const call = (name, args) => new Promise((ok, no) => { const id = ++seq; waiting[id] = { __proto__: null, ok, no }; open += 1; say({ id, call: name, args }); });
  const ready = Promise.resolve();
  defineProperty(ready, 'constructor', { __proto__: null, value: undefined }); // then() asks it which promise to make
  const answer = () => {
    while (first < last) {
      const line = came[first]; delete came[first]; first += 1;
      const m = parse(line), w = waiting[m.id];
      if (!w) continue;
      delete waiting[m.id]; open -= 1;
      if (typeof m.error === 'string') w.no(new Error(m.error)); else w.ok(m.value);
    }
  };
  const show = (v) => { if (typeof v === 'string') return v; if (v instanceof Error) return [String(v), ...String(v.stack || '').split('\\n').filter((l) => l.includes('code.js:'))].join('\\n'); try { return stringify(v, null, 1) ?? String(v); } catch { return String(v); } };
  const text = (v, what) => { if (typeof v !== 'string') throw new TypeError(what + ' must be a string'); return v; };
  /* A glob as a regular expression: ** * ? [a-z] {a,b}. Here, as a hard one may take for ever and only this is stopped then. */
  const globRe = (g) => {
    let re = '', depth = 0;
    for (let i = 0; i < g.length; i += 1) {
      const c = g[i];
      if (c === '*' && g[i + 1] === '*') {
        while (g[i + 1] === '*') i += 1;
        if (g[i + 1] === '/' ) { i += 1; re += '(?:.*/)?'; } else re += '.*';
      } else if (c === '*') re += '[^/]*';
      else if (c === '?') re += '[^/]';
      else if (c === '[' && g.indexOf(']', i + 2) > 0) { const e = g.indexOf(']', i + 2); re += '[' + g.slice(i + 1, e).replace(/^!/, '^').replace(/[\\[\\]]/g, '\\\\$&') + ']'; i = e; }
      else if (c === '{' && g.indexOf('}', i) > 0) { depth += 1; re += '(?:'; } else if (c === '}' && depth) { depth -= 1; re += ')'; } else if (c === ',' && depth) re += '|';
      else re += c.replace(/[.*+?^$()|[\\]{}\\\\]/, '\\\\$&');
    }
    return new RegExp('^' + re + ')'.repeat(depth) + '$');
  };
  const lists = new Map();
  const project = {
    async files(glob = '**/*') {
      const g = text(glob, 'glob').replaceAll('\\\\', '/').replace(/^\\.\\//, ''), re = globRe(g);
      const under = /^[^*?[{]*\\//.exec(g)?.[0] ?? '';
      if (!lists.has(under)) lists.set(under, call('files', { under }));
      return (await lists.get(under)).filter((f) => re.test(f));
    },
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
  // the last two call the code back when memory is freed, or let it see that: under no time limit
  for (const name of ['WebAssembly', 'SharedArrayBuffer', 'Atomics', 'FinalizationRegistry', 'WeakRef']) delete globalThis[name];
  Object.defineProperty(globalThis, 'project', { value: Object.freeze(project) });
  Object.defineProperty(globalThis, 'console', { value: Object.freeze({ log, info: log, warn: log, error: log }) });
  return {
    take: () => { if (taken === said) return ''; const s = out[taken]; delete out[taken]; taken += 1; return s; },
    give: (line) => { came[last] = line; last += 1; apply(then, ready, [answer]); },
    waits: () => open,
    end: (p) => { apply(then, ready, [() => { apply(then, p, [(v) => say({ done: v === undefined ? '' : show(v) }), (e) => say({ failed: show(e) })]); }]); },
  };
})()`;

const guard = new Worker(`const { parentPort } = require('node:worker_threads');
parentPort.once('message', (ms) => { setTimeout(() => process.kill(process.pid, 'SIGKILL'), ms); parentPort.postMessage('on'); });`, { eval: true });
const { stdin, stdout } = process;
const exit = process.exit.bind(process);
const write = stdout.write.bind(stdout);
// What the code rejects and looks at later is its own affair; without this Node would end here, and print the error with code of its.
process.on('unhandledRejection', () => {});
const later = setImmediate;
const wait = setTimeout;
const { stringify, parse } = JSON;
for (const name of ['process', 'fetch', 'WebSocket', 'EventSource', 'Request', 'Response', 'Worker', 'BroadcastChannel', 'MessageChannel', 'navigator', 'localStorage', 'sessionStorage', 'WebAssembly', 'Buffer', 'require']) {
  try { delete globalThis[name]; } catch { /* not in this Node */ }
}

const LINES_MAX = 20_000; // requests and prints of one run, and how much text: what the parent has to hold
const TEXT_MAX = 32 * 1024 * 1024;
const nothing = new vm.Script('0');
let inside = null;
let over = false;
let due = false;
let idle = 0; // times in a row there was nothing to wait for
let lines = 0;
let size = 0;
let context = null;
let timeMs = 60_000;
let early = null; // what came before the code could begin

function fail(e) {
  if (over) return;
  over = true;
  write(`${stringify({ failed: String(e) })}\n`, () => exit(0));
}

const late = () => fail(`Stopped: the code ran longer than ${timeMs / 1000} seconds.`);

/** Lets the code go on with what it got. */
function tick() {
  // what is thrown here is of the code's realm, and is not looked at: it can only be the time
  try { nothing.runInContext(context, { timeout: timeMs }); return true; } catch { late(); return false; }
}

function drain() {
  due = false;
  if (over || !tick()) return;
  for (;;) {
    const s = inside.take();
    if (typeof s !== 'string' || !s) break;
    lines += 1;
    size += s.length;
    if (lines > LINES_MAX || size > TEXT_MAX) { fail(`Stopped: more than ${LINES_MAX} calls, or too much text.`); return; }
    write(`${s}\n`);
    if (s.startsWith('{"done":') || s.startsWith('{"failed":')) { over = true; break; }
  }
  if (!over && inside.waits() === 0) {
    // an import() is refused a few turns later, in Node 22 later than in 24
    if ((idle += 1) > 20) { fail('The code waits for something that never comes.'); return; }
    if (!due) { due = true; wait(drain, 10); }
  } else idle = 0;
  if (over) write('', () => exit(0));
}

function begin(code) {
  context = vm.createContext(vm.constants.DONT_CONTEXTIFY, { microtaskMode: 'afterEvaluate', codeGeneration: { strings: false, wasm: false } });
  inside = vm.runInContext(PRELUDE, context, { filename: 'project.js' });
  let script;
  try {
    script = new vm.Script(`(async () => {\n${code}\n})()`, {
      filename: 'code.js', lineOffset: -1,
      importModuleDynamically: () => { throw 'import is not available here'; }, // a string: an Error would be of this realm
    });
    // The code must be the whole body of the function. One that closes it goes on outside, and could throw at us here an
    // object that does something when it is looked at. No text fits both: after }) or }, this one is wrong.
    new vm.Script(`async function code() {\n${code}\n}`, { filename: 'code.js', lineOffset: -1 });
  } catch (e) { fail(e); return; }
  try { inside.end(script.runInContext(context, { timeout: timeMs })); } catch { late(); return; }
  later(drain);
}

createInterface({ input: stdin, crlfDelay: Infinity }).on('line', (line) => {
  if (over) return;
  if (!early) {
    const m = parse(line);
    timeMs = m.timeMs ?? timeMs;
    early = [];
    guard.once('error', () => fail('The guard of the time limit did not start.')).once('message', () => {
      guard.unref();
      begin(m.code);
      if (!over) early.forEach(inside.give);
    }).postMessage(timeMs + 2000);
    return;
  }
  if (!inside) { early.push(line); return; }
  inside.give(line);
  if (!due) { due = true; later(drain); } // several answers at once are one step on
}).on('close', () => exit(0));
