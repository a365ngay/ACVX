(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Codex hiện kết quả lệnh đang chạy và những gì đã sửa trong file; tin nhắn gửi giữa lượt không còn cắt ngang. Chat Gemini dùng lại được trình duyệt, và Gemini không còn tự cấp toàn quyền cho mình. Thẻ xin quyền dùng được bằng bàn phím (Alt+A). Khi đổi agent, agent mới nhận đủ yêu cầu gốc và ràng buộc. Các trang ít dùng trong Cài đặt nằm ở mục Nâng cao.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "Codex shows command output as it runs and what it changed in each file, and messages sent mid-turn no longer cut it off. Gemini chats can use the browser again, and Gemini can no longer give itself full access. Permission cards work from the keyboard (Alt+A). An agent that takes over gets the original request and your limits. Rarely used settings are under Advanced.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "Codex 会实时显示命令输出以及每个文件的改动，回合中途发送的消息不再打断它。Gemini 聊天可以重新使用浏览器，并且 Gemini 不能再自行获取完全访问权限。权限卡片可用键盘操作（Alt+A）。接手的智能体会收到原始请求和您设定的限制。不常用的设置已移至“高级”。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "Codex がコマンドの出力を実行中に表示し、各ファイルの変更内容も示します。途中で送ったメッセージで作業が中断されることもなくなりました。Gemini のチャットで再びブラウザーを使えます。Gemini が自分にフルアクセスを与えることはできなくなりました。許可カードはキーボードで操作できます（Alt+A）。引き継ぐエージェントには元の依頼と制約が渡されます。あまり使わない設定は「詳細設定」にまとめました。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "Codex가 명령 출력을 실행 중에 보여 주고 각 파일의 변경 내용도 표시하며, 턴 도중에 보낸 메시지가 더 이상 작업을 끊지 않습니다. Gemini 채팅에서 브라우저를 다시 사용할 수 있고, Gemini가 스스로 전체 권한을 얻을 수 없습니다. 권한 카드는 키보드로 사용할 수 있습니다(Alt+A). 이어받는 에이전트는 원래 요청과 제한 사항을 전달받습니다. 자주 쓰지 않는 설정은 고급에 있습니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "Codex affiche la sortie des commandes en direct et ses modifications dans chaque fichier, et un message envoyé en cours de tour ne l’interrompt plus. Les discussions Gemini peuvent de nouveau utiliser le navigateur, et Gemini ne peut plus s’accorder un accès complet. Les demandes d’autorisation s’utilisent au clavier (Alt+A). L’agent qui prend le relais reçoit la demande d’origine et vos limites. Les réglages peu utilisés sont sous Avancé.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "Codex zeigt die Ausgabe von Befehlen live und seine Änderungen je Datei, und Nachrichten während eines Durchlaufs unterbrechen ihn nicht mehr. Gemini-Chats können den Browser wieder nutzen, und Gemini kann sich keinen Vollzugriff mehr geben. Freigabekarten lassen sich per Tastatur bedienen (Alt+A). Ein übernehmender Agent erhält die ursprüngliche Anfrage und Ihre Vorgaben. Selten genutzte Einstellungen stehen unter Erweitert.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "Codex muestra la salida de los comandos en directo y lo que cambió en cada archivo, y los mensajes enviados a mitad de turno ya no lo interrumpen. Los chats de Gemini vuelven a usar el navegador, y Gemini ya no puede darse acceso total. Las tarjetas de permiso funcionan con el teclado (Alt+A). El agente que toma el relevo recibe la petición original y tus límites. Los ajustes poco usados están en Avanzado.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "O Codex mostra a saída dos comandos ao vivo e o que mudou em cada arquivo, e mensagens enviadas no meio do turno não o interrompem mais. Os chats do Gemini voltam a usar o navegador, e o Gemini não pode mais dar a si mesmo acesso total. Os cartões de permissão funcionam pelo teclado (Alt+A). O agente que assume recebe o pedido original e seus limites. Configurações pouco usadas ficam em Avançado.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "Codex แสดงผลลัพธ์ของคำสั่งขณะทำงานและสิ่งที่แก้ในแต่ละไฟล์ และข้อความที่ส่งระหว่างรอบจะไม่ตัดการทำงานอีก แชต Gemini ใช้เบราว์เซอร์ได้อีกครั้ง และ Gemini ไม่สามารถให้สิทธิ์เต็มแก่ตัวเองได้อีก การ์ดขอสิทธิ์ใช้งานด้วยคีย์บอร์ดได้ (Alt+A) เอเจนต์ที่รับช่วงต่อจะได้รับคำขอเดิมและข้อจำกัดของคุณ การตั้งค่าที่ไม่ค่อยใช้อยู่ในหมวดขั้นสูง", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
