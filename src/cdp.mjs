/*
 * acm drives a browser itself, over its remote-debugging port (Chrome DevTools Protocol):
 * list / open / close tabs, navigate, take screenshots, click, type, press keys, scroll.
 * Node's built-in WebSocket.
 */

const conns = new Map(); // ws url -> { ws, ready, pending, nextId, timer }

/*
 * Where a browser is reached:
 * - a number: an acm profile's remote-debugging port (HTTP /json endpoints + one socket per tab)
 * - { ws }: your everyday Chrome/Edge, opened to debugging in chrome://inspect. That server has no
 *   HTTP endpoints and asks you to allow every new connection, so acm keeps ONE browser socket
 *   open and reaches tabs through it (Target domain, flat sessions).
 */
const isWs = (pt) => typeof pt === 'object' && pt?.ws;
/*
 * - { ext }: a profile with acm's extension: tabs and DevTools commands go through the extension
 *   (chrome.debugger), no port, no prompt. Tabs are let go a minute after acm last used them,
 *   unless an agent's turn holds them.
 */
const isExt = (pt) => typeof pt === 'object' && pt?.ext;
let hub = null;
export function setExtHub(h) { hub = h; }
const extHeld = new Map(); // "id:tab" -> agents holding it
const extIdle = new Map(); // "id:tab" -> timer
function extTouch(id, tab) {
  const k = `${id}:${tab}`;
  clearTimeout(extIdle.get(k));
  extIdle.set(k, setTimeout(() => {
    extIdle.delete(k);
    if (!extHeld.get(k)) hub?.call(id, 'detach', { tabId: Number(tab) }).catch(() => {});
  }, 60_000));
  extIdle.get(k).unref?.();
}
export function holdExtTab(id, tab, on) {
  const k = `${id}:${tab}`;
  const n = (extHeld.get(k) ?? 0) + (on ? 1 : -1);
  if (n > 0) extHeld.set(k, n); else { extHeld.delete(k); extTouch(id, tab); }
}
const extTab = (t) => ({ id: String(t.tabId), title: t.title || t.url, url: t.url, active: t.active, opener: t.openerTabId == null ? null : String(t.openerTabId) });

async function http(port, path, method = 'GET') {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, { method, signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error(`Trình duyệt trả lỗi ${res.status}`);
  return res.json();
}

const pageOnly = (url) => !/^(devtools|chrome-extension|edge-extension|chrome|edge):/.test(url);

export async function listTabs(pt, { all = false } = {}) {
  if (isExt(pt)) return (await hub.call(pt.ext, 'tabs')).map(extTab);
  if (isWs(pt)) {
    const { targetInfos } = await send(pt.ws, 'Target.getTargets', {}, { keep: true });
    return targetInfos.filter((t) => t.type === 'page' && (all || pageOnly(t.url) || /#acm-/.test(t.url)))
      .map((t) => ({ id: t.targetId, title: t.title || t.url, url: t.url, context: t.browserContextId }));
  }
  const list = await http(pt, '/json/list');
  return list.filter((t) => t.type === 'page' && pageOnly(t.url))
    .map((t) => ({ id: t.id, title: t.title || t.url, url: t.url, ws: t.webSocketDebuggerUrl }));
}

export async function newTab(pt, url = 'about:blank', { context } = {}) {
  if (isExt(pt)) return extTab(await hub.call(pt.ext, 'create', { url }));
  if (isWs(pt)) {
    // in one profile of your everyday browser: its browser context; opened without stealing focus
    const { targetId } = await send(pt.ws, 'Target.createTarget', { url, background: true, ...(context ? { browserContextId: context } : {}) }, { keep: true });
    return { id: targetId, title: url, url };
  }
  const t = await http(pt, `/json/new?${encodeURIComponent(url)}`, 'PUT');
  return { id: t.id, title: t.title, url: t.url };
}
export async function closeTab(pt, id) {
  if (isExt(pt)) { await hub.call(pt.ext, 'close', { tabId: Number(id) }); return true; }
  if (isWs(pt)) { await send(pt.ws, 'Target.closeTarget', { targetId: id }, { keep: true }); return true; }
  await fetch(`http://127.0.0.1:${pt}/json/close/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(4000) });
  return true;
}
export async function activateTab(pt, id) {
  if (isExt(pt)) { await hub.call(pt.ext, 'activate', { tabId: Number(id) }); return true; }
  if (isWs(pt)) { await send(pt.ws, 'Target.activateTarget', { targetId: id }, { keep: true }); return true; }
  await fetch(`http://127.0.0.1:${pt}/json/activate/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(4000) });
  return true;
}

function connect(wsUrl, keep) {
  let c = conns.get(wsUrl);
  if (c && c.ws.readyState <= 1) return c;
  const ws = new WebSocket(wsUrl);
  c = { ws, pending: new Map(), nextId: 1, timer: null, keep, sessions: new Map(), raw: new Map(), listeners: new Set() };
  c.ready = new Promise((resolve, reject) => {
    // your everyday browser shows an "Allow remote debugging?" prompt first: give it time
    const t = setTimeout(() => { reject(new Error(keep ? 'Trình duyệt chưa cho phép: bấm "Cho phép" (Allow) trong cửa sổ trình duyệt rồi thử lại' : 'Không kết nối được tới tab')); ws.close(); }, keep ? 60_000 : 8000);
    ws.addEventListener('open', () => { clearTimeout(t); resolve(); }, { once: true });
    ws.addEventListener('error', () => { clearTimeout(t); reject(new Error(keep ? 'Không nối được trình duyệt (bị từ chối hoặc đã tắt)' : 'Không kết nối được tới tab')); }, { once: true });
  });
  c.ready.catch(() => {});
  ws.addEventListener('message', (ev) => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    if (m.id && c.raw.has(m.id)) { const f = c.raw.get(m.id); c.raw.delete(m.id); f(m); return; }
    if (!m.id) for (const f of c.listeners) f(m); // events, for the relay
    if (m.method === 'Target.detachedFromTarget') {
      for (const [tid, sid] of c.sessions) if (sid === m.params?.sessionId) c.sessions.delete(tid);
      return;
    }
    const p = m.id && c.pending.get(m.id);
    if (!p) return;
    c.pending.delete(m.id);
    if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result);
  });
  ws.addEventListener('close', () => {
    if (conns.get(wsUrl) === c) conns.delete(wsUrl);
    for (const p of c.pending.values()) p.reject(new Error(keep ? 'Mất kết nối tới trình duyệt' : 'Tab đã đóng'));
    for (const f of c.listeners) f({ method: '__closed' });
  });
  conns.set(wsUrl, c);
  return c;
}

async function send(wsUrl, method, params = {}, { keep = false, sessionId } = {}) {
  const c = connect(wsUrl, keep);
  await c.ready;
  clearTimeout(c.timer);
  // tab sockets close after a quiet minute; the everyday-browser socket stays (a reconnect asks you again)
  if (!c.keep) c.timer = setTimeout(() => c.ws.close(), 60_000);
  const id = c.nextId++;
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { c.pending.delete(id); reject(new Error(`${method}: quá thời gian`)); }, 15_000);
    c.pending.set(id, { resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } });
    c.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
}

/** A sender for one tab's commands, plus what the tab shows. */
async function tabSender(pt, id) {
  if (isExt(pt)) {
    const t = (await listTabs(pt)).find((x) => x.id === String(id));
    if (!t) throw new Error('Không tìm thấy tab (có thể đã đóng)');
    extTouch(pt.ext, t.id);
    return { s: (method, params) => hub.call(pt.ext, 'cdp', { tabId: Number(t.id), method, params }), url: t.url, title: t.title };
  }
  if (isWs(pt)) {
    const t = (await listTabs(pt)).find((x) => x.id === id);
    if (!t) throw new Error('Không tìm thấy tab (có thể đã đóng)');
    const c = connect(pt.ws, true);
    const attach = async () => {
      const { sessionId } = await send(pt.ws, 'Target.attachToTarget', { targetId: id, flatten: true }, { keep: true });
      c.sessions.set(id, sessionId);
      return sessionId;
    };
    const s = async (method, params) => {
      const sid = c.sessions.get(id) ?? await attach();
      try { return await send(pt.ws, method, params, { keep: true, sessionId: sid }); } catch (e) {
        if (!/session/i.test(e.message)) throw e;
        return send(pt.ws, method, params, { keep: true, sessionId: await attach() });
      }
    };
    return { s, url: t.url, title: t.title };
  }
  const t = (await listTabs(pt)).find((x) => x.id === id);
  if (!t?.ws) throw new Error('Không tìm thấy tab (có thể đã đóng)');
  return { s: (method, params) => send(t.ws, method, params), url: t.url, title: t.title };
}

/**
 * The everyday-browser connection, for the relay that lets agents share it (so the browser asks
 * you once): send a raw message and get its reply, hear every event, see acm's own sessions.
 */
export async function upstream(pt) {
  const c = connect(pt.ws, true);
  await c.ready;
  return {
    send(msg, onReply) { const id = c.nextId++; c.raw.set(id, onReply); c.ws.send(JSON.stringify({ ...msg, id })); return id; },
    listen(f) { c.listeners.add(f); return () => c.listeners.delete(f); },
    paneSessions: () => new Set(c.sessions.values()),
    get open() { return c.ws.readyState === 1; },
  };
}

/** Drop the everyday-browser connection (e.g. you turned it off in acm). */
export function disconnect(pt) {
  if (isWs(pt)) conns.get(pt.ws)?.ws.close();
}

/** JPEG of the visible part of the tab, plus its size in CSS pixels (for mapping clicks). */
export async function screenshot(pt, id, { quality = 70 } = {}) {
  const t = await tabSender(pt, id);
  const m = await t.s('Page.getLayoutMetrics');
  const vp = m.cssVisualViewport ?? m.layoutViewport;
  const shot = await t.s('Page.captureScreenshot', { format: 'jpeg', quality, fromSurface: true });
  return { data: shot.data, w: Math.round(vp.clientWidth), h: Math.round(vp.clientHeight), url: t.url, title: t.title };
}

const KEYS = {
  Enter: [13, 'Enter', '\r'], Backspace: [8, 'Backspace'], Tab: [9, 'Tab'], Escape: [27, 'Escape'], Delete: [46, 'Delete'],
  ArrowLeft: [37, 'ArrowLeft'], ArrowUp: [38, 'ArrowUp'], ArrowRight: [39, 'ArrowRight'], ArrowDown: [40, 'ArrowDown'],
  Home: [36, 'Home'], End: [35, 'End'], PageUp: [33, 'PageUp'], PageDown: [34, 'PageDown'],
};
const MOD = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };

/** One action on a tab: navigate | back | forward | reload | click | type | key | scroll. */
export async function act(pt, id, a) {
  const { s } = await tabSender(pt, id);
  switch (a.action) {
    case 'navigate': {
      let url = String(a.url ?? '').trim();
      if (!url) throw new Error('Thiếu địa chỉ');
      if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = /^[^\s]+\.[^\s]+$/.test(url) ? `https://${url}` : `https://www.google.com/search?q=${encodeURIComponent(url)}`;
      if (!/^(https?|about|file):/i.test(url)) throw new Error('Chỉ mở được địa chỉ http(s)');
      await s('Page.navigate', { url });
      return { url };
    }
    case 'back':
    case 'forward': {
      const h = await s('Page.getNavigationHistory');
      const e = h.entries[h.currentIndex + (a.action === 'back' ? -1 : 1)];
      if (e) await s('Page.navigateToHistoryEntry', { entryId: e.id });
      return { ok: Boolean(e) };
    }
    case 'reload': await s('Page.reload', {}); return { ok: true };
    case 'click': {
      const x = Number(a.x); const y = Number(a.y);
      const modifiers = (a.mods ?? []).reduce((n, k) => n | (MOD[k] ?? 0), 0);
      await s('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await s('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: a.button ?? 'left', clickCount: a.count ?? 1, modifiers });
      await s('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: a.button ?? 'left', clickCount: a.count ?? 1, modifiers });
      return { ok: true };
    }
    case 'scroll':
      await s('Input.dispatchMouseEvent', { type: 'mouseWheel', x: Number(a.x) || 10, y: Number(a.y) || 10, deltaX: Number(a.dx) || 0, deltaY: Number(a.dy) || 0 });
      return { ok: true };
    case 'type':
      await s('Input.insertText', { text: String(a.text ?? '').slice(0, 10_000) });
      return { ok: true };
    case 'key': {
      const k = KEYS[a.key];
      const modifiers = (a.mods ?? []).reduce((n, m) => n | (MOD[m] ?? 0), 0);
      if (!k && !(modifiers && /^[a-z]$/i.test(a.key ?? ''))) throw new Error('Phím không hỗ trợ');
      const [code, key, text] = k ?? [a.key.toUpperCase().charCodeAt(0), a.key];
      await s('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, code: k ? key : `Key${a.key.toUpperCase()}`, windowsVirtualKeyCode: code, text, modifiers });
      await s('Input.dispatchKeyEvent', { type: 'keyUp', key, code: k ? key : `Key${a.key.toUpperCase()}`, windowsVirtualKeyCode: code, modifiers });
      return { ok: true };
    }
    default:
      throw new Error('Thao tác không hỗ trợ');
  }
}
