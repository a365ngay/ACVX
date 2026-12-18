(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Đội agent có thể thử hai cách cho task khó nhất rồi giữ bản tốt hơn, tự đổi cách làm khi một task bị trả lại lần hai, và tự tắt bài học kinh nghiệm không giúp ích. Bật trong tuỳ chọn nâng cao của đội; xem số liệu trong Cài đặt → Tự học.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "Agent teams can try two approaches on the hardest task and keep the better one, switch strategy when a task is sent back twice, and mute lessons that do not help. Turn it on in a team’s advanced options; see the numbers in Settings → Learning.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "智能体团队可以对最难的任务尝试两种做法并保留更好的一种，任务第二次被退回时自动换思路，并自动停用无效的经验。在团队高级选项中开启；在设置 → 学习中查看数据。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "エージェントチームは最も難しいタスクを 2 通りで試して良い方を残し、2 回差し戻されたタスクでは方針を変え、効果のない教訓を自動で無効にします。チームの詳細オプションで有効にし、設定 → 学習で数値を確認できます。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "에이전트 팀이 가장 어려운 작업을 두 가지 방식으로 시도해 더 나은 쪽을 남기고, 두 번 반려된 작업은 방식을 바꾸며, 도움이 안 되는 교훈은 자동으로 끕니다. 팀 고급 옵션에서 켜고 설정 → 학습에서 수치를 확인하세요.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "Les équipes d’agents peuvent essayer deux approches sur la tâche la plus difficile et garder la meilleure, changer de stratégie après un second renvoi et désactiver les leçons inutiles. Activez-le dans les options avancées de l’équipe.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "Agententeams können die schwierigste Aufgabe auf zwei Wegen lösen und den besseren behalten, nach zweiter Rückgabe die Strategie wechseln und nutzlose Lektionen stummschalten. Aktivieren in den erweiterten Teamoptionen.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "Los equipos de agentes pueden probar dos enfoques en la tarea más difícil y quedarse con el mejor, cambiar de estrategia tras una segunda devolución y silenciar lecciones que no ayudan. Actívalo en las opciones avanzadas del equipo.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "As equipes de agentes podem testar duas abordagens na tarefa mais difícil e manter a melhor, mudar de estratégia após uma segunda devolução e silenciar lições que não ajudam. Ative nas opções avançadas da equipe.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ทีมเอเจนต์ลองทำงานที่ยากที่สุดได้สองวิธีแล้วเก็บวิธีที่ดีกว่า เปลี่ยนแนวทางเมื่องานถูกส่งกลับครั้งที่สอง และปิดบทเรียนที่ไม่ช่วยอัตโนมัติ เปิดได้ในตัวเลือกขั้นสูงของทีม ดูตัวเลขในการตั้งค่า → การเรียนรู้", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
