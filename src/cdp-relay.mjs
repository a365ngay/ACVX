/*
 * Relay between an agent's browser tools (chrome-devtools-mcp) and your everyday browser.
 *
 * Your browser asks "Allow remote debugging?" for every new connection. acm already holds one
 * allowed connection, so an agent's turn connects to acm instead (ws://127.0.0.1:<acm>/cdp/<token>)
 * and its messages travel over that connection: you allow once per browser session, not per turn.
 *
 * - message ids are remapped so acm and several agents can share the connection
 * - a few browser-wide commands that touch all your data are refused (close the browser,
 *   read or change every cookie, delete a profile)
 * - when the agent leaves, what it switched on browser-wide (auto-attach that pauses new tabs
 *   until a debugger resumes them, target discovery) is switched off and its sessions detached,
 *   so your new tabs never hang
 * - the URL carries a random token that is valid for one turn only
 * - the pages the agent acts on show what it does (browser-overlay.mjs); taken off when it leaves
 */
import { randomBytes } from 'node:crypto';

import { createPageOverlay } from './browser-overlay.mjs';

import { upstream } from './cdp.mjs';
import { serveExtAgent } from './ext-cdp.mjs';
import { acceptWebSocket } from './ws-server.mjs';

const REFUSED = /^(Browser\.(close|crash|crashGpuProcess)|Storage\.(getCookies|setCookies|clearCookies)|Target\.disposeBrowserContext)$/;

export function createRelay({ hub = null } = {}) {
  const tokens = new Map(); // token -> { pt, clients: Set }
  const byUpstream = new Map(); // ws url -> number of agents connected

  function open(pt, { workTab = null } = {}) {
    const token = randomBytes(24).toString('hex');
    tokens.set(token, { pt, workTab, clients: new Set() });
    return token;
  }
  function revoke(token) {
    const t = tokens.get(token);
    if (!t) return;
    tokens.delete(token);
    for (const cl of t.clients) cl.close();
  }

  async function handle(req, socket, token) {
    const t = tokens.get(token);
    if (!t) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
    if (t.pt.ext) {
      // a profile with acm's extension: acm plays the browser, showing only the chat's tabs
      if (!hub?.connected(t.pt.ext)) { socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); return; }
      const ws = acceptWebSocket(req, socket);
      if (!ws) return;
      t.clients.add(ws);
      ws.onClose(() => t.clients.delete(ws));
      serveExtAgent(ws, hub, t.pt.ext, { workTab: t.workTab });
      return;
    }
    let up;
    try { up = await upstream(t.pt); } catch (e) { socket.end(`HTTP/1.1 502 Bad Gateway\r\n\r\n${e.message}`); return; }
    const ws = acceptWebSocket(req, socket);
    if (!ws) return;
    t.clients.add(ws);
    byUpstream.set(t.pt.ws, (byUpstream.get(t.pt.ws) ?? 0) + 1);
    const sessions = new Set(); // sessions this agent may own (to detach when it leaves)
    const pages = new Map(); // page session -> its overlay (made when the agent first acts there)
    const onSession = (sid) => (method, params) => new Promise((resolve, reject) => {
      if (!up.open) { reject(new Error('closed')); return; }
      up.send({ method, params, sessionId: sid }, (r) => (r.error ? reject(new Error(r.error.message)) : resolve(r.result)));
    });
    let queue = Promise.resolve(); // commands go on in the order sent, after their overlay step

    const stop = up.listen((m) => {
      if (m.method === '__closed') { ws.close(); return; }
      const pane = up.paneSessions();
      if (m.sessionId && pane.has(m.sessionId)) return; // acm's own pane traffic
      if (m.method === 'Target.attachedToTarget' && !pane.has(m.params?.sessionId)) {
        sessions.add(m.params.sessionId);
        if (m.params.targetInfo?.type === 'page') pages.set(m.params.sessionId, null);
      }
      if (m.method === 'Target.detachedFromTarget') { sessions.delete(m.params?.sessionId); pages.delete(m.params?.sessionId); }
      ws.send(JSON.stringify(m));
    });

    ws.onMessage((text) => {
      let m;
      try { m = JSON.parse(text); } catch { return; }
      if (typeof m.id !== 'number' || typeof m.method !== 'string') return;
      if (!m.sessionId && REFUSED.test(m.method)) {
        ws.send(JSON.stringify({ id: m.id, error: { code: -32000, message: `acm không cho phép ${m.method} trên trình duyệt hằng ngày của bạn` } }));
        return;
      }
      const { id, ...rest } = m;
      let ov = null;
      if (m.sessionId && pages.has(m.sessionId)) {
        ov = pages.get(m.sessionId);
        if (!ov) { ov = createPageOverlay(onSession(m.sessionId)); pages.set(m.sessionId, ov); }
        if (!ov.wants(m.method)) ov = null;
      }
      const go = () => {
        try {
          up.send(rest, (reply) => { const { id: _u, ...r } = reply; ws.send(JSON.stringify({ ...r, id })); ov?.after(m.method); });
        } catch { ws.close(); }
      };
      queue = queue.then(() => (ov ? ov.before(m.method, m.params) : null)).catch(() => {}).then(go);
    });

    ws.onClose(async () => {
      stop();
      t.clients.delete(ws);
      const left = (byUpstream.get(t.pt.ws) ?? 1) - 1;
      byUpstream.set(t.pt.ws, left);
      if (!up.open) return;
      // the overlay off the agent's pages first, while its sessions are still attached
      await Promise.all([...pages.values()].filter(Boolean).map((o) => o.end()));
      if (!up.open) return;
      const noop = () => {};
      if (left <= 0) {
        // what puppeteer switched on browser-wide: off again, or new tabs would wait for it
        up.send({ method: 'Target.setAutoAttach', params: { autoAttach: false, waitForDebuggerOnStart: false, flatten: true } }, noop);
        up.send({ method: 'Target.setDiscoverTargets', params: { discover: false } }, noop);
      }
      const pane = up.paneSessions();
      for (const s of sessions) if (!pane.has(s)) up.send({ method: 'Target.detachFromTarget', params: { sessionId: s } }, noop);
    });
  }

  return { open, revoke, handle };
}
