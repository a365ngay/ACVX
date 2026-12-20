// Only static assets. No chat, pairing data or API responses in Cache Storage.
const cacheName = 'acvx-remote-v7';
const assets = ['/', '/i18n.js', '/catalog.js', '/mobile.js', '/actions.js', '/view.js', '/controls.js', '/markdown.js', '/highlight.js', '/wire.js', '/mobile.css', '/192.png', '/512.png', '/manifest.webmanifest'];
const notifications = [["Agent đã hoàn thành.","The agent has finished.","代理人已经结束了。","エージェントが終わった。","공무원이 끝났다.","L’agent est terminé.","Der Agent ist fertig.","El agente ha terminado.","O agente acabou.","ตัวแทนเสร็จสิ้น"],["Lượt chạy gặp lỗi.","The turn failed.","旋转失败了。","回転が失敗した。","회전이 실패했다.","La tourneuse a échoué.","Die Tour versagt.","La vuelta falleció.","A turnê falhou.","การหมุนล้มเหลว"],["Có thao tác đang chờ bạn duyệt.","An action needs your approval.","一个行动需要你的批准。","行動にはあなたの承認が必要です。","한 행동은 당신의 승인을 필요로합니다.","Une action a besoin de votre approbation.","Eine Aktion braucht Ihre Zustimmung.","Una acción necesita su aprobación.","Uma ação precisa da sua aprovação.","การกระทําต้องการการอนุมัติของคุณ"],["Có cập nhật mới.","New update available.","新更新可用","新しい更新が利用可能。","새 업데이트가 제공됩니다.","Une nouvelle mise à jour disponible.","Neue Aktualisierung zur Verfügung.","Nueva actualización disponible.","Novas atualizações disponíveis.","การปรับปรุงใหม่ที่มีอยู่"],["Nhóm agent đã chạy xong, kết quả chưa kiểm chứng.","The agent team finished; the result is unverified.","智能体团队已运行完毕，结果未验证。","エージェントチームが終了しました。結果は未検証です。","에이전트 팀이 끝났지만 결과는 검증되지 않았습니다.","L’équipe d’agents a terminé ; résultat non vérifié.","Das Agententeam ist fertig; das Ergebnis ist nicht geprüft.","El equipo de agentes terminó; resultado sin verificar.","A equipe de agentes terminou; resultado não verificado.","ทีมเอเจนต์ทำงานเสร็จแล้ว ผลยังไม่ได้ตรวจยืนยัน"]];
const codes = ["vi","en","zh","ja","ko","fr","de","es","pt","th"];
const language = self.navigator?.languages?.map(tag => tag.split("-")[0]).find(code => codes.includes(code)) ?? "vi";
const labels = { done: 0, failed: 1, approval: 2, unverified: 4 };
self.addEventListener('push', event => {
  let kind;
  try { kind = event.data?.json()?.kind; } catch { /* Use a generic notification. */ }
  event.waitUntil(self.registration.showNotification('ACVX', {
    body: notifications[Object.hasOwn(labels, kind) ? labels[kind] : 3][codes.indexOf(language)],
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
