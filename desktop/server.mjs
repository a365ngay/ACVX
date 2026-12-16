import { runApp } from '../src/app.mjs';

const { reused, quitForUpdate } = await runApp({ window: false, desktopHost: true, log: console.error });
if (!reused) {
  const { createInterface } = await import('node:readline');
  createInterface({ input: process.stdin }).on('line', line => {
    if (line === 'prepare-update' && !quitForUpdate()) process.stdout.write('ACVX_BUSY\n');
  });
}
process.stdout.write(reused ? 'ACVX_REUSED\n' : 'ACVX_READY\n');
