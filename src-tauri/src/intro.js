(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "ACVX 2.1.4, bản sửa lỗi quan trọng; nên cập nhật. Sau khi ACVX bị ngắt giữa chừng, tin đang chờ được ghi vào chat đúng một lần và đúng thứ tự.\nGói chuyển sang máy khác có đủ mọi tin; nếu chưa đủ, ACVX báo lý do và không tạo gói. Chat khôi phục từ thùng rác mở đúng thư mục dự án; khi không chắc, ACVX hỏi bạn.\nGỡ “Điều khiển desktop” thì agent đang chạy dừng trước thao tác kế tiếp.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "ACVX 2.1.4, an important release of fixes; please update. After ACVX was cut off, messages that were waiting go into the chat once and in the right order.\nA package for another computer has every message; if it cannot, ACVX tells you why and makes none. A chat restored from the trash opens in its project’s right folder; when ACVX is not sure, it asks you.\nWhen you remove “Desktop control”, a running agent is stopped before its next action.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "ACVX 2.1.4，重要的修复版本，建议更新。ACVX 被意外中断后，等待写入的消息会按正确顺序写入聊天，且只写入一次。\n转移到其他电脑的数据包包含所有消息；如果无法做到，ACVX 会说明原因，并且不生成数据包。从回收站恢复的聊天会在项目的正确文件夹中打开；无法确定时，ACVX 会询问你。\n移除“桌面控制”后，正在运行的代理会在下一个操作之前停止。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "ACVX 2.1.4 は重要な修正版です。更新をおすすめします。ACVX が途中で終了しても、書き込み待ちのメッセージは正しい順序で一度だけチャットに書き込まれます。\n別のパソコンへ移すパッケージには、すべてのメッセージが入ります。入れられない場合は理由を表示し、パッケージを作りません。ごみ箱から復元したチャットは、プロジェクトの正しいフォルダーで開きます。はっきりしない場合は ACVX が確認します。\n「デスクトップ操作」を削除すると、実行中のエージェントは次の操作の前に止まります。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "ACVX 2.1.4는 중요한 수정 버전이므로 업데이트를 권장합니다. ACVX가 도중에 중단되어도 기록을 기다리던 메시지가 올바른 순서로 한 번만 채팅에 기록됩니다.\n다른 컴퓨터로 옮기는 패키지에는 모든 메시지가 들어갑니다. 그럴 수 없으면 ACVX가 이유를 알리고 패키지를 만들지 않습니다. 휴지통에서 복원한 채팅은 프로젝트의 올바른 폴더에서 열리며, 확실하지 않으면 ACVX가 묻습니다.\n“데스크톱 제어”를 제거하면 실행 중인 에이전트가 다음 동작 전에 멈춥니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "ACVX 2.1.4, une version de corrections importante ; la mise à jour est conseillée. Après une interruption d’ACVX, les messages en attente sont écrits dans la discussion une seule fois et dans le bon ordre.\nUn paquet destiné à un autre ordinateur contient tous les messages ; si ce n’est pas possible, ACVX en donne la raison et ne le crée pas. Une discussion restaurée depuis la corbeille s’ouvre dans le bon dossier du projet ; en cas de doute, ACVX vous le demande.\nSi vous retirez le « Contrôle du bureau », un agent en cours est arrêté avant sa prochaine action.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "ACVX 2.1.4 ist eine wichtige Fehlerbehebung; bitte aktualisieren. Nach einem Abbruch von ACVX kommen wartende Nachrichten genau einmal und in der richtigen Reihenfolge in den Chat.\nEin Paket für einen anderen Computer enthält alle Nachrichten; ist das nicht möglich, nennt ACVX den Grund und erstellt keines. Ein aus dem Papierkorb wiederhergestellter Chat öffnet sich im richtigen Projektordner; ist ACVX nicht sicher, fragt es Sie.\nWenn Sie die „Desktop-Steuerung“ entfernen, wird ein laufender Agent vor seiner nächsten Aktion angehalten.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "ACVX 2.1.4, una versión de correcciones importante; se recomienda actualizar. Tras una interrupción de ACVX, los mensajes en espera se escriben en el chat una sola vez y en el orden correcto.\nUn paquete para otro ordenador contiene todos los mensajes; si no es posible, ACVX indica el motivo y no lo crea. Un chat restaurado desde la papelera se abre en la carpeta correcta del proyecto; si ACVX no está seguro, le pregunta.\nSi quita el «Control del escritorio», un agente en marcha se detiene antes de su próxima acción.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "ACVX 2.1.4, uma versão de correções importante; recomendamos atualizar. Depois de uma interrupção do ACVX, as mensagens em espera são gravadas no chat uma única vez e na ordem certa.\nUm pacote para outro computador contém todas as mensagens; se não for possível, o ACVX informa o motivo e não o cria. Um chat restaurado da lixeira abre na pasta correta do projeto; quando o ACVX não tem certeza, ele pergunta a você.\nAo remover o “Controle da área de trabalho”, um agente em execução é parado antes da próxima ação.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ACVX 2.1.4 เป็นรุ่นแก้ไขข้อผิดพลาดที่สำคัญ แนะนำให้อัปเดต หลังจาก ACVX ถูกปิดกลางคัน ข้อความที่รอเขียนจะถูกเขียนลงแชตเพียงครั้งเดียวและตามลำดับที่ถูกต้อง\nแพ็กเกจสำหรับย้ายไปคอมพิวเตอร์เครื่องอื่นมีข้อความครบทุกข้อความ หากทำไม่ได้ ACVX จะบอกเหตุผลและไม่สร้างแพ็กเกจ แชตที่กู้คืนจากถังขยะจะเปิดในโฟลเดอร์โปรเจกต์ที่ถูกต้อง หากไม่แน่ใจ ACVX จะถามคุณ\nเมื่อนำ “การควบคุมเดสก์ท็อป” ออก เอเจนต์ที่กำลังทำงานจะหยุดก่อนการกระทำถัดไป", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
