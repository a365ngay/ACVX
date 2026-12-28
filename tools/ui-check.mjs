/*
 * Uses the real page with the keyboard alone, in Edge or Chrome, against the scripted agent of
 * ui-replay.mjs: no account, no CLI, no quota, a throwaway home and a throwaway browser profile.
 * Keys are sent as a keyboard sends them (DevTools protocol), so focus and default actions are real.
 *   node tools/ui-check.mjs [--browser path] [--show] [--slow 4] [--json file]
 * --slow makes the processor that many times slower for the frame measurement.
 * --desktop <acvx executable>  the installed desktop app's own window instead of a browser: WebView2 on Windows,
 *   WebKitGTK on Linux (needs WebKitWebDriver). It uses port 4317 and the app's own window data, so it is
 *   for a test computer: it stops when an ACVX already answers there.
 * --safari  Safari on macOS (after "sudo safaridriver --enable"). --shots <folder> keeps pictures.
 * What a web view cannot be told to do is listed as not checked, never as passed.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, release, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { webdriver } from './webdriver-page.mjs';

const flag = (name) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? null : process.argv[i + 1]; };
const desktop = flag('desktop');
const safari = process.argv.includes('--safari');
const win = process.platform === 'win32';
const BROWSERS = [flag('browser'), 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/microsoft-edge'];
const browser = BROWSERS.find((p) => p && existsSync(p));
if (!browser && !desktop && !safari) { console.error('Không thấy Edge hoặc Chrome. Dùng --browser <đường dẫn>.'); process.exit(2); }

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const profile = mkdtempSync(join(tmpdir(), 'acvx-ui-check-'));
const kids = [];
let closeBrowser = null; // it may live on in another process than the one started
/** Start a program and wait for the first line that matches. */
const start = (cmd, args, want, options = {}) => new Promise((ok, no) => {
  const kid = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], ...options });
  kids.push(kid);
  let seen = '';
  const read = (d) => { seen += d; const m = want.exec(seen); if (m) ok(m); };
  kid.stdout.on('data', read); kid.stderr.on('data', read);
  kid.on('error', no);
  kid.on('exit', (code) => no(new Error(`${cmd} dừng sớm (${code}): ${seen.slice(-400)}`)));
  setTimeout(() => no(new Error(`${cmd} không sẵn sàng: ${seen.slice(-400)}`)), 30_000).unref();
});

/* ---------- the browser ---------- */

/** Edge may go on in another process than the one started, so its address is read from its profile folder. */
async function openBrowser(args) {
  const kid = spawn(browser, args, { stdio: 'ignore' });
  kids.push(kid);
  const file = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 300; i += 1) {
    await sleep(100);
    const [port, path] = existsSync(file) ? readFileSync(file, 'utf8').split('\n') : [];
    if (port && path) return `ws://127.0.0.1:${port}${path.trim()}`;
  }
  throw new Error(`${browser} không sẵn sàng`);
}

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('không nối được với trình duyệt')); });
  let last = 0;
  const waits = new Map();
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    const w = waits.get(m.id);
    if (!w) return;
    waits.delete(m.id);
    if (m.error) w.no(new Error(m.error.message)); else w.ok(m.result);
  };
  return (method, params = {}, sessionId) => new Promise((ok, no) => { last += 1; waits.set(last, { ok, no }); ws.send(JSON.stringify({ id: last, method, params, sessionId })); });
}

const KEYS = { Enter: [13, 'Enter', '\r'], Tab: [9, 'Tab'], Escape: [27, 'Escape'], ArrowDown: [40, 'ArrowDown'], ArrowUp: [38, 'ArrowUp'], a: [65, 'KeyA'], k: [75, 'KeyK'], o: [79, 'KeyO'], ',': [188, 'Comma'] };
const MODS = { alt: 1, ctrl: 2, shift: 8 };

function page(cdp, session) {
  const send = (method, params) => cdp(method, params, session);
  const run = async (fn, ...args) => {
    const r = await send('Runtime.evaluate', { expression: `(${fn})(${args.map((a) => JSON.stringify(a)).join(',')})`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  return {
    send,
    run,
    /** "Enter", "alt+a", "ctrl+shift+o" */
    async key(what) {
      const parts = what.split('+');
      const key = parts.pop();
      const modifiers = parts.reduce((n, m) => n + MODS[m], 0);
      const [code, name, text] = KEYS[key] ?? [key.toUpperCase().charCodeAt(0), `Key${key.toUpperCase()}`, key];
      const base = { key, code: name, windowsVirtualKeyCode: code, modifiers };
      await send('Input.dispatchKeyEvent', { type: text && !modifiers ? 'keyDown' : 'rawKeyDown', ...base, ...(text && !modifiers ? { text } : {}) });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
    },
    type: (text) => send('Input.insertText', { text }),
    reload: () => send('Page.reload'),
    size: (width, height, scale = 1) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false }),
    picture: async () => (await send('Page.captureScreenshot')).data,
    async until(fn, what, ms = 15_000) {
      const end = Date.now() + ms;
      for (;;) {
        const v = await run(fn);
        if (v) return v;
        if (Date.now() > end) throw new Error(`chờ quá ${ms / 1000} giây: ${what}`);
        await sleep(40);
      }
    },
  };
}

/* ---------- what is looked at, inside the page ---------- */

const focus = () => { const a = document.activeElement; return { id: a?.id ?? '', cls: a?.className ?? '', text: (a?.textContent ?? '').trim().slice(0, 40), detail: a?.closest?.('.appr-card')?.querySelector('.appr-detail')?.textContent ?? '' }; };
const waiting = () => document.querySelectorAll('.appr-card.waiting').length;
const three = () => document.querySelectorAll('.appr-card.waiting').length === 3;
const running = () => { const b = document.querySelector('#btn-stop'); return Boolean(b && !b.hidden); };
const idle = () => document.querySelector('#btn-stop').hidden;
// Safari's own Tab skips buttons unless its setting says otherwise; Option+Tab goes to them. The app's window needs no Option (desktop-check.mjs).
const TAB = process.argv.includes('--safari') ? 'alt+Tab' : 'Tab';
const gap = () => { const b = document.querySelector('#messages'); return Math.round(b.scrollHeight - b.scrollTop - b.clientHeight); };

/** Text with too little contrast: 4.5, or 3 when it is large (WCAG 1.4.3). Only what is drawn on plain colours. */
const contrast = () => {
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (c) => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = c; canvas.fillRect(0, 0, 1, 1); const d = canvas.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const light = (c) => { const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const bad = new Map();
  let seen = 0;
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement;
    if (!n.data.trim() || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || el.closest('[disabled],[aria-hidden="true"],.sr-only,option')) continue;
    const box = el.getBoundingClientRect();
    if (box.width < 2 || box.bottom < 0 || box.top > innerHeight || box.right < 0 || box.left > innerWidth) continue;
    const layers = [];
    let opacity = 1;
    let plain = true;
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      opacity *= Number(s.opacity);
      if (s.backgroundImage !== 'none') { plain = false; break; }
      const c = rgba(s.backgroundColor);
      if (c[3]) layers.push(c);
      if (c[3] === 1) break;
    }
    if (!plain) continue;
    const back = layers.reverse().reduce((b, c) => over(c, b), [255, 255, 255, 1]);
    const s = getComputedStyle(el);
    const ink = rgba(s.color); ink[3] *= opacity;
    const [a, b] = [light(over(ink, back)), light(back)];
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const size = Number.parseFloat(s.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700);
    seen += 1;
    if (ratio < (large ? 3 : 4.5)) bad.set(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`, `${ratio.toFixed(2)} "${n.data.trim().slice(0, 24)}"`);
  }
  return { seen, bad: [...bad].map(([k, v]) => `${k} ${v}`) };
};

/* ---------- the run ---------- */

const results = [];
let failedShot = async () => {};
const check = async (name, fn) => {
  if (flag('only') && !new RegExp(flag('only')).test(name)) return;
  try { const note = await fn(); results.push({ name, ok: true, note }); console.log(`  đạt        ${name}${note ? `: ${note}` : ''}`); }
  catch (e) { results.push({ name, ok: false, note: e.message }); console.log(`  KHÔNG ĐẠT  ${name}: ${e.message}`); await failedShot(results.length); }
};
const must = (ok, why) => { if (!ok) throw new Error(typeof why === 'string' ? why : JSON.stringify(why)); };

const skipped = [];
const skip = (name, why) => { skipped.push({ name, why }); console.log(`  chưa kiểm  ${name}: ${why}`); };

/** The desktop app's window. Returns its page; started again after it was closed, it must find the same chats. */
async function openDesktop() {
  if (win) {
    const port = 9317;
    const kid = spawn(desktop, [], { stdio: 'ignore', env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` } });
    kids.push(kid);
    for (let i = 0; i < 300; i += 1) {
      await sleep(200);
      const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json(), () => []);
      const target = list.find((t) => t.type === 'page' && t.url.startsWith('http://127.0.0.1:4317'));
      if (!target) continue;
      const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
      const cdp = await connect(webSocketDebuggerUrl);
      const { sessionId } = await cdp('Target.attachToTarget', { targetId: target.id, flatten: true });
      const { product } = await cdp('Browser.getVersion');
      return { product: `WebView2 ${product}`, kid, quit: async () => { kid.kill(); await sleep(1500); }, ...page(cdp, sessionId) };
    }
    const ps = (c) => { try { return execFileSync('powershell.exe', ['-NoProfile', '-Command', c], { encoding: 'utf8' }).trim(); } catch (e) { return e.message; } };
    console.log(`acvx: thoát ${kid.exitCode}; trang: ${JSON.stringify(await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json(), (e) => e.cause?.code ?? e.message))}`);
    console.log(ps("Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'acvx|webview2' } | ForEach-Object { $_.Name + ' ' + $_.CommandLine.Substring(0, [Math]::Min(700, $_.CommandLine.Length)) }"));
    console.log(ps('Get-Process | Where-Object MainWindowTitle | ForEach-Object { $_.Name + ": " + $_.MainWindowTitle }'));
    if (flag('shots')) { mkdirSync(flag('shots'), { recursive: true }); ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $i.Save((Join-Path (Resolve-Path '${flag('shots')}') 'man-hinh.png'))`); }
    throw new Error('cửa sổ ACVX không mở trang');
  }
  const driver = spawn('WebKitWebDriver', ['--port=4444'], { stdio: 'inherit', env: { ...process.env, TAURI_AUTOMATION: 'true', TAURI_WEBVIEW_AUTOMATION: 'true' } });
  kids.push(driver);
  const p = await webdriver('http://127.0.0.1:4444', { 'webkitgtk:browserOptions': { binary: desktop, args: [] } });
  return { ...p, product: `WebKitGTK ${p.product}`, quit: async () => { await p.close().catch(() => {});
    // the driver closes the app: stopped before that, it leaves the window open, and the next start only goes to that window
    const alive = () => { try { execFileSync('pgrep', ['-x', 'acvx']); return true; } catch { return false; } };
    for (let i = 0; i < 100 && alive(); i += 1) await sleep(100);
    if (alive()) throw new Error('đã đóng mà ACVX còn chạy sau 10 giây');
    driver.kill(); await sleep(500);
  } };
}

/** The first start shows what is new: read it, close it with the keyboard. */
async function closeNews(p) {
  for (let i = 0; i < 20; i += 1) { if (await p.run(() => Boolean(document.querySelector('#desktop-release')))) break; await sleep(100); }
  if (!(await p.run(() => Boolean(document.querySelector('#desktop-release'))))) return false;
  await p.key('Enter');
  await p.until(() => !document.querySelector('#desktop-release'), 'đóng phần có gì mới');
  return true;
}

async function main() {
  if (desktop && await fetch('http://127.0.0.1:4317/healthz').then(() => true, () => false)) throw new Error('Một ACVX đang chạy ở cổng 4317. Bài này chỉ dành cho máy thử.');
  const replay = fileURLToPath(new URL('./ui-replay.mjs', import.meta.url));
  const serving = start(process.execPath, [replay, '--port', desktop ? '4317' : '0', '--chats', desktop ? '10' : flag('chats') ?? '3', '--home', join(profile, 'home')], /(http:\/\/127\.0\.0\.1:\d+\/)/);
  let p; let cdp = null; let product; let open = null;
  if (desktop) { await serving; p = await openDesktop(); product = p.product; closeBrowser = () => p.quit(); } else if (safari) {
    const [, url] = await serving;
    kids.push(spawn('safaridriver', ['--port', '4444'], { stdio: 'inherit' }));
    p = await webdriver('http://127.0.0.1:4444', { browserName: 'safari' });
    product = p.product; closeBrowser = () => p.close().catch(() => {});
    await p.open(url);
  } else {
    const [[, url], ws] = await Promise.all([serving,
      openBrowser([...(process.argv.includes('--show') ? [] : ['--headless=new']), '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', `--lang=${flag('lang') ?? 'vi'}`, 'about:blank']),
    ]);
    cdp = await connect(ws);
    closeBrowser = () => cdp('Browser.close').catch(() => {});
    ({ product } = await cdp('Browser.getVersion'));
    open = async (to) => {
      const { targetId } = await cdp('Target.createTarget', { url: to });
      const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
      return { targetId, ...page(cdp, sessionId) };
    };
    p = await open(url);
  }
  if (flag('always-slow')) await p.send?.('Emulation.setCPUThrottlingRate', { rate: Number(flag('always-slow')) }); // a slow computer from the start
  const shot = async (name) => { if (!flag('shots')) return; mkdirSync(flag('shots'), { recursive: true }); try { writeFileSync(join(flag('shots'), `${name}.png`), Buffer.from(await p.picture(), 'base64')); } catch (e) { console.log(`  không chụp được ${name}: ${e.message}`); } };
  const size = (...a) => p.size(...a);
  const atChat = () => p.until(() => document.querySelector('#input')?.offsetParent && document.querySelectorAll('#messages .msg').length > 5, 'mở chat');
  const toInput = () => p.run(() => document.querySelector('#input').focus()); // where a person is after they sent something
  const ask = async (text) => { await toInput(); await p.type(text); await p.key('Enter'); };
  const over = () => p.until(idle, 'lượt kết thúc', 60_000);
  await size(1280, 800).catch((e) => skip('Đặt cỡ cửa sổ 1280×800', e.message));
  await atChat();
  const asked = desktop ? await closeNews(p) : false;
  console.log(`${product} · ${process.platform} ${release()} · ${cpus()[0]?.model.trim()}${asked ? ' · đã đọc và đóng “Có gì mới”' : ''}\n`);
  await shot('mo');
  failedShot = (n) => shot(`hong-${n}`);
  // every time the chat moves or changes its size, in the order the page saw it: printed when it did not stay at its end
  const trace = () => p.run(() => {
    const b = document.querySelector('#messages'); const log = window.__trace = []; let last = '';
    const note = (why) => { const now = `${Math.round(b.scrollTop)}/${b.scrollHeight}/${b.clientHeight}`; if (now !== last) { last = now; log.push(`${why}${Math.round(performance.now())}:${now}`); if (log.length > 400) log.shift(); } };
    b.addEventListener('scroll', () => note('s'), { capture: true, passive: true });
    new MutationObserver(() => note('m')).observe(b, { childList: true, subtree: true, characterData: true });
    const tick = () => { note('f'); requestAnimationFrame(tick); }; tick();
  });

  // Safari asks about notifications in a box of its own, over the page: WebDriver cannot answer it and no key gets past it.
  // The app's window on macOS has no such box.
  if (process.argv.includes('--safari')) await p.run(() => { if (window.Notification) window.Notification.requestPermission = async () => 'denied'; });
  await check('1. Gõ và gửi bằng Enter, focus ở lại ô nhập', async () => {
    await trace();
    await ask('dài 1');
    await p.until(() => document.querySelector('#messages').textContent.includes('Đoạn 1.'), 'trả lời');
    await over();
    must((await p.run(focus)).id === 'input', await p.run(focus));
    await p.run(async () => { for (let i = 0; i < 3; i += 1) await new Promise((ok) => requestAnimationFrame(ok)); }); // what was painted, not what is about to be
    const far = await p.run(gap); await sleep(3000); // WebKit took the end away a third time 1 to 2 seconds later
    if (far >= 2) console.log(JSON.stringify(await p.run(() => { const b = document.querySelector('#messages'); return { top: b.scrollTop, height: b.scrollHeight, view: b.clientHeight, end: [...b.children].slice(-5).map((x) => [x.className, Math.round(x.getBoundingClientRect().height), x.textContent.slice(0, 40)]), trace: window.__trace.slice(-70).join(' '), inside: [...(b.lastElementChild?.children ?? [])].map((x) => [x.className, Math.round(x.getBoundingClientRect().height)]) }; })));
    must(far < 2 && await p.run(gap) < 2, `cách cuối chat ${far} px, ba giây sau ${await p.run(gap)} px`);
  });
  await check('2. Ba thẻ cùng lúc: focus vào thẻ, Enter khi đó không duyệt gì', async () => {
    await p.run(() => { // what the page reads of a turn, and when: printed when the cards do not come
      const log = window.__reads = []; const start = performance.now(); const proto = ReadableStreamDefaultReader.prototype; const read = proto.read;
      proto.read = function (...a) { const r = read.apply(this, a); r.then((c) => log.push(`${Math.round(performance.now() - start)}ms:${c.done ? 'hết' : c.value.length} ${c.done ? '' : new TextDecoder().decode(c.value).trim().replace(/"(text|detail|prompt)":"[^"]*"/g, '').slice(0, 60)}`), (e) => log.push(String(e))); return r; };
      window.addEventListener('error', (e) => log.push(`lỗi ${e.message}`)); window.addEventListener('unhandledrejection', (e) => log.push(`lỗi ${e.reason?.message}`));
    });
    await ask('ba thẻ');
    await p.until(three, 'ba thẻ').catch(async (e) => {
      const again = await p.run(async () => {
        const token = document.querySelector('meta[name="acm-token"]').content; const id = JSON.parse(JSON.stringify(localStorage.getItem('acm.chat')));
        const out = [];
        for (const cache of ['default', 'no-store']) {
          const stop = new AbortController(); const at = performance.now();
          const res = await fetch(`/api/chats/${encodeURIComponent(id)}/stream`, { headers: { 'x-acm-token': token }, cache, signal: stop.signal });
          out.push(`${cache} ${res.status} ${Math.round(performance.now() - at)}ms`);
          const reader = res.body.getReader(); let n = 0;
          const go = async () => { for (;;) { const c = await reader.read(); if (c.done) return; n += c.value.length; out.push(`${Math.round(performance.now() - at)}ms:${c.value.length}`); } };
          await Promise.race([go().catch(() => {}), new Promise((ok) => setTimeout(ok, 2000))]);
          stop.abort(); out.push(`tổng ${n}`);
        }
        return out.join(' | ');
      }).catch((x) => x.message);
      console.log(`  trang đọc: ${JSON.stringify(await p.run(() => [window.__reads, document.querySelectorAll('.appr-card').length, document.visibilityState]))}\n  nối lại: ${again}`);
      throw e;
    });
    await sleep(300);
    const f = await p.run(focus);
    must(f.cls.includes('appr-card'), f);
    await p.key('Enter');
    await sleep(300);
    must(await p.run(waiting) === 3, 'Enter đã duyệt một thẻ');
    must(await p.run(gap) < 2, 'chat không ở cuối');
  });
  await check('3. Alt+A đi vòng qua đủ ba thẻ', async () => {
    const seen = new Set();
    for (let i = 0; i < 3; i += 1) { await p.key('alt+a'); seen.add((await p.run(focus)).detail); }
    must(seen.size === 3, [...seen]);
  });
  await check('4. Tab rồi Enter chỉ duyệt đúng thẻ đang đứng, rồi sang thẻ kế', async () => {
    const { detail } = await p.run(focus);
    await p.key(TAB);
    await p.key('Enter');
    await p.until(() => document.querySelectorAll('.appr-card.waiting').length === 2, 'còn hai thẻ');
    const f = await p.run(focus);
    must(f.cls.includes('appr-card') && f.detail !== detail, f);
  });
  await check('5. Escape rời thẻ mà không trả lời, không dừng lượt', async () => {
    await p.key('Escape');
    must((await p.run(focus)).id === 'input', 'focus không về ô nhập');
    must(await p.run(waiting) === 2 && await p.run(running), 'lượt đã dừng');
  });
  await check('6. Từ chối bằng Tab, Tab, Enter; thẻ cuối xong thì về ô nhập', async () => {
    for (let left = 1; left >= 0; left -= 1) {
      await p.key('alt+a'); await p.key(TAB); await p.key(TAB); await p.key('Enter');
      await p.until(left ? () => document.querySelectorAll('.appr-card.waiting').length === 1 : () => !document.querySelector('.appr-card.waiting'), `còn ${left} thẻ`);
    }
    await over();
    must((await p.run(focus)).id === 'input', await p.run(focus));
    const last = await p.run(() => document.querySelector('#messages').textContent.includes('cho phép'));
    must(last, 'agent không nhận được câu trả lời');
  });
  await check('7. Đang gõ dở thì thẻ mới không cướp focus', async () => {
    await ask('hỏi');
    await p.type('đang gõ dở');
    await p.until(() => document.querySelector('.appr-card.waiting'), 'thẻ');
    await sleep(300);
    must((await p.run(focus)).id === 'input', 'focus bị lấy mất');
    must(await p.run(() => document.querySelector('#input').value) === 'đang gõ dở', 'mất chữ đang gõ');
    await p.run(() => { const i = document.querySelector('#input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); });
    await p.key('alt+a'); await p.key(TAB); await p.key('Enter');
    await over();
  });
  await check('7b. Thẻ hiện trước chữ đầu tiên: gõ tiếp vẫn vào ô nhập, không duyệt gì', async () => {
    await ask('hỏi');
    await p.until(() => document.activeElement?.matches('.appr-card.waiting'), 'focus vào thẻ');
    for (const k of ['d', 'e', 'n']) await p.key(k);
    const at = await p.run(() => ({ id: document.activeElement.id, text: document.querySelector('#input').value, cards: document.querySelectorAll('.appr-card.waiting').length }));
    must(at.id === 'input' && at.text === 'den' && at.cards === 1, at);
    await p.run(() => { const i = document.querySelector('#input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); });
    await p.key('alt+a'); await p.key(TAB); await p.key('Enter');
    await over();
  });
  await check('8. Escape ở ô nhập dừng lượt đang chạy', async () => {
    await ask('chậm');
    await p.until(running, 'đang chạy');
    await sleep(1200);
    await toInput();
    const t = Date.now();
    await p.key('Escape');
    await over();
    return `${Date.now() - t} ms`;
  });
  await check('9. Cài đặt: Ctrl+, mở, Escape đóng và trả focus về chỗ cũ', async () => {
    await toInput();
    await p.key('ctrl+,');
    await p.until(() => document.querySelector('dialog[open]'), 'cửa sổ cài đặt');
    for (let i = 0; i < 25; i += 1) { await p.key(TAB); must(await p.run(() => document.activeElement === document.body || Boolean(document.activeElement.closest('dialog[open]'))), 'Tab ra ngoài cửa sổ'); }
    await p.key('Escape');
    await p.until(() => !document.querySelector('dialog[open]'), 'đóng');
    must((await p.run(focus)).id === 'input', await p.run(focus));
  });
  await check('Hộp hỏi: đặt tên bằng phím, Escape là Huỷ, Enter là OK, focus về chỗ cũ', async () => {
    const box = () => p.until(() => document.querySelector('dialog[open]'), 'hộp hỏi');
    const gone = () => p.until(() => !document.querySelector('dialog[open]'), 'hộp hỏi đóng');
    const named = () => p.run(() => document.querySelector('#project-list').textContent.includes('Nhóm thử'));
    const open = (sel) => p.run((s) => { const b = document.querySelector(s); b.focus(); setTimeout(() => b.click(), 0); }, sel);
    await open('#btn-add-folder'); await box();
    await p.type('Nhóm thử'); await p.key('Escape'); await gone();
    await sleep(300);
    must(!(await named()), 'Escape mà vẫn tạo nhóm');
    must((await p.run(focus)).id === 'btn-add-folder', await p.run(focus));
    await open('#btn-add-folder'); await box();
    await p.type('Nhóm thử'); await p.key('Enter'); await gone();
    await p.until(() => document.querySelector('#project-list').textContent.includes('Nhóm thử'), 'nhóm mới trong danh sách');
    // deleting: Cancel keeps the chat
    await p.run(() => document.querySelector('#tab-chats').click());
    await p.until(() => document.querySelector('#chat-list .item button'), 'danh sách chat');
    const n = await p.run(() => document.querySelectorAll('#chat-list .item').length);
    await p.run(() => { setTimeout(() => document.querySelector('#chat-list .item:last-child button').click(), 0); }); await box();
    await shot('hop-hoi');
    await p.key('Escape'); await gone(); await sleep(300);
    must(await p.run(() => document.querySelectorAll('#chat-list .item').length) === n, 'Escape mà chat vẫn bị xoá');
    await p.run(() => document.querySelector('#tab-projects').click());
    await toInput();
  });
  await check('Dòng chat: tên dài vẫn thấy nút xoá; chat đang chạy thì nút mờ và nói lý do', async () => {
    const long = 'nghiên cứu tài khoản của tôi và bắt đầu làm thử việc này với một cái tên thật dài';
    await p.until(() => performance.now() > 5000, 'trang mở được một lúc'); // the lists follow what changes after its first look, 3 seconds in
    const shown = await p.run(() => localStorage.getItem('acm.chat'));
    const renamed = await p.run(async (title) => {
      const headers = { 'x-acm-token': document.querySelector('meta[name="acm-token"]').content, 'content-type': 'application/json' };
      const list = await (await fetch('/api/chats', { headers })).json();
      const { id } = list.find((c) => c.id !== localStorage.getItem('acm.chat'));
      const two = list.filter((c) => c.id === id || c.id === localStorage.getItem('acm.chat')).map((c) => ({ id: c.id, title: c.title }));
      for (const x of two) await fetch(`/api/chats/${x.id}`, { method: 'PATCH', headers, body: JSON.stringify({ title }) });
      return { other: id, two };
    }, long);
    const { other } = renamed;
    await ask('việc'); // it runs for 9 seconds
    await p.until(running, 'lượt đang chạy');
    const row = (list, id) => p.run(({ list, id }) => { // as when the pointer or the keyboard is on it
      const el = document.querySelector(`${list} [data-focus-key="c:${id}"]`); if (!el) return null;
      el.scrollIntoView({ block: 'nearest' }); el.focus();
      const b = el.querySelector('.item-act'); const name = el.querySelector('.item-name'); if (!b || !name) return { button: Boolean(b), name: name?.textContent };
      const r = b.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return { name: name.textContent, cut: name.scrollWidth > name.clientWidth, seen: b.contains(top) && r.right <= el.getBoundingClientRect().right, opacity: Number(getComputedStyle(b).opacity), off: b.getAttribute('aria-disabled') === 'true', title: b.title };
    }, { list, id });
    for (const [tab, list] of [['#tab-chats', '#chat-list'], ['#tab-projects', '#project-list']]) {
      await p.run((t) => document.querySelector(t).click(), tab);
      if (tab === '#tab-projects') { // its folder is a temporary one, and closed
        await p.run(() => document.querySelector('#project-temp').click());
        await p.until(() => { const head = document.querySelector('#project-list .proj-head'); if (head?.getAttribute('aria-expanded') === 'false') head.click(); return head; }, 'dự án trong danh sách');
      }
      for (let i = 0; i < 40 && !((await row(list, shown))?.off && (await row(list, other))?.name === long); i += 1) await sleep(150);
      const [free, busy] = [await row(list, other), await row(list, shown)];
      must(free?.name === long && free.cut && free.seen && free.opacity > 0.7 && !free.off, { list, free });
      must(busy?.name === long && busy.cut && busy.seen && busy.opacity > 0.3 && busy.opacity < 0.6 && busy.off && /dừng trước|stop it first/.test(busy.title), { list, busy }); // GitHub's computers show ACVX in English
      await shot(`dong-chat-${list.slice(1)}`);
      // pressing it says why, deletes nothing and asks nothing
      await p.run(({ list, id }) => document.querySelector(`${list} [data-focus-key="c:${id}"] .item-act`).click(), { list, id: shown });
      must(await p.run(() => /dừng trước|stop it first/.test(document.querySelector('#toasts').textContent) && !document.querySelector('dialog[open]')), 'không nói lý do');
      must(await p.run(({ list, id }) => Boolean(document.querySelector(`${list} [data-focus-key="c:${id}"]`)), { list, id: shown }), 'chat đang chạy bị xoá');
    }
    await p.run(() => document.querySelector('#project-temp').click());
    await over();
    // their own names again: a check further on looks for its chats by name
    await p.run(async (two) => {
      const headers = { 'x-acm-token': document.querySelector('meta[name="acm-token"]').content, 'content-type': 'application/json' };
      for (const x of two) await fetch(`/api/chats/${x.id}`, { method: 'PATCH', headers, body: JSON.stringify({ title: x.title }) });
    }, renamed.two);
    await p.run(() => document.querySelector('#tab-chats').click());
    const named = () => p.run((two) => two.every((x) => document.querySelector(`#chat-list [data-focus-key="c:${x.id}"] .item-name`)?.textContent === x.title), renamed.two);
    for (let i = 0; i < 100 && !(await named()); i += 1) await sleep(150);
    must(await named(), 'chat không về tên cũ');
    await toInput();
  });
  await check('10. Mở tin cũ hơn bằng Enter, chỗ đang đọc đứng yên', async () => {
    const before = await p.run(async () => { const b = document.querySelector('#messages > .more, #messages .more'); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })); b.focus(); /* as Tab goes there, from outside the chat */ await new Promise((ok) => setTimeout(ok, 400)); const m = document.querySelector('#messages > .msg'); m.dataset.mark = m.textContent.slice(0, 60); return { y: m.getBoundingClientRect().top, text: m.textContent.slice(0, 60), n: document.querySelectorAll('#messages > .msg').length }; });
    await p.key('Enter');
    await sleep(400);
    const after = await p.run((text) => { const m = [...document.querySelectorAll('#messages > .msg')].find((x) => x.textContent.slice(0, 60) === text); return { top: document.querySelector('#messages').scrollTop, anchors: CSS.supports('overflow-anchor', 'auto'), y: m?.getBoundingClientRect().top, n: document.querySelectorAll('#messages > .msg').length }; }, before.text);
    must(after.n > before.n, 'không thêm tin nào');
    must(Math.abs(after.y - before.y) < 5, { before, after });
    return `lệch ${Math.abs(after.y - before.y).toFixed(1)} px`;
  });

  for (const mode of ['light', 'dark']) {
    await check(`Giao diện ${mode === 'light' ? 'sáng' : 'tối'}: độ tương phản của chữ đang hiện`, async () => {
      await p.run((m) => { localStorage.setItem('acm.theme', JSON.stringify({ ...JSON.parse(localStorage.getItem('acm.theme') || '{}'), mode: m })); }, mode);
      await p.reload(); await sleep(300); await atChat();
      const scheme = await p.run(() => document.documentElement.dataset.scheme);
      must(scheme === mode, `đang là ${scheme}`);
      await ask('bước'); await over(); await ask('ba thẻ'); await p.until(three, 'ba thẻ');
      await sleep(400);
      const r = await p.run(contrast);
      await shot(`mau-${mode}`);
      for (let i = 0; i < 3; i += 1) { await p.key('alt+a'); await p.key(TAB); await p.key('Enter'); await sleep(250); }
      await over();
      must(!r.bad.length, `${r.bad.length} chỗ dưới mức: ${r.bad.join(' | ')}`);
      return `${r.seen} đoạn chữ`;
    });
  }
  await check('Zoom 200%: không tràn ngang, thẻ chờ duyệt thấy trọn', async () => {
    await size(640, 400, 2);
    const wide = await p.run(() => innerWidth);
    if (wide > 700) { await size(1280, 800); skip('Zoom 200%', `cửa sổ này không nhỏ hơn ${wide} px`); return 'không kiểm ở đây'; }
    await sleep(500);
    const tall = await p.run(() => document.querySelector('#input').clientHeight);
    must(tall < 50, `ô nhập trống mà cao ${tall} px`);
    await ask('hỏi');
    await p.until(() => document.querySelector('.appr-card.waiting'), 'thẻ');
    // the card is the last thing in the chat when you go to it; the list of tasks comes under it afterwards
    await p.run(() => {
      for (let el = document.querySelector('.appr-card.waiting'); el.id !== 'messages'; el = el.parentElement) for (let n = el.nextElementSibling; n; n = n.nextElementSibling) { n.dataset.later = n.style.display; n.style.display = 'none'; }
      const b = document.querySelector('#messages'); b.scrollTop = b.scrollHeight;
    });
    await sleep(300);
    await p.key('alt+a');
    await sleep(300);
    await p.run(() => {
      for (const n of document.querySelectorAll('[data-later]')) { n.style.display = n.dataset.later; delete n.dataset.later; }
      const d = document.createElement('div'); d.id = 'them-duoi-the'; d.style.cssText = 'height:200px;flex:none'; document.querySelector('#messages').append(d);
      let moves = 5; const move = () => { document.querySelector('#messages').scrollTop += 1; if (moves -= 1) requestAnimationFrame(move); }; move(); // as the browser does by itself while it lays out what came
    });
    await sleep(1600); // longer than a tick of the turn's clock
    const r = await p.run(() => { const c = document.querySelector('.appr-card.waiting').getBoundingClientRect(); const b = document.querySelector('#messages').getBoundingClientRect(); return { over: document.documentElement.scrollWidth - innerWidth, top: c.top - b.top, bottom: b.bottom - c.bottom }; });
    await p.run(() => document.querySelector('#them-duoi-the').remove());
    await p.key(TAB); await p.key('Enter');
    await over();
    await size(1280, 800);
    must(r.over <= 0 && r.top > -8 && r.bottom > -8, r);
    return 'cửa sổ 1280×800'
  });

  const stream = async (n) => {
    await ask(`dài ${n}`);
    await p.until(() => /Đoạn 3\./.test([...document.querySelectorAll('#messages .msg')].at(-1)?.textContent ?? ''), 'chữ đầu tiên', 30_000);
  };
  const whole = (n) => p.run((k) => { const t = [...document.querySelectorAll('#messages .msg')].at(-1).textContent; return Array.from({ length: k }, (_, i) => `Đoạn ${i + 1}.`).filter((x) => t.split(x).length !== 2); }, n);
  const up = () => p.run(() => { const b = document.querySelector('#messages'); b.dispatchEvent(new WheelEvent('wheel', { deltaY: -1500, bubbles: true })); b.scrollTop -= 1500; });
  // what is first in sight and where: the number of pixels above it may change, what you read may not
  const reading = () => p.run(() => {
    const b = document.querySelector('#messages'); const y = b.getBoundingClientRect().top;
    const m = [...b.querySelectorAll(':scope > .msg p')].find((x) => x.getBoundingClientRect().bottom > y + 4);
    return { text: m.textContent.replace(/\s+/g, ' ').slice(0, 60), y: Math.round(m.getBoundingClientRect().top - y), end: b.scrollHeight - b.scrollTop - b.clientHeight };
  });
  const still = (was, now) => must(was.end > 500 && was.text === now.text && Math.abs(was.y - now.y) < 5, `từ ${JSON.stringify(was)} sang ${JSON.stringify(now)}`);
  const toEnd = () => p.run(() => { const b = document.querySelector('#messages'); b.scrollTop = b.scrollHeight; });
  await check('Thẻ câu hỏi: bấm lại lựa chọn đang sáng thì bỏ chọn', async () => {
    const seen = await p.run(async () => {
      const { askCard } = await import('/ask.js');
      const q = (header) => ({ question: `${header}?`, header, multi: false, options: [{ label: 'A' }, { label: 'B' }] });
      const card = askCard([q('Một'), q('Hai')]);
      document.querySelector('#messages').append(card);
      const opts = [...card.querySelectorAll('.ask-opt')]; const submit = card.querySelector('.ask-foot button');
      const now = () => [...opts.map((o) => o.getAttribute('aria-pressed') === 'true' ? 1 : 0), submit.disabled ? 'khoá' : 'gửi được'].join(' ');
      opts[0].click(); opts[2].click(); const both = now();
      opts[0].click(); const back = now();
      card.remove();
      return `${both} | ${back}`;
    });
    must(seen === '1 0 1 0 gửi được | 0 0 1 0 khoá', seen);
  });
  await check('Đọc ở trên trong khi agent viết: không bị kéo xuống, đủ chữ', async () => {
    await stream(40);
    await up(); await sleep(200);
    const was = await reading();
    await over();
    await sleep(300);
    const now = await reading();
    const wrong = await whole(40);
    still(was, now);
    must(!wrong.length, `thiếu hoặc lặp: ${wrong}`);
    await p.run(() => { const b = document.querySelector('#messages'); b.scrollTop = b.scrollHeight; });
  });
  await check('Đọc ở trên lúc lượt vừa xong, máy chủ trả lời chậm: không bị kéo xuống', async () => {
    // the page looks for news every 3 s: here it surely does so while the turn that ended is still being read back
    await p.run(() => { const real = window.fetch; window.fetchWas = real; window.fetch = async (u, ...a) => { if (/\/api\/overview/.test(String(u))) await new Promise((ok) => setTimeout(ok, 4500)); return real(u, ...a); }; });
    try {
      await stream(12);
      await up(); await sleep(200);
      const was = await reading();
      await over();
      await sleep(6000);
      still(was, await reading());
    } finally { await p.run(() => { window.fetch = window.fetchWas; }); await toEnd(); }
  });
  await check('Đọc ở trên khi có tin mới từ ứng dụng khác: chỗ đang đọc đứng yên', async () => {
    process.env.ACM_HOME = join(profile, 'home', 'acm');
    const { appendChatTranscript, loadChat, saveChat } = await import('../src/chats.mjs');
    const { loadConfig } = await import('../src/config.mjs');
    const id = await p.run(() => localStorage.getItem('acm.chat'));
    await up(); await sleep(400);
    const was = await reading();
    const c = loadConfig();
    appendChatTranscript(c, id, [{ role: 'user', text: 'Viết từ ứng dụng khác' }, { role: 'assistant', text: 'Trả lời từ ứng dụng khác.\n\n'.repeat(20) }].map((x) => ({ ...x, at: new Date().toISOString() })));
    saveChat(c, loadChat(c, id));
    await p.until(() => /Trả lời từ ứng dụng khác/.test(document.querySelector('#messages').textContent), 'tin mới hiện ra', 15_000);
    await sleep(600);
    still(was, await reading());
    await toEnd();
  });
  if (desktop || flag('chats')) {
    await check('10 chat dài: mở lần lượt, mỗi chat đúng nội dung của nó, ở cuối chat', async () => {
      await p.run(() => { [...document.querySelectorAll('[role="tab"]')].find((t) => /^Chats?$/.test(t.textContent.trim())).click(); }); // the test's project is a temporary folder: not listed under Projects
      await sleep(800);
      // whose questions are on the page: the number alone in its text, not with the time after it
      const owners = () => p.run(() => {
        const found = new Set();
        const walk = document.createTreeWalker(document.querySelector('#messages'), NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) { const m = /^Câu hỏi \d+ của chat (\d+)$/.exec(walk.currentNode.data.trim()); if (m) found.add(m[1]); }
        return [...found];
      });
      for (let n = 1; n <= 10; n += 1) {
        const listed = await p.run((k) => { const all = [...document.querySelectorAll('#chat-list .item')]; const it = all.find((x) => x.querySelector('.item-title').textContent.trim().replace(/\D*$/, '') === `Chat dài ${k}`); it?.click(); return it ? null : all.map((x) => x.querySelector('.item-title').textContent.trim()); }, n);
        must(!listed, `chat ${n} không có trong danh sách: ${JSON.stringify(listed)}`);
        const end = Date.now() + 15000;
        while (!(await owners()).includes(String(n))) { must(Date.now() < end, `chat ${n} không hiện`); await sleep(50); }
        const mixed = (await owners()).filter((x) => x !== String(n));
        must(!mixed.length, `chat ${n} lẫn tin của chat ${mixed}`);
        await sleep(150);
        must(await p.run(gap) < 2, `chat ${n} cách cuối ${await p.run(gap)} px`);
      }
    });
  }
  if (desktop) {
    if (win) {
      await check('Đóng cửa sổ giữa lượt thì về khay, mở lại vẫn đủ chữ và ở cuối', async () => {
        await stream(40);
        const pids = () => execFileSync('powershell.exe', ['-NoProfile', '-Command', "@(Get-Process acvx).Count"], { encoding: 'utf8' }).trim();
        const seen = execFileSync('powershell.exe', ['-NoProfile', '-Command', "Add-Type -Name W -Namespace A -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool IsWindowVisible(IntPtr h);'; $p = Get-Process acvx | Where-Object MainWindowHandle; $h = $p.MainWindowHandle; $a = [A.W]::IsWindowVisible($h); $p.CloseMainWindow() | Out-Null; Start-Sleep 2; \"$a \" + [A.W]::IsWindowVisible($h)"], { encoding: 'utf8' }).trim();
        must(seen === 'True False' && pids() === '1', `cửa sổ hiện trước và sau khi đóng: ${seen}, tiến trình ${pids()}`);
        await over();
        spawn(desktop, [], { stdio: 'ignore' }); // a second start brings the first window back
        await sleep(2500);
        must(pids() === '1', `${pids()} tiến trình acvx sau khi mở lại`);
        const wrong = await whole(40);
        must(!wrong.length, `thiếu hoặc lặp: ${wrong}`);
        must(await p.run(gap) < 2, `cách cuối ${await p.run(gap)} px`);
      });
    } else skip('Đóng cửa sổ giữa lượt rồi mở lại từ khay', 'trên Linux đóng cửa sổ là thoát');
    await check('Tắt hẳn rồi mở lại ứng dụng: chat và câu trả lời còn nguyên, không hiện lại “Có gì mới”', async () => {
      await stream(12); await over(); // in the chat that is open now, whichever that is
      const last = () => [...[...document.querySelectorAll('#messages .msg')].at(-1).textContent.matchAll(/Đoạn \d+\./g)].join();
      const before = await p.run(last);
      await p.quit();
      p = await openDesktop();
      closeBrowser = () => p.quit();
      await atChat();
      must(!(await closeNews(p)), 'hiện lại phần có gì mới');
      const now = await p.run(last);
      must(before && now === before, { before, now });
      await shot('mo-lai');
    });
  }
  if (!cdp) skip('Tab nền', 'cửa sổ này không có tab'); else await check('Tab nền: lượt chạy xong khi tab bị che, quay lại vẫn đủ chữ và ở cuối', async () => {
    await stream(40);
    const other = await open('about:blank');
    await cdp('Target.activateTarget', { targetId: other.targetId });
    await sleep(300);
    const hidden = await p.run(() => document.hidden);
    await over();
    await cdp('Target.activateTarget', { targetId: p.targetId });
    await cdp('Target.closeTarget', { targetId: other.targetId });
    await sleep(500);
    const wrong = await whole(40);
    must(!wrong.length, `thiếu hoặc lặp: ${wrong}`);
    must(await p.run(gap) < 2, `cách cuối ${await p.run(gap)} px`);
    must(hidden, 'trình duyệt không che tab, nên chưa kiểm được');
  });
  for (const rate of [1, Number(flag('slow') ?? 4)]) {
    if (rate > 1 && !p.send) { skip(`Khung hình khi bộ xử lý chậm ${rate} lần`, 'WebKit không cho làm chậm bộ xử lý'); continue; }
    await check(`Khung hình trong lượt 60 đoạn, bộ xử lý chậm ${rate} lần`, async () => {
      await p.send?.('Emulation.setCPUThrottlingRate', { rate });
      await p.run(() => {
        const m = window.__m = { frames: [], long: [], on: true };
        m.po = new PerformanceObserver((l) => { for (const e of l.getEntries()) m.long.push(e.duration); });
        m.tasks = PerformanceObserver.supportedEntryTypes.includes('longtask');
        if (m.tasks) m.po.observe({ type: 'longtask' });
        let last = performance.now();
        const tick = (t) => { m.frames.push(t - last); last = t; if (m.on) requestAnimationFrame(tick); };
        requestAnimationFrame(tick);
      });
      await ask('dài 60');
      await p.until(running, 'đang chạy');
      await p.until(idle, 'lượt kết thúc', 180_000);
      const m = await p.run(() => { const x = window.__m; x.on = false; x.po.disconnect(); return { frames: x.frames.slice(1), long: x.long, tasks: x.tasks }; });
      await p.send?.('Emulation.setCPUThrottlingRate', { rate: 1 });
      const s = m.frames.sort((a, b) => a - b);
      const at = (q) => s[Math.min(s.length - 1, Math.floor(s.length * q))].toFixed(1);
      results.frames = [...(results.frames ?? []), { rate, n: s.length, p50: at(0.5), p95: at(0.95), max: at(1), long: m.long.length, longest: Math.round(Math.max(0, ...m.long)) }];
      return `n=${s.length}, p50 ${at(0.5)} ms, p95 ${at(0.95)} ms, dài nhất ${at(1)} ms, ${m.tasks ? `${m.long.length} long task (dài nhất ${Math.round(Math.max(0, ...m.long))} ms)` : 'trình duyệt này không báo long task'}`;
    });
  }
  const bad = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - bad}/${results.length} đạt${skipped.length ? `, ${skipped.length} mục chưa kiểm` : ''}. Trình đọc màn hình thật không nằm trong bài này.`);
  if (flag('json')) writeFileSync(flag('json'), JSON.stringify({ product, platform: process.platform, release: release(), cpu: cpus()[0]?.model, at: new Date().toISOString(), results: [...results], skipped, frames: results.frames }, null, 2));
  return bad ? 1 : 0;
}

let code = 1;
try { code = await main(); } catch (e) { console.error(e.message); }
await Promise.race([closeBrowser?.(), sleep(3000)]);
for (const kid of kids) { kid.removeAllListeners('exit'); kid.kill(); }
await sleep(800);
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* still closing: the system clears its temp folder */ }
process.exit(code);
