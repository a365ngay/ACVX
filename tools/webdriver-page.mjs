/*
 * The same small "page" ui-check.mjs uses, over WebDriver: for the web views that have no DevTools
 * protocol. Linux: the app's own WebKitGTK window through WebKitWebDriver. macOS: Safari (the engine of WKWebView).
 */
const KEYS = { Enter: '\uE007', Tab: '\uE004', Escape: '\uE00C', ArrowDown: '\uE015', ArrowUp: '\uE013', alt: '\uE00A', ctrl: '\uE009', shift: '\uE008' };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

export async function webdriver(base, capabilities) {
  const call = async (method, path, body) => {
    const r = await fetch(`${base}${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}), signal: AbortSignal.timeout(90_000) }).catch((e) => { throw new Error(`${method} ${path}: ${e.cause?.code ?? e.message}`); });
    const { value } = await r.json();
    if (!r.ok) throw new Error(`${path}: ${value?.error} ${value?.message ?? ''}`.slice(0, 400));
    return value;
  };
  for (let i = 0; ; i += 1) { try { await call('GET', '/status'); break; } catch (e) { if (i > 60) throw e; await sleep(250); } }
  const made = await call('POST', '/session', { capabilities: { alwaysMatch: capabilities } });
  const at = `/session/${made.sessionId}`;
  await call('POST', `${at}/timeouts`, { script: 60_000 });
  const run = async (fn, ...args) => {
    const r = await call('POST', `${at}/execute/async`, { script: `const done = arguments[arguments.length - 1]; const args = Array.prototype.slice.call(arguments, 0, -1); Promise.resolve().then(() => (${fn})(...args)).then((v) => done({ v: v === undefined ? null : v }), (e) => done({ e: String(e && e.stack || e) }));`, args });
    if (r?.e) throw new Error(r.e);
    return r?.v;
  };
  return {
    product: `${made.capabilities.browserName} ${made.capabilities.browserVersion}`,
    close: () => call('DELETE', at),
    open: (url) => call('POST', `${at}/url`, { url }),
    reload: () => call('POST', `${at}/refresh`, {}),
    // the page's own size, as everywhere else: a browser's bars come on top of it
    async size(width, height) {
      await call('POST', `${at}/window/rect`, { width, height });
      const bars = await run(() => [outerWidth - innerWidth, outerHeight - innerHeight]);
      if (bars.some((x) => x > 0)) await call('POST', `${at}/window/rect`, { width: width + Math.max(0, bars[0]), height: height + Math.max(0, bars[1]) });
    },
    picture: () => call('GET', `${at}/screenshot`),
    run,
    key(what) {
      const keys = what.split('+').map((k) => KEYS[k] ?? k);
      return call('POST', `${at}/actions`, { actions: [{ type: 'key', id: 'k', actions: [...keys.map((value) => ({ type: 'keyDown', value })), ...keys.reverse().map((value) => ({ type: 'keyUp', value }))] }] });
    },
    // sent keys lose letters such as "ẻ"; this is how an input method puts text in
    type: (text) => run((t) => { document.execCommand('insertText', false, t); }, text),
    async until(fn, what, ms = 15_000) {
      const end = Date.now() + ms;
      for (;;) {
        const v = await run(fn);
        if (v) return v;
        if (Date.now() > end) throw new Error(`chờ quá ${ms / 1000} giây: ${what}`);
        await sleep(60);
      }
    },
  };
}
