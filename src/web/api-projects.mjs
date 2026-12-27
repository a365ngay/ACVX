/*
 * Projects and their folders, and moving everything to another computer.
 */
import { isAbsolute } from 'node:path';

import { deleteChat, listChats, mustBeSaved } from '../chats.mjs';
import {
  addProject, createFolder, deleteFolder, listFolders, listProjects, normCwd, projectCheck, projectItems, setFolderOrder, setHidden,
  setProjectAccounts, setProjectCheck, setProjectFolder, setProjectName, setProjectOrder, updateFolder,
} from '../projects.mjs';
import { within } from '../path-map.mjs';
import { packFile, packIn, packProject, planProject, takePack } from '../project-pack.mjs';
import { relocateProject } from '../relocate.mjs';
import { importPack, importsLeft, recoverImports } from '../take-in.mjs';
import { exportPack, inspectPack, suggestMap } from '../transfer.mjs';
import { suggestChecks } from '../verify.mjs';
import { HttpError, readBody, sendJson, str } from './http.mjs';
import { pickFolder, pickPackFile } from './pickers.mjs';

/** `route(req, res, at)`: false when the request is not one of these. */
export function apiProjects({ cfg, env, externalOf, folderBusy, relay, runIndex, running }) {
  // Export / import to another machine: one job at a time, followed by the page through polling.
  const transfer = { kind: null, running: false, file: null, progress: null, result: null, error: null, resumed: false, startedAt: null, finishedAt: null };
  const busy = (id) => running.has(id) || Boolean(externalOf(id));
  function startTransfer(kind, file, job, resumed = false) {
    if (transfer.running) throw new HttpError(409, transfer.kind === 'export' ? 'Đang xuất dữ liệu, chờ xong đã' : 'Đang nhập dữ liệu, chờ xong đã');
    Object.assign(transfer, { kind, running: true, file, progress: null, result: null, error: null, resumed, startedAt: Date.now(), finishedAt: null });
    const onProgress = (p) => { transfer.progress = { ...p }; };
    job(onProgress).then((r) => { transfer.result = r; }, (e) => { transfer.error = e.message; }).finally(() => {
      transfer.running = false;
      transfer.finishedAt = Date.now();
      if (kind === 'import' && !transfer.error) runIndex(); // new history: index it now, not in 5 minutes
    });
  }
  /** An import that ACVX was stopped in goes on, as if you had pressed it again. */
  function goOnImport() {
    const c = cfg();
    if (importsLeft(c)) startTransfer('import', null, () => recoverImports(c, { env, busy }), true);
  }
  return Object.assign(route, { goOnImport });
  async function route(req, res, { a, b, c2, method, url }) {
    if (a === 'projects' && !b && method === 'GET') {
      return sendJson(res, 200, listProjects(cfg(), { includeTemp: url.searchParams.get('temp') === '1', includeHidden: url.searchParams.get('hidden') === '1' }));
    }
    // the project's own check command, and those its files suggest (nothing is run)
    if (a === 'projects' && b === 'check' && method === 'GET') {
      const cwd = str(url.searchParams.get('cwd'), 1000);
      if (!cwd) throw new HttpError(400, 'Thiếu thư mục');
      return sendJson(res, 200, { check: projectCheck(cfg(), cwd), suggest: suggestChecks(cwd) });
    }
    // the user's own tree of nhóm (cha › con › …) that project folders are filed under
    if (a === 'projects' && b === 'folders') {
      const id = c2 ? str(c2, 40) : null;
      const bad = (fn) => { try { return fn(); } catch (e) { throw new HttpError(400, e.message); } };
      if (!id && method === 'GET') return sendJson(res, 200, { folders: listFolders(cfg()) });
      if (!id && method === 'POST') {
        const body = await readBody(req);
        return sendJson(res, 200, bad(() => createFolder(cfg(), { name: str(body.name, 200) ?? '', parent: body.parent ? str(body.parent, 40) : null })));
      }
      if (!id && method === 'PATCH') {
        const body = await readBody(req);
        if (!Array.isArray(body.order)) throw new HttpError(400, 'Thiếu thứ tự nhóm');
        return sendJson(res, 200, { order: setFolderOrder(cfg(), body.order.slice(0, 1000).map((x) => str(x, 40))) });
      }
      if (id && method === 'PATCH') {
        const body = await readBody(req);
        const patch = {};
        if ('name' in body) patch.name = str(body.name, 200) ?? '';
        if ('parent' in body) patch.parent = body.parent ? str(body.parent, 40) : null;
        return sendJson(res, 200, bad(() => updateFolder(cfg(), id, patch)));
      }
      if (id && method === 'DELETE') return sendJson(res, 200, bad(() => deleteFolder(cfg(), id)));
    }
    if (a === 'projects' && !b && method === 'PATCH') {
      const body = await readBody(req);
      if ('hidden' in body && (body.cwd || body.session)) {
        const c = cfg();
        let removed = 0;
        // hiding a group can also delete its acm chats (moved to the trash, restorable)
        if (body.cwd && body.hidden && body.deleteChats) {
          const key = normCwd(str(body.cwd, 1000));
          const free = listChats(c).filter((x) => normCwd(x.cwd) === key && !running.has(x.id));
          for (const ch of free) mustBeSaved(c, ch.id); // all of them, before the first one goes
          for (const ch of free) {
            deleteChat(c, ch.id);
            relay.forget(ch.id);
            removed++;
          }
        }
        return sendJson(res, 200, { hidden: setHidden(c, { cwd: body.cwd ? str(body.cwd, 1000) : null, session: body.session ? str(body.session, 100) : null, hidden: !!body.hidden }), removed });
      }
      if (Array.isArray(body.order)) return sendJson(res, 200, { order: setProjectOrder(cfg(), body.order.slice(0, 2000).map((x) => str(x, 1000))) });
      const cwd = str(body.cwd, 1000);
      if (!cwd) throw new HttpError(400, 'Thiếu thư mục');
      if ('path' in body) { // its folder is somewhere else now
        const to = str(body.path, 1000)?.trim().replace(/^"(.*)"$/, '$1');
        if (!to || !isAbsolute(to)) throw new HttpError(400, 'Cần đường dẫn đầy đủ của thư mục');
        try { return sendJson(res, 200, await relocateProject(cfg(), cwd, to, { busy: folderBusy, env })); } catch (e) { throw new HttpError(400, e.message); }
      }
      if ('folder' in body) {
        try { return sendJson(res, 200, { folder: setProjectFolder(cfg(), cwd, body.folder ? str(body.folder, 40) : null) }); } catch (e) { throw new HttpError(400, e.message); }
      }
      if (body.accounts && typeof body.accounts === 'object') {
        const use = Array.isArray(body.accounts.use) ? body.accounts.use.map((n) => str(n, 100)) : [];
        return sendJson(res, 200, { accounts: setProjectAccounts(cfg(), cwd, { use, only: !!body.accounts.only }) });
      }
      if ('check' in body) {
        const k = body.check && typeof body.check === 'object' ? body.check : null;
        try { return sendJson(res, 200, { check: setProjectCheck(cfg(), cwd, k) }); } catch (e) { throw new HttpError(400, e.message); }
      }
      return sendJson(res, 200, { name: setProjectName(cfg(), cwd, body.name ?? '') });
    }
    if (a === 'projects' && !b && method === 'POST') {
      const body = await readBody(req);
      const c = cfg();
      const added = addProject(c, str(body.cwd, 1000), body.name ?? '');
      const pack = await packIn(c, added.cwd); // it was carried here with its history
      return sendJson(res, 200, { ...added, ...(pack && !pack.taken ? { pack } : {}) });
    }
    // the history of one project, put into its folder to carry along (project-pack.mjs)
    if (a === 'projects' && b === 'pack') {
      const cwd = str(method === 'GET' ? url.searchParams.get('cwd') : (await readBody(req)).cwd, 1000);
      if (!cwd || !isAbsolute(cwd)) throw new HttpError(400, 'Thiếu thư mục');
      const c = cfg();
      if (!c2 && method === 'GET') {
        const { counts, bytes } = planProject(c, cwd).manifest;
        return sendJson(res, 200, { found: await packIn(c, cwd), would: { chats: counts.chats, sessions: counts.claude + counts.codex + counts.gemini, bytes } });
      }
      if (!c2 && method === 'POST') { startTransfer('export', packFile(cwd), (onProgress) => packProject(c, cwd, { onProgress })); return sendJson(res, 202, transfer); }
      if (c2 === 'take' && method === 'POST') {
        if ([cwd, ...listChats(c).map((x) => x.cwd).filter((x) => within(x, cwd))].some((f) => folderBusy(normCwd(f)))) throw new HttpError(409, 'Có lượt đang chạy trong thư mục này. Chờ xong rồi nhận.');
        startTransfer('import', packFile(cwd), (onProgress) => takePack(c, cwd, { env, busy, onProgress }));
        return sendJson(res, 202, transfer);
      }
    }
    if (a === 'transfer') {
      if (!b && method === 'GET') return sendJson(res, 200, transfer);
      if (b === 'pick' && method === 'POST') {
        const body = await readBody(req);
        return sendJson(res, 200, { path: await pickPackFile({ save: Boolean(body.save), name: str(body.name ?? '', 200) ?? '' }) });
      }
      if (b === 'export' && method === 'POST') {
        const body = await readBody(req);
        const path = str(body.path, 1000);
        if (!path || !isAbsolute(path)) throw new HttpError(400, 'Cần đường dẫn đầy đủ của file sẽ lưu');
        const c = cfg();
        startTransfer('export', path, (onProgress) => exportPack(c, path, { native: Boolean(body.native), overwrite: Boolean(body.overwrite), onProgress }));
        return sendJson(res, 202, transfer);
      }
      if (b === 'inspect' && method === 'POST') {
        const body = await readBody(req);
        const path = str(body.path, 1000);
        if (!path || !isAbsolute(path)) throw new HttpError(400, 'Cần đường dẫn đầy đủ của file');
        const man = await inspectPack(path).catch((e) => { throw new HttpError(400, e.message); });
        const c = cfg();
        const profiles = (man.profiles ?? []).map((p) => {
          if (c.profiles[p.name]) return { name: p.name, provider: p.provider, action: 'same' };
          const base = p.base ? Object.entries(c.profiles).find(([, x]) => x.provider === p.provider && x.base) : null;
          return base ? { name: p.name, provider: p.provider, action: 'map', to: base[0] } : { name: p.name, provider: p.provider, action: 'create' };
        });
        const { claudeDirs, roots, ...rest } = man;
        return sendJson(res, 200, { ...rest, profiles, map: suggestMap(man) });
      }
      if (b === 'import' && method === 'POST') {
        const body = await readBody(req);
        const path = str(body.path, 1000);
        if (!path || !isAbsolute(path)) throw new HttpError(400, 'Cần đường dẫn đầy đủ của file');
        const map = (Array.isArray(body.map) ? body.map : []).slice(0, 200).map((m) => ({ from: str(m?.from, 1000) ?? '', to: str(m?.to, 1000) ?? '' }));
        const c = cfg();
        startTransfer('import', path, (onProgress) => importPack(c, path, { map, native: body.native !== false, env, busy, onProgress }));
        return sendJson(res, 202, transfer);
      }
    }
    if (a === 'pick-folder' && method === 'POST') {
      const body = await readBody(req);
      return sendJson(res, 200, { path: await pickFolder(str(body.start ?? '', 1000)) });
    }
    if (a === 'projects' && b === 'items' && method === 'GET') {
      const cwd = url.searchParams.get('cwd');
      if (!cwd) throw new HttpError(400, 'Thiếu thư mục');
      const lim = Number.parseInt(url.searchParams.get('limit') ?? '', 10);
      const r = projectItems(cfg(), cwd, { includeHidden: url.searchParams.get('hidden') === '1', ...(lim > 0 ? { limit: Math.min(lim, 300) } : {}) });
      for (const it of r.items) if (it.type === 'chat') { it.running = running.has(it.id); it.external = externalOf(it.id); }
      return sendJson(res, 200, r);
    }
    return false;
  }
}
