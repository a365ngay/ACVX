/*
 * Pictures small enough to send, without a library: a baseline JPEG encoder (ITU T.81, its own example tables, colours
 * not thinned out so that small text stays sharp), and the scaling before it.
 */
const ZIGZAG = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
const LUMA = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
const CHROMA = [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99, ...Array(32).fill(99)];
const hex = (s) => [...Buffer.from(s.replace(/\s/g, ''), 'hex')];
// Huffman tables: how many codes of each length, then their values
const DC = [[hex('00010501010101010100000000000000'), hex('000102030405060708090a0b')], [hex('00030101010101010101010000000000'), hex('000102030405060708090a0b')]];
const AC = [
  [hex('0002010303020403050504040000017d'), hex(`01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a
    535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9da
    e1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa`)],
  [hex('00020102040403040705040400010277'), hex(`0001020311040521310612415107617113223281081442 91a1b1c109233352f0156272d10a162434e125f11718191a262728292a35363738393a434445464748494a
    535455565758595a636465666768696a737475767778797a82838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9da
    e2e3e4e5e6e7e8e9eaf2f3f4f5f6f7f8f9fa`)],
];
const codes = ([counts, values]) => {
  const len = new Uint8Array(256), code = new Uint16Array(256);
  let c = 0, k = 0;
  counts.forEach((n, i) => { for (let j = 0; j < n; j += 1) { len[values[k]] = i + 1; code[values[k]] = c; c += 1; k += 1; } c <<= 1; });
  return { len, code };
};
const COS = Array.from({ length: 64 }, (_, i) => Math.cos(((2 * (i & 7) + 1) * (i >> 3) * Math.PI) / 16) * ((i >> 3) ? 0.5 : Math.SQRT1_2 / 2));

/** RGB, three bytes a pixel, to a JPEG file. */
export function jpeg(rgb, width, height, quality = 70) {
  const q = Math.max(1, Math.min(100, Math.round(quality)));
  const scale = q < 50 ? 5000 / q : 200 - q * 2;
  const tables = [LUMA, CHROMA].map((t) => t.map((v) => Math.max(1, Math.min(255, Math.floor((v * scale + 50) / 100)))));
  const huff = [0, 1].map((i) => ({ dc: codes(DC[i]), ac: codes(AC[i]) }));
  const segment = (mark, ...bytes) => { const b = Buffer.from(bytes.flat(2)); return Buffer.concat([Buffer.from([0xff, mark, (b.length + 2) >> 8, (b.length + 2) & 255]), b]); };
  const head = Buffer.concat([
    Buffer.from([0xff, 0xd8]), segment(0xe0, hex('4a46494600010100000100010000')),
    ...tables.map((t, i) => segment(0xdb, i, ZIGZAG.map((z) => t[z]))),
    segment(0xc0, 8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1),
    ...[0, 1].flatMap((i) => [segment(0xc4, i, DC[i]), segment(0xc4, 0x10 | i, AC[i])]),
    segment(0xda, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0),
  ]);

  let out = Buffer.allocUnsafe(Math.max(65536, width * height)), at = 0, acc = 0, bits = 0;
  const put = (code, n) => {
    acc = (acc << n) | code;
    bits += n;
    while (bits >= 8) {
      const b = (acc >> (bits - 8)) & 255;
      out[at++] = b;
      if (b === 255) out[at++] = 0;
      bits -= 8;
    }
    acc &= (1 << bits) - 1;
  };
  const block = new Float32Array(64), half = new Float32Array(64), flat = new Int32Array(64), last = [0, 0, 0];
  const encode = (which) => {
    const t = tables[which ? 1 : 0], { dc, ac } = huff[which ? 1 : 0];
    for (let y = 0; y < 8; y += 1) for (let u = 0; u < 8; u += 1) { let s = 0; for (let x = 0; x < 8; x += 1) s += block[y * 8 + x] * COS[u * 8 + x]; half[y * 8 + u] = s; }
    for (let i = 0; i < 64; i += 1) {
      const z = ZIGZAG[i], u = z & 7, v = z >> 3;
      let s = 0;
      for (let y = 0; y < 8; y += 1) s += half[y * 8 + u] * COS[v * 8 + y];
      flat[i] = Math.round(s / t[z]);
    }
    const value = (table, run, n) => {
      const size = n ? 32 - Math.clz32(Math.abs(n)) : 0, sym = (run << 4) | size;
      put(table.code[sym], table.len[sym]);
      if (size) put(n < 0 ? n + (1 << size) - 1 : n, size);
    };
    value(dc, 0, flat[0] - last[which]);
    last[which] = flat[0];
    let run = 0;
    for (let i = 1; i < 64; i += 1) {
      if (!flat[i]) { run += 1; continue; }
      for (; run > 15; run -= 16) put(ac.code[0xf0], ac.len[0xf0]);
      value(ac, run, flat[i]);
      run = 0;
    }
    if (run) put(ac.code[0], ac.len[0]);
  };
  for (let by = 0; by < height; by += 8) {
    for (let bx = 0; bx < width; bx += 8) {
      if (out.length - at < 4096) { const more = Buffer.allocUnsafe(out.length * 2); out.copy(more, 0, 0, at); out = more; }
      for (let c = 0; c < 3; c += 1) {
        for (let y = 0; y < 8; y += 1) {
          const row = Math.min(by + y, height - 1) * width;
          for (let x = 0; x < 8; x += 1) {
            const o = (row + Math.min(bx + x, width - 1)) * 3;
            const r = rgb[o], g = rgb[o + 1], b = rgb[o + 2];
            block[y * 8 + x] = c === 0 ? 0.299 * r + 0.587 * g + 0.114 * b - 128 : c === 1 ? -0.168736 * r - 0.331264 * g + 0.5 * b : 0.5 * r - 0.418688 * g - 0.081312 * b;
          }
        }
        encode(c);
      }
    }
  }
  if (bits) put((1 << (8 - bits)) - 1, 8 - bits);
  return Buffer.concat([head, out.subarray(0, at), Buffer.from([0xff, 0xd9])]);
}

/** A picture as the X server gives it (`colours`: which bits are red, green, blue) to RGB, `to` pixels wide or as it is. */
export function toRgb({ data, width, height, bits, pad = 32 }, colours, to = width) {
  const line = (Math.ceil((width * bits) / pad) * pad) / 8, bytes = bits / 8;
  const part = colours.map((m) => { const low = m ? 31 - Math.clz32(m & -m) : 0; const top = m ? m >>> low : 1; return { m, low, k: 255 / top }; });
  const plain = bits === 32 && colours[0] === 0xff0000 && colours[1] === 0xff00 && colours[2] === 0xff;
  const w = Math.max(1, Math.min(width, Math.round(to))), h = Math.max(1, Math.round((height * w) / width));
  const row = new Float32Array(width * 3), narrow = new Float32Array(w * 3), sum = new Float32Array(w * 3), out = Buffer.allocUnsafe(w * h * 3);
  const fx = width / w, fy = height / h;
  const read = (y) => {
    let o = y * line;
    for (let x = 0; x < width; x += 1, o += bytes) {
      if (plain) { row[x * 3] = data[o + 2]; row[x * 3 + 1] = data[o + 1]; row[x * 3 + 2] = data[o]; continue; }
      const v = bytes === 4 ? data.readUInt32LE(o) : bytes === 2 ? data.readUInt16LE(o) : data[o] | (data[o + 1] << 8) | (data[o + 2] << 16);
      for (let c = 0; c < 3; c += 1) row[x * 3 + c] = ((v & part[c].m) >>> part[c].low) * part[c].k;
    }
    if (w === width) { narrow.set(row); return; }
    // each new pixel is the mean of what it covers, parts of pixels counted as parts
    for (let i = 0; i < w; i += 1) {
      const a = i * fx, b = Math.min(width, a + fx);
      let r = 0, g = 0, bl = 0;
      for (let x = Math.floor(a); x < b; x += 1) { const k = Math.min(x + 1, b) - Math.max(x, a); r += row[x * 3] * k; g += row[x * 3 + 1] * k; bl += row[x * 3 + 2] * k; }
      narrow[i * 3] = r / fx; narrow[i * 3 + 1] = g / fx; narrow[i * 3 + 2] = bl / fx;
    }
  };
  let loaded = -1;
  for (let j = 0; j < h; j += 1) {
    const a = j * fy, b = Math.min(height, a + fy);
    sum.fill(0);
    for (let y = Math.floor(a); y < b - 1e-6; y += 1) {
      if (y !== loaded) { read(y); loaded = y; }
      const k = (Math.min(y + 1, b) - Math.max(y, a)) / fy;
      for (let i = 0; i < sum.length; i += 1) sum[i] += narrow[i] * k;
    }
    for (let i = 0; i < sum.length; i += 1) out[j * w * 3 + i] = Math.round(sum[i]);
  }
  return { rgb: out, width: w, height: h };
}
