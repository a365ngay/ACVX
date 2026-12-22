/*
 * What ACVX's data takes on this computer, for the page, and clearing it (storage.mjs).
 */
import { saveConfig } from '../config.mjs';
import { KEEP_DAYS, storageUse } from '../storage.mjs';
import { HttpError, readBody, sendJson } from './http.mjs';

/** `route(req, res, at)`: false when the request is not one of these. */
export function apiStorage({ cfg, upkeep, env }) {
  return async function route(req, res, { a, b, method, url }) {
    if (a !== 'storage') return false;
    if (!b && method === 'GET') {
      const c = cfg();
      return sendJson(res, 200, { ...upkeep.view(c), ...(url.searchParams.get('use') === '1' ? { use: await storageUse(c) } : {}) });
    }
    if (!b && method === 'PATCH') {
      const { auto, days } = await readBody(req);
      if (auto !== undefined && typeof auto !== 'boolean') throw new HttpError(400, 'Thiếu auto');
      if (days !== undefined && !KEEP_DAYS.includes(days)) throw new HttpError(400, 'Số ngày không hợp lệ');
      const c = cfg();
      c.storage = { ...c.storage, ...(auto === undefined ? {} : { auto }), ...(days === undefined ? {} : { days }) };
      saveConfig(c, env);
      return sendJson(res, 200, upkeep.view(c));
    }
    if (b === 'tidy' && method === 'POST') { upkeep.start(); return sendJson(res, 202, upkeep.view(cfg())); }
    if (b === 'tidy' && method === 'DELETE') { upkeep.stop(); return sendJson(res, 200, upkeep.view(cfg())); }
    return false;
  };
}
