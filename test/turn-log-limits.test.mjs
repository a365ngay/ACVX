/* One very long turn: what it holds in memory stays under its limit, and nothing of the reply is lost. */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { followPage } from '../src/web/follower.mjs';
import { TURN_BYTES_MAX, createTurnLog } from '../src/web/turn-log.mjs';

import { makeSandbox } from './helpers.mjs';

const { root } = makeSandbox();
const N = 100_000;

/** A page: reads at once, or only when told to. */
function page({ reads = true } = {}) {
  const res = new EventEmitter();
  return Object.assign(res, {
    events: [], most: 0, held: [], ended: false,
    write(text) { res.most = Math.max(res.most, Buffer.byteLength(text)); if (!reads) { res.held.push(text); return false; } res.take(text); return true; },
    take(text) { for (const l of text.split('\n')) if (l) res.events.push(JSON.parse(l)); },
    read() { const t = res.held.splice(0).join(''); res.take(t); res.emit('drain'); return t.length; },
    end() { res.ended = true; }, destroy() { res.ended = true; },
  });
}
const textOf = (events) => events.filter((e) => e.type === 'text').map((e) => e.text).join('');
const inOrder = (events) => { let last = 0; for (const e of events) { const at = e.seq ?? e.upTo; if (at === undefined) continue; assert.ok(at > last || (e.upTo && at >= last), `${at} after ${last}`); last = at; } };

test('100,000 events, half of them text: bounded in memory, the reply whole for every page', () => {
  const file = join(root, 'a.ndjson');
  const turn = { log: createTurnLog([{ type: 'user', text: 'việc dài' }], undefined, { file }), draft: { no: 0, text: '' } };
  const fast = page(); const slow = page({ reads: false }); const asleep = page({ reads: false });
  const pages = [fast, slow, asleep].map((res) => followPage(res, turn));
  let whole = ''; let most = 0; let cut = null;
  const add = (ev) => { turn.log.add(ev); const s = turn.log.size; most = Math.max(most, s.events + s.head); };
  add({ type: 'approval', id: 'p1', tool: 'Bash', detail: 'npm test' });
  for (let i = 0; i < N; i += 1) {
    if (i % 2) { const text = `Đoạn ${i}: ${'chữ '.repeat(60)}`; whole += text; add({ type: 'text', text }); }
    else if (i % 4) add({ type: 'tool', id: `t${i}`, name: 'Read', detail: `src/${i}.js` });
    else if (i % 8) add({ type: 'tool-end', id: `t${i - 2}`, status: 'ok', output: 'x'.repeat(400) });
    else add({ type: 'todos', todos: [{ text: `bước ${i}`, status: 'in_progress' }] });
    if (i % 50 === 0) for (const p of pages) p.pump();
    if (i % 997 === 0) slow.read();
    if (i === 30_000) cut = fast.events.length; // a page that lost its connection here
  }
  assert.ok(most <= TURN_BYTES_MAX * 7 / 8, `${most} bytes`);
  assert.ok(turn.log.size.file > 5e6, 'the rest waits in the file');

  const opened = page();
  const late = followPage(opened, turn);
  const back = page();
  followPage(back, turn, { from: fast.events[cut - 1].seq });
  turn.log.add({ type: 'done' });
  for (const p of [...pages, late]) p.end();
  while (slow.read() + asleep.read()) { /* until they have it all */ }
  for (const [name, p] of Object.entries({ fast, slow, asleep, opened })) {
    inOrder(p.events);
    assert.ok(textOf(p.events) === whole, `${name}: the reply, whole and in order`);
    assert.equal(p.events.filter((e) => e.type === 'approval').length, 1, name);
    assert.ok(p.most <= 512 * 1024, `${name}: ${p.most} bytes at once`);
    assert.equal(p.events.at(-1).type, 'done');
    assert.ok(p.ended);
  }
  assert.equal(opened.events.slice(0, opened.events.findIndex((e) => e.type === 'trimmed')).filter((e) => e.type === 'todos').length, 0, 'older checklists of the part that was condensed are gone');
  inOrder(back.events);
  assert.ok(whole.endsWith(textOf(back.events)), 'only what came after');
  assert.equal(textOf(fast.events.slice(0, cut)) + textOf(back.events), whole);
  const steps = N / 4 + N / 8;
  assert.ok(opened.events.some((e) => e.type === 'trimmed' && e.count > 0 && e.count < steps));
  assert.ok(existsSync(file));
  turn.log.close();
  assert.ok(!existsSync(file));
});

test('a few very large events, and a file that cannot be written: less is shown, and said so', () => {
  const log = createTurnLog([], undefined, { maxBytes: 80_000, file: join(root, 'no', 'such', 'folder', 'x') });
  for (let i = 0; i < 300; i += 1) log.add({ type: 'text', text: 'y'.repeat(2000) });
  assert.ok(log.size.events + log.size.head <= 80_000);
  const all = log.replay();
  assert.ok(all.some((e) => e.type === 'trimmed' && e.count > 200));
  assert.equal(all.at(-1).seq, 300);
  inOrder(all);
  log.add({ type: 'text', text: 'z'.repeat(200_000) });
  assert.equal(log.replay().at(-1).text.length, 200_000, 'one larger than the limit is still shown');
});
