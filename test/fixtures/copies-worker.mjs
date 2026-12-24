/* Copies one chat and is ended in the middle (chat-copies.test.mjs): `node copies-worker.mjs <chat> <step to end at>`; without a step it says how many there are. */
import { copyChat, createCopies } from '../../src/chat-copies.mjs';
import { appendChatTranscript } from '../../src/chats.mjs';
import { loadConfig } from '../../src/config.mjs';
import { leave } from '../../src/leave.mjs';

const [id, end] = [process.argv[2], Number(process.argv[3] ?? 0)];
if (id === 'both') { // one of two that add to the same chats and copy them: `both <id,id,…>`
  const cfg = { ...loadConfig(), chatCopies: { on: true } };
  const copies = createCopies({ cfg: () => cfg });
  for (let i = 0; i < 15; i += 1) for (const one of process.argv[3].split(',')) {
    appendChatTranscript(cfg, one, [{ role: 'user', text: `${process.pid} ${i}` }]);
    await copies.touched(one);
  }
  await copies.close();
  leave(0);
}
let n = 0;
await copyChat(loadConfig(), id, { at: () => { n += 1; if (n === end) process.kill(process.pid, 'SIGKILL'); } });
process.stdout.write(String(n));
