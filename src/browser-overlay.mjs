/*
 * What you see while an agent drives a browser tab: an orange frame around the page, a bar at
 * the top ("acm đang điều khiển trình duyệt · đang bấm…"), the agent's own mouse pointer that
 * glides to where it clicks (a ripple shows the click), a box around the field it types into.
 *
 * Drawn inside the page (a closed shadow root at the top of <html>): it takes no clicks
 * (pointer-events: none), is hidden from accessibility snapshots (aria-hidden) and from the
 * agent's screenshots (hidden just for the capture), and uses only CSSOM / Web Animations, so a
 * page's Content-Security-Policy does not block it. Re-drawn on every page the tab opens during
 * the turn; removed when the agent's turn ends. Off: ACM_BROWSER_OVERLAY=off.
 *
 * The relay calls before() with each DevTools command the agent sends to a page and waits for it
 * (bounded) before passing the command on: a mouse move waits until the drawn pointer arrives.
 */

/* ---------------- in the page (serialized: must stay self-contained) ---------------- */
function pageOverlay() {
  if (window.top !== window) return;
  if (window.__acmOverlay) { window.__acmOverlay.ensure(); return; }
  const ORANGE = '#f97316';
  const css = (el, s) => { el.style.cssText = s; return el; };
  const mk = (tag, s) => css(document.createElement(tag), s);
  const visible = () => document.visibilityState !== 'hidden';
  const frame2 = () => new Promise((r) => {
    if (!visible()) { r(); return; }
    const t = setTimeout(r, 120);
    requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); r(); }));
  });

  const host = document.createElement('acm-overlay');
  host.setAttribute('aria-hidden', 'true');
  css(host, 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;display:block;contain:strict;');
  const root = host.attachShadow({ mode: 'closed' });
  const border = mk('div', `position:fixed;inset:0;border:3px solid ${ORANGE};box-shadow:inset 0 0 22px rgba(249,115,22,.30);box-sizing:border-box;pointer-events:none;`);
  const bar = mk('div', 'position:fixed;top:10px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:8px;padding:6px 14px;border-radius:999px;background:rgba(24,24,27,.9);color:#fafafa;font:500 12.5px/1.35 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.28);white-space:nowrap;max-width:min(80vw,640px);overflow:hidden;text-overflow:ellipsis;pointer-events:none;');
  const dot = mk('span', `width:8px;height:8px;border-radius:50%;background:${ORANGE};flex:none;`);
  const label = mk('span', 'overflow:hidden;text-overflow:ellipsis;');
  bar.append(dot, label);
  const focusBox = mk('div', `position:fixed;display:none;border:2px solid ${ORANGE};border-radius:6px;box-shadow:0 0 0 4px rgba(249,115,22,.18);pointer-events:none;transition:all .12s ease-out;`);
  const ns = 'http://www.w3.org/2000/svg';
  const pointer = mk('div', 'position:fixed;left:0;top:0;display:none;pointer-events:none;will-change:transform;');
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '26'); svg.setAttribute('height', '30'); svg.setAttribute('viewBox', '0 0 26 30');
  const arrow = document.createElementNS(ns, 'path');
  arrow.setAttribute('d', 'M3 2 L3 24 L9 18.5 L13 27.5 L17 25.8 L13 17 L21 17 Z');
  arrow.setAttribute('fill', '#ffffff'); arrow.setAttribute('stroke', '#18181b'); arrow.setAttribute('stroke-width', '1.6'); arrow.setAttribute('stroke-linejoin', 'round');
  svg.append(arrow);
  css(svg, 'position:absolute;left:-3px;top:-2px;filter:drop-shadow(0 2px 3px rgba(0,0,0,.35));');
  const halo = mk('div', `position:absolute;left:-14px;top:-14px;width:28px;height:28px;border-radius:50%;border:2px solid ${ORANGE};background:rgba(249,115,22,.12);box-sizing:border-box;`);
  const tag = mk('div', `position:absolute;left:18px;top:22px;padding:1px 6px;border-radius:6px;background:${ORANGE};color:#fff;font:600 11px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;`);
  tag.textContent = 'ACVX';
  pointer.append(halo, svg, tag);
  root.append(border, focusBox, pointer, bar);

  let pos = null;
  let idle = null;
  let moving = 0;
  const place = (x, y) => { pos = { x, y }; pointer.style.display = 'block'; pointer.style.transform = `translate(${x}px, ${y}px)`; };
  function status(text, { linger = 1600 } = {}) {
    label.textContent = `ACVX đang điều khiển trình duyệt · ${text}`;
    clearTimeout(idle);
    idle = setTimeout(() => { label.textContent = 'ACVX đang điều khiển trình duyệt · đang nghĩ bước tiếp theo'; focusBox.style.display = 'none'; }, linger);
  }
  function ensure() {
    if (host.isConnected) return;
    const at = document.documentElement;
    if (at) { at.append(host); return; }
    new MutationObserver((_, o) => { if (document.documentElement) { o.disconnect(); ensure(); } }).observe(document, { childList: true });
  }
  const api = {
    ensure,
    status: (text) => { ensure(); status(text); },
    /** glide from where the pointer is (or from fx, fy) to x, y on a slight curve, ease in and out */
    move(fx, fy, x, y, ms, text) {
      ensure();
      if (text) status(text);
      // first time on a page: come in from a corner away from the target, so the glide is seen
      const corner = () => {
        const far = (a, b) => (Math.hypot(a.x - x, a.y - y) >= Math.hypot(b.x - x, b.y - y) ? a : b);
        return far({ x: innerWidth * 0.86, y: innerHeight * 0.84 }, { x: innerWidth * 0.14, y: innerHeight * 0.84 });
      };
      const from = pos ?? (Number.isFinite(fx) && Number.isFinite(fy) ? { x: fx, y: fy } : corner());
      const dist = Math.hypot(x - from.x, y - from.y);
      if (!visible() || dist < 2 || !(ms > 0)) { place(x, y); return Promise.resolve(); }
      // a hand's pace: slow enough to follow, longer for longer ways
      ms = Math.round(Math.min(1000, Math.max(420, 300 + dist * 0.6)));
      const run = ++moving;
      // bend sideways a little, like a hand does
      const bend = Math.min(80, dist * 0.18) * (((x + y) & 1) ? 1 : -1);
      const cx = (from.x + x) / 2 - ((y - from.y) / dist) * bend;
      const cy = (from.y + y) / 2 + ((x - from.x) / dist) * bend;
      const t0 = performance.now();
      return new Promise((resolve) => {
        const end = setTimeout(() => { if (run === moving) place(x, y); resolve(); }, ms + 250);
        const step = (now) => {
          if (run !== moving) { clearTimeout(end); resolve(); return; }
          const k = Math.min(1, (now - t0) / ms);
          const e = k < 0.5 ? 4 * k * k * k : 1 - ((-2 * k + 2) ** 3) / 2;
          const u = 1 - e;
          place(u * u * from.x + 2 * u * e * cx + e * e * x, u * u * from.y + 2 * u * e * cy + e * e * y);
          if (k < 1) requestAnimationFrame(step); else { clearTimeout(end); resolve(); }
        };
        requestAnimationFrame(step);
      });
    },
    press(x, y, text) {
      ensure();
      status(text);
      place(x, y);
      const ring = mk('div', `position:fixed;left:${x - 18}px;top:${y - 18}px;width:36px;height:36px;border-radius:50%;border:2px solid ${ORANGE};background:rgba(249,115,22,.25);box-sizing:border-box;pointer-events:none;`);
      root.insertBefore(ring, pointer);
      const a = ring.animate([{ transform: 'scale(.35)', opacity: 0.9 }, { transform: 'scale(1.9)', opacity: 0 }], { duration: 520, easing: 'ease-out' });
      a.onfinish = () => ring.remove();
      setTimeout(() => ring.remove(), 900);
      halo.animate([{ transform: 'scale(1)' }, { transform: 'scale(.7)' }, { transform: 'scale(1)' }], { duration: 220 });
    },
    typing(text) {
      ensure();
      status(text);
      let el = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      if (!el || el === document.body || el === document.documentElement) { focusBox.style.display = 'none'; return; }
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) return;
      Object.assign(focusBox.style, { display: 'block', left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
      // the pointer goes to the field being typed in (when it is not there already)
      const inside = pos && pos.x >= r.left && pos.x <= r.right && pos.y >= r.top && pos.y <= r.bottom;
      if (!inside) api.move(null, null, Math.round(r.left + Math.min(28, r.width / 2)), Math.round(r.top + r.height / 2), 1, '');
    },
    hide() { host.style.display = 'none'; return frame2(); },
    show() { host.style.display = 'block'; },
    remove() { clearTimeout(idle); moving += 1; host.remove(); delete window.__acmOverlay; },
  };
  Object.defineProperty(window, '__acmOverlay', { value: api, configurable: true, enumerable: false });
  status('đang bắt đầu');
  ensure();
}

export const PAGE_SCRIPT = `(${pageOverlay.toString()})();`;

/* ---------------- in acm ---------------- */

export const overlayOff = (env = process.env) => /^(off|0|false|no)$/i.test(String(env.ACM_BROWSER_OVERLAY ?? '').trim());

const within = (p, ms) => Promise.race([Promise.resolve(p).catch(() => {}), new Promise((r) => { const t = setTimeout(r, ms); t.unref?.(); })]);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
const hostOf = (url) => { try { const u = new URL(url); return u.host || u.protocol.replace(':', ''); } catch { return String(url ?? '').slice(0, 60); } };

/** The commands that show something: whatever else the agent sends passes straight on. */
export function overlayWants(method) {
  return /^(Input\.(dispatchMouseEvent|dispatchKeyEvent|insertText|imeSetComposition|dispatchDragEvent|dispatchTouchEvent)|Page\.(navigate|reload|navigateToHistoryEntry|captureScreenshot)|Accessibility\.getFullAXTree|DOMSnapshot\.captureSnapshot)$/.test(method);
}

/**
 * The overlay of one page the agent drives. send(method, params) -> Promise of the result, on
 * that page's DevTools session. Nothing is drawn until the agent acts on the page.
 */
export function createPageOverlay(send, { env = process.env } = {}) {
  if (overlayOff(env)) return { before: async () => {}, after: () => {}, end: async () => {}, wants: () => false };
  let installed = false;
  let scriptId = null;
  let last = null; // where the pointer is, in the page's CSS pixels
  let typedAt = 0;
  const call = (expr) => send('Runtime.evaluate', { expression: `${PAGE_SCRIPT}\nvoid 0;${expr}`, awaitPromise: true, returnByValue: true });
  const js = (v) => JSON.stringify(v);

  async function install() {
    if (installed) return;
    installed = true;
    // drawn again on each page this tab opens during the turn
    const r = await within(send('Page.addScriptToEvaluateOnNewDocument', { source: PAGE_SCRIPT }), 1500);
    scriptId = r?.identifier ?? null;
  }

  async function before(method, p = {}) {
    if (!overlayWants(method)) return;
    await install();
    if (method === 'Input.dispatchMouseEvent') {
      const x = num(p.x); const y = num(p.y);
      if (x == null || y == null) return;
      if (p.type === 'mouseMoved' || (p.type === 'mousePressed' && (!last || last.x !== x || last.y !== y))) {
        const from = last;
        const dist = from ? Math.hypot(x - from.x, y - from.y) : 300;
        const ms = Math.round(Math.min(1000, Math.max(420, 300 + dist * 0.6)));
        last = { x, y };
        await within(call(`window.__acmOverlay.move(${js(from?.x ?? null)},${js(from?.y ?? null)},${x},${y},${ms},${js(p.buttons ? 'đang kéo' : 'đang di chuột')})`), 1700);
      }
      if (p.type === 'mousePressed') {
        last = { x, y };
        await within(call(`window.__acmOverlay.press(${x},${y},${js((p.clickCount ?? 1) > 1 ? 'đang bấm đúp' : p.button === 'right' ? 'đang bấm chuột phải' : 'đang bấm')})`), 600);
      } else if (p.type === 'mouseWheel') {
        last = { x, y };
        within(call(`window.__acmOverlay.move(null,null,${x},${y},0,'đang cuộn trang')`), 600);
      }
      return;
    }
    if (/^Input\.(dispatchKeyEvent|insertText|imeSetComposition)$/.test(method)) {
      // one update per burst of keys: typing stays as fast as before
      if (Date.now() - typedAt < 350) return;
      typedAt = Date.now();
      within(call(`window.__acmOverlay.typing(${js(p.key === 'Enter' ? 'đang nhấn Enter' : 'đang gõ')})`), 600);
      return;
    }
    if (method === 'Page.captureScreenshot') {
      // the agent sees the page, not acm's drawing
      await within(call('window.__acmOverlay.hide()'), 800);
      return;
    }
    const text = method === 'Page.navigate' ? `đang mở ${hostOf(p.url)}`
      : method === 'Page.reload' ? 'đang tải lại trang'
        : method === 'Page.navigateToHistoryEntry' ? 'đang quay lại trang trước'
          : /^Input\.dispatch(Drag|Touch)Event$/.test(method) ? 'đang kéo thả'
            : 'đang đọc trang';
    await within(call(`window.__acmOverlay.status(${js(text)})`), 600);
  }

  function after(method) {
    if (method === 'Page.captureScreenshot' && installed) within(call("window.__acmOverlay.show();window.__acmOverlay.status('đang xem trang')"), 800);
  }

  /** The turn is over: take the overlay off the page and stop drawing it on new pages. */
  async function end() {
    if (!installed) return;
    installed = false;
    await within(Promise.all([
      send('Runtime.evaluate', { expression: 'window.__acmOverlay && window.__acmOverlay.remove()' }),
      scriptId ? send('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptId }) : null,
    ]), 1500);
  }

  return { before, after, end, wants: overlayWants };
}
