(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Đội agent giờ tự rút kinh nghiệm sau mỗi vòng sửa: agent review ghi lại thay đổi nào giúp ích và tối đa một bài học cho dự án. Xem hoặc xoá trong Cài đặt → Tự học; bật áp dụng trong tuỳ chọn nâng cao của đội.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "Agent teams now learn from each fix round: the reviewer records which changes helped and keeps at most one lesson per project. Review or delete them in Settings → Learning, and turn on applying in a team’s advanced options.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "智能体团队现在会从每轮修改中总结经验：审查智能体记录哪些改动有效，并为项目最多保留一条经验。可在设置 → 学习中查看或删除，在团队高级选项中启用应用。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "エージェントチームは修正ラウンドごとに経験を記録します。レビュー担当が効果のあった変更と、プロジェクトの教訓を最大 1 件残します。設定 → 学習で確認・削除でき、チームの詳細オプションで適用を有効にできます。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "에이전트 팀이 수정 라운드마다 경험을 남깁니다. 리뷰 에이전트가 도움이 된 변경과 프로젝트 교훈을 최대 1개 기록합니다. 설정 → 학습에서 보거나 삭제하고, 팀 고급 옵션에서 적용을 켤 수 있습니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "Les équipes d’agents tirent désormais des leçons de chaque tour de correction : le relecteur note les changements utiles et garde au plus une leçon par projet. Consultez-les ou supprimez-les dans Paramètres → Apprentissage.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "Agententeams lernen jetzt aus jeder Korrekturrunde: Der Prüfer hält fest, welche Änderungen geholfen haben, und behält höchstens eine Lektion pro Projekt. Ansehen oder löschen unter Einstellungen → Lernen.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "Los equipos de agentes ahora aprenden de cada ronda de corrección: el revisor anota qué cambios ayudaron y guarda como máximo una lección por proyecto. Revísalas o bórralas en Ajustes → Aprendizaje.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "As equipes de agentes agora aprendem com cada rodada de correção: o revisor registra quais mudanças ajudaram e guarda no máximo uma lição por projeto. Veja ou exclua em Configurações → Aprendizado.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ทีมเอเจนต์จะเรียนรู้จากแต่ละรอบแก้ไข เอเจนต์รีวิวบันทึกว่าการเปลี่ยนแปลงใดช่วยได้ และเก็บบทเรียนไม่เกินหนึ่งข้อต่อโปรเจกต์ ดูหรือลบได้ในการตั้งค่า → การเรียนรู้", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
