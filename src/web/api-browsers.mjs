/*
 * The browsers agents may use: yours through the extension, or ones ACVX starts.
 */
import { spawn } from 'node:child_process';

import { cleanUrl } from '../browser-log.mjs';
import { activateTab, act as browserAct, closeTab, disconnect as disconnectCdp, listTabs, newTab, screenshot } from '../cdp.mjs';
import {
  BROWSER_KINDS, REAL_BROWSERS, addBrowser, allBrowsers, browserPoint, browserStatus, debugEndpoint, findBrowserExe, forgetContexts, profileContext,
  realProfiles, removeBrowser, routeViaExtension, startBrowser, startChrome,
} from '../chrome.mjs';
import { saveConfig } from '../config.mjs';
import { extensionDir, writeExtension } from '../ext-hub.mjs';
import { localPackageBin } from '../npx-local.mjs';
import { HttpError, readBody, sendJson, str } from './http.mjs';

/** `route(req, res, at)`: false when the request is not one of these. */
export function apiBrowsers({ browserLog, cfg, env, EXT_WAIT_MS, hub }) {
  return async function route(req, res, { a, b, c2, method, url }) {
    if (a === 'browsers' && !b && method === 'GET') {
      return sendJson(res, 200, {
        browsers: await browserStatus(cfg(), env),
        kinds: Object.fromEntries(Object.entries(BROWSER_KINDS).map(([k, v]) => [k, v.label])),
        // profiles of your everyday Chrome / Edge, to name one (folder + display name only)
        profiles: Object.fromEntries(Object.entries(REAL_BROWSERS).filter(([, r]) => findBrowserExe(r.kind, env)).map(([k, r]) => [k, { label: r.name, list: realProfiles(r, env) }])),
      });
    }
    if (a === 'browsers' && !b && method === 'POST') {
      const body = await readBody(req);
      const c = cfg();
      let id;
      try { id = addBrowser(c, { name: body.name, kind: body.kind, profile: body.profile }, env); } catch (e) { throw new HttpError(400, e.message); }
      saveConfig(c, env);
      return sendJson(res, 200, { id, browsers: await browserStatus(c, env) });
    }
    if (a === 'browsers' && b?.startsWith('ext:') && !c2 && method === 'DELETE') {
      try { hub.forget(b.slice(4)); } catch (e) { throw new HttpError(404, e.message); }
      return sendJson(res, 200, { browsers: await browserStatus(cfg(), env) });
    }
    if (a === 'browsers' && b?.startsWith('ext:') && !c2 && method === 'PATCH') {
      const body = await readBody(req);
      try { hub.rename(b.slice(4), str(body.name ?? '', 60)); } catch (e) { throw new HttpError(404, e.message); }
      return sendJson(res, 200, { browsers: await browserStatus(cfg(), env) });
    }
    if (a === 'extension' && !b && method === 'POST') {
      // (re)write the extension folder and show it, plus the browser's extensions page
      const c = cfg();
      const dir = writeExtension(c, req.socket.localPort, env);
      saveConfig(c, env);
      const kind = str((await readBody(req)).kind ?? 'chrome', 10) === 'edge' ? 'edge' : 'chrome';
      const exe = findBrowserExe(kind, env);
      if (exe) spawn(exe, [kind === 'edge' ? 'edge://extensions' : 'chrome://extensions'], { detached: true, stdio: 'ignore' }).unref();
      if (process.platform === 'win32') spawn('explorer.exe', [dir], { detached: true, stdio: 'ignore' }).unref();
      return sendJson(res, 200, { dir });
    }
    if (a === 'extension' && !b && method === 'GET') return sendJson(res, 200, { dir: extensionDir(env) });
    if (a === 'browsers' && b && !c2 && method === 'DELETE') {
      const c = cfg();
      try { removeBrowser(c, b); } catch (e) { throw new HttpError(404, e.message); }
      saveConfig(c, env);
      return sendJson(res, 200, { browsers: await browserStatus(c, env) });
    }
    // acm driving a browser itself (the browser pane): tabs, screenshot, click / type / scroll
    if (a === 'browsers' && b && ['tabs', 'shot', 'act'].includes(c2)) {
      let br = allBrowsers(cfg(), env)[b];
      if (!br) throw new HttpError(404, 'Không có trình duyệt này');
      // a profile already linked to its extension goes through it (no prompt; no probe tab here)
      const viaExt = br.real && br.profile ? await routeViaExtension(br, hub, { probe: false, env }).catch(() => null) : null;
      const eb = viaExt ? allBrowsers(cfg(), env)[viaExt] : null;
      if (eb) br = { ...eb, name: br.name };
      let pt = browserPoint(br, env); // port, or { ws } for your everyday browser
      const up = br.real || br.ext ? Boolean(pt) : Boolean(await debugEndpoint(br.port));
      const off = () => new HttpError(409, br.ext ? `${br.name} chưa nối: mở trình duyệt / profile đó` : br.real ? `${br.name} chưa bật Remote debugging: bấm "Mở" rồi bật trong trang ${br.inspect}` : `${br.name} chưa mở`);
      try {
        // one profile of your everyday browser: only its tabs, new tabs open in it
        const ctx = up && br.profile ? (await profileContext(br, () => listTabs(pt, { all: true }), env)).context : null;
        const tabsOf = async () => (await listTabs(pt)).filter((t) => !ctx || t.context === ctx).map(({ ws, context, ...t }) => t);
        if (c2 === 'tabs' && method === 'GET') return sendJson(res, 200, { running: up, real: Boolean(br.real), ext: Boolean(br.ext), tabs: up ? await tabsOf() : [] });
        if (c2 === 'tabs' && method === 'POST') {
          const body = await readBody(req);
          if (!up) {
            if (br.real || br.ext) throw off();
            const r = await startBrowser(cfg(), b, env);
            if (!r.browser) throw new HttpError(502, r.warning ?? 'Trình duyệt chưa sẵn sàng');
          }
          const url = str(body.url ?? '', 4000);
          const tab = await newTab(pt, /^(https?:|about:blank$)/i.test(url) ? url : 'about:blank', { context: ctx });
          browserLog.add(str(body.chat, 40), br.name, { a: 'newtab', url: cleanUrl(tab.url || url) });
          return sendJson(res, 200, { tab });
        }
        if (!up) throw off();
        if (c2 === 'shot' && method === 'GET') return sendJson(res, 200, await screenshot(pt, str(url.searchParams.get('tab'), 100)));
        if (c2 === 'act' && method === 'POST') {
          const body = await readBody(req);
          const tab = str(body.tab, 100);
          const chatId = str(body.chat, 40);
          const pageOf = async () => {
            const t = (await listTabs(pt).catch(() => [])).find((x) => x.id === tab);
            return t ? { title: String(t.title ?? '').slice(0, 80) || undefined, url: cleanUrl(t.url) || undefined } : {};
          };
          if (body.action === 'close') {
            const ok = await closeTab(pt, tab);
            browserLog.add(chatId, br.name, { a: 'close' });
            return sendJson(res, 200, { ok });
          }
          if (body.action === 'activate') {
            const ok = await activateTab(pt, tab);
            browserLog.add(chatId, br.name, { a: 'activate', ...(await pageOf()) });
            return sendJson(res, 200, { ok });
          }
          const r = await browserAct(pt, tab, body);
          if (chatId) {
            const a = body.action;
            const step = a === 'navigate' ? { a, url: cleanUrl(r.url) }
              : a === 'type' ? { a, n: String(body.text ?? '').length }
                : a === 'key' ? { a, key: str(body.key, 20), ...(Array.isArray(body.mods) && body.mods.length ? { mods: body.mods.filter((m) => typeof m === 'string').slice(0, 4) } : {}) }
                  : a === 'click' ? { a, ...(Number(body.count) > 1 ? { count: 2 } : {}), ...(await pageOf()) }
                    : a === 'scroll' ? { a, ...(await pageOf()) }
                      : { a };
            browserLog.add(chatId, br.name, step);
          }
          return sendJson(res, 200, r);
        }
      } catch (e) {
        if (e instanceof HttpError) throw e;
        throw new HttpError(400, e.message);
      }
    }
    if (a === 'browsers' && b && c2 === 'disconnect' && method === 'POST') {
      // drop acm's link to your everyday browser; the next use connects (and asks you) again
      const br = allBrowsers(cfg(), env)[b];
      if (!br?.real) throw new HttpError(400, 'Chỉ dùng cho trình duyệt hằng ngày');
      const pt = browserPoint(br, env);
      if (pt) disconnectCdp(pt);
      forgetContexts(br.parent ?? br.id);
      return sendJson(res, 200, { ok: true });
    }
    if (a === 'browsers' && b && c2 === 'test' && method === 'POST') {
      // "Kiểm tra": connect now and count the tabs (an everyday browser asks you to allow)
      let br = allBrowsers(cfg(), env)[b];
      if (!br) throw new HttpError(404, 'Không có trình duyệt này');
      // the agent's browser tool: already on this machine, or fetched by npx on its first run
      const tool = localPackageBin('chrome-devtools-mcp@latest', { env }) ? 'ready' : 'download';
      if (br.ext && !br.connected) {
        // asleep or just started: give the extension the time it takes to reconnect by itself
        if (!(await hub.waitFor(br.ext, EXT_WAIT_MS))) throw new HttpError(409, `${br.name} chưa nối với ACVX sau ${EXT_WAIT_MS / 1000} giây: mở trình duyệt / profile đó và kiểm tra extension ACVX đang bật`);
        br = allBrowsers(cfg(), env)[b] ?? br;
      }
      const pt = browserPoint(br, env);
      if (!pt) throw new HttpError(409, br.real ? `${br.name} chưa bật Remote debugging (trang ${br.inspect})` : `${br.name} chưa nối với ACVX`);
      if (!br.real && !br.ext && !(await debugEndpoint(pt))) throw new HttpError(409, `${br.name} chưa mở: bấm "Mở"`);
      try { return sendJson(res, 200, { ok: true, tabs: (await listTabs(pt)).length, tool }); } catch (e) { throw new HttpError(502, e.message); }
    }
    if (a === 'browsers' && b && c2 === 'open' && method === 'POST') {
      try { return sendJson(res, 200, await startBrowser(cfg(), b, env)); } catch (e) { throw new HttpError(400, e.message); }
    }
    if (a === 'chrome' && method === 'POST') {
      const c = cfg();
      const r = await startChrome(c, env);
      return sendJson(res, 200, r);
    }
    if (a === 'chrome' && method === 'GET') {
      const info = await debugEndpoint(cfg().chrome?.port ?? 9222);
      return sendJson(res, 200, { running: Boolean(info), browser: info?.Browser ?? null });
    }
    return false;
  };
}
