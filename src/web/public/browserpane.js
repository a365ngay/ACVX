import { tr, tf } from './i18n.js';
/*
 * The browser pane: acm drives Chrome / Edge itself (tabs, address bar, live screen).
 * Click on the picture to click the page, type while it has focus, scroll with the wheel.
 * The screen refreshes about once a second while the pane is open and the window visible.
 * Polling stops as soon as the pane closes; replies for another browser / profile, or that
 * arrive after the pane closed, are dropped so they never paint over what is on screen now.
 */
export function initBrowserPane({ h, icon, api, toast, $, getChat = () => null, onLogged = () => {} }) {
  const sel = $('#bp-browser');
  const img = $('#bp-img');
  const screen = $('#bp-screen');
  const note = $('#bp-note');
  const urlInput = $('#bp-url');
  const tabsEl = $('#bp-tabs');
  let active = false;
  let browser = localStorage.getItem('acm.bp.browser') || null;
  let tab = null;
  let size = { w: 1, h: 1 };
  let timer = null;
  let tabsTimer = null;
  let soonTimer = null;
  let busy = false;
  let chatBrowser = null;
  let gen = 0; // bumped when the browser / profile changes or the pane closes
  let noteKind = null; // 'loading' | 'error' | 'setup' | 'empty' | null
  let fails = 0; // screenshots that failed in a row

  /** Message in place of the screen. kind drives the look (class bp-note-<kind>) and when it clears. */
  const say = (text, action, kind = 'setup') => {
    noteKind = text ? kind : null;
    note.hidden = !text;
    img.hidden = Boolean(text);
    note.className = `viewer-note${text ? ` bp-note-${kind}` : ''}`;
    note.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    screen.setAttribute('aria-busy', String(kind === 'loading' && Boolean(text)));
    note.replaceChildren(...(text ? [
      kind === 'loading' ? h('span', { class: 'viewer-spinner', 'aria-hidden': 'true' }) : '',
      h('p', {}, text),
      action ? h('div', { class: 'viewer-note-actions' }, action) : '',
    ] : []));
  };
  const retryBtn = () => h('button', { type: 'button', class: 'btn small primary', onclick: () => reconnect() }, icon('refresh', { size: 13 }), tr('Thử lại'));
  const browserName = () => sel.selectedOptions[0]?.textContent ?? tr('Trình duyệt');

  async function loadBrowsers() {
    const g = gen;
    const { browsers } = await api('browsers');
    if (g !== gen) return null;
    if (!browsers.some((b) => b.id === browser)) browser = chatBrowser && browsers.some((b) => b.id === chatBrowser) ? chatBrowser : browsers[0]?.id ?? null;
    sel.replaceChildren(...browsers.map((b) => h('option', { value: b.id, selected: b.id === browser || null, disabled: !b.installed || null }, `${b.name}${b.installed ? '' : tr(' (chưa cài)')}`)));
    return browsers;
  }

  function renderTabs(tabs) {
    // a refresh every few seconds must not steal keyboard focus from the tab you are on
    const focusedId = tabsEl.contains(document.activeElement) ? document.activeElement.closest('[data-tab]')?.dataset.tab : null;
    const focusedX = document.activeElement?.classList?.contains('bp-tab-x');
    tabsEl.replaceChildren(...tabs.map((t) => {
      const on = t.id === tab;
      const title = t.title || (t.url && t.url !== 'about:blank' ? t.url : tr('Tab mới'));
      return h('div', { class: `bp-tab${on ? ' on' : ''}`, role: 'presentation', 'data-tab': t.id, title: t.url },
        h('button', {
          type: 'button', class: 'bp-tab-title', role: 'tab', 'aria-selected': String(on), tabindex: on ? '0' : '-1',
          onclick: () => selectTab(t.id),
        }, title),
        h('button', {
          type: 'button', class: 'bp-tab-x', 'aria-label': tf`Đóng tab ${title}`, title: tr('Đóng tab'),
          onclick: async () => { await act({ action: 'close' }, t.id); if (tab === t.id) tab = null; loadTabs().catch(() => {}); },
        }, icon('x', { size: 11 })));
    }));
    if (focusedId) tabsEl.querySelector(`[data-tab="${CSS.escape(focusedId)}"] ${focusedX ? '.bp-tab-x' : '.bp-tab-title'}`)?.focus({ preventScroll: true });
  }

  function selectTab(id) {
    if (id === tab) return;
    tab = id;
    fails = 0;
    act({ action: 'activate' });
    loadTabs().catch(() => {});
  }

  async function loadTabs() {
    if (!browser) { tabsEl.replaceChildren(); say(tr('Chưa có trình duyệt nào. Thêm trong Cài đặt.'), null, 'empty'); return []; }
    const g = gen;
    const r = await api(`browsers/${encodeURIComponent(browser)}/tabs`);
    if (g !== gen) return []; // the browser / profile changed or the pane closed meanwhile
    if (!r.running) {
      tab = null;
      tabsEl.replaceChildren();
      const name = browserName();
      if (r.ext) {
        say(tf`${name} chưa nối: mở trình duyệt / profile đó (có extension ACVX) là ACVX thấy ngay.`, retryBtn());
      } else if (r.real) {
        say(tf`${name} chưa bật kết nối. Bấm nút bên dưới: ACVX mở trang inspect, bạn bật "Remote debugging" một lần, rồi bấm "Cho phép" khi trình duyệt hỏi.`,
          h('button', { type: 'button', class: 'btn small', onclick: async () => { try { await api(`browsers/${encodeURIComponent(browser)}/open`, { method: 'POST' }); toast(tr('Đã mở trang inspect trong trình duyệt của bạn')); } catch (e) { toast(e.message, true); } } }, tr('Bật kết nối')));
      } else {
        say(tf`${name} chưa mở.`, h('button', { type: 'button', class: 'btn small', onclick: () => newTab('about:blank') }, tr('Mở trình duyệt')));
      }
      return [];
    }
    if (!r.tabs.some((t) => t.id === tab)) tab = r.tabs[0]?.id ?? null;
    renderTabs(r.tabs);
    if (tab && noteKind && noteKind !== 'error') say('');
    if (!tab) say(tr('Không có tab nào.'), h('button', { type: 'button', class: 'btn small', onclick: () => newTab('about:blank') }, tr('Tab mới')), 'empty');
    return r.tabs;
  }

  async function shot() {
    if (!active || !browser || !tab || busy || document.hidden) return;
    busy = true;
    const g = gen; const t = tab;
    try {
      const r = await api(`browsers/${encodeURIComponent(browser)}/shot?tab=${encodeURIComponent(t)}`);
      if (!active || g !== gen || t !== tab) return; // stale: another profile / tab is on screen now
      fails = 0;
      size = { w: r.w, h: r.h };
      img.src = `data:image/jpeg;base64,${r.data}`;
      img.alt = tf`Ảnh trang ${r.title}`;
      if (noteKind) say('');
      if (document.activeElement !== urlInput) urlInput.value = r.url === 'about:blank' ? '' : r.url;
    } catch (e) {
      if (!active || g !== gen) return;
      fails += 1;
      const tabs = await loadTabs().catch(() => null);
      // the tab is still there but the picture keeps failing: say so instead of a frozen frame
      if (active && g === gen && tabs?.length && fails >= 3 && noteKind !== 'error') say(tf`Không lấy được hình trang: ${e.message}`, retryBtn(), 'error');
    } finally {
      busy = false;
    }
  }

  const soon = (ms = 350) => { clearTimeout(soonTimer); soonTimer = setTimeout(shot, ms); };
  async function act(body, tabId = tab) {
    if (!browser || !tabId) return null;
    try {
      const r = await api(`browsers/${encodeURIComponent(browser)}/act`, { method: 'POST', body: { tab: tabId, chat: getChat()?.id ?? null, ...body } });
      if (getChat()) onLogged(); // saved in the open chat's history
      return r;
    } catch (e) { toast(e.message, true); return null; } finally { if (active) soon(); }
  }
  async function newTab(url) {
    if (!browser) return;
    const g = gen;
    try {
      const r = await api(`browsers/${encodeURIComponent(browser)}/tabs`, { method: 'POST', body: { url, chat: getChat()?.id ?? null } });
      if (getChat()) onLogged();
      if (g !== gen) return;
      tab = r.tab.id;
      await loadTabs();
      soon(600);
    } catch (e) { toast(e.message, true); }
  }

  /** Start over for the current browser / profile (also the "Thử lại" button). */
  async function reconnect() {
    gen += 1;
    fails = 0;
    const g = gen;
    say(tf`Đang kết nối ${browserName()}…`, null, 'loading');
    try {
      await loadBrowsers();
      if (g !== gen) return;
      if (noteKind === 'loading' && browser) say(tf`Đang kết nối ${browserName()}…`, null, 'loading');
      await loadTabs();
      if (g !== gen) return;
      await shot();
    } catch (e) {
      if (g === gen && active) say(e.message, retryBtn(), 'error');
    }
  }

  function stopPolling() {
    clearInterval(timer); clearInterval(tabsTimer); clearTimeout(soonTimer);
    timer = null; tabsTimer = null; soonTimer = null;
  }

  // page coordinates from a point on the picture
  const at = (e) => {
    const r = img.getBoundingClientRect();
    return { x: Math.round(((e.clientX - r.left) / r.width) * size.w), y: Math.round(((e.clientY - r.top) / r.height) * size.h) };
  };
  const mods = (e) => [e.altKey && 'Alt', e.ctrlKey && 'Control', e.metaKey && 'Meta', e.shiftKey && 'Shift'].filter(Boolean);
  img.addEventListener('click', (e) => { screen.focus(); act({ action: 'click', ...at(e), mods: mods(e) }); });
  img.addEventListener('dblclick', (e) => act({ action: 'click', ...at(e), count: 2 }));
  let wheel = { dx: 0, dy: 0, t: null, p: null };
  screen.addEventListener('wheel', (e) => {
    if (img.hidden) return; // nothing to scroll: let the note scroll normally
    e.preventDefault();
    wheel.dx += e.deltaX; wheel.dy += e.deltaY; wheel.p = at(e);
    clearTimeout(wheel.t);
    wheel.t = setTimeout(() => { act({ action: 'scroll', ...wheel.p, dx: wheel.dx, dy: wheel.dy }); wheel = { dx: 0, dy: 0, t: null, p: null }; }, 80);
  }, { passive: false });
  const SPECIAL = new Set(['Enter', 'Backspace', 'Tab', 'Escape', 'Delete', 'ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);
  let typed = ''; let typeTimer = null;
  const flushType = () => { clearTimeout(typeTimer); if (typed) { const t = typed; typed = ''; act({ action: 'type', text: t }); } };
  screen.addEventListener('keydown', (e) => {
    if (e.target !== screen) return;
    if (SPECIAL.has(e.key)) { e.preventDefault(); flushType(); act({ action: 'key', key: e.key, mods: mods(e) }); return; }
    if ((e.ctrlKey || e.metaKey) && /^[acxz]$/i.test(e.key)) { e.preventDefault(); act({ action: 'key', key: e.key, mods: mods(e) }); return; }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      typed += e.key;
      clearTimeout(typeTimer);
      typeTimer = setTimeout(flushType, 120);
    }
  });
  screen.addEventListener('paste', (e) => { e.preventDefault(); const t = e.clipboardData?.getData('text'); if (t) act({ action: 'type', text: t }); });

  // arrow keys move between tabs (WAI-ARIA tablist pattern)
  tabsEl.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) || !e.target.classList.contains('bp-tab-title')) return;
    const all = [...tabsEl.querySelectorAll('.bp-tab-title')];
    const i = all.indexOf(e.target);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length;
    e.preventDefault();
    all[next]?.focus();
  });

  $('#bp-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = urlInput.value.trim();
    if (!url) return;
    if (!tab) await newTab('about:blank');
    await act({ action: 'navigate', url });
    urlInput.blur();
    soon(900);
  });
  urlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.activeElement === urlInput) { urlInput.blur(); soon(0); } // put the real address back
  });
  $('#bp-back').addEventListener('click', () => act({ action: 'back' }));
  $('#bp-fwd').addEventListener('click', () => act({ action: 'forward' }));
  $('#bp-reload').addEventListener('click', () => act({ action: 'reload' }));
  $('#bp-new').addEventListener('click', () => newTab('about:blank'));
  sel.addEventListener('change', () => {
    browser = sel.value;
    localStorage.setItem('acm.bp.browser', browser);
    tab = null;
    tabsEl.replaceChildren();
    if (active) reconnect();
  });
  // a hidden window takes no pictures; catch up as soon as it is visible again
  document.addEventListener('visibilitychange', () => { if (active && !document.hidden) soon(0); });

  return {
    async activate() {
      if (active) return;
      active = true;
      stopPolling();
      await reconnect();
      if (!active) return; // closed again while connecting: do not start polling
      stopPolling();
      timer = setInterval(() => { shot(); }, 1000);
      tabsTimer = setInterval(() => { if (!busy) loadTabs().catch(() => {}); }, 5000);
    },
    deactivate() {
      if (!active) return;
      active = false;
      gen += 1; // drop replies still on the way
      flushType();
      stopPolling();
    },
    /** Follow the browser the chat uses, so you see what its agent sees. */
    chatChanged(chat) {
      chatBrowser = chat?.browser ?? null;
      if (chatBrowser && chatBrowser !== browser) {
        browser = chatBrowser;
        tab = null;
        tabsEl.replaceChildren();
        if (active) reconnect(); else gen += 1;
      }
    },
  };
}
