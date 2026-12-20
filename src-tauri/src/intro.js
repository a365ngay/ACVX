(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Dừng giờ từ chối ngay mọi thẻ xin phép đang chờ. Tin chưa rõ đã tới agent hay chưa sẽ hỏi bạn thay vì tự gửi lại. Khi đổi tài khoản hoặc agent, giới hạn bạn đã đặt vẫn được giữ và chat cho biết ngữ cảnh nào đã đi theo. Nhóm agent có giới hạn số lượt gọi và chi phí. Có báo cáo chẩn đoán không chứa key hay nội dung chat.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "Stop now refuses every waiting permission request at once. A message that may not have reached the agent asks you instead of being sent again. When the account or agent changes, the limits you set stay, and the chat says what context went along. Agent teams have limits on calls and cost. A diagnostics report leaves out keys and chat text.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "点击“停止”后，所有等待中的权限请求会立即被拒绝。无法确认是否已送达智能体的消息会先询问您，而不会自动重发。切换账号或智能体时，您设定的限制会保留，聊天中也会显示带过去了哪些上下文。智能体团队可限制调用次数和费用。诊断报告不包含密钥和聊天内容。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "「停止」を押すと、待機中の許可リクエストはすべてすぐに拒否されます。エージェントに届いたか不明なメッセージは、自動で再送せずに確認します。アカウントやエージェントが変わっても設定した制限は保たれ、引き継がれた文脈がチャットに表示されます。エージェントチームでは呼び出し回数と費用に上限を設定できます。診断レポートにキーや会話の内容は含まれません。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "중지를 누르면 대기 중인 모든 권한 요청이 즉시 거부됩니다. 에이전트에 전달되었는지 불확실한 메시지는 자동으로 다시 보내지 않고 먼저 묻습니다. 계정이나 에이전트가 바뀌어도 설정한 제한이 유지되고, 함께 전달된 맥락이 채팅에 표시됩니다. 에이전트 팀의 호출 횟수와 비용을 제한할 수 있습니다. 진단 보고서에는 키와 채팅 내용이 포함되지 않습니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "Arrêter refuse désormais aussitôt toutes les demandes d’autorisation en attente. Un message dont la réception par l’agent est incertaine vous est soumis au lieu d’être renvoyé. Quand le compte ou l’agent change, vos limites sont conservées et le chat indique le contexte transmis. Les équipes d’agents ont des limites d’appels et de coût. Le rapport de diagnostic exclut les clés et le texte des chats.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "Stopp lehnt jetzt sofort alle wartenden Berechtigungsanfragen ab. Ist unklar, ob eine Nachricht beim Agenten ankam, werden Sie gefragt, statt dass sie erneut gesendet wird. Beim Wechsel von Konto oder Agent bleiben Ihre Vorgaben erhalten, und der Chat zeigt, welcher Kontext mitging. Agententeams haben Grenzen für Aufrufe und Kosten. Der Diagnosebericht enthält weder Schlüssel noch Chattexte.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "Detener rechaza ahora al instante todas las solicitudes de permiso pendientes. Si no está claro que un mensaje llegó al agente, se le pregunta en lugar de reenviarlo. Al cambiar de cuenta o agente se conservan los límites que fijó y el chat indica qué contexto se transfirió. Los equipos de agentes tienen límites de llamadas y coste. El informe de diagnóstico no incluye claves ni texto de los chats.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "Parar agora recusa imediatamente todos os pedidos de permissão pendentes. Se não for certo que uma mensagem chegou ao agente, o app pergunta em vez de reenviá-la. Ao trocar de conta ou agente, os limites que você definiu são mantidos e o chat mostra qual contexto foi junto. Equipes de agentes têm limites de chamadas e custo. O relatório de diagnóstico não inclui chaves nem texto dos chats.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "เมื่อกดหยุด คำขออนุญาตที่รออยู่ทั้งหมดจะถูกปฏิเสธทันที ข้อความที่ไม่แน่ใจว่าส่งถึงเอเจนต์แล้วหรือไม่จะถามคุณก่อนแทนที่จะส่งซ้ำเอง เมื่อเปลี่ยนบัญชีหรือเอเจนต์ ข้อจำกัดที่คุณตั้งไว้ยังคงอยู่ และแชตจะแสดงว่าส่งบริบทใดไปด้วย ทีมเอเจนต์กำหนดขีดจำกัดจำนวนการเรียกและค่าใช้จ่ายได้ รายงานวินิจฉัยไม่มีคีย์หรือข้อความแชต", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
