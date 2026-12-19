(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Nhóm agent không còn báo đạt khi review chưa có kết luận rõ ràng, và không gộp bản nào khi chưa chọn được. Task phụ thuộc chờ lỗi được sửa rồi mới chạy. Lịch sử chat ổn định hơn trên Windows, macOS và Linux.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "Agent teams no longer report success when a review has no clear verdict, and merge nothing when neither version was chosen. Dependent tasks wait until the failure is fixed. Chat history is more reliable on Windows, macOS and Linux.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "审查没有明确结论时，智能体团队不再报告通过；未选出版本时也不会合并任何内容。依赖任务会等到失败修复后再运行。Windows、macOS 和 Linux 上的聊天记录更加可靠。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "レビューの結論が明確でないとき、エージェントチームは合格と報告しなくなり、どちらの版も選ばれなければ何もマージしません。依存タスクは失敗が修正されるまで待ちます。Windows、macOS、Linux でチャット履歴がより安定しました。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "리뷰 결론이 명확하지 않으면 에이전트 팀이 더 이상 통과로 보고하지 않으며, 버전이 선택되지 않으면 아무것도 병합하지 않습니다. 의존 작업은 실패가 수정될 때까지 기다립니다. Windows, macOS, Linux에서 채팅 기록이 더 안정적입니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "Les équipes d’agents n’annoncent plus de réussite quand la relecture n’a pas de verdict clair, et ne fusionnent rien si aucune version n’a été choisie. Les tâches dépendantes attendent la correction de l’échec. L’historique des discussions est plus fiable sous Windows, macOS et Linux.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "Agententeams melden keinen Erfolg mehr, wenn eine Prüfung kein klares Ergebnis hat, und übernehmen nichts, wenn keine Version gewählt wurde. Abhängige Aufgaben warten, bis der Fehler behoben ist. Der Chatverlauf ist unter Windows, macOS und Linux zuverlässiger.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "Los equipos de agentes ya no informan de éxito si la revisión no tiene un veredicto claro, y no fusionan nada si no se eligió ninguna versión. Las tareas dependientes esperan a que se corrija el fallo. El historial de chats es más fiable en Windows, macOS y Linux.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "As equipes de agentes não informam mais sucesso quando a revisão não tem um veredito claro e não mesclam nada se nenhuma versão foi escolhida. Tarefas dependentes esperam a falha ser corrigida. O histórico de chats está mais confiável no Windows, macOS e Linux.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ทีมเอเจนต์จะไม่รายงานว่าผ่านเมื่อรีวิวไม่มีข้อสรุปที่ชัดเจน และจะไม่รวมอะไรหากยังไม่ได้เลือกเวอร์ชัน งานที่ขึ้นต่อกันจะรอจนกว่าข้อผิดพลาดจะได้รับการแก้ไข ประวัติแชตเสถียรขึ้นบน Windows, macOS และ Linux", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
