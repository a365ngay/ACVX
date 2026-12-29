import { noteExit, watchExit } from '../src/exit-record.mjs';

// before anything of ACVX is loaded: an error there is told too (exit-record.mjs; it writes only while you have it on)
watchExit();
const { runApp } = await import('../src/app.mjs');
const { ownBuildId } = await import('../src/build-id.mjs');

const { reused, quitForUpdate } = await runApp({ window: false, desktopHost: true, log: console.error });
if (!reused) {
  const { createInterface } = await import('node:readline');
  createInterface({ input: process.stdin }).on('line', line => {
    if (line === 'prepare-update' && !quitForUpdate()) process.stdout.write('ACVX_BUSY\n');
  });
}
noteExit(reused ? 'reused' : 'ready', { build: ownBuildId() });
process.stdout.write(reused ? 'ACVX_REUSED\n' : 'ACVX_READY\n');
