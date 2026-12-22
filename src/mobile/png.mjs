/*
 * A smaller copy of a PNG as Android's screencap makes them (8 bits, RGB or RGBA, not interlaced). Only for an
 * emulator that ACVX did not open: there the picture comes over adb at the screen's full size, more than an
 * agent can use, and it would guess places in a picture that its service shrank.
 */
import { promisify } from 'node:util';
import { deflate, inflate, crc32 } from 'node:zlib';

const unzip = promisify(inflate);
const zip = promisify(deflate);
const SIGN = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export const pngSize = (png) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

/** The pixels: { width, height, step (bytes of one), data }. */
async function pixels(png) {
  const { width, height } = pngSize(png);
  const step = { 2: 3, 6: 4 }[png[25]];
  if (png[24] !== 8 || !step || png[28]) throw new Error('unsupported PNG');
  const parts = [];
  for (let i = 8; i + 12 <= png.length;) {
    const n = png.readUInt32BE(i);
    if (png.toString('latin1', i + 4, i + 8) === 'IDAT') parts.push(png.subarray(i + 8, i + 8 + n));
    i += 12 + n;
  }
  const raw = await unzip(Buffer.concat(parts), { maxOutputLength: (width * step + 1) * height });
  const line = width * step;
  const data = Buffer.alloc(line * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (line + 1)];
    const from = y * (line + 1) + 1;
    const to = y * line;
    for (let x = 0; x < line; x += 1) {
      const left = x >= step ? data[to + x - step] : 0;
      const up = y ? data[to + x - line] : 0;
      let add = 0;
      if (filter === 1) add = left;
      else if (filter === 2) add = up;
      else if (filter === 3) add = (left + up) >> 1;
      else if (filter === 4) {
        const corner = y && x >= step ? data[to + x - line - step] : 0;
        const p = left + up - corner;
        const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
        add = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      data[to + x] = raw[from + x] + add;
    }
  }
  return { width, height, step, data };
}

/** At most `long` pixels on its longer side (each new pixel is the mean of those it covers). */
export async function shrinkPng(png, long) {
  const full = pngSize(png);
  const scale = long / Math.max(full.width, full.height);
  if (scale >= 1) return png;
  const { width, height, step, data } = await pixels(png);
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  const out = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y += 1) {
    const [y0, y1] = [Math.floor((y * height) / h), Math.max(Math.floor(((y + 1) * height) / h), Math.floor((y * height) / h) + 1)];
    for (let x = 0; x < w; x += 1) {
      const [x0, x1] = [Math.floor((x * width) / w), Math.max(Math.floor(((x + 1) * width) / w), Math.floor((x * width) / w) + 1)];
      const n = (y1 - y0) * (x1 - x0);
      for (let c = 0; c < 3; c += 1) {
        let sum = 0;
        for (let j = y0; j < y1; j += 1) for (let i = x0; i < x1; i += 1) sum += data[(j * width + i) * step + c];
        out[y * (w * 3 + 1) + 1 + x * 3 + c] = Math.round(sum / n);
      }
    }
  }
  const chunk = (type, body) => {
    const b = Buffer.alloc(body.length + 12);
    b.writeUInt32BE(body.length, 0);
    b.write(type, 4, 'latin1');
    body.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, 8 + body.length)), 8 + body.length);
    return b;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2], 8);
  return Buffer.concat([SIGN, chunk('IHDR', head), chunk('IDAT', await zip(out, { level: 3 })), chunk('IEND', Buffer.alloc(0))]);
}
