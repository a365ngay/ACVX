import { tr } from './i18n.js';
/*
 * Panel layout: the left sidebar and the right accounts rail can each be
 *   - pinned open  (docked, takes space),
 *   - closed       (no space),
 *   - unpinned     (no space; slides over the chat when opened, from its button, a hover on the
 *                   window edge or a shortcut, and hides again when you move away / click elsewhere).
 * Widths are dragged with the handle on the panel edge. The reading column can be normal or wide.
 * Everything is remembered in localStorage.
 *
 * Narrow windows (<= 900px) always use the panels as drawers over the chat, without touching the
 * saved pin state: a button (or Ctrl+B / Ctrl+Alt+B) opens one, Escape, the scrim or the close button
 * shuts it and focus goes back to where it was. Only one drawer is open at a time.
 */

const KEY = 'acm.layout';
const LIMITS = { side: [220, 520], rail: [260, 560] };
const DEFAULT = { side: { pinned: true, open: true, w: 300 }, rail: { pinned: true, open: true, w: 320 }, wide: false };
const NARROW = '(max-width: 900px)';
// The chat column never gets narrower than this: pinned panels that would squeeze it (an open file /
// browser pane, a 1024px window) slide over the chat instead, without touching the saved pin state.
const MIN_MAIN = 480;
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])';

export function initLayout({ icon }) {
  const app = document.querySelector('.app');
  let L;
  try { L = { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { L = structuredClone(DEFAULT); }
  for (const k of ['side', 'rail']) L[k] = { ...DEFAULT[k], ...(L[k] ?? {}) };
  // First run on a small window: keep the rail out of the way.
  if (!localStorage.getItem(KEY) && innerWidth < 1200) L.rail = { ...L.rail, pinned: false, open: false };

  const mq = matchMedia(NARROW);
  const narrow = () => mq.matches;
  const squeezed = { side: false, rail: false }; // pinned, but shown as a drawer for lack of room
  const pinned = (k) => L[k].pinned && !narrow() && !squeezed[k]; // docked takes space; never on a narrow window
  function fit() {
    const before = `${squeezed.side}|${squeezed.rail}`;
    squeezed.side = squeezed.rail = false;
    if (!narrow()) {
      const viewer = app.classList.contains('viewer-open') ? (parseFloat(getComputedStyle(app).getPropertyValue('--viewer-w')) || 560) : 0;
      let free = innerWidth - viewer - (L.side.pinned && L.side.open ? L.side.w : 0) - (L.rail.pinned && L.rail.open ? L.rail.w : 0);
      if (free < MIN_MAIN && L.rail.pinned && L.rail.open) { squeezed.rail = true; free += L.rail.w; }
      if (free < MIN_MAIN && L.side.pinned && L.side.open) squeezed.side = true;
    }
    // a panel that just went back to docked must not stay flagged as an open drawer
    if (before !== `${squeezed.side}|${squeezed.rail}`) for (const k of ['side', 'rail']) if (pinned(k)) floatOpen[k] = false;
  }
  const floatOpen = { side: false, rail: false }; // an unpinned panel shown over the chat
  const opener = { side: null, rail: null }; // where focus goes back to when a drawer closes
  const panel = { side: document.querySelector('.side'), rail: document.querySelector('.rail') };
  const save = () => localStorage.setItem(KEY, JSON.stringify(L));

  function apply() {
    fit();
    app.classList.toggle('narrow', narrow());
    for (const k of ['side', 'rail']) {
      const p = L[k];
      const pin = pinned(k);
      app.style.setProperty(`--${k}-w`, `${p.w}px`);
      app.classList.toggle(`${k}-docked`, pin && p.open);
      app.classList.toggle(`${k}-float`, !pin);
      app.classList.toggle(`${k}-shown`, !pin && floatOpen[k]);
      const pinBtn = document.getElementById(`pin-${k}`);
      if (pinBtn) {
        pinBtn.replaceChildren(icon(p.pinned ? 'pin' : 'pinOff', { size: 15 }));
        const label = p.pinned ? tr('Bỏ ghim: thu vào, hiện khi cần') : tr('Ghim cố định');
        pinBtn.title = label;
        pinBtn.setAttribute('aria-label', label);
        pinBtn.setAttribute('aria-pressed', String(p.pinned));
      }
      const visible = pin ? p.open : floatOpen[k];
      const tog = document.getElementById(`toggle-${k}`);
      if (tog) {
        tog.setAttribute('aria-pressed', String(visible));
        tog.setAttribute('aria-expanded', String(visible));
        tog.classList.toggle('on', visible);
      }
      // A drawer that is shut must not take keyboard focus or be read out.
      panel[k]?.toggleAttribute('inert', !visible);
    }
    app.classList.toggle('drawer-open', narrow() && (floatOpen.side || floatOpen.rail));
    app.classList.toggle('wide', !!L.wide);
    const w = document.getElementById('toggle-wide');
    if (w) {
      w.replaceChildren(icon(L.wide ? 'shrink' : 'expand', { size: 15 }));
      const label = L.wide ? tr('Thu hẹp vùng đọc') : tr('Mở rộng vùng đọc');
      w.title = label;
      w.setAttribute('aria-label', label);
      w.setAttribute('aria-pressed', String(!!L.wide));
    }
  }

  function focusInto(k) {
    // The panel turns visible while it slides in; retry once the slide is over if it was not focusable yet.
    const go = () => {
      const el = panel[k];
      if (!el || !floatOpen[k] || el.contains(document.activeElement)) return;
      const first = el.querySelector('.tab.active') ?? [...el.querySelectorAll(FOCUSABLE)].find((x) => x.getClientRects().length);
      (first ?? el).focus({ preventScroll: true });
    };
    requestAnimationFrame(go);
    setTimeout(go, 220);
  }

  function show(k, on, { restore = true, focus = true } = {}) {
    if (floatOpen[k] === on) return;
    if (on) {
      const other = k === 'side' ? 'rail' : 'side';
      if (narrow() && floatOpen[other]) show(other, false, { restore: false });
      opener[k] = document.activeElement instanceof HTMLElement && !panel[k].contains(document.activeElement) ? document.activeElement : null;
      floatOpen[k] = true;
      apply();
      if (focus) focusInto(k);
      return;
    }
    const hadFocus = panel[k].contains(document.activeElement);
    floatOpen[k] = false;
    apply();
    if (restore && hadFocus) {
      const back = opener[k]?.isConnected && opener[k].offsetParent !== null ? opener[k] : document.getElementById(`toggle-${k}`);
      back?.focus({ preventScroll: true });
    }
    opener[k] = null;
  }

  function toggle(k) {
    if (pinned(k)) { L[k].open = !L[k].open; save(); apply(); return; }
    show(k, !floatOpen[k]);
  }

  function togglePin(k) {
    const p = L[k];
    p.pinned = !p.pinned;
    p.open = true;
    floatOpen[k] = false;
    save();
    apply();
  }

  const toggleWide = () => { L.wide = !L.wide; save(); apply(); };

  document.getElementById('toggle-side')?.addEventListener('click', () => toggle('side'));
  document.getElementById('toggle-rail')?.addEventListener('click', () => toggle('rail'));
  document.getElementById('pin-side')?.addEventListener('click', () => togglePin('side'));
  document.getElementById('pin-rail')?.addEventListener('click', () => togglePin('rail'));
  document.getElementById('close-side')?.addEventListener('click', () => show('side', false));
  document.getElementById('close-rail')?.addEventListener('click', () => show('rail', false));
  document.getElementById('toggle-wide')?.addEventListener('click', toggleWide);
  document.getElementById('scrim')?.addEventListener('click', () => { show('side', false); show('rail', false); });

  // Unpinned panels on a wide window: hover the window edge to peek, leave to hide.
  const timers = {};
  for (const k of ['side', 'rail']) {
    const edge = document.createElement('div');
    edge.className = `edge edge-${k}`;
    edge.setAttribute('aria-hidden', 'true');
    app.append(edge);
    edge.addEventListener('mouseenter', () => {
      if (pinned(k) || narrow()) return;
      timers[k] = setTimeout(() => show(k, true, { focus: false }), 180);
    });
    edge.addEventListener('mouseleave', () => clearTimeout(timers[k]));
    panel[k].addEventListener('mouseleave', (e) => {
      if (pinned(k) || narrow() || !floatOpen[k] || panel[k].contains(document.activeElement) || e.relatedTarget === null) return;
      timers[k] = setTimeout(() => { if (!panel[k].matches(':hover')) show(k, false); }, 450);
    });
    panel[k].addEventListener('mouseenter', () => clearTimeout(timers[k]));
  }
  document.addEventListener('pointerdown', (e) => {
    for (const k of ['side', 'rail']) {
      if (!pinned(k) && floatOpen[k] && !panel[k].contains(e.target) && !e.target.closest?.(`#toggle-${k}, dialog, .toasts`)) show(k, false, { restore: false });
    }
  });

  // Picking a chat (or starting one) in the sidebar drawer closes it, so the conversation is in view.
  panel.side.addEventListener('click', (e) => {
    if (!narrow() || !floatOpen.side) return;
    const pick = e.target.closest?.('#btn-new') ?? (e.target.closest?.('.item') && !e.target.closest('button, input, select, a, .item-act') ? e.target : null);
    if (pick) setTimeout(() => show('side', false, { restore: false }), 0);
  });

  // Capture phase: Escape closing a drawer must not also stop the running turn (app.js listens on document).
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    if (!(floatOpen.side || floatOpen.rail) || document.querySelector('dialog[open]')) return;
    if (document.querySelector('.perm-menu:not([hidden]), #suggest:not([hidden])')) return; // their own Escape first
    e.stopPropagation();
    show('side', false);
    show('rail', false);
  }, true);

  document.addEventListener('keydown', (e) => {
    // Ctrl+B: sidebar · Ctrl+Alt+B: accounts · Ctrl+Shift+E: reading width
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'b') { e.preventDefault(); toggle(e.altKey ? 'rail' : 'side'); }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'e') { e.preventDefault(); toggleWide(); }
  });

  // Sidebar tabs: arrow keys move between them (WAI-ARIA tabs pattern); app.js does the switching on click.
  const tabs = [...document.querySelectorAll('.side .tab')];
  const syncTabStops = () => { for (const t of tabs) t.tabIndex = t.getAttribute('aria-selected') === 'true' ? 0 : -1; };
  for (const t of tabs) {
    new MutationObserver(syncTabStops).observe(t, { attributes: true, attributeFilter: ['aria-selected'] });
    t.addEventListener('keydown', (e) => {
      const i = tabs.indexOf(t);
      const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (j === undefined) return;
      e.preventDefault();
      const next = tabs[(j + tabs.length) % tabs.length];
      next.click();
      next.focus();
    });
  }
  syncTabStops();

  // Entry points added in the markup. app.js may also wire these directly (newChat / showShortcuts);
  // both paths are idempotent.
  document.getElementById('btn-find')?.addEventListener('click', () => {
    document.getElementById('tab-history')?.click();
    const q = document.getElementById('history-q');
    setTimeout(() => { q?.focus(); q?.select(); }, 0);
  });
  document.getElementById('btn-new-head')?.addEventListener('click', () => {
    if (document.getElementById('btn-new-head').dataset.wired) return;
    document.getElementById('btn-new')?.click();
  });
  document.getElementById('btn-shortcuts')?.addEventListener('click', (e) => {
    if (e.currentTarget.dataset.wired) return;
    // Same path as the Ctrl+/ shortcut handled in app.js.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', code: 'Slash', ctrlKey: true, bubbles: true, cancelable: true }));
  });

  // Drag handles on the inner edge of each panel; arrow keys resize too when the handle has focus.
  for (const k of ['side', 'rail']) {
    const grip = document.createElement('div');
    grip.className = `grip grip-${k}`;
    grip.setAttribute('role', 'separator');
    grip.setAttribute('aria-orientation', 'vertical');
    grip.setAttribute('aria-label', k === 'side' ? tr('Độ rộng thanh bên') : tr('Độ rộng cột Chat này'));
    grip.setAttribute('aria-valuemin', String(LIMITS[k][0]));
    grip.setAttribute('aria-valuemax', String(LIMITS[k][1]));
    grip.tabIndex = 0;
    grip.title = tr('Kéo để đổi độ rộng · bấm đúp để về mặc định');
    app.append(grip);
    const setW = (w) => {
      L[k].w = Math.round(Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], w)));
      app.style.setProperty(`--${k}-w`, `${L[k].w}px`);
      grip.setAttribute('aria-valuenow', String(L[k].w));
    };
    setW(L[k].w);
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      app.classList.add('resizing');
      const startX = e.clientX;
      const startW = L[k].w;
      const move = (ev) => setW(startW + (k === 'side' ? ev.clientX - startX : startX - ev.clientX));
      const up = () => {
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', up);
        app.classList.remove('resizing');
        save();
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up);
    });
    grip.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 40 : 10;
      const grow = k === 'side' ? 'ArrowRight' : 'ArrowLeft';
      const shrink = k === 'side' ? 'ArrowLeft' : 'ArrowRight';
      if (e.key !== grow && e.key !== shrink) return;
      e.preventDefault();
      setW(L[k].w + (e.key === grow ? step : -step));
      save();
    });
    grip.addEventListener('dblclick', () => { setW(DEFAULT[k].w); save(); apply(); });
  }

  mq.addEventListener('change', () => {
    floatOpen.side = floatOpen.rail = false;
    apply();
  });
  // Re-check the room when the window or the file/browser pane changes size.
  // a timer, not requestAnimationFrame: a hidden / background window must still settle its layout
  let fitTimer = 0;
  const refit = () => { clearTimeout(fitTimer); fitTimer = setTimeout(apply, 30); };
  addEventListener('resize', refit);
  let viewerState = `${app.classList.contains('viewer-open')}|${app.style.getPropertyValue('--viewer-w')}`;
  new MutationObserver(() => {
    const now = `${app.classList.contains('viewer-open')}|${app.style.getPropertyValue('--viewer-w')}`;
    if (now !== viewerState) { viewerState = now; refit(); }
  }).observe(app, { attributes: true, attributeFilter: ['class', 'style'] });

  apply();
}
