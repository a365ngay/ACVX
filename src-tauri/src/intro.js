(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Khi cập nhật, cửa sổ hiện tiến trình tải: phần trăm, dung lượng, thời gian còn lại, rồi bước kiểm tra và cài đặt.", "Tin kèm tệp giờ vào ngay giữa lượt, không phải dừng agent; bấm Dừng thì phần đã làm vẫn còn trong lịch sử.", "Đã hiểu"],
    en: ["What’s new?", "Updates now show their progress in the window: percentage, size and time left, then the verify and install steps.", "Messages with files now go in mid-turn, no need to stop the agent; stopping keeps what was done in the history.", "Got it"],
    zh: ["新功能", "更新时窗口会显示下载进度：百分比、大小和剩余时间，然后是验证和安装步骤。", "带文件的消息现在可在回合进行中直接发送，无需停止代理；停止后已完成的内容仍保留在历史中。", "知道了"],
    ja: ["新機能", "更新中はウィンドウに進行状況（割合、サイズ、残り時間）と、確認・インストールの段階が表示されます。", "ファイル付きメッセージもターンの途中でそのまま送れるようになり、エージェントを止める必要がありません。停止しても進んだ内容は履歴に残ります。", "閉じる"],
    ko: ["새로운 기능", "업데이트 시 창에 진행률(퍼센트, 크기, 남은 시간)과 확인·설치 단계가 표시됩니다.", "파일이 첨부된 메시지도 이제 진행 중인 응답에 바로 들어가므로 에이전트를 멈출 필요가 없습니다. 중지해도 진행된 내용은 기록에 남습니다.", "확인"],
    fr: ["Nouveautés", "Les mises à jour affichent leur progression dans la fenêtre : pourcentage, taille et temps restant, puis vérification et installation.", "Les messages avec fichiers entrent désormais en cours de tour, sans arrêter l’agent ; un arrêt garde le travail déjà fait dans l’historique.", "Compris"],
    de: ["Was ist neu?", "Updates zeigen ihren Fortschritt jetzt im Fenster: Prozent, Größe und Restzeit, danach Prüfung und Installation.", "Nachrichten mit Dateien gehen jetzt mitten im Durchlauf ein, ohne den Agenten zu stoppen; nach einem Stopp bleibt das bisher Erledigte im Verlauf.", "Verstanden"],
    es: ["Novedades", "Las actualizaciones muestran su progreso en la ventana: porcentaje, tamaño y tiempo restante, y luego la verificación e instalación.", "Los mensajes con archivos ahora entran a mitad del turno, sin detener al agente; al detener, lo ya hecho queda en el historial.", "Entendido"],
    pt: ["Novidades", "As atualizações mostram o progresso na janela: porcentagem, tamanho e tempo restante, depois a verificação e a instalação.", "Mensagens com arquivos agora entram no meio da resposta, sem parar o agente; ao parar, o que já foi feito fica no histórico.", "Entendi"],
    th: ["มีอะไรใหม่", "ระหว่างอัปเดต หน้าต่างจะแสดงความคืบหน้า: เปอร์เซ็นต์ ขนาด และเวลาที่เหลือ ตามด้วยขั้นตรวจสอบและติดตั้ง", "ข้อความที่แนบไฟล์ส่งเข้าไประหว่างรอบได้ทันที ไม่ต้องหยุดเอเจนต์ และเมื่อกดหยุด งานที่ทำไปแล้วยังอยู่ในประวัติ", "เข้าใจแล้ว"],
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
