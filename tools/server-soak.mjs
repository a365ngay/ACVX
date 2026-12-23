/*
 * Does ACVX get slower or bigger over many turns? A real server on a throwaway home, stand-in agents:
 * several chats at once, each turn with steps, a changed file, a reply, now and then a message sent
 * meanwhile, a Stop, or a page that goes away. Every reply must be in its chat's history, once.
 *
 *   node --expose-gc tools/server-soak.mjs [--minutes 1] [--chats 4] [--pause 0] [--every 0.1]
 *
 * --pause: ms a chat waits after a turn, for a long run at the pace of a busy person (8 hours: --minutes 480
 * --pause 2000 --every 60). One JSON line every tenth of the time, or every --every minutes: turns, memory,
 * processor (100 = one core), median and 95th percentile of a turn, what it takes on disk. Then what
 * changed between the first and the last ones.
 */
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { makeSandbox } from '../test/helpers.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : Number(process.argv[i + 1]); };
const { root } = makeSandbox();
const { initAcm } = await import('../src/profiles.mjs');
const { loadConfig } = await import('../src/config.mjs');
const { createAcmServer } = await import('../src/web/server.mjs');
const { createChat, readChatTranscript, readQueue, loadChat } = await import('../src/chats.mjs');
initAcm({ log() {} });
const c = loadConfig();

const { server, token } = createAcmServer({ ensure: async (_, b) => b, runTurn: async ({ prompt, cwd, onEvent, signal }) => {
  // a new session is handed the history first: what is asked now comes after it
  const no = /lượt (\S+)$/m.exec(prompt.split('Tin nhắn mới của người dùng:').at(-1))?.[1] ?? '?';
  for (let i = 0; i < 30; i += 1) {
    onEvent({ type: 'tool', id: `${no}-${i}`, name: i % 5 ? 'Read' : 'Edit', detail: `f${i}.txt`, input: { file_path: `f${i}.txt` } });
    if (i % 5 === 0) writeFileSync(join(cwd, `f${i}.txt`), `${no} ${'x'.repeat(2000)}\n`);
    onEvent({ type: 'tool-end', id: `${no}-${i}`, status: 'ok', output: 'y'.repeat(4000) });
    onEvent({ type: 'delta', text: 'z'.repeat(200) });
    await sleep(3);
    if (signal.aborted) return { ok: false, text: '', vendorSessionId: cwd, error: { kind: 'aborted', message: 'aborted' } };
  }
  onEvent({ type: 'text', text: `xong ${no}` });
  return { ok: true, text: `xong ${no}`, vendorSessionId: cwd };
} });
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}/api/`;
const headers = { 'x-acm-token': token, 'content-type': 'application/json' };
const call = (path, body, more = {}) => fetch(url + path, { method: body ? 'POST' : 'GET', headers, ...(body ? { body: JSON.stringify(body) } : {}), ...more });

const until = Date.now() + arg('minutes', 1) * 60_000;
const times = []; let turns = 0; let stopped = 0; let queued = 0; let left = 0;
async function follow(n) {
  const cwd = join(root, `repo${n}`); mkdirSync(cwd);
  let chat = createChat(c, { cwd });
  let sent = []; // what must be answered in this chat
  const check = async () => {
    for (let i = 0; readQueue(c, chat.id).length || loadChat(c, chat.id).pendingTurn; i += 1) { assert.ok(i < 400, 'a waiting message never went out'); await sleep(50); }
    const said = readChatTranscript(c, chat.id).map((e) => e.text ?? '');
    for (const no of sent) assert.equal(said.filter((t) => t === `xong ${no}`).length, 1, `reply ${no} is in the history once`);
  };
  for (let k = 1; Date.now() < until; k += 1) {
    const no = `${n}.${k}`;
    const at = performance.now();
    if (k % 11 === 0) { // the page goes away in the middle: the turn goes on
      const gone = new AbortController();
      const r = await call(`chats/${chat.id}/send`, { text: `lượt ${no}` }, { signal: gone.signal });
      assert.equal(r.status, 200);
      gone.abort(); left += 1; sent.push(no);
      for (let i = 0; loadChat(c, chat.id).pendingTurn; i += 1) { assert.ok(i < 400, 'the turn never ended'); await sleep(50); }
    } else {
      const going = call(`chats/${chat.id}/send`, { text: `lượt ${no}` });
      if (k % 7 === 0) { await sleep(150); await (await call(`chats/${chat.id}/abort`, {})).text(); stopped += 1; } else sent.push(no);
      if (k % 5 === 0 && k % 7) { await sleep(60); const r = await call(`chats/${chat.id}/queue`, { text: `lượt ${no}b` }); if (r.ok) { sent.push(`${no}b`); queued += 1; } }
      const r = await going;
      assert.equal(r.status, 200, await (r.status === 200 ? '' : r.text()));
      assert.match(await r.text(), /"type":"done"/);
      if (k % 5 && k % 7) times.push(performance.now() - at);
    }
    turns += 1;
    await sleep(arg('pause', 0));
    if (k % 40 === 0) { await check(); chat = createChat(c, { cwd }); sent = []; } // a new chat now and then, as people do
    else if (k % 5 === 0 || k % 7 === 0) await check();
  }
  await check();
}

const MB = (n) => Math.round(n / 1048576 * 10) / 10;
const part = (list, at) => Math.round([...list].sort((a, b) => a - b)[Math.floor(list.length * at)] ?? 0);
const onDisk = () => readdirSync(root, { recursive: true, withFileTypes: true }).reduce((s, e) => { try { return s + (e.isFile() ? statSync(join(e.parentPath, e.name)).size : 0); } catch { return s; } }, 0);
let spent = process.cpuUsage(); let since = performance.now();
const rounds = [];
const sample = () => {
  const cpu = process.cpuUsage(spent); const wall = performance.now() - since; // before this look at itself costs anything
  globalThis.gc?.();
  const m = process.memoryUsage();
  const took = times.splice(0);
  const kinds = {}; for (const k of process.getActiveResourcesInfo()) kinds[k] = (kinds[k] ?? 0) + 1;
  rounds.push({ min: Math.round((Date.now() - began) / 6000) / 10, turns, heap: MB(m.heapUsed), rss: MB(m.rss), cpu: Math.round((cpu.user + cpu.system) / wall / 10 * 10) / 10, turnMs: part(took, 0.5), p95: part(took, 0.95), diskMB: MB(onDisk()), timers: kinds.Timeout ?? 0, sockets: kinds.TCPSocketWrap ?? 0, processes: kinds.ProcessWrap ?? 0 });
  console.log(JSON.stringify(rounds.at(-1)));
  spent = process.cpuUsage(); since = performance.now();
};
const began = Date.now();
const timer = setInterval(sample, arg('every', arg('minutes', 1) / 10) * 60_000);
await Promise.all(Array.from({ length: arg('chats', 4) }, (_, i) => follow(i + 1)));
clearInterval(timer);
sample();
const [first, last] = [rounds[1] ?? rounds[0], rounds.at(-1)];
console.log(JSON.stringify({ turns, stopped, queued, pagesGone: left, heapGrowthMB: MB((last.heap - first.heap) * 1048576), turnMs: [first.turnMs, last.turnMs || rounds.at(-2)?.turnMs], timers: [first.timers, last.timers] }));
server.closeAllConnections(); server.close();
process.exit(0);
