import { tr, tf } from './i18n.js';
/*
 * The Android pane: the screen of an emulator on this computer, to use here as in a window of its own.
 * A finger's way is sent when you let go, typed text a few times a second, and the picture is asked for
 * more often while the screen moves. As in the browser pane, a reply for another emulator, or one that
 * comes after the pane closed, is dropped.
 */
export function initPhonePane({ h, icon, api, toast, $ }) {
  const sel = $('#mp-mobile');
  const screen = $('#mp-screen');
  const canvas = $('#mp-canvas');
  const keys = $('#mp-keys'); // not to be seen: what you type goes in here first, so every input method works
  const dot = $('#mp-dot');
  const note = $('#mp-note');
  const slowHint = $('#mp-slow');
  const off = $('#mp-off');
  const nav = [['#mp-back', 'back'], ['#mp-home', 'home'], ['#mp-recents', 'recents']];
  let active = false;
  let id = localStorage.getItem('acm.mp.mobile') || null;
  let chatId;
  let chatMobile = null;
  let gen = 0; // bumped when the emulator changes, opens, closes, or the pane goes
  let timer = null;
  let busy = false; // a picture is on its way
  let again = false; // something was done meanwhile: the next picture at once
  let changing = false; // it is being opened or closed
  let size = null; // of the upright screen, in its own pixels
  let hash = '';
  let fails = 0;
  let lively = 0; // until then the screen is likely to move: you just did something
  let noteKind = null; // 'loading' | 'error' | 'setup' | null
  let noteText = '';

  const say = (text, action = null, kind = 'setup') => {
    if (text && text === noteText && kind === noteKind) return; // its button stays, with the focus on it
    noteText = text;
    noteKind = text ? kind : null;
    note.hidden = !text;
    canvas.hidden = Boolean(text);
    for (const b of [...nav.map(([at]) => $(at)), keys]) b.disabled = Boolean(text);
    if (text) { slowHint.hidden = true; hash = ''; }
    if (text && kind !== 'error') off.hidden = true; // one that no longer answers can still be closed
    note.className = `viewer-note${text ? ` bp-note-${kind}` : ''}`;
    note.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    screen.setAttribute('aria-busy', String(kind === 'loading' && Boolean(text)));
    note.replaceChildren(...(text ? [kind === 'loading' ? h('span', { class: 'viewer-spinner', 'aria-hidden': 'true' }) : '', h('p', {}, text), action ? h('div', { class: 'viewer-note-actions' }, action) : ''] : []));
  };
  const nameOf = () => sel.selectedOptions[0]?.textContent ?? 'Android';
  const path = (what) => `mobiles/${encodeURIComponent(id)}/${what}`;
  const retry = () => h('button', { type: 'button', class: 'btn small primary', onclick: () => restart() }, icon('refresh', { size: 13 }), tr('Thử lại'));

  const soon = (ms = 0) => { again = busy; clearTimeout(timer); if (active && !busy) timer = setTimeout(picture, ms); };

  /** As many pixels as the picture gets on your screen, no more. */
  function long() {
    const room = size ? Math.max(size.w, size.h) * Math.min(screen.clientWidth / size.w, screen.clientHeight / size.h) : screen.clientHeight;
    return Math.round(Math.min(2000, Math.max(300, room * devicePixelRatio)));
  }

  async function draw({ png, turn, w, h: height }) {
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const [pw, ph] = [img.naturalWidth, img.naturalHeight];
    // the emulator's picture does not turn with the phone: turn it back
    [canvas.width, canvas.height] = turn % 2 ? [ph, pw] : [pw, ph];
    const c = canvas.getContext('2d');
    c.translate(canvas.width / 2, canvas.height / 2);
    c.rotate(-turn * Math.PI / 2);
    c.drawImage(img, -pw / 2, -ph / 2);
    size = { w, h: height };
  }

  async function picture() {
    if (!active || !id || busy || changing || document.hidden) return;
    busy = true;
    const g = gen;
    let wait = 1500;
    try {
      const r = await api(path(`shot?long=${long()}&was=${hash}`));
      if (g !== gen) return;
      if (r.png) await draw(r);
      if (g !== gen) return;
      const lost = fails >= 3; // the note says that there is no picture: that is over
      fails = 0;
      if (r.running) {
        if (noteKind) say('');
        off.hidden = !r.ours;
        slowHint.hidden = !r.slow;
        const moves = r.png || Date.now() < lively;
        wait = r.slow ? (moves ? 400 : 1000) : moves ? 120 : 700;
        hash = r.hash;
      } else if (r.starting) say(tf`Đang mở ${nameOf()}…`, null, 'loading');
      else if (noteKind !== 'error' || lost) say(tf`${nameOf()} chưa mở.`, h('button', { type: 'button', class: 'btn small primary', onclick: () => change('open', tf`Đang mở ${nameOf()}… Lần đầu có thể mất vài phút.`) }, tr('Mở máy ảo')));
    } catch (e) {
      if (g !== gen) return;
      fails += 1;
      if (fails >= 3 && noteKind !== 'error') say(tf`Không lấy được hình máy ảo: ${e.message}`, retry(), 'error');
    } finally {
      busy = false;
      soon(again || g !== gen ? 0 : wait);
    }
  }

  /** Opens or closes the emulator and says so until that is done. */
  async function change(how, text, done) {
    gen += 1;
    const g = gen;
    changing = true;
    todo.length = 0;
    say(text, null, 'loading');
    let failed = null;
    try { await api(path(how), { method: 'POST' }); if (done) toast(done); } catch (e) { failed = e; }
    if (g !== gen) return;
    changing = false;
    if (failed) say(failed.message, retry(), 'error'); else soon();
  }

  /* what you do, one after the other */
  const todo = [];
  let sending = false;
  function send(what) {
    const last = todo.at(-1);
    if (what.action === 'key' && last?.action === 'key' && last.key === what.key) last.times += 1; // a key held down
    else todo.push(what);
    if (!sending) sendAll();
  }
  async function sendAll() {
    sending = true;
    while (todo.length) {
      try { await api(path('act'), { method: 'POST', body: todo.shift() }); } catch (e) { todo.length = 0; toast(e.message, true); }
      lively = Date.now() + 1500;
      soon();
    }
    sending = false;
  }
  const press = (key) => { flush(); send({ action: 'key', key, times: 1 }); };

  /* a finger: places are parts of the picture, which keeps its shape inside the canvas */
  function at(e) {
    const r = canvas.getBoundingClientRect();
    const k = Math.min(r.width / canvas.width, r.height / canvas.height);
    return { x: (e.clientX - r.left - r.width / 2) / (canvas.width * k) + 0.5, y: (e.clientY - r.top - r.height / 2) / (canvas.height * k) + 0.5 };
  }
  const inside = ({ x, y }) => x >= 0 && x <= 1 && y >= 0 && y <= 1;
  let way = null;
  const showDot = (e) => {
    const r = screen.getBoundingClientRect();
    dot.hidden = !e;
    if (e) dot.style.translate = `${e.clientX - r.left}px ${e.clientY - r.top}px`;
  };
  const add = (e) => { way.points.push({ ...at(e), t: Math.round(e.timeStamp - way.from) }); showDot(e); };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || way || !inside(at(e))) return;
    e.preventDefault();
    flush();
    keys.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    way = { from: e.timeStamp, id: e.pointerId, points: [] };
    add(e);
  });
  canvas.addEventListener('pointermove', (e) => { if (way?.id === e.pointerId && e.timeStamp - way.from - way.points.at(-1).t >= 12) add(e); });
  canvas.addEventListener('pointerup', (e) => {
    if (way?.id !== e.pointerId) return;
    add(e);
    send({ action: 'finger', points: way.points });
    way = null;
    showDot(null);
  });
  canvas.addEventListener('pointercancel', () => { way = null; showDot(null); });

  /* the wheel: a finger that moves as far and then rests, so the list does not run on */
  const wheel = { x: 0, y: 0, timer: null, at: null };
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const line = e.deltaMode ? 30 : 1; // some mice count in lines
    wheel.x += e.deltaX * line;
    wheel.y += e.deltaY * line;
    wheel.at = at(e);
    wheel.timer ??= setTimeout(() => {
      const r = canvas.getBoundingClientRect();
      const [dx, dy] = [wheel.x / r.width, wheel.y / r.height].map((d) => Math.min(0.6, Math.max(-0.6, d)));
      const go = (v, d) => Math.min(0.92, Math.max(0.08, v + d));
      const points = [0, 1, 2, 3, 4, 5, 6].map((i) => ({ x: go(wheel.at.x, dx / 2 - (dx * Math.min(i, 5)) / 5), y: go(wheel.at.y, dy / 2 - (dy * Math.min(i, 5)) / 5), t: i * 30 }));
      send({ action: 'finger', points });
      Object.assign(wheel, { x: 0, y: 0, timer: null });
    }, 90);
  }, { passive: false });

  /* the keyboard. Tab is not taken: it leaves the pane as everywhere else */
  const KEY = { Enter: 'enter', Backspace: 'delete', Escape: 'back', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
  let typing = null;
  function flush() {
    clearTimeout(typing);
    typing = null;
    const text = keys.value;
    keys.value = '';
    if (text) send({ action: 'text', text });
  }
  keys.addEventListener('keydown', (e) => {
    const key = !e.ctrlKey && !e.metaKey ? KEY[e.key] : e.key.toLowerCase() === 'a' ? 'all' : null;
    if (e.isComposing || !key || e.altKey || (key === 'delete' && keys.value)) return;
    e.preventDefault();
    press(key);
  });
  keys.addEventListener('input', (e) => { if (!e.isComposing) typing ??= setTimeout(flush, 250); });
  keys.addEventListener('compositionstart', () => { clearTimeout(typing); typing = null; });
  keys.addEventListener('compositionend', flush);

  for (const [button, key] of nav) $(button).addEventListener('click', () => press(key));
  off.addEventListener('click', () => change('close', tf`Đang tắt ${nameOf()}…`, tf`Đã tắt ${nameOf()}, mọi thứ trong máy được lưu lại`));
  sel.addEventListener('change', () => { id = sel.value; localStorage.setItem('acm.mp.mobile', id); restart(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) soon(); }); // none are taken while hidden
  new ResizeObserver(() => soon(200)).observe(screen);

  /** Starts over with the emulator that is chosen. */
  async function restart() {
    gen += 1;
    const g = gen;
    Object.assign(wheel, { x: 0, y: 0 });
    todo.length = 0; keys.value = ''; way = null; size = null; hash = ''; fails = 0; changing = false;
    if (!active) return;
    say(tf`Đang kết nối ${nameOf()}…`, null, 'loading');
    try {
      const { mobiles } = await api('mobiles');
      if (g !== gen) return;
      if (!mobiles.some((m) => m.id === id)) id = mobiles.find((m) => m.id === chatMobile)?.id ?? mobiles[0]?.id ?? null;
      sel.replaceChildren(...mobiles.map((m) => h('option', { value: m.id, selected: m.id === id || null }, m.name)));
      if (id) soon(); else say(tr('Máy này không có máy ảo Android nào. Tạo một cái trong Android Studio.'));
    } catch (e) {
      if (g === gen) say(e.message, retry(), 'error');
    }
  }

  return {
    activate() {
      if (active) return;
      active = true;
      restart();
    },
    deactivate() {
      if (!active) return;
      flush();
      active = false;
      gen += 1; // drop replies still on the way
      clearTimeout(timer);
    },
    /** Follow the emulator the chat uses, so you see what its agent sees. */
    chatChanged(chat) {
      const had = [chatId, chatMobile];
      [chatId, chatMobile] = [chat?.id, chat?.mobile ?? null];
      if (had[0] === chatId && had[1] === chatMobile) return; // only read again: the one you chose here stays
      if (chatMobile && chatMobile !== id) { id = chatMobile; restart(); }
    },
  };
}
