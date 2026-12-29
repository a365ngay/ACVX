(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "ACVX 2.3.4. Sửa lỗi an toàn: lỗi của một việc chạy nền không còn làm đóng ACVX; agent chưa chạy khi chưa lưu được bản để hoàn tác; quota cũ được ghi rõ là cũ.\nTelegram: bot giờ chỉ nói chat số mấy và trạng thái. Muốn nhận cả tên chat và câu trả lời như trước, bật “Gửi cả nội dung” ở Cài đặt → Nâng cao → Telegram.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "ACVX 2.3.4. Safety fixes: a fault in one background job no longer closes ACVX; an agent does not start until there is a saved state to undo to; old quota numbers say that they are old.\nTelegram: the bot now tells only the chat’s number and its state. To get chat names and answers as before, turn on sending the full content in Settings → Advanced → Telegram.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "ACVX 2.3.4。安全修复：某个后台任务出错不再导致 ACVX 关闭；在保存好可撤销的状态之前，代理不会开始运行；过时的额度会注明已过时。\nTelegram：机器人现在只告知聊天编号和状态。如需像以前一样接收聊天名称和回答，请在“设置 → 高级 → Telegram”中开启发送完整内容。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "ACVX 2.3.4。安全性の修正：バックグラウンド処理の一つで起きたエラーで ACVX が終了しなくなりました。元に戻すための状態を保存できるまでエージェントは開始しません。古い利用枠の数値には古いことを表示します。\nTelegram：ボットはチャットの番号と状態だけを伝えます。以前のようにチャット名と回答も受け取るには、「設定 → 詳細 → Telegram」で全文の送信をオンにします。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "ACVX 2.3.4. 안전 관련 수정: 백그라운드 작업 하나의 오류로 ACVX가 닫히지 않습니다. 되돌릴 상태가 저장되기 전에는 에이전트가 시작되지 않습니다. 오래된 할당량 수치는 오래되었다고 표시됩니다.\nTelegram: 이제 봇은 채팅 번호와 상태만 알려 줍니다. 이전처럼 채팅 이름과 답변도 받으려면 설정 → 고급 → Telegram에서 전체 내용 보내기를 켜세요.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "ACVX 2.3.4. Corrections de sûreté : une erreur dans une tâche de fond ne ferme plus ACVX ; un agent ne démarre pas tant qu’un état à restaurer n’est pas enregistré ; les anciens chiffres de quota sont signalés comme anciens.\nTelegram : le bot n’indique plus que le numéro de la discussion et son état. Pour recevoir à nouveau noms et réponses, activez l’envoi du contenu complet dans les réglages avancés, section Telegram.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "ACVX 2.3.4. Sicherheitskorrekturen: Ein Fehler in einer Hintergrundaufgabe beendet ACVX nicht mehr; ein Agent startet erst, wenn ein Stand zum Rückgängigmachen gespeichert ist; veraltete Kontingentzahlen sind als veraltet gekennzeichnet.\nTelegram: Der Bot nennt nur noch die Nummer des Chats und seinen Zustand. Für Chatnamen und Antworten wie bisher das Senden des vollen Inhalts in den erweiterten Einstellungen unter Telegram einschalten.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "ACVX 2.3.4. Correcciones de seguridad: un error en una tarea en segundo plano ya no cierra ACVX; un agente no empieza hasta que haya un estado guardado al que volver; las cifras de cuota antiguas se marcan como antiguas.\nTelegram: el bot ahora solo indica el número del chat y su estado. Para recibir nombres y respuestas como antes, active el envío del contenido completo en los ajustes avanzados, en Telegram.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "ACVX 2.3.4. Correções de segurança: um erro em uma tarefa em segundo plano não fecha mais o ACVX; um agente só começa depois que há um estado salvo para desfazer; números antigos de cota são marcados como antigos.\nTelegram: o bot agora informa apenas o número da conversa e o estado. Para receber nomes e respostas como antes, ative o envio do conteúdo completo nas configurações avançadas, em Telegram.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ACVX 2.3.4 แก้ไขด้านความปลอดภัย: ข้อผิดพลาดของงานเบื้องหลังงานหนึ่งจะไม่ทำให้ ACVX ปิดอีกต่อไป เอเจนต์จะยังไม่เริ่มจนกว่าจะบันทึกสถานะสำหรับย้อนกลับได้ และตัวเลขโควตาเก่าจะระบุว่าเก่า\nTelegram: บอตจะบอกเพียงหมายเลขแชตและสถานะ หากต้องการรับชื่อแชตและคำตอบเหมือนเดิม ให้เปิดการส่งเนื้อหาทั้งหมดในการตั้งค่าขั้นสูง ส่วน Telegram", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
