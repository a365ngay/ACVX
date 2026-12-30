/* As much of a page as the account cards need. Import this before anything of src/web/public. */
import { readFileSync } from 'node:fs';

export class El {
  constructor(tag) { this.tag = tag; this.kids = []; this.style = {}; this.dataset = {}; this.attrs = {}; this.className = ''; this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false }; }
  get firstChild() { return this.kids[0] ?? null; }
  append(...x) { for (const k of x) this.kids.push(k instanceof El ? k : String(k)); } // as a browser does: null is written out as "null"
  replaceChildren(...x) { this.kids = []; this.append(...x); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = v; }
  addEventListener() {} removeEventListener() {} querySelector() { return null; } contains() { return false; }
  querySelectorAll() { return []; } remove() {} focus() {}
  get text() { return this.kids.map((k) => (k instanceof El ? k.text : String(k?.text ?? k))).join(''); }
  all(cls) { return [...(String(this.className || this.class || '').split(' ').includes(cls) ? [this] : []), ...this.kids.flatMap((k) => (k instanceof El ? k.all(cls) : []))]; }
}
const LANG = /key = '([^']+)'/.exec(readFileSync(new URL('../src/web/public/i18n.js', import.meta.url), 'utf8'))[1];
export const box = new El('div'); // #accounts
const mem = { getItem: (k) => (k === LANG ? 'vi' : null), setItem() {}, removeItem() {} };
const doc = new El('document');
Object.assign(doc, { createElement: (t) => new El(t), createElementNS: (_, t) => new El(t), createTextNode: (t) => String(t), createDocumentFragment: () => new El('f'), documentElement: new El('html'), body: new El('body'), activeElement: null,
  querySelector: (s) => (s === '#accounts' ? box : s === 'meta[name="acm-token"]' ? { content: 't' } : null), getElementById: () => null });
Object.assign(globalThis, { document: doc, window: globalThis, localStorage: mem, sessionStorage: mem, Node: El, HTMLElement: El, location: { href: 'http://x/', search: '', hash: '', pathname: '/' }, matchMedia: () => ({ matches: false, addEventListener() {} }) });
globalThis.addEventListener ??= () => {};
