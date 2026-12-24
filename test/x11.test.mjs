/* Desktop control on Linux (src/desktop/x11*.mjs), what can be told without an X server; tools/x11-desktop-check.mjs has one. */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { jpeg, toRgb } from '../src/desktop/jpeg.mjs';
import { GLYPHS } from '../src/desktop/x11-glyphs.mjs';
import { processNames } from '../src/desktop/x11-host.mjs';
import { Layout, symOf, x11KeyOf } from '../src/desktop/x11-input.mjs';
import { pill, polygon, ring } from '../src/desktop/x11-overlay.mjs';
import { cookies, displayNumber, pack } from '../src/desktop/x11.mjs';

test('x11: only a display of this computer', () => {
  assert.deepEqual([':0', ':1.0', 'unix:12', ' :3 '].map(displayNumber), [0, 1, 12, 3]);
  assert.deepEqual(['localhost:10.0', 'other:0', '', undefined, 'x'].map(displayNumber), [null, null, null, null, null]);
});

test('x11: the key of the display from .Xauthority, this computer\'s own first; a file cut short is read as far as it goes', () => {
  const field = (s) => { const b = Buffer.from(s); return Buffer.concat([Buffer.from([b.length >> 8, b.length & 255]), b]); };
  const entry = (family, address, n, name, data) => Buffer.concat([Buffer.from([family >> 8, family & 255]), field(address), field(n), field(name), field(data)]);
  const file = Buffer.concat([entry(256, 'other', '0', 'MIT-MAGIC-COOKIE-1', 'theirs'), entry(65535, '', '', 'MIT-MAGIC-COOKIE-1', 'any'), entry(256, 'me', '1', 'MIT-MAGIC-COOKIE-1', 'display one'),
    entry(256, 'me', '0', 'XDM-AUTHORIZATION-1', 'another kind'), entry(256, 'me', '0', 'MIT-MAGIC-COOKIE-1', 'mine'), Buffer.from([1, 0, 0])]);
  assert.deepEqual(cookies(file, 0, 'me').map(String), ['mine', 'any', 'theirs']);
  assert.deepEqual(cookies(Buffer.alloc(0), 0), []);
});

test('x11: numbers go out little-endian, coordinates kept inside 16 bits', () => {
  assert.deepEqual([...pack('BxHhI', 1, 0x203, -2, 0xfffffffe)], [1, 0, 3, 2, 0xfe, 0xff, 0xfe, 0xff, 0xff, 0xff]);
  assert.equal(pack('h', 1e6).readInt16LE(), 32767);
});

test('x11: a character is found in the layout in use first, then in the other, else a free key is lent to it', () => {
  // key 10: a A | ф Ф (second layout), key 11: only in the second layout, key 12: nothing
  const rows = { 10: [0x61, 0x41, 0x6c6, 0x6e6], 11: [0x62, 0x42, 0x71, 0x51], 12: [0, 0, 0, 0] };
  const l = new Layout(10, 12, 4, (key, c) => rows[key][c]);
  assert.deepEqual(l.find(symOf('A')), { key: 10, shift: true });
  assert.deepEqual(l.find(symOf('q'), 1), { key: 11, shift: false });
  assert.deepEqual(l.find(symOf('a'), 1), { key: 10, shift: false }, 'ctrl+a with the other layout on');
  assert.equal(l.find(symOf('a'), 1, false), null, 'but it would not type an a');
  assert.equal(l.find(symOf('ơ')), null);
  assert.deepEqual(l.spare(), [12]);
  assert.deepEqual([symOf('é'), symOf('ơ'), symOf('\n')], [0xe9, 0x10001a1, 0xff0d]);
  assert.throws(() => x11KeyOf('nope'), /Không biết phím "nope"/);
});

test('x11: a program is known by its file, its own name for itself, and the script it runs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'acm-proc-'));
  try {
    mkdirSync(join(dir, '7'));
    writeFileSync(join(dir, '7', 'comm'), 'KeePass\n');
    writeFileSync(join(dir, '7', 'cmdline'), ['/usr/lib/keepass2/KeePass.exe', '--minimize'].join('\0'));
    assert.deepEqual(processNames(7, dir), ['KeePass', 'KeePass.exe']);
    assert.deepEqual(processNames(8, dir), []);
    assert.deepEqual(processNames(0, dir), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('x11: every letter the overlay writes has a picture', () => {
  const source = readFileSync(new URL('../src/desktop/x11-overlay.mjs', import.meta.url), 'utf8');
  const words = [...source.split('// words')[1].split('// end of words')[0].matchAll(/'([^']*)'/g)].map((m) => m[1]).join('') + 'ACVX';
  for (const size of [13, 26]) {
    const { chars, widths, height, data } = GLYPHS[size];
    assert.deepEqual([...new Set(words)].filter((c) => !chars.includes(c)), [], 'run tools/x11-glyphs.ps1');
    assert.equal([...chars].length, widths.length);
    assert.ok(height > size && data.length > 100);
  }
});

test('x11: the overlay\'s shapes stay inside their windows', () => {
  const inside = (list, w, h) => list.length > 0 && list.every(([x, y, a, b]) => x >= 0 && y >= 0 && a > 0 && b > 0 && x + a <= w && y + b <= h);
  assert.ok(inside(pill(200, 30), 200, 30));
  assert.ok(inside(pill(200, 30, 2), 200, 30));
  for (const r of [8, 25, 42]) assert.ok(inside(ring(92, r, 4), 92, 92));
  assert.ok(inside(polygon([[1, 1], [1, 20], [12, 12]], 30), 14, 30));
});

test('jpeg: a picture of any size, in the colours the server has, is a whole JPEG file of that size', () => {
  const px = (r, g, b) => [b, g, r, 0];
  const four = { data: Buffer.from([px(255, 0, 0), px(0, 255, 0), px(0, 0, 255), px(255, 255, 255)].flat()), width: 4, height: 1, bits: 32, pad: 32 };
  const masks = [0xff0000, 0xff00, 0xff];
  assert.deepEqual([...toRgb(four, masks).rgb], [255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255]);
  assert.deepEqual([...toRgb(four, masks, 2).rgb], [128, 128, 0, 128, 128, 255], 'half as wide: the mean of two');
  // 16 bits a pixel, a line padded to 32
  const small = { data: Buffer.from([0x00, 0xf8, 0, 0]), width: 1, height: 1, bits: 16, pad: 32 };
  assert.deepEqual([...toRgb(small, [0xf800, 0x7e0, 0x1f]).rgb], [255, 0, 0]);
  for (const [w, h] of [[1, 1], [13, 9], [64, 40]]) {
    const j = jpeg(Buffer.alloc(w * h * 3, 90), w, h, 70);
    assert.deepEqual([j.readUInt16BE(0), j.readUInt16BE(j.length - 2)], [0xffd8, 0xffd9]);
    const frame = j.indexOf(Buffer.from([0xff, 0xc0]));
    assert.deepEqual([j.readUInt16BE(frame + 7), j.readUInt16BE(frame + 5)], [w, h]);
  }
});
