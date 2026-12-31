/*
 * The queue of jobs (night/service.mjs) for this computer's own page. The phone has no such request (remote-view.mjs),
 * and the token an agent gets opens none of it (server.mjs).
 */
import { existsSync } from 'node:fs';

import { saveConfig } from '../config.mjs';
import { sameFolder } from '../projects.mjs';
import { HttpError, readBody, sendJson, str } from './http.mjs';

export function apiNights({ cfg, env, nights }) {
  return async function route(req, res, { a, b, c2, method, url }) {
    if (a !== 'nights') return false;
    if (!b && method === 'GET') return sendJson(res, 200, nights.list());
    if (!b && method === 'POST') {
      const x = await readBody(req) ?? {};
      return sendJson(res, 200, await nights.view((await nights.add({ ...x, cwd: str(x.cwd, 1000), account: str(x.account, 100) })).id));
    }
    if (b === 'settings' && method === 'POST') {
      const { cwd, on } = await readBody(req) ?? {};
      if (typeof on !== 'boolean' || typeof cwd !== 'string' || !existsSync(cwd)) throw new HttpError(400, 'Invalid project');
      const c = cfg();
      const others = (c.night?.projects ?? []).filter((p) => !sameFolder(p, cwd));
      c.night = { ...c.night, projects: on ? [...others, cwd] : others };
      saveConfig(c, env);
      if (!on) await nights.off(cwd);
      return sendJson(res, 200, nights.list());
    }
    if (b === 'accounts' && method === 'GET') return sendJson(res, 200, { accounts: nights.accounts(url.searchParams.get('cwd')) });
    if (b === 'limits' && method === 'POST') { const x = await readBody(req) ?? {}; return sendJson(res, 200, await nights.limits(str(x.cwd, 1000), str(x.account, 100))); }
    if (!b) return false;
    if (!c2 && method === 'GET') return sendJson(res, 200, await nights.view(b));
    if (c2 === 'diff' && method === 'GET') return sendJson(res, 200, await nights.diff(b, url.searchParams.get('path')));
    if (method !== 'POST') return false;
    const { version } = await readBody(req) ?? {};
    if (c2 === 'start') await nights.start(b);
    else if (c2 === 'stop') nights.stop(b);
    else if (c2 === 'approve') await nights.approve(b, version);
    else if (c2 === 'decline') { nights.decline(b, version); return sendJson(res, 200, nights.list()); }
    else return false;
    return sendJson(res, 200, await nights.view(b));
  };
}
