// A turn's task list and background-tasks card are made once per turn and updated in place,
// also while another chat is open and the turn's blocks are kept off the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/web/public/app.js', import.meta.url), 'utf8');
const branch = (from, to) => {
  const a = source.indexOf(from); const b = source.indexOf(to, a);
  assert.ok(a > 0 && b > a, `found ${from}`);
  return source.slice(a + from.length, b);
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
