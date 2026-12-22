/*
 * ACVX is killed at any moment, again and again, and started again: is anything lost, or done twice?
 * A real server in a process of its own on a throwaway home, with a stand-in agent that notes each message
 * it is given to do. No account, no CLI.
 *
 *   node tools/kill-soak.mjs [--minutes 1] [--lives 3]
 *
 * At the end every message ACVX had accepted is in its chat (the history, the queue, or the turn that
 * waits for you) and once in the history; the agent got none of them twice; every chat opens.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : Number(process.argv[i + 1]); };
const NO = /việc (\d+-\d+)\b/g;

if (process.argv[2] === '--serve') {
  const { createAcmServer, recordCutChanges, recoverInterrupted } = await import('../src/web/server.mjs');
  const { loadConfig } = await import('../src/config.mjs');
  const notes = process.env.KILL_NOTES;
  const ui = createAcmServer({ token: 't', ensure: async (_, b) => b, runTurn: async ({ prompt, cwd, onEvent, signal }) => {
    const resumed = prompt.includes('[acm] Lượt trước');
    // a new session is handed the history first: what is asked now comes after it
    const mine = [...prompt.split('Tin nhắn mới của người dùng:').at(-1).matchAll(NO)].map((m) => m[1]);
    for (const no of resumed ? [] : mine) {
      onEvent({ type: 'tool', id: no, name: 'Bash', detail: `make ${no}` });
      await sleep(Math.random() * 120);
      appendFileSync(notes, `${no}\n`);
      writeFileSync(join(cwd, 'a.txt'), `${no}\n`);
      await sleep(Math.random() * 120);
      onEvent({ type: 'tool-end', id: no, status: 'ok' });
    }
    await sleep(Math.random() * 300);
    if (signal.aborted) return { ok: false, text: '', vendorSessionId: 's', error: { kind: 'aborted', message: 'aborted' } };
    onEvent({ type: 'text', text: 'xong' });
    return { ok: true, text: 'xong', vendorSessionId: 's' };
  } });
  // as startWebUi does
  const c = loadConfig();
  const again = await recoverInterrupted(c);
  await recordCutChanges(c);
  ui.recoverFlows();
  await new Promise((ok) => ui.server.listen(0, '127.0.0.1', ok));
  const { port } = ui.server.address();
  for (const id of again) ui.resumeInterrupted(id, `127.0.0.1:${port}`, port);
  console.log(`port ${port}`);
} else {
  const { makeSandbox } = await import('../test/helpers.mjs');
  const until = Date.now() + arg('minutes', 1) * 60_000;
  const life = async (n) => {
    const { root, env } = makeSandbox();
    const notes = join(root, 'notes.txt');
    let port = 0; let child = null; let kills = 0; let k = 0;
    const accepted = new Map(); const tried = new Set(); // message -> chat
    const start = async () => {
      child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--serve'], { env: { ...env, KILL_NOTES: notes }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      let out = ''; let err = '';
      child.stderr.on('data', (d) => { err += d; });
      port = await new Promise((ok, no) => {
        child.stdout.on('data', (d) => { out += d; const m = /port (\d+)/.exec(out); if (m) ok(Number(m[1])); });
        child.once('exit', () => no(new Error(`did not start again after ${kills} kills:\n${err.slice(0, 1500)}`)));
      });
    };
    const call = async (path, body) => {
      const r = await fetch(`http://127.0.0.1:${port}/api/${path}`, { method: body ? 'POST' : 'GET', headers: { 'x-acm-token': 't', 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
      return { status: r.status, body: r };
    };
    const { initAcm } = await import('../src/profiles.mjs');
    initAcm({ env, log() {} });
    await start();
    const ids = [];
    for (let i = 0; i < 3; i += 1) { const cwd = join(root, `r${i}`); mkdirSync(cwd); ids.push((await (await call('chats', { cwd })).body.json()).id); }
    while (Date.now() < until) {
      let on = true;
      const talk = ids.map(async (id) => {
        while (on) {
          k += 1;
          const no = `${n}-${k}`; tried.add(no);
          try {
            // straight away, or into the queue of a turn that runs
            const r = await call(`chats/${id}/${k % 3 ? 'send' : 'queue'}`, { text: `việc ${no}` });
            if (r.status === 200) accepted.set(no, id);
            await r.body.text();
          } catch { return; } // it was killed
          await sleep(20);
        }
      });
      await sleep(100 + Math.random() * 2400);
      const over = new Promise((ok) => child.once('exit', ok));
      child.kill('SIGKILL'); kills += 1; on = false;
      await over; await Promise.all(talk);
      await start();
    }
    // quiet: nothing runs any more
    for (let i = 0; ; i += 1) {
      const list = await (await call('index/status')).body.json();
      if (!list.live) break;
      assert.ok(i < 300, `still running after a minute: ${list.live}`);
      await sleep(200);
    }
    const got = existsSync(notes) ? readFileSync(notes, 'utf8').trim().split('\n') : [];
    const twice = [...new Set(got.filter((x, i) => got.indexOf(x) !== i))];
    assert.deepEqual(twice, [], 'given to the agent twice');
    const said = new Map(); const waits = new Set();
    for (const id of ids) {
      const { chat, transcript } = await (await call(`chats/${id}`)).body.json();
      for (const e of transcript) if (e.role === 'user') for (const m of e.text.matchAll(NO)) said.set(m[1], (said.get(m[1]) ?? 0) + 1);
      for (const m of JSON.stringify([chat.interrupted ?? null, chat.queue ?? chat.queued ?? []]).matchAll(NO)) waits.add(m[1]);
    }
    const { readQueue } = await import('../src/chats.mjs');
    const { loadConfig } = await import('../src/config.mjs');
    for (const id of ids) for (const q of readQueue(loadConfig(env), id)) for (const m of q.text.matchAll(NO)) waits.add(m[1]);
    assert.deepEqual([...accepted.keys()].filter((no) => !said.has(no) && !waits.has(no)), [], 'accepted, and nowhere to be found');
    assert.deepEqual([...said].filter(([, times]) => times > 1).map(([no]) => no), [], 'in the history twice');
    child.kill('SIGKILL');
    return { kills, messages: tried.size, accepted: accepted.size, inHistory: said.size, waiting: [...waits].filter((no) => !said.has(no)).length, done: got.length };
  };
  const all = await Promise.allSettled(Array.from({ length: arg('lives', 3) }, (_, i) => life(i + 1)));
  for (const r of all) console.log(r.status === 'fulfilled' ? JSON.stringify(r.value) : `FAILED ${r.reason?.stack ?? r.reason}`.slice(0, 2500));
  process.exit(all.every((r) => r.status === 'fulfilled') ? 0 : 1);
}
