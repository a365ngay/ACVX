import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { makePng } from '../src/icon.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = join(root, 'src-tauri', 'runtime');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const file of ['src', 'bin', 'package.json', 'LICENSE', 'desktop/server.mjs',
  'remote/desktop.mjs', 'remote/capabilities.mjs', 'remote/tunnel.mjs', 'remote/relay.mjs', 'remote/public', 'remote/package.json', 'remote/package-lock.json']) {
  cpSync(join(root, file), join(out, file), { recursive: true, filter: p => !basename(p).startsWith('.') });
}
cpSync(process.execPath, join(out, process.platform === 'win32' ? 'node.exe' : 'node'));
if (process.platform === 'darwin') {
  // what sees and drives the desktop on a Mac (src/desktop-mcp.mjs macHost); on Windows host.cs is in src/ already
  const crate = join(root, 'native', 'desktop-mac');
  execFileSync('cargo', ['build', '--release', '--locked', '--manifest-path', join(crate, 'Cargo.toml')], { stdio: 'inherit' });
  cpSync(join(crate, 'target', 'release', 'acm-desktop'), join(out, 'src', 'desktop', 'acm-desktop'));
}
const license = [join(dirname(process.execPath), 'LICENSE'), join(dirname(process.execPath), '../LICENSE')].find(p => existsSync(p));
if (!license) throw new Error('Build with an official Node.js distribution containing LICENSE');
cpSync(license, join(out, 'NODE-LICENSE'));
execFileSync(process.execPath, [process.env.npm_execpath, 'ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'],
  { cwd: join(out, 'remote'), stdio: 'inherit' });
const png = makePng(512);
const header = Buffer.from('icns0000ic090000');
header.writeUInt32BE(png.length + 16, 4);
header.writeUInt32BE(png.length + 8, 12);
writeFileSync(join(root, 'src-tauri/icons/icon.icns'), Buffer.concat([header, png]));
