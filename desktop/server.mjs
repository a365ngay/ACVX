import { runApp } from '../src/app.mjs';

const { reused } = await runApp({ window: false, desktopHost: true, log: console.error });
process.stdout.write('ACVX_READY\n');
if (reused) process.exitCode = 0;
