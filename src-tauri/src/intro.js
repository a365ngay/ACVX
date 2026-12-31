(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "ACVX 2.5.0. Khi máy chủ tự dừng, cửa sổ nói rõ và chỉ mở lại khi bạn bấm “Mở lại an toàn”; không có gì tự chạy tiếp cho đến khi bạn xem xong. MCP server đang chờ dùng ít bộ nhớ hơn nhiều.\nThử nghiệm, mặc định tắt: “Hàng việc có giám sát” ở Bảng việc. Nơi Codex chưa giữ được giới hạn, ACVX chỉ lập kế hoạch.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "ACVX 2.5.0. When the server ends by itself, the window says so and opens it again only when you press “Reopen safely”; nothing goes on until you have looked. Waiting MCP servers take much less memory.\nExperimental, off by default: the attended job queue on the Board. Where Codex does not hold a job to its limits, ACVX only keeps the plan.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "ACVX 2.5.0。服务器自行停止时，窗口会说明，并且只有在你点击安全重新打开后才会重启；在你查看之前，不会自动继续任何任务。等待中的 MCP 服务器占用的内存大幅减少。\n实验功能，默认关闭：任务看板中的有人值守任务队列。若 Codex 无法保证限制，ACVX 只保存计划。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "ACVX 2.5.0。サーバーが自然に停止した場合はウィンドウに表示され、安全に開き直す操作をしたときだけ再開します。確認するまで何も自動では続きません。待機中の MCP サーバーのメモリ使用量が大幅に減りました。\n実験的機能（初期状態はオフ）：ボードの見守り付き作業キュー。Codex が制限を守れない環境では計画の保存のみ行います。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "ACVX 2.5.0. 서버가 스스로 멈추면 창에 표시되고, 안전하게 다시 열기를 누를 때만 다시 열립니다. 확인하기 전에는 아무것도 저절로 이어지지 않습니다. 대기 중인 MCP 서버의 메모리 사용량이 크게 줄었습니다.\n실험 기능(기본값 꺼짐): 보드의 감독하는 작업 대기열. Codex가 제한을 지키지 못하는 환경에서는 계획만 저장합니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "ACVX 2.5.0. Quand le serveur s’arrête de lui-même, la fenêtre le dit et ne le rouvre, en mode sûr, que si vous le demandez ; rien ne reprend avant que vous ayez regardé. Les serveurs MCP en attente utilisent bien moins de mémoire.\nExpérimental, désactivé par défaut : la file de travaux surveillée, dans le tableau. Là où Codex ne fait pas respecter les limites, ACVX garde seulement le plan.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "ACVX 2.5.0. Endet der Server von selbst, sagt das Fenster es und öffnet ihn nur auf Ihren Klick wieder, im abgesicherten Modus; nichts läuft weiter, bevor Sie nachgesehen haben. Wartende MCP-Server brauchen viel weniger Speicher.\nExperimentell und standardmäßig aus: die beaufsichtigte Warteschlange in der Übersicht. Wo Codex die Grenzen nicht einhält, speichert ACVX nur den Plan.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "ACVX 2.5.0. Si el servidor se detiene solo, la ventana lo indica y solo lo vuelve a abrir, en modo seguro, cuando usted lo pide; nada continúa hasta que lo haya revisado. Los servidores MCP en espera usan mucha menos memoria.\nExperimental y desactivado de forma predeterminada: la cola de trabajos supervisada, en el tablero. Donde Codex no hace cumplir los límites, ACVX solo guarda el plan.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "ACVX 2.5.0. Quando o servidor para sozinho, a janela avisa e só o reabre, em modo seguro, quando você pede; nada continua antes de você verificar. Servidores MCP em espera usam muito menos memória.\nExperimental e desativado por padrão: a fila de trabalhos supervisionada, no quadro. Onde o Codex não garante os limites, o ACVX só guarda o plano.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ACVX 2.5.0 เมื่อเซิร์ฟเวอร์หยุดเอง หน้าต่างจะแจ้งและเปิดใหม่อย่างปลอดภัยเมื่อคุณกดเท่านั้น ไม่มีงานใดทำต่อเองจนกว่าคุณจะตรวจดู เซิร์ฟเวอร์ MCP ที่รออยู่ใช้หน่วยความจำน้อยลงมาก\nฟีเจอร์ทดลอง ปิดไว้เป็นค่าเริ่มต้น: คิวงานที่มีคนเฝ้าในกระดานงาน หาก Codex บังคับข้อจำกัดไม่ได้ ACVX จะเก็บเฉพาะแผน", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
    form.style.paddingTop = '16px';
    const label = document.createElement('h2');
    label.id = 'desktop-release-title';
    label.textContent = title + ' — ' + heading;
    form.append(label);
    for (const text of [...first.split('\n'), second]) {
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
