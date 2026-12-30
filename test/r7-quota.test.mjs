/* Review 7, F75: a quota is shown as a number only when the provider told one; and a request waits a day at most, whatever happens in it. */
import test from 'node:test';
import assert from 'node:assert/strict';

import { parseAgyUsage } from '../src/agy.mjs';
import { blockingWindow, claudeWindows, fetchCodexQuota, maxUsed } from '../src/quota.mjs';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** As much of a page as the account cards need. */
class El {
  constructor(tag) { this.tag = tag; this.kids = []; this.style = {}; this.dataset = {}; this.attrs = {}; this.className = ''; this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false }; }
  get firstChild() { return this.kids[0] ?? null; }
  append(...x) { for (const k of x.flat(9)) if (k !== null && k !== undefined && k !== false) this.kids.push(k); }
  replaceChildren(...x) { this.kids = []; this.append(...x); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = v; }
  addEventListener() {} removeEventListener() {} querySelector() { return null; } contains() { return false; }
  querySelectorAll() { return []; } remove() {} focus() {}
  get text() { return this.kids.map((k) => (k instanceof El ? k.text : String(k?.text ?? k))).join(''); }
  all(cls) { return [...(String(this.className || this.class || '').split(' ').includes(cls) ? [this] : []), ...this.kids.flatMap((k) => (k instanceof El ? k.all(cls) : []))]; }
}
const LANG = /key = '([^']+)'/.exec(readFileSync(new URL('../src/web/public/i18n.js', import.meta.url), 'utf8'))[1];
const box = new El('div');
const mem = { getItem: (k) => (k === LANG ? 'vi' : null), setItem() {}, removeItem() {} };
const doc = new El('document');
Object.assign(doc, { createElement: (t) => new El(t), createElementNS: (_, t) => new El(t), createTextNode: (t) => String(t), createDocumentFragment: () => new El('f'), documentElement: new El('html'), body: new El('body'), activeElement: null,
  querySelector: (s) => (s === '#accounts' ? box : s === 'meta[name="acm-token"]' ? { content: 't' } : null), getElementById: () => null });
Object.assign(globalThis, { document: doc, window: globalThis, localStorage: mem, sessionStorage: mem, Node: El, HTMLElement: El, location: { href: 'http://x/', search: '', hash: '', pathname: '/' }, matchMedia: () => ({ matches: false, addEventListener() {} }) });
globalThis.addEventListener ??= () => {};
const { app, S } = await import('../src/web/public/ui.js');
const { renderAccounts } = await import('../src/web/public/accounts.js');
const { leftLevel, scarcest } = await import('../src/web/public/quota-view.js');

/** What the card of an account shows for one window. */
function card(usedPercent, q = {}, w = {}) {
  app.renderAgentBtn = () => {};
  S.ov = { providers: {}, profiles: [{ name: 'a', provider: 'claude', enabled: true, loggedIn: true, effective: {}, quota: { fetchedAt: Date.now(), windows: [{ name: '5h', usedPercent, ...w }], ...q } }] };
  renderAccounts();
  const [bar] = box.all('gauge-bar'); const [val] = box.all('gauge-val');
  return { width: bar.firstChild.style.width, bar: String(bar.className || bar.class).replace('gauge-bar', '').trim(), says: val.text };
}

test('the card of an account: no number where none was told, zero only for a true zero', () => {
  for (const bad of [null, undefined, '', ' ', NaN, Infinity, -1, 100.1, 250, '40', true, [], {}]) {
    assert.deepEqual(card(bad), { width: '0%', bar: 'unknown', says: 'chưa rõ' }, `${typeof bad} ${String(bad)}`);
    assert.equal(scarcest({ fetchedAt: Date.now(), windows: [{ usedPercent: bad }] }), null);
  }
  // since 2.3.5: what is left, not what is used; full only when nothing is used, nothing only when all is
  assert.deepEqual(card(0), { width: '100%', bar: '', says: 'còn 100%' });
  assert.equal(card(0.1).says, 'còn 99%');
  assert.equal(card(40).says, 'còn 60%');
  assert.equal(card(40).width, '60%');
  assert.equal(card(99.9).says, 'còn <1%');
  assert.deepEqual(card(100), { width: '0%', bar: '', says: 'còn 0%' });
});

test('little left stands out, in the card and in the list of agents alike', () => {
  assert.deepEqual([100, 31, 30, 11, 10, 0].map(leftLevel), ['', '', 'mid', 'mid', 'high', 'high']);
});

test('numbers of an earlier time say so: the last question failed, nobody asked for long, or that window is over', () => {
  assert.equal(card(40, { stale: true }).bar, 'old');
  assert.equal(card(40, { fetchedAt: Date.now() - 31 * 60_000 }).bar, 'old');
  assert.equal(card(40, { fetchedAt: null }).bar, 'old');
  assert.equal(card(40, {}, { resetsAt: Date.now() - 1000 }).bar, 'old');
  assert.equal(card(40, {}, { resetsAt: Date.now() + 3_600_000 }).bar, '');
  assert.deepEqual(scarcest({ fetchedAt: Date.now(), windows: [{ usedPercent: null }, { usedPercent: 12 }, { usedPercent: 55 }] }), { left: 45, old: false });
});

test('what the providers send: nothing that is not a number becomes one, and which account is chosen goes by the same numbers', async () => {
  const claude = (percent) => claudeWindows({ limits: [{ kind: 'session', percent }] })[0].usedPercent;
  for (const bad of [null, undefined, '', ' ', 'x', NaN, -5, true, []]) {
    assert.equal(claude(bad), null); assert.equal(claudeWindows({ five_hour: { utilization: bad } })[0].usedPercent, null);
  }
  assert.deepEqual([0, 0.1, 99.9, 100, '42'].map(claude), [0, 0.1, 99.9, 100, 42]);
  assert.equal(claudeWindows({ limits: [{ kind: 'session', percent_precise: '', percent: 7 }] })[0].usedPercent, 7);
  const home = mkdtempSync(join(tmpdir(), 'r7q-'));
  writeFileSync(join(home, 'auth.json'), JSON.stringify({ tokens: { access_token: 'fake' } }));
  const codex = async (used_percent) => (await fetchCodexQuota(home, async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ rate_limit: { primary_window: { used_percent, limit_window_seconds: 18000 } } }) }))).windows[0].usedPercent;
  for (const bad of [null, undefined, '', true, [], -1]) assert.equal(await codex(bad), null);
  for (const good of [0, 0.1, 99.9, 100, 101]) assert.equal(await codex(good), good);
  assert.deepEqual(parseAgyUsage({ command: { data: { groups: [{ buckets: [{ remaining_fraction: null }, { remaining_fraction: '' }, { remaining_fraction: 1 }] }] } } }).windows.map((w) => w.usedPercent), [0]);
  const q = { windows: [{ usedPercent: null }, { usedPercent: 91 }, { usedPercent: 40 }] };
  assert.equal(maxUsed(q), 91); assert.equal(blockingWindow(q, 90).usedPercent, 91); assert.equal(blockingWindow({ windows: [{ usedPercent: null }] }, 0), null);
});
