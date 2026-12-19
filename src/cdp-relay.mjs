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
 * - the URL carries a random token that works during a turn of its chat only: between turns every
 *   connection is cut and new ones are refused. An agent process kept for the chat's next message
 *   (runners.mjs) started with that URL, so the next turn gets the same token; it is gone for good
 *   when that process ends, or the chat changes browser or is deleted
 * - the pages the agent acts on show what it does (browser-overlay.mjs); taken off when it leaves
 */
import { randomBytes } from 'node:crypto';

import { createPageOverlay } from './browser-overlay.mjs';

import { upstream } from './cdp.mjs';
import { serveExtAgent } from './ext-cdp.mjs';
import { acceptWebSocket } from './ws-server.mjs';

const REFUSED = /^(Browser\.(close|crash|crashGpuProcess)|Storage\.(getCookies|setCookies|clearCookies)|Target\.disposeBrowserContext)$/;

export function createRelay({ hub = null } = {}) {
  const tokens = new Map(); // token -> { pt, workTab, key, active, turn, stale, clients: Set, holders: Set }
  const tokenOf = new Map(); // key (chat id) -> its token
  const byUpstream = new Map(); // ws url -> number of agents connected

  /** A turn starts: the token for its agent. `key`: the chat, whose kept process may hold one already. */
  function open(pt, { workTab = null, key = null } = {}) {
    const had = key && tokenOf.get(key);
    const old = had && tokens.get(had);
    if (old && !old.active && !old.stale && old.pt.ws === pt.ws && old.pt.ext === pt.ext) {
      old.active = true;
      old.turn += 1;
      old.workTab = workTab;
      return had;
    }
    if (old) revoke(had);
    const token = randomBytes(24).toString('hex');
    tokens.set(token, { pt, workTab, key, active: true, turn: 1, stale: false, clients: new Set(), holders: new Set() });
    if (key) tokenOf.set(key, token);
    return token;
  }
  function cut(t) {
    t.active = false;
    for (const cl of [...t.clients]) cl.close();
  }
  function revoke(token) {
    const t = tokens.get(token);
    if (!t) return;
    tokens.delete(token);
    if (tokenOf.get(t.key) === token) tokenOf.delete(t.key);
    cut(t);
  }
  /** The turn is over: nothing gets through any more; the token stays only for a process kept with it. */
  function endTurn(token) {
    const t = tokens.get(token);
    if (!t) return;
    cut(t);
    if (t.stale || !t.holders.size) revoke(token);
  }
  /** `holder` (an agent process) is kept for the next message. */
  function keep(token, holder) { tokens.get(token)?.holders.add(holder); }
  /** It is in use again or has ended. */
  function release(token, holder) {
    const t = tokens.get(token);
    if (t?.holders.delete(holder) && !t.active && !t.holders.size) revoke(token);
  }
  /** The chat has another browser now, or is gone: a turn that runs keeps its browser to the end. */
  function forget(key) {
    const token = tokenOf.get(key);
    const t = tokens.get(token);
    if (!t) return;
    t.stale = true;
    if (!t.active) revoke(token);
  }

  async function handle(req, socket, token) {
    socket.on('error', () => {}); // one refused here may be reset by the other side: not a reason to crash
    const t = tokens.get(token);
    if (!t?.active) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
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
    const { turn } = t;
    let up;
    try { up = await upstream(t.pt); } catch (e) { socket.end(`HTTP/1.1 502 Bad Gateway\r\n\r\n${e.message}`); return; }
    if (!t.active || t.turn !== turn) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; } // the turn ended meanwhile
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
        if (ws.closed) return; // cut while this waited for its overlay step
        try {
          up.send(rest, (reply) => { const { id: _u, ...r } = reply; ws.send(JSON.stringify({ ...r, id })); ov?.after(m.method); });
        } catch { ws.close(); }
      };
      queue = queue.then(() => (ov ? ov.before(m.method, m.params) : null)).catch(() => {}).then(go);
    });

    ws.onClose(async () => {
      stop();
      t.clients.delete(ws);
      byUpstream.set(t.pt.ws, (byUpstream.get(t.pt.ws) ?? 1) - 1);
      if (!up.open) return;
      // the overlay off the agent's pages first, while its sessions are still attached
      await Promise.all([...pages.values()].filter(Boolean).map((o) => o.end()));
      if (!up.open) return;
      const noop = () => {};
      if (byUpstream.get(t.pt.ws) <= 0) { // counted now: the chat's next turn may have connected meanwhile
        // what puppeteer switched on browser-wide: off again, or new tabs would wait for it
        up.send({ method: 'Target.setAutoAttach', params: { autoAttach: false, waitForDebuggerOnStart: false, flatten: true } }, noop);
        up.send({ method: 'Target.setDiscoverTargets', params: { discover: false } }, noop);
      }
      const pane = up.paneSessions();
      for (const s of sessions) if (!pane.has(s)) up.send({ method: 'Target.detachFromTarget', params: { sessionId: s } }, noop);
    });
  }

  return { open, endTurn, keep, release, forget, revoke, handle };
}
