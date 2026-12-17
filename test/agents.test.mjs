import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeSandbox, silent } from './helpers.mjs';
import { initAcm, addProfile, profileEnv, readApiKey, cleanBaseUrl } from '../src/profiles.mjs';
import { resolveRunSettings, loadConfig } from '../src/config.mjs';
import { runGeminiTurn } from '../src/runners.mjs';
import { createAcmServer } from '../src/web/server.mjs';

const { root } = makeSandbox();
const cfg = initAcm({ log: silent });
const add = (kind) => addProfile(cfg, { name: kind, kind, apiKey: 'demo-secret' }, { log: silent });

for (const [kind, url] of [['glm', 'https://api.z.ai/api/anthropic'], ['deepseek', 'https://api.deepseek.com/anthropic']]) {
  test(kind + ' isolates credentials and filters Claude model IDs', () => {
    const p = add(kind);
    const env = profileEnv(p, { ANTHROPIC_API_KEY: 'ambient' });
    assert.equal(env.ANTHROPIC_API_KEY, undefined);
    assert.equal(env.ANTHROPIC_BASE_URL, url);
    assert.equal(env.ANTHROPIC_AUTH_TOKEN, 'demo-secret');
    assert.ok(env.ANTHROPIC_DEFAULT_SONNET_MODEL.startsWith(kind));
    assert.equal(resolveRunSettings(cfg, p, { byProvider: { claude: { model: 'claude-opus-4' } } }).model, null);
    assert.equal(resolveRunSettings(cfg, p, { byProvider: { claude: { model: 'opus' } } }).model, 'opus');
  });
}

test('Gemini uses a private home, streams text and resumes the session', async () => {
  const profile = add('gemini');
  const env = profileEnv(profile);
  assert.equal(join(env.GEMINI_CLI_HOME, '.gemini'), profile.home);
  assert.equal(env.GEMINI_API_KEY, 'demo-secret');
  const script = join(root, 'fake-gemini.mjs');
  writeFileSync(script, `#!/usr/bin/env node
import { readFileSync } from 'node:fs';
const args = process.argv;
const prompt = readFileSync(0, 'utf8').trim();
if (!args.includes(prompt === 'first' ? '--session-id' : '--resume') || process.env.GEMINI_API_KEY !== 'demo-secret') process.exit(2);
const emit = obj => console.log(JSON.stringify(obj));
emit({type:'init', session_id:args.at(-1)});
emit({type:'message', role:'assistant', content:prompt});
emit({type:'result', status:'success', stats:{input_tokens:10,cached:3,output_tokens:2}});
`, { mode: 0o755 });
  const bin = process.platform === 'win32' ? join(root, 'gemini.cmd') : script;
  if (bin !== script) writeFileSync(bin, '@ECHO off\r\n"%dp0%\\fake-gemini.mjs" %*\r\n');
  cfg.providers.gemini.bin = bin;
  let vendorSessionId;
  for (const prompt of ['first', 'second']) {
    const result = await runGeminiTurn({ cfg, profile, settings: { extraArgs: [] }, cwd: root, prompt, vendorSessionId });
    assert.ok(result.ok, JSON.stringify(result));
    assert.equal(result.text, prompt);
    assert.deepEqual(result.tokens, { input: 7, cached: 3, output: 2 });
    assert.ok(result.vendorSessionId);
    if (vendorSessionId) assert.equal(result.vendorSessionId, vendorSessionId);
    vendorSessionId = result.vendorSessionId;
  }
});

test('profile API requires a GLM key, hides it and supports rotation', async (t) => {
  const { server, token } = createAcmServer({ token: 'demo-token', ensure: async (_, bin) => bin });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const post = (path, body) => fetch('http://127.0.0.1:' + server.address().port + '/api/profiles' + path, {
    method: 'POST', headers: { 'x-acm-token': token, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const body = { name: 'glm-web', kind: 'glm' };
  assert.equal((await post('', body)).status, 400);
  const overview = await (await post('', { ...body, apiKey: 'demo-original' })).json();
  assert.ok(overview.profiles.some(p => p.name === body.name && p.kind === 'glm'));
  assert.ok(!JSON.stringify(overview).includes('demo-original'));
  assert.equal((await post('/glm-web/key', { apiKey: 'demo-rotated' })).status, 200);
  assert.equal(readApiKey(loadConfig().profiles[body.name]), 'demo-rotated');
});

test('custom endpoints cannot carry credentials into exported settings', () => {
  assert.equal(cleanBaseUrl('https://api.example.org/anthropic?key=demo'), null);
  assert.equal(cleanBaseUrl('https://api.example.org/#demo'), null);
  assert.equal(cleanBaseUrl('https://api.example.org/anthropic/v1'), 'https://api.example.org/anthropic');
});
