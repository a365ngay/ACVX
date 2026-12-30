(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "ACVX 2.4.0. Quota giờ hiện phần còn lại. Khi chờ lâu, chat nói rõ đang chờ gì và bao lâu; Báo cáo có mục “Bạn thường chờ ở đâu?”. Lượt đầu ở dự án lớn không còn bị cắt vì ghi trạng thái lâu.\nTùy chọn mới, mặc định tắt: “Lưu lịch sử quota trên máy” ở Cài đặt → Tài khoản & model, để xem quota giảm bao nhiêu trong lúc ACVX chạy những lượt nào.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "ACVX 2.4.0. Quota now shows what is left. When a turn waits, the chat says for what and for how long; Reports has “Where do you usually wait?”. The first turn in a large project is no longer cut off because saving its state takes long.\nNew and off by default: keeping quota history on this computer, in Settings → Accounts & models, to see how much quota went down while ACVX ran which turns.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "ACVX 2.4.0。额度现在显示剩余量。等待较久时，聊天会说明在等什么、等了多久；“报告”中新增常见等待位置。大型项目的首轮不再因保存状态耗时较长而被中断。\n新选项，默认关闭：在“设置”的账号部分，可在本机保留额度历史，查看 ACVX 运行各轮期间额度下降了多少。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "ACVX 2.4.0。利用枠は残りを表示するようになりました。待ち時間が長いときは、何をどれだけ待っているかをチャットに表示します。レポートでは、よく待つ場所を確認できます。大きなプロジェクトの最初のターンが、状態の保存に時間がかかるために中断されることはなくなりました。\n新しい設定（初期状態はオフ）：設定のアカウント欄で利用枠の履歴をこのコンピューターに保存し、ACVX の実行中にどれだけ減ったかを確認できます。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "ACVX 2.4.0. 이제 할당량은 남은 양을 표시합니다. 오래 기다릴 때는 무엇을 얼마나 기다리는지 채팅에 표시되며, 보고서에서 주로 어디서 기다리는지 볼 수 있습니다. 큰 프로젝트의 첫 턴이 상태 저장에 오래 걸린다는 이유로 중단되지 않습니다.\n새 옵션(기본값 꺼짐): 설정의 계정 부분에서 할당량 기록을 이 컴퓨터에 보관하면 ACVX가 턴을 실행하는 동안 얼마나 줄었는지 볼 수 있습니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "ACVX 2.4.0. Le quota affiche désormais ce qu’il reste. Quand un tour attend, la discussion dit quoi et depuis combien de temps ; les rapports montrent où vous attendez le plus souvent. Le premier tour d’un grand projet n’est plus interrompu parce que l’enregistrement de son état est long.\nNouveau, désactivé par défaut : conserver l’historique du quota sur cet ordinateur, dans les réglages des comptes, pour voir de combien il a baissé pendant les tours d’ACVX.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "ACVX 2.4.0. Das Kontingent zeigt jetzt, was übrig ist. Wenn eine Runde wartet, sagt der Chat, worauf und wie lange; die Berichte zeigen, wo Sie meist warten. Die erste Runde in einem großen Projekt wird nicht mehr abgebrochen, weil das Speichern des Stands lange dauert.\nNeu und standardmäßig aus: der Kontingentverlauf auf diesem Computer, in den Kontoeinstellungen. Er zeigt, wie stark das Kontingent während der Runden von ACVX gesunken ist.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "ACVX 2.4.0. La cuota muestra ahora lo que queda. Cuando un turno espera, el chat dice a qué y cuánto tiempo; los informes muestran dónde suele esperar. El primer turno de un proyecto grande ya no se corta porque guardar su estado tarde mucho.\nNuevo y desactivado de forma predeterminada: guardar el historial de cuota en este equipo, en los ajustes de cuentas, para ver cuánto bajó mientras ACVX ejecutaba los turnos.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "ACVX 2.4.0. A cota agora mostra o que resta. Quando um turno espera, o chat diz pelo quê e há quanto tempo; os relatórios mostram onde você costuma esperar. O primeiro turno de um projeto grande não é mais interrompido porque salvar o estado demora.\nNovo e desativado por padrão: manter o histórico da cota neste computador, nas configurações de contas, para ver quanto ela caiu enquanto o ACVX executava os turnos.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ACVX 2.4.0 โควตาแสดงส่วนที่เหลือแล้ว เมื่อต้องรอนาน แชตจะบอกว่ากำลังรออะไรและรอมานานเท่าใด และรายงานจะแสดงว่าคุณมักรอที่ขั้นตอนใด รอบแรกในโปรเจกต์ขนาดใหญ่จะไม่ถูกตัดเพราะการบันทึกสถานะใช้เวลานานอีกต่อไป\nตัวเลือกใหม่ ปิดไว้เป็นค่าเริ่มต้น: เก็บประวัติโควตาไว้ในคอมพิวเตอร์นี้ ในการตั้งค่าส่วนบัญชี เพื่อดูว่าโควตาลดลงเท่าใดระหว่างที่ ACVX ทำงานแต่ละรอบ", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
