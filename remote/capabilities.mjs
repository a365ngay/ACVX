import { createRequire } from 'node:module';
import { ECDH } from 'node:crypto';

// Keep the desktop usable without Remote's optional dependencies.
const require = createRequire(import.meta.url);
export const webPush = () => require('web-push');
const pushHosts = new Set(['fcm.googleapis.com', 'updates.push.services.mozilla.com',
  'push.services.mozilla.com', 'web.push.apple.com']);

export function subscriptionOf(input) {
  if (typeof input?.endpoint !== 'string' || input.endpoint.length > 2048) throw Error();
  const url = new URL(input.endpoint);
  if (url.protocol !== 'https:' || !pushHosts.has(url.hostname) || url.port || url.username || url.password || url.hash) throw Error();
  const { auth, p256dh } = input.keys ?? {};
  if (!/^[\w-]{22}$/.test(auth) || !/^[\w-]{87}$/.test(p256dh)) throw Error();
  ECDH.convertKey(Buffer.from(p256dh, 'base64url'), 'prime256v1');
  return { endpoint: url.href, keys: { auth, p256dh } };
}

// No chat title, prompt, command, file or credential in lock-screen notifications.
export function dispatchPush(record, kind) {
  return webPush().sendNotification(subscriptionOf(record.subscription), JSON.stringify({ kind }), {
    TTL: 120, timeout: 10000, urgency: 'high',
    vapidDetails: { subject: record.origin, ...record.vapid },
  });
}

export function remoteImage(encoded) {
  if (typeof encoded !== 'string' || encoded.length > 1398102 || !/^[\w-]+$/.test(encoded)) throw Error();
  const bytes = Buffer.from(encoded, 'base64url');
  if (bytes.length < 4 || bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) throw Error();
  const { width, height, type } = require('image-size').imageSize(bytes);
  if (type !== 'jpg' || !width || !height || width > 1920 || height > 1920) throw Error();
  return bytes;
}
