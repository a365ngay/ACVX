/*
 * Messages added mid-turn, when things go wrong: real server, queue files and history, the real
 * steer logic of runners.mjs, and a stand-in agent that fails as a seed says. ACM_DELIVERY_RUNS=1000
 * is the full run (about a minute in four parts), ACM_DELIVERY_SEED repeats a failing one.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { chatPaths, loadChat, readChatTranscript, readQueue, saveChat, writeQueue } from '../src/chats.mjs';
import { saveConfig } from '../src/config.mjs';
import { findInSession, isSending, isUnknown, settleSending } from '../src/delivery.mjs';
import { initAcm } from '../src/profiles.mjs';
import { runInterruptible } from '../src/runners.mjs';
import { createAcmServer, recoverInterrupted } from '../src/web/server.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const { root } = makeSandbox();
const cfg = initAcm({ log: silent });
cfg.checkpoints = { ...cfg.checkpoints, enabled: false };
saveConfig(cfg);
const work = join(root, 'work');
mkdirSync(work);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const IDS = /\bm\d+\.\d+\b/g;

const worlds = new Map(); // chat id -> what its agent does and got
const runTurn = (opts) => {
  const id = /[\\/]([0-9a-f]{8})[\\/]?[^\\/]*$/.exec(opts.attachDir)?.[1] ?? '';
  const w = worlds.get(id);
  w.active = true;
  return runInterruptible((o) => w.run(o), opts).finally(() => { w.active = false; });
};
const { server } = createAcmServer({ runTurn, token: 't', ensure: async (_, b) => b });
let base;
before(async () => { await new Promise((ok) => server.listen(0, '127.0.0.1', ok)); base = `http://127.0.0.1:${server.address().port}/api/chats`; });
after(() => { server.closeAllConnections(); server.close(); });
const call = async (method, path, body) => {
  const r = await fetch(`${base}${path}`, { method, headers: { 'x-acm-token': 't', 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, json: await r.json().catch(() => null) };
};
/** Send without reading the answer to its end. */
const start = async (id, text) => { const r = await fetch(`${base}/${id}/send`, { method: 'POST', headers: { 'x-acm-token': 't', 'content-type': 'application/json' }, body: JSON.stringify({ text }) }); r.body.cancel().catch(() => {}); return r.status; };
const running = async (id) => Boolean(worlds.get(id)?.active) || (await call('GET', `/${id}`)).json.chat.running;
const settled = async (id) => { for (let i = 0; i < 400; i++) { if (!(await running(id))) { await sleep(10); if (!(await running(id))) return; } await sleep(10); } throw new Error('still running'); };

function random(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const HOW = ['ok', 'ok', 'event', 'late', 'lost', 'gone', 'refuse', 'unsent'];
const PLACES = ['before hand-over', 'before submit', 'after submit', 'after event', 'run over'];

function makeWorld(id, rnd) {
  const files = Object.values(chatPaths(cfg, id)).filter((p) => typeof p === 'string');
  const w = {
    got: [], // what the agent was given, in order
    how: new Map(), // message -> what happens to it
    crash: null, // where ACVX "ends"
    shot: null, // what was on disk and with the agent then
    snap(place, text) {
      if (w.shot || w.crash?.place !== place || (w.crash.text && w.crash.text !== text)) return;
      w.shot = { files: files.map((p) => [p, existsSync(p) ? readFileSync(p) : null]), got: [...w.got], asked: [...w.asked] };
    },
    asked: [],
    end: null,
    async run({ prompt, live, signal, onEvent }) {
      w.got.push(...(prompt.match(IDS) ?? []));
      const stopped = new Promise((ok) => signal.addEventListener('abort', ok, { once: true }));
      const over = new Promise((ok) => { w.end = ok; });
      onEvent({ type: 'session', id: `s-${id}` });
      live.steer = async (item) => {
        const text = item.text.match(IDS)[0];
        const how = w.how.get(text) ?? 'ok';
        w.snap('before submit', text);
        if (rnd() < 0.5) await sleep(rnd() * 4);
        if (how === 'refuse') throw Object.assign(new Error('no'), { refused: true });
        if (how === 'unsent') throw Object.assign(new Error('not connected'), { unsent: true });
        if (how !== 'gone') w.got.push(text);
        w.snap('after submit', text);
        if (how === 'event') { live.taken(item.id); w.snap('after event', text); live.taken(item.id); }
        if (how === 'late') setTimeout(() => { live.taken(item.id); w.snap('after event', text); }, 2);
        if (how !== 'ok') throw new Error('no answer');
      };
      if (!signal.aborted) await Promise.race([over, stopped]);
      live.steer = null;
      w.snap('run over');
      return signal.aborted ? { ok: false, text: '', vendorSessionId: `s-${id}`, error: { kind: 'aborted', message: 'x' }, aborted: true } : { ok: true, text: 'xong', vendorSessionId: `s-${id}` };
    },
  };
  worlds.set(id, w);
  return w;
}

const inOrder = (list) => list.every((x, i) => i === 0 || Number(x.split('.')[1]) > Number(list[i - 1].split('.')[1]));
const history = (id) => readChatTranscript(cfg, id).filter((e) => e.role === 'user').flatMap((e) => e.text.match(IDS) ?? []);

async function scenario(n, seed) {
  const rnd = random(seed + n * 7919);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const id = (await call('POST', '', { cwd: work })).json.id;
  const w = makeWorld(id, rnd);
  const texts = Array.from({ length: 1 + Math.floor(rnd() * 4) }, (_, i) => `m${n}.${i}`);
  for (const t of texts) w.how.set(t, pick(HOW));
  if (rnd() < 0.5) { const place = pick(PLACES); w.crash = { place, text: ['before submit', 'after submit', 'after event'].includes(place) ? pick(texts) : null }; }
  assert.equal(await start(id, 'bắt đầu'), 200);
  for (let i = 0; i < 400 && !w.end; i++) await sleep(2);
  const stop = rnd() < 0.3 ? Math.floor(rnd() * texts.length) : -1;
  for (const [i, t] of texts.entries()) {
    const r = await call('POST', `/${id}/queue`, { text: t });
    assert.equal(r.status, 200);
    w.asked.push(t);
    if (i === 0) w.snap('before hand-over');
    if (stop === i) { await call('POST', `/${id}/abort`); if (rnd() < 0.5) await call('POST', `/${id}/queue-send?stop=1`); }
    if (rnd() < 0.5) await sleep(rnd() * 6);
  }
  // everything that can end by itself ends
  const drain = async () => { for (let i = 0; i < 300; i++) { w.end?.(); await sleep(8); if (!(await running(id))) return settled(id); } throw new Error('does not end'); };
  await drain();

  const check = (where) => {
    const queue = readQueue(cfg, id).map((x) => ({ ...x, m: x.text.match(IDS)[0] }));
    assert.ok(!queue.some(isSending), `${where}: nothing stays on its way`);
    const seen = history(id);
    assert.equal(new Set(seen).size, seen.length, `${where}: shown once: ${seen}; ${texts.map((t) => w.how.get(t))}`);
    for (const t of texts) {
      const here = queue.filter((x) => x.m === t);
      assert.equal(here.length + (seen.includes(t) ? 1 : 0), 1, `${where}: ${t} is in the history or the queue, once`);
      if (here.length && !isUnknown(here[0])) assert.ok(!w.got.includes(t), `${where}: ${t} waits although the agent has it`);
    }
    return queue;
  };
  let queue = check('after the turn');
  assert.equal(new Set(w.got).size, w.got.length, 'never sent twice by itself');
  assert.ok(inOrder(w.got), `in order: ${w.got}`);
  // you decide about the unknown ones; the rest goes out by itself after that
  const before = [...w.got];
  let resent = 0;
  for (let i = 0; i < 12 && queue.length; i++) {
    const unknown = queue.find(isUnknown);
    if (unknown && rnd() < 0.5) { w.how.set(unknown.m, 'ok'); resent += 1; assert.equal((await call('POST', `/${id}/queue-resend`, { id: unknown.id })).status, 200); }
    else if (unknown) { assert.equal((await call('DELETE', `/${id}/queue?id=${unknown.id}`)).status, 200); texts.splice(texts.indexOf(unknown.m), 1); }
    else assert.equal((await call('POST', `/${id}/queue-send`)).status, 200);
    await drain();
    queue = readQueue(cfg, id).map((x) => ({ ...x, m: x.text.match(IDS)[0] }));
  }
  assert.deepEqual(readQueue(cfg, id), []);
  assert.deepEqual([...new Set(history(id))].sort(), [...texts].sort(), 'every message you kept is in the history');
  assert.ok(inOrder(w.got.slice(before.length)));
  return { id, w, n, how: [...w.how.values()], stopped: stop >= 0, resent };
}

const RUNS = Number(process.env.ACM_DELIVERY_RUNS ?? 150);
const SEED = Number(process.env.ACM_DELIVERY_SEED ?? 20261220);

test(`${RUNS} turns with faults: nothing sent twice by itself, lost without a trace, or out of order`, { timeout: 240_000 }, async () => {
  const done = [];
  let next = 0;
  await Promise.all(Array.from({ length: 12 }, async () => {
    while (next < RUNS) {
      const n = next++;
      try { done.push(await scenario(n, SEED)); } catch (e) { e.message = `scenario ${n}, seed ${SEED}: ${e.message}`; throw e; }
    }
  }));
  // the ones where ACVX ended on the way: back to what was on disk then, and start again, twice
  const crashed = done.filter((d) => d.w.shot);
  for (const d of done) for (const [p] of d.w.shot?.files ?? Object.values(chatPaths(cfg, d.id)).filter((x) => typeof x === 'string').map((x) => [x])) rmSync(p, { force: true, recursive: true });
  for (const { w } of crashed) for (const [p, data] of w.shot.files) if (data) writeFileSync(p, data);
  await recoverInterrupted(cfg);
  await recoverInterrupted(cfg);
  for (const { id, w, n } of crashed) {
    const queue = readQueue(cfg, id).map((x) => ({ ...x, m: x.text.match(IDS)[0] }));
    const seen = history(id);
    const say = `scenario ${n}, ACVX ended ${w.crash.place} ${w.crash.text ?? ''}`;
    assert.ok(!queue.some(isSending), say);
    assert.equal(new Set(seen).size, seen.length, say);
    for (const t of w.shot.asked) {
      const here = queue.filter((x) => x.m === t);
      assert.equal(here.length + (seen.includes(t) ? 1 : 0), 1, `${say}: ${t} in the history or the queue, once (queue ${queue.map((x) => x.m)}, history ${seen})`);
      if (here.length && !isUnknown(here[0])) assert.ok(!w.shot.got.includes(t), `${say}: ${t} would be sent again`);
    }
  }
  const count = (h) => done.filter((d) => d.how.includes(h)).length;
  console.log(`# ${done.length} turns, ${crashed.length} with ACVX ending, ${done.filter((d) => d.stopped).length} stopped, ${done.reduce((a, d) => a + d.resent, 0)} sent again by hand; ${HOW.slice(1).map((h) => `${h} ${count(h)}`).join(', ')}`);
  if (RUNS >= 200) assert.ok(crashed.length > RUNS / 10);
});

test('an idle connection is not closed under the next request', () => {
  assert.ok(server.keepAliveTimeout > 5 * 60_000, 'a browser lets go after 5 minutes: the server must not be first');
});

test('the agent\'s own session settles a message by its id, never by its text', async () => {
  const file = join(root, 's.jsonl');
  const [a, b, c, first] = ['a', 'b', 'c', 'f'].map((x) => `${x.repeat(8)}-0000-4000-8000-000000000000`);
  const line = (o) => `${JSON.stringify(o)}\n`;
  writeFileSync(file, line({ type: 'user', uuid: first, message: {} }) + line({ type: 'user', uuid: a, message: {} })
    + line({ type: 'assistant', message: { content: `"uuid":"${b}"` } }) + line({ type: 'user', message: { content: 'same text' } }) + 'broken\n'
    + line({ type: 'event_msg', payload: { type: 'user_message', client_id: c } }));
  assert.equal(await findInSession(file, a), 'accepted');
  assert.equal(await findInSession(file, c), 'accepted');
  assert.equal(await findInSession(file, b, first), 'unknown', 'only mentioned');
  const none = 'dddddddd-0000-4000-8000-000000000000';
  assert.equal(await findInSession(file, none, first), 'queued', 'the session keeps ids and has not this one');
  assert.equal(await findInSession(file, none), 'unknown');
  assert.equal(await findInSession(file, none, 'eeeeeeee-0000-4000-8000-000000000000'), 'unknown');
});

test('a queue from an older ACVX, and what ACVX had already put in a turn when it ended', async () => {
  const id = (await call('POST', '', { cwd: work })).json.id;
  writeQueue(cfg, id, [{ id: 'old1', text: 'cũ', inject: true }, { id: 'q2', text: 'đã đi' }, { id: 'q3', text: 'đã nhận' }, { id: 'q4', text: 'sau' }]);
  const chat = loadChat(cfg, id);
  chat.pendingTurn = { text: 'đã đi', at: Date.now(), queueIds: ['q2'], added: [{ id: 'q3', text: 'đã nhận', at: Date.now() }] };
  saveChat(cfg, chat);
  await recoverInterrupted(cfg);
  assert.deepEqual(readQueue(cfg, id).map((x) => [x.id, x.state ?? null]), [['old1', 'unknown'], ['q4', null]]);
  assert.deepEqual(readChatTranscript(cfg, id).filter((e) => e.role === 'user').map((e) => [e.text, Boolean(e.injected)]), [['đã đi', false], ['đã nhận', true]]);
  assert.equal((await call('POST', `/${id}/queue-send`)).status, 409, 'not past the unknown one');
  assert.equal((await call('POST', `/${id}/queue-resend`, { id: 'q4' })).status, 404);
  assert.equal(await settleSending(cfg, id), true);
  assert.equal((await call('DELETE', `/${id}/queue?id=all`)).json.queued.length, 0);
});
