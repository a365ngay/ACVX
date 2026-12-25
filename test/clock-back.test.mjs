/*
 * The computer's clock is set back while ACVX waits (time taken from the network, a virtual machine that goes on): a wait of a
 * second must not become one of an hour. In processes of their own, for some of these waits hold up the whole program.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const url = (f) => JSON.stringify(new URL(`../src/${f}`, import.meta.url).href);
/** Runs `code` where the clock goes back an hour 300 ms after `back()`; what it prints, or 'still waiting'. */
async function run(code, ms = 20_000) {
  const p = spawn(process.execPath, ['--no-warnings', '--input-type=module', '-e', `const real = Date.now;
    const back = () => { const t = performance.now(); Date.now = () => real() - (performance.now() - t > 300 ? 3_600_000 : 0); };
    ${code}`]);
  let out = '', err = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { err += d; });
  const limit = setTimeout(() => { out = 'still waiting'; p.kill('SIGKILL'); }, ms);
  await once(p, 'close');
  clearTimeout(limit);
  assert.equal(err, '');
  return out;
}

test('a lock that another has is given up after the time that was said', { timeout: 60_000 }, async () => {
  const file = JSON.stringify(join(mkdtempSync(join(tmpdir(), 'acm-clock-')), 'a.lock'));
  assert.equal(await run(`const { aloneIn, aloneSync } = await import(${url('store-lock.mjs')});
    await aloneIn(${file}, async () => {
      back();
      const said = aloneSync(${file}, (held) => held, { wait: 700 });
      back();
      const other = await aloneIn(${file}, () => 'had it', { wait: 700 }).catch((e) => e.code);
      process.stdout.write(said + ' ' + other);
    });`), 'false STORE_BUSY');
});

test('what was copied is asked for only so long before a paste is refused', { timeout: 60_000 }, async () => {
  assert.match(await run(`const { Clip } = await import(${url('desktop/x11-clip.mjs')});
    const names = new Map([['PRIMARY', 1]]), number = (n) => { if (!names.has(n)) names.set(n, 200 + names.size); return names.get(n); };
    // program 77 has the selection and never answers
    const clip = await Clip.start({ root: 5, room: 1000, id: () => 100, sync: async () => {}, atom: async (n) => number(n), atomName: async () => 'UTF8_STRING',
      ask: async (_op, _d, b) => { const m = Buffer.alloc(32); m.writeUInt32LE(b.readUInt32LE(0) === 1 ? 77 : 0, 8); return m; }, setProperty() {}, property: async () => null, tell() {} });
    back();
    await clip.paste('a', async () => { process.stdout.write('pressed'); }, 1).catch((e) => process.stdout.write(e.message));`), /^Chưa dán: không sao lưu được/);
});
