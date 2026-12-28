(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "ACVX 2.3.2. Hết quota giữa chừng: ACVX có thể chờ rồi tự chạy tiếp khi có tài khoản dùng lại được, kể cả qua đêm. Mặc định tắt, bật ở Cài đặt → Điều phối.\nTelegram: gửi được ảnh và tệp cho agent, chọn chat bằng nút, xem lại câu trả lời và tệp đã đổi. Ảnh và tệp đi qua máy chủ Telegram.\nTrên Mac: tài khoản Claude đang dùng được không còn bị báo chưa đăng nhập, và hiện lại quota.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "ACVX 2.3.2. Out of quota midway: ACVX can wait and go on by itself once an account can be used again, overnight too. Off by default; turn it on in Settings → Routing.\nTelegram: send photos and files to the agent, choose a chat with buttons, see the last answer and the changed files. Photos and files pass through Telegram’s servers.\nOn Mac: a working Claude account is no longer shown as signed out, and its quota is back.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "ACVX 2.3.2。中途额度用尽时，ACVX 可以等待，并在有账户恢复可用后自动继续，过夜也可以。默认关闭，请在“设置 → 调度”中开启。\nTelegram：可向代理发送图片和文件，用按钮选择聊天，查看上次回答和已更改的文件。图片和文件会经过 Telegram 的服务器。\nMac：可正常使用的 Claude 账户不再显示为未登录，额度也会重新显示。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "ACVX 2.3.2。途中で利用枠がなくなっても、使えるアカウントが戻りしだい自動で続きを実行できます。夜間も可能です。初期状態はオフで、「設定 → ルーティング」でオンにします。\nTelegram：エージェントへの写真とファイルの送信、ボタンでのチャット選択、直近の回答と変更ファイルの確認ができます。写真とファイルは Telegram のサーバーを通ります。\nMac：使えている Claude アカウントが未ログインと表示されなくなり、利用枠も表示されます。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "ACVX 2.3.2. 작업 중 할당량이 떨어져도 ACVX가 기다렸다가 다시 쓸 수 있는 계정이 생기면 스스로 이어서 실행할 수 있습니다. 밤새도 가능합니다. 기본값은 꺼짐이며 설정 → 라우팅에서 켭니다.\nTelegram: 에이전트에게 사진과 파일을 보내고, 버튼으로 채팅을 고르고, 마지막 답변과 변경된 파일을 볼 수 있습니다. 사진과 파일은 Telegram 서버를 거칩니다.\nMac: 정상 작동하는 Claude 계정이 더 이상 로그아웃으로 표시되지 않으며 할당량도 다시 표시됩니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "ACVX 2.3.2. Quota épuisé en cours de route : ACVX peut attendre et reprendre seul dès qu’un compte est de nouveau utilisable, même la nuit. Désactivé par défaut ; à activer dans les réglages, section Routage.\nTelegram : envoyez photos et fichiers à l’agent, choisissez une discussion avec des boutons, revoyez la dernière réponse et les fichiers modifiés. Photos et fichiers passent par les serveurs de Telegram.\nSur Mac : un compte Claude qui fonctionne n’est plus affiché comme déconnecté, et son quota est de retour.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "ACVX 2.3.2. Kontingent mittendrin aufgebraucht: ACVX kann warten und von selbst weitermachen, sobald ein Konto wieder nutzbar ist, auch über Nacht. Standardmäßig aus; einzuschalten in den Einstellungen unter Routing.\nTelegram: Fotos und Dateien an den Agenten senden, Chats mit Knöpfen wählen, die letzte Antwort und geänderte Dateien ansehen. Fotos und Dateien laufen über die Server von Telegram.\nAuf dem Mac: Ein funktionierendes Claude-Konto wird nicht mehr als abgemeldet angezeigt, und sein Kontingent ist wieder zu sehen.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "ACVX 2.3.2. Si se agota la cuota a mitad de camino, ACVX puede esperar y continuar solo cuando una cuenta vuelva a estar disponible, también de noche. Desactivado de forma predeterminada; se activa en los ajustes, en Enrutamiento.\nTelegram: envíe fotos y archivos al agente, elija un chat con botones, vea la última respuesta y los archivos cambiados. Las fotos y los archivos pasan por los servidores de Telegram.\nEn Mac: una cuenta de Claude que funciona ya no aparece como desconectada, y su cuota vuelve a verse.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "ACVX 2.3.2. Se a cota acabar no meio do trabalho, o ACVX pode esperar e continuar sozinho quando uma conta voltar a ficar disponível, inclusive à noite. Desativado por padrão; ative nas configurações, em Roteamento.\nTelegram: envie fotos e arquivos ao agente, escolha um chat com botões, veja a última resposta e os arquivos alterados. Fotos e arquivos passam pelos servidores do Telegram.\nNo Mac: uma conta Claude que funciona não aparece mais como desconectada, e sua cota voltou a ser exibida.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ACVX 2.3.2 เมื่อโควตาหมดกลางคัน ACVX สามารถรอแล้วทำงานต่อเองเมื่อมีบัญชีที่ใช้ได้อีกครั้ง แม้ข้ามคืน ปิดไว้เป็นค่าเริ่มต้น เปิดได้ในการตั้งค่า ส่วนการจัดสรร\nTelegram: ส่งรูปและไฟล์ให้เอเจนต์ เลือกแชตด้วยปุ่ม ดูคำตอบล่าสุดและไฟล์ที่เปลี่ยน รูปและไฟล์จะผ่านเซิร์ฟเวอร์ของ Telegram\nบน Mac: บัญชี Claude ที่ใช้งานได้จะไม่ถูกแสดงว่ายังไม่ได้เข้าสู่ระบบอีก และแสดงโควตาได้แล้ว", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
