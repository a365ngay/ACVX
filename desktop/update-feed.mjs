import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash, createPublicKey, verify } from 'node:crypto';

const directory = process.argv[2];
if (!directory) throw new Error('Usage: node desktop/update-feed.mjs <signed-release-directory>');
const { version, plugins } = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url)));
const decode = value => Buffer.from(value, 'base64');
const lines = value => decode(value).toString().split(/\r?\n/);
const key = decode(lines(plugins.updater.pubkey)[1]);
const publicKey = createPublicKey({
  format: 'der', type: 'spki',
  key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), key.subarray(10)]),
});
const files = {
  'windows-x86_64': `ACVX_${version}_x64-setup.exe`,
  'linux-x86_64-deb': `ACVX_${version}_amd64.deb`,
  'linux-x86_64-appimage': `ACVX_${version}_amd64.AppImage`,
  'darwin-aarch64': 'ACVX.app.tar.gz',
};
const platforms = {};
for (const [platform, file] of Object.entries(files)) {
  const path = join(directory, file);
  const signature = readFileSync(path + '.sig', 'utf8').trim();
  const [, encoded, comment, global] = lines(signature);
  const packet = decode(encoded);
  const data = readFileSync(path);
  const payload = packet.toString('ascii', 0, 2) === 'ED' ? createHash('blake2b512').update(data).digest() : data;
  const sig = packet.subarray(10);
  if (!packet.subarray(2, 10).equals(key.subarray(2, 10)) ||
      !verify(null, payload, publicKey, sig) || !comment.startsWith('trusted comment: ') ||
      !verify(null, Buffer.concat([sig, Buffer.from(comment.slice(17))]), publicKey, decode(global))) {
    throw new Error(`Invalid updater signature for ${file}`);
  }
  platforms[platform] = { signature, url: `https://github.com/a365ngay/ACVX/releases/download/v${version}/${file}` };
}
const notes = readFileSync(join(directory, 'notes.txt'), 'utf8').trim();
if (!notes) throw new Error('Missing release highlights');
writeFileSync(join(directory, 'latest.json'), JSON.stringify({ version, notes, platforms }, null, 2) + '\n');
