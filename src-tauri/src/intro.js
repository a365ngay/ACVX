(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "ACVX 2.3.3. Bớt lag khi agent đang làm việc: danh sách dự án, danh sách chat và tên phiên lấy từ ứng dụng Claude chỉ đọc lại những gì vừa đổi, thay vì đọc lại tất cả. Phiên cũ mà Codex đã nén vẫn đọc được và không còn làm ACVX đứng. Ở thẻ câu hỏi, bấm lại một lựa chọn để bỏ chọn.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "ACVX 2.3.3. Less lag while an agent works: the project list, the chat list and the names from the Claude app read again only what changed, not everything. Old sessions that Codex has packed can still be read and no longer stall ACVX. On a question card, click a choice again to take it back.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "ACVX 2.3.3。代理工作时卡顿更少：项目列表只重新读取有变化的会话，而不是全部会话。会话较多并展开多个项目组时最为明显。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "ACVX 2.3.3。エージェントの作業中の引っかかりを減らしました。プロジェクト一覧は、すべてではなく変更のあったセッションだけを読み直します。セッションが多く、複数のプロジェクトを開いているときに特に効果があります。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "ACVX 2.3.3. 에이전트가 작업하는 동안 버벅임이 줄었습니다. 프로젝트 목록이 모든 세션이 아니라 변경된 세션만 다시 읽습니다. 세션이 많고 여러 프로젝트 그룹을 펼쳐 두었을 때 가장 잘 느껴집니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "ACVX 2.3.3. Moins de ralentissements pendant qu’un agent travaille : la liste des projets ne relit que les sessions modifiées, et non toutes. C’est surtout sensible avec beaucoup de sessions et plusieurs groupes de projets ouverts.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "ACVX 2.3.3. Weniger Ruckeln, während ein Agent arbeitet: Die Projektliste liest nur noch geänderte Sitzungen neu, nicht mehr alle. Am deutlichsten bei vielen Sitzungen und mehreren geöffneten Projektgruppen.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "ACVX 2.3.3. Menos retrasos mientras trabaja un agente: la lista de proyectos vuelve a leer solo las sesiones que cambiaron, no todas. Se nota más con muchas sesiones y varios grupos de proyectos abiertos.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "ACVX 2.3.3. Menos travamentos enquanto um agente trabalha: a lista de projetos relê apenas as sessões que mudaram, e não todas. Dá para notar mais com muitas sessões e vários grupos de projetos abertos.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ACVX 2.3.3 กระตุกน้อยลงขณะเอเจนต์ทำงาน: รายการโปรเจกต์จะอ่านใหม่เฉพาะเซสชันที่เปลี่ยน ไม่ใช่ทั้งหมด เห็นผลชัดที่สุดเมื่อมีเซสชันจำนวนมากและเปิดกลุ่มโปรเจกต์ไว้หลายกลุ่ม", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
