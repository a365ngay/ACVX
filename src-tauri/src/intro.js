(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Lịch sử chung giờ gồm cả chat trong ứng dụng ZCode, tự cập nhật khi bạn chat ở đó.", "Thẻ tệp đã đổi trong chat đóng sẵn; bấm để mở khi cần xem.", "Đã hiểu"],
    en: ["What’s new?", "Shared history now includes your ZCode app chats and updates as you chat there.", "Changed-file cards in a chat start closed; open one when you want to review it.", "Got it"],
    zh: ["新功能", "共享历史现在包含 ZCode 应用中的聊天，并随你在其中聊天而自动更新。", "聊天中的已更改文件卡片默认收起，需要时再展开查看。", "知道了"],
    ja: ["新機能", "共有履歴に ZCode アプリのチャットが加わり、ZCode での会話に合わせて自動更新されます。", "チャット内の変更ファイルカードは閉じた状態で表示されます。必要なときに開いて確認できます。", "閉じる"],
    ko: ["새로운 기능", "공유 기록에 ZCode 앱 채팅이 포함되며, ZCode에서 대화하면 자동으로 업데이트됩니다.", "채팅의 변경 파일 카드는 접힌 상태로 표시됩니다. 필요할 때 펼쳐 확인하세요.", "확인"],
    fr: ["Nouveautés", "L’historique partagé inclut désormais vos discussions de l’application ZCode et se met à jour pendant que vous y discutez.", "Les cartes de fichiers modifiés sont repliées par défaut ; ouvrez-les quand vous voulez les consulter.", "Compris"],
    de: ["Was ist neu?", "Der gemeinsame Verlauf enthält jetzt Ihre Chats aus der ZCode-App und aktualisiert sich, während Sie dort chatten.", "Karten mit geänderten Dateien sind im Chat zunächst zugeklappt; öffnen Sie sie bei Bedarf.", "Verstanden"],
    es: ["Novedades", "El historial compartido ahora incluye tus chats de la app ZCode y se actualiza mientras conversas allí.", "Las tarjetas de archivos modificados aparecen cerradas; ábrelas cuando quieras revisarlas.", "Entendido"],
    pt: ["Novidades", "O histórico compartilhado agora inclui suas conversas do app ZCode e é atualizado enquanto você conversa nele.", "Os cartões de arquivos alterados começam fechados; abra quando quiser revisar.", "Entendi"],
    th: ["มีอะไรใหม่", "ประวัติรวมตอนนี้รวมแชทจากแอป ZCode และอัปเดตอัตโนมัติเมื่อคุณแชทในนั้น", "การ์ดไฟล์ที่เปลี่ยนในแชทจะปิดไว้ก่อน เปิดเมื่อต้องการดู", "เข้าใจแล้ว"],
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
