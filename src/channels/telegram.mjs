/*
 * One request to Telegram's bot API. The token is a part of the address there, so nothing of the address, of what was
 * sent or of what came back in words ever leaves this file: an error is one of a few kinds.
 *
 *   token     Telegram does not know this token (any more)
 *   conflict  another program asks for this bot's messages, or it has a webhook
 *   limit     too fast; `retryMs` says how long to wait. Surely not sent
 *   blocked   the person stopped the bot, or the chat is not there. Surely not sent
 *   refused   anything else Telegram said no to. Surely not sent
 *   offline   Telegram was not reached. Surely not sent
 *   unknown   it was asked and no clear answer came: it may have been done
 *   aborted   ended from here
 */
const HOST = 'https://api.telegram.org';
export const TOKEN = /^[0-9]{5,16}:[A-Za-z0-9_-]{30,64}$/;
const UNREACHED = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT', 'ENETDOWN']);

export class TelegramError extends Error {
  constructor(kind, retryMs = 0) { super(`Telegram: ${kind}`); this.kind = kind; this.retryMs = retryMs; }
}

/** Every address tried can have failed in its own way: not reached only when that is so for all of them. */
const unreached = (e) => {
  const cause = e?.cause ?? e;
  return cause?.errors?.length ? cause.errors.every((x) => UNREACHED.has(x?.code)) : UNREACHED.has(cause?.code);
};

export const MAX_FILE = 20 * 1024 * 1024; // what Telegram hands to a bot

/** One file somebody sent, whole in memory. Its address holds the token too: nothing of it leaves here. */
export async function fetchFile(token, id, { fetchImpl = globalThis.fetch, signal, timeoutMs = 60_000 } = {}) {
  const f = await askTelegram(token, 'getFile', { file_id: id }, { fetchImpl, signal });
  if (!/^[\w./-]{1,300}$/.test(f?.file_path ?? '') || f.file_path.includes('..')) throw new TelegramError('refused');
  const late = AbortSignal.timeout(timeoutMs);
  try {
    const res = await fetchImpl(`${HOST}/file/bot${token}/${f.file_path}`, { redirect: 'error', signal: signal ? AbortSignal.any([signal, late]) : late });
    if (!res.ok) throw new TelegramError('refused');
    const parts = []; let size = 0;
    for await (const part of res.body) { size += part.length; if (size > MAX_FILE) throw new TelegramError('refused'); parts.push(part); }
    return Buffer.concat(parts);
  } catch (e) { throw e instanceof TelegramError ? e : new TelegramError(signal?.aborted ? 'aborted' : 'offline'); }
}

export async function askTelegram(token, method, params, { fetchImpl = globalThis.fetch, signal, timeoutMs = 20_000 } = {}) {
  if (signal?.aborted) throw new TelegramError('aborted');
  const late = AbortSignal.timeout(timeoutMs);
  let status; let said;
  try {
    const res = await fetchImpl(`${HOST}/bot${token}/${method}`, {
      method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify(params ?? {}),
      signal: signal ? AbortSignal.any([signal, late]) : late,
    });
    status = res.status;
    said = await res.json();
  } catch (e) {
    throw new TelegramError(signal?.aborted ? 'aborted' : unreached(e) ? 'offline' : 'unknown');
  }
  if (said?.ok === true) return said.result;
  const code = said?.error_code ?? status;
  if (code === 401 || code === 404) throw new TelegramError('token');
  if (code === 409) throw new TelegramError('conflict');
  if (code === 429) throw new TelegramError('limit', Math.min(Math.max(Number(said?.parameters?.retry_after) || 5, 1), 3600) * 1000);
  if (code === 403 || (code === 400 && /chat not found|user is deactivated/i.test(String(said?.description)))) throw new TelegramError('blocked');
  throw new TelegramError(said?.ok === false && code >= 400 && code < 500 ? 'refused' : 'unknown');
}
