(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Xem các dòng code đã sửa theo từng lượt, so sánh song song và hoàn tác từng tệp.", "Chọn chế độ tiết kiệm token và theo dõi mức dùng ngay dưới ô chat. Màn hình Điện thoại ưu tiên chat đang chạy.", "Đã hiểu"],
    en: ["What’s new?", "Review changes by turn, compare files side by side and undo individual files.", "Choose a token saving mode and track usage below the composer. Mobile pairing prioritizes running chats.", "Got it"],
    zh: ["新功能", "按轮次查看代码更改，并排比较并单独撤销文件更改。", "在输入框下选择令牌节省模式并查看用量。手机配对优先显示运行中的聊天。", "知道了"],
    ja: ["新機能", "ターン別に変更を確認し、左右で比較してファイル単位で元に戻せます。", "入力欄の下でトークン節約モードを選び、使用量を確認できます。スマホのペアリングでは実行中のチャットを優先します。", "閉じる"],
    ko: ["새로운 기능", "턴별 코드 변경을 나란히 비교하고 파일별로 실행을 취소하세요.", "입력창 아래에서 토큰 절약 모드와 사용량을 확인하세요. 휴대폰 연결 시 진행 중인 채팅을 우선 표시합니다.", "확인"],
    fr: ["Nouveautés", "Comparez les changements côte à côte par tour et annulez les modifications fichier par fichier.", "Choisissez un mode d’économie de tokens et suivez la consommation sous la zone de saisie. Le jumelage mobile privilégie les discussions actives.", "Compris"],
    de: ["Was ist neu?", "Änderungen je Durchgang nebeneinander vergleichen und pro Datei rückgängig machen.", "Unter dem Eingabefeld den Sparmodus wählen und den Tokenverbrauch prüfen. Beim Koppeln haben laufende Chats Vorrang.", "Verstanden"],
    es: ["Novedades", "Compara cambios por turno en paralelo y deshazlos por archivo.", "Elige el modo de ahorro y consulta el uso de tokens bajo el cuadro de texto. La vinculación móvil prioriza los chats activos.", "Entendido"],
    pt: ["Novidades", "Compare as alterações de cada turno lado a lado e desfaça por arquivo.", "Escolha o modo de economia e acompanhe o uso de tokens abaixo da caixa de texto. O pareamento prioriza conversas em andamento.", "Entendi"],
    th: ["มีอะไรใหม่", "เปรียบเทียบโค้ดที่เปลี่ยนในแต่ละรอบแบบเคียงข้างกันและย้อนกลับทีละไฟล์", "เลือกโหมดประหยัดโทเคนและดูการใช้งานใต้ช่องข้อความ การจับคู่โทรศัพท์จะแสดงแชทที่กำลังทำงานก่อน", "เข้าใจแล้ว"],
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
