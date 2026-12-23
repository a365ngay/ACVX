/*
 * What ACVX's data takes on this computer, for the page, and clearing it (storage.mjs).
 */
import { COPY_LIMITS } from '../chat-copies.mjs';
import { saveConfig } from '../config.mjs';
import { KEEP_DAYS, storageUse } from '../storage.mjs';
import { HttpError, readBody, sendJson } from './http.mjs';

/** `route(req, res, at)`: false when the request is not one of these. */
export function apiStorage({ cfg, copies, upkeep, env }) {
  /** The copies of what was said in the chats (chat-copies.mjs): /api/storage/copies[/<chat>[/check|restore]]. */
  async function copiesRoute(req, res, { parts: [, , id, what], method, url }) {
    if (!id && method === 'GET') return sendJson(res, 200, await copies.view({ all: url.searchParams.get('all') === '1' }));
    if (!id && method === 'PATCH') {
      const { on, max } = await readBody(req);
      if ((on !== undefined && typeof on !== 'boolean') || (max !== undefined && !COPY_LIMITS.includes(max))) throw new HttpError(400, 'Cài đặt bản sao không hợp lệ');
      const c = cfg();
      c.chatCopies = { ...c.chatCopies, ...(on === undefined ? {} : { on }), ...(max === undefined ? {} : { max }) };
      saveConfig(c, env);
      copies.tick();
      return sendJson(res, 200, await copies.view());
    }
    if (!/^[0-9a-f]{8}$/.test(id ?? '')) return false;
    if (what === 'check' && method === 'POST') return sendJson(res, 200, await copies.check(id));
    // which generation: the newest, unless one is named
    const n = method === 'POST' ? (await readBody(req)).n ?? null : url.searchParams.has('n') ? Number(url.searchParams.get('n')) : null;
    if (n !== null && !(Number.isInteger(n) && n >= 0)) throw new HttpError(400, 'Cài đặt bản sao không hợp lệ');
    if (what === 'restore' && method === 'POST') return sendJson(res, 200, await copies.restore(id, n ?? -1));
    if (!what && method === 'DELETE') { await copies.drop(id, n); return sendJson(res, 200, await copies.view()); }
    return false;
  }
  return async function route(req, res, at) {
    const { a, b, method, url } = at;
    if (a !== 'storage') return false;
    if (b === 'copies') return copiesRoute(req, res, at);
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
    // first a look at what would go, then a yes to that very look; a store that goes whole is named by itself
    if (b === 'look' && method === 'POST') { upkeep.look(); return sendJson(res, 202, upkeep.view(cfg())); }
    if (b === 'look' && method === 'DELETE') { upkeep.forget(); return sendJson(res, 200, upkeep.view(cfg())); }
    if (b === 'tidy' && method === 'POST') {
      const { look, whole = [] } = await readBody(req);
      if (typeof look !== 'string' || !Array.isArray(whole) || whole.some((k) => typeof k !== 'string')) throw new HttpError(400, 'Hãy xem trước những gì sẽ bị dọn');
      if (!upkeep.agree({ id: look, whole })) throw new HttpError(409, 'Bản xem trước đã cũ. Hãy xem lại rồi xác nhận.');
      return sendJson(res, 202, upkeep.view(cfg()));
    }
    if (b === 'tidy' && method === 'DELETE') { upkeep.stop(); return sendJson(res, 200, upkeep.view(cfg())); }
    return false;
  };
}
