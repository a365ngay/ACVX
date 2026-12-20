// Only static assets. No chat, pairing data or API responses in Cache Storage.
const cacheName = 'acvx-remote-v8';
const assets = ['/', '/i18n.js', '/catalog.js', '/server-text.js', '/mobile.js', '/actions.js', '/view.js', '/controls.js', '/markdown.js', '/highlight.js', '/wire.js', '/mobile.css', '/192.png', '/512.png', '/manifest.webmanifest'];
const notifications = [["Agent đã hoàn thành.","The agent has finished.","智能体已完成。","エージェントが完了しました。","에이전트가 완료했습니다.","L’agent a terminé.","Der Agent ist fertig.","El agente ha terminado.","O agente terminou.","เอเจนต์ทำงานเสร็จแล้ว"],["Lượt chạy gặp lỗi.","The turn failed.","本轮运行出错。","ターンでエラーが発生しました。","이번 턴에서 오류가 발생했습니다.","Le tour a échoué.","Der Durchlauf ist fehlgeschlagen.","El turno ha fallado.","O turno falhou.","รอบนี้เกิดข้อผิดพลาด"],["Có thao tác đang chờ bạn duyệt.","An action needs your approval.","有操作正在等待你批准。","承認待ちの操作があります。","승인을 기다리는 작업이 있습니다.","Une action attend votre approbation.","Eine Aktion wartet auf Ihre Freigabe.","Una acción espera tu aprobación.","Uma ação aguarda sua aprovação.","มีการดำเนินการรอให้คุณอนุมัติ"],["Có cập nhật mới.","There is something new.","有新动态。","新しい更新があります。","새로운 소식이 있습니다.","Il y a du nouveau.","Es gibt Neuigkeiten.","Hay novedades.","Há novidades.","มีความคืบหน้าใหม่"],["Nhóm agent đã chạy xong, kết quả chưa kiểm chứng.","The agent team finished; the result is unverified.","智能体团队已运行完毕，结果未验证。","エージェントチームが終了しました。結果は未検証です。","에이전트 팀이 끝났지만 결과는 검증되지 않았습니다.","L’équipe d’agents a terminé ; résultat non vérifié.","Das Agententeam ist fertig; das Ergebnis ist nicht geprüft.","El equipo de agentes terminó; resultado sin verificar.","A equipe de agentes terminou; resultado não verificado.","ทีมเอเจนต์ทำงานเสร็จแล้ว ผลยังไม่ได้ตรวจยืนยัน"]];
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
