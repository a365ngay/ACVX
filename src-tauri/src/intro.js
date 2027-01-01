(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "ACVX 2.5.1. Sửa lỗi: khi máy chủ vẫn chạy nhưng không trả lời, cửa sổ báo cho bạn và có nút “Dừng và mở lại an toàn”; lượt đang chạy không còn bị ghi nhầm là đã ngắt.\nMỗi thư mục dữ liệu chỉ có một máy chủ, kể cả khi dùng lệnh acm ui, và lệnh này cũng giữ chế độ mở an toàn.\nSau khi một lượt tải về rất nhiều tệp, các lượt sau không còn bị chặn với lỗi “git chạy quá lâu”.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "ACVX 2.5.1. Fixed: when the server still runs but does not answer, the window tells you and offers “Stop and reopen safely”; a turn at work is no longer marked as cut off.\nOnly one server runs on your data, with the acm ui command too, and that command now stays in safe mode as well.\nAfter a turn that brought very many files, the next turns are no longer refused because git took too long.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "ACVX 2.5.1。修复：当服务器仍在运行但没有响应时，窗口会提示，并提供“停止并安全重新打开”；正在运行的轮次不再被误标为中断。\n每个数据文件夹只运行一个服务器，使用 acm ui 命令时也是如此，该命令现在也会保持安全模式。\n当某一轮带来大量文件后，后续轮次不再因 git 耗时过长而被拒绝。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "ACVX 2.5.1。修正：サーバーが動作中でも応答しないときは、ウィンドウに表示され「停止して安全に開き直す」を選べます。実行中のターンが誤って中断扱いになることはなくなりました。\n1 つのデータフォルダーで動くサーバーは、acm ui コマンドを使う場合も 1 つだけです。このコマンドもセーフモードを保ちます。\nターンで大量のファイルが追加された後も、git に時間がかかりすぎるという理由で次のターンが拒否されなくなりました。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "ACVX 2.5.1. 수정: 서버가 실행 중이지만 응답하지 않으면 창에 알림과 “중지하고 안전하게 다시 열기” 버튼이 표시됩니다. 실행 중인 턴이 끊긴 것으로 잘못 표시되지 않습니다.\nacm ui 명령을 쓸 때도 데이터 폴더마다 서버는 하나만 실행되며, 이 명령도 안전 모드를 유지합니다.\n한 턴에서 파일이 매우 많이 추가된 뒤에도 git이 너무 오래 걸린다는 이유로 다음 턴이 거부되지 않습니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "ACVX 2.5.1. Corrigé : quand le serveur tourne encore mais ne répond pas, la fenêtre le dit et propose « Arrêter et rouvrir en sécurité » ; un tour en cours n’est plus marqué à tort comme interrompu.\nUn seul serveur fonctionne sur vos données, même avec la commande acm ui, qui reste elle aussi en mode sûr.\nAprès un tour qui a ajouté de très nombreux fichiers, les suivants ne sont plus refusés parce que git a pris trop de temps.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "ACVX 2.5.1. Behoben: Läuft der Server noch, antwortet aber nicht, sagt das Fenster es und bietet „Beenden und sicher öffnen“ an; eine laufende Runde wird nicht mehr fälschlich als abgebrochen markiert.\nAuf Ihren Daten läuft nur ein Server, auch mit dem Befehl acm ui, der nun ebenfalls im abgesicherten Modus bleibt.\nNach einer Runde, die sehr viele Dateien gebracht hat, werden die nächsten nicht mehr abgelehnt, weil git zu lange brauchte.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "ACVX 2.5.1. Corregido: si el servidor sigue en marcha pero no responde, la ventana lo indica y ofrece «Detener y reabrir de forma segura»; un turno en curso ya no se marca por error como interrumpido.\nSolo un servidor trabaja con sus datos, también con el comando acm ui, que ahora también mantiene el modo seguro.\nDespués de un turno que trajo muchísimos archivos, los siguientes ya no se rechazan porque git tardó demasiado.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "ACVX 2.5.1. Corrigido: quando o servidor ainda está em execução, mas não responde, a janela avisa e oferece “Parar e reabrir com segurança”; um turno em execução não é mais marcado por engano como interrompido.\nApenas um servidor trabalha com seus dados, também com o comando acm ui, que agora também mantém o modo seguro.\nDepois de um turno que trouxe muitos arquivos, os seguintes não são mais recusados porque o git demorou demais.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ACVX 2.5.1 แก้ไข: เมื่อเซิร์ฟเวอร์ยังทำงานแต่ไม่ตอบสนอง หน้าต่างจะแจ้งและมีปุ่ม “หยุดและเปิดใหม่อย่างปลอดภัย” รอบที่กำลังทำงานจะไม่ถูกบันทึกผิดว่าถูกตัดอีก\nโฟลเดอร์ข้อมูลหนึ่งมีเซิร์ฟเวอร์เพียงตัวเดียว แม้ใช้คำสั่ง acm ui และคำสั่งนี้ก็คงโหมดปลอดภัยไว้ด้วย\nหลังรอบที่เพิ่มไฟล์จำนวนมาก รอบถัดไปจะไม่ถูกปฏิเสธเพราะ git ใช้เวลานานเกินไปอีก", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
