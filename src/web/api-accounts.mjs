/*
 * Accounts, the platforms they are on, which of them take turns, and their keys and limits.
 */
import { loadChat } from '../chats.mjs';
import { consumeCodexResetCredit } from '../codex-server.mjs';
import { loadState, saveConfig, saveState } from '../config.mjs';
import { autoLibrary } from '../library.mjs';
import { poolProfiles, resetProfiles } from '../orchestrator.mjs';
import {
  addProfileWithCli, checkApiKey, cleanBaseUrl, deleteApiKey, hasApiKey, placeKeys, removeProfile, renameProfile, saveApiKey, validProfileName,
} from '../profiles.mjs';
import { BACKENDS, PROVIDERS, agentKind, normalizeEffort } from '../providers.mjs';
import { clearHistory, retrySample, setHistory } from '../quota-history.mjs';
import { HttpError, nullable, readBody, sendJson, str } from './http.mjs';

const GEMINI_KEY_ONLY = 'Gemini CLI chỉ chạy bằng API key từ Google AI Studio (Google đã ngừng cho tài khoản Google cá nhân). Nhập API key, hoặc thêm tài khoản loại Antigravity.';

/** `route(req, res, at)`: false when the request is not one of these. */
export function apiAccounts({ cfg, clis, ensure, env, logins, missingBins, overview, recheckQuota, running, startLogin, syncQuota }) {
  const redeeming = new Set(); // Codex accounts spending a limit-reset pass right now
  return async function route(req, res, { a, b, c2, method, url }) {
    // API keys in the system's secret store or in files; turning it on is all of them or none
    if (a === 'secret-store' && method === 'PUT') {
      const { on } = await readBody(req);
      if (typeof on !== 'boolean') throw new HttpError(400, 'on?');
      const was = cfg().secretStore;
      const set = (value) => { const c = cfg(); if (value) c.secretStore = value; else delete c.secretStore; saveConfig(c, env); };
      const told = (list) => list.map((p) => `${p.name}: ${p.message}`).join('; ');
      set(on ? 'os' : null);
      const problems = await placeKeys(cfg);
      if (problems.length && on) {
        set(was);
        const stuck = await placeKeys(cfg);
        throw new HttpError(409, stuck.length ? `${told(problems)}. Đã tắt lại, nhưng chưa lấy ra được: ${told(stuck)}` : `${told(problems)}. Giữ nguyên như cũ, không mất key nào.`);
      }
      // off is off: a key the store does not give back stays there, and is used again once it does
      return sendJson(res, 200, { ...overview(), ...(problems.length ? { keyProblems: told(problems) } : {}) });
    }

    if (a === 'quota' && b === 'refresh' && method === 'POST') {
      await syncQuota({ force: true });
      return sendJson(res, 200, overview());
    }

    // what the quota did lately, kept on this computer (quota-history.mjs): on or off, forgotten, or a sample written again
    if (a === 'quota-history') {
      const c = cfg();
      if (method === 'PUT' && !b) {
        const { on } = await readBody(req);
        if (typeof on !== 'boolean') throw new HttpError(400, 'on?');
        saveConfig(setHistory(c, on), env);
      } else if (method === 'DELETE' && !b) {
        try { clearHistory(c); } catch (e) { throw new HttpError(409, `Chưa xoá được lịch sử quota: ${e.message}`); }
      } else if (method === 'POST' && b === 'retry') {
        for (const p of poolProfiles(c)) retrySample(c, p, { env });
      } else throw new HttpError(404, 'Không có đường dẫn này');
      return sendJson(res, 200, overview());
    }

    if (a === 'reset' && method === 'POST') {
      const c = cfg();
      const body = await readBody(req);
      const names = Array.isArray(body.names) && body.names.length ? body.names.filter((n) => c.profiles[n]) : poolProfiles(c).map((p) => p.name);
      const st = loadState(env);
      resetProfiles(st, names);
      saveState(st, env);
      // Re-ask the provider right away: otherwise the next background poll silently puts an account
      // that is really at its limit back to "tạm nghỉ" and Reset looks like it did nothing.
      await recheckQuota(c, names);
      return sendJson(res, 200, overview());
    }

    if (a === 'profiles' && !b && method === 'POST') {
      const c = cfg();
      const body = await readBody(req);
      const name = str(body.name, 41);
      if (!validProfileName(name)) throw new HttpError(400, 'Tên chỉ gồm chữ, số, . _ - (tối đa 41 ký tự)');
      const kindId = str(body.kind ?? body.provider, 20);
      let kind;
      try { kind = agentKind(kindId); } catch (error) { throw new HttpError(400, error.message); }
      const apiKey = body.apiKey == null ? '' : String(body.apiKey).trim();
      if (kind.backend && !apiKey) throw new HttpError(400, `${BACKENDS[kind.backend].label} cần API key`);
      if (kind.provider === 'gemini' && !apiKey) throw new HttpError(400, GEMINI_KEY_ONLY);
      if (kind.backend === 'custom' && !str(body.model, 100)) throw new HttpError(400, 'Dịch vụ tuỳ chỉnh cần tên model');
      const wantsLogin = Boolean(body.login && !kind.backend && !apiKey);
      await clis.working()?.done; // being replaced, its program looks as if it were missing: it would be installed a second time
      try {
        await addProfileWithCli(c, { name, kind: kindId, apiKey: apiKey || undefined, baseUrl: str(body.baseUrl, 300) || undefined, model: kind.backend ? str(body.model, 100) || undefined : undefined }, { env, ensure, log: () => {} });
        missingBins.delete(c.providers[kind.provider]?.bin || PROVIDERS[kind.provider].bin);
      } catch (error) { throw new HttpError(400, error.message); }
      autoLibrary(cfg(), { env }); // skills + MCP already installed work for the new account at once
      if (wantsLogin) startLogin(name);
      return sendJson(res, 200, overview());
    }

    if (a === 'profiles' && b && c2 === 'key' && method === 'POST') {
      const c = cfg();
      const p = c.profiles[b];
      if (!p) throw new HttpError(404, `Không có tài khoản ${b}`);
      if (!p.backend && p.provider !== 'gemini') throw new HttpError(400, `${b} đăng nhập qua trình duyệt, không dùng API key`);
      const body = await readBody(req);
      try { checkApiKey(body.apiKey); } catch (error) { throw new HttpError(400, error.message); }
      const had = hasApiKey(p);
      try { await saveApiKey({ name: b, ...p }, body.apiKey, cfg); } catch (error) {
        throw new HttpError(409, `${error.message}. Chưa lưu key mới${had ? ', key cũ vẫn dùng được' : ''}. Thử lại, hoặc tắt kho bí mật trong Cài đặt rồi lưu.`);
      }
      const st = loadState(env);
      resetProfiles(st, [b]); // a new key: the old "needs login" / cooldown no longer applies
      saveState(st, env);
      return sendJson(res, 200, overview());
    }

    if (a === 'profiles' && b && c2 === 'reset-credit' && method === 'POST') {
      const c = cfg();
      const p = c.profiles[b];
      if (!p) throw new HttpError(404, `Không có tài khoản ${b}`);
      if (p.provider !== 'codex' || p.backend) throw new HttpError(400, `${b} không có lượt đặt lại giới hạn (chỉ tài khoản ChatGPT/Codex có)`);
      const body = await readBody(req);
      const idempotencyKey = str(body.idempotencyKey, 100);
      if (!/^[A-Za-z0-9-]{8,100}$/.test(idempotencyKey)) throw new HttpError(400, 'Thiếu mã idempotencyKey hợp lệ');
      if (redeeming.has(b)) throw new HttpError(409, `${b} đang dùng lượt đặt lại, chờ chút`);
      redeeming.add(b);
      let outcome;
      try {
        outcome = await consumeCodexResetCredit(c, { name: b, ...p }, { idempotencyKey });
      } catch (error) {
        throw new HttpError(502, `Codex không dùng được lượt đặt lại: ${error.message}`);
      } finally { redeeming.delete(b); }
      if (outcome === 'reset' || outcome === 'alreadyRedeemed') {
        const st = loadState(env);
        resetProfiles(st, [b]); // the provider cleared the limit: drop acm's own pause too
        saveState(st, env);
      }
      await recheckQuota(c, [b]);
      return sendJson(res, 200, { outcome, overview: overview() });
    }

    if (a === 'profiles' && b && c2 === 'login' && method === 'POST') {
      const c = cfg();
      if (!c.profiles[b]) throw new HttpError(404, `Không có tài khoản ${b}`);
      if (c.profiles[b].provider === 'gemini' && !hasApiKey(c.profiles[b])) throw new HttpError(400, GEMINI_KEY_ONLY);
      startLogin(b);
      return sendJson(res, 200, overview());
    }

    if (a === 'profiles' && b && c2 === 'rename' && method === 'POST') {
      const c = cfg();
      if (!c.profiles[b]) throw new HttpError(404, `Không có tài khoản ${b}`);
      if (logins.has(b)) throw new HttpError(409, `${b} đang đăng nhập, đổi tên sau khi xong`);
      const busy = [...running.keys()].some((id) => { try { return loadChat(c, id).current === b; } catch { return false; } });
      if (busy) throw new HttpError(409, `${b} đang chạy một lượt chat, đổi tên sau khi xong`);
      const body = await readBody(req);
      try { renameProfile(c, b, str(body.name, 41), { env }); } catch (error) { throw new HttpError(400, error.message); }
      return sendJson(res, 200, overview());
    }

    if (a === 'profiles' && b && !c2 && method === 'DELETE') {
      const c = cfg();
      if (!c.profiles[b]) throw new HttpError(404, `Không có tài khoản ${b}`);
      const gone = { name: b, ...c.profiles[b] };
      try { removeProfile(c, b, { env }); } catch (error) { throw new HttpError(400, error.message); }
      // only when you said so: without it the key stays, to be used again if the account comes back
      if (url.searchParams.get('key') === 'delete') await deleteApiKey(c, gone);
      return sendJson(res, 200, overview());
    }

    if (a === 'profiles' && b && method === 'PATCH') {
      const c = cfg();
      const p = c.profiles[b];
      if (!p) throw new HttpError(404, `Không có tài khoản ${b}`);
      const body = await readBody(req);
      if ('enabled' in body) p.enabled = Boolean(body.enabled);
      if ('model' in body) p.model = nullable(str(body.model, 100));
      if ('effort' in body) p.effort = nullable(body.effort) && normalizeEffort(p.provider, String(body.effort));
      if ('priority' in body && Number.isFinite(Number(body.priority))) p.priority = Number(body.priority);
      if ('baseUrl' in body && p.backend) {
        const url = cleanBaseUrl(body.baseUrl || BACKENDS[p.backend]?.baseUrl);
        if (!url) throw new HttpError(400, 'Địa chỉ API phải là https://…');
        p.baseUrl = url;
      }
      saveConfig(c, env);
      return sendJson(res, 200, overview());
    }

    if (a === 'providers' && b && method === 'PATCH') {
      const c = cfg();
      if (!c.providers[b]) throw new HttpError(404, `Không có nền tảng ${b}`);
      const body = await readBody(req);
      if ('model' in body) c.providers[b].model = nullable(str(body.model, 100));
      if ('effort' in body) c.providers[b].effort = nullable(body.effort) && normalizeEffort(b, String(body.effort));
      if (b === 'codex' && 'askApproval' in body) c.providers[b].askApproval = body.askApproval === true;
      saveConfig(c, env);
      return sendJson(res, 200, overview());
    }

    if (a === 'pool' && method === 'PATCH') {
      const c = cfg();
      const body = await readBody(req);
      if (Array.isArray(body.order)) c.pool.order = body.order.filter((n) => c.profiles[n]);
      if (['priority', 'least-used', 'reset-soon'].includes(body.strategy)) c.pool.strategy = body.strategy;
      for (const k of ['preferSameProvider', 'crossProvider', 'autoContinue', 'keepAwake']) if (k in body) c.pool[k] = Boolean(body[k]);
      if ('switchAtPercent' in body) c.pool.switchAtPercent = Math.min(100, Math.max(1, Number(body.switchAtPercent) || 98));
      if ('defaultCooldownMinutes' in body) c.pool.defaultCooldownMinutes = Math.max(1, Number(body.defaultCooldownMinutes) || 60);
      saveConfig(c, env);
      return sendJson(res, 200, overview());
    }
    return false;
  };
}
