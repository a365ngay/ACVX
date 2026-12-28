// A choice on a question card can be taken back by clicking it again, on the computer and on the phone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
class El {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.on = {}; this.value = ''; this.classList = { add() {}, toggle() {} }; }
  append(...k) { this.children.push(...k.flat().filter((x) => x instanceof El)); }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(k, f) { this.on[k] = f; }
  all() { return this.children.flatMap((c) => [c, ...c.all()]); }
  querySelectorAll() { return this.all(); }
  querySelector() { const e = this.all().find((x) => x.attrs.class === 'ask-label'); return e && { textContent: e.text }; }
  click() { if (!this.disabled) (this.on.click ?? this.onclick)(); }
}
const h = (tag, attrs, ...kids) => { const e = new El(tag); e.attrs = { ...attrs }; e.disabled = attrs?.disabled; e.text = kids.find((k) => typeof k === 'string'); e.append(...kids); return e; };
const el = (tag, props, ...kids) => { const e = Object.assign(new El(tag), props); e.append(...kids); return e; };
const tf = (s, ...v) => String.raw({ raw: s }, ...v);

function desktop(questions) {
  const src = read('src/web/public/ask.js'); const sent = []; const input = {};
  const make = new Function('h', 'tr', 'tf', 'icon', 'S', '$', 'app', `${src.slice(src.indexOf('export function askCard(')).replace('export ', '')}; return askCard;`);
  const card = make(h, (x) => x, tf, () => null, {}, () => input, { send: () => sent.push(input.value) })(questions);
  const all = card.all();
  return { sent, options: all.filter((x) => x.attrs.class === 'ask-opt'), other: all.find((x) => x.tag === 'input'), submit: all.find((x) => x.attrs.class?.startsWith('btn')), type(t) { this.other.value = t; this.other.on.input(); } };
}
function phone(questions) {
  const src = read('remote/public/view.js'); const sent = []; const a = src.indexOf('  function askCard(');
  const make = new Function('el', 'tr', 'send', `${src.slice(a, src.indexOf('\n  }\n', a) + 4)}; return askCard;`);
  const all = make(el, (x) => x, (t) => sent.push(t))(questions, true).all();
  return { sent, options: all.filter((x) => x.className === 'ask-opt'), other: all.find((x) => x.tag === 'input'), submit: all.find((x) => x.className === 'primary'), type(t) { this.other.value = t; this.other.oninput(); } };
}
const q = (header, multi = false) => ({ question: `${header}?`, header, multi, options: [{ label: 'A' }, { label: 'B' }] });
const pressed = (c) => c.options.map((o) => o.attrs['aria-pressed']);

for (const [name, open] of [['computer', desktop], ['phone', phone]]) {
  test(`${name}: a second click takes a single choice back`, () => {
    const c = open([q('One'), q('Two')]);
    c.options[0].click(); c.options[2].click();
    assert.equal(c.submit.disabled, false);
    c.options[0].click();
    assert.deepEqual(pressed(c), ['false', 'false', 'true', 'false']);
    assert.equal(c.submit.disabled, true, 'nothing chosen for the first question');
    c.type('both'); c.submit.click();
    assert.deepEqual(c.sent, ['One: both\nTwo: A']);
  });
  test(`${name}: one question with your own words: taking the choice back sends nothing`, () => {
    const c = open([q('One')]);
    c.type('both'); c.options[0].click(); c.type(''); c.options[0].click();
    assert.deepEqual(pressed(c), ['false', 'false']);
    assert.deepEqual(c.sent, []);
    c.options[1].click();
    assert.deepEqual(c.sent, ['B'], 'a choice alone still answers at once');
  });
  test(`${name}: several choices still switch one by one`, () => {
    const c = open([q('One', true)]);
    c.options[0].click(); c.options[1].click(); c.options[0].click();
    assert.deepEqual(pressed(c), ['false', 'true']);
  });
}
