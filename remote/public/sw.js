// Only static assets. No chat, pairing data or API responses in Cache Storage.
const cacheName = 'acvx-remote-v6';
const assets = ['/', '/mobile.js', '/actions.js', '/view.js', '/controls.js', '/markdown.js', '/highlight.js', '/wire.js', '/mobile.css', '/192.png', '/512.png', '/manifest.webmanifest'];
const labels = { done: 'Agent đã hoàn thành.', failed: 'Lượt chạy gặp lỗi.', approval: 'Có thao tác đang chờ bạn duyệt.' };
self.addEventListener('push', event => {
  let kind;
  try { kind = event.data?.json()?.kind; } catch { /* Use a generic notification. */ }
  event.waitUntil(self.registration.showNotification('ACVX', {
    body: Object.hasOwn(labels, kind) ? labels[kind] : 'Có cập nhật mới.',
    icon: '/192.png', tag: 'acvx-' + kind,
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windows =>
    windows.length ? windows[0].focus() : self.clients.openWindow('/')));
});
self.addEventListener('install', e => e.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys => Promise.all(
  keys.filter(k => k.startsWith('acvx-remote-') && k !== cacheName).map(k => caches.delete(k))))));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || !assets.includes(url.pathname)) return;
  e.respondWith(fetch(e.request).catch(() => caches.match(url.pathname)));
});
