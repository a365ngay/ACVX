(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "ACVX 2.3.5. Thẻ tài khoản, danh sách chọn agent và dòng lệnh giờ hiện quota còn lại thay cho quota đã dùng: “còn 60%” là còn dùng được 60%. Ngưỡng tự chuyển tài khoản của bạn giữ nguyên.\nSửa lỗi: ở dự án lớn mở lần đầu, lượt đầu tiên không còn bị giữ lại vì ghi trạng thái để hoàn tác quá 2 phút. Chat ghi rõ đang chờ gì và bạn có thể bấm Dừng.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "ACVX 2.3.5. Account cards, the agent menu and the command line now show how much quota is left instead of how much is used: “60% left” means 60% can still be used. Your threshold for switching accounts stays the same.\nFixed: in a large project opened for the first time, the first turn is no longer held back because saving a state to undo to took over 2 minutes. The chat says what it waits for, and you can press Stop.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "ACVX 2.3.5。账号卡片、代理菜单和命令行现在显示剩余额度，而不是已用额度：“剩余 60%”表示还可以使用 60%。自动切换账号的阈值保持不变。\n修复：首次打开大型项目时，第一轮对话不再因保存可撤销状态超过 2 分钟而被搁置。聊天会说明正在等待什么，您也可以点击停止。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "ACVX 2.3.5。アカウントカード、エージェントの一覧、コマンドラインに、使用済みではなく残りの利用枠を表示します。「残り 60%」はあと 60% 使えるという意味です。アカウントを切り替えるしきい値は変わりません。\n修正：大きなプロジェクトを初めて開いたとき、元に戻すための状態の保存に 2 分以上かかっても最初のターンが保留されなくなりました。何を待っているかをチャットに表示し、停止もできます。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "ACVX 2.3.5. 계정 카드, 에이전트 메뉴, 명령줄에 사용한 할당량 대신 남은 할당량이 표시됩니다. “60% 남음”은 아직 60%를 쓸 수 있다는 뜻입니다. 계정 전환 기준은 그대로입니다.\n수정: 큰 프로젝트를 처음 열었을 때 되돌릴 상태를 저장하는 데 2분이 넘게 걸려도 첫 턴이 보류되지 않습니다. 채팅에 무엇을 기다리는지 표시되며 중지할 수 있습니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "ACVX 2.3.5. Les cartes de compte, le menu des agents et la ligne de commande affichent désormais le quota restant et non plus le quota utilisé : « 60 % restants » signifie que 60 % sont encore utilisables. Votre seuil de changement de compte ne change pas.\nCorrigé : dans un grand projet ouvert pour la première fois, le premier échange n’est plus retenu parce que l’enregistrement de l’état à restaurer dépasse 2 minutes. La discussion indique ce qu’elle attend et vous pouvez l’arrêter.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "ACVX 2.3.5. Kontokarten, Agentenmenü und Kommandozeile zeigen jetzt das verbleibende statt des verbrauchten Kontingents: „noch 60 %“ heißt, 60 % sind noch nutzbar. Ihre Schwelle für den Kontowechsel bleibt gleich.\nBehoben: In einem großen, zum ersten Mal geöffneten Projekt wird die erste Anfrage nicht mehr zurückgehalten, weil das Speichern des Stands zum Rückgängigmachen länger als 2 Minuten dauert. Der Chat zeigt, worauf er wartet, und lässt sich stoppen.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "ACVX 2.3.5. Las tarjetas de cuenta, el menú de agentes y la línea de comandos muestran ahora la cuota que queda, no la usada: «queda 60 %» significa que aún puede usar el 60 %. Su umbral para cambiar de cuenta no cambia.\nCorregido: en un proyecto grande abierto por primera vez, el primer turno ya no queda retenido porque guardar el estado al que volver tarde más de 2 minutos. El chat indica qué espera y puede detenerlo.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "ACVX 2.3.5. Os cartões de conta, o menu de agentes e a linha de comando agora mostram a cota restante, e não a usada: “restam 60%” significa que ainda é possível usar 60%. Seu limite para trocar de conta continua o mesmo.\nCorrigido: em um projeto grande aberto pela primeira vez, o primeiro turno não fica mais retido porque salvar o estado para desfazer levou mais de 2 minutos. A conversa informa o que está aguardando e você pode parar.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ACVX 2.3.5 การ์ดบัญชี เมนูเอเจนต์ และบรรทัดคำสั่งแสดงโควตาที่เหลือแทนโควตาที่ใช้ไป: “เหลือ 60%” หมายถึงยังใช้ได้อีก 60% เกณฑ์การสลับบัญชีของคุณยังเหมือนเดิม\nแก้ไข: เมื่อเปิดโปรเจกต์ขนาดใหญ่ครั้งแรก รอบแรกจะไม่ถูกพักไว้เพราะการบันทึกสถานะสำหรับย้อนกลับใช้เวลาเกิน 2 นาทีอีกต่อไป แชตจะบอกว่ากำลังรออะไร และคุณกดหยุดได้", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
