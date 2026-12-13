/*
 * The server side of a WebSocket (RFC 6455), small and dependency free: enough for a DevTools
 * client (text frames, fragments, ping / pong, close). Used by the browser relay.
 */
import { createHash } from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_MESSAGE = 64 * 1024 * 1024;

/** Finish the upgrade handshake on `socket`; returns { send, close, onMessage, onClose }. */
export function acceptWebSocket(req, socket) {
  const key = req.headers['sec-websocket-key'];
  if (!key || String(req.headers.upgrade).toLowerCase() !== 'websocket') {
    socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    return null;
  }
  const accept = createHash('sha1').update(key + GUID).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);

  const onMsg = new Set();
  const onEnd = new Set();
  let buf = Buffer.alloc(0);
  let parts = [];
  let closed = false;

  function frame(op, payload) {
    const len = payload.length;
    const head = len < 126 ? Buffer.from([0x80 | op, len])
      : len < 65536 ? Buffer.from([0x80 | op, 126, len >> 8, len & 255])
        : (() => { const b = Buffer.alloc(10); b[0] = 0x80 | op; b[1] = 127; b.writeBigUInt64BE(BigInt(len), 2); return b; })();
    return Buffer.concat([head, payload]);
  }
  const end = () => {
    if (closed) return;
    closed = true;
    socket.destroy();
    for (const f of onEnd) f();
  };

  socket.on('data', (chunk) => {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    while (buf.length >= 2) {
      const fin = buf[0] & 0x80;
      const op = buf[0] & 0x0f;
      const masked = buf[1] & 0x80;
      let len = buf[1] & 0x7f;
      let at = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); at = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); at = 10; }
      if (len > MAX_MESSAGE) return end();
      const need = at + (masked ? 4 : 0) + len;
      if (buf.length < need) return;
      let data = buf.subarray(at + (masked ? 4 : 0), need);
      if (masked) {
        const m = buf.subarray(at, at + 4);
        data = Buffer.from(data);
        for (let i = 0; i < data.length; i += 1) data[i] ^= m[i & 3];
      }
      buf = buf.subarray(need);
      if (op === 0x8) { if (!closed) socket.write(frame(0x8, Buffer.alloc(0))); return end(); }
      if (op === 0x9) { socket.write(frame(0xa, data)); continue; }
      if (op === 0xa) continue;
      if (op === 0x1 || op === 0x2 || op === 0x0) {
        parts.push(data);
        if (!fin) continue;
        const text = Buffer.concat(parts).toString('utf8');
        parts = [];
        for (const f of onMsg) f(text);
      }
    }
  });
  socket.on('close', end);
  socket.on('error', end);

  return {
    send(text) { if (!closed) socket.write(frame(0x1, Buffer.from(text, 'utf8'))); },
    close() { if (!closed) { socket.write(frame(0x8, Buffer.alloc(0))); end(); } },
    onMessage(f) { onMsg.add(f); },
    onClose(f) { onEnd.add(f); },
    get closed() { return closed; },
  };
}
