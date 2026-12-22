/*
 * What Android's uiautomator sees on the screen, as short lines an agent can read and act on: one numbered
 * line for each thing you can use, with the texts inside it. A row of a list is one line, not one for every
 * box and label it is made of. Nothing here talks to a device.
 */
const LINES_MAX = 150;
const LABEL_MAX = 160;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s = '') => s.replace(/&(?:#(\d+)|(\w+));/g, (all, code, name) => (code ? String.fromCodePoint(Number(code)) : ENTITIES[name] ?? all)).replace(/\s+/g, ' ').trim();

/**
 * uiautomator's XML -> { app, turned, items, scrolls }. An item: { n?, label, kind, box, area, … }; only what can be
 * used has a number `n`, the rest is text to read. `area`: the box of the list it is in. Sizes are the device's.
 */
export function readScreen(xml) {
  const root = /<hierarchy[^>]*\brotation="(\d)"/.exec(xml);
  if (!root) throw new Error('not a uiautomator dump');
  const items = [];
  const scrolls = [];
  const stack = [];
  let app = null;
  let screen = 0; // its size, from the first box
  for (const m of xml.slice(root.index).matchAll(/<node ([^>]*?)(\/?)>|<\/node>/g)) {
    if (m[1] === undefined) { stack.pop(); continue; }
    const a = Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map((x) => [x[1], x[2]]));
    const on = (k) => a[k] === 'true';
    const b = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/.exec(a.bounds ?? '')?.slice(1).map(Number) ?? [0, 0, 0, 0];
    const box = { x: b[0], y: b[1], w: b[2] - b[0], h: b[3] - b[1] };
    const size = Math.max(0, box.w) * Math.max(0, box.h);
    app ??= a.package || null;
    screen ||= size;
    let { owner = null, area = null } = stack.at(-1) ?? {};
    if (size > 0) {
      const label = plain(a.text) || plain(a['content-desc']);
      const type = (a.class ?? '').split('.').pop();
      const edit = /EditText|AutoComplete/.test(type);
      // the whole page may take taps too: its texts are the page's, not one button's
      const page = !edit && size > screen / 3 && !m[2];
      if (on('scrollable')) { area = box; scrolls.push(box); }
      if (!page && (on('clickable') || on('long-clickable') || edit || (on('checkable') && !owner))) {
        owner = {
          label, kind: edit ? 'input' : null, type, id: (a['resource-id'] ?? '').split('/').pop(), box, area,
          ...(on('checkable') ? { on: on('checked') } : {}), ...(on('focused') ? { focused: true } : {}),
          ...(on('selected') ? { selected: true } : {}), ...(on('password') ? { password: true } : {}), ...(a.enabled === 'false' ? { disabled: true } : {}),
        };
        items.push(owner);
      } else if (owner) { // part of what it is in: a row's title, its switch
        if (label && !owner.label.includes(label)) owner.label += `${owner.label && ' · '}${label}`;
        if (on('checkable')) owner.on = on('checked');
      } else if (label) items.push({ label, kind: 'text', box, area });
    }
    if (!m[2]) stack.push({ owner, area });
  }
  let n = 0;
  for (const it of items) if (it.kind !== 'text') it.n = ++n;
  return { app, turned: Number(root[1]) % 2 === 1, items, scrolls };
}

const cut = (s, max) => (s.length > max ? `${s.slice(0, max)}…` : s);
export const middle = ({ box }) => ({ x: Math.round(box.x + box.w / 2), y: Math.round(box.y + box.h / 2) });

/** One line of it: `[4] "Wi-Fi · Off" off`. Without a text: what it is and where, to find it in a picture. */
export function lineOf(it, at = middle(it)) {
  const words = [it.n ? `[${it.n}]` : '-', it.label ? JSON.stringify(cut(it.label, LABEL_MAX)) : `${it.type}${it.id ? ` #${it.id}` : ''} @${at.x},${at.y}`];
  if (it.kind === 'input') words.push(it.password ? 'password' : 'input');
  if (it.on !== undefined) words.push(it.on ? 'on' : 'off');
  for (const k of ['focused', 'selected', 'disabled', 'covered']) if (it[k]) words.push(k === 'covered' ? 'under the keyboard' : k);
  return words.join(' ');
}

/** The screen for the agent. `scale`: from the device's pixels to those of the picture it gets. */
export function describe({ app, items, scrolls, keyboard }, scale = 1) {
  const at = (it) => { const p = middle(it); return { x: Math.round(p.x * scale), y: Math.round(p.y * scale) }; };
  const shown = items.slice(0, LINES_MAX);
  return [
    `App: ${app ?? '?'}${scrolls.length ? ', scrolls' : ''}${keyboard ? ', keyboard open' : ''}`,
    ...shown.map((it) => lineOf(it, at(it))),
    ...(items.length > shown.length ? [`(${items.length - shown.length} more not listed: scroll, or take a screenshot)`] : []),
    ...(items.length ? [] : ['(nothing readable here: take a screenshot)']),
  ].join('\n');
}

/** The items a text names: the same words, else what contains them. What can be used comes before plain text. */
export function named(items, label) {
  const want = plain(label).toLowerCase();
  if (!want) return [];
  for (const fits of [(s) => s === want || s.split(' · ').includes(want), (s) => s.includes(want)]) {
    const hits = items.filter((it) => fits(it.label.toLowerCase()));
    if (hits.length) return hits.some((it) => it.n) ? hits.filter((it) => it.n) : hits;
  }
  return [];
}
