import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';

import { findNpm } from '../src/cli-install.mjs';
import { createCliUpdates, newer, npmCopy, npmRunner, run } from '../src/cli-update.mjs';
import { resolveRunSettings } from '../src/config.mjs';
import { claudeModels } from '../src/models.mjs';
import { initAcm } from '../src/profiles.mjs';
import { claudeGlobalConfigFile } from '../src/paths.mjs';
import { forgetBins } from '../src/spawnx.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root, claudeBase } = makeSandbox();
const cfg = initAcm({ log: silent });
const isWin = process.platform === 'win32';
const PKG = '@anthropic-ai/claude-code';

/** A global npm folder with a Claude Code that only knows its version (or does not start at all). */
function install(prefix, version, { broken = false } = {}) {
  const dir = join(prefix, ...(isWin ? [] : ['lib']), 'node_modules', ...PKG.split('/'));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: PKG, version }));
  writeFileSync(join(dir, 'cli.js'), `#!${process.execPath}\n${broken ? 'process.exit(3)' : `console.log('${version} (Claude Code)')`};\n`);
  if (isWin) writeFileSync(join(prefix, 'claude.cmd'), `@"%dp0%\\node.exe" "%dp0%\\node_modules\\${PKG.replace('/', '\\')}\\cli.js" %*\n`);
  else {
    mkdirSync(join(prefix, 'bin'), { recursive: true });
    chmodSync(join(dir, 'cli.js'), 0o755);
    writeFileSync(join(prefix, 'bin', 'claude'), ''); // replaced by the link below
  }
  return dir;
}
async function sandbox(name, version) {
  const prefix = join(root, name);
  const dir = install(prefix, version);
  if (!isWin) {
    const { rmSync, symlinkSync } = await import('node:fs');
    rmSync(join(prefix, 'bin', 'claude'));
    symlinkSync(join(dir, 'cli.js'), join(prefix, 'bin', 'claude'));
  }
  forgetBins();
  const env = { ...process.env, PATH: [isWin ? prefix : join(prefix, 'bin'), process.env.PATH ?? process.env.Path].join(delimiter) };
  delete env.Path;
  return { prefix, dir, env };
}
/** npm that knows one newest version and writes what it is told to install. */
function fakeNpm(box, latest, { broken = [] } = {}) {
  const calls = [];
  const npm = async (args) => {
    calls.push(args.join(' '));
    if (args[0] === 'view') return { code: 0, out: `${latest}\n` };
    const version = args.at(-1).split('@').at(-1);
    const dir = join(box.dir);
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: PKG, version }));
    writeFileSync(join(dir, 'cli.js'), `#!${process.execPath}\n${broken.includes(version) ? 'process.exit(3)' : `console.log('${version} (Claude Code)')`};\n`);
    return { code: 0, out: '' };
  };
  return { npm, calls };
}
const until = async (updates) => { while (updates.working()) await updates.working().done; };
const claude = (updates) => updates.list().find((c) => c.id === 'claude');

test('versions are compared as numbers, and a preview is never newer', () => {
  assert.ok(newer('2.1.354', '2.1.99'));
  assert.ok(newer('3.0.0', '2.9.9'));
  assert.ok(!newer('2.1.336', '2.1.336'));
  assert.ok(!newer('2.1.335', '2.1.336'));
  assert.ok(!newer('2.2.0-beta.1', '2.1.336'));
  assert.ok(!newer(null, '2.1.336'));
});

test('an update waits for the running turns, then replaces the copy ACVX runs', async () => {
  const box = await sandbox('one', '2.1.336');
  assert.equal(npmCopy('claude', null, box.env).version, '2.1.336');
  const { npm, calls } = fakeNpm(box, '2.1.355');
  let turns = 1;
  let released = 0;
  const updates = createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => turns > 0, release: () => { released += 1; }, npm });
  await updates.check();
  assert.equal(claude(updates).newer, '2.1.355');
  assert.equal(updates.tick(), null, 'nobody asked, and it is not on');
  updates.want('claude');
  assert.equal(claude(updates).state, 'waiting');
  assert.equal(claude(updates).version, '2.1.336');
  turns = 0;
  updates.tick();
  assert.equal(claude(updates).state, 'updating');
  assert.equal(updates.working().label, 'Claude Code');
  await until(updates);
  assert.equal(released, 1);
  assert.equal(claude(updates).version, '2.1.355');
  assert.equal(claude(updates).newer, null);
  assert.equal(claude(updates).state, null);
  assert.ok(calls.at(-1).includes(`--prefix ${realpathSync(box.prefix)}`), 'in the place it is run from'); // /var is a link on a Mac
  assert.ok(!existsSync(join(process.env.ACM_HOME, 'cli-update.json')));
});

test('a new version that does not run is taken back, and not tried again by itself', async () => {
  const box = await sandbox('two', '2.1.336');
  const { npm, calls } = fakeNpm(box, '2.1.355', { broken: ['2.1.355'] });
  const updates = createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, auto: () => true, npm });
  await updates.check();
  updates.tick();
  await until(updates);
  assert.equal(claude(updates).version, '2.1.336');
  assert.match(claude(updates).last.error, /đã trả lại bản cũ/);
  const before = calls.length;
  assert.equal(updates.tick(), null);
  assert.equal(calls.length, before);
});

test('ACVX ended in the middle of an update: the old one is put back if the command does not run', async () => {
  const box = await sandbox('three', '2.1.355');
  writeFileSync(join(box.dir, 'cli.js'), `#!${process.execPath}\nprocess.exit(3);\n`);
  const marker = join(process.env.ACM_HOME, 'cli-update.json');
  writeFileSync(marker, JSON.stringify({ id: 'claude', prefix: box.prefix, from: '2.1.336' }));
  const { npm } = fakeNpm(box, '2.1.355');
  const updates = createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm });
  await updates.recover();
  assert.equal(JSON.parse(readFileSync(join(box.dir, 'package.json'), 'utf8')).version, '2.1.336');
  assert.ok(!existsSync(marker));
  assert.equal(updates.recover(), null);
});

const marker = join(process.env.ACM_HOME, 'cli-update.json');
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
/** A process of our own that goes on until it is ended. */
async function other() {
  const { spawn } = await import('node:child_process');
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const gone = new Promise((r) => { child.on('exit', r); });
  // ended twice is ended: its number may be another program's by then (Windows gives it away after some seconds)
  return { pid: child.pid, end: () => { child.kill('SIGKILL'); return gone; } };
}

test('an npm that hangs is ended with what it started, and the messages behind it go on', async () => {
  const pids = join(root, 'pids');
  const hang = `const c = require('child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' }); require('fs').writeFileSync(${JSON.stringify(pids)}, process.pid + ' ' + c.pid); setInterval(() => {}, 1000);`;
  const t = Date.now();
  const r = await run(process.execPath, ['-e', hang], { env: process.env, timeout: 2500 });
  assert.equal(r.code, null);
  assert.ok(Date.now() - t < 20_000);
  const both = readFileSync(pids, 'utf8').split(' ').map(Number);
  for (let i = 0; i < 50 && both.some(alive); i += 1) await new Promise((ok) => { setTimeout(ok, 100); });
  assert.deepEqual(both.filter(alive), []);
});

test('a package file cut short stops neither ACVX nor the repair', async () => {
  const box = await sandbox('cut', '2.1.355');
  writeFileSync(join(box.dir, 'package.json'), '');
  writeFileSync(join(box.dir, 'cli.js'), '');
  assert.equal(npmCopy('claude', null, box.env), null);
  writeFileSync(marker, JSON.stringify({ id: 'claude', prefix: box.prefix, from: '2.1.336' }));
  const { npm } = fakeNpm(box, '2.1.355');
  const updates = createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm });
  updates.want('claude');
  assert.doesNotThrow(() => updates.list());
  await updates.recover();
  assert.equal(claude(updates).version, '2.1.336');
  assert.ok(!existsSync(marker));
});

test('a program that ends well but says nothing does not count as working', async () => {
  const box = await sandbox('silent', '2.1.355');
  writeFileSync(join(box.dir, 'cli.js'), `#!${process.execPath}\nprocess.exit(0);\n`);
  writeFileSync(marker, JSON.stringify({ id: 'claude', prefix: box.prefix, from: '2.1.336' }));
  const { npm, calls } = fakeNpm(box, '2.1.355');
  await createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm }).recover();
  assert.equal(calls.length, 1);
  assert.ok(!existsSync(marker));
});

test('settings that cannot be read right now do not end ACVX from its timer', async () => {
  const box = await sandbox('settings', '2.1.336');
  const { npm } = fakeNpm(box, '2.1.355');
  let broken = false;
  const updates = createCliUpdates({ cfg: () => { if (broken) throw new Error('Cannot read JSON'); return cfg; }, env: box.env, busy: () => false, npm });
  await updates.check();
  broken = true;
  assert.doesNotThrow(() => { updates.want('claude'); updates.tick(); });
});

test('nothing could be downloaded: what was there is kept as it is, and it may be tried again', async () => {
  const box = await sandbox('offline', '2.1.336');
  const { npm, calls } = fakeNpm(box, '2.1.355');
  const updates = createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, auto: () => true, npm: async (args) => (args[0] === 'view' ? npm(args) : (calls.push(args.join(' ')), { code: 1, out: 'ENOTFOUND' })) });
  await updates.check();
  updates.tick();
  await until(updates);
  assert.equal(calls.filter((c) => c.startsWith('install')).length, 1, 'no second install to go back');
  assert.match(claude(updates).last.error, /bản cũ vẫn dùng được/);
  assert.ok(!existsSync(marker));
  assert.equal(updates.tick(), null, 'not again at once');
});

test('neither version could be installed: the next start knows it and repairs it', async () => {
  const box = await sandbox('both', '2.1.336');
  const { npm } = fakeNpm(box, '2.1.355');
  const spoil = async (args) => { if (args[0] === 'view') return npm(args); writeFileSync(join(box.dir, 'cli.js'), 'process.exit(3);'); return { code: 1, out: 'EPERM' }; };
  const updates = createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm: spoil });
  await updates.check();
  updates.want('claude');
  await until(updates);
  assert.match(claude(updates).last.error, /hãy cài bằng npm/);
  assert.equal(JSON.parse(readFileSync(marker, 'utf8')).from, '2.1.336');
  assert.equal(updates.tick(), null, 'not again at once');
  const later = createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm });
  await later.recover();
  assert.equal(claude(later).version, '2.1.336');
  assert.ok(!existsSync(marker));
});

test('another ACVX that is at it is left alone; its npm that outlived it is waited for', async () => {
  const box = await sandbox('second', '2.1.336');
  writeFileSync(join(box.dir, 'cli.js'), 'process.exit(3);');
  const { npm, calls } = fakeNpm(box, '2.1.355');
  const [first, theirs] = [await other(), await other()];
  try {
    const mark = { id: 'claude', prefix: box.prefix, from: '2.1.336', at: Date.now(), owner: first.pid, npm: theirs.pid };
    writeFileSync(marker, JSON.stringify(mark));
    const updates = createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm });
    assert.equal(updates.recover(), null);
    assert.ok(existsSync(marker));
    await first.end();
    const done = updates.recover();
    await new Promise((r) => { setTimeout(r, 1500); });
    assert.deepEqual(calls, []);
    await theirs.end();
    await done;
    assert.equal(calls.length, 1);
    assert.ok(!existsSync(marker));
  } finally { for (const p of [first, theirs]) await p.end(); }
});

test('ACVX that is quitting starts no update, whatever ends then', async () => {
  const box = await sandbox('quit', '2.1.336');
  const { npm, calls } = fakeNpm(box, '2.1.355');
  let turns = 1;
  const updates = createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => turns > 0, npm });
  await updates.check();
  updates.want('claude');
  updates.close();
  turns = 0;
  assert.equal(updates.tick(), null);
  assert.ok(!calls.some((c) => c.startsWith('install')));
});

test('a sign-in window opens after the update, not in the middle of it', async () => {
  const { createLogins } = await import('../src/web/logins.mjs');
  let over;
  const opened = [];
  const { logins, startLogin } = createLogins({ env: process.env, spawnLogin: (name) => { opened.push(name); }, updating: () => new Promise((r) => { over = r; }) });
  startLogin('claude-main');
  assert.ok(logins.has('claude-main'), 'and no other update begins before it');
  await new Promise((r) => { setImmediate(r); });
  assert.deepEqual(opened, []);
  over();
  await new Promise((r) => { setImmediate(r); });
  assert.deepEqual(opened, ['claude-main']);
});

test('the real npm: asked for the newest version, it replaces the copy in its own folder', { skip: !findNpm() }, async () => {
  const { createHash } = await import('node:crypto');
  const { createServer } = await import('node:http');
  const { gzipSync } = await import('node:zlib');
  // a registry on this computer with two versions of the package
  const tar = (files) => Buffer.concat([...Object.entries(files).flatMap(([name, text]) => {
    const body = Buffer.from(text);
    const head = Buffer.alloc(512);
    head.write(`package/${name}`, 0); head.write('0000755\0', 100); head.write('0000000\0', 108); head.write('0000000\0', 116);
    head.write(`${body.length.toString(8).padStart(11, '0')}\0`, 124); head.write('00000000000\0', 136); head.write('        ', 148);
    head.write('0', 156); head.write('ustar\0', 257); head.write('00', 263);
    head.write(`${head.reduce((a, x) => a + x, 0).toString(8).padStart(6, '0')}\0 `, 148);
    return [head, body, Buffer.alloc((512 - (body.length % 512)) % 512)];
  }), Buffer.alloc(1024)]);
  const packs = Object.fromEntries(['2.1.336', '2.1.355'].map((version) => [version, gzipSync(tar({
    'package.json': JSON.stringify({ name: PKG, version, bin: { claude: 'cli.js' } }),
    'cli.js': `#!/usr/bin/env node\nconsole.log('${version} (Claude Code)');\n`,
  }))]));
  const registry = createServer((req, res) => {
    const pack = /(\d+\.\d+\.\d+)\.tgz$/.exec(req.url)?.[1];
    if (pack) return res.end(packs[pack]);
    const base = `http://127.0.0.1:${registry.address().port}`;
    res.setHeader('content-type', 'application/json');
    return res.end(JSON.stringify({ name: PKG, 'dist-tags': { latest: '2.1.355' }, versions: Object.fromEntries(Object.entries(packs).map(([version, data]) => [version, {
      name: PKG, version, bin: { claude: 'cli.js' }, dist: { tarball: `${base}/${version}.tgz`, integrity: `sha512-${createHash('sha512').update(data).digest('base64')}` },
    }])) }));
  });
  await new Promise((r) => { registry.listen(0, '127.0.0.1', r); });
  try {
    const prefix = join(root, 'npm-real');
    mkdirSync(prefix, { recursive: true });
    writeFileSync(join(root, 'npmrc'), '');
    const env = {
      ...process.env, PATH: [isWin ? prefix : join(prefix, 'bin'), process.env.PATH ?? process.env.Path].join(delimiter),
      npm_config_registry: `http://127.0.0.1:${registry.address().port}/`, npm_config_userconfig: join(root, 'npmrc'), npm_config_cache: join(root, 'npm-cache'), npm_config_update_notifier: 'false',
    };
    delete env.Path;
    const first = await npmRunner(env)(['install', '-g', '--prefix', prefix, `${PKG}@2.1.336`], 120_000);
    assert.equal(first.code, 0, first.out);
    forgetBins();
    const updates = createCliUpdates({ cfg: () => cfg, env, busy: () => false });
    assert.equal(claude(updates).version, '2.1.336');
    await updates.check();
    assert.equal(claude(updates).newer, '2.1.355');
    updates.want('claude');
    await until(updates);
    assert.equal(claude(updates).last.error, undefined);
    assert.equal(claude(updates).version, '2.1.355');
  } finally { registry.close(); registry.closeAllConnections(); }
});

test('a program another window has open is left alone, and messages do not wait for it', { skip: !isWin }, async () => {
  const { copyFileSync } = await import('node:fs');
  const { spawn } = await import('node:child_process');
  const box = await sandbox('four', '2.1.336');
  const exe = join(box.dir, 'other.exe');
  copyFileSync(process.execPath, exe);
  const open = spawn(exe, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  await new Promise((r) => { setTimeout(r, 500); });
  const { npm, calls } = fakeNpm(box, '2.1.355');
  const updates = createCliUpdates({ cfg: () => cfg, env: box.env, busy: () => false, npm, wait: async () => {} });
  try {
    await updates.check();
    updates.want('claude');
    await until(updates);
    assert.equal(claude(updates).version, '2.1.336');
    assert.equal(claude(updates).state, 'waiting');
    assert.ok(!calls.some((c) => c.startsWith('install')));
    assert.equal(updates.tick(), null, 'not again at once');
  } finally { const gone = new Promise((r) => { open.on('exit', r); }); open.kill(); await gone; }
});

test('a model that needs a newer Claude Code is named as such, not offered', async () => {
  const file = claudeGlobalConfigFile({ provider: 'claude', base: true, home: claudeBase });
  const was = existsSync(file) ? readFileSync(file, 'utf8') : '{}';
  writeFileSync(file, JSON.stringify({ ...JSON.parse(was), additionalModelOptionsCache: [
    { value: 'cc-update-required-1', label: 'Opus 5.6 (disabled)', description: 'Update to 2.1.354+ to use Opus 5.6', disabled: true },
    { value: 'cc-update-required-2', label: 'Nova 9 (disabled)', description: 'Update to 9.0.0+ to use Nova 9', disabled: true },
  ] }));
  try {
    const old = await sandbox('five', '2.1.336');
    const list = claudeModels(cfg, { ...old.env });
    assert.equal(list.filter((m) => m.label === 'Opus 5.6').length, 1);
    assert.equal(list.find((m) => m.id === 'claude-opus-5-6').needs, '2.1.354');
    assert.equal(list.find((m) => m.id === 'claude-sonnet-5-6').needs, '2.1.354');
    assert.equal(list.find((m) => m.label === 'Nova 9').needs, '9.0.0');
    assert.equal(list.find((m) => m.id === 'claude-opus-5-5').needs, undefined);

    // after the update, what the old one had written down no longer counts
    const now = await sandbox('six', '2.1.355');
    const after = claudeModels(cfg, { ...now.env });
    assert.equal(after.find((m) => m.id === 'claude-opus-5-6').needs, undefined);
    assert.equal(after.find((m) => m.label === 'Nova 9').needs, '9.0.0');
  } finally { writeFileSync(file, was); }

  // chosen in an older ACVX, which offered it: the turn runs on the usual model instead of failing
  const picked = { byProvider: { claude: { model: 'cc-update-required-1' } } };
  assert.equal(resolveRunSettings(cfg, { provider: 'claude', model: 'sonnet' }, picked).model, 'sonnet');
  assert.equal(resolveRunSettings(cfg, { provider: 'claude' }, { byProvider: { claude: { model: 'opus' } } }).model, 'opus');
});
