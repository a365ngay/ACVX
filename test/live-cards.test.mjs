// A turn's task list and background-tasks card are made once per turn and updated in place,
// also while another chat is open and the turn's blocks are kept off the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/web/public/app.js', import.meta.url), 'utf8');
const steps = readFileSync(new URL('../src/web/public/steps.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const branch = (from, to, text = source) => {
  const a = text.indexOf(from); const b = text.indexOf(to, a);
  assert.ok(a > 0 && b > a, `found ${from}`);
  return text.slice(a + from.length, b);
};

// a card that is not on the page, as when its chat is not the open one
const card = (made, kind) => (items) => { const c = { kind, items, parentNode: null, isConnected: false, update(x) { c.items = x; } }; made.push(c); return c; };
const liveBlock = () => ({ insertBefore(el) { el.parentNode = this; }, append(el) { el.parentNode = this; } });

test('the task list stays one card while its chat is not on screen', () => {
  const made = [];
  const run = new Function('s', `with (s) { ${branch("} else if (ev.type === 'todos') {", "} else if (ev.type === 'background'")} }`);
  const live = liveBlock();
  const s = { live, act: { el: {} }, todoEl: null, todoCard: card(made, 'todos'), ensureLive() {}, setActivity() {}, currentProfile: null, ev: null };
  for (const k of [0, 1, 3]) { s.ev = { todos: [{ text: 'a', status: k ? 'completed' : 'in_progress' }], title: 't' }; run(s); }
  assert.equal(made.length, 1);
  assert.equal(made[0].items[0].status, 'completed');
  assert.equal(made[0].parentNode, live);
});

test('the background-tasks card stays one card while its chat is not on screen', () => {
  const made = [];
  const run = new Function('s', `with (s) { ${branch("} else if (ev.type === 'background' && Array.isArray(ev.tasks)) {", "} else if (ev.type === 'checkpoint')")} }`);
  const s = { liveBody: liveBlock(), bgEl: null, seg: null, backgroundCard: card(made, 'bg'), ensureLive() {}, setActivity() {}, tf: () => '', tr: (x) => x, currentProfile: null, ev: null };
  for (const n of [2, 1, 0]) { s.ev = { tasks: Array.from({ length: n }, (_, i) => ({ id: i })) }; run(s); }
  assert.equal(made.length, 1);
  assert.deepEqual(made[0].items, []);
});

// A turn over with steps the agent never ticked: whether they were done is not known, so the card
// does not show any of them as still running and says the list was not updated.
test('a checklist the agent left open at the end shows its open steps as unknown', () => {
  const make = new Function('h', 'tr', 'tf', 'icon', 'openSteps', `${branch('function todoCard(', '\n}\n', steps)}\n}; return todoCard;`.replace(/^/, 'function todoCard('));
  const h = (tag, attrs, ...kids) => ({ tag, attrs: attrs ?? {}, kids: kids.flat().filter((k) => k != null) });
  const el = { replaceChildren(...k) { this.kids = k; } };
  const hh = (tag, attrs, ...kids) => (attrs?.role === 'group' ? Object.assign(el, { tag, attrs }) : h(tag, attrs, ...kids));
  const tf = (s, ...v) => s.map((x, i) => x + (v[i] ?? '')).join('');
  const todoCard = make(hh, (x) => x, tf, () => null, (l) => l.some((t) => t.status !== 'completed'));
  const text = (n) => (typeof n === 'string' ? n : n?.textContent ?? (n?.kids ? n.kids.map(text).join('') : ''));
  const rows = () => el.kids.find((k) => k.tag === 'ul').kids;
  const list = [{ text: 'a', status: 'completed' }, { text: 'b', status: 'in_progress' }, { text: 'c', status: 'pending' }];

  todoCard(list, 't');
  assert.deepEqual(rows().map((r) => r.attrs.class), ['todo completed', 'todo in_progress', 'todo pending']);
  assert.doesNotMatch(text(el.kids[0]), /chưa cập nhật/);

  // the agent works on without touching the list: the card says so, until the list moves
  for (let i = 0; i < 4; i++) el.step();
  assert.match(text(el.kids[0]), /1\/3$/);
  el.step(); el.step();
  assert.match(text(el.kids[0]), /1\/3 · đã chạy thêm 6 thao tác$/);
  el.update(list.map((t) => ({ ...t })));
  assert.match(text(el.kids[0]), /1\/3$/);

  el.end();
  assert.deepEqual(rows().map((r) => r.attrs.class), ['todo completed', 'todo unknown', 'todo unknown']);
  assert.match(text(el.kids[0]), /1\/3 · chưa cập nhật/);
  assert.match(text(rows()[1]), /^chưa rõ: b$/);
  assert.ok(el.kids.some((k) => k.attrs?.class === 'todos-note hint'));

  // a list the agent finished needs no note and keeps its ticks
  todoCard(list.map((t) => ({ ...t, status: 'completed' })), 't', true);
  assert.deepEqual(rows().map((r) => r.attrs.class), ['todo completed', 'todo completed', 'todo completed']);
  assert.doesNotMatch(text(el.kids[0]), /chưa cập nhật/);
});

test('the phone shows a finished turn\'s unticked steps as unknown too', () => {
  const view = readFileSync(new URL('../remote/public/view.js', import.meta.url), 'utf8');
  assert.match(view, /list\.ended && t\.status !== 'completed' \? 'unknown'/);
  assert.match(view, /tr\('chưa cập nhật'\)/);
  const css = readFileSync(new URL('../remote/public/mobile.css', import.meta.url), 'utf8');
  assert.match(css, /\.todo\.unknown::before/);
});
