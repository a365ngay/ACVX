/*
 * acm's side of its browser extension. Each Chrome / Edge profile with the extension keeps one
 * WebSocket to acm (/ext). It proves itself with the key acm wrote into the extension folder, says
 * which profile it is (a random id it keeps), and then does what acm asks: list / open / close
 * tabs, send DevTools commands to a tab (chrome.debugger). Events come back the same way.
 *
 * You allow this once, by installing the extension in a profile; there is no other prompt.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { acmHome } from './paths.mjs';
import { acceptWebSocket } from './ws-server.mjs';

const SRC = join(dirname(fileURLToPath(import.meta.url)), 'extension');

/** The version of the extension in this acm (an older one running in a browser reloads itself). */
export const EXT_VERSION = (() => { try { return JSON.parse(readFileSync(join(SRC, 'manifest.json'), 'utf8')).version; } catch { return null; } })();

export const extensionDir = (env = process.env) => join(acmHome(env), 'extension');

/** Write the extension (with this acm's address and key) to ~/.acm/extension; returns the folder. */
export function writeExtension(cfg, port, env = process.env) {
  cfg.extension ??= {};
  cfg.extension.key ??= randomBytes(24).toString('hex');
  const dir = extensionDir(env);
  mkdirSync(dir, { recursive: true });
  cpSync(SRC, dir, { recursive: true });
  const conf = `// written by acm: where acm runs on this computer and the key it expects\nexport const ACM_URL = 'http://127.0.0.1:${Number(port)}';\nexport const ACM_KEY = '${cfg.extension.key}';\n`;
  const file = join(dir, 'config.js');
  if (!existsSync(file) || readFileSync(file, 'utf8') !== conf) writeFileSync(file, conf);
  return dir;
}

const same = (a, b) => {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && timingSafeEqual(x, y);
};

export function createExtHub({ cfg, saveCfg }) {
  const live = new Map(); // instance id -> { ws, kind, version, calls, nextId, listeners }

  // Extension replies use the current socket, even for a request from a previous
  // connection. Never recycle ids across reconnects or server restarts.
  let nextCall = randomBytes(5).readUIntBE(0, 5);
  function nameOf(id) { return cfg().extension?.names?.[id] ?? null; }

  function handle(req, socket) {
    const ws = acceptWebSocket(req, socket);
    if (!ws) return;
    let inst = null;
    let watchdog;
    let lastSeen;
    // The extension sends a heartbeat every 20 s. Allow two missed beats and
    // a grace period for delayed socket reads after Windows resumes.
    const arm = (delay = 50_000) => {
      watchdog = setTimeout(() => {
        if (live.get(inst.id) !== inst) return;
        const remaining = 50_000 - (Date.now() - lastSeen);
        if (remaining > 0) return arm(Math.min(remaining, 50_000));
        console.warn('[ACVX Chrome] no extension traffic for 50s, reconnecting');
        ws.close();
      }, delay);
      watchdog.unref?.();
    };
    const timer = setTimeout(() => { if (!inst) ws.close(); }, 5000);
    ws.onMessage((text) => {
      let m;
      try { m = JSON.parse(text); } catch { return; }
      if (!inst) {
        if (m.type !== 'hello' || !same(m.key, cfg().extension?.key) || !/^[0-9a-f-]{36}$/.test(m.id ?? '')) { ws.close(); return; }
        clearTimeout(timer);
        live.get(m.id)?.ws.close(); // the same profile reconnected
        inst = { id: m.id, ws, kind: m.kind === 'edge' ? 'edge' : 'chrome', version: String(m.version ?? ''), calls: new Map(), listeners: new Set(), at: Date.now() };
        live.set(m.id, inst);
        away.delete(m.id);
        lastSeen = Date.now();
        arm();
        const c = cfg();
        c.extension.seen ??= {};
        if (!c.extension.seen[m.id]) { c.extension.seen[m.id] = { kind: inst.kind, first: Date.now() }; saveCfg(c); }
        ws.send(JSON.stringify({ type: 'welcome', name: nameOf(m.id), version: EXT_VERSION }));
        return;
      }
      if (ws.closed || live.get(inst.id) !== inst) return;
      lastSeen = Date.now();
      if (m.type === 'reply') {
        const p = inst.calls.get(m.id);
        if (!p) return;
        inst.calls.delete(m.id);
        if (m.error) p.reject(new Error(m.error)); else p.resolve(m.result);
        return;
      }
      if (m.type === 'event' || m.type === 'detached' || m.type === 'tab') for (const f of inst.listeners) f(m);
    });
    ws.onClose(() => {
      clearTimeout(watchdog);
      clearTimeout(timer);
      if (!inst) return;
      if (live.get(inst.id) === inst) live.delete(inst.id);
      for (const p of inst.calls.values()) p.reject(new Error('Extension đã ngắt kết nối'));
      inst.calls.clear();
      for (const f of inst.listeners) f({ type: 'closed' });
    });
  }

  /** Ask one profile's extension to do something. */
  function call(id, cmd, args = {}, timeout = 20_000) {
    const inst = live.get(id);
    if (!inst) return Promise.reject(new Error('Profile này chưa nối (mở trình duyệt có extension ACVX)'));
    // Only tabs.query is safe to repeat. Both attempts share the original
    // deadline. A late first reply is valid until either request completes.
    const n = nextCall++;
    return new Promise((resolve, reject) => {
      let retry;
      let second;
      const finish = (done, value) => {
        clearTimeout(deadline);
        clearTimeout(retry);
        inst.calls.delete(n);
        if (second !== undefined) inst.calls.delete(second);
        done(value);
      };
      const entry = {
        resolve: value => finish(resolve, value),
        reject: error => finish(reject, error),
      };
      const deadline = setTimeout(() => {
        const op = cmd === 'cdp' ? args.method : cmd;
        console.warn('[ACVX Chrome] timeout', op, timeout, 'ms');
        entry.reject(new Error(`${cmd}: quá thời gian`));
      }, timeout);
      const send = key => {
        inst.calls.set(key, entry);
        try { inst.ws.send(JSON.stringify({ type: 'call', id: key, cmd, args })); }
        catch (err) { entry.reject(err); }
      };
      if (cmd === 'tabs') {
        retry = setTimeout(() => {
          if (live.get(id) === inst && inst.calls.has(n)) send(second = nextCall++);
        }, Math.min(5000, timeout / 2));
      }
      send(n);
    });
  }

  function listen(id, f) {
    const inst = live.get(id);
    if (!inst) return () => {};
    inst.listeners.add(f);
    return () => inst.listeners.delete(f);
  }

  /** Every profile that ever connected, as browsers acm can drive ("ext:<id>"). */
  function browsers() {
    const c = cfg();
    const out = {};
    for (const [id, s] of Object.entries(c.extension?.seen ?? {})) {
      const on = live.get(id);
      const kind = on?.kind ?? s.kind ?? 'chrome';
      out[`ext:${id}`] = { name: nameOf(id) ?? `${kind === 'edge' ? 'Edge' : 'Chrome'} (extension ${id.slice(0, 4)})`, kind, ext: id, connected: Boolean(on), version: on?.version ?? null };
    }
    return out;
  }

  function rename(id, name) {
    const c = cfg();
    if (!c.extension?.seen?.[id]) throw new Error('Không có profile này');
    c.extension.names ??= {};
    const n = String(name ?? '').trim().slice(0, 60);
    if (n) c.extension.names[id] = n; else delete c.extension.names[id];
    saveCfg(c);
    live.get(id)?.ws.send(JSON.stringify({ type: 'welcome', name: n || null }));
  }

  function forget(id) {
    const c = cfg();
    delete c.extension?.seen?.[id];
    delete c.extension?.names?.[id];
    saveCfg(c);
    live.get(id)?.ws.close();
  }

  /*
   * Which profile of your everyday browser an extension lives in. The extension cannot tell (no
   * API gives the profile folder), so acm opens a marked tab in that profile with the browser's
   * own command line and asks the connected extensions which of them got it. The answer is kept
   * (cfg.extension.links), so it is asked once per profile.
   */
  const KEY_RE = /^[\w-]+:[\w .-]+$/;
  function linkedTo(key) {
    const c = cfg();
    return Object.entries(c.extension?.links ?? {}).find(([id, k]) => k === key && c.extension?.seen?.[id])?.[0] ?? null;
  }
  function link(id, key) {
    if (!KEY_RE.test(key)) throw new Error('Profile không hợp lệ');
    const c = cfg();
    if (!c.extension?.seen?.[id]) throw new Error('Không có extension này');
    c.extension.links ??= {};
    for (const [other, k] of Object.entries(c.extension.links)) if (k === key || other === id) delete c.extension.links[other];
    c.extension.links[id] = key;
    saveCfg(c);
  }
  const away = new Set(); // extensions that were waited for in vain: their browser is closed
  /**
   * An extension that sleeps is back within its alarm. One that was not had no browser to wake it, and says so itself once
   * there is one: until then the next turn waits `again` ms for it, not the whole time anew.
   */
  async function waitFor(id, ms, signal = null, { again = ms } = {}) {
    const end = performance.now() + (away.has(id) ? Math.min(again, ms) : ms);
    while (!live.has(id) && performance.now() < end && !signal?.aborted) await new Promise((r) => setTimeout(r, 300));
    if (live.has(id)) away.delete(id); else if (!signal?.aborted) away.add(id);
    return live.has(id);
  }
  const missed = new Map(); // key -> when a probe found no extension there (not asked again for a while)
  /**
   * open(url) opens url in that profile; the extension that shows the tab is the profile's.
   * Only extensions of that browser kind not linked to another profile are asked.
   */
  async function identify(key, kind, probeBase, open, { timeout = 15_000 } = {}) {
    if (Date.now() - (missed.get(key) ?? 0) < 30 * 60_000) return null;
    const nonce = randomBytes(8).toString('hex');
    const url = `${probeBase}?n=${nonce}`;
    const taken = new Set(Object.keys(cfg().extension?.links ?? {}));
    // no extension of that browser left to match: nothing to open
    if (!Object.entries(cfg().extension?.seen ?? {}).some(([id, s]) => (s.kind ?? 'chrome') === kind && !taken.has(id))) return null;
    open(url);
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      await new Promise((r) => setTimeout(r, 500));
      for (const inst of [...live.values()]) {
        if (inst.kind !== kind || taken.has(inst.id)) continue;
        let tabs;
        try { tabs = await call(inst.id, 'tabs', {}, 3000); } catch { continue; }
        const t = tabs.find((x) => String(x.url ?? '').includes(nonce));
        if (!t) continue;
        link(inst.id, key);
        call(inst.id, 'close', { tabId: t.tabId }).catch(() => {});
        return inst.id;
      }
    }
    missed.set(key, Date.now());
    return null;
  }

  return { handle, call, listen, browsers, rename, forget, connected: (id) => live.has(id), linkedTo, link, waitFor, identify };
}
