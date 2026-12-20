import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSandbox, silent } from './helpers.mjs';
import { spawn } from 'node:child_process';
import { ensureCli } from '../src/cli-install.mjs';
import { loadConfig } from '../src/config.mjs';
import { initAcm, addProfileWithCli } from '../src/profiles.mjs';
import { PROVIDERS, BACKEND_IDS } from '../src/providers.mjs';
import { createAcmServer } from '../src/web/server.mjs';

const { root } = makeSandbox();
initAcm({ log: silent });

test('missing runtimes share installation, failed installs can retry, existing commands skip installation', async () => {
  const env = { PATH: root, HOME: root, LOCALAPPDATA: root, APPDATA: root, ProgramFiles: root };
  let calls = 0;
  const install = async () => {
    if (++calls === 1) throw new Error('offline');
    return process.execPath;
  };
  const attempt = () => ensureCli('codex', 'codex', { env, install });
  await assert.rejects(attempt(), /offline/);
  assert.deepEqual(await Promise.all([attempt(), attempt()]), [process.execPath, process.execPath]);
  assert.equal(await ensureCli('codex', process.execPath, { env, install }), process.execPath);
  assert.equal(calls, 2);
});

test('an installer runs to its end inside the desktop app, whose stdin is a pipe being read', async () => {
  const code = `import { createInterface } from 'node:readline';
    import { runVisible } from ${JSON.stringify(new URL('../src/cli-install.mjs', import.meta.url).href)};
    createInterface({ input: process.stdin }).on('line', () => {});
    await new Promise((ok) => setTimeout(ok, 300));
    process.exit(await runVisible({ command: process.execPath }, ['-e', 'process.stdin; process.exit(7)'], process.env));`;
  const kid = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['pipe', 'ignore', 'ignore'] }); // stdin stays open, as the window keeps it
  const late = setTimeout(() => kid.kill(), 15_000);
  const ended = await new Promise((ok) => kid.on('exit', ok));
  clearTimeout(late);
  assert.equal(ended, 7);
});

test('each account kind selects the right runtime before saving', async () => {
  for (const kind of [...Object.keys(PROVIDERS), ...BACKEND_IDS]) {
    const name = 'new-' + kind;
    const expected = BACKEND_IDS.includes(kind) ? 'claude' : kind;
    const desc = PROVIDERS[expected];
    assert.ok(desc.npmPackage || desc.wingetId);
    let checked = false;
    const ensure = async (id, bin) => {
      assert.equal(id, expected);
      assert.equal(bin, desc.bin);
      assert.equal(loadConfig().profiles[name], undefined);
      checked = true;
      return bin;
    };
    const input = { kind, name, ...(BACKEND_IDS.includes(kind) || kind === 'gemini' ? { apiKey: 'demo-key' } : {}),
      ...(kind === 'custom' ? { baseUrl: 'https://example.org', model: 'model' } : {}) };
    await addProfileWithCli(loadConfig(), input, { log: silent, ensure });
    assert.ok(checked);
    assert.equal(loadConfig().profiles[name].provider, expected);
  }
});

test('web add does not save or log in after installer failure, retry opens login once', async t => {
  const logins = [];
  let attempts = 0;
  const { server, token } = createAcmServer({
    spawnLogin: name => logins.push(name),
    ensure: async (_, bin) => {
      if (!attempts++) throw new Error('offline');
      return bin;
    },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const post = () => fetch('http://127.0.0.1:' + server.address().port + '/api/profiles', {
    method: 'POST', headers: { 'x-acm-token': token, 'content-type': 'application/json' },
    body: JSON.stringify({ kind: 'codex', name: 'retry', login: true }),
  });
  assert.equal((await post()).status, 400);
  assert.equal(loadConfig().profiles.retry, undefined);
  assert.deepEqual(logins, []);
  assert.equal((await post()).status, 200);
  assert.deepEqual(logins, ['retry']);
  assert.equal((await post()).status, 400);
  assert.equal(attempts, 2);
});
