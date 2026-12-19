/* Headless, Gemini CLI approves its own plan and goes on with full access: ACVX's rules forbid it, every turn. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { addProfile, initAcm } from '../src/profiles.mjs';
import { runGeminiTurn } from '../src/runners.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
const cfg = initAcm({ log: silent });
const profile = addProfile(cfg, { name: 'g', kind: 'gemini', apiKey: 'demo-key' }, { log: silent });
const script = join(root, 'fake-gemini.mjs');
writeFileSync(script, `#!/usr/bin/env node
import { readFileSync } from 'node:fs';
readFileSync(0);
if (process.env.FAKE_OLD) { console.error('Unknown arguments: admin-policy, adminPolicy'); process.exit(1); }
const emit = (o) => console.log(JSON.stringify(o));
emit({ type: 'init', session_id: process.argv.at(-1) });
emit({ type: 'message', role: 'assistant', content: JSON.stringify(process.argv.slice(2)) });
emit({ type: 'result', status: 'success', stats: {} });
`, { mode: 0o755 });
const bin = process.platform === 'win32' ? join(root, 'gemini.cmd') : script;
if (bin !== script) writeFileSync(bin, '@ECHO off\r\n"%dp0%\\fake-gemini.mjs" %*\r\n');
cfg.providers.gemini.bin = bin;
const turn = (permissionMode) => runGeminiTurn({ cfg, profile, settings: { extraArgs: [], permissionMode }, cwd: root, prompt: 'go' });
const policies = async (mode) => { const r = await turn(mode); assert.ok(r.ok, JSON.stringify(r)); const args = JSON.parse(r.text); return args.filter((_, i) => args[i - 1] === '--admin-policy'); };

test('every turn carries the rules, in every mode, next to your own', async () => {
  const [policy, ...others] = await policies('plan');
  assert.deepEqual(others, []);
  const rules = readFileSync(policy, 'utf8').split('[[rule]]').slice(1);
  assert.deepEqual(rules.map((r) => [/toolName = "(\w+)"/.exec(r)[1], /decision = "(\w+)"/.exec(r)[1]]), [['exit_plan_mode', 'deny'], ['enter_plan_mode', 'deny']]);
  assert.ok(rules.every((r) => !/modes|interactive/.test(r)));
  for (const mode of ['default', 'auto_edit', 'yolo']) assert.deepEqual(await policies(mode), [policy]);

  const settings = join(profile.home, 'settings.json');
  writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, 'utf8')), adminPolicyPaths: ['/mine.toml'] }));
  assert.deepEqual(await policies('plan'), [policy, '/mine.toml']);
});

test('a Gemini CLI too old for the rules does not run without them', async () => {
  process.env.FAKE_OLD = '1';
  try {
    const r = await turn('plan');
    assert.equal(r.ok, false);
    assert.match(r.error.message, /Cập nhật: npm install -g @google\/gemini-cli/);
  } finally { delete process.env.FAKE_OLD; }
});
