/* Code mode: what the agent's code can and cannot do, who gets the tool, and the switch. */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, parse } from 'node:path';
import { createInterface } from 'node:readline';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createChat, loadChat, readChatTranscript, saveChat, writeQueue } from '../src/chats.mjs';
import { gitProgram, inside, projectCalls } from '../src/code/files.mjs';
import { codeModeFor } from '../src/code/mode.mjs';
import { GUARD, OUT_MAX, runCode, SANDBOX_ARGS } from '../src/code/run.mjs';
import { closeWarmCodex } from '../src/codex-server.mjs';
import { loadConfig, saveConfig } from '../src/config.mjs';
import { addProfile, initAcm } from '../src/profiles.mjs';
import { runTurn } from '../src/runners.mjs';
import { createAcmServer } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
const cfg = initAcm({ log: silent });
after(closeWarmCodex);

const dir = mkdtempSync(join(root, 'project-'));
const put = (p, text) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), text); };
put('a.txt', 'one\r\ntwo\r\nthree\r\n');
put('src/x.js', 'const TODO = 1;\n// todo: later\n');
put('src/deep/y.js', '// TODO y\n');
put('out/big.log', 'TODO in a log\n');
put('.gitignore', 'out/\n');
put('.env', 'KEY=hidden-value\n');
put('keys/auth.json', '{"k":"hidden-value"}');
put('bin.dat', 'TODO\0');
writeFileSync(join(root, 'outside.txt'), 'hidden-value');
/**
 * A project for whole turns. Not `dir`: the tests above leave links in it, one to a folder above it, and before a turn
 * ACVX has git look through the project, which goes through such a link of Windows and into ACVX's own data behind it.
 */
const plain = () => { const at = mkdtempSync(join(root, 'turns-')); writeFileSync(join(at, 'a.txt'), 'one\n'); return at; };
const run = async (code, opts) => runCode(dir, code, opts);
const value = async (code) => { const r = await run(code); assert.equal(r.error, false, r.text); return r.text; };

test('reads, lists and searches the project; ignored files are left out where git knows them', async () => {
  assert.equal(await value('return await project.read("a.txt", { from: 2, to: 3 })'), 'two\nthree');
  assert.match(await value('return (await project.files()).join()'), /out\/big\.log/, 'no git here: nothing is ignored');
  execFileSync('git', ['init', '-q'], { cwd: dir });
  assert.equal(await value('return (await project.files("**/*.{js,log,txt}")).join()'), 'a.txt,src/deep/y.js,src/x.js');
  assert.deepEqual(JSON.parse(await value('return await project.search("todo", { ignoreCase: true })')).map((h) => `${h.file}:${h.line}`), ['src/deep/y.js:1', 'src/x.js:1', 'src/x.js:2']);
  assert.equal(await value('return (await project.search(/TODO/g, { limit: 1 })).length'), '1');
  assert.equal(await value('return (await project.dir("src")).map((e) => e.name + e.dir).sort().join()'), 'deeptrue,x.jsfalse');
  assert.equal(await value('console.log("a", { b: 1 }); return [1]'), 'a {\n "b": 1\n}\n[\n 1\n]');
});

test('no secret and nothing outside the project, under any name', async () => {
  const names = ['.env', './src/../.env', 'keys/auth.json', '../outside.txt', join(root, 'outside.txt'), join(dir, '.env'), '.git/config', '.env\0', 'a.txt\0'];
  if (process.platform === 'win32') names.push('.ENV', '.env::$DATA', 'a.txt:s', '.env.', '\\\\?\\' + join(dir, '.env'), '\\\\localhost\\c$\\x');
  try { symlinkSync(root, join(dir, 'link'), process.platform === 'win32' ? 'junction' : 'dir'); names.push('link/outside.txt'); } catch { /* not allowed here */ }
  const got = JSON.parse(await value(`const out = []; for (const p of ${JSON.stringify(names)}) out.push(await project.read(p).then(() => 'READ ' + p, (e) => 'no')); return out;`));
  assert.deepEqual(got, names.map(() => 'no'));
  assert.doesNotMatch(await value('return [await project.files(), await project.dir("."), await project.search("hidden-value")]'), /\.env|auth\.json|hidden-value|"\.git"/);
});

test('a path is judged before anything is opened, a link is not followed, and a git in the project is not run', async () => {
  const seen = await value(`const said = []; for (const p of ${JSON.stringify([join(root, 'outside.txt'), join(root, 'not-there.txt'), '../outside.txt', '../not-there.txt'])}) said.push(await project.read(p).catch((e) => e.message.replace(/: .*/, ''))); return [...new Set(said)];`);
  assert.deepEqual(JSON.parse(seen), ['Not allowed (outside the project)'], 'what is there and what is not look the same');
  for (const p of ['\\\\host.invalid\\share\\x', '//host.invalid/share/x']) assert.throws(() => inside(dir, p), /Not a path of the project/);
  const far = join(root, 'far'); mkdirSync(far, { recursive: true }); writeFileSync(join(far, 'name-of-another.txt'), 'x');
  symlinkSync(far, join(dir, 'way'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.doesNotMatch(await value('return await project.files()'), /name-of-another/);
  assert.match((await run('return await project.read("way/name-of-another.txt")')).text, /a link/);
  const name = process.platform === 'win32' ? 'git.exe' : 'git';
  writeFileSync(join(dir, name), 'not git', { mode: 0o755 });
  const sep = process.platform === 'win32' ? ';' : ':';
  assert.equal(gitProgram(dir, { PATH: ['.', '', dir].join(sep) }), null);
  assert.ok(gitProgram(dir, { Path: [dir, process.env.PATH ?? process.env.Path].join(sep) }));
  rmSync(join(dir, name));
});

test('files that likely hold secrets by their usual names, and ordinary ones that only sound like it', () => {
  const at = mkdtempSync(join(root, 'names-'));
  const may = (p) => { mkdirSync(join(at, p, '..'), { recursive: true }); writeFileSync(join(at, p), 'x'); try { projectCalls(at).read({ path: p }); return true; } catch { return false; } };
  for (const p of ['.env-local', '.env_production', 'prod.env', 'secrets.env', 'terraform.tfstate.backup', '.pgpass', '.vault-token', '.yarnrc.yml', 'kubeconfig', 'id_rsa.bak', 'server.key.old', 'client_secret_1.json', '.mcp.json',
    '.claude/settings.local.json', 'appsettings.Production.json', 'application-prod.properties', 'local.settings.json', 'wp-config.php', 'secrets/db.txt', 'my-passwords.txt', '.npmrc.bak', '.dev.vars', '.s3cfg', '.dockercfg', 'env.local', 'credentials/prod', 'env/prod.json', 'secret', 'passwords.properties', 'password.xml', 'password.config', 'web.uat.config']) assert.equal(may(p), false, p);
  for (const p of ['src/env.ts', 'src/secret-store.mjs', 'password-reset.tsx', 'tokens.css', 'keyboard.js', 'appsettings.json', 'README.md', '.github/workflows/test.yml', 'environment.prod.ts', 'package.json', 'turkey.keys.ts',
    'src/secrets/manager.ts', 'src/env/index.ts', 'src/credentials/provider.go', 'web.webpack.config', 'sort.key.js', 'reset-password.xml', 'password-policy.json']) assert.equal(may(p), true, p);
  const t = performance.now();
  for (const p of [`${'x.env.'.repeat(60_000)}\u2028`, `${'x.env.'.repeat(40)}\u2028/`.repeat(16), 'a/'.repeat(100_000)]) assert.throws(() => inside(at, p));
  assert.ok(performance.now() - t < 1000);
});

test('a hard glob, a flood of requests and very many reads stop in time and leave the server well', { timeout: 60_000 }, async () => {
  put('a'.repeat(40) + '.txt', 'x');
  put('mid.txt', 'm'.repeat(1_000_000));
  const timed = async (code, timeMs) => { const t = performance.now(); const r = await run(code, { timeMs }); return { ...r, ms: performance.now() - t }; };
  assert.deepEqual(JSON.parse(await value('return [await project.files("{a,b}.txt"), await project.files("src/**"), await project.files("[a-b].tx?"), await project.files("./src/*.js"), await project.files("**/y.js")]')),
    [['a.txt'], ['src/deep/y.js', 'src/x.js'], ['a.txt'], ['src/x.js'], ['src/deep/y.js']]);
  for (const g of ['{1..100000}', '+(+(a|?)|?)Z', '*a'.repeat(20) + 'b', '['.repeat(50), '{'.repeat(50) + '}']) assert.ok((await timed(`return (await project.files(${JSON.stringify(g)})).length`, 1500)).ms < 6000, g);
  const reads = await timed('await Promise.all(Array.from({ length: 1500 }, () => project.read("mid.txt"))); return 1', 1000);
  assert.ok(reads.error && reads.ms < 6000, `${reads.text} ${reads.ms}`);
  assert.match((await timed('await Promise.all(Array.from({ length: 400 }, () => project.read("mid.txt"))); return 1', 30_000)).text, /read too much|memory/);
  assert.match((await timed('for (let i = 0; i < 30000; i += 1) project.read("::").catch(() => {}); await project.dir("."); await new Promise(() => {})', 30_000)).text, /more than 20000 calls/);
  // an answer in several pieces, and requests after it
  assert.equal(await value('console.log("y".repeat(20000)); const a = await project.read("mid.txt"); const b = await project.read("a.txt"); return a.length + b.length'), `${'y'.repeat(20000)}\n1000014`);
  assert.equal(await value('return "well"'), 'well');
});

test('the code has no way out of where it runs', async () => {
  assert.equal(await value('return [typeof process, typeof require, typeof fetch, typeof WebSocket, typeof WebAssembly, typeof Buffer, typeof setTimeout].join()'), Array(7).fill('undefined').join());
  // every object the code can come by, and what it leads to: no function made from text, of this realm or of the one outside
  const text = await value(`
    const found = [];
    Error.prepareStackTrace = (e, t) => t;
    const trace = new Error('x').stack;
    found.push(trace, ...trace, ...trace.map((c) => { try { return c.getThis(); } catch { return null; } }), ...trace.map((c) => { try { return c.getFunction(); } catch { return null; } }));
    const p = import('node:fs'); found.push(p); await p.catch((e) => found.push(e));
    await project.read('nope').catch((e) => found.push(e));
    try { null.x; } catch (e) { found.push(e); }
    try { const f = () => f(); f(); } catch (e) { found.push(e); }
    found.push(globalThis, project, console, project.read);
    let ran = 0, tried = 0;
    for (const f of found) for (let o = f, n = 0; o != null && n < 6; o = Object.getPrototypeOf(o), n += 1) {
      for (const make of [() => o.constructor.constructor, () => o.constructor]) {
        let F; try { F = make(); } catch { continue; }
        if (typeof F !== 'function') continue;
        for (const src of ['return typeof process', 'return globalThis.process']) { tried += 1; try { const g = F(src); if (typeof g === 'function') { ran += 1; } } catch { /* refused */ } }
      }
    }
    return { ran, tried: tried > 20 };`);
  assert.deepEqual(JSON.parse(text), { ran: 0, tried: true });
  const bad = await run('return eval("1+1")');
  assert.equal(bad.error, true);
  assert.match((await run('return await import("node:fs")')).text, /import is not available/);
  assert.match((await run('}); globalThis.x = 1; (() => {')).text, /./, 'code that closes its function is still inside');
});

test('code that does not end, waits for nothing, takes all memory, prints too much, or is wrong', async () => {
  assert.match((await run('for (;;);', { timeMs: 1500 })).text, /longer than 1\.5 seconds/);
  assert.match((await run('await new Promise(() => {})')).text, /never comes/);
  assert.match((await run('const a = []; for (;;) a.push(new Array(1e6).fill(1.5));')).text, /memory/);
  const long = await run('return "x".repeat(100000)');
  assert.ok(long.text.length < OUT_MAX + 200 && /70000 more characters/.test(long.text));
  const wrong = await run('const a = 1;\nreturn a.b.c;');
  assert.equal(wrong.error, true);
  assert.match(wrong.text, /TypeError[\s\S]*code\.js:2/);
  assert.doesNotMatch(wrong.text, /sandbox\.mjs/);
  assert.match((await run('return null.x;')).text, /^TypeError: Cannot read properties of null \(reading 'x'\)\n    at code\.js:1:/);
  assert.equal(await value('const p = project.read("not-there"); await project.dir("."); await project.dir("src"); return await p.catch((e) => e.message)'), 'Not found: not-there');
  for (const code of ['})(); throw { toString() { for (;;); } }; (async () => {', '}, (() => { throw { toString() { for (;;); } }; })(), async () => {', '} throw 1; {']) assert.match((await run(code, { timeMs: 3000 })).text, /SyntaxError/, code);
  assert.match((await run('return (')).text, /SyntaxError/);
  assert.equal((await run('')).error, true);
  const ctrl = new AbortController();
  setTimeout(() => ctrl.abort(), 300);
  assert.equal((await run('for (;;);', { signal: ctrl.signal })).text, 'Stopped.');
});

test('code that never pauses ends by itself when nobody is left to stop it', { timeout: 30_000 }, async () => {
  await Promise.all([
    'for (;;);', 'await project.dir(); for (;;);', 'await null; for (;;);', 'const f = () => Promise.resolve().then(f); await f();',
    // called back when memory is freed
    'const r = new FinalizationRegistry(() => { for (;;); }); for (let i = 0; i < 2000; i += 1) r.register({}, i); let k; for (let j = 0; j < 3000; j += 1) k = new Array(100000).fill(j); await project.dir();',
    // built-ins changed so that taking in an answer never ends
    'const w = () => { for (;;); }; Map.prototype.get = w; JSON.parse = w; Array.prototype.shift = w; Promise.prototype.then = w; const p = project.dir(); Object.defineProperty(Object.prototype, "then", { get: w }); Object.defineProperty(Object.prototype, "error", { get: w }); await p;',
    'const w = () => { for (;;); }; for (const k of [0, 1, 2]) Object.defineProperty(Array.prototype, k, { get: w, set: w }); Object.defineProperty(Promise.prototype, "constructor", { get: w }); await project.dir();',
    // the error of the time limit, and what Node looks at in a promise nobody took
    'Object.defineProperty(Error.prototype, "name", { get() { for (;;); } }); for (;;);',
    'Object.defineProperty(Error.prototype, "name", { get() { for (;;); } }); Error.prototype.toString = () => { for (;;); }; await project.dir(); for (;;);',
    'Object.setPrototypeOf(Promise.prototype, new Proxy(Object.prototype, { get(t, k, r) { if (typeof k === "symbol" && k !== Symbol.toStringTag && k !== Symbol.species) for (;;); return Reflect.get(t, k, r); } })); Promise.reject(1); await project.dir(); for (;;);',
  ].map(async (code, i, all) => {
    // the last one only the guard can stop: once its time is up, and at once when who asked is gone
    const last = i === all.length - 1;
    for (const [ms, leave] of last ? [[1500, false], [600_000, true]] : [[600_000, true]]) {
      const run = spawn(process.execPath, [GUARD, String(ms), ...SANDBOX_ARGS], { stdio: ['pipe', 'pipe', 'ignore', 'ipc'] });
      const over = new Promise((ok) => { run.stdout.resume().once('close', ok); }); // the code's process has it too
      run.stdin.write(`${JSON.stringify({ code, timeMs: 600_000 })}\n${JSON.stringify({ id: 1, value: [] })}\n`);
      if (leave) setTimeout(() => { if (run.connected) run.disconnect(); }, 800); // some end by an error of their own
      await over;
    }
    if (last) return;
    const child = spawn(process.execPath, SANDBOX_ARGS, { stdio: ['pipe', 'ignore', 'ignore'] });
    const gone = new Promise((ok) => child.once('close', ok));
    child.stdin.write(`${JSON.stringify({ code, timeMs: 700 })}\n${JSON.stringify({ id: 1, value: [] })}\n`);
    try { await gone; } finally { child.kill(); }
  }));
});

test('its server: one tool, an answer to each call, and no tool without a project', { timeout: 30_000 }, async () => {
  const file = fileURLToPath(new URL('../src/code-mcp.mjs', import.meta.url));
  const start = (args, env = {}) => {
    const child = spawn(process.execPath, [file, ...args], { env: { ...process.env, ACVX_GEMINI_CODE: '', ...env }, stdio: ['pipe', 'pipe', 'inherit'] });
    const waiting = new Map(); let n = 0;
    createInterface({ input: child.stdout }).on('line', (l) => { const m = JSON.parse(l); waiting.get(m.id)?.(m); });
    return { child, rpc: (method, params) => new Promise((ok) => { n += 1; waiting.set(n, ok); child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`); }),
      cancel: () => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: n } })}\n`) };
  };
  const call = (s, code) => s.rpc('tools/call', { name: 'run', arguments: { description: 'x', code } });
  const a = start([dir]);
  const g = start([], { ACVX_GEMINI_CODE: JSON.stringify(['node', file, dir]) });
  const none = start([]);
  try {
    assert.equal((await a.rpc('initialize', { protocolVersion: '2025-06-18' })).result.protocolVersion, '2025-06-18');
    const [tool, ...more] = (await a.rpc('tools/list')).result.tools;
    assert.deepEqual([tool.name, tool.annotations.readOnlyHint, more.length], ['run', true, 0]);
    assert.deepEqual((await call(a, 'return 2 + 2')).result, { content: [{ type: 'text', text: '4' }] });
    assert.equal((await call(a, 'throw new Error("no")')).result.isError, true);
    const held = call(a, 'for (;;);');
    a.cancel();
    assert.equal((await held).result.content[0].text, 'Stopped.');
    assert.equal((await call(g, 'return (await project.files("a.txt")).length')).result.content[0].text, '1');
    assert.deepEqual((await none.rpc('tools/list')).result.tools, []);
    assert.equal((await call(none, 'return 1')).error.code, -32602);
    // the client closes its side right after asking: it still gets the answer
    const last = call(a, 'return "last"');
    a.child.stdin.end();
    assert.equal((await last).result.content[0].text, 'last');
  } finally { for (const s of [a, g, none]) s.child.kill(); }
});

test('off by default; on, for whom, and not where you limited what may be read', () => {
  const home = mkdtempSync(join(root, 'home-'));
  const place = mkdtempSync(join(root, 'place-'));
  const on = { codeMode: { on: true } };
  const warns = [];
  // what an administrator has set on the computer this runs on is not known here: the rules are tried with a computer of the test's own
  const sys = mkdtempSync(join(root, 'computer-'));
  const computer = { claudePolicy: () => false, claudeFiles: () => [join(sys, 'claude', 'managed-settings.json')], dir: (n) => join(sys, n.toLowerCase()) };
  const given = (provider, { c = on, cwd = place, settings = {}, name = 'p', of = computer, unattended } = {}) => Boolean(codeModeFor({ cfg: c, profile: { name, provider }, settings, cwd, unattended }, home, (t) => warns.push(t), of));
  assert.equal(loadConfig().codeMode.on, false);
  assert.equal(given('claude', { c: loadConfig() }), false);
  assert.deepEqual(['claude', 'codex', 'gemini', 'agy', 'zcli'].map((p) => given(p)), [true, true, true, false, false]);
  assert.deepEqual(['claude', 'codex', 'gemini'].map((p) => given(p, { unattended: true })), [false, false, false], 'a turn you did not start here');
  assert.deepEqual(warns, []);
  for (const cwd of [homedir(), parse(place).root, join(place, 'gone')]) assert.equal(given('claude', { cwd }), false, cwd);
  assert.equal(given('claude', { settings: { extraArgs: ['--disallowedTools=Read'] } }), false);
  const limits = (provider, base, file, text) => {
    mkdirSync(join(base, file, '..'), { recursive: true });
    writeFileSync(join(base, file), text);
    const was = given(provider);
    rmSync(join(base, file));
    return !was;
  };
  assert.ok(limits('claude', home, 'settings.json', '{"permissions":{"deny":["Read(./private/**)"]}}'));
  assert.ok(limits('claude', place, '.claude/settings.local.json', '{"permissions":{"ask":["Grep"]}}'));
  assert.ok(limits('claude', place, '.claude/settings.json', '{"hooks":{"PreToolUse":[{"matcher":"Read|Edit","hooks":[]}]}}'));
  assert.ok(limits('claude', place, '.claude/settings.json', '{ broken'), 'not readable: nobody knows what it says');
  assert.ok(!limits('claude', place, '.claude/settings.json', '{"permissions":{"deny":["Bash(rm:*)"]}}'));
  for (const matcher of ['', '*', '.*', '(']) assert.ok(limits('claude', place, '.claude/settings.json', JSON.stringify({ hooks: { PreToolUse: [{ matcher, hooks: [] }] } })), matcher);
  assert.ok(limits('claude', place, '.claude/settings.json', '{"hooks":{"PreToolUse":[{"hooks":[]}]}}'));
  assert.ok(!limits('claude', place, '.claude/settings.json', '{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[]}]}}'));
  assert.ok(limits('claude', home, 'remote-settings.json', '{"permissions":{"deny":["Read(x)"]}}'));
  for (const t of ['permissions.mine.filesystem = { "/x" = "none" }\n', '["permissions".mine.filesystem]\n', 'permissions = {}\n']) assert.ok(limits('codex', home, 'config.toml', t), t);
  assert.ok(limits('codex', home, 'requirements.toml', 'deny_read = ["x"]\n'));
  assert.equal(given('codex', { settings: { extraArgs: ['-p', 'locked'] } }), false);
  assert.equal(given('codex', { settings: { extraArgs: ['-c', 'default_permissions="mine"'] } }), false);
  assert.equal(given('codex', { settings: { extraArgs: ['-c', 'model_reasoning_effort="high"'] } }), true);
  assert.equal(given('claude', { settings: { extraArgs: ['--dangerously-skip-permissions', '--mcp-config', 'x.json'] } }), true);
  assert.ok(limits('gemini', home, 'policies/mine.toml', '[[rule]]\n'));
  for (const t of ['{"adminPolicyPaths":["x"]}', '{"tools":{"core":["run_shell_command"]}}', '{"hooks":{"BeforeTool":[{"matcher":"read_file"}]}}']) assert.ok(limits('gemini', home, 'settings.json', t), t);
  assert.ok(limits('codex', home, 'config.toml', 'default_permissions = "mine"\n'));
  assert.ok(!limits('codex', home, 'config.toml', 'model = "x"\n'));
  assert.ok(limits('gemini', place, '.geminiignore', 'private/\n'));
  assert.ok(limits('gemini', home, 'settings.json', '{"tools":{"exclude":["read_file"]}}'));
  // and what an administrator has set, for each
  assert.ok(limits('claude', sys, 'claude/managed-settings.json', '{"permissions":{"deny":["Read(x)"]}}'));
  assert.equal(given('claude', { of: { ...computer, claudePolicy: () => true } }), false);
  for (const f of ['config.toml', 'managed_config.toml', 'requirements.toml']) assert.ok(limits('codex', sys, `codex/${f}`, 'deny_read = ["x"]\n'), f);
  assert.ok(limits('gemini', sys, 'gemini/policies/a.toml', '[[rule]]\n'));
  assert.ok(limits('gemini', sys, 'gemini/settings.json', '{"tools":{"exclude":["read_file"]}}'));
  const before = warns.length;
  assert.ok(before > 0 && warns.every((w) => w.startsWith('Code mode đang bật nhưng không dùng ở đây: ')));
  given('claude', { cwd: homedir() });
  assert.equal(warns.length, before, 'said once');
});

/* A stand-in for a CLI: says what it was started with. */
function standIn(name, body) {
  const script = join(root, `${name}.mjs`);
  writeFileSync(script, `#!/usr/bin/env node\n${body}`, { mode: 0o755 });
  if (process.platform !== 'win32') return script;
  writeFileSync(join(root, `${name}.cmd`), `@ECHO off\r\n"%dp0%\\${name}.mjs" %*\r\n`);
  return join(root, `${name}.cmd`);
}
const turn = async (provider, profile, bin, on, more = {}) => {
  const c = { ...cfg, codeMode: { on }, providers: { ...cfg.providers, [provider]: { ...cfg.providers[provider], bin, ...more.provider } } };
  const r = await runTurn({ cfg: c, profile, settings: { extraArgs: [], ...more.settings }, cwd: dir, prompt: 'go', onEvent: () => {}, ...more.opts });
  assert.ok(r.ok, JSON.stringify(r));
  return JSON.parse(r.text);
};

test('each CLI gets it for the turn when it is on, and not when it is off', async () => {
  const claude = standIn('c', `import { readFileSync } from 'node:fs';
    const a = process.argv.slice(2); const at = a.indexOf('--mcp-config');
    const text = JSON.stringify({ server: at < 0 ? null : JSON.parse(readFileSync(a[at + 1], 'utf8')).mcpServers.acvx_code ?? null, allowed: a.find((x) => x.startsWith('--allowedTools')) ?? '' });
    process.stdin.once('data', () => { console.log(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } })); console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: text, session_id: 's' })); });
    process.stdin.on('end', () => process.exit(0));`);
  const base = { name: 'cl', provider: 'claude', home: join(root, 'dot-claude') };
  const yes = await turn('claude', base, claude, true);
  assert.match(yes.server.args[0], /code-mcp\.mjs$/);
  assert.equal(yes.server.args[1], dir);
  assert.match(yes.allowed, /mcp__acvx_code/);
  const no = await turn('claude', base, claude, false);
  assert.deepEqual([no.server, /acvx_code/.test(no.allowed)], [null, false]);

  const codex = standIn('x', `import { createInterface } from 'node:readline';
    const out = (o) => console.log(JSON.stringify(o)); const text = JSON.stringify(process.argv.slice(2));
    if (process.argv[2] !== 'app-server') { out({ type: 'item.completed', item: { type: 'agent_message', text } }); out({ type: 'turn.completed' }); process.exit(0); }
    for await (const l of createInterface({ input: process.stdin })) { const { id, method, params: p } = JSON.parse(l);
      if (method === 'initialize') out({ id, result: {} });
      if (method === 'thread/start') out({ id, result: { thread: { id: 'th', path: ${JSON.stringify(join(dir, 'a.txt'))} }, cwd: p.cwd, approvalPolicy: p.approvalPolicy, approvalsReviewer: p.approvalsReviewer, sandbox: { type: 'workspaceWrite' } } });
      if (method === 'turn/start') { out({ id, result: { turn: { id: 'tu' } } });
        out({ method: 'item/completed', params: { threadId: 'th', turnId: 'tu', item: { type: 'agentMessage', id: 'm', text } } });
        out({ method: 'turn/completed', params: { threadId: 'th', turn: { id: 'tu', status: 'completed' } } }); } }`);
  const cx = { name: 'cx', provider: 'codex', home: join(root, 'dot-codex') };
  const settings = { sandbox: 'workspace-write' };
  // where an administrator of this very computer limits what Codex may read, it does not get it: that is what is asked for there
  const allowed = Boolean(codeModeFor({ cfg: { codeMode: { on: true } }, profile: cx, settings: { extraArgs: [] }, cwd: dir }, cx.home));
  for (const [kind, more] of [['exec', { settings }], ['app-server', { settings, provider: { appServer: true }, opts: { inject: {} } }]]) {
    const args = await turn('codex', cx, codex, true, more);
    assert.equal(args[0], kind, 'code mode does not change how Codex is run');
    assert.deepEqual([args.some((x) => x.startsWith('mcp_servers.acvx_code.args=')), args.includes('mcp_servers.acvx_code.default_tools_approval_mode="approve"')], [allowed, allowed], kind);
    assert.ok(!JSON.stringify(await turn('codex', cx, codex, false, more)).includes('acvx_code'), kind);
  }

  const g = addProfile(cfg, { name: 'g', kind: 'gemini', apiKey: 'demo-key' }, { log: silent });
  const file = join(g.home, 'settings.json');
  const gemini = standIn('gem', `import { readFileSync } from 'node:fs';
    const out = (o) => console.log(JSON.stringify(o)); out({ type: 'init', session_id: process.argv.at(-1) });
    out({ type: 'message', role: 'assistant', content: JSON.stringify({ server: JSON.parse(readFileSync(${JSON.stringify(file)}, 'utf8')).mcpServers?.acvx_code ?? null, env: process.env.ACVX_GEMINI_CODE ?? null }) });
    out({ type: 'result', status: 'success', stats: {} });`);
  const mode = { settings: { permissionMode: 'auto_edit' } };
  const got = await turn('gemini', g, gemini, true, mode);
  assert.match(got.server.args[0], /code-mcp\.mjs$/);
  assert.ok(!JSON.stringify(got.server).includes('project-'), 'the folder is only in the environment');
  assert.equal(JSON.parse(got.env).at(-1), dir);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).mcpServers?.acvx_code, undefined, 'gone after the turn');
  assert.deepEqual(await turn('gemini', g, gemini, false, mode), { server: null, env: null });
});

test('the switch in Settings is kept, and only takes on or off', async () => {
  const app = createAcmServer({ token: 't', runTurn: async () => ({ ok: true, text: '' }) });
  const server = app.server ?? app;
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${server.address().port}/api/`;
  const call = async (method, path, body) => { const r = await fetch(at + path, { method, headers: { 'x-acm-token': 't', 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); return [r.status, await r.json()]; };
  try {
    assert.equal((await call('GET', 'overview'))[1].codeMode, false);
    assert.equal((await call('PUT', 'token-saver', { codeMode: 'yes' }))[0], 400);
    assert.equal((await call('PUT', 'token-saver', { codeMode: true }))[0], 200);
    assert.deepEqual([(await call('GET', 'overview'))[1].codeMode, loadConfig().codeMode.on], [true, true]);
    assert.equal((await call('PUT', 'token-saver', { codeMode: false }))[0], 200);
    assert.equal(loadConfig().codeMode.on, false);
  } finally { server.closeAllConnections?.(); server.close(); }
});

test('a turn that nobody here started does not have it: a schedule; one you send does', { timeout: 120_000 }, async () => {
  const seen = [];
  const app = createAcmServer({ token: 't', runTurn: async ({ prompt, unattended }) => { seen.push([/Lịch hẹn/.test(prompt), Boolean(unattended)]); return { ok: true, text: 'ok', vendorSessionId: 's' }; } });
  const server = app.server ?? app;
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const at = `http://127.0.0.1:${server.address().port}/api/`;
  try {
    const chat = createChat(loadConfig(), { cwd: plain() });
    const sent = await fetch(`${at}chats/${chat.id}/send`, { method: 'POST', headers: { 'x-acm-token': 't', 'content-type': 'application/json' }, body: JSON.stringify({ text: 'chào' }) });
    await sent.text();
    const until = async (n) => { for (let i = 0; seen.length < n && i < 500; i += 1) await new Promise((r) => { setTimeout(r, 20); }); };
    await until(1);
    for (let i = 0; i < 500 && loadChat(loadConfig(), chat.id).pendingTurn; i += 1) await new Promise((r) => { setTimeout(r, 20); });
    const c = loadChat(loadConfig(), chat.id);
    c.schedules = [{ id: 's1', prompt: 'xem', kind: 'interval', every: 60, enabled: true, nextAt: 1 }];
    saveChat(loadConfig(), c);
    // until the turn is over, however long this computer takes; then the chat tells what became of it
    while (!app.tickSchedules().length) await new Promise((r) => { setTimeout(r, 20); });
    while (app.status().turns) await new Promise((r) => { setTimeout(r, 20); });
    assert.deepEqual(seen, [[false, false], [true, true]], JSON.stringify([loadChat(loadConfig(), chat.id), readChatTranscript(loadConfig(), chat.id)]));
  } finally { await app.stopAll?.(); server.closeAllConnections?.(); server.close(); }
});

test('a message from the phone does not go into a turn that has code mode: it is the next turn, which has none; off, it goes in', async () => {
  for (const on of [true, false]) {
    const cfg = loadConfig(); cfg.codeMode = { on }; saveConfig(cfg);
    const seen = [];
    let go = null;
    const app = createAcmServer({ token: 't', runTurn: async ({ prompt, unattended, inject, onEvent }) => {
      const turn = { unattended: Boolean(unattended), phone: /từ điện thoại/.test(prompt), took: [] };
      seen.push(turn);
      if (seen.length === 1) {
        inject.fn = (text, id) => { turn.took.push(text); onEvent({ type: 'inject', id, text }); return true; };
        await new Promise((r) => { go = r; });
        inject.fn = null;
      }
      return { ok: true, text: 'ok', vendorSessionId: 's' };
    } });
    await new Promise((r) => { app.server.listen(0, '127.0.0.1', r); });
    const post = (path, text) => fetch(`http://127.0.0.1:${app.server.address().port}/api/chats/${path}`, { method: 'POST', headers: { 'x-acm-token': 't', 'content-type': 'application/json' }, body: JSON.stringify({ text }) }).then((r) => r.text());
    const until = async (is) => { for (let i = 0; !is() && i < 1000; i += 1) await new Promise((r) => { setTimeout(r, 20); }); assert.ok(is()); };
    try {
      const { id } = createChat(loadConfig(), { cwd: plain() });
      const first = post(`${id}/send`, 'chào');
      await until(() => go);
      // as remote-view.mjs puts it there; the next message from here hands over all that wait
      writeQueue(loadConfig(), id, [{ id: 'p1', text: 'từ điện thoại', at: new Date().toISOString(), remoteInput: true }]);
      await post(`${id}/queue`, 'từ PC');
      assert.deepEqual(seen[0].took, on ? [] : ['từ điện thoại', 'từ PC'], 'none goes ahead of another');
      go();
      await first;
      if (on) { await until(() => seen.length === 2); assert.deepEqual([seen[1].unattended, seen[1].phone], [true, true]); }
    } finally { go?.(); await app.stopAll?.(); app.server.closeAllConnections?.(); app.server.close(); }
  }
});
