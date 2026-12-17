import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { chmodSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, writeJsonAtomic } from '../src/fsx.mjs';
import { acmHome } from '../src/paths.mjs';
import { dispatchPush, remoteImage, subscriptionOf, webPush } from './capabilities.mjs';
import { agree, endpoint, identity, importKey, inviteRoom, nonce, open, seal } from './public/wire.js';
import { localTunnel, relayDir } from './tunnel.mjs';

const require = createRequire(import.meta.url);
function connect(url, token, handler) {
  const Client = token ? require('ws') : WebSocket;
  let socket, retry, stopped = false, delay = 1000;
  const dial = () => {
    const ws = socket = token ? new Client(url, {
      headers: { authorization: 'Bearer ' + token }, followRedirects: false, handshakeTimeout: 10000,
      maxPayload: 2 * 1024 * 1024, perMessageDeflate: false,
    }) : new Client(url);
    let processing = false;
    ws.onopen = () => { delay = 1000; };
    ws.onmessage = async ({ data }) => {
      if (processing || stopped || ws !== socket || typeof data !== 'string' || data.length > 2 * 1024 * 1024) return;
      processing = true;
      try {
        const answer = await handler(data);
        if (answer && !stopped && ws.readyState === 1) ws.send(answer);
      } catch { /* Ignore malformed or unauthenticated packets. */ }
      finally { processing = false; }
    };
    ws.onerror = () => ws.close();
    ws.onclose = () => {
      if (!stopped) retry = setTimeout(dial, delay);
      delay = Math.min(15000, delay * 2);
    };
  };
  dial();
  return {
    online: () => socket.readyState === 1,
    close() { stopped = true; clearTimeout(retry); socket.close(); },
  };
}

function localRelay(env) {
  const dir = relayDir(env);
  try {
    const config = JSON.parse(readFileSync(join(dir, 'relay.json'), 'utf8').replace(/^\uFEFF/, ''));
    if (typeof config.url !== 'string' || !/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(config.url)) return;
    for (const pid of [config.relayPid, config.tunnelPid]) {
      if (!Number.isSafeInteger(pid) || pid <= 0) return;
      process.kill(pid, 0);
    }
    const token = readFileSync(join(dir, 'relay-token.txt'), 'utf8').trim();
    if (/^[\w-]{32,128}$/.test(token)) return { origin: config.url, token };
  } catch { /* Manual setup remains available without a running local tunnel. */ }
}

export function desktopRemote({ env, describe, act, media, create, activity, ttl = 120000, push = dispatchPush, tunnel = localTunnel({ env }) }) {
  const file = join(acmHome(env), 'remote-devices.json');
  const devices = new Map();
  let invite, closed = false;
  const persist = () => {
    writeJsonAtomic(file, [...devices.values()].map(d => d.record));
    if (process.platform !== 'win32') chmodSync(file, 0o600);
  };
  function attach(record) {
    const { id, origin, room, secret } = record;
    record.scopes ??= [{ chat: record.chat, title: record.title, createdAt: record.createdAt }];
    if (!record.vapid) {
      try { record.vapid = webPush().generateVAPIDKeys(); } catch { /* Existing read-only connections can still run. */ }
    }
    const key = importKey(secret);
    const device = { record, lastSeen: 0 };
    let challenge, deadline = 0;
    device.link = connect(endpoint(origin, room, 'pc'), record.token, async frame => {
      const request = await open(await key, 'phone', frame);
      if (devices.get(id) !== device || typeof request.id !== 'string' || request.id.length > 64) return;
      if (request.op !== 'hello' && (!challenge || request.challenge !== challenge || Date.now() > deadline)) return;
      // Consume the single-use challenge before running any command, including Stop.
      challenge = nonce();
      deadline = Date.now() + 30000;
      device.lastSeen = Date.now();
      let result, extra;
      try {
        let scope = record.scopes.find(s => s.chat === (request.scope ?? record.chat));
        if (!scope) throw Error();
        // Read-only, like the messages that embed it: viewers may load inline pictures and videos.
        if (request.op === 'file') {
          if (!media) throw Error();
          return seal(await key, 'desktop', { id: request.id, challenge, ...media(scope, request) });
        }
        if (request.op === 'push') {
          if (!record.vapid) throw Error();
          const previous = record.subscription;
          record.subscription = request.subscription === null ? null : subscriptionOf(request.subscription);
          try { persist(); } catch (err) { record.subscription = previous; throw err; }
        } else if (request.op === 'newchat') {
          // Same project as a chat this phone already controls; it joins the phone's list with the same rights.
          if (!record.control || !create || record.scopes.length >= 20) throw Error();
          const made = create(scope);
          record.scopes = [...record.scopes, made];
          try { persist(); } catch (err) { record.scopes = record.scopes.filter(s => s !== made); throw err; }
          scope = made;
          request.version = null;
        } else if (request.op !== 'hello' && request.op !== 'read') {
          if (request.op === 'approve') {
            if (!record.approval || typeof request.allow !== 'boolean' || request.always) throw Error();
          } else if (!record.control || !['send', 'stop', 'settings', 'unqueue', 'flush', 'upload', 'diff', 'undo'].includes(request.op)) throw Error();
          const image = request.op === 'send' && request.image != null ? remoteImage(request.image) : null;
          extra = await act(scope, request, image);
        }
        result = describe(scope, request.version, false, record.approval, record.control);
        result.scope = scope.chat;
        result.canApprove = Boolean(record.approval);
        result.scopes = record.scopes.map(({ chat, title }) => ({ chat, title, ...activity?.(chat, record.approval) }));
        result.pushKey = record.vapid?.publicKey;
        result.subscribed = Boolean(record.subscription);
        if (extra) Object.assign(result, extra);
      } catch { result = { error: 'Không thể thực hiện. Kiểm tra quyền hoặc trạng thái chat trên PC.' }; }
      return seal(await key, 'desktop', { id: request.id, challenge, control: record.control, ...result });
    });
    devices.set(id, device);
  }
  function notify(chat, kind) {
    for (const { record } of devices.values()) {
      if (!record.subscription || !record.scopes.some(s => s.chat === chat.id && s.createdAt === chat.createdAt)) continue;
      if (kind === 'approval' && !record.approval) continue;
      const subscription = record.subscription;
      Promise.resolve().then(() => push(record, kind)).catch(error => {
        if (![404, 410].includes(error.statusCode) || record.subscription !== subscription || !devices.has(record.id)) return;
        record.subscription = null;
        try { persist(); } catch { /* The subscription is already invalid at the push service. */ }
      });
    }
  }
  function cancel() {
    if (!invite) return;
    clearTimeout(invite.timer);
    invite.link.close();
    invite = null;
  }
  function state() {
    if (invite && invite.until <= Date.now()) cancel();
    return {
      localOrigin: localRelay(env)?.origin,
      tunnel: tunnel.status(),
      invite: invite && { qr: invite.qr, url: invite.url, until: invite.until, code: invite.candidate?.code,
        connected: invite.link.online(), title: invite.title, control: invite.control, id: invite.id,
        titles: invite.scopes.map(s => s.title), approval: invite.approval },
      devices: [...devices.values()].map(({ record: d, lastSeen, link }) => ({
        id: d.id, title: d.title, control: d.control, origin: d.origin, at: d.at,
        titles: d.scopes.map(s => s.title), approval: d.approval, subscribed: !!d.subscription,
        online: link.online() && Date.now() - lastSeen < 12000,
      })),
    };
  }
  async function command(action, body = {}) {
    if (closed) throw Error('ACVX đã đóng');
    state();
    if (action === 'tunnel-start') tunnel.start();
    else if (action === 'tunnel-stop') tunnel.stop();
    else if (action === 'pair') {
      if (devices.size >= 8) throw Error('Tối đa 8 thiết bị. Hãy thu hồi thiết bị cũ.');
      const origin = String(body.origin ?? '').trim().replace(/\/$/, '');
      endpoint(origin, 'test', 'pc');
      const local = body.useLocal === true ? localRelay(env) : null;
      const token = String(body.token ?? '').trim() || (local?.origin === origin ? local.token : '');
      if ((origin.startsWith('https:') || token) && !/^[\w-]{32,128}$/.test(token)) {
        throw Error('Nhập khoá Relay hợp lệ do máy chủ cấp.');
      }
      const ids = [...new Set([body.chat, ...(Array.isArray(body.chats) ? body.chats : [])])];
      if (ids.length > 20) throw Error('Chỉ chọn tối đa 20 chat.');
      const scopes = ids.map(chat => describe({ chat }, null, true));
      const { chat, title, createdAt } = scopes[0];
      const { default: qrCode } = await import('qrcode-generator').catch(() => {
        throw Error('Cần chạy npm ci --prefix remote để tạo QR');
      });
      const pair = await identity();
      const room = await inviteRoom(pair.pub);
      const url = origin + '/#pair=' + pair.pub;
      const qr = qrCode(0, 'M');
      qr.addData(url);
      qr.make();
      const qrImage = qr.createDataURL(5);
      if (closed) throw Error('ACVX đã đóng');
      cancel();
      const item = { id: randomUUID(), chat, title, createdAt, origin, token, control: body.control === true,
        scopes, approval: body.approval === true,
        url, qr: qrImage, until: Date.now() + ttl };
      item.link = connect(endpoint(origin, room, 'pc'), token, async pub => {
        if (item.candidate || invite !== item || Date.now() >= item.until) return;
        item.candidate = await agree(pair.privateKey, pub);
      });
      item.timer = setTimeout(cancel, ttl);
      invite = item;
    } else if (action === 'approve') {
      if (!invite?.candidate || invite.id !== body.id || invite.candidate.code !== body.code) throw Error('Mã đã hết hạn hoặc không khớp');
      const { id, chat, title, createdAt, origin, control, token, scopes, approval, candidate: { room, secret } } = invite;
      const vapid = webPush().generateVAPIDKeys();
      cancel();
      attach({ id, chat, title, createdAt, origin, control, token, room, secret, scopes, approval, vapid, at: Date.now() });
      try { persist(); } catch (err) { devices.get(id).link.close(); devices.delete(id); throw err; }
    } else if (action === 'cancel') cancel();
    else if (action === 'extend') {
      const device = devices.get(body.id);
      if (!device || !Array.isArray(body.chats) || !body.chats.length || body.chats.length > 20) throw Error('Kiểm tra thiết bị và danh sách chat.');
      const previous = device.record.scopes;
      const merged = new Map(previous.map(s => [s.chat, s]));
      for (const chat of new Set(body.chats)) merged.set(chat, describe({ chat }, null, true));
      if (merged.size > 20) throw Error('Tối đa 20 chat. Bỏ bớt lựa chọn hoặc ghép lại để thay danh sách.');
      device.record.scopes = [...merged.values()];
      try { persist(); } catch (err) { device.record.scopes = previous; throw err; }
    } else if (action === 'revoke') {
      const device = devices.get(body.id);
      if (!device) throw Error('Không tìm thấy thiết bị');
      devices.delete(body.id);
      try { persist(); } catch (err) { devices.set(body.id, device); throw err; }
      device.link.close();
    } else throw Error('Thao tác không hợp lệ');
    return state();
  }
  function close() {
    closed = true;
    cancel();
    for (const device of devices.values()) device.link.close();
    devices.clear();
  }
  if (existsSync(file)) {
    try { for (const record of readJson(file, [])) attach(record); }
    catch { close(); console.warn('ACVX Remote: không thể đọc cấu hình thiết bị.'); }
  }
  return { state, command, close, notify, autostart: () => tunnel.autostart(), active: () => Boolean(invite || devices.size) };
}
