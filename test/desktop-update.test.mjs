import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('update feed requires all signed installers and rejects tampering', t => {
  const root = mkdtempSync(join(tmpdir(), 'acvx-feed-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ['desktop', 'src-tauri']) mkdirSync(join(root, dir));
  const script = join(root, 'desktop/update-feed.mjs');
  copyFileSync(new URL('../desktop/update-feed.mjs', import.meta.url), script);
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const id = Buffer.from('12345678');
  const b64 = parts => Buffer.concat(parts).toString('base64');
  const packet = b64([Buffer.from('Ed'), id, publicKey.export({ type: 'spki', format: 'der' }).subarray(-32)]);
  const pubkey = Buffer.from('untrusted comment: test\n' + packet).toString('base64');
  const write = (name, data) => writeFileSync(join(root, name), data);
  write('src-tauri/tauri.conf.json', JSON.stringify({ version: '2.0.0', plugins: { updater: { pubkey } } }));
  write('notes.txt', 'Example release');
  const run = () => execFileSync(process.execPath, [script, root], { stdio: 'pipe' });
  assert.throws(run, /ENOENT/);
  for (const file of ['ACVX_2.0.0_x64-setup.exe', 'ACVX_2.0.0_amd64.deb', 'ACVX_2.0.0_amd64.AppImage', 'ACVX.app.tar.gz']) {
    const sig = sign(null, createHash('blake2b512').update(file).digest(), privateKey);
    const global = sign(null, Buffer.concat([sig, Buffer.from(file)]), privateKey);
    const lines = ['untrusted comment: test', b64([Buffer.from('ED'), id, sig]), 'trusted comment: ' + file, global.toString('base64')];
    write(file, file);
    write(file + '.sig', Buffer.from(lines.join('\n')).toString('base64'));
  }
  run();
  const feed = JSON.parse(readFileSync(join(root, 'latest.json')));
  assert.equal(Object.keys(feed.platforms).length, 4);
  assert.equal(feed.platforms['darwin-aarch64'].url, 'https://github.com/a365ngay/ACVX/releases/download/v2.0.0/ACVX.app.tar.gz');
  write('ACVX.app.tar.gz', 'changed');
  assert.throws(run, /Invalid updater signature/);
});

test('installers are built only from a commit that passed the full Tests workflow', () => {
  const yml = readFileSync(new URL('../.github/workflows/desktop.yml', import.meta.url), 'utf8');
  const gate = yml.slice(yml.indexOf('  tested:'), yml.indexOf('  package:'));
  assert.match(gate, /workflows\/test\.yml\/runs\?head_sha=\$\{\{ github\.sha \}\}&status=success/);
  assert.match(gate, /exit 1/);
  const pkg = yml.slice(yml.indexOf('  package:'), yml.indexOf('  check:'));
  assert.match(pkg, /needs: tested/);
});
