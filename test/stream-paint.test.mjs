import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';

import { draftText, framePainter } from '../src/web/public/stream-paint.js';

let frames;
beforeEach(() => {
  frames = new Map();
  let id = 0;
  globalThis.requestAnimationFrame = (fn) => { frames.set(++id, fn); return id; };
  globalThis.cancelAnimationFrame = (n) => frames.delete(n);
});
const nextFrame = () => { const run = [...frames.values()]; frames.clear(); run.forEach((fn) => fn()); };

/** A text node and a cleaner that count how often they are used. */
function setup() {
  const seen = { cleans: 0, writes: 0, scrolls: 0, data: '' };
  const node = { get data() { return seen.data; }, set data(v) { seen.writes += 1; seen.data = v; } };
  const painter = framePainter(() => { seen.scrolls += 1; });
  const draft = draftText(painter, node, (raw) => { seen.cleans += 1; return raw.replace(/<hidden>.*/s, ''); });
  return { seen, painter, draft };
}

test('however many chunks arrive in a frame, the draft is cleaned and painted once', () => {
  const { seen, draft } = setup();
  for (let f = 1; f <= 3; f += 1) {
    for (let i = 0; i < 500; i += 1) draft.add('x');
    assert.equal(frames.size, 1);
    nextFrame();
    assert.deepEqual([seen.cleans, seen.writes, seen.scrolls, seen.data.length], [f, f, f, f * 500]);
  }
  assert.equal(frames.size, 0, 'nothing is scheduled while nothing arrives');
});

test('a block acm hides stays hidden when it spans chunks and frames', () => {
  const { seen, draft } = setup();
  draft.add('Xong.<hid');
  draft.add('den>{"a":');
  nextFrame();
  assert.equal(seen.data, 'Xong.');
  draft.add('1}');
  nextFrame();
  assert.deepEqual([seen.data, seen.writes], ['Xong.', 1], 'unchanged text is not written again');
});

test('a dropped draft is not painted; flush paints the rest at once, and only once', () => {
  const { seen, painter, draft } = setup();
  const reply = { painted: 0, paint() { this.painted += 1; } };
  draft.add('nháp');
  painter.mark(reply);
  draft.drop();
  painter.flush();
  assert.deepEqual([seen.cleans, reply.painted, frames.size], [0, 1, 0]);
  nextFrame();
  assert.equal(reply.painted, 1);
});

test('the chat hands preview chunks to the draft instead of handling each one', () => {
  const app = readFileSync(new URL('../src/web/public/app.js', import.meta.url), 'utf8');
  const start = app.indexOf("if (ev.type === 'preview') {");
  const branch = app.slice(start, app.indexOf("if (ev.type === 'preview-end')", start));
  assert.match(branch, /draft\.text\.add\(ev\.text\)/);
  assert.doesNotMatch(branch, /draft\.raw/);
});
