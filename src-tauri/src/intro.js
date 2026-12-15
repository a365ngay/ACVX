(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Cập nhật chỉ cài khi ACVX rảnh, hết lỗi khóa node.exe. Bấm lại Check for updates sẽ hiện tiến trình đang chạy.", "Chat mới giờ mở hộp chọn dự án: bấm dự án gần đây hoặc chọn thư mục bất kỳ để bắt đầu chat ở đó.", "Đã hiểu"],
    en: ["What’s new?", "Updates install only when ACVX is idle, so node.exe is no longer locked. Clicking Check for updates again shows the running update.", "New chat now opens a project picker: click a recent project or browse to any folder to start chatting there.", "Got it"],
    zh: ["新功能", "更新只在 ACVX 空闲时安装，不再出现 node.exe 被占用的错误。再次点击“检查更新”会显示正在进行的更新。", "“新建对话”现在会打开项目选择框：点击最近的项目，或浏览任意文件夹，即可在那里开始对话。", "知道了"],
    ja: ["新機能", "更新は ACVX が待機中のときだけインストールされ、node.exe のロックエラーは起きなくなりました。もう一度「更新を確認」を押すと進行中の更新が表示されます。", "「新しいチャット」でプロジェクト選択が開くようになりました。最近のプロジェクトを選ぶか、任意のフォルダーを参照してそこでチャットを始められます。", "閉じる"],
    ko: ["새로운 기능", "ACVX가 유휴 상태일 때만 업데이트를 설치해 node.exe 잠금 오류가 사라졌습니다. 업데이트 확인을 다시 누르면 진행 중인 업데이트가 표시됩니다.", "새 채팅에서 프로젝트 선택 창이 열립니다. 최근 프로젝트를 누르거나 원하는 폴더를 찾아 바로 채팅을 시작하세요.", "확인"],
    fr: ["Nouveautés", "Les mises à jour s’installent seulement quand ACVX est inactif : plus d’erreur node.exe verrouillé. Recliquer sur Rechercher des mises à jour affiche celle en cours.", "Nouveau chat ouvre désormais un sélecteur de projet : cliquez sur un projet récent ou parcourez n’importe quel dossier pour y démarrer.", "Compris"],
    de: ["Was ist neu?", "Updates werden nur installiert, wenn ACVX untätig ist – kein gesperrtes node.exe mehr. Erneutes Klicken auf Nach Updates suchen zeigt das laufende Update.", "Neuer Chat öffnet jetzt eine Projektauswahl: Klicken Sie auf ein letztes Projekt oder wählen Sie einen beliebigen Ordner, um dort zu chatten.", "Verstanden"],
    es: ["Novedades", "Las actualizaciones se instalan solo cuando ACVX está inactivo: se acabó el error de node.exe bloqueado. Volver a pulsar Buscar actualizaciones muestra la que está en curso.", "Nuevo chat ahora abre un selector de proyectos: haz clic en un proyecto reciente o explora cualquier carpeta para empezar ahí.", "Entendido"],
    pt: ["Novidades", "As atualizações só são instaladas quando o ACVX está ocioso: acabou o erro de node.exe bloqueado. Clicar de novo em Procurar atualizações mostra a que está em andamento.", "Novo chat agora abre um seletor de projetos: clique em um projeto recente ou procure qualquer pasta para começar ali.", "Entendi"],
    th: ["มีอะไรใหม่", "อัปเดตจะติดตั้งเมื่อ ACVX ว่างเท่านั้น ไม่มีข้อผิดพลาด node.exe ถูกล็อกอีก กดตรวจหาอัปเดตซ้ำจะแสดงอัปเดตที่กำลังทำอยู่", "แชตใหม่จะเปิดหน้าต่างเลือกโปรเจกต์: คลิกโปรเจกต์ล่าสุด หรือเรียกดูโฟลเดอร์ใดก็ได้เพื่อเริ่มแชตที่นั่น", "เข้าใจแล้ว"],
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
