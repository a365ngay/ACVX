import { crc32, deflateSync } from 'node:zlib';
import { BRAND, MARK } from './brand.mjs';

/** Paint one square RGBA image of the ACVX tile (bottom-up BGRA rows, as a .ico BMP wants). */
function paintIcon(S) {
  const px = Buffer.alloc(S * S * 4);
  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const layers = [
    { rgb: hex(BRAND.tile), inside: (x, y) => { // rounded square, radius 22%
      const r = 14, cx = Math.max(r, Math.min(64 - r, x)), cy = Math.max(r, Math.min(64 - r, y));
      return Math.hypot(x - cx, y - cy) <= r;
    } },
    // the mark at 80%, centred on the tile
    ...MARK.map((p) => ({ rgb: hex(p.color), inside: (x, y) => inPoly((x - 6.4) / 0.8, (y - 6.4) / 0.8, p.points) })),
  ];
  const N = 4; // 4x4 supersampling for smooth edges at 16 px
  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      let r = 0, g = 0, bl = 0, a = 0;
      for (let sy = 0; sy < N; sy += 1) {
        for (let sx = 0; sx < N; sx += 1) {
          const gx = ((x + (sx + 0.5) / N) / S) * 64, gy = ((y + (sy + 0.5) / N) / S) * 64;
          let hit = null;
          for (const l of layers) if (l.inside(gx, gy)) hit = l.rgb;
          if (hit) { r += hit[0]; g += hit[1]; bl += hit[2]; a += 1; }
        }
      }
      const i = ((S - 1 - y) * S + x) * 4;
      if (a) { px[i] = Math.round(bl / a); px[i + 1] = Math.round(g / a); px[i + 2] = Math.round(r / a); }
      px[i + 3] = Math.round((255 * a) / (N * N));
    }
  }
  return px;
}

function inPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The ACVX app icon as a .ico with 16/24/32/48/64/256 px 32-bit BMP images (tray, taskbar, shortcuts). */
export function makeIco(sizes = [16, 24, 32, 48, 64, 256]) {
  const images = sizes.map((S) => {
    const info = Buffer.alloc(40);
    info.writeUInt32LE(40, 0); info.writeInt32LE(S, 4); info.writeInt32LE(S * 2, 8);
    info.writeUInt16LE(1, 12); info.writeUInt16LE(32, 14);
    const mask = Buffer.alloc(Math.ceil(S / 32) * 4 * S); // all opaque, alpha channel decides
    return { S, data: Buffer.concat([info, paintIcon(S), mask]) };
  });
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ S, data }, k) => {
    const e = 6 + 16 * k;
    header.writeUInt8(S >= 256 ? 0 : S, e); header.writeUInt8(S >= 256 ? 0 : S, e + 1);
    header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(data.length, e + 8); header.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map((i) => i.data)]);
}

/** The ACVX tile as an S×S PNG (manifest icons for the installed app window). */
export function makePng(S) {
  const bmp = paintIcon(S); // bottom-up BGRA
  const raw = Buffer.alloc((S * 4 + 1) * S);
  for (let y = 0; y < S; y += 1) {
    const row = (S * 4 + 1) * y; // filter byte 0
    for (let x = 0; x < S; x += 1) {
      const i = ((S - 1 - y) * S + x) * 4, o = row + 1 + x * 4;
      raw[o] = bmp[i + 2]; raw[o + 1] = bmp[i + 1]; raw[o + 2] = bmp[i]; raw[o + 3] = bmp[i + 3];
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}
