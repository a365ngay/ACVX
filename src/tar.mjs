/*
 * Minimal streaming tar.gz (ustar + pax long names), no dependencies. Used to move acm's data to
 * another machine: the file opens with any tar tool too (Windows `tar -xf`, 7-Zip, Explorer).
 */
import { createReadStream, createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';

const BLOCK = 512;
const MAX_USTAR_SIZE = 0o77777777777; // 8 GiB - 1: larger files get a pax "size" record

function octal(n, width) {
  return `${n.toString(8).padStart(width - 1, '0')}\0`;
}

function rawHeader(name, size, mtimeMs, type) {
  const b = Buffer.alloc(BLOCK);
  b.write(name, 0, 100, 'utf8');
  b.write(octal(0o644, 8), 100);
  b.write(octal(0, 8), 108);
  b.write(octal(0, 8), 116);
  b.write(octal(Math.min(size, MAX_USTAR_SIZE), 12), 124);
  b.write(octal(Math.max(0, Math.floor(mtimeMs / 1000)), 12), 136);
  b.fill(' ', 148, 156);
  b.write(type, 156);
  b.write('ustar\0', 257);
  b.write('00', 263);
  let sum = 0;
  for (const x of b) sum += x;
  b.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  return b;
}

function paxRecord(key, value) {
  const body = ` ${key}=${value}\n`;
  const n = Buffer.byteLength(body);
  let len = n + String(n).length;
  if (String(len).length !== String(n).length) len = n + String(len).length;
  return `${len}${body}`;
}

const pad = (size) => Buffer.alloc((BLOCK - (size % BLOCK)) % BLOCK);

/** Header block(s) for one file; a pax header first when the name is long or not ASCII. */
function headers(name, size, mtimeMs) {
  const plain = /^[\x20-\x7e]*$/.test(name) && Buffer.byteLength(name) <= 100;
  const out = [];
  if (!plain || size > MAX_USTAR_SIZE) {
    const pax = Buffer.from(paxRecord('path', name) + (size > MAX_USTAR_SIZE ? paxRecord('size', String(size)) : ''), 'utf8');
    out.push(rawHeader('PaxHeader', pax.length, mtimeMs, 'x'), pax, pad(pax.length));
  }
  const short = plain ? name : name.replace(/[^\x20-\x7e]/g, '_').slice(-100);
  out.push(rawHeader(short, size, mtimeMs, '0'));
  return out;
}

/**
 * entries: iterable of { name, size, mtimeMs, data?: Buffer, file?: path }. A file is read up to
 * the size taken when it was listed (a transcript still being written keeps growing) and padded
 * with zeros if it got shorter, so the archive stays valid. `sure`: one that got shorter or went ends it instead.
 */
export async function writeTarGz(out, entries, { onBytes = () => {}, level = 3 } = {}) {
  async function* blocks() {
    for (const e of entries) {
      const size = e.data ? e.data.length : e.size;
      yield* headers(e.name, size, e.mtimeMs ?? Date.now());
      if (e.data) {
        yield e.data;
        onBytes(size, e);
      } else if (size > 0) {
        let got = 0;
        try {
          for await (const chunk of createReadStream(e.file, { start: 0, end: size - 1 })) {
            got += chunk.length;
            onBytes(chunk.length, e);
            yield chunk;
          }
        } catch (error) {
          if (error.code !== 'ENOENT' || e.sure) throw error; // deleted meanwhile: zeros below
        }
        if (got < size && e.sure) throw new Error(`${e.name} vừa đổi trong lúc đóng gói. Thử lại`);
        if (got < size) yield Buffer.alloc(size - got);
      }
      yield pad(size);
    }
    yield Buffer.alloc(BLOCK * 2);
  }
  await pipeline(Readable.from(blocks()), createGzip({ level }), createWriteStream(out));
}

function str(b, start, len) {
  const s = b.subarray(start, start + len);
  const z = s.indexOf(0);
  return (z === -1 ? s : s.subarray(0, z)).toString('utf8');
}

function parsePax(buf) {
  const out = {};
  let i = 0;
  while (i < buf.length) {
    const sp = buf.indexOf(0x20, i);
    if (sp === -1) break;
    const len = Number.parseInt(buf.subarray(i, sp).toString(), 10);
    if (!(len > 0)) break;
    const rec = buf.subarray(sp + 1, i + len - 1).toString('utf8');
    const eq = rec.indexOf('=');
    if (eq > 0) out[rec.slice(0, eq)] = rec.slice(eq + 1);
    i += len;
  }
  return out;
}

/** Thrown by an entry handler to stop reading early (e.g. after the manifest). */
export class StopTar extends Error {}

const MAX_META = 1 << 20; // a long name is kept in memory: no real one comes near this
const MAX_AFTER = 1 << 26; // what may follow the end of the archive (tar pads it with zeros)
const damaged = () => new Error('File nén bị hỏng');

/** The sum of a header, which it holds itself: a block that is not one, or was changed on the way, is not taken for one. */
function sumOk(h) {
  let sum = 0;
  for (let i = 0; i < BLOCK; i += 1) sum += i >= 148 && i < 156 ? 0x20 : h[i];
  return Number.parseInt(str(h, 148, 8).trim(), 8) === sum;
}

/**
 * Read a tar.gz. onEntry({ name, size, mtimeMs }) returns null (skip) or a sink
 * { write(buf): Promise|void, end(): Promise|void }. Writes are awaited, so a slow disk throttles
 * the read instead of piling the archive up in memory. onOther(name): a link, a folder, a device: never given to onEntry.
 */
export async function readTarGz(file, onEntry, { onBytes = () => {}, onOther = () => {} } = {}) {
  let buf = Buffer.alloc(0);
  let mode = 'header';
  let left = 0;
  let padLeft = 0;
  let sink = null;
  let meta = null; // { kind: 'x' | 'L' | 'skip', parts: [] } for metadata entries
  let pax = {};
  let longName = null;
  let done = false;
  let after = 0;
  let failure = null; // what stopped the read: Node 22's pipeline reports an AbortError instead
  async function consume(source) {
    for await (const chunk of source) {
      if (done) { if ((after += chunk.length) > MAX_AFTER) throw damaged(); continue; } // to its end: the checksum of the whole is there
      buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
      let off = 0;
      while (!done) {
        if (mode === 'pad') {
          const n = Math.min(padLeft, buf.length - off);
          off += n; padLeft -= n;
          if (padLeft > 0) break;
          mode = 'header';
        }
        if (mode === 'header') {
          if (buf.length - off < BLOCK) break;
          const h = buf.subarray(off, off + BLOCK);
          off += BLOCK;
          if (h.every((x) => x === 0)) { done = true; break; }
          if (!sumOk(h)) throw damaged();
          const type = String.fromCharCode(h[156] || 0x30);
          const prefix = str(h, 345, 155);
          let name = str(h, 0, 100);
          if (prefix) name = `${prefix}/${name}`;
          let size = Number.parseInt(str(h, 124, 12).trim() || '0', 8);
          if (type === 'x' || type === 'L' || type === 'g') {
            if (size > MAX_META) throw damaged();
            meta = { kind: type === 'g' ? 'skip' : type, parts: [] };
          } else {
            if (pax.path) name = pax.path;
            else if (longName) name = longName;
            if (pax.size) size = Number(pax.size);
            pax = {}; longName = null; meta = null;
            const mtimeMs = Number.parseInt(str(h, 136, 12).trim() || '0', 8) * 1000;
            if (!Number.isSafeInteger(size) || size < 0) throw damaged();
            const plain = type === '0' || type === '\0' || type === '7';
            sink = plain ? await onEntry({ name, size, mtimeMs }) : null;
            if (!plain && type !== '5') onOther(name);
          }
          if (!Number.isSafeInteger(size) || size < 0) throw damaged();
          left = size;
          padLeft = (BLOCK - (size % BLOCK)) % BLOCK;
          mode = 'data';
        }
        if (mode === 'data') {
          const n = Math.min(left, buf.length - off);
          if (n > 0) {
            const part = buf.subarray(off, off + n);
            off += n; left -= n;
            if (meta) { if (meta.kind !== 'skip') meta.parts.push(Buffer.from(part)); } else { onBytes(n); if (sink) await sink.write(part); }
          }
          if (left > 0) break;
          if (meta) {
            const data = Buffer.concat(meta.parts);
            if (meta.kind === 'x') pax = parsePax(data);
            else if (meta.kind === 'L') longName = str(data, 0, data.length);
            meta = null;
          } else if (sink) {
            await sink.end();
            sink = null;
          }
          mode = 'pad';
        }
      }
      buf = off >= buf.length ? Buffer.alloc(0) : buf.subarray(off);
    }
  }
  try {
    await pipeline(createReadStream(file), createGunzip(), async (source) => {
      try { await consume(source); } catch (error) { failure = error; throw error; }
    });
  } catch (e) {
    const error = failure ?? e;
    if (error instanceof StopTar) return;
    throw error;
  }
  if (!done && mode !== 'header') throw new Error('File nén bị cụt (chưa tải/chép xong?)');
}
