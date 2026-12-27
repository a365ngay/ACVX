/*
 * The review packages (review/service.mjs) for this computer's own page. The phone has no such request
 * (remote-view.mjs), and the token an agent gets opens none of it (server.mjs).
 */
import { saveConfig } from '../config.mjs';
import { HttpError, readBody, sendJson, str } from './http.mjs';

export function apiReviews({ cfg, env, reviews }) {
  return async function route(req, res, { a, b, c2, method, url }) {
    if (a !== 'reviews') return false;
    const list = () => sendJson(res, 200, { on: reviews.on(), items: reviews.on() ? reviews.list() : [] });
    if (!b && method === 'GET') return list();
    if (!b && method === 'POST') {
      const body = await readBody(req);
      return sendJson(res, 200, await reviews.view(reviews.create(str(body?.chat, 60), str(body?.change, 60)).id));
    }
    if (b === 'settings' && method === 'POST') {
      const { on } = await readBody(req);
      if (typeof on !== 'boolean') throw new HttpError(400, 'Invalid on');
      const c = cfg();
      c.review = { ...c.review, on };
      saveConfig(c, env);
      if (!on) await reviews.off();
      return list();
    }
    if (!b) return false;
    if (!c2 && method === 'GET') return sendJson(res, 200, await reviews.view(b));
    if (c2 === 'diff' && method === 'GET') return sendJson(res, 200, await reviews.diff(b, url.searchParams.get('path')));
    if (method !== 'POST') return false;
    if (c2 === 'run') reviews.run(b);
    else if (c2 === 'stop') reviews.stop(b);
    else if (c2 === 'decide') await reviews.decide(b, await readBody(req) ?? {});
    else return false;
    return sendJson(res, 200, await reviews.view(b));
  };
}
