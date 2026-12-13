// Same Web Crypto protocol on the PC and phone. Only public keys cross the pairing channel.
const utf8 = new TextEncoder();
const curve = { name: 'ECDH', namedCurve: 'P-256' };
export function encode(data) {
  const bytes = new Uint8Array(data);
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
export const decode = s => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
export const nonce = () => encode(crypto.getRandomValues(new Uint8Array(18)));
const hash = async raw => new Uint8Array(await crypto.subtle.digest('SHA-256', raw));
export async function identity() {
  const keys = await crypto.subtle.generateKey(curve, false, ['deriveBits']);
  return { privateKey: keys.privateKey, pub: encode(await crypto.subtle.exportKey('raw', keys.publicKey)) };
}
export async function agree(privateKey, peer) {
  if (!/^[\w-]{87}$/.test(peer)) throw Error('Invalid public key');
  const pub = await crypto.subtle.importKey('raw', decode(peer), curve, false, []);
  const secret = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, privateKey, 256);
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({
    name: 'HKDF', hash: 'SHA-256', salt: utf8.encode('ACVX Remote v1'), info: utf8.encode('key, room, code'),
  }, base, 544));
  const code = (new DataView(bits.buffer).getUint32(64) % 1000000).toString().padStart(6, '0');
  return { secret: encode(bits.slice(0, 32)), room: encode(bits.slice(32, 64)), code };
}
export const inviteRoom = async pub => encode(await hash(utf8.encode('pair:' + pub)));
export const importKey = secret => crypto.subtle.importKey('raw', decode(secret), 'AES-GCM', false, ['encrypt', 'decrypt']);
export async function seal(key, direction, body) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8.encode(direction) },
    key, utf8.encode(JSON.stringify(body)));
  return encode(iv) + '.' + encode(encrypted);
}
export async function open(key, direction, frame) {
  const [iv, body] = frame.split('.');
  const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(iv), additionalData: utf8.encode(direction) },
    key, decode(body));
  return JSON.parse(new TextDecoder().decode(bytes));
}
export function endpoint(origin, room, side) {
  const url = new URL(origin);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname))) {
    throw Error('Relay cần HTTPS');
  }
  if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) throw Error('Invalid origin');
  return url.origin.replace(/^http/, 'ws') + '/link/' + room + '/' + side;
}
