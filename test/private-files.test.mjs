import assert from 'node:assert/strict';
import { chmodSync, existsSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { getProfile, loadConfig } from '../src/config.mjs';
import { PRIVATE, makePrivate, writeFileAtomic } from '../src/fsx.mjs';
import { acmHome, configFile } from '../src/paths.mjs';
import { addProfile, initAcm, readApiKey, securePrivateFiles, setApiKey } from '../src/profiles.mjs';
import { runClaudeTurn } from '../src/runners.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const sb = makeSandbox();
const posix = { skip: process.platform === 'win32' && 'Windows uses the access list of the user folder' };
const mode = (p) => statSync(p).mode & 0o777;
process.umask(0o022);
const cfg = initAcm({ log: silent });

test('an API key is saved, read and replaced', () => {
  const p = addProfile(cfg, { name: 'glm-key', kind: 'glm', apiKey: 'first-key-123' }, { log: silent });
  assert.equal(readApiKey(p), 'first-key-123');
  setApiKey(p, 'second-key-456');
  assert.equal(readApiKey(p), 'second-key-456');
  assert.deepEqual(readdirSync(p.home).filter((f) => f.includes('acm-tmp')), []);
});

test('keys, the config and acm\'s folder are for the user only', posix, () => {
  const p = getProfile(cfg, 'glm-key');
  assert.equal(mode(join(p.home, 'acvx-key.json')), 0o600);
  assert.equal(mode(configFile()), 0o600);
  assert.equal(mode(acmHome()), 0o700);
});

test('files an older version left readable are closed at the next start; links are not followed', posix, () => {
  const files = [join(getProfile(cfg, 'glm-key').home, 'acvx-key.json'), join(sb.claudeBase, '.credentials.json'), configFile()];
  for (const f of files) chmodSync(f, 0o644);
  chmodSync(acmHome(), 0o755);
  securePrivateFiles(loadConfig());
  for (const f of files) assert.equal(mode(f), 0o600, f);
  assert.equal(mode(acmHome()), 0o700);

  const target = join(sb.root, 'elsewhere.json');
  writeFileSync(target, '{}');
  symlinkSync(target, join(sb.root, 'link.json'));
  makePrivate(join(sb.root, 'link.json'));
  assert.equal(mode(target), 0o644);
});

test('rewriting a file keeps its permissions unless told otherwise', posix, () => {
  const f = join(sb.root, 'kept.json');
  for (const m of [0o600, 0o640, 0o644]) {
    writeFileSync(f, 'old');
    chmodSync(f, m);
    writeFileAtomic(f, 'new');
    assert.equal(readFileSync(f, 'utf8'), 'new');
    assert.equal(mode(f), m);
  }
  writeFileAtomic(f, 'secret', { mode: PRIVATE });
  assert.equal(mode(f), 0o600);
});

test('the temporary MCP config, which holds the approval token, is private and removed', posix, async () => {
  const seen = join(sb.root, 'seen.json');
  const bin = join(sb.root, 'fake-claude.mjs');
  writeFileSync(bin, `#!/usr/bin/env node
import { statSync, writeFileSync } from 'node:fs';
const file = process.argv[process.argv.indexOf('--mcp-config') + 1];
writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ file, mode: statSync(file).mode & 0o777 }));
console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'ok', session_id: 's' }));
`, { mode: 0o755 });
  const c = { ...cfg, providers: { ...cfg.providers, claude: { ...cfg.providers.claude, bin } } };
  await runClaudeTurn({ cfg: c, profile: getProfile(cfg, 'claude-main'), settings: { extraArgs: [] }, prompt: 'hi', cwd: sb.root,
    approval: { url: 'http://127.0.0.1:9', token: 'demo-token' }, onEvent: () => {} });
  const got = JSON.parse(readFileSync(seen, 'utf8'));
  assert.equal(got.mode, 0o600);
  assert.ok(!existsSync(got.file));
});
