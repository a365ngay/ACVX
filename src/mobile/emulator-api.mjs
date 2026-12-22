/*
 * The Android emulator's own control service (EmulatorController in its emulator_controller.proto) over
 * Node's http2: a picture of the screen takes some 40 ms here, half a second over adb. Only the calls ACVX
 * uses, so no gRPC package. It listens on this computer alone and wants the token the emulator wrote for
 * whoever opened it (android.mjs).
 */
import { connect } from 'node:http2';

const CALL_MS = 5000;

const varint = (n) => {
  const out = [];
  let v = n;
  for (; v > 127; v = Math.floor(v / 128)) out.push((v % 128) + 128);
  return Buffer.from([...out, v]);
};
const num = (field, v) => (v ? Buffer.concat([varint(field * 8), varint(Math.round(v))]) : Buffer.alloc(0));
const bytes = (field, v) => { const b = Buffer.from(v); return Buffer.concat([varint(field * 8 + 2), varint(b.length), b]); };

/** The fields of a protobuf message: number -> its values (a number, or the bytes). */
export function fields(buf) {
  const out = {};
  let i = 0;
  const read = () => {
    let v = 0;
    for (let s = 1; ; s *= 128) {
      if (i >= buf.length) throw new Error('protobuf: cut short');
      const c = buf[i++];
      v += (c & 127) * s;
      if (c < 128) return v;
    }
  };
  while (i < buf.length) {
    const key = read();
    const kind = key % 8;
    let v;
    if (kind === 0) v = read();
    else {
      const n = kind === 2 ? read() : kind === 1 ? 8 : kind === 5 ? 4 : NaN;
      if (!(i + n <= buf.length)) throw new Error('protobuf: not a message');
      v = buf.subarray(i, i + n);
      i += n;
    }
    (out[Math.floor(key / 8)] ??= []).push(v);
  }
  return out;
}

export function emulatorApi({ port, token }) {
  let last = null;
  let under = 0; // calls under way: only they keep Node from ending
  /** The connection, made again when it went. */
  function live() {
    if (last && !last.closed && !last.destroyed) return last;
    last = connect(`http://127.0.0.1:${port}`, { settings: { initialWindowSize: 16 << 20 } });
    last.on('error', () => {}); // the call under way says it
    under = 0;
    return last;
  }

  const call = (method, body) => new Promise((ok, fail) => {
    const session = live();
    session.ref();
    under += 1;
    const s = session.request({
      ':method': 'POST', ':path': `/android.emulation.control.EmulatorController/${method}`,
      'content-type': 'application/grpc', te: 'trailers', authorization: `Bearer ${token}`,
    });
    const chunks = [];
    let status = null;
    let why = '';
    const meta = (h) => { if (h['grpc-status'] !== undefined) { status = Number(h['grpc-status']); why = String(h['grpc-message'] ?? ''); } };
    s.on('response', meta);
    s.on('trailers', meta);
    s.on('data', (d) => chunks.push(d));
    s.on('error', fail);
    s.setTimeout(CALL_MS, () => s.destroy(new Error(`${method}: no answer`)));
    s.on('close', () => {
      if (session === last && --under === 0) session.unref();
      if (status !== 0) return fail(new Error(status === null ? `${method}: the emulator closed` : `${method}: ${status} ${why}`));
      const b = Buffer.concat(chunks); // one flag byte, the length, the message
      ok(b.length < 5 ? Buffer.alloc(0) : b.subarray(5, 5 + b.readUInt32BE(1)));
    });
    const head = Buffer.alloc(5);
    head.writeUInt32BE(body.length, 1);
    s.end(Buffer.concat([head, body]));
  });

  return {
    /** PNG of the screen, scaled by the emulator (it wants both sides, or it does not scale); null if it cannot take one. */
    picture: async (width, height) => fields(await call('getScreenshot', Buffer.concat([num(3, width), num(4, height)])))[4]?.[0] ?? null,
    touch: (x, y, down) => call('sendTouch', bytes(1, Buffer.concat([num(1, x), num(2, y), num(4, down ? 1 : 0)]))),
    clipboard: (text) => call('setClipboard', bytes(1, text)),
    close: () => last?.close(),
  };
}
