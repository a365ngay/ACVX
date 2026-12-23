/* Copies one chat and is ended in the middle (chat-copies.test.mjs): `node copies-worker.mjs <chat> <step to end at>`; without a step it says how many there are. */
import { copyChat } from '../../src/chat-copies.mjs';
import { loadConfig } from '../../src/config.mjs';

const [id, end] = [process.argv[2], Number(process.argv[3] ?? 0)];
let n = 0;
await copyChat(loadConfig(), id, { at: () => { n += 1; if (n === end) process.kill(process.pid, 'SIGKILL'); } });
process.stdout.write(String(n));
