(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Trong nhóm agent, hai agent không còn ghi đè nhau mà bạn không biết: việc đụng cùng một tệp chạy nối tiếp, và nếu vẫn cùng sửa thì bạn được báo, agent review cũng kiểm tra lại. Phần việc dở của agent bị lỗi hoặc bị dừng được giữ lại; bạn xem và đưa vào dự án trong Cài đặt → Nâng cao → Nhóm agent.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "In an agent team, two agents no longer overwrite each other without you knowing: tasks on the same file run one after the other, and if two change it anyway you are told and the reviewer looks at it again. Unfinished work of an agent that failed or was stopped is kept; see it and bring it into the project in Settings → Advanced → Agent team.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "在智能体团队中，两个智能体不会再在您不知情的情况下互相覆盖：涉及同一文件的任务会依次执行；如果仍然同时修改，您会收到提示，审查智能体也会再次检查。失败或被停止的智能体未完成的工作会被保留，您可以在“设置 → 高级 → 智能体团队”中查看并放入项目。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "エージェントチームで、2 つのエージェントが知らないうちに互いの変更を上書きすることはなくなりました。同じファイルを扱う作業は順番に実行され、それでも両方が変更した場合は通知され、レビュー担当も確認し直します。失敗または停止したエージェントの途中の作業は残るので、「設定 → 詳細設定 → エージェントチーム」で確認してプロジェクトに取り込めます。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "에이전트 팀에서 두 에이전트가 모르는 사이에 서로의 변경을 덮어쓰지 않습니다. 같은 파일을 다루는 작업은 차례로 실행되고, 그래도 함께 수정하면 알려 드리며 검토 에이전트도 다시 확인합니다. 실패하거나 중지된 에이전트의 끝나지 않은 작업은 보관되며, 설정 → 고급 → 에이전트 팀에서 확인하고 프로젝트에 넣을 수 있습니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "Dans une équipe d’agents, deux agents ne s’écrasent plus à votre insu : les tâches sur un même fichier s’exécutent l’une après l’autre, et si deux le modifient quand même, vous êtes prévenu et l’agent de revue vérifie à nouveau. Le travail inachevé d’un agent en échec ou arrêté est conservé ; consultez-le et intégrez-le au projet dans Paramètres → Avancé → Équipe d’agents.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "In einem Agententeam überschreiben sich zwei Agenten nicht mehr unbemerkt: Aufgaben an derselben Datei laufen nacheinander, und wenn doch zwei sie ändern, werden Sie informiert und der Prüf-Agent sieht noch einmal nach. Unfertige Arbeit eines fehlgeschlagenen oder gestoppten Agenten bleibt erhalten; ansehen und ins Projekt übernehmen unter Einstellungen → Erweitert → Agententeam.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "En un equipo de agentes, dos agentes ya no se sobrescriben sin que lo sepas: las tareas sobre el mismo archivo se ejecutan una tras otra y, si aun así dos lo cambian, se te avisa y el agente de revisión lo vuelve a mirar. El trabajo sin terminar de un agente que falló o fue detenido se conserva; míralo y llévalo al proyecto en Ajustes → Avanzado → Equipo de agentes.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "Em uma equipe de agentes, dois agentes não se sobrescrevem mais sem você saber: tarefas no mesmo arquivo rodam uma após a outra e, se ainda assim duas o alterarem, você é avisado e o agente de revisão confere de novo. O trabalho inacabado de um agente que falhou ou foi parado é guardado; veja e leve para o projeto em Configurações → Avançado → Equipe de agentes.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ในทีมเอเจนต์ เอเจนต์สองตัวจะไม่เขียนทับกันโดยที่คุณไม่รู้อีกต่อไป งานที่แตะไฟล์เดียวกันจะทำต่อกันทีละงาน และหากยังแก้พร้อมกัน คุณจะได้รับแจ้งและเอเจนต์ตรวจทานจะตรวจอีกครั้ง งานที่ค้างของเอเจนต์ที่ล้มเหลวหรือถูกหยุดจะถูกเก็บไว้ ดูและนำเข้าโปรเจกต์ได้ใน การตั้งค่า → ขั้นสูง → ทีมเอเจนต์", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
