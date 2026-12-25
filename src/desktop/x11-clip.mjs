/*
 * Typing through the clipboard: Vietnamese input methods rewrite typed keys. On X11 what was copied stays with the
 * program it was copied in, which hands it out on request; so what you had is read first, and handed out from here
 * afterwards. Both the clipboard and the selection of the middle button carry the text while it is pasted: terminals
 * take Shift+Insert from the one, other programs from the other.
 */
import { nap } from './x11-input.mjs';
import { pack } from './x11.mjs';

const PROPERTY = 28, CLEAR = 29, REQUEST = 30, NOTIFY = 31;
const MOST = 32 << 20;
// Waits here go by performance.now(): the computer's clock can be set back meanwhile, and a wait of a second would be one of an hour.
// not content but questions to the owner
const ASIDE = new Set(['TARGETS', 'MULTIPLE', 'TIMESTAMP', 'SAVE_TARGETS', 'DELETE', 'INSERT_SELECTION', 'INSERT_PROPERTY']);
const words = (list) => pack('I'.repeat(list.length), ...list);

export class Clip {
  #held = new Map(); #waiting = new Set(); #reader = null; #n = 0;

  static async start(x) {
    const c = new Clip();
    c.x = x;
    c.win = x.id();
    x.tell(1, 0, pack('IIhhHHHHIII', c.win, x.root, -10, -10, 1, 1, 0, 0, 0, 0x800, 0x400000));
    c.a = Object.fromEntries(await Promise.all(['CLIPBOARD', 'CLIPBOARD_MANAGER', 'SAVE_TARGETS', 'TARGETS', 'MULTIPLE', 'TIMESTAMP', 'INCR', 'UTF8_STRING', 'TEXT', 'text/plain', 'text/plain;charset=utf-8',
      'x-kde-passwordManagerHint', 'ACM_TIME'].map(async (n) => [n, await x.atom(n)])));
    Object.assign(c.a, { PRIMARY: 1, ATOM: 4, INTEGER: 19, STRING: 31 });
    return c;
  }

  event(kind, m) {
    if (kind === REQUEST) { this.#hand(m).catch(() => {}); return; }
    if (kind === CLEAR && m.readUInt32LE(8) === this.win) this.#held.delete(m.readUInt32LE(12));
    for (const w of [...this.#waiting]) if (w.test(kind, m)) w.ok(m);
  }
  /** The first event that fits; null when none comes in time. */
  #wait(test, ms) {
    return new Promise((resolve) => {
      const w = { test, ok: (m) => { clearTimeout(timer); this.#waiting.delete(w); resolve(m); } };
      const timer = setTimeout(() => w.ok(null), ms);
      this.#waiting.add(w);
    });
  }
  async #time() {
    const told = this.#wait((k, m) => k === PROPERTY && m.readUInt32LE(8) === this.a.ACM_TIME, 1000);
    this.x.setProperty(this.win, this.a.ACM_TIME, this.a.INTEGER, 32, words([0]));
    return (await told)?.readUInt32LE(12) ?? 0;
  }
  async #owner(selection) { return (await this.x.ask(23, 0, pack('I', selection))).readUInt32LE(8); }

  /* ---------- handing out what is held ---------- */

  async #answer(held, requestor, target, property) {
    const { a, x } = this;
    if (target === a.TARGETS) x.setProperty(requestor, property, a.ATOM, 32, words([a.TARGETS, a.TIMESTAMP, a.MULTIPLE, ...held.forms.keys()]));
    else if (target === a.TIMESTAMP) x.setProperty(requestor, property, a.INTEGER, 32, words([held.time]));
    else if (target === a.MULTIPLE) {
      const p = await x.property(requestor, property);
      if (p?.format !== 32) return false;
      for (let i = 0; i + 8 <= p.data.length; i += 8) if (!await this.#answer(held, requestor, p.data.readUInt32LE(i), p.data.readUInt32LE(i + 4))) p.data.writeUInt32LE(0, i + 4);
      x.setProperty(requestor, property, p.type, 32, p.data);
    } else {
      const f = held.forms.get(target);
      if (!f || f.data.length > x.room) return false;
      x.setProperty(requestor, property, f.type, f.format, f.data);
    }
    return true;
  }
  async #hand(m) {
    const [time, , requestor, selection, target] = [4, 8, 12, 16, 20].map((o) => m.readUInt32LE(o));
    const property = m.readUInt32LE(24) || target, held = this.#held.get(selection);
    const done = held ? await this.#answer(held, requestor, target, property) : false;
    this.x.tell(25, 0, pack('II', requestor, 0), pack('BxHIIIIIxxxxxxxx', NOTIFY, 0, time, requestor, selection, target, done ? property : 0));
    if (done && target !== this.a.TARGETS && target !== this.a.TIMESTAMP) this.#reader?.(requestor);
  }
  async #hold(selection, forms) {
    const time = await this.#time();
    if (forms?.size) this.#held.set(selection, { forms, time }); else this.#held.delete(selection);
    this.x.tell(22, 0, pack('III', forms?.size ? this.win : 0, selection, time));
    await this.x.sync();
  }

  /* ---------- reading what another program holds ---------- */

  /** false: its owner does not give it in this form, so nobody could have pasted it. null: it is there and was not read. */
  async #get(selection, target, ms) {
    const { x, a } = this, property = await x.atom(`ACM_CLIP_${this.#n = (this.#n + 1) % 8}`), end = performance.now() + ms;
    const told = this.#wait((k, m) => k === NOTIFY && m.readUInt32LE(12) === selection && m.readUInt32LE(16) === target, ms);
    x.tell(19, 0, pack('II', this.win, property));
    x.tell(24, 0, pack('IIIII', this.win, selection, target, property, 0));
    const m = await told;
    if (!m) return null;
    if (!m.readUInt32LE(20)) return false;
    const next = () => this.#wait((k, e) => k === PROPERTY && e.readUInt32LE(8) === property && e[16] === 0, Math.max(1, end - performance.now()));
    let more = next(); // a long one comes in parts, each when the one before is taken away
    const p = await x.property(this.win, property, { take: true });
    if (p?.type !== a.INCR) return p && { ...p, data: Buffer.from(p.data) };
    const parts = [];
    let size = 0, last = null;
    while (await more) {
      more = next();
      const part = await x.property(this.win, property, { take: true });
      if (!part) continue;
      if (!part.data.length) return last && { ...last, data: Buffer.concat(parts) };
      parts.push(Buffer.from(part.data));
      last = part;
      if ((size += part.data.length) > MOST) return null;
    }
    return null;
  }

  /**
   * What is there, in every form it is offered in. null: something is there that could not be read, too long, too slow,
   * or not given out: whoever takes its place would lose it. Pictures are offered in many forms of the same one, and
   * so is plain text: one of them is enough.
   */
  async #keep(selection, all) {
    const owner = await this.#owner(selection);
    if (!owner) return new Map();
    if (owner === this.win) return this.#held.get(selection)?.forms ?? new Map();
    const { a } = this, end = performance.now() + 2500, forms = new Map();
    const list = await this.#get(selection, a.TARGETS, 1000);
    const offered = list?.format === 32 ? Array.from({ length: list.data.length / 4 }, (_, i) => list.data.readUInt32LE(i * 4)) : [a.UTF8_STRING, a.STRING];
    const named = await Promise.all([...new Set(offered)].filter(Boolean).map(async (t) => [t, await this.x.atomName(t).catch(() => 'TARGETS')]));
    const rank = (n) => (n === 'UTF8_STRING' ? 0 : /^text\//.test(n) ? 1 : n === 'image/png' ? 2 : /^image\//.test(n) ? 4 : 3);
    const kind = (n) => (/^(UTF8_STRING|STRING|TEXT|COMPOUND_TEXT|text\/plain.*)$/.test(n) ? 'text' : /^image\//.test(n) ? 'image' : n);
    const content = named.filter(([, n]) => !ASIDE.has(n)), short = content.filter(([, n]) => /^(UTF8_STRING|STRING|TEXT)$/.test(n));
    const kept = new Set(), lost = new Set();
    let left = MOST;
    for (const [target, name] of (all || !short.length ? content : short).sort((p, q) => rank(p[1]) - rank(q[1]))) {
      const f = performance.now() > end ? null : await this.#get(selection, target, Math.max(100, end - performance.now()));
      if (f === false) continue;
      if (f && f.data.length <= Math.min(left, this.x.room)) { forms.set(target, f); left -= f.data.length; kept.add(kind(name)); } else lost.add(kind(name));
    }
    // it said what it has, and gives none of it: nobody could have pasted that, so there is nothing to lose
    if (!forms.size && !lost.size) return list ? forms : null;
    return [...lost].every((k) => kept.has(k)) ? forms : null;
  }

  /** `press`: sends Shift+Insert. `focus`: the window with the keyboard. Resolves to "ok" or what you should know. */
  async paste(text, press, focus) {
    const { a, x } = this;
    const [old, picked] = [await this.#keep(a.CLIPBOARD, true), await this.#keep(a.PRIMARY, false)];
    // it could not be given back: then it is not taken away
    if (!old || !picked) throw new Error(`Chưa dán: không sao lưu được ${old ? 'phần đang bôi đen' : 'nội dung đang có trong clipboard'} của người dùng nên không thay nó. Thử method="keys", hoặc nhờ người dùng chép thứ khác rồi làm lại.`);
    const data = Buffer.from(text), utf8 = { type: a.UTF8_STRING, format: 8, data };
    const mine = new Map([[a.UTF8_STRING, utf8], [a['text/plain;charset=utf-8'], { ...utf8, type: a['text/plain;charset=utf-8'] }], [a.TEXT, utf8],
      ...(/[^\x00-\xff]/.test(text) ? [] : [[a.STRING, { type: a.STRING, format: 8, data: Buffer.from(text, 'latin1') }]]),
      // clipboard managers leave a text with this mark out of their history
      [a['x-kde-passwordManagerHint'], { type: a['x-kde-passwordManagerHint'], format: 8, data: Buffer.from('secret') }]]);
    let read = false;
    try {
      await this.#hold(a.PRIMARY, mine);
      await this.#hold(a.CLIPBOARD, mine);
      await nap(40);
      const taken = new Promise((ok) => { this.#reader = (who) => { if (x.sameClient(who, focus)) { read = true; ok(); } }; });
      await press();
      await Promise.race([taken, nap(1500)]);
      await nap(250); // some ask twice
    } finally {
      this.#reader = null;
      // something copied meanwhile stays
      if (await this.#owner(a.CLIPBOARD) === this.win) await this.#hold(a.CLIPBOARD, old);
      if (await this.#owner(a.PRIMARY) === this.win) await this.#hold(a.PRIMARY, picked);
    }
    if (!read) return 'cửa sổ đang ở trước chưa đọc clipboard, có thể chữ chưa vào; chụp màn hình để xem, nếu chưa vào thì thử method="keys"';
    return 'ok';
  }

  /** Before the host ends: what you had copied is still held here. A clipboard manager takes it over; without one this waits until you copy something else. */
  async leave() {
    const { a, x } = this;
    if (!this.#held.has(a.CLIPBOARD)) return;
    if (await this.#owner(a.CLIPBOARD_MANAGER)) {
      const told = this.#wait((k, m) => k === NOTIFY && m.readUInt32LE(12) === a.CLIPBOARD_MANAGER, 3000);
      x.tell(24, 0, pack('IIIII', this.win, a.CLIPBOARD_MANAGER, a.SAVE_TARGETS, await x.atom('ACM_SAVE'), await this.#time()));
      if ((await told)?.readUInt32LE(20)) return;
    }
    while (this.#held.has(a.CLIPBOARD)) await nap(1000);
  }
}
