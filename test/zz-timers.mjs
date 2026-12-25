// for finding a wait that never ends: goes before merging
import { writeSync } from 'node:fs';
const real = globalThis.setTimeout, clear = globalThis.clearTimeout, open = new Map();
const d0 = Date.now(), p0 = performance.now();
const drift = () => Math.round((Date.now() - d0) - (performance.now() - p0));
let worst = 0, said = 0;
globalThis.setTimeout = (f, ms, ...a) => {
  const t = real((...b) => { open.delete(t); f(...b); }, ms, ...a);
  open.set(t, { ms, at: performance.now(), drift: drift(), from: new Error().stack.split('\n').slice(2, 6).map((l) => l.trim()).join(' < ') });
  return t;
};
globalThis.clearTimeout = (t) => { open.delete(t); clear(t); };
setInterval(() => {
  const now = drift();
  if (Math.abs(now) > Math.abs(worst) + 200) { worst = now; writeSync(2, `ZZ clock of the computer moved: ${now} ms against the steady one, after ${Math.round(performance.now() - p0)} ms\n`); }
  const late = [...open.values()].filter((t) => performance.now() - t.at > 20_000 || t.ms > 20_000 && t.ms < 1e8);
  if (late.length && said++ < 5) writeSync(2, `ZZ waiting: ${JSON.stringify(late.map((t) => ({ ...t, age: Math.round(performance.now() - t.at) })))} drift ${now} active ${process.getActiveResourcesInfo()}\n`);
}, 1000).unref();
