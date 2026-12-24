/*
 * The mouse and the keyboard on X11, and telling your hands from the agent's: every movement and key the server sees is
 * reported with the device it came from (XInput 2). What the agent sends is counted off; the rest is you, also when you
 * sit at another computer and a remote desktop program (VNC) sends your hands the same way the agent does.
 */
import { pack } from './x11.mjs';

export const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const some = (n) => Math.floor(Math.random() * n);
const pad4 = (n) => (n + 3) & ~3;
// XInput 2: raw key press, release, button press, release, motion; then touch
const KEY_DOWN = 13, KEY_UP = 14, DOWN = 15, UP = 16, MOTION = 17;
const WATCHED = [KEY_DOWN, KEY_UP, DOWN, UP, MOTION, 22, 23, 24].reduce((m, e) => m | (1 << e), 0);
// the same for XTEST
const XTEST = { [KEY_DOWN]: 2, [KEY_UP]: 3, [DOWN]: 4, [UP]: 5, [MOTION]: 6 };

const SYM = {
  enter: 0xff0d, return: 0xff0d, tab: 0xff09, space: 0x20, backspace: 0xff08, esc: 0xff1b, escape: 0xff1b, delete: 0xffff, del: 0xffff,
  insert: 0xff63, ins: 0xff63, home: 0xff50, left: 0xff51, up: 0xff52, right: 0xff53, down: 0xff54, pageup: 0xff55, pgup: 0xff55,
  pagedown: 0xff56, pgdn: 0xff56, end: 0xff57, capslock: 0xffe5, printscreen: 0xff61, prtsc: 0xff61, menu: 0xff67, apps: 0xff67,
};
const MOD = { ctrl: 'ctrl', control: 'ctrl', shift: 'shift', alt: 'alt', option: 'alt', win: 'super', windows: 'super', meta: 'super', cmd: 'super', super: 'super' };
const MOD_SYM = { ctrl: 0xffe3, shift: 0xffe1, alt: 0xffe9, super: 0xffeb };

/** One key of a shortcut, as desktop-mcp.mjs sends it to the host. */
export function x11KeyOf(name) {
  const k = name.toLowerCase();
  if (Object.hasOwn(MOD, k)) return { mod: MOD[k] };
  if (Object.hasOwn(SYM, k)) return { sym: SYM[k] };
  const f = /^f([1-9]|1\d|2[0-4])$/.exec(k);
  if (f) return { sym: 0xffbd + Number(f[1]) };
  if (k === 'plus') return { char: '+' };
  if (k === 'minus') return { char: '-' };
  if (/^[\x21-\x7e]$/.test(k)) return { char: k };
  throw new Error(`Không biết phím "${name}"`);
}
/** What X calls a character. */
export function symOf(char) {
  if (char === '\n') return SYM.enter;
  if (char === '\t') return SYM.tab;
  const c = char.codePointAt(0);
  return (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) ? c : 0x1000000 + c;
}

/** The keyboard as it is set now. `at(key, column)`: columns 0, 1 the first layout without and with Shift, 2, 3 the second. */
export class Layout {
  constructor(first, last, per, at) { Object.assign(this, { first, last, per, at }); }
  static async read(x) {
    const r = await x.ask(101, 0, pack('BBxx', x.minKey, x.maxKey - x.minKey + 1));
    return new Layout(x.minKey, x.maxKey, r[1], (key, column) => r.readUInt32LE(32 + ((key - x.minKey) * r[1] + column) * 4));
  }
  /** The key that gives this, and whether with Shift; in the layout in use first. null: no key does. */
  find(sym, group = 0, others = true) {
    for (const g of others ? [group, 0, 1] : [group]) {
      for (const shift of [0, 1]) {
        if (g * 2 + shift >= this.per) continue;
        for (let key = this.first; key <= this.last; key += 1) if (this.at(key, g * 2 + shift) === sym) return { key, shift: !!shift };
      }
    }
    return null;
  }
  /** Keys that give nothing: a character no key has is put on one of them for a moment. */
  spare() {
    const out = [];
    for (let key = this.last; key >= this.first; key -= 1) {
      let free = true;
      for (let c = 0; c < this.per && free; c += 1) free = !this.at(key, c);
      if (free) out.push(key);
    }
    return out;
  }
}

export class Input {
  stopped = false; // nothing more is pressed or moved, only let go
  #sent = []; #own = new Set(); #mouse = 0; #keys = 0; #watching = false;

  static async start(x, overlay) {
    const i = new Input();
    Object.assign(i, { x, overlay });
    if (!await x.extension('XTEST')) throw new Error('Máy chủ X này không có XTEST: không điều khiển được chuột, bàn phím');
    i.xi = await x.extension('XInputExtension');
    if (i.xi) {
      const v = await x.ask(i.xi.op, 47, pack('HH', 2, 2));
      i.#watching = v.readUInt16LE(8) === 2 && v.readUInt16LE(10) >= 1; // 2.1: which device it came from
      const r = await x.ask(i.xi.op, 48, pack('Hxx', 0));
      let at = 32;
      for (let n = r.readUInt16LE(8); n > 0; n -= 1) {
        const name = r.subarray(at + 12, at + 12 + r.readUInt16LE(at + 8)).toString();
        if (/XTEST/.test(name)) i.#own.add(r.readUInt16LE(at));
        const classes = r.readUInt16LE(at + 6);
        at += 12 + pad4(r.readUInt16LE(at + 8));
        for (let c = 0; c < classes; c += 1) at += r.readUInt16LE(at + 2) * 4;
      }
      if (i.#watching) x.tell(i.xi.op, 46, pack('IHxxHHI', x.root, 1, 1, 1, WATCHED));
    }
    return i;
  }

  /** A raw event of the server. */
  event(m) {
    const type = m.readUInt16LE(8);
    if (this.#own.has(m.readUInt16LE(20))) {
      const mine = `${type} ${m.readUInt32LE(16)}`;
      const i = this.#sent.indexOf(mine);
      if (i >= 0) { this.#sent.splice(0, i + 1); return; }
    }
    if (type === KEY_DOWN || type === KEY_UP) this.#keys = Date.now(); else this.#mouse = Date.now();
  }
  #fake(type, detail, x = 0, y = 0) {
    if (this.stopped && type !== KEY_UP && type !== UP) throw new Error('STOPPED');
    if (this.#watching) this.#sent.push(`${type} ${detail}`);
    this.x.fake(XTEST[type], detail, x, y);
  }
  /** The server has done all of it, and told of it: what is still open was never told. */
  async settled() { await this.x.sync(); this.#sent = []; }

  /** Milliseconds since you did something with the mouse; with either. */
  mouseIdle() { return Date.now() - this.#mouse; }
  idle() { return Date.now() - Math.max(this.#mouse, this.#keys); }
  async state() { const p = await this.x.pointer(); return { idle: Math.min(1e9, this.idle() / 1000), mouse: Math.min(1e9, this.mouseIdle() / 1000), watching: this.#watching, x: p.x, y: p.y }; }

  /* ---------- the mouse: it moves like a hand, on a curve, faster in the middle ---------- */

  place(x, y) { this.#fake(MOTION, 0, x, y); }

  async glide(x, y) {
    const from = await this.x.pointer();
    const [dx, dy] = [x - from.x, y - from.y], far = Math.hypot(dx, dy), start = Date.now();
    if (far >= 2) {
      const ms = Math.min(800, 220 + far * 0.4), bend = (Math.random() * 2 - 1) * Math.min(110, far * 0.15);
      const cx = from.x + dx / 2 - (dy / far) * bend, cy = from.y + dy / 2 + (dx / far) * bend;
      for (;;) {
        const t = Math.min(1, (Date.now() - start) / ms), e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2, u = 1 - e;
        if (this.#mouse >= start) throw new Error('USER_MOUSE');
        const px = Math.round(u * u * from.x + 2 * u * e * cx + e * e * x), py = Math.round(u * u * from.y + 2 * u * e * cy + e * e * y);
        this.place(px, py);
        this.overlay.pointer(px, py);
        if (t >= 1) break;
        await nap(8);
      }
    }
    this.place(x, y);
    this.overlay.pointer(x, y);
    await nap(50 + some(70)); // settle, as a hand does before clicking
    if (this.#mouse >= start) throw new Error('USER_MOUSE');
  }

  /** The button that is "left" may be the right one on a mouse set for the left hand. */
  async #button(which) {
    const r = await this.x.ask(117, 0);
    const i = r.subarray(32, 32 + r[1]).indexOf(which);
    return i < 0 ? which : i + 1;
  }
  async click(x, y, button, count) {
    const b = await this.#button({ right: 3, middle: 2 }[button] ?? 1);
    await this.glide(x, y);
    this.overlay.ring(x, y);
    for (let n = 0; n < Math.max(1, Math.min(3, count || 1)); n += 1) {
      this.#fake(DOWN, b);
      await nap(55 + some(45));
      this.#fake(UP, b);
      await nap(80 + some(40));
    }
  }
  async drag(x, y, x2, y2) {
    const b = await this.#button(1);
    await this.glide(x, y);
    this.#fake(DOWN, b);
    try { await nap(120); await this.glide(x2, y2); await nap(80); } finally { this.#fake(UP, b); } // let go, also when you took the mouse half way
  }
  /** dy > 0 down, dx > 0 right, in notches of a wheel. */
  async scroll(x, y, dx, dy) {
    await this.glide(x, y);
    const [v, h] = [await this.#button(dy > 0 ? 5 : 4), await this.#button(dx > 0 ? 7 : 6)];
    for (const [b, n] of [[v, Math.abs(dy)], [h, Math.abs(dx)]]) for (let i = 0; i < n; i += 1) { this.#fake(DOWN, b); this.#fake(UP, b); await nap(35); }
  }

  /* ---------- the keyboard ---------- */

  async #with(syms, use) {
    const layout = await Layout.read(this.x), { group, caps } = await this.x.pointer();
    const missing = [...new Set(syms)].filter((s) => !layout.find(s, group, false)), spare = layout.spare(), lent = new Map();
    const set = (key, sym) => this.x.tell(100, 1, pack('BBxxII', key, 2, sym, sym));
    try {
      for (let at = 0; at === 0 || at < syms.length;) {
        // as many characters as there are free keys, then the next ones
        lent.clear();
        let end = at;
        for (; end < syms.length; end += 1) {
          const s = syms[end];
          if (!missing.includes(s) || lent.has(s)) continue;
          if (lent.size === spare.length) break;
          lent.set(s, spare[lent.size]);
        }
        if (end === at && syms.length) throw new Error('Bàn phím này không còn phím trống để gõ ký tự lạ');
        if (lent.size) { for (const [s, key] of lent) set(key, s); await this.x.sync(); await nap(150); } // the apps read the keyboard anew
        await use(syms.slice(at, end), (s) => (lent.has(s) ? { key: lent.get(s), shift: false } : layout.find(s, group)), caps);
        if (lent.size) await nap(250); // and still ask it what the last key was
        at = Math.max(end, 1);
      }
    } finally { for (const key of lent.values()) set(key, 0); await this.x.sync(); }
  }

  async type(text) {
    const syms = [...text.replace(/\r\n?/g, '\n')].map(symOf);
    await this.#with(syms, async (some_, find, caps) => {
      const shiftKey = find(MOD_SYM.shift)?.key;
      for (const s of some_) {
        const { key, shift } = find(s);
        const letter = s > 0x20 && s < 0x100 && String.fromCharCode(s).toLowerCase() !== String.fromCharCode(s).toUpperCase();
        const up = shiftKey && shift !== (caps && letter);
        if (up) this.#fake(KEY_DOWN, shiftKey);
        this.#fake(KEY_DOWN, key);
        this.#fake(KEY_UP, key);
        if (up) this.#fake(KEY_UP, shiftKey);
        await nap(8);
      }
    });
  }

  /** One combination: [{ mod: 'ctrl' }, { char: 's' }] or [{ sym: 0xff0d }]. */
  async press(combo) {
    const mods = combo.filter((k) => k.mod).map((k) => MOD_SYM[k.mod]);
    const rest = combo.filter((k) => !k.mod).map((k) => k.sym ?? symOf(k.char));
    const layout = await Layout.read(this.x), { group } = await this.x.pointer();
    const keyOf = (s) => layout.find(s, group) ?? (() => { throw new Error(`Bàn phím đang dùng không có phím "${combo.find((k) => k.char && symOf(k.char) === s)?.char ?? s.toString(16)}"`); })();
    const down = [];
    const keys = rest.map(keyOf);
    if (keys.some((k) => k.shift) && !mods.includes(MOD_SYM.shift)) mods.push(MOD_SYM.shift);
    try {
      for (const key of [...mods.map((m) => keyOf(m).key), ...keys.map((k) => k.key)]) { this.#fake(KEY_DOWN, key); down.push(key); await nap(8); }
    } finally {
      for (const key of down.reverse()) { this.#fake(KEY_UP, key); await nap(8); } // whatever went wrong, nothing stays pressed
    }
  }
}
