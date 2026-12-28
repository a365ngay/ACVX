/* Telegram's bot API as far as ACVX uses it, on this computer. Only `fetchImpl` leads here: ACVX has no setting for another address. */
import http from 'node:http';

export const TOKEN = '123456789:AAcanary_canary_canary_canary_canary1';

export async function fakeTelegram(t) {
  const tg = { token: TOKEN, calls: [], sent: [], menus: [], toasts: [], edits: [], updates: [], files: {}, fail: {}, webhook: '', seq: 100, polls: 0, holding: new Set() };
  const me = () => ({ id: Number(tg.token.split(':')[0]), is_bot: true, username: `acvx_${tg.token.split(':')[0]}_bot` });
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const d of req) raw += d;
    const [, holder, path] = /^\/file\/bot([^/]+)\/(.+)$/.exec(req.url) ?? [];
    if (path) { const f = holder === tg.token ? tg.files[path] : null; res.writeHead(f ? 200 : 404); res.end(f ?? ''); return; }
    const [, token, method] = /^\/bot([^/]+)\/(\w+)$/.exec(req.url) ?? [];
    const p = raw ? JSON.parse(raw) : {};
    const say = (status, body) => { if (!res.destroyed) { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); } };
    const no = (code, description, parameters) => say(code, { ok: false, error_code: code, description: `${description} ${token}`, ...(parameters ? { parameters } : {}) });
    tg.calls.push({ method, at: performance.now() });
    if (token !== tg.token) return no(401, 'Unauthorized');
    const bad = tg.fail[method]?.shift?.();
    if (bad === 'cut') return req.socket.destroy(); // it was asked, and no answer comes
    if (bad === 'after') { tg.sent.push({ ...p, at: performance.now() }); return req.socket.destroy(); }
    if (bad) return no(bad.code, bad.text ?? 'no', bad.retry && { retry_after: bad.retry });
    if (method === 'getMe') return say(200, { ok: true, result: me() });
    if (method === 'getWebhookInfo') return say(200, { ok: true, result: { url: tg.webhook } });
    if (method === 'sendMessage') { tg.sent.push({ ...p, at: performance.now() }); return say(200, { ok: true, result: { message_id: tg.sent.length } }); }
    if (method === 'getFile') return tg.files[p.file_id] ? say(200, { ok: true, result: { file_id: p.file_id, file_path: p.file_id } }) : no(400, 'Bad Request: invalid file_id');
    if (method === 'setMyCommands') { tg.menus.push(p); return say(200, { ok: true, result: true }); }
    if (method === 'answerCallbackQuery') { tg.toasts.push(p); return say(200, { ok: true, result: true }); }
    if (method === 'editMessageReplyMarkup') { tg.edits.push(p); const m = tg.sent[p.message_id - 1]; if (m) m.reply_markup = p.reply_markup; return say(200, { ok: true, result: {} }); }
    if (method !== 'getUpdates') return no(404, 'Not Found');
    tg.polls += 1;
    const takes = (u) => (p.allowed_updates ?? ['message']).some((k) => u[k]);
    const pick = () => (p.offset < 0 ? tg.updates.slice(p.offset) : tg.updates.filter((u) => u.update_id >= (p.offset ?? 0))).filter(takes);
    const until = performance.now() + (p.timeout ?? 0) * 1000;
    const look = () => { const got = pick(); if (got.length || performance.now() >= until || res.destroyed) say(200, { ok: true, result: got }); else setTimeout(look, 10); };
    look();
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => { server.closeAllConnections(); server.close(); });
  tg.fetchImpl = (url, init) => {
    const u = new URL(url);
    if (u.origin !== 'https://api.telegram.org') throw new Error(`not Telegram: ${u.origin}`);
    if (tg.down) return Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND', message: String(url) } }));
    return fetch(`http://127.0.0.1:${server.address().port}${u.pathname}`, init);
  };
  /** Somebody writes to the bot. */
  tg.write = (text, { id = 42, type = 'private', name = 'An', at = Date.now(), update, ...more } = {}) => {
    const update_id = update ?? (tg.seq += 1);
    tg.updates.push({ update_id, message: { message_id: update_id, date: Math.floor(at / 1000), from: { id, is_bot: false, first_name: name }, chat: { id: type === 'private' ? id : -100, type }, ...(text === null ? { photo: [{}] } : { text }), ...more } });
    return update_id;
  };
  /** Somebody taps a button of a message the bot sent; `label`: a part of its words, or its data as it is. */
  tg.tap = (message, label, { id = 42, data, update } = {}) => {
    const update_id = update ?? (tg.seq += 1);
    const key = data ?? message.reply_markup.inline_keyboard.flat().find((b) => b.text.includes(label)).callback_data;
    tg.updates.push({ update_id, callback_query: { id: `cb${update_id}`, from: { id, is_bot: false, first_name: 'An' }, message: { message_id: tg.sent.indexOf(message) + 1, chat: { id, type: 'private' } }, data: key } });
    return { update: update_id, data: key };
  };
  return tg;
}
