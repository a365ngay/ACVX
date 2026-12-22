/*
 * The Android emulators on this computer, for the page: the list, one's screen, and what you do on it.
 * An agent's own calls come to /api/mobile instead (server.mjs), with the token of its turn.
 */
import { HttpError, readBody, sendJson, str } from './http.mjs';

/** `route(req, res, at)`: false when the request is not one of these. */
export function apiMobiles({ mobiles }) {
  return async function route(req, res, { a, b, c2, method, url }) {
    if (a !== 'mobiles') return false;
    try {
      if (!b && method === 'GET') return sendJson(res, 200, { mobiles: mobiles.list() });
      if (b && c2 === 'open' && method === 'POST') return sendJson(res, 200, await mobiles.open(b));
      if (b && c2 === 'close' && method === 'POST') { await mobiles.close(b); return sendJson(res, 200, { ok: true }); }
      if (b && c2 === 'shot' && method === 'GET') {
        const long = Math.min(2000, Math.max(200, Number(url.searchParams.get('long')) || 900));
        return sendJson(res, 200, await mobiles.shot(b, { long, was: str(url.searchParams.get('was'), 40) }));
      }
      if (b && c2 === 'act' && method === 'POST') { await mobiles.act(b, await readBody(req)); return sendJson(res, 200, { ok: true }); }
    } catch (e) {
      throw e instanceof HttpError ? e : new HttpError(400, e.message);
    }
    return false;
  };
}
