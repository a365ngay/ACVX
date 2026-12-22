/*
 * ACVX started the way its window starts it, in a process of its own. The other tests make the server themselves,
 * so what happens only at the start (what a previous run left, the timers) runs nowhere else before the installers.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';

import { loadConfig, saveConfig } from '../src/config.mjs';
import { initAcm } from '../src/profiles.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root, claudeBase, codexBase, env } = makeSandbox();

/** A Claude Code that only knows its version, first on PATH. */
function claudeThatAnswers() {
  const dir = join(root, 'answers');
  mkdirSync(dir);
  writeFileSync(join(dir, 'claude.mjs'), "#!/usr/bin/env node\nconsole.log('2.1.336 (Claude Code)');\n");
  if (process.platform === 'win32') writeFileSync(join(dir, 'claude.cmd'), '@ECHO off\r\n"%dp0%\\claude.mjs" %*\r\n');
  else { writeFileSync(join(dir, 'claude'), "#!/usr/bin/env node\nconsole.log('2.1.336 (Claude Code)');\n"); chmodSync(join(dir, 'claude'), 0o755); }
  const path = Object.keys(env).find((k) => k.toUpperCase() === 'PATH');
  return { [path]: `${dir}${delimiter}${env[path]}` };
}

// it runs every timer once, right away: the first one is due only after some seconds
const START = `
const asked = [];
const real = globalThis.fetch;
globalThis.fetch = async (url, ...rest) => { if (new URL(url).hostname === '127.0.0.1') return real(url, ...rest); asked.push(String(url)); throw new Error('no network here'); };
const timers = [];
const every = globalThis.setInterval;
globalThis.setInterval = (fn, ms, ...a) => { timers.push(fn); return every(fn, ms, ...a); };
const { startWebUi } = await import(process.argv[2]);
const { url } = await startWebUi({ port: 0 });
for (const fn of timers) await fn();
console.log('STARTED ' + JSON.stringify({ url, timers: timers.length, asked }));
`;

test('ACVX starts, puts right what the last run left, and its timers do not end it', { timeout: 60_000 }, async () => {
  // nobody is signed in on this computer
  rmSync(join(claudeBase, '.credentials.json'));
  rmSync(join(codexBase, 'auth.json'));
  initAcm({ log: silent, env });
  const cfg = loadConfig(env);
  saveConfig({ ...cfg, ui: { ...cfg.ui, cliAutoUpdate: true } }, env); // the timer looks further when it is on
  const left = join(env.ACM_HOME, 'cli-update.json'); // ACVX ended while it was replacing Claude Code, which still answers
  writeFileSync(left, JSON.stringify({ id: 'claude', prefix: join(root, 'npm'), from: '2.1.336', at: Date.now(), owner: null, npm: null }));
  const script = join(root, 'start.mjs');
  writeFileSync(script, START);

  const kid = spawn(process.execPath, [script, new URL('../src/web/server.mjs', import.meta.url).href], { env: { ...env, ...claudeThatAnswers(), npm_config_offline: 'true' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let said = '';
  kid.stderr.on('data', (d) => { said += d; });
  const ended = new Promise((ok) => kid.on('close', () => ok(null)));
  try {
    const line = await Promise.race([ended, new Promise((ok) => createInterface({ input: kid.stdout }).on('line', (l) => { if (l.startsWith('STARTED ')) ok(l.slice(8)); }))]);
    assert.ok(line, `ACVX did not start:\n${said}`);
    const { url, timers, asked } = JSON.parse(line);
    assert.ok(timers >= 6, `${timers} timers`);
    assert.deepEqual(asked, []);
    assert.equal((await (await fetch(new URL('/healthz', url))).json()).app, 'acm');
    assert.match(await (await fetch(url)).text(), /<meta name="acm-token"/);
    for (let i = 0; existsSync(left) && i < 200; i += 1) await new Promise((ok) => setTimeout(ok, 50));
    assert.ok(!existsSync(left), 'nobody looked at what the last run left of an update');
    assert.equal(kid.exitCode, null, said);
  } finally {
    kid.kill();
    await ended;
  }
});
