import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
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
// the small stand-in for MCP servers (src/lazy-config.mjs), for the system this package is for
{
  const manifest = join(root, 'native', 'lazy-mcp', 'Cargo.toml');
  const target = process.env.TAURI_ENV_TARGET_TRIPLE;
  const host = /^host: (.+)$/m.exec(execFileSync('rustc', ['-vV'], { encoding: 'utf8' }))[1].trim();
  if (target && target !== host) throw new Error(`This package takes the Node.js of this computer (${host}), so it cannot be made for ${target}`);
  const built = execFileSync('cargo', ['build', '--release', '--locked', '--manifest-path', manifest, '--message-format', 'json-render-diagnostics'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 64e6 });
  const [file, ...more] = built.split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(m => m.reason === 'compiler-artifact' && m.executable && m.target.kind.includes('bin')).map(m => m.executable);
  if (!file || more.length) throw new Error('native/lazy-mcp did not give one program');
  cpSync(file, join(out, 'bin', basename(file)));
  const { nativeLazy } = await import(pathToFileURL(join(out, 'src', 'lazy-config.mjs')));
  if (nativeLazy({}).file !== join(out, 'bin', basename(file))) throw new Error('The packaged stand-in does not run or is not found');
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
