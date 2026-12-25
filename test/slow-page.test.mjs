import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { initAcm } from '../src/profiles.mjs';
import { followPage, holdsBack } from '../src/web/follower.mjs';
import { createAcmServer } from '../src/web/server.mjs';
import { createTurnLog } from '../src/web/turn-log.mjs';

import { makeSandbox, silent } from './helpers.mjs';

const cwd = mkdtempSync(join(makeSandbox().root, 'project-'));
initAcm({ log: silent });

/** A response whose page reads only when told to. */
function fakePage() {
  const res = new EventEmitter();
  return Object.assign(res, {
    sent: '', waiting: 0, most: 0, ended: false, destroyed: false, busy: true,
    write(text) {
      res.sent += text;
      res.waiting += text.length;
      res.most = Math.max(res.most, res.waiting);
      return !res.busy;
    },
    read() { res.waiting = 0; res.emit('drain'); },
    end() { res.ended = true; res.emit('close'); },
    destroy() { res.destroyed = true; res.emit('close'); },
    events: () => res.sent.split('\n').filter(Boolean).map((l) => JSON.parse(l)),
  });
}
const newTurn = (max) => ({ log: createTurnLog([{ type: 'user', text: 'x' }], max), draft: { no: 0, text: '' } });

test('a page that reads slowly gets everything in order, and little waits for it at any time', () => {
  const turn = newTurn(1000);
  const res = fakePage();
  const page = followPage(res, turn);
  for (let i = 0; i < 900; i += 1) { turn.log.add({ type: 'tool', detail: 'x'.repeat(2000), i }); page.pump(); }
  page.end();
  assert.ok(!res.ended, 'still reading');
  for (let i = 0; i < 1000 && !res.ended; i += 1) res.read();
  assert.ok(res.ended);
  assert.deepEqual(res.events().map((e) => e.seq), Array.from({ length: 901 }, (_, i) => i + 1));
  assert.ok(res.most < 70_000, `${res.most} characters waited`);
});

test('WebKit gets a nudge after the last event, so a card that waits for you is not kept back', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const turn = newTurn(1000);
  const [res, other, slow] = [fakePage(), fakePage(), fakePage()];
  res.busy = other.busy = false;
  const page = followPage(res, turn, { nudge: true });
  followPage(other, turn);
  followPage(slow, turn, { nudge: true });
  turn.log.add({ type: 'approval', id: 'a' }); page.pump();
  const said = res.sent.length;
  t.mock.timers.tick(30);
  assert.equal(res.sent.slice(said), ' ');
  for (let i = 0; i < 200; i += 1) t.mock.timers.tick(100);
  const nudged = res.sent.length - said;
  assert.ok(nudged >= 6 && nudged < 12, `${nudged}: again while the turn is silent, for a page that was busy drawing`);
  turn.log.add({ type: 'text', text: 'xong' }); page.pump();
  assert.deepEqual(res.events().map((e) => e.seq), [1, 2, 3], 'what is sent is still one JSON value a line');
  assert.ok(!/ $/.test(other.sent + slow.sent), 'nobody else, and not a page that has yet to read');
  page.end();
  const all = res.sent;
  for (let i = 0; i < 200; i += 1) t.mock.timers.tick(100);
  assert.equal(res.sent, all);
});

test('only WebKit itself is nudged', () => {
  const like = (end) => `Mozilla/5.0 (X) AppleWebKit/605.1.15 (KHTML, like Gecko)${end}`;
  assert.deepEqual(['', ' Version/27.2 Safari/605.1.15', ' CriOS/150.0 Mobile/15E148 Safari/604.1', ' Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0'].map((x) => holdsBack(like(x))), [true, true, true, false]);
  assert.equal(holdsBack(undefined), false);
});

test('text typed while the page was busy arrives in one piece; a finished draft is not sent late', () => {
  const turn = newTurn();
  const res = fakePage();
  const page = followPage(res, turn); // the first write fills the connection
  for (const c of 'đang gõ') { turn.draft.text += c; page.pump(); }
  assert.equal(res.events().length, 1);
  res.read();
  assert.deepEqual(res.events().slice(1), [{ type: 'preview', text: 'đang gõ' }]);
  turn.draft.text += ' tiếp';
  page.pump();
  turn.draft = { no: 1, text: '' };
  turn.log.add({ type: 'text', text: 'đang gõ tiếp' });
  turn.draft.text = 'câu hai';
  page.pump();
  res.read();
  assert.deepEqual(res.events().slice(2), [{ type: 'preview-end' }, { type: 'text', text: 'đang gõ tiếp', seq: 2 }, { type: 'preview', text: 'câu hai' }]);
});

test('a page that fell behind the log gets the condensed part and is told once', () => {
  const turn = newTurn(100);
  const res = fakePage();
  const page = followPage(res, turn);
  for (let i = 0; i < 5000; i += 1) { turn.log.add(i % 100 ? { type: 'tool', i } : { type: 'text', text: `t${i}` }); page.pump(); }
  page.end();
  while (!res.ended) res.read();
  const got = res.events();
  assert.equal(got.filter((e) => e.type === 'text').length, 50);
  assert.equal(got.filter((e) => e.type === 'trimmed').length, 1);
  const seqs = got.filter((e) => e.seq).map((e) => e.seq);
  assert.ok(seqs.every((s, i) => !i || s > seqs[i - 1]));
});

test('when the turn is over, a page that never reads is let go', async () => {
  const res = fakePage();
  const page = followPage(res, newTurn(), { stalledMs: 20 });
  page.end();
  assert.ok(!res.destroyed);
  for (let i = 0; i < 100 && !res.destroyed; i += 1) await new Promise((ok) => setTimeout(ok, 10));
  assert.ok(res.destroyed && !res.ended);
});

/* ---- over a real connection ---- */

const EVENTS = 30_000;
let ready;
const started = new Promise((ok) => { ready = ok; });
let go;
let got = 0; // events the ordinary page has read
const runTurn = async ({ onEvent }) => {
  await new Promise((ok) => { go = ok; ready(); });
  const pad = 'x'.repeat(1000);
  for (let i = 1; i <= EVENTS; i += 1) {
    onEvent({ type: 'tool', name: 'Read', detail: pad, i });
    // the ordinary page keeps up, on a slow computer too: one that falls behind gets the condensed part (above)
    if (i % 200 === 0) do await new Promise((ok) => setTimeout(ok, 1)); while (i - got > 2000);
  }
  return { ok: true, text: 'xong', vendorSessionId: 's', cost: 0 };
};
const { server, token } = createAcmServer({ runTurn, token: 'test-token', spawnLogin: () => {}, ensure: async (_, b) => b });
before(() => new Promise((ok) => server.listen(0, '127.0.0.1', ok)));
after(() => { server.closeAllConnections(); server.close(); });

test('a page that does not read holds neither the agent nor 30 MB of output, and catches up later', { timeout: 60_000 }, async () => {
  const { port } = server.address();
  const call = (path, body) => fetch(`http://127.0.0.1:${port}${path}`, { method: body ? 'POST' : 'GET', headers: { 'x-acm-token': token, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const chat = await (await call('/api/chats', { cwd })).json();
  const good = call(`/api/chats/${chat.id}/send`, { text: 'việc dài' }).then(async (r) => {
    let all = '';
    const part = new TextDecoder();
    for await (const d of r.body) { const s = part.decode(d, { stream: true }); all += s; got += s.split('\n').length - 1; }
    return all + part.decode();
  });
  await started;

  let held;
  server.once('connection', (socket) => { held = socket; });
  const page = connect(port, '127.0.0.1');
  page.pause();
  page.write(`GET /api/chats/${chat.id}/stream HTTP/1.1\r\nhost: 127.0.0.1:${port}\r\nx-acm-token: ${token}\r\nconnection: close\r\n\r\n`);
  while (!held?.bytesWritten) await new Promise((ok) => setTimeout(ok, 5));

  let most = 0;
  const watch = setInterval(() => { most = Math.max(most, held.writableLength); }, 5);
  go();
  const lines = (await good).trim().split('\n');
  clearInterval(watch);
  assert.equal(JSON.parse(lines.at(-1)).type, 'done', 'the other page has the whole turn');
  assert.equal(lines.filter((l) => l.includes('"type":"tool"')).length, EVENTS);
  assert.ok(most < 2_000_000, `${most} bytes waited for the page that does not read`);

  let text = '';
  page.setEncoding('utf8');
  page.on('data', (d) => { text += d; });
  const seen = []; // should the end be missing: who closed, when, and with how much on its way
  const from = Date.now();
  const say = (what) => seen.push(`${Date.now() - from} ms ${what}, written ${held.bytesWritten}, waiting ${held.writableLength}, read ${page.bytesRead}`);
  say(`resumed${held.destroyed ? ', server side closed already' : ''}`);
  held.on('finish', () => say('server side finished'));
  held.on('error', (e) => say(`server side ${e.code}`));
  held.on('close', () => say('server side closed'));
  page.on('end', () => say('page got the end'));
  page.resume();
  await new Promise((ok) => page.once('close', ok));
  const at = [...text.matchAll(/"i":(\d+)/g)].map((m) => Number(m[1]));
  assert.ok(at.every((n, i) => !i || n > at[i - 1]), 'in order');
  assert.equal(at.at(-1), EVENTS, `the last one is ${at.at(-1)}; done: ${text.includes('"type":"done"')}, trimmed: ${text.includes('"type":"trimmed"')}, last chunk: ${text.endsWith('0\r\n\r\n')}\n${seen.join('\n')}\n…${text.slice(-60)}`);
  assert.ok(text.includes('"type":"trimmed"') && text.includes('"type":"done"'));
});
