import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';

const files = {
  '/i18n.js': 'text/javascript', '/catalog.js': 'text/javascript', '/server-text.js': 'text/javascript',
  '/actions.js': 'text/javascript', '/view.js': 'text/javascript', '/controls.js': 'text/javascript',
  '/markdown.js': 'text/javascript', '/highlight.js': 'text/javascript',
  '/': 'text/html; charset=utf-8', '/mobile.js': 'text/javascript', '/wire.js': 'text/javascript',
  '/mobile.css': 'text/css', '/sw.js': 'text/javascript', '/manifest.webmanifest': 'application/manifest+json',
  '/192.png': 'image/png', '/512.png': 'image/png',
};

// Only the reverse proxy terminates public TLS. No desktop assets, tokens, history or message logs.
export function createRelay({ origin, token } = {}) {
  if (origin?.startsWith('https:') && !/^[\w-]{32,128}$/.test(token ?? '')) {
    throw Error('Set ACVX_RELAY_TOKEN to a random 32–128 character base64url string');
  }
  const assets = new Map(Object.entries(files).map(([path, mime]) => [path, {
    mime, data: readFileSync(new URL('./public' + (path === '/' ? '/index.html' : path), import.meta.url)),
  }]));
  const server = createServer((req, res) => {
    const asset = assets.get(req.url);
    if (!asset || !['GET', 'HEAD'].includes(req.method)) return res.writeHead(404).end();
    res.writeHead(200, {
      'content-type': asset.mime, 'cache-control': 'no-cache', 'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'self'; img-src 'self' blob:; media-src blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; connect-src 'self' " +
        (origin ? origin.replace(/^http/, 'ws') : 'ws://127.0.0.1:* ws://localhost:*'),
    });
    res.end(asset.data);
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024, perMessageDeflate: false });
  const sockets = new Map();
  server.on('upgrade', (req, socket, head) => {
    const match = /^\/link\/([\w-]{43})\/(pc|phone)$/.exec(req.url);
    const expected = origin || 'http://127.0.0.1:' + server.address().port;
    if (!match || (req.headers.origin && req.headers.origin !== expected) || sockets.size >= 128) return socket.destroy();
    const [, room, side] = match;
    if (token && side === 'pc') {
      const auth = Buffer.from(req.headers.authorization ?? '');
      const expectedAuth = Buffer.from('Bearer ' + token);
      if (auth.length !== expectedAuth.length || !timingSafeEqual(auth, expectedAuth)) {
        return socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      }
    }
    if (token && side === 'phone' && !sockets.has(room + 'pc')) return socket.destroy();
    const id = room + side;
    const peer = room + (side === 'pc' ? 'phone' : 'pc');
    wss.handleUpgrade(req, socket, head, ws => {
      ws.on('error', () => ws.terminate());
      if (sockets.has(id)) return ws.close(1013);
      sockets.set(id, ws);
      ws.alive = true;
      ws.on('pong', () => { ws.alive = true; });
      let epoch = 0, count = 0, bytes = 0;
      ws.on('message', (data, binary) => {
        const second = Math.floor(Date.now() / 1000);
        if (second !== epoch) { epoch = second; count = bytes = 0; }
        bytes += data.length;
        if (binary || ++count > 16 || bytes > 3 * 1024 * 1024) return ws.terminate();
        const other = sockets.get(peer);
        if (other?.readyState === WebSocket.OPEN && other.bufferedAmount < 524288) other.send(data, { binary: false });
      });
      ws.on('close', () => {
        sockets.delete(id);
        if (side === 'pc') sockets.get(peer)?.close(1000);
      });
    });
  });
  const timer = setInterval(() => {
    for (const ws of sockets.values()) {
      if (!ws.alive) ws.terminate();
      else { ws.alive = false; ws.ping(); }
    }
  }, 25000);
  timer.unref();
  server.on('close', () => { clearInterval(timer); wss.close(); });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 8787);
  const origin = process.env.ACVX_ORIGIN || 'http://127.0.0.1:' + port;
  if (new URL(origin).origin !== origin || !(origin.startsWith('https://') || origin === 'http://127.0.0.1:' + port)) {
    throw Error('ACVX_ORIGIN must be an HTTPS origin without a trailing slash');
  }
  createRelay({ origin, token: process.env.ACVX_RELAY_TOKEN }).listen(port, '127.0.0.1', () => console.log('ACVX Relay on 127.0.0.1:' + port));
}
