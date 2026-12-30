import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { initAcm } from '../src/profiles.mjs';
import { followTurn } from '../src/web/public/stream-read.js';
import { createAcmServer } from '../src/web/server.mjs';
import { createTurnLog } from '../src/web/turn-log.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const cwd = mkdtempSync(join(makeSandbox().root, 'project-')); // empty: each turn snapshots its folder
initAcm({ log: silent });

const EVENTS = 50_000;
const make = (i) => (i % 100 === 0 ? { type: 'text', text: `đoạn ${i}` }
  : i % 250 === 1 ? { type: 'todos', todos: [{ text: `bước ${i}`, status: 'in_progress' }] }
    : { type: 'tool', name: 'Read', detail: `f${i}` });
let shakyAt = 0; // how far the page with the bad connection got
let nearEnd;
const reached = new Promise((ok) => { nearEnd = ok; });
let go;
const runTurn = async ({ prompt, onEvent, onPreview }) => {
  if (prompt.includes('SHORT-TURN')) { onEvent({ type: 'text', text: 'một' }); await new Promise((ok) => { go = ok; }); return { ok: true, text: 'một', vendorSessionId: 's', cost: 0 }; }
  for (let i = 1; i <= EVENTS; i += 1) {
    if (i % 100 === 0) onPreview(`đo`);
    onEvent(make(i));
    // a page that falls further behind than the log reaches gets it condensed: not what is tested here
    if (i % 500 === 0) do await new Promise((ok) => setTimeout(ok, 2)); while (i - shakyAt > 5000);
  }
  nearEnd();
  await new Promise((ok) => { go = ok; });
  return { ok: true, text: 'xong', vendorSessionId: 's', cost: 0 };
};
const { server, token } = createAcmServer({ runTurn, token: 'test-token', spawnLogin: () => {}, ensure: async (_, b) => b });
let base;
before(async () => { await new Promise((ok) => server.listen(0, '127.0.0.1', ok)); base = `http://127.0.0.1:${server.address().port}`; });
after(() => { go?.(); server.closeAllConnections(); server.close(); });
const call = (path, { body, signal } = {}) => fetch(base + path, {
  method: body ? 'POST' : 'GET', signal, headers: { 'x-acm-token': token, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
});
const newChat = async () => (await call('/api/chats', { body: { cwd } })).json();

/** A connection that breaks after `bytes`, usually in the middle of a line. */
async function breaking(path, options, bytes) {
  const abort = new AbortController();
  const res = await call(path, { ...options, signal: abort.signal });
  const reader = res.body.getReader();
  let left = bytes;
  return {
    ok: res.ok, headers: res.headers, json: () => res.json(),
    body: { getReader: () => ({
      async read() {
        if (left <= 0) { abort.abort(); throw new Error('cut'); }
        const r = await reader.read();
        if (r.done) return r;
        const value = r.value.subarray(0, left);
        left -= value.length;
        return { done: false, value };
      },
    }) },
  };
}

test('50,000 events over a connection that keeps breaking: nothing twice, nothing missing, same end', { timeout: 60_000 }, async () => {
  const chat = await newChat();
  const steady = [];
  const a = followTurn({ first: await call(`/api/chats/${chat.id}/send`, { body: { text: 'rất dài' } }), reopen: () => assert.fail('never dropped'), handle: (ev) => steady.push(ev) });

  const shaky = [];
  let drops = 0;
  let draft = '';
  const size = () => 1 + ((drops * 7919) % 60_000); // from a few lines to many
  const b = followTurn({
    first: await breaking(`/api/chats/${chat.id}/stream`, {}, 50),
    reopen: (turn, from) => breaking(`/api/chats/${chat.id}/stream?turn=${turn}&from=${from}`, {}, drops < 60 ? size() + 400 : Infinity),
    lost: () => { drops += 1; }, resumed: () => { draft = ''; }, wait: () => {},
    handle: (ev) => { shakyAt = ev.seq ?? shakyAt; if (ev.type === 'preview') draft += ev.text; else { if (ev.type === 'preview-end') draft = ''; shaky.push(ev); } },
  });
  await reached;
  const late = [];
  const c = followTurn({ first: await call(`/api/chats/${chat.id}/stream`), reopen: () => assert.fail('never dropped'), handle: (ev) => late.push(ev) });
  go();
  await Promise.all([a, b, c]);

  // on a busy computer the turn waits for its undo point long enough to say so: for how long is told as it is when a page reads it
  const numbered = (list) => list.filter((e) => e.seq).map((e) => (e.step ? { ...e, elapsedMs: 0 } : e));
  assert.ok(drops >= 60, `${drops} drops`);
  assert.deepEqual(numbered(steady).map((e) => e.seq), numbered(steady).map((_, i) => i + 1));
  assert.deepEqual(numbered(shaky), numbered(steady));
  assert.equal(draft, '');

  // a page opened at the end: condensed, in order, with the whole reply, and it says what is missing
  const seqs = numbered(late).map((e) => e.seq);
  assert.ok(seqs.every((s, i) => !i || s > seqs[i - 1]));
  assert.ok(seqs.length < 22_000, `${seqs.length} events`);
  const texts = (list) => list.filter((e) => e.type === 'text').map((e) => e.text);
  assert.deepEqual(texts(late), texts(steady));
  assert.deepEqual(late.filter((e) => e.type === 'todos').at(-1), steady.filter((e) => e.type === 'todos').at(-1));
  const tools = (list) => list.filter((e) => e.type === 'tool').length;
  assert.equal(late.find((e) => e.type === 'trimmed').count, tools(steady) - tools(late));
  assert.equal(late.at(-1).type, 'done');
});

test('a turn that ended while the page was away is not mixed up with the next one', { timeout: 20_000 }, async () => {
  const chat = await newChat();
  const got = [];
  let cut;
  const first = await breaking(`/api/chats/${chat.id}/send`, { body: { text: 'SHORT-TURN' } }, Infinity);
  const real = first.body.getReader();
  first.body.getReader = () => ({ read: () => (got.some((e) => e.type === 'text') ? Promise.reject(new Error('cut')) : real.read()) });
  await followTurn({
    first, wait: () => {}, handle: (ev) => got.push(ev),
    lost: () => { cut = go; },
    reopen: async (turn, from) => {
      cut(); // the turn ends, then another one starts
      for (let i = 0; i < 200 && (await (await call(`/api/chats/${chat.id}`)).json()).chat.running; i += 1) await new Promise((ok) => setTimeout(ok, 10));
      const next = await call(`/api/chats/${chat.id}/send`, { body: { text: 'SHORT-TURN 2' } });
      const res = await call(`/api/chats/${chat.id}/stream?turn=${turn}&from=${from}`);
      for (let i = 0; i < 500 && go === cut; i += 1) await new Promise((ok) => setTimeout(ok, 10));
      go();
      await next.text();
      return res;
    },
  });
  assert.equal(got.at(-1).type, 'idle', 'the page then shows the saved chat');
  assert.equal(got.filter((e) => e.type === 'text').length, 1);
});

test('gives up with the cause when ACVX stays away, at once when it refuses, and never on a page error', async () => {
  const response = (lines, fail) => ({ ok: true, headers: new Headers({ 'x-acm-turn': 't' }), body: { getReader: () => ({ async read() {
    if (lines.length) return { done: false, value: new TextEncoder().encode(`${JSON.stringify(lines.shift())}\n`) };
    if (fail) throw new Error('mất mạng');
    return { done: true };
  } }) } });
  const waits = [];
  const wait = (ms) => { waits.push(ms); };
  await assert.rejects(followTurn({ first: response([{ seq: 1 }], true), reopen: () => { throw new Error('không tới được'); }, handle() {}, wait }), /không tới được/);
  assert.equal(waits.length, 6);
  assert.ok(waits.every((ms, i) => !i || ms > waits[i - 1]));
  await assert.rejects(followTurn({ first: response([], true), reopen: () => ({ ok: false, status: 401, json: async () => ({ error: 'Sai token' }) }), handle() {}, wait }), /Sai token/);
  await assert.rejects(followTurn({ first: response([{ seq: 1 }]), reopen: () => assert.fail('no retry'), handle() { throw new Error('lỗi vẽ'); }, wait }), /lỗi vẽ/);
});

test('wherever a page left off, what it has plus the replay is the same turn', () => {
  const log = createTurnLog([], 40);
  const all = [];
  const add = (ev) => all.push(log.add(ev));
  for (let i = 1; i <= 400; i += 1) {
    add(i % 9 === 0 ? { type: 'text', text: `t${i}` } : i % 13 === 0 ? { type: 'todos', todos: [i] } : i % 50 === 0 ? { type: 'approval', id: i } : i % 50 === 5 ? { type: 'approval-done', id: i - 5 } : { type: 'tool', n: i });
  }
  const view = (list) => ({
    texts: list.filter((e) => e.type === 'text').map((e) => e.text),
    todos: list.filter((e) => e.type === 'todos').at(-1),
    open: list.filter((e) => e.type === 'approval' && !list.some((d) => d.type === 'approval-done' && d.id === e.id)).map((e) => e.id),
  });
  for (let from = 0; from <= all.length; from += 1) {
    const rest = log.replay(from);
    const list = [...all.slice(0, from), ...rest];
    const seqs = list.filter((e) => e.seq).map((e) => e.seq);
    assert.ok(seqs.every((s, i) => !i || s > seqs[i - 1]), `order from ${from}`);
    assert.deepEqual(view(list), view(all), `from ${from}`);
    const missing = all.length - seqs.length;
    const superseded = all.slice(from).filter((e) => e.type === 'todos' && !seqs.includes(e.seq)).length;
    assert.equal(rest.some((e) => e.type === 'trimmed'), missing > superseded, `says so from ${from}`);
  }
});
