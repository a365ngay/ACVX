(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Kéo thả tệp vào ô chat đã hoạt động lại trên bản desktop.", "Bản 1.4.1 trước đó: giao diện gọn hơn, bấm ảnh để xem lớn, liên kết ngoài mở bằng trình duyệt.", "Đã hiểu"],
    en: ["What’s new?", "Dragging files onto the chat works again in the desktop app.", "From 1.4.1: a roomier layout, full-size chat images and external links in your browser.", "Got it"],
    zh: ["新功能", "桌面版再次支持将文件拖放到聊天中。", "1.4.1 带来：更紧凑的界面、点击图片放大查看、外部链接在浏览器中打开。", "知道了"],
    ja: ["新機能", "デスクトップ版でファイルをチャットにドラッグ＆ドロップできるようになりました。", "1.4.1 の変更：レイアウト改善、画像の拡大表示、外部リンクはブラウザーで開きます。", "閉じる"],
    ko: ["새로운 기능", "데스크톱 앱에서 파일을 채팅으로 끌어다 놓을 수 있습니다.", "1.4.1 변경 사항: 더 넓은 화면, 이미지 크게 보기, 외부 링크는 브라우저에서 열림.", "확인"],
    fr: ["Nouveautés", "Le glisser-déposer de fichiers dans le chat fonctionne à nouveau dans l’application de bureau.", "Depuis la 1.4.1 : interface plus aérée, images en grand et liens externes dans votre navigateur.", "Compris"],
    de: ["Was ist neu?", "Dateien lassen sich in der Desktop-App wieder in den Chat ziehen.", "Seit 1.4.1: mehr Platz, Bilder in voller Größe und externe Links im Browser.", "Verstanden"],
    es: ["Novedades", "Arrastrar archivos al chat vuelve a funcionar en la app de escritorio.", "Desde la 1.4.1: interfaz más espaciosa, imágenes a tamaño completo y enlaces externos en tu navegador.", "Entendido"],
    pt: ["Novidades", "Arrastar arquivos para o chat voltou a funcionar no app para desktop.", "Desde a 1.4.1: layout mais espaçoso, imagens em tamanho grande e links externos no navegador.", "Entendi"],
    th: ["มีอะไรใหม่", "ลากไฟล์ใส่แชตได้อีกครั้งในแอปเดสก์ท็อป", "จาก 1.4.1: หน้าจอโล่งขึ้น ดูรูปขนาดใหญ่ได้ และลิงก์ภายนอกเปิดในเบราว์เซอร์", "เข้าใจแล้ว"],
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
