/*
 * How work is shared out: the team and its presets, what it learned, copies it kept, and workflows.
 */
import { loadChat, readChatTranscript, saveChat } from '../chats.mjs';
import { snapshot as cpSnapshot, snapshotAllowed, turnChanges } from '../checkpoint.mjs';
import { saveConfig } from '../config.mjs';
import { sameFolder } from '../projects.mjs';
import { copyDiff, copyPath, deleteCopy, listCopies, restoreCopy, restorePlan } from '../team-copies.mjs';
import { allExperiences, editExperience, forgetExperienceByKey, setExperienceMuted } from '../team-experience.mjs';
import { TEAM_MODES, deleteTeamPreset, saveTeamPreset, teamPresets, updateTeamPreset } from '../team.mjs';
import { dropWorkflow, putWorkflow } from '../workflow.mjs';
import { HttpError, readBody, sendJson, str } from './http.mjs';

/** `route(req, res, at)`: false when the request is not one of these. */
export function apiTeams({ cfg, env, flows, overview, turns }) {
  return async function route(req, res, { a, b, c2, parts, method, url }) {
    if (a === 'team-experience') {
      // agent-team lessons per project (team-experience.mjs); local only, like learning
      if (!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
          req.headers['x-forwarded-for'] || req.headers.forwarded) throw new HttpError(403, 'Local only');
      const c = cfg();
      if (parts.length === 1 && method === 'GET') return sendJson(res, 200, { projects: allExperiences(c) });
      if (parts.length === 3 && method === 'DELETE') {
        const removed = forgetExperienceByKey(c, b, c2);
        if (!removed) throw new HttpError(404, 'Unknown experience');
        return sendJson(res, 200, { removed, projects: allExperiences(c) });
      }
      if (parts.length === 4 && method === 'POST' && ['mute', 'unmute'].includes(parts[3])) {
        if (!setExperienceMuted(c, b, c2, parts[3] === 'mute')) throw new HttpError(404, 'Unknown experience');
        return sendJson(res, 200, { projects: allExperiences(c) });
      }
      if (parts.length === 3 && method === 'PATCH') {
        const { lesson } = await readBody(req);
        let done;
        try { done = editExperience(c, b, c2, lesson); } catch (error) { throw new HttpError(422, error.message); }
        if (!done) throw new HttpError(404, 'Unknown experience');
        return sendJson(res, 200, { projects: allExperiences(c) });
      }
      throw new HttpError(404, 'Unknown team-experience action');
    }
    if (a === 'team' && !b && method === 'PATCH') {
      // when chats run as a team (off | auto | always) and the template new chats start from
      const c = cfg();
      const body = await readBody(req);
      c.team = { ...(c.team ?? {}) };
      if ('mode' in body) {
        if (!TEAM_MODES.includes(body.mode)) throw new HttpError(400, 'Chế độ phải là off, auto hoặc always');
        c.team.mode = body.mode;
      }
      if ('preset' in body) {
        if (!teamPresets(c).some((p) => p.id === body.preset)) throw new HttpError(400, 'Không có mẫu nhóm này');
        c.team.preset = body.preset;
      }
      saveConfig(c, env);
      return sendJson(res, 200, overview());
    }
    if (a === 'team-copies') {
      // copies of a project a team left behind (team-copies.mjs): only listed, shown, or deleted one by one
      const c = cfg();
      if (!b && method === 'GET') return sendJson(res, 200, { copies: listCopies(c) });
      if (!copyPath(c, b)) throw new HttpError(404, 'Không còn bản sao này');
      if (c2 === 'diff' && method === 'GET') return sendJson(res, 200, await copyDiff(c, b, { env }));
      if (c2 === 'restore' && method === 'GET') return sendJson(res, 200, await restorePlan(c, b, { env }));
      if (c2 === 'restore' && method === 'POST') {
        const { files, part } = await readBody(req);
        const { project, chat: of } = await restorePlan(c, b, { env });
        const free = () => { if ([...turns.values()].some((t) => sameFolder(t.cwd, project))) throw new HttpError(409, 'Đang có lượt chạy trong thư mục dự án. Chờ xong rồi đưa vào.'); };
        free();
        // a change like a turn's: shown in the chat it came from, and undone from there
        let owner = null;
        try { const found = of ? loadChat(c, of) : null; if (found && sameFolder(found.cwd, project)) owner = found; } catch { /* that chat is gone */ }
        const at = owner?.cwd ?? project; // by the name the chat has for it (a link, a short name): undoing looks there
        const pre = owner && c.checkpoints?.enabled !== false && snapshotAllowed(at) ? await cpSnapshot(c, at, `acm: trước khi đưa bản sao ${b} vào`, { env }).catch(() => null) : null;
        free(); // the snapshot took a moment
        const done = await restoreCopy(c, b, { env, files, part: part === true });
        let undo = false;
        if (pre) {
          try {
            const post = await cpSnapshot(c, at, `acm: sau khi đưa bản sao ${b} vào`, { env });
            const cp = await turnChanges(c, at, pre, post, { ok: true, copy: b, idx: readChatTranscript(c, of).length - 1 });
            const fresh = loadChat(c, of);
            if (cp) { fresh.checkpoints = [...(fresh.checkpoints ?? []), cp].slice(-50); saveChat(c, fresh); undo = true; }
          } catch { /* the files are in; only the way back is missing, which the answer says */ }
        }
        return sendJson(res, 200, { ...done, undo, copies: listCopies(c) });
      }
      if (!c2 && method === 'DELETE') {
        const gone = await deleteCopy(c, b, { env, files: Number(url.searchParams.get('files') ?? 0) }); // none told: only one without changes goes
        return sendJson(res, 200, { copies: listCopies(c), saved: gone.saved ?? null });
      }
      throw new HttpError(404, 'Không có thao tác này');
    }
    if (a === 'team-presets') {
      // workflow templates for agent teams: built-in ones and yours (acm.json teamPresets)
      const c = cfg();
      if (!b && method === 'GET') return sendJson(res, 200, { presets: teamPresets(c) });
      if (!b && method === 'POST') {
        const body = await readBody(req);
        let preset;
        try { preset = saveTeamPreset(c, body.name, body.team); } catch (e) { throw new HttpError(400, e.message); }
        saveConfig(c, env);
        return sendJson(res, 200, { preset, presets: teamPresets(c) });
      }
      if (b && method === 'PUT') {
        const body = await readBody(req);
        let preset;
        try { preset = updateTeamPreset(c, b, { name: body.name, team: body.team }); } catch (e) { throw new HttpError(400, e.message); }
        saveConfig(c, env);
        return sendJson(res, 200, { preset, presets: teamPresets(c) });
      }
      if (b && method === 'DELETE') {
        try { deleteTeamPreset(c, b); } catch (e) { throw new HttpError(400, e.message); }
        saveConfig(c, env);
        return sendJson(res, 200, { presets: teamPresets(c) });
      }
    }
    if (a === 'workflows') {
      const c = cfg();
      const lang = str(url.searchParams.get('lang') ?? '', 5) || 'vi';
      if (method !== 'GET') {
        try {
          if (method === 'POST' && !b) putWorkflow(c, await readBody(req));
          else if (method === 'PUT' && b) putWorkflow(c, await readBody(req), b);
          else if (method === 'DELETE' && b) dropWorkflow(c, b);
          else throw new HttpError(404, 'Thao tác không hỗ trợ');
        } catch (e) { throw e instanceof HttpError ? e : new HttpError(400, e.message); }
        saveConfig(c, env);
      }
      return sendJson(res, 200, { workflows: flows.list(lang) });
    }
    return false;
  };
}
