(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "ACVX 2.3.0. Mới: Bot Telegram. Nối bot của chính bạn để được báo khi agent chờ duyệt, hỏi bạn, gặp lỗi hoặc xong việc.\nBạn cũng giao việc được bằng tin nhắn: chọn chat, nhắn như bình thường, nhận câu trả lời, dừng lượt. Việc này có công tắc riêng và chỉ nghe tài khoản bạn đã ghép. Duyệt từng bước vẫn làm trên máy tính hoặc trang điện thoại. Tin đi qua máy chủ Telegram, không mã hoá đầu cuối.\nMặc định tắt. Mở Cài đặt → Nâng cao → Telegram. Ngoài ra, thông báo lỗi không còn bị cửa sổ đang mở che mất.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "ACVX 2.3.0. New: Telegram bot. Connect your own bot to be told when an agent waits for approval, asks you something, fails or finishes.\nYou can also give work by message: choose a chat, write as usual, get the reply, stop the turn. This has a switch of its own and listens only to the account you paired. Steps are still approved on the computer or the phone page. Messages pass through Telegram’s servers without end-to-end encryption.\nOff by default. Open Settings → Advanced → Telegram. Also, error notices are no longer hidden behind an open window.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "ACVX 2.3.0。新增：Telegram 机器人。连接您自己的机器人，在代理等待批准、向您提问、出错或完成时收到通知。\n您也可以通过消息派任务：选择聊天，照常发消息，接收回复，停止当前轮次。此功能有单独的开关，只听从您配对的账号。逐步批准仍在电脑或手机页面上进行。消息经过 Telegram 的服务器，没有端到端加密。\n默认关闭，可在设置的 Telegram 页面中开启。此外，错误提示不再被打开的窗口遮挡。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "ACVX 2.3.0。新機能：Telegram ボット。自分のボットを接続すると、エージェントが承認を待つとき、質問したとき、失敗したとき、完了したときに通知が届きます。\nメッセージで作業を任せることもできます。チャットを選び、いつもどおり書き、返信を受け取り、ターンを停止できます。専用のスイッチがあり、ペアリングしたアカウントだけに従います。手順の承認は引き続きパソコンかスマートフォンのページで行います。メッセージは Telegram のサーバーを通り、エンドツーエンド暗号化はされません。\n初期設定はオフです。設定の Telegram ページで有効にできます。また、エラー通知が開いているウィンドウに隠れなくなりました。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "ACVX 2.3.0. 새 기능: Telegram 봇. 내 봇을 연결하면 에이전트가 승인을 기다리거나, 질문하거나, 실패하거나, 작업을 마쳤을 때 알려 줍니다.\n메시지로 작업을 맡길 수도 있습니다. 채팅을 고르고, 평소처럼 쓰고, 답변을 받고, 턴을 중지하세요. 별도의 스위치가 있으며 연결한 계정의 말만 듣습니다. 단계 승인은 여전히 컴퓨터나 휴대폰 페이지에서 합니다. 메시지는 Telegram 서버를 거치며 종단간 암호화되지 않습니다.\n기본값은 꺼짐입니다. 설정의 Telegram 페이지에서 켜세요. 또한 오류 알림이 열린 창에 가려지지 않습니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "ACVX 2.3.0. Nouveau : bot Telegram. Connectez votre propre bot pour savoir quand un agent attend votre accord, vous pose une question, échoue ou termine.\nVous pouvez aussi confier du travail par message : choisir une discussion, écrire comme d’habitude, recevoir la réponse, arrêter le tour. Cette fonction a son propre interrupteur et n’écoute que le compte associé. Les étapes s’approuvent toujours sur l’ordinateur ou la page du téléphone. Les messages passent par les serveurs de Telegram, sans chiffrement de bout en bout.\nDésactivé par défaut ; à activer dans la page Telegram des réglages. Les messages d’erreur ne sont plus cachés derrière une fenêtre ouverte.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "ACVX 2.3.0. Neu: Telegram-Bot. Verbinden Sie Ihren eigenen Bot und erfahren Sie, wenn ein Agent auf Freigabe wartet, Sie etwas fragt, scheitert oder fertig ist.\nSie können auch per Nachricht Arbeit geben: Chat wählen, wie gewohnt schreiben, Antwort erhalten, Durchgang stoppen. Das hat einen eigenen Schalter und hört nur auf das gekoppelte Konto. Schritte werden weiterhin am Computer oder auf der Telefonseite freigegeben. Nachrichten laufen über die Server von Telegram, ohne Ende-zu-Ende-Verschlüsselung.\nStandardmäßig aus; einzuschalten auf der Telegram-Seite der Einstellungen. Fehlermeldungen verschwinden außerdem nicht mehr hinter einem offenen Fenster.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "ACVX 2.3.0. Nuevo: bot de Telegram. Conecte su propio bot para saber cuándo un agente espera su aprobación, le pregunta algo, falla o termina.\nTambién puede encargar trabajo por mensaje: elegir un chat, escribir como siempre, recibir la respuesta y detener el turno. Tiene su propio interruptor y solo escucha a la cuenta vinculada. Los pasos se siguen aprobando en el ordenador o en la página del teléfono. Los mensajes pasan por los servidores de Telegram, sin cifrado de extremo a extremo.\nDesactivado de forma predeterminada; se activa en la página Telegram de los ajustes. Además, los avisos de error ya no quedan ocultos tras una ventana abierta.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "ACVX 2.3.0. Novo: bot do Telegram. Conecte seu próprio bot para saber quando um agente espera sua aprovação, faz uma pergunta, falha ou termina.\nVocê também pode passar trabalho por mensagem: escolher uma conversa, escrever como sempre, receber a resposta e parar o turno. Isso tem um botão próprio e só obedece à conta pareada. As etapas continuam sendo aprovadas no computador ou na página do telefone. As mensagens passam pelos servidores do Telegram, sem criptografia de ponta a ponta.\nDesativado por padrão; ative na página Telegram das configurações. Além disso, os avisos de erro não ficam mais escondidos atrás de uma janela aberta.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ACVX 2.3.0 ใหม่: บอต Telegram เชื่อมต่อบอตของคุณเองเพื่อรับแจ้งเมื่อเอเจนต์รอการอนุมัติ ถามคุณ ล้มเหลว หรือทำงานเสร็จ\nคุณยังมอบหมายงานทางข้อความได้ด้วย: เลือกแชต พิมพ์ตามปกติ รับคำตอบ และหยุดรอบ ฟังก์ชันนี้มีสวิตช์แยกต่างหากและฟังเฉพาะบัญชีที่คุณจับคู่ไว้ การอนุมัติแต่ละขั้นตอนยังทำบนคอมพิวเตอร์หรือหน้าโทรศัพท์ ข้อความผ่านเซิร์ฟเวอร์ของ Telegram โดยไม่มีการเข้ารหัสจากต้นทางถึงปลายทาง\nปิดไว้เป็นค่าเริ่มต้น เปิดได้ที่หน้า Telegram ในการตั้งค่า นอกจากนี้ การแจ้งข้อผิดพลาดจะไม่ถูกหน้าต่างที่เปิดอยู่บังอีกต่อไป", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
