/*
 * What shows on X11 that the agent is driving, as on Windows and macOS: a coloured frame round every screen, a line of
 * text at the top of the main one, the agent's own pointer with its name, a ring where it clicks. Windows the window
 * manager leaves alone and clicks go through. No timer hides it: it goes with "release" or when the host ends.
 * ACM_DESKTOP_OVERLAY=off: none.
 */
import { inflateRawSync } from 'node:zlib';

import { GLYPHS } from './x11-glyphs.mjs';
import { pack } from './x11.mjs';

// words (tools/x11-glyphs.ps1 makes the letters these need)
const PAUSED = '●  Bạn đang dùng máy: acm tạm dừng, làm tiếp khi bạn ngừng tay';
const LEAD = '●  ACVX đang điều khiển máy tính  ·  ';
const TAIL = '  ·  tạm thời đừng dùng chuột, bàn phím';
const THINKING = 'đang nghĩ bước tiếp theo';
export const DOING = {
  shot: 'đang xem màn hình', shotwin: 'đang xem cửa sổ', focus: 'đang chuyển cửa sổ', move: 'đang di chuột', click: 'đang bấm chuột',
  drag: 'đang kéo thả', scroll: 'đang cuộn', type: 'đang gõ phím', paste: 'đang gõ phím', keys: 'đang bấm phím',
};
// end of words
const ACCENT = [217, 119, 87], WAITING = [230, 180, 40], DARK = [30, 30, 30], WHITE = [255, 255, 255];
const THINKING_AFTER_MS = 1500, RING_MS = 650, FRAME = 5;

const letters = new Map();
function font(size) {
  if (!letters.has(size)) {
    const { height, chars, widths, data } = GLYPHS[size];
    const all = inflateRawSync(Buffer.from(data, 'base64'));
    const map = new Map();
    let at = 0;
    [...chars].forEach((c, i) => { map.set(c, { w: widths[i], a: all.subarray(at, at + widths[i] * height) }); at += widths[i] * height; });
    letters.set(size, { height, map });
  }
  return letters.get(size);
}
export const textWidth = (text, size) => [...text].reduce((n, c) => n + (font(size).map.get(c)?.w ?? 0), 0);

/** A picture to paint on: three bytes a pixel. */
class Canvas {
  constructor(w, h, colour) { this.w = w; this.h = h; this.px = Buffer.alloc(w * h * 3); this.rect(0, 0, w, h, colour); }
  rect(x, y, w, h, [r, g, b]) { for (let j = Math.max(0, y); j < Math.min(this.h, y + h); j += 1) for (let i = Math.max(0, x); i < Math.min(this.w, x + w); i += 1) { const o = (j * this.w + i) * 3; this.px[o] = r; this.px[o + 1] = g; this.px[o + 2] = b; } }
  spans(list, colour) { for (const [x, y, w, h] of list) this.rect(x, y, w, h, colour); }
  text(text, x, y, size, colour) {
    const { height, map } = font(size);
    for (const c of text) {
      const g = map.get(c);
      if (!g) continue;
      for (let j = 0; j < height; j += 1) for (let i = 0; i < g.w; i += 1) {
        const a = g.a[j * g.w + i] / 255, o = ((y + j) * this.w + x + i) * 3;
        if (a && x + i < this.w && y + j < this.h) for (let k = 0; k < 3; k += 1) this.px[o + k] = Math.round(this.px[o + k] * (1 - a) + colour[k] * a);
      }
      x += g.w;
    }
  }
}

/** Shapes as rows of rectangles [x, y, w, h], which is how the SHAPE extension takes them. */
export function pill(w, h, inset = 0) {
  const r = h / 2 - inset;
  return Array.from({ length: h - 2 * inset }, (_, i) => { const d = Math.abs(i + 0.5 - r); const cut = Math.round(r - Math.sqrt(Math.max(0, r * r - d * d))) + inset; return [cut, i + inset, w - 2 * cut, 1]; });
}
export function ring(size, r, thick) {
  const c = size / 2, out = [];
  for (let y = 0; y < size; y += 1) {
    const d = Math.abs(y + 0.5 - c);
    if (d >= r) continue;
    const far = Math.sqrt(r * r - d * d), near = d < r - thick ? Math.sqrt((r - thick) ** 2 - d * d) : 0;
    const a = Math.round(c - far), b = Math.round(c - near), e = Math.round(c + near), f = Math.round(c + far);
    if (near) { if (b > a) out.push([a, y, b - a, 1]); if (f > e) out.push([e, y, f - e, 1]); } else if (f > a) out.push([a, y, f - a, 1]);
  }
  return out;
}
export function polygon(points, h) {
  const out = [];
  for (let y = 0; y < h; y += 1) {
    const cuts = [];
    points.forEach(([x1, y1], i) => { const [x2, y2] = points[(i + 1) % points.length]; const m = y + 0.5; if ((y1 <= m) !== (y2 <= m)) cuts.push(x1 + ((m - y1) / (y2 - y1)) * (x2 - x1)); });
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i += 2) { const a = Math.floor(cuts[i]), b = Math.ceil(cuts[i + 1]); if (b > a) out.push([a, y, b - a, 1]); }
  }
  return out;
}
const ARROW = [[0, 0], [0, 18], [4, 14], [7, 21], [10, 20], [7, 13], [13, 13]];
const RING = 92;

export class Overlay {
  own = new Set(); // its windows
  settle = 60; // how long until what lay under it is drawn again
  shown = false;
  says = '';
  #frames = []; #monitors = ''; #pill = null; #pointer = null; #ring = null; #ringSince = 0; #doing = ''; #last = 0; #paused = false; #timer = null; #growing = null; #scale = 1; #main = null;

  /** `monitors()`: [{ left, top, width, height, primary }]. */
  static async start(x, monitors, env = process.env) {
    const o = new Overlay();
    if (String(env.ACM_DESKTOP_OVERLAY ?? '').toLowerCase() === 'off') return o;
    [o.shape] = [await x.extension('SHAPE')];
    if (!o.shape) return o;
    o.x = x;
    o.monitors = monitors;
    o.atoms = Object.fromEntries(await Promise.all(['WM_CLASS', '_NET_WM_WINDOW_TYPE', '_NET_WM_WINDOW_TYPE_NOTIFICATION', '_NET_WM_WINDOW_OPACITY'].map(async (n) => [n, await x.atom(n)])));
    o.gc = x.id();
    x.tell(55, 0, pack('III', o.gc, x.root, 0));
    const dpi = Number(/^Xft\.dpi:\s*([\d.]+)/m.exec(await x.words(x.root, 'RESOURCE_MANAGER'))?.[1] ?? 96);
    o.#scale = dpi >= 144 ? 2 : 1;
    return o;
  }

  #window(w, h, colour) {
    const { x } = this, id = x.id();
    // background, border and "leave me alone" to the window manager; the depth and the rest are the root window's
    x.tell(1, 0, pack('IIhhHHHHIIIII', id, x.root, 0, 0, w, h, 0, 1, 0, 0x2 | 0x8 | 0x200, x.pixel(...colour), 0, 1));
    x.setProperty(id, this.atoms.WM_CLASS, 31, 8, Buffer.from('acm-desktop\0acm-desktop\0'));
    x.setProperty(id, this.atoms._NET_WM_WINDOW_TYPE, 4, 32, pack('I', this.atoms._NET_WM_WINDOW_TYPE_NOTIFICATION));
    this.#cut(id, 2, []); // no part of it takes a click
    this.own.add(id);
    return { id, w, h };
  }
  /** kind 0: what is seen of the window, 2: what takes clicks. */
  #cut(id, kind, rects) { this.x.tell(this.shape.op, 1, pack('BBBxIhh', 0, kind, 0, id, 0, 0), ...rects.map((r) => pack('hhHH', ...r))); }
  #move(win, left, top) { this.x.tell(12, 0, pack('IHxxii', win.id, 3, Math.round(left), Math.round(top))); }
  #show(win) { this.x.tell(12, 0, pack('IHxxI', win.id, 0x40, 0)); this.x.tell(8, 0, pack('I', win.id)); }
  #hide(win) { this.x.tell(10, 0, pack('I', win.id)); }
  #drop(win) { this.x.tell(4, 0, pack('I', win.id)); this.own.delete(win.id); }
  #colour(win, colour) { this.x.tell(2, 0, pack('III', win.id, 0x2, this.x.pixel(...colour))); this.#clear(win); }
  #clear(win) { this.x.tell(61, 0, pack('IhhHH', win.id, 0, 0, 0, 0)); }

  /** The picture becomes the window's background: the server itself repaints it from then on. */
  #paint(win, canvas) {
    const { x } = this, { bits, pad } = x.formats.get(x.depth), line = (Math.ceil((canvas.w * bits) / pad) * pad) / 8;
    const data = Buffer.alloc(line * canvas.h), seen = new Map();
    for (let i = 0; i < canvas.w * canvas.h; i += 1) {
      const key = canvas.px.readUIntLE(i * 3, 3);
      if (!seen.has(key)) seen.set(key, x.pixel(canvas.px[i * 3], canvas.px[i * 3 + 1], canvas.px[i * 3 + 2]));
      data.writeUIntLE(seen.get(key), Math.floor(i / canvas.w) * line + (i % canvas.w) * (bits / 8), bits / 8);
    }
    const map = x.id();
    x.tell(53, x.depth, pack('IIHH', map, x.root, canvas.w, canvas.h));
    const rows = Math.max(1, Math.floor((x.room - 64) / line));
    for (let y = 0; y < canvas.h; y += rows) {
      const n = Math.min(rows, canvas.h - y);
      x.tell(72, 2, pack('IIHHhhBBxx', map, this.gc, canvas.w, n, 0, y, 0, x.depth), data.subarray(y * line, (y + n) * line));
    }
    x.tell(2, 0, pack('III', win.id, 0x1, map));
    x.tell(54, 0, pack('I', map));
    this.#clear(win);
  }

  /** What the host is doing now. Shows the overlay if it is not there. */
  async activity(doing) {
    if (!this.x) return;
    this.#doing = doing;
    this.#last = Date.now();
    const all = await this.monitors();
    const now = JSON.stringify(all);
    if (now !== this.#monitors) {
      this.#frames.forEach((w) => this.#drop(w));
      const t = FRAME * this.#scale;
      this.#frames = all.flatMap((m) => [[m.left, m.top, m.width, t], [m.left, m.top + m.height - t, m.width, t], [m.left, m.top + t, t, m.height - 2 * t], [m.left + m.width - t, m.top + t, t, m.height - 2 * t]]
        .map(([left, top, w, h]) => { const win = this.#window(w, h, this.#paused ? WAITING : ACCENT); this.#move(win, left, top); return win; }));
      this.#monitors = now;
      this.#main = all.find((m) => m.primary) ?? all[0];
      this.says = '';
    }
    this.shown = true;
    this.#say();
    for (const w of [...this.#frames, this.#pill]) this.#show(w);
    this.#timer ??= setInterval(() => { if (this.#paused) this.#last = Date.now(); this.#say(); }, 250);
  }

  #say() {
    const text = this.#paused ? PAUSED : `${LEAD}${Date.now() - this.#last > THINKING_AFTER_MS || !this.#doing ? THINKING : this.#doing}${TAIL}`;
    if (text === this.says || !this.shown) return;
    this.says = text;
    const s = this.#scale, size = 13 * s, h = 30 * s, w = textWidth(text, size) + 36 * s, colour = this.#paused ? WAITING : ACCENT;
    const c = new Canvas(w, h, colour);
    c.spans(pill(w, h, 2 * s), DARK);
    c.text(text, 18 * s, Math.round((h - font(size).height) / 2), size, WHITE);
    this.#pill ??= this.#window(w, h, colour);
    const m = this.#main;
    this.x.tell(12, 0, pack('IHxxiiII', this.#pill.id, 15, Math.round(m.left + (m.width - w) / 2), m.top + 40 * s, w, h));
    this.#cut(this.#pill.id, 0, pill(w, h));
    this.#paint(this.#pill, c);
  }

  paused(on) {
    if (!this.x) return;
    this.#paused = on;
    this.#frames.forEach((w) => this.#colour(w, on ? WAITING : ACCENT));
    this.#last = Date.now();
    this.#say();
  }

  /** The agent's pointer: its tip at this point. */
  pointer(left, top) {
    if (!this.x) return;
    this.#last = Date.now();
    const s = this.#scale;
    if (!this.#pointer) {
      const w = 72 * s, h = 48 * s, at = (k, d) => ARROW.map(([a, b]) => [(a * 1.6 + d) * k, (b * 1.6 + d) * k]);
      const arrow = polygon(at(s, 1), h), edge = arrow.map(([a, y, n]) => [Math.max(0, a - s), y, n + 2 * s, 1]), tag = [22 * s, 28 * s, 46 * s, 18 * s];
      this.#pointer = this.#window(w, h, WHITE);
      const c = new Canvas(w, h, WHITE);
      c.spans(arrow, ACCENT);
      c.rect(tag[0] + s, tag[1] + s, tag[2] - 2 * s, tag[3] - 2 * s, ACCENT);
      c.text('ACVX', tag[0] + Math.round((tag[2] - textWidth('ACVX', 13 * s)) / 2), tag[1] + Math.round((tag[3] - font(13 * s).height) / 2), 13 * s, WHITE);
      this.#cut(this.#pointer.id, 0, [...edge, tag]);
      this.#paint(this.#pointer, c);
      this.#pointer.up = false;
    }
    this.#move(this.#pointer, left - s, top - s);
    if (this.shown && !this.#pointer.up) { this.#show(this.#pointer); this.#pointer.up = true; }
  }

  ring(left, top) {
    if (!this.x) return;
    const s = this.#scale, size = RING * s;
    this.#ring ??= this.#window(size, size, ACCENT);
    this.#ringSince = Date.now();
    const grow = () => {
      const t = (Date.now() - this.#ringSince) / RING_MS;
      if (t > 1 || !this.shown) { clearInterval(this.#growing); this.#growing = null; this.#hide(this.#ring); return; }
      this.#cut(this.#ring.id, 0, ring(size, (8 + t * 34) * s, (t < 0.5 ? 4 : 2) * s));
    };
    this.#move(this.#ring, left - size / 2, top - size / 2);
    grow();
    this.#show(this.#ring);
    this.#growing ??= setInterval(grow, 33);
  }

  #all() { return [...this.#frames, this.#pill, this.#pointer, this.#ring].filter(Boolean); }
  /** Out of the way for a picture of the screen; true when it was there. */
  async aside() {
    if (!this.shown) return false;
    this.#all().forEach((w) => this.#hide(w));
    await this.x.sync();
    await new Promise((r) => setTimeout(r, this.settle));
    return true;
  }
  back() {
    if (!this.shown) return;
    for (const w of [...this.#frames, this.#pill, ...(this.#pointer?.up ? [this.#pointer] : []), ...(this.#growing ? [this.#ring] : [])]) this.#show(w);
  }
  hide() {
    this.shown = false;
    this.#paused = false;
    clearInterval(this.#timer);
    this.#timer = null;
    if (this.x) this.#all().forEach((w) => this.#hide(w));
    if (this.#pointer) this.#pointer.up = false;
    this.#frames.forEach((w) => this.#colour(w, ACCENT));
    this.says = '';
  }
}
