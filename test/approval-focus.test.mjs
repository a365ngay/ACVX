/* Keyboard path through permission cards: the focus never lands on "allow", and never leaves what you were doing. */
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { approvalKeys } from '../src/web/public/approval-focus.js';

let doc, input, cards, keys, jump, following, blocked;
const el = (extra = {}) => ({ focus() { doc.activeElement = this; }, closest: () => null, ...extra });
const newCard = () => {
  const card = el({ isConnected: true, waiting: true, scrolled: 0, querySelectorAll: () => [], scrollIntoView() { card.scrolled += 1; }, classList: { contains: () => card.waiting } });
  card.closest = () => (card.waiting ? card : null);
  cards.push(card);
  return card;
};
beforeEach(() => {
  blocked = null;
  following = true;
  cards = [];
  doc = { body: {}, querySelector: () => blocked };
  input = el({ value: '' });
  doc.activeElement = input;
  jump = { on: false, classList: { toggle: (_, v) => { jump.on = v; } } };
  keys = approvalKeys({ doc, input, box: { querySelectorAll: () => cards.filter((c) => c.waiting) }, following: () => following, jump });
});
const answer = (card, mine = true) => { card.waiting = false; if (mine) doc.activeElement = doc.body; keys.settled(mine); };

test('a card that appears takes the focus itself when you were doing nothing', () => {
  const card = newCard();
  keys.shown(card);
  assert.equal(doc.activeElement, card);
  assert.equal(card.scrolled, 0, 'the view follows on its own');
  assert.ok(jump.on);
});

test('it leaves you alone while you type, read above, use a menu or are somewhere else', () => {
  const other = el();
  for (const busy of [() => { input.value = 'hi'; }, () => { input.value = ''; following = false; }, () => { following = true; blocked = {}; }, () => { blocked = null; doc.activeElement = other; }]) {
    busy();
    const before = doc.activeElement;
    keys.shown(newCard());
    assert.equal(doc.activeElement, before);
    assert.ok(jump.on, 'the pill above the composer says so');
  }
});

test('only a card you went to yourself is held in sight, until you answer or leave it', () => {
  const [a, b] = [newCard(), newCard()];
  keys.shown(a);
  assert.equal(doc.activeElement, a);
  assert.equal(keys.here(), null, 'the focus was put there: the chat goes on to its end');
  keys.next();
  assert.equal(keys.here(), b);
  input.focus();
  assert.equal(keys.here(), null);
  keys.next();
  assert.equal(keys.here(), a);
  answer(a);
  assert.equal(keys.here(), b, 'answered: the next one');
  answer(b);
  assert.equal(keys.here(), null);
});

test('the shortcut goes to the first card that waits, then round', () => {
  const [a, b] = [newCard(), newCard()];
  input.value = 'hi';
  for (const card of [a, b, a]) { assert.equal(keys.next(), true); assert.equal(doc.activeElement, card); }
  a.waiting = b.waiting = false;
  assert.equal(keys.next(), false);
});

test('after your answer: the next card, then the composer; not when you went on elsewhere', () => {
  const [a, b, c] = [newCard(), newCard(), newCard()];
  answer(a);
  assert.equal(doc.activeElement, b);
  answer(b, false); // answered on the phone, or out of time
  assert.equal(doc.activeElement, b);
  input.focus();
  c.waiting = false;
  keys.settled(true);
  assert.equal(doc.activeElement, input);
  doc.activeElement = doc.body;
  keys.settled(true);
  assert.equal(doc.activeElement, input);
  assert.equal(jump.on, false);
});

test('a letter typed on a card goes to the message box; keys that do something there stay', () => {
  const card = newCard();
  const button = el();
  const press = (e) => { keys.shown(card); doc.activeElement = card; keys.onKey({ target: card, currentTarget: card, preventDefault() { assert.fail('the letter would be lost'); }, stopPropagation() {}, ...e }); return doc.activeElement; };
  assert.equal(press({ key: 'd' }), input);
  for (const e of [{ key: ' ' }, { key: 'Enter' }, { key: 'Tab' }, { key: 'c', ctrlKey: true }, { key: 'a', altKey: true }, { key: 'v', metaKey: true }, { key: 'd', target: button }]) assert.equal(press(e), card, JSON.stringify(e.key));
  assert.ok(card.waiting);
});

test('Escape only leaves the card', () => {
  const card = newCard();
  keys.next();
  const did = [];
  keys.onKey({ key: 'Escape', preventDefault: () => did.push('default'), stopPropagation: () => did.push('stop') });
  assert.deepEqual(did, ['default', 'stop']);
  assert.equal(doc.activeElement, input);
  assert.ok(card.waiting);
});
