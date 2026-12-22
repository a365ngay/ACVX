/*
 * The agents' own programs on this computer, for the page: their versions, and bringing them up to date (cli-update.mjs).
 */
import { saveConfig } from '../config.mjs';
import { HttpError, readBody, sendJson } from './http.mjs';

/** `route(req, res, at)`: false when the request is not one of these. */
export function apiClis({ cfg, clis, env }) {
  const view = () => ({ auto: cfg().ui?.cliAutoUpdate === true, list: clis.list() });
  return async function route(req, res, { a, b, method, url }) {
    if (a !== 'clis') return false;
    if (!b && method === 'GET') {
      await clis.check(url.searchParams.get('fresh') === '1');
      return sendJson(res, 200, view());
    }
    if (!b && method === 'PATCH') {
      const { auto } = await readBody(req);
      if (typeof auto !== 'boolean') throw new HttpError(400, 'Thiếu auto');
      const c = cfg();
      c.ui = { ...c.ui, cliAutoUpdate: auto };
      saveConfig(c, env);
      return sendJson(res, 200, view());
    }
    if (b && method === 'POST') {
      if (!clis.want(b)) throw new HttpError(404, `Không có nền tảng ${b}`);
      return sendJson(res, 200, view());
    }
    return false;
  };
}
