/* How ACVX ends itself (src/leave.mjs): with its code, after what is to be done at the end, whatever is still open. */
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { test } from 'node:test';

const MOD = new URL('../src/leave.mjs', import.meta.url).href;
const child = (body) => ['--no-warnings', '--input-type=module', '-e', `import { leave } from ${JSON.stringify(MOD)};\n${body}`];
const run = (body) => spawnSync(process.execPath, child(body), { encoding: 'utf8', timeout: 20_000 });

test('ends with its code, once what is to be done at the end is done, once, with a server and a timer still open', () => {
  for (const code of [0, 3]) {
    const r = run(`import { createServer } from 'node:http';
      createServer().listen(0, '127.0.0.1', () => { process.stdout.write('said '); leave(${code}); process.stdout.write('after'); });
      setInterval(() => {}, 1000);
      process.once('exit', (c) => process.stdout.write('end ' + c));`);
    assert.deepEqual([r.status, r.signal, r.stdout, r.stderr], [code, null, `said end ${code}`, '']);
  }
});

test('no code: 0; something at the end that fails is told, and it ends with its code', () => {
  assert.equal(run('leave();').status, 0);
  const r = run("process.on('exit', () => { throw new Error('at the end'); }); leave(0);");
  assert.equal(r.status, 0);
  assert.match(r.stderr, /at the end/);
});

test('R4-03: what fails at the end keeps nothing else from being done, each once', { skip: process.platform === 'win32' && 'Windows has only process.exit()' }, () => {
  const r = run("process.on('exit', () => { throw new Error('first'); }); process.once('exit', () => process.stdout.write('kept ')); process.on('exit', (c) => process.stdout.write('last ' + c)); leave(5);");
  assert.deepEqual([r.status, r.stdout], [5, 'kept last 5']);
  assert.match(r.stderr, /first/);
});

test('its port is free and its output is closed once it has ended', async () => {
  const out = await new Promise((ok, no) => { execFile(process.execPath, child("import { createServer } from 'node:http'; const s = createServer(); s.listen(0, '127.0.0.1', () => { console.log(s.address().port); setTimeout(leave, 50); });"), { timeout: 20_000 }, (e, o) => (e ? no(e) : ok(o))); });
  await assert.rejects(fetch(`http://127.0.0.1:${out.trim()}/`));
});

test('compilers at work while it ends: it ends all the same', { skip: process.platform === 'win32' && 'Windows has only process.exit()', timeout: 120_000 }, async () => {
  const busy = `const f = []; for (let i = 0; i < 150; i += 1) f.push(new Function('a', 'let s = ' + i + '; for (let j = 0; j < 400; j += 1) s += (a[j % 7] ?? j) * ' + i + '; return { s, t: [s, a] };'));
    let keep = []; for (let n = 0; n < 25; n += 1) for (const g of f) keep.push(g([1, 2, 3])); leave(0);`;
  for (let round = 0; round < 20; round += 1) {
    const all = await Promise.all(Array.from({ length: 4 }, () => new Promise((ok) => { execFile(process.execPath, child(busy), { timeout: 20_000, killSignal: 'SIGKILL' }, (e) => ok(e ? e.signal ?? e.code : 0)); })));
    assert.deepEqual(all, [0, 0, 0, 0]);
  }
});
