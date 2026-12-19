(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Lượt dài không còn làm mất yêu cầu đang chờ bạn duyệt. Khi mất kết nối giữa chừng, khung chat tự nối lại và hiện tiếp từ chỗ dừng. Trên macOS và Linux, nút Dừng giờ dừng cả các lệnh mà agent đã chạy. Chat Claude có gắn trình duyệt bắt đầu tin nhắn tiếp theo nhanh hơn.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "Long turns no longer lose a request waiting for your approval. If the connection drops, the chat reconnects and continues where it left off. On macOS and Linux, Stop now also ends the commands an agent started. Claude chats with a browser start on your next message sooner.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "长时间运行的回合不再丢失等待您批准的请求。连接中断时，聊天会自动重新连接，并从中断处继续显示。在 macOS 和 Linux 上，“停止”现在也会结束智能体启动的命令。使用浏览器的 Claude 聊天能更快开始处理您的下一条消息。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "長いターンでも、承認待ちのリクエストが失われなくなりました。接続が切れてもチャットは自動で再接続し、途切れたところから続きを表示します。macOS と Linux では、停止するとエージェントが開始したコマンドも終了します。ブラウザーを使う Claude のチャットは、次のメッセージへの対応をより早く始めます。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "긴 턴에서도 승인을 기다리는 요청이 더 이상 사라지지 않습니다. 연결이 끊기면 채팅이 자동으로 다시 연결되어 멈춘 곳부터 이어서 표시됩니다. macOS와 Linux에서는 중지하면 에이전트가 시작한 명령도 함께 종료됩니다. 브라우저를 사용하는 Claude 채팅은 다음 메시지를 더 빨리 시작합니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "Les tours longs ne perdent plus une demande en attente de votre approbation. Si la connexion est coupée, la discussion se reconnecte et reprend là où elle s’était arrêtée. Sous macOS et Linux, Arrêter met aussi fin aux commandes lancées par un agent. Les discussions Claude avec un navigateur traitent plus vite votre message suivant.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "Lange Durchläufe verlieren keine Anfrage mehr, die auf Ihre Freigabe wartet. Bricht die Verbindung ab, verbindet sich der Chat neu und macht dort weiter, wo er aufgehört hat. Unter macOS und Linux beendet Stopp nun auch die Befehle, die ein Agent gestartet hat. Claude-Chats mit Browser beginnen schneller mit Ihrer nächsten Nachricht.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "Los turnos largos ya no pierden una solicitud que espera tu aprobación. Si se corta la conexión, el chat se vuelve a conectar y continúa donde se quedó. En macOS y Linux, Detener ahora también termina los comandos que inició un agente. Los chats de Claude con navegador empiezan antes con tu siguiente mensaje.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "Turnos longos não perdem mais uma solicitação que aguarda sua aprovação. Se a conexão cair, o chat se reconecta e continua de onde parou. No macOS e no Linux, Parar agora também encerra os comandos iniciados por um agente. Os chats do Claude com navegador começam mais rápido a sua próxima mensagem.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "รอบการทำงานที่ยาวจะไม่ทำให้คำขอที่รอคุณอนุมัติหายไปอีก หากการเชื่อมต่อหลุด แชตจะเชื่อมต่อใหม่และแสดงต่อจากจุดที่ค้างไว้ บน macOS และ Linux ปุ่มหยุดจะหยุดคำสั่งที่เอเจนต์เริ่มไว้ด้วย แชต Claude ที่ใช้เบราว์เซอร์จะเริ่มทำข้อความถัดไปได้เร็วขึ้น", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
