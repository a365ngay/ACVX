/*
 * A client of the X server in plain JavaScript, with just what x11-host.mjs asks of it: no library to install or build.
 * The numbers are those of the X11 protocol (x.org, "X Window System Protocol") and of the extensions XTEST, SHAPE,
 * RANDR, XInput 2 and BIG-REQUESTS. Little-endian throughout: the server is on this computer.
 */
import { readFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';

const pad4 = (n) => (n + 3) & ~3;

/** pack('IIhH', …): I 32 bits, H 16, B 8 without a sign; i, h with one; x a zero byte. */
export function pack(types, ...values) {
  const size = { I: 4, i: 4, H: 2, h: 2, B: 1, x: 1 };
  const out = Buffer.alloc([...types].reduce((n, t) => n + size[t], 0));
  let at = 0, v = 0;
  for (const t of types) {
    if (t === 'I') out.writeUInt32LE(values[v++] >>> 0, at);
    else if (t === 'i') out.writeInt32LE(values[v++], at);
    else if (t === 'H') out.writeUInt16LE(values[v++] & 0xffff, at);
    else if (t === 'h') out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(values[v++]))), at);
    else if (t === 'B') out[at] = values[v++];
    at += size[t];
  }
  return out;
}
const padded = (b) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(pad4(b.length) - b.length)]) : b);

/** ":0", ":1.0", "unix:0": the number. null for a display on another computer: desktop control is for this one. */
export function displayNumber(display) {
  const m = /^(?:unix|localhost\/unix)?:(\d+)(?:\.\d+)?$/.exec(String(display ?? '').trim());
  return m ? Number(m[1]) : null;
}

/** The keys of an .Xauthority file that may open this display, the likeliest first. */
export function cookies(file, number, host = hostname()) {
  const all = [];
  let at = 0;
  const field = () => { const n = file.readUInt16BE(at); const b = file.subarray(at + 2, at + 2 + n); at += 2 + n; return b; };
  try {
    while (at + 2 <= file.length) {
      const family = file.readUInt16BE(at); at += 2;
      const [address, num, name, data] = [field(), field(), field(), field()];
      if (String(name) !== 'MIT-MAGIC-COOKIE-1' || (num.length && String(num) !== String(number))) continue;
      // 256: this computer by its name, 65535: any
      all.push({ data, rank: family === 256 && String(address) === host ? 0 : family === 65535 ? 1 : 2 });
    }
  } catch { /* cut short: what was read before counts */ }
  return all.sort((a, b) => a.rank - b.rank).map((c) => c.data);
}

export class XError extends Error {}
const ERRORS = ['', 'Request', 'Value', 'Window', 'Pixmap', 'Atom', 'Cursor', 'Font', 'Match', 'Drawable', 'Access', 'Alloc', 'Colormap', 'GContext', 'IDChoice', 'Name', 'Length', 'Implementation'];

export class X11 {
  #sock; #seq = 0; #waiting = new Map(); #chunks = []; #have = 0; #need = 32; #id = 0; #atoms = new Map(); #big = 0; #ended = null;
  ext = {};
  onEvent = () => {};
  onEnd = () => {};

  static async open(env = process.env) {
    const n = displayNumber(env.DISPLAY);
    if (n === null) throw new Error(env.DISPLAY ? `Không điều khiển được màn hình của máy khác (DISPLAY=${env.DISPLAY})` : 'Không thấy màn hình X11 (thiếu DISPLAY)');
    let file = Buffer.alloc(0);
    try { file = readFileSync(env.XAUTHORITY || join(env.HOME || homedir(), '.Xauthority')); } catch { /* an X server may let this user in without one */ }
    let why;
    for (const cookie of [...cookies(file, n), Buffer.alloc(0)]) {
      // the socket file, then the one without a file that some systems have only
      for (const path of [`/tmp/.X11-unix/X${n}`, `\0/tmp/.X11-unix/X${n}`]) {
        try { const x = new X11(); await x.#connect(createConnection({ path }), cookie); return x; } catch (e) { why = why && e.code ? why : e; }
      }
    }
    throw new Error(`Không vào được màn hình X11 ${env.DISPLAY}: ${why.message}`);
  }

  async #connect(sock, cookie) {
    this.#sock = sock;
    await new Promise((ok, no) => { sock.once('connect', ok); sock.once('error', no); });
    const name = Buffer.from(cookie.length ? 'MIT-MAGIC-COOKIE-1' : '');
    sock.write(Buffer.concat([pack('BxHHHHxx', 0x6c, 11, 0, name.length, cookie.length), padded(name), padded(cookie)]));
    const setup = await new Promise((ok, no) => {
      let got = Buffer.alloc(0);
      const data = (d) => {
        got = Buffer.concat([got, d]);
        if (got.length < 8 || got.length < 8 + got.readUInt16LE(6) * 4) return;
        sock.off('data', data);
        ok(got);
      };
      sock.on('data', data);
      sock.once('error', no);
      sock.once('close', () => no(new Error('máy chủ X đóng kết nối')));
    });
    if (setup[0] !== 1) { sock.destroy(); throw new Error(`bị từ chối (${setup.subarray(8, 8 + setup[1]).toString('latin1').trim()})`); }
    this.#read(setup);
    sock.removeAllListeners('error');
    sock.removeAllListeners('close');
    sock.on('data', (d) => this.#data(d));
    const end = (e) => { if (this.#ended) return; this.#ended = e ?? new Error('máy chủ X đóng kết nối'); for (const w of this.#waiting.values()) w.no(this.#ended); this.#waiting.clear(); this.onEnd(this.#ended); };
    sock.on('error', end);
    sock.on('close', () => end());

    const max = await this.extension('BIG-REQUESTS');
    if (max) this.#big = (await this.ask(max.op, 0)).readUInt32LE(8) * 4;
  }

  #read(b) {
    this.base = b.readUInt32LE(12);
    this.mask = b.readUInt32LE(16);
    this.maxRequest = b.readUInt16LE(26) * 4;
    const formats = b[29];
    [this.minKey, this.maxKey] = [b[34], b[35]];
    let at = 40 + pad4(b.readUInt16LE(24));
    this.formats = new Map();
    for (let i = 0; i < formats; i += 1, at += 8) this.formats.set(b[at], { bits: b[at + 1], pad: b[at + 2] });
    // the first screen; one X display with several is a thing of the past
    this.root = b.readUInt32LE(at);
    [this.width, this.height] = [b.readUInt16LE(at + 20), b.readUInt16LE(at + 22)];
    this.visual = b.readUInt32LE(at + 32);
    this.depth = b[at + 38];
    let depths = b[at + 39];
    at += 40;
    for (; depths > 0; depths -= 1) {
      const n = b.readUInt16LE(at + 2);
      at += 8;
      for (let i = 0; i < n; i += 1, at += 24) if (b.readUInt32LE(at) === this.visual) this.colours = [8, 12, 16].map((o) => b.readUInt32LE(at + o));
    }
  }

  /** Bytes come in pieces of any size: put together only once a whole message is there. */
  #data(d) {
    this.#chunks.push(d);
    this.#have += d.length;
    if (this.#have < this.#need) return;
    let b = this.#chunks.length === 1 ? d : Buffer.concat(this.#chunks);
    let at = 0;
    this.#need = 32;
    while (b.length - at >= 32) {
      const kind = b[at] & 0x7f;
      const size = 32 + (kind === 1 || kind === 35 ? b.readUInt32LE(at + 4) * 4 : 0);
      if (b.length - at < size) { this.#need = size; break; }
      this.#message(kind, b.subarray(at, at + size));
      at += size;
    }
    b = b.subarray(at);
    this.#chunks = b.length ? [b] : [];
    this.#have = b.length;
  }
  #message(kind, m) {
    if (kind > 1) { this.onEvent(kind, m); return; }
    const w = this.#waiting.get(m.readUInt16LE(2));
    if (!w) return; // an error of a request nobody waits for: a window that closed meanwhile, most often
    this.#waiting.delete(m.readUInt16LE(2));
    if (kind === 1) w.ok(m); else w.no(new XError(`X11: Bad${ERRORS[m[1]] ?? m[1]} (${m[10]}.${m.readUInt16LE(8)})`));
  }

  /** A request without an answer. */
  tell(op, data, ...parts) {
    if (this.#ended) throw this.#ended;
    const body = padded(Buffer.concat(parts));
    const words = 1 + body.length / 4;
    this.#seq = (this.#seq + 1) & 0xffff;
    if (words <= 0xffff && words * 4 <= Math.max(this.maxRequest, 16384)) this.#sock.write(Buffer.concat([pack('BBH', op, data, words), body]));
    else if (this.#big && words * 4 + 4 <= this.#big) this.#sock.write(Buffer.concat([pack('BBHI', op, data, 0, words + 1), body]));
    else { this.#seq = (this.#seq - 1) & 0xffff; throw new Error('Quá lớn cho máy chủ X'); }
  }
  /** A request with one. */
  ask(op, data, ...parts) {
    try { this.tell(op, data, ...parts); } catch (e) { return Promise.reject(e); }
    const seq = this.#seq;
    return new Promise((ok, no) => this.#waiting.set(seq, { ok, no }));
  }
  /** Whether two windows are of one program. */
  sameClient(a, b) { return (a & ~this.mask) === (b & ~this.mask); }
  /** The most bytes one request may carry. */
  get room() { return Math.max(this.maxRequest, this.#big) - 64; }
  /** All told so far has been done. */
  sync() { return this.ask(43, 0); }
  id() { this.#id += 1; return (this.base | (this.#id & this.mask)) >>> 0; }
  close() { this.#sock.destroy(); }

  async extension(name) {
    if (!(name in this.ext)) {
      const r = await this.ask(98, 0, pack('Hxx', name.length), Buffer.from(name));
      this.ext[name] = r[8] ? { op: r[9], event: r[10] } : null;
    }
    return this.ext[name];
  }
  async atom(name) {
    if (!this.#atoms.has(name)) this.#atoms.set(name, (await this.ask(16, 0, pack('Hxx', Buffer.byteLength(name)), Buffer.from(name))).readUInt32LE(8));
    return this.#atoms.get(name);
  }
  async atomName(atom) {
    const r = await this.ask(17, 0, pack('I', atom));
    return r.subarray(32, 32 + r.readUInt16LE(8)).toString('latin1');
  }

  /** { type, format, data }, or null when the window has no such property (or is gone). */
  async property(window, name, { take = false } = {}) {
    const r = await this.ask(20, take ? 1 : 0, pack('IIIII', window, typeof name === 'number' ? name : await this.atom(name), 0, 0, 0x7fffff)).catch((e) => { if (e instanceof XError) return null; throw e; });
    if (!r || !r.readUInt32LE(8)) return null;
    return { type: r.readUInt32LE(8), format: r[1], data: r.subarray(32, 32 + (r.readUInt32LE(16) * r[1]) / 8) };
  }
  /** A property that is a list of 32-bit numbers (windows, atoms, sizes). */
  async numbers(window, name) {
    const p = await this.property(window, name);
    if (p?.format !== 32) return [];
    return Array.from({ length: p.data.length / 4 }, (_, i) => p.data.readUInt32LE(i * 4));
  }
  async words(window, name) {
    const p = await this.property(window, name);
    return p?.format === 8 ? p.data.toString('utf8') : '';
  }
  setProperty(window, atom, type, format, data) {
    this.tell(18, 0, pack('IIIBxxxI', window, atom, type, format, data.length / (format / 8)), data);
  }

  async children(window) {
    const r = await this.ask(15, 0, pack('I', window));
    return { parent: r.readUInt32LE(12), list: Array.from({ length: r.readUInt16LE(16) }, (_, i) => r.readUInt32LE(32 + i * 4)) };
  }
  /** Where a window is on the screen, and whether it can be seen. */
  async place(window) {
    const [a, g, t] = await Promise.all([this.ask(3, 0, pack('I', window)), this.ask(14, 0, pack('I', window)), this.ask(40, 0, pack('IIhh', window, this.root, 0, 0))]);
    return { left: t.readInt16LE(12), top: t.readInt16LE(14), width: g.readUInt16LE(16), height: g.readUInt16LE(18), depth: g[1], shown: a[26] === 2, drawn: a.readUInt16LE(12) === 1, free: a[27] === 1 };
  }
  async pointer() {
    const r = await this.ask(38, 0, pack('I', this.root));
    const state = r.readUInt16LE(24);
    return { x: r.readInt16LE(16), y: r.readInt16LE(18), group: (state >> 13) & 3, caps: !!(state & 2) };
  }
  async image(window, x, y, width, height) {
    const r = await this.ask(73, 2, pack('IhhHHI', window, x, y, width, height, 0xffffffff));
    return { data: r.subarray(32), depth: r[1], width, height, ...this.formats.get(r[1]) };
  }

  /** What a user does, as the XTEST extension gives it to the server. */
  fake(type, detail, x = 0, y = 0) {
    this.tell(this.ext.XTEST.op, 2, pack('BBxxIIxxxxxxxxhhxxxxxxxB', type, detail, 0, type === 6 ? this.root : 0, x, y, 0));
  }
  /** A message to the window manager about a window. */
  async request(window, name, ...data) {
    const event = Buffer.concat([pack('BBHII', 33, 32, 0, window, await this.atom(name)), pack('IIIII', ...[...data, 0, 0, 0, 0, 0].slice(0, 5))]);
    this.tell(25, 0, pack('II', this.root, 0x180000), event);
  }
  /** The colour as this screen has it. */
  pixel(r, g, b) {
    const put = (v, mask) => { if (!mask) return 0; const low = Math.log2(mask & -mask); const bits = Math.log2(mask / 2 ** low + 1); return Math.round((v / 255) * (2 ** bits - 1)) * 2 ** low; };
    const [mr, mg, mb] = this.colours ?? [0xff0000, 0xff00, 0xff];
    return put(r, mr) + put(g, mg) + put(b, mb);
  }
}
