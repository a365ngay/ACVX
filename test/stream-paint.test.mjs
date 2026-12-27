import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';

import { draftText, followBottom, framePainter } from '../src/web/public/stream-paint.js';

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

/** A scroll box like the browser's: the position is limited by the content, and scroll events come later. */
function scrollBox() {
  let top = 0;
  let height = 100;
  let tall = 500;
  let moved = false;
  const on = {};
  const limit = () => Math.max(0, height - tall);
  const set = (v) => { const next = Math.min(Math.max(0, v), limit()); moved ||= next !== top; top = next; };
  const view = {
    get clientHeight() { return tall; },
    get scrollHeight() { return Math.max(tall, height); },
    get scrollTop() { return top; },
    set scrollTop(v) { set(v); },
    addEventListener(type, fn) { on[type] = fn; },
  };
  const near = (b) => b.scrollHeight - b.scrollTop - b.clientHeight < 120;
  const box = {
    view, card: null, follow: followBottom(view, near, () => box.card),
    size(h) { height = h; set(top); },
    box(h) { tall = h; set(top); },
    event() { if (moved) { moved = false; on.scroll(); } },
    wheel(v) { on.wheel(); set(v); },
    user(v) { set(v); this.event(); },
    atEnd: () => top === limit(),
  };
  return box;
}

test('the view stays at the end when a long reply replaces its draft', () => {
  for (const eventBetween of [true, false]) {
    const b = scrollBox();
    for (let h = 1000; h <= 9000; h += 1000) { b.size(h); b.follow.keep(); b.event(); }
    b.size(600); // draft gone
    b.follow.sync();
    if (eventBetween) b.event();
    b.size(12000); // final text, taller than the draft
    b.follow.keep();
    b.event();
    assert.ok(b.atEnd());
  }
});

test('a key pressed just before you send is not a scroll of what comes after: the browser moving the view does not end the following', () => {
  const b = scrollBox();
  b.size(3000); b.follow.keep(); b.event();
  b.wheel(3000 - 600); // Tab to a card's button, or the wheel, less than a second ago
  b.event();
  b.follow.toEnd(); // you sent a message
  b.size(3400); // the agent's card, higher than what still counts as the end
  b.user(2300); // WebKit goes by the height it knew
  assert.ok(b.follow.following());
  b.follow.keep();
  assert.ok(b.atEnd());
  b.wheel(1000); b.event(); // but a hand on it after that is the reader
  assert.equal(b.follow.following(), false);
});

test('a message taken out and put back, with more under it, is not the reader scrolling up', () => {
  // as seen in the real desktop window: 72 px up and 197 px more, before one scroll event
  const b = scrollBox();
  b.size(3781); b.follow.keep(); b.event();
  b.size(3709); // your message is drawn again
  b.size(3906);
  b.event();
  b.follow.keep();
  assert.ok(b.atEnd());
  // the same, with the reader's hand on the wheel: theirs
  b.wheel(2000); b.size(4100); b.event(); b.follow.keep();
  assert.equal(b.view.scrollTop, 2000);
});

test('an end taken back a few pixels with nobody touching it is gone to again, but never fought over', () => {
  // as seen in Safari: at 21207 of 21702, then 21188 with nothing new
  const b = scrollBox();
  b.size(5000); b.follow.keep(); b.event();
  // three times in the macOS window, the last one a second later
  for (let n = 1; n <= 8; n += 1) { b.user(4481); assert.ok(b.atEnd(), `time ${n}`); }
  b.user(4481);
  assert.equal(b.view.scrollTop, 4481, 'still there after eight times: somebody means it');
  // more than a line is not what WebKit takes: twice, then it is somebody
  b.size(5050); b.follow.keep(); b.event();
  b.user(4450); assert.ok(b.atEnd());
  b.user(4450); assert.ok(b.atEnd());
  b.user(4450); assert.equal(b.view.scrollTop, 4450);
  b.size(5100); b.follow.keep(); b.event();
  b.wheel(4590); b.event();
  assert.equal(b.view.scrollTop, 4590, 'a small turn of the wheel stays');
  assert.ok(b.follow.following(), 'that close to the end it still follows');
});

test('WebKit takes 18 px of the end away after every new piece: each time it is given back, however often', () => {
  const b = scrollBox();
  for (let n = 1; n <= 6; n += 1) {
    b.size(5000 + (n > 3 ? 0 : n)); // the last ones: another chat of the same height
    b.follow.toEnd(); b.event();
    const end = b.view.scrollTop;
    b.view.scrollTop = end - 18; b.event();
    assert.equal(b.view.scrollTop, end, `piece ${n}`);
  }
  // without anything new it gives up in the end: it never fights whoever is scrolling
  const end = b.view.scrollTop;
  for (let n = 2; n <= 8; n += 1) { b.view.scrollTop = end - 18; b.event(); assert.equal(b.view.scrollTop, end); }
  b.view.scrollTop = end - 18; b.event();
  assert.equal(b.view.scrollTop, end - 18);
});

test('a clock that ticks does not pull back who looks a little further up; a note that is added does', (t) => {
  let changed;
  globalThis.MutationObserver = class { constructor(fn) { changed = fn; } observe() {} };
  t.after(() => { delete globalThis.MutationObserver; });
  const b = scrollBox();
  b.size(5000); b.follow.keep(); b.event();
  b.wheel(4420); b.event(); // 80 px up, to a card
  changed(); nextFrame(); nextFrame();
  assert.equal(b.view.scrollTop, 4420);
  b.follow.toEnd(); b.event();
  b.size(5018); changed(); nextFrame();
  assert.ok(b.atEnd());
});

test('a card you are in stays in sight when more is written under it; once answered, the chat goes to its end', (t) => {
  let changed;
  globalThis.MutationObserver = class { constructor(fn) { changed = fn; } observe() {} };
  t.after(() => { delete globalThis.MutationObserver; });
  const b = scrollBox();
  b.size(5000); b.follow.toEnd(); b.event();
  b.card = 4700; // where the card begins; 300 px of it and what follows are in sight
  b.size(5100); b.follow.keep(); b.event();
  assert.ok(b.atEnd(), 'it still fits: as before');
  b.size(5600); b.follow.keep(); b.event();
  assert.equal(b.view.scrollTop, 4700);
  b.size(5900); changed(); nextFrame(); b.event();
  assert.equal(b.view.scrollTop, 4700);
  b.follow.resized();
  assert.equal(b.view.scrollTop, 4700);
  b.card = null;
  b.follow.keep();
  assert.ok(b.atEnd());
  b.card = 4700;
  b.follow.toEnd();
  assert.ok(b.atEnd(), 'the button that goes to the end does');
});

test('the browser moving the view a little as content comes does not hide that it came: the card stays', (t) => {
  let changed;
  globalThis.MutationObserver = class { constructor(fn) { changed = fn; } observe() {} };
  t.after(() => { delete globalThis.MutationObserver; });
  for (const jump of [true, false]) {
    // as in the real window at 200 %: 222 px more, the card 151 px higher, the view 3 px lower, its scroll event before the frame
    const b = scrollBox();
    b.size(5000); b.follow.toEnd(); b.event();
    const at = b.view.scrollTop;
    if (jump) b.follow.acts(); // Alt+A to the card, which was in sight: nothing scrolls
    b.card = at - 151;
    b.size(5222); b.user(at + 3);
    changed(); nextFrame(); nextFrame();
    assert.equal(b.view.scrollTop, at - 151, 'the card is in sight');
  }
  // a reader who moves a little, and by that changes what is laid out, is not pulled back by a clock
  const b = scrollBox();
  b.size(5000); b.follow.toEnd(); b.event();
  const up = b.view.scrollTop - 80;
  b.size(5010); b.wheel(up); b.event();
  changed(); nextFrame(); nextFrame();
  assert.equal(b.view.scrollTop, up);
});

test('a long message further up folds as something comes under the card you just went to: the card stays', (t) => {
  let changed;
  globalThis.MutationObserver = class { constructor(fn) { changed = fn; } observe() {} };
  t.after(() => { delete globalThis.MutationObserver; });
  // as in the real window at 200 %: 200 px more below, 262 px less above, and the browser takes the view 279 px back
  const at = (go) => {
    const b = scrollBox();
    b.size(5000); b.follow.toEnd(); b.event();
    const was = b.view.scrollTop;
    go(b);
    b.card = was - 440;
    b.size(4938); b.user(was - 279);
    changed(); nextFrame(); nextFrame();
    return b.view.scrollTop - was;
  };
  assert.equal(at((b) => b.follow.acts()), -440, 'Alt+A, then the browser: the card is in sight');
  assert.equal(at((b) => { b.follow.acts(); b.wheel(b.view.scrollTop); }), -279, 'a wheel after Alt+A: the reader stays where they went');
});

test('one block taller than the screen does not stop following', () => {
  const b = scrollBox();
  b.size(5000);
  b.follow.keep();
  b.size(9000);
  b.event(); // the event of the scroll above, seen only after the content grew
  b.follow.keep();
  assert.ok(b.atEnd());
});

test('a reader who scrolled up is left alone, and keeps their place when the draft is replaced', () => {
  const b = scrollBox();
  b.size(9000);
  b.follow.keep();
  b.event();
  b.user(3000);
  b.size(10000);
  b.follow.keep();
  assert.equal(b.view.scrollTop, 3000);
  b.size(600);
  b.follow.sync();
  b.event();
  b.follow.keep(); // nothing there yet
  b.size(12000);
  b.follow.keep();
  b.event();
  assert.equal(b.view.scrollTop, 3000);
  b.user(11500); // back to the end: follows again
  b.size(15000);
  b.follow.keep();
  assert.ok(b.atEnd());
});

test('Tab from outside the chat to something further up is the reader, also when the page then finds out its real height', (t) => {
  const keys = [];
  const real = globalThis.addEventListener;
  globalThis.addEventListener = (type, fn) => { if (type === 'keydown') keys.push(fn); };
  t.after(() => { globalThis.addEventListener = real; });
  for (const key of ['Tab', 'a']) {
    keys.length = 0;
    const b = scrollBox();
    b.size(20000); b.follow.keep(); b.event();
    for (const fn of keys) fn({ key });
    b.size(23000); // laid out for the first time up there: taller than was guessed
    b.user(0);
    assert.equal(b.view.scrollTop === 0, key === 'Tab', key);
    assert.equal(b.follow.following(), key !== 'Tab', key);
  }
});

test('a message box that grows takes room from the chat, not its end', () => {
  for (const together of [true, false]) {
    const b = scrollBox();
    b.size(9000);
    b.follow.keep();
    b.event();
    b.box(300); // three lines, a picture: 200 px less for the chat
    if (!together) { b.follow.resized(); b.event(); assert.ok(b.atEnd()); }
    b.size(8000); // older messages turn out to be lower than guessed
    b.event();
    b.follow.resized();
    b.size(9500);
    b.follow.keep();
    assert.ok(b.atEnd(), together ? 'both in one frame' : 'one after the other');
  }
  const b = scrollBox();
  b.size(9000);
  b.follow.keep();
  b.event();
  b.user(3000);
  b.box(300);
  b.follow.resized();
  assert.equal(b.view.scrollTop, 3000, 'who reads further up stays there');
});

test('opening another chat starts at its end and follows', () => {
  const b = scrollBox();
  b.size(9000);
  b.follow.keep();
  b.user(100);
  b.size(2000);
  b.follow.toEnd();
  b.event();
  b.size(4000);
  b.follow.keep();
  assert.ok(b.atEnd());
});
