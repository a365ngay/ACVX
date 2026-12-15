(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ['Có gì mới?', 'ACVX tự kiểm tra bản mới khi mở và mỗi 6 giờ. Bạn quyết định lúc cài đặt.', 'Mở menu ở khay hệ thống để kiểm tra cập nhật hoặc xem lại phần giới thiệu này.', 'Đã hiểu'],
    en: ["What’s new?", 'ACVX checks for updates at startup and every 6 hours. You choose when to install.', 'Use the tray menu to check for updates or read these notes again.', 'Got it'],
    zh: ['新功能', 'ACVX 在启动时及每 6 小时检查更新。由你决定何时安装。', '通过系统托盘菜单检查更新或再次查看此说明。', '知道了'],
    ja: ['新機能', '起動時と6時間ごとに更新を確認します。インストールのタイミングは自分で選べます。', 'トレイメニューから更新の確認やこの説明の再表示ができます。', '閉じる'],
    ko: ['새로운 기능', '시작할 때와 6시간마다 업데이트를 확인합니다. 설치 시점은 직접 선택하세요.', '트레이 메뉴에서 업데이트를 확인하거나 이 안내를 다시 볼 수 있습니다.', '확인'],
    fr: ['Nouveautés', 'ACVX recherche les mises à jour au démarrage puis toutes les 6 heures. Vous décidez quand les installer.', 'Le menu de la zone de notification permet de vérifier les mises à jour ou de relire ces notes.', 'Compris'],
    de: ['Was ist neu?', 'ACVX sucht beim Start und alle 6 Stunden nach Updates. Sie entscheiden, wann Sie sie installieren.', 'Im Infobereich können Sie nach Updates suchen oder diese Hinweise erneut lesen.', 'Verstanden'],
    es: ['Novedades', 'ACVX busca actualizaciones al iniciarse y cada 6 horas. Tú decides cuándo instalarlas.', 'Usa el menú de la bandeja para buscar actualizaciones o volver a leer estas notas.', 'Entendido'],
    pt: ['Novidades', 'O ACVX procura atualizações ao iniciar e a cada 6 horas. Você decide quando instalar.', 'Use o menu da bandeja para verificar atualizações ou rever estas notas.', 'Entendi'],
    th: ['มีอะไรใหม่', 'ACVX ตรวจหาการอัปเดตเมื่อเปิดแอปและทุก 6 ชั่วโมง คุณเลือกเวลาติดตั้งได้เอง', 'ใช้เมนูในถาดระบบเพื่อตรวจหาการอัปเดตหรืออ่านคำแนะนำนี้อีกครั้ง', 'เข้าใจแล้ว'],
  };
  function show() {
    if (document.getElementById('desktop-release')) return;
    const [heading, first, second, close] = copy[document.documentElement.lang.split('-')[0]] || copy.en;
    const dialog = document.createElement('dialog');
    dialog.id = 'desktop-release';
    dialog.className = 'small-dialog';
    dialog.setAttribute('aria-labelledby', 'desktop-release-title');
    const form = document.createElement('form');
    form.method = 'dialog';
    form.className = 'dialog-form';
    const label = document.createElement('h2');
    label.id = 'desktop-release-title';
    label.textContent = title + ' — ' + heading;
    form.append(label);
    for (const text of [first, second]) {
      const line = document.createElement('div');
      line.textContent = text;
      form.append(line);
    }
    const actions = document.createElement('div');
    actions.className = 'dialog-actions';
    const button = document.createElement('button');
    button.className = 'btn primary';
    button.textContent = close;
    actions.append(button);
    form.append(actions);
    dialog.append(form);
    document.body.append(dialog);
    dialog.addEventListener('close', () => {
      dialog.remove();
      try { localStorage.setItem(key, title); } catch {}
    }, { once: true });
    dialog.showModal();
  }
  function init() {
    window.addEventListener('acvx:notes', show);
    try { if (localStorage.getItem(key) !== title) show(); } catch {}
  }
  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
