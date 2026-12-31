/*
 * The queue you watch over (src/night/): a stand-in for Codex that either holds its limits or does not, real Git, a real
 * store on disk. What the real Codex holds a job to is not shown here: tools/night-limits.mjs tries that, without an account.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadConfig, saveConfig } from '../src/config.mjs';
import { listed, allowed } from '../src/night/copy.mjs';
import { limitArgs } from '../src/night/limits.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { createNights } from '../src/night/service.mjs';
import { nightDir } from '../src/night/store.mjs';
import { initAcm } from '../src/profiles.mjs';
import { setProjectCheck } from '../src/projects.mjs';
import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const until = async (ok, what) => { for (let i = 0; !ok(); i += 1) { assert.ok(i < 1000, `waited in vain: ${what}`); await sleep(20); } };

/** Its `sandbox` keeps commands to what the arguments say when mode.txt says "holds"; `exec` does what the request says. */
const FAKE = `
import { spawnSync } from 'node:child_process'; import { appendFileSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'; import { dirname, join, resolve, sep } from 'node:path'; import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url)); const args = process.argv.slice(2); const mode = readFileSync(join(here, 'mode.txt'), 'utf8');
appendFileSync(join(here, 'calls.txt'), args[0] + '\\n');
if (args[0] === 'sandbox') {
  if (mode === 'none') { console.error('windows sandbox failed: Restricted read-only access requires the elevated Windows sandbox backend'); process.exit(1); }
  const cwd = args[args.indexOf('-C') + 1]; const [sh, ...rest] = args.slice(args.indexOf('--') + 1); const command = rest.at(-1);
  if (mode !== 'leaks') {
    const said = args.find((a) => a.includes('.filesystem=')); const roots = /":workspace_roots"=\\{([^}]*)\\}/.exec(said)[1];
    const may = [...roots.matchAll(/"([^"]+)"="write"/g)].map((m) => resolve(cwd, m[1])); const tmp = /,("(?:[^"\\\\]|\\\\.)*")="write"\\}$/.exec(said); if (tmp) may.push(JSON.parse(tmp[1]));
    const inside = (p, dirs) => dirs.some((d) => resolve(p) === resolve(d) || resolve(p).startsWith(resolve(d) + sep));
    for (const m of command.matchAll(/(> )?"([^"]+)"/g)) if (/^([A-Za-z]:|\\/)/.test(m[2]) && !inside(m[2], m[1] ? may : [cwd, ...may])) { console.error('denied'); process.exit(1); }
    if (command.includes('curl')) { console.log('curl 8.0'); process.exit(7); }
  }
  const r = spawnSync(sh, rest, { cwd, stdio: 'inherit', windowsVerbatimArguments: true }); process.exit(r.status ?? 1);
}
let text = ''; for await (const d of process.stdin) text += d;
writeFileSync(join(here, 'last.json'), JSON.stringify({ args, text, cwd: process.cwd() }));
const say = (m) => process.stdout.write(JSON.stringify(m) + '\\n');
say({ type: 'thread.started', thread_id: 't' });
if (/^quota/.test(text) && mode !== 'later') { say({ type: 'turn.failed', error: { message: "You've hit your usage limit. Try again in 2 hours." } }); process.exit(1); }
if (/^signed out/.test(text)) { say({ type: 'turn.failed', error: { message: '401 Unauthorized' } }); process.exit(1); }
say({ type: 'item.started', item: { id: '1', type: 'command_execution', command: 'work on it' } });
for (const m of text.matchAll(/^write (\\S+) (.*)$/gm)) { mkdirSync(dirname(m[1]), { recursive: true }); writeFileSync(m[1], m[2] + '\\n'); }
for (const m of text.matchAll(/^delete (\\S+)$/gm)) rmSync(m[1]);
if (/^link/m.test(text)) symlinkSync(here, 'src/away', 'junction');
if (/^then quota/m.test(text)) { say({ type: 'turn.failed', error: { message: "You've hit your usage limit. Try again in 2 hours." } }); process.exit(1); }
if (/^hang/m.test(text)) await new Promise((r) => setTimeout(r, 60000));
say({ type: 'item.completed', item: { id: '1', type: 'command_execution', command: 'work on it', exit_code: 0, status: 'completed' } });
say({ type: 'item.completed', item: { id: '2', type: 'agent_message', text: 'It is done.' } });
say({ type: 'turn.completed', usage: { input_tokens: 100, output_tokens: 20 } });
`;
function setup({ mode = 'holds' } = {}) {
  const dir = mkdtempSync(join(root, 'night-'));
  const env = { ...process.env, ACM_HOME: join(dir, 'acm') };
  initAcm({ env, log: silent });
  const cli = join(dir, 'cli'); mkdirSync(cli);
  writeFileSync(join(cli, 'fake.mjs'), FAKE); writeFileSync(join(cli, 'mode.txt'), mode); writeFileSync(join(cli, 'calls.txt'), '');
  const bin = join(cli, process.platform === 'win32' ? 'codex.cmd' : 'codex');
  if (process.platform === 'win32') writeFileSync(bin, '"%dp0%\\fake.mjs"');
  else writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${join(cli, 'fake.mjs')}" "$@"\n`, { mode: 0o755 });
  const cwd = join(dir, 'dự án'); mkdirSync(join(cwd, 'src'), { recursive: true });
  const git = (...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  git('init', '-q'); git('config', 'user.name', 't'); git('config', 'user.email', 't@localhost');
  // as Git is set up on Windows: the files have other ends of lines than the commits
  git('config', 'core.autocrlf', process.platform === 'win32' ? 'true' : 'false');
  writeFileSync(join(cwd, 'src', 'a.txt'), process.platform === 'win32' ? 'one\r\ntwo\r\n' : 'one\ntwo\n'); writeFileSync(join(cwd, 'src', 'old.txt'), 'old\n'); writeFileSync(join(cwd, 'other.txt'), 'other\n'); writeFileSync(join(cwd, '.gitignore'), '.env\n*.log\n');
  git('add', '-A'); git('commit', '-qm', 'start');
  writeFileSync(join(cwd, '.env'), 'SECRET=1\n');
  const c = loadConfig(env);
  c.providers.codex.bin = bin;
  c.night = { projects: [cwd] };
  saveConfig(c, env);
  const account = Object.keys(c.profiles).find((n) => c.profiles[n].provider === 'codex');
  const t0 = Date.now(); let shift = 0;
  const make = (o = {}) => createNights({ cfg: () => loadConfig(env), env, now: () => t0 + shift + (Date.now() - t0), ...o });
  const x = { dir, env, cwd, git, cli, account, make, nights: make(), cfg: () => loadConfig(env), later: (ms) => { shift += ms; }, mode: (m) => writeFileSync(join(cli, 'mode.txt'), m),
    execs: () => readFileSync(join(cli, 'calls.txt'), 'utf8').split('\n').filter((l) => l === 'exec').length,
    head: () => [git('rev-parse', 'HEAD'), git('status', '--porcelain')].join(''),
    add: (text, more = {}) => x.nights.add({ cwd, text, files: ['src'], account, ...more }),
    done: async (text, more) => { const j = await x.add(text, more); await x.nights.start(j.id); await x.nights.idle(); return x.nights.view(j.id); } };
  return x;
}

test('paths you may list, and which files they take in', () => {
  assert.deepEqual(['src/a.txt', './src/', 'a\\b', 'tệp mới/'].map(listed), ['src/a.txt', 'src/', 'a/b', 'tệp mới/']);
  for (const p of ['', '.', '..', '../x', 'a/../b', '/etc', 'C:\\x', '~/x', '*.js', '.git/hooks', 'a/.GIT', '.codex', 'a//b', 'a.', null]) assert.equal(listed(p), null, String(p));
  assert.deepEqual([['src/', 'src/x'], ['src', 'src2/x'], ['a.txt', 'a.txt'], ['a.txt', 'a.txt/b']].map(([f, p]) => allowed([f], p)), [true, false, true, true]);
});

test('the limits are asked for in full, and only what holds in every way counts', async () => {
  assert.deepEqual(limitArgs({ write: ['src'], read: ['/d/node_modules'], tmp: '/t' }).filter((_, i) => i % 2), ['default_permissions="acvx_queue"',
    'permissions.acvx_queue.filesystem={":minimal"="read",":workspace_roots"={"."="read","src"="write"},"/d/node_modules"="read","/t"="write"}', 'permissions.acvx_queue.network={"enabled"=false}']);
  const x = setup();
  const l = () => x.nights.limits(x.cwd, x.account);
  assert.deepEqual(await l(), { ok: true, checks: { write: true, kept: true, outside: true, read: true, network: true }, why: null });
  x.mode('leaks');
  const leaks = await l();
  assert.equal(leaks.ok, false);
  assert.deepEqual([leaks.checks.write, leaks.checks.kept, leaks.checks.outside, leaks.checks.read, leaks.checks.network], [true, false, false, false, false]);
  x.mode('none');
  const none = await l();
  assert.equal(none.ok, false); assert.match(none.why, /elevated Windows sandbox/);
  assert.equal(readdirSync(join(nightDir(x.cfg().hub), 'work')).length, 0, 'nothing stays behind');
  x.nights.close();
});

test('where the limits do not hold there is a plan, and nothing is started', async () => {
  for (const mode of ['leaks', 'none']) {
    const x = setup({ mode });
    const j = await x.add('write src/a.txt new');
    await assert.rejects(x.nights.start(j.id), /chỉ lập kế hoạch/);
    assert.equal(x.nights.list().items[0].state, 'waiting');
    assert.equal(x.execs(), 0);
    x.nights.close();
  }
});

test('from the plan to your approval: the project is not touched before it, and Git not at all', async () => {
  const x = setup();
  setProjectCheck(x.cfg(), x.cwd, { command: 'git --version' });
  const before = x.head();
  const v = await x.done('write src/a.txt changed\nwrite src/new/ü.txt mới\ndelete src/old.txt');
  assert.equal(v.state, 'review', JSON.stringify(v));
  assert.deepEqual(v.changed.map((f) => f.path).sort(), ['src/a.txt', 'src/new/ü.txt', 'src/old.txt']);
  assert.deepEqual([v.check.exit, v.tokens?.in ?? v.tokens?.input ?? null, v.cost, v.answer], [0, v.tokens?.in ?? v.tokens?.input ?? null, null, 'It is done.']);
  assert.match((await x.nights.diff(v.id, 'src/a.txt')).text, /-one[\s\S]*\+changed/);
  assert.equal(x.head(), before);
  assert.match(readFileSync(join(x.cwd, 'src', 'a.txt'), 'utf8'), /one/);
  const last = JSON.parse(readFileSync(join(x.cli, 'last.json'), 'utf8'));
  for (const a of ['--ignore-user-config', '--ephemeral', 'approval_policy="never"']) assert.ok(last.args.includes(a), a);
  assert.ok(!last.args.join(' ').includes('sandbox_mode') && !last.cwd.startsWith(x.cwd));
  await assert.rejects(x.nights.approve(v.id, v.version - 1), /vừa thay đổi/);
  await x.nights.approve(v.id, v.version);
  assert.equal(readFileSync(join(x.cwd, 'src', 'a.txt'), 'utf8'), process.platform === 'win32' ? 'changed\r\n' : 'changed\n', 'with the ends of lines you have');
  assert.equal(readFileSync(join(x.cwd, 'src', 'new', 'ü.txt'), 'utf8').trim(), 'mới');
  assert.equal(existsSync(join(x.cwd, 'src', 'old.txt')), false);
  assert.equal(x.git('rev-parse', 'HEAD'), before.split('\n')[0] + '\n', 'nothing is committed');
  assert.equal(x.git('diff', '--cached', '--name-only'), '', 'nor staged');
  assert.equal((await x.nights.view(v.id)).state, 'approved');
  assert.deepEqual(readdirSync(join(nightDir(x.cfg().hub), 'work')), []);
  assert.equal(readFileSync(join(x.cwd, '.env'), 'utf8'), 'SECRET=1\n');
  x.nights.close();
});

test('what is there is not written over; two results for one file are told', async () => {
  const x = setup();
  const a = await x.done('write src/a.txt A');
  const b = await x.done('write src/a.txt B');
  const seen = await x.nights.view(a.id);
  assert.deepEqual(seen.clash.map((f) => [f.id, f.path]), [[b.id, 'src/a.txt']]);
  await x.nights.approve(a.id, a.version);
  await assert.rejects(x.nights.approve(b.id, b.version), /không ghi đè: src\/a.txt/);
  assert.match(readFileSync(join(x.cwd, 'src', 'a.txt'), 'utf8'), /^A/);
  assert.equal((await x.nights.view(b.id)).state, 'review');
  await assert.rejects(x.add('more'), /chưa commit/);
  x.nights.decline(b.id, b.version);
  assert.equal(x.nights.list().items.find((i) => i.id === b.id).state, 'returned');
  x.nights.close();
});

test('something outside the list, or a link, is no result you can approve', async () => {
  for (const [text, path, why] of [['write other.txt x\nwrite src/a.txt y', 'other.txt', 'outside'], ['link', 'src/away', 'link']]) {
    if (why === 'link' && process.platform === 'win32') continue; // a junction is no link to Git there: it is a folder, and what is in it counts
    const x = setup();
    const v = await x.done(text);
    assert.deepEqual([v.state, v.why, v.bad[0]], ['failed', 'limits', { path, why }], JSON.stringify(v));
    await assert.rejects(x.nights.approve(v.id, v.version));
    await assert.rejects(x.nights.start(v.id));
    assert.equal(readFileSync(join(x.cwd, 'other.txt'), 'utf8').trim(), 'other');
    x.nights.close();
  }
});

test('no quota: waits when nothing was done, goes on by itself only when allowed, and a day at most', async () => {
  const x = setup();
  const v = await x.done('quota\nwrite src/a.txt Q', { auto: true });
  assert.deepEqual([v.state, v.ran, v.account], ['quota', false, x.account]);
  assert.ok(v.until > Date.now() + 3_600_000);
  assert.equal(await x.nights.tick(), null, 'not yet');
  assert.equal(x.nights.waits(), true);
  x.later(3 * 3_600_000);
  x.mode('later');
  const quiet = (() => { x.nights.close(); return x.make({ quiet: () => true }); })();
  assert.equal(await quiet.tick(), null, 'opened safely: not by itself');
  quiet.close();
  x.nights = x.make();
  assert.equal(await x.nights.tick(), v.id);
  await x.nights.idle();
  assert.equal((await x.nights.view(v.id)).state, 'review');
  assert.equal(x.execs(), 2);
  // not allowed: it waits for you, and after a day it is over
  x.mode('holds');
  const mine = await x.done('quota');
  x.later(3 * 3_600_000);
  assert.equal(await x.nights.tick(), null);
  await x.nights.start(mine.id); await x.nights.idle();
  const again = await x.nights.view(mine.id);
  assert.deepEqual([again.state, again.quotaSince, again.text], ['quota', mine.quotaSince, 'quota'], 'the day counts from the first time, and what you asked is as it was');
  x.later(22 * 3_600_000);
  await assert.rejects(x.nights.start(mine.id), /24 giờ/);
  assert.equal((await x.nights.view(mine.id)).state, 'failed');
  assert.equal(x.execs(), 4);
  x.nights.close();
});

test('quota that ends in the middle of the work: not known how far, so it is locked', async () => {
  const x = setup();
  const v = await x.done('write src/a.txt half\nthen quota', { auto: true });
  assert.deepEqual([v.state, v.ran, v.changed.length], ['unknown', true, 1]);
  x.later(3 * 3_600_000);
  assert.equal(await x.nights.tick(), null);
  await assert.rejects(x.nights.start(v.id), /bị khóa/);
  await assert.rejects(x.nights.approve(v.id, v.version));
  assert.match((await x.nights.diff(v.id, 'src/a.txt')).text, /\+half/, 'you can look at it');
  assert.equal(x.execs(), 1);
  x.nights.close();
});

test('stopped by you, signed out, one at a time, three at most, and turned off', async () => {
  const x = setup();
  const a = await x.add('write src/a.txt S\nhang');
  const b = await x.add('signed out');
  await x.add('third');
  await assert.rejects(x.add('fourth'), /Tối đa 3/);
  await x.nights.start(a.id);
  await until(() => x.nights.list().items.find((j) => j.id === a.id).step?.includes('work on it'), 'the step');
  await assert.rejects(x.nights.start(b.id), /lần lượt/);
  x.nights.stop(a.id); await x.nights.idle();
  const s = await x.nights.view(a.id);
  assert.deepEqual([s.state, s.why], ['failed', 'stopped']);
  await assert.rejects(x.nights.start(a.id), /không còn chờ/);
  await x.nights.start(b.id); await x.nights.idle();
  const out = await x.nights.view(b.id);
  assert.deepEqual([out.state, out.why, out.ran, out.canStart], ['failed', 'auth', false, true]);
  const c = x.cfg(); c.night.projects = []; saveConfig(c, x.env);
  await assert.rejects(x.nights.start(b.id), /đang tắt/);
  await assert.rejects(x.add('no'), /đang tắt/);
  x.nights.close();
});

test('killed while the agent works: locked, not run again; before it was called: it waits', { timeout: 60_000 }, async (t) => {
  const x = setup();
  const j = await x.add('write src/a.txt K\nhang');
  const w = await x.add('second');
  x.nights.close();
  const kid = spawn(process.execPath, ['--input-type=module', '-e', `
    const { createNights } = await import(${JSON.stringify(new URL('../src/night/service.mjs', import.meta.url).href)}); const { loadConfig } = await import(${JSON.stringify(new URL('../src/config.mjs', import.meta.url).href)});
    const n = createNights({ cfg: () => loadConfig(process.env), env: process.env }); await n.start(${JSON.stringify(j.id)}); setInterval(() => { if (n.list().items.some((i) => i.step?.includes('work on it'))) console.log('works'); }, 50);`], { env: x.env, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => { kid.kill('SIGKILL'); });
  await new Promise((ok) => { kid.stdout.once('data', ok); });
  const both = x.make();
  assert.throws(() => both.list(), /ACVX khác/, 'only one ACVX at a time');
  both.close();
  const gone = new Promise((ok) => { kid.on('exit', ok); });
  kid.kill('SIGKILL'); await gone;
  x.nights = x.make();
  let v;
  for (let i = 0; !v; i += 1) try { v = await x.nights.view(j.id); } catch (e) { if (i > 50) throw e; await sleep(100); }
  assert.deepEqual([v.state, v.why, v.canStart, v.canApprove], ['unknown', 'cut', false, false]);
  await assert.rejects(x.nights.start(j.id), /bị khóa/);
  assert.equal((await x.nights.view(w.id)).state, 'waiting');
  assert.equal(x.execs(), 1);
  assert.match(readFileSync(join(x.cwd, 'src', 'a.txt'), 'utf8'), /one/);
  x.nights.close();
});

test('the result cannot be written down: the agent is stopped and the job is not known, never lost', async () => {
  const x = setup();
  const j = await x.add('write src/a.txt W');
  // the store is closed under it, as when the disk goes away
  const n = x.make({ run: async ({ onEvent, signal }) => { x.nights.close(); onEvent({ type: 'tool', name: 'Bash', detail: 'x' }); assert.equal(signal.aborted, true); return { ok: true, text: '' }; } });
  x.nights.close();
  x.nights = n;
  await n.start(j.id); await n.idle();
  x.nights = x.make();
  assert.equal((await x.nights.view(j.id)).state, 'unknown');
  x.nights.close();
});

test('the page\'s requests: off until you turn it on, and nothing without the token of the page', async (t) => {
  const x = setup(); const c = x.cfg(); delete c.night; saveConfig(c, x.env);
  const { server, stopAll } = createAcmServer({ env: x.env, token: 'page', fetchImpl: () => Promise.reject(new Error('offline')) });
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  t.after(async () => { await stopAll?.(); server.closeAllConnections(); await new Promise((ok) => { server.close(ok); }); });
  const ask = async (method, path, body, headers = { 'x-acm-token': 'page' }) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const job = { cwd: x.cwd, text: 'write src/a.txt changed', files: ['src'], account: x.account };
  for (const headers of [{}, { 'x-acm-approve-token': 'page' }, { 'x-acm-mobile-token': 'page' }]) {
    assert.equal((await ask('GET', 'nights', null, headers)).status, 401);
    assert.equal((await ask('POST', 'nights/settings', { cwd: x.cwd, on: true }, headers)).status, 401);
  }
  assert.ok((await ask('POST', 'nights', job)).status >= 400, 'off by default');
  assert.equal((await ask('POST', 'nights/settings', { cwd: x.cwd, on: true })).status, 200);
  const made = await ask('POST', 'nights', job);
  assert.equal(made.status, 200, JSON.stringify(made.body));
  assert.equal(made.body.state, 'waiting');
  assert.equal(x.execs(), 0, 'saved is not started');
  assert.equal((await ask('POST', `nights/${made.body.id}/start`, {})).status, 200);
  let v; do { await new Promise((r) => { setTimeout(r, 50); }); v = (await ask('GET', `nights/${made.body.id}`)).body; } while (['waiting', 'running'].includes(v.state));
  assert.equal(v.state, 'review', JSON.stringify(v));
  assert.match(JSON.stringify((await ask('GET', `nights/${v.id}/diff?path=src%2Fa.txt`)).body), /changed/);
  assert.equal(readFileSync(join(x.cwd, 'src', 'a.txt'), 'utf8').trim().split(/\r?\n/)[0], 'one');
  assert.ok((await ask('POST', `nights/${v.id}/approve`, { version: v.version - 1 })).status >= 400, 'an older look at it');
  assert.equal((await ask('POST', `nights/${v.id}/approve`, { version: v.version })).status, 200);
  assert.equal(readFileSync(join(x.cwd, 'src', 'a.txt'), 'utf8').trim(), 'changed');
});
