/*
 * Stands between run.mjs and sandbox.mjs, and ends the isolated process when the time is up, when it is told to (the
 * channel closes), and when the program that asked is gone, however that ended. sandbox.mjs cannot do that for itself:
 * agent's code may keep it busy for ever, and a thread that watches would need a right (--allow-worker) that opens
 * files and programs to whoever gets out of the context. Nothing of the code comes here; its lines pass by.
 */
import { spawn } from 'node:child_process';

const [ms, ...args] = process.argv.slice(2);
const child = spawn(process.execPath, args, { stdio: 'inherit', windowsHide: true });
const stop = () => child.kill('SIGKILL');
setTimeout(stop, Number(ms)).unref();
process.on('disconnect', stop);
child.on('error', () => process.exit(1)).on('exit', (code) => process.exit(code ?? 1));
if (!process.connected) stop();
