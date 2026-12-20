(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Khung chat gọn hơn: các bước liền nhau gộp thành một dòng, bấm để xem chi tiết, và không còn hai thanh cuộn. Cột “Chat này” liệt kê lệnh và agent con đang chạy của mọi agent. Với Claude và Codex, bạn dừng được riêng từng tác vụ mà lượt vẫn chạy tiếp.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "The chat is calmer: steps in a row fold into one line you can open, and the second scrollbar is gone. The “This chat” panel lists the commands and subagents every agent is running. With Claude and Codex you can stop one task while the turn goes on.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "聊天界面更简洁：连续的步骤合并为一行，点击即可展开，也不再出现两条滚动条。“当前对话”侧栏会列出所有智能体正在运行的命令和子智能体。使用 Claude 和 Codex 时，您可以单独停止某个任务，而本轮继续进行。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "チャットが見やすくなりました。連続するステップは1行にまとまり、開いて詳細を確認できます。スクロールバーが二重に出る問題も解消しました。「このチャット」パネルには、各エージェントが実行中のコマンドとサブエージェントが表示されます。Claude と Codex では、ターンを続けたままタスクを一つだけ停止できます。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "채팅이 더 깔끔해졌습니다. 이어지는 단계는 한 줄로 접히고 눌러서 펼칠 수 있으며, 스크롤바가 두 개 나타나던 문제가 사라졌습니다. 이 채팅 패널에 모든 에이전트가 실행 중인 명령과 하위 에이전트가 표시됩니다. Claude와 Codex에서는 턴을 계속하면서 작업 하나만 중지할 수 있습니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "La discussion est plus claire : les étapes successives tiennent sur une ligne à déplier, et la seconde barre de défilement a disparu. Le panneau du chat liste les commandes et sous-agents en cours de chaque agent. Avec Claude et Codex, vous pouvez arrêter une seule tâche pendant que le tour continue.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "Der Chat ist ruhiger: Aufeinanderfolgende Schritte stehen in einer Zeile, die sich aufklappen lässt, und der zweite Scrollbalken ist weg. Die Seitenleiste des Chats zeigt laufende Befehle und Unteragenten aller Agenten. Bei Claude und Codex können Sie eine einzelne Aufgabe stoppen, während der Durchlauf weiterläuft.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "El chat es más claro: los pasos seguidos se agrupan en una línea que puedes abrir, y ya no aparece la segunda barra de desplazamiento. El panel del chat muestra los comandos y subagentes en ejecución de todos los agentes. Con Claude y Codex puedes detener una sola tarea mientras el turno continúa.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "O chat ficou mais limpo: passos seguidos viram uma linha que você pode abrir, e a segunda barra de rolagem sumiu. O painel do chat lista os comandos e subagentes em execução de todos os agentes. Com Claude e Codex, você pode parar uma única tarefa enquanto o turno continua.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "แชตดูสะอาดขึ้น ขั้นตอนที่ต่อเนื่องกันรวมเป็นบรรทัดเดียวที่กดเปิดดูได้ และไม่มีแถบเลื่อนซ้อนกันสองอันแล้ว แผงของแชตแสดงคำสั่งและเอเจนต์ย่อยที่กำลังทำงานของทุกเอเจนต์ สำหรับ Claude และ Codex คุณหยุดงานทีละรายการได้โดยที่รอบยังทำงานต่อ", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
