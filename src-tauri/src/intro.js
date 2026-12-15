(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Chat mới giờ mở hộp chọn dự án: bấm dự án gần đây hoặc chọn thư mục bất kỳ để bắt đầu chat ở đó.", "Khi cập nhật, cửa sổ hiện tiến trình tải: phần trăm, dung lượng, thời gian còn lại, rồi bước kiểm tra và cài đặt.", "Đã hiểu"],
    en: ["What’s new?", "New chat now opens a project picker: click a recent project or browse to any folder to start chatting there.", "Updates now show their progress in the window: percentage, size and time left, then the verify and install steps.", "Got it"],
    zh: ["新功能", "“新建对话”现在会打开项目选择框：点击最近的项目，或浏览任意文件夹，即可在那里开始对话。", "更新时窗口会显示下载进度：百分比、大小和剩余时间，然后是验证和安装步骤。", "知道了"],
    ja: ["新機能", "「新しいチャット」でプロジェクト選択が開くようになりました。最近のプロジェクトを選ぶか、任意のフォルダーを参照してそこでチャットを始められます。", "更新中はウィンドウに進行状況（割合、サイズ、残り時間）と、確認・インストールの段階が表示されます。", "閉じる"],
    ko: ["새로운 기능", "새 채팅에서 프로젝트 선택 창이 열립니다. 최근 프로젝트를 누르거나 원하는 폴더를 찾아 바로 채팅을 시작하세요.", "업데이트 시 창에 진행률(퍼센트, 크기, 남은 시간)과 확인·설치 단계가 표시됩니다.", "확인"],
    fr: ["Nouveautés", "Nouveau chat ouvre désormais un sélecteur de projet : cliquez sur un projet récent ou parcourez n’importe quel dossier pour y démarrer.", "Les mises à jour affichent leur progression dans la fenêtre : pourcentage, taille et temps restant, puis vérification et installation.", "Compris"],
    de: ["Was ist neu?", "Neuer Chat öffnet jetzt eine Projektauswahl: Klicken Sie auf ein letztes Projekt oder wählen Sie einen beliebigen Ordner, um dort zu chatten.", "Updates zeigen ihren Fortschritt jetzt im Fenster: Prozent, Größe und Restzeit, danach Prüfung und Installation.", "Verstanden"],
    es: ["Novedades", "Nuevo chat ahora abre un selector de proyectos: haz clic en un proyecto reciente o explora cualquier carpeta para empezar ahí.", "Las actualizaciones muestran su progreso en la ventana: porcentaje, tamaño y tiempo restante, y luego la verificación e instalación.", "Entendido"],
    pt: ["Novidades", "Novo chat agora abre um seletor de projetos: clique em um projeto recente ou procure qualquer pasta para começar ali.", "As atualizações mostram o progresso na janela: porcentagem, tamanho e tempo restante, depois a verificação e a instalação.", "Entendi"],
    th: ["มีอะไรใหม่", "แชตใหม่จะเปิดหน้าต่างเลือกโปรเจกต์: คลิกโปรเจกต์ล่าสุด หรือเรียกดูโฟลเดอร์ใดก็ได้เพื่อเริ่มแชตที่นั่น", "ระหว่างอัปเดต หน้าต่างจะแสดงความคืบหน้า: เปอร์เซ็นต์ ขนาด และเวลาที่เหลือ ตามด้วยขั้นตรวจสอบและติดตั้ง", "เข้าใจแล้ว"],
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
