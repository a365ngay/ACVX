(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "ACVX 2.3.1. Câu hỏi của agent nay tới Telegram kèm nút: bấm để chọn, hoặc dùng Trả lời (Reply) để trả lời theo ý bạn.\nViệc này chỉ có khi bạn đã cho phép giao việc qua Telegram; khi đó nội dung câu hỏi đi qua máy chủ Telegram, kể cả câu hỏi từ việc giao trên máy tính. Duyệt từng bước vẫn làm trên máy tính hoặc trang điện thoại.\nTrên Linux: bản AppImage nay chạy được trên Ubuntu 22.04 và Debian 12.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "ACVX 2.3.1. The agent’s questions now reach Telegram with buttons: tap to choose, or use Reply to answer in your own words.\nThis applies only if you allowed giving work through Telegram; the questions then pass through Telegram’s servers, including those from work given on the computer. Steps are still approved on the computer or the phone page.\nOn Linux: the AppImage now runs on Ubuntu 22.04 and Debian 12.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "ACVX 2.3.1。代理的问题现在会附带按钮发送到 Telegram：点按即可选择，或使用“回复”写下自己的回答。\n仅在您已允许通过 Telegram 派任务时生效；此时问题内容会经过 Telegram 的服务器，包括在电脑上派发的任务所产生的问题。逐步批准仍在电脑或手机页面上进行。\nLinux：AppImage 现在可在 Ubuntu 22.04 和 Debian 12 上运行。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "ACVX 2.3.1。エージェントの質問がボタン付きで Telegram に届くようになりました。タップして選ぶか、「返信」で自由に答えられます。\nTelegram からの作業指示を許可している場合のみ有効です。その場合、パソコンから任せた作業も含め、質問の内容は Telegram のサーバーを通ります。手順の承認は引き続きパソコンかスマートフォンのページで行います。\nLinux：AppImage が Ubuntu 22.04 と Debian 12 で動くようになりました。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "ACVX 2.3.1. 에이전트의 질문이 이제 버튼과 함께 Telegram으로 옵니다. 눌러서 선택하거나 답장으로 직접 답하세요.\nTelegram으로 작업을 맡기도록 허용한 경우에만 적용됩니다. 이때 컴퓨터에서 맡긴 작업을 포함해 질문 내용이 Telegram 서버를 거칩니다. 단계 승인은 여전히 컴퓨터나 휴대폰 페이지에서 합니다.\nLinux: AppImage가 이제 Ubuntu 22.04와 Debian 12에서 실행됩니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "ACVX 2.3.1. Les questions de l’agent arrivent désormais sur Telegram avec des boutons : touchez pour choisir, ou utilisez Répondre pour écrire votre propre réponse.\nUniquement si vous avez autorisé à confier du travail par Telegram ; les questions passent alors par les serveurs de Telegram, y compris celles du travail confié sur l’ordinateur. Les étapes s’approuvent toujours sur l’ordinateur ou la page du téléphone.\nSous Linux : l’AppImage fonctionne désormais sur Ubuntu 22.04 et Debian 12.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "ACVX 2.3.1. Fragen des Agenten kommen nun mit Knöpfen in Telegram an: antippen zum Auswählen oder mit „Antworten“ selbst formulieren.\nNur wenn Sie das Erteilen von Arbeit über Telegram erlaubt haben; die Fragen laufen dann über die Server von Telegram, auch die aus Arbeit vom Computer. Schritte werden weiterhin am Computer oder auf der Telefonseite freigegeben.\nUnter Linux: Das AppImage läuft nun auf Ubuntu 22.04 und Debian 12.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "ACVX 2.3.1. Las preguntas del agente llegan ahora a Telegram con botones: toque para elegir o use Responder para contestar con sus palabras.\nSolo si permitió encargar trabajo por Telegram; en ese caso las preguntas pasan por los servidores de Telegram, incluidas las del trabajo encargado en el ordenador. Los pasos se siguen aprobando en el ordenador o en la página del teléfono.\nEn Linux: la AppImage ya funciona en Ubuntu 22.04 y Debian 12.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "ACVX 2.3.1. As perguntas do agente agora chegam ao Telegram com botões: toque para escolher ou use Responder para escrever sua resposta.\nSó se você permitiu passar trabalho pelo Telegram; nesse caso as perguntas passam pelos servidores do Telegram, inclusive as de trabalhos passados no computador. As etapas continuam sendo aprovadas no computador ou na página do telefone.\nNo Linux: a AppImage agora funciona no Ubuntu 22.04 e no Debian 12.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ACVX 2.3.1 คำถามของเอเจนต์จะมาถึง Telegram พร้อมปุ่ม แตะเพื่อเลือก หรือใช้การตอบกลับ (Reply) เพื่อตอบด้วยคำของคุณเอง\nใช้ได้เฉพาะเมื่อคุณอนุญาตให้สั่งงานผ่าน Telegram ซึ่งคำถามจะผ่านเซิร์ฟเวอร์ของ Telegram รวมถึงคำถามจากงานที่สั่งบนคอมพิวเตอร์ การอนุมัติแต่ละขั้นตอนยังทำบนคอมพิวเตอร์หรือหน้าโทรศัพท์\nบน Linux: AppImage ใช้งานได้บน Ubuntu 22.04 และ Debian 12 แล้ว", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
