(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Khi nhóm agent giữ lại bản sao của dự án, bạn xem được thay đổi trong đó và xoá từng bản tại Cài đặt → Nâng cao → Nhóm agent. ACVX không tự xoá bản nào. Báo cáo cho biết bao nhiêu lượt nhóm agent đạt, còn điểm cần sửa hoặc chưa kiểm chứng.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "When an agent team keeps a copy of your project, you can see its changes and delete it under Settings → Advanced → Agent team. ACVX never deletes one by itself. Reports show how many team runs passed, still need fixes or stayed unverified.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "当智能体团队保留项目副本时，您可以在“设置 → 高级 → 智能体团队”中查看其中的更改并逐个删除。ACVX 不会自动删除任何副本。报告会显示团队运行中有多少通过、仍需修改或未验证。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "エージェントチームがプロジェクトのコピーを残したとき、「設定 → 詳細設定 → エージェントチーム」で変更内容を確認し、一つずつ削除できます。ACVX が自動で削除することはありません。レポートには、チームの実行のうち合格、要修正、未検証の回数が表示されます。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "에이전트 팀이 프로젝트 사본을 남기면 설정 → 고급 → 에이전트 팀에서 변경 내용을 확인하고 하나씩 삭제할 수 있습니다. ACVX가 자동으로 삭제하지 않습니다. 보고서에서 팀 실행 중 통과, 수정 필요, 검증되지 않은 횟수를 볼 수 있습니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "Quand une équipe d’agents garde une copie de votre projet, vous pouvez voir ses modifications et la supprimer dans Paramètres → Avancé → Équipe d’agents. ACVX n’en supprime jamais de lui-même. Les rapports indiquent combien d’exécutions d’équipe ont réussi, demandent encore des corrections ou restent non vérifiées.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "Behält ein Agententeam eine Kopie Ihres Projekts, können Sie deren Änderungen unter Einstellungen → Erweitert → Agententeam ansehen und sie löschen. ACVX löscht keine von selbst. Berichte zeigen, wie viele Teamläufe bestanden haben, noch Korrekturen brauchen oder nicht geprüft sind.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "Cuando un equipo de agentes conserva una copia de tu proyecto, puedes ver sus cambios y eliminarla en Ajustes → Avanzado → Equipo de agentes. ACVX nunca elimina ninguna por sí solo. Los informes muestran cuántas ejecuciones de equipo se aprobaron, aún necesitan correcciones o quedaron sin verificar.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "Quando uma equipe de agentes mantém uma cópia do seu projeto, você pode ver as alterações e excluí-la em Configurações → Avançado → Equipe de agentes. O ACVX nunca exclui nenhuma sozinho. Os relatórios mostram quantas execuções de equipe foram aprovadas, ainda precisam de correções ou ficaram sem verificação.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "เมื่อทีมเอเจนต์เก็บสำเนาโปรเจกต์ไว้ คุณดูการเปลี่ยนแปลงและลบทีละรายการได้ที่ การตั้งค่า → ขั้นสูง → ทีมเอเจนต์ ACVX จะไม่ลบเอง รายงานแสดงว่ารอบของทีมผ่านกี่ครั้ง ยังต้องแก้กี่ครั้ง หรือยังไม่ได้ตรวจสอบกี่ครั้ง", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
