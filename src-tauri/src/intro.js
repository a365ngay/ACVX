(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Mới có Quy trình: các bước làm đi làm lại, mỗi bước có quyền riêng dù chat đang đặt quyền nào. Gõ /flow để chạy; quy trình dừng chờ bạn khi có bước chưa đạt hoặc khi agent hỏi. Bản 1.9.1 sắp xếp lại mã bên trong, cách dùng không đổi.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "New: Workflows, steps you use again and again, each with its own permission whatever the chat is set to. Type /flow to run one; it waits for you when a step does not succeed or the agent asks something. Version 1.9.1 reorganises the code inside; nothing you use has changed.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "新增“工作流”：可重复使用的步骤，每一步都有自己的权限，与聊天的设置无关。输入 /flow 即可运行；步骤未成功或智能体提问时会等待您。1.9.1 版仅整理了内部代码，使用方式不变。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "「ワークフロー」が加わりました。繰り返し使うステップの集まりで、チャットの設定に関係なくステップごとに権限があります。/flow と入力して実行します。ステップが成功しなかったときや質問があるときは、あなたを待ちます。1.9.1 は内部のコードを整理しただけで、使い方は変わりません。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "새 기능 워크플로: 반복해서 쓰는 단계 모음이며, 채팅 설정과 관계없이 단계마다 권한이 있습니다. /flow 를 입력해 실행하세요. 단계가 성공하지 못하거나 에이전트가 질문하면 기다립니다. 1.9.1 버전은 내부 코드만 정리했으며 사용 방법은 그대로입니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "Nouveau : les processus, des étapes réutilisables, chacune avec son autorisation quel que soit le réglage de la discussion. Tapez /flow pour en lancer un ; il vous attend si une étape n’aboutit pas ou si l’agent pose une question. La version 1.9.1 réorganise le code interne ; rien ne change à l’usage.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "Neu: Abläufe, also Schritte zum Wiederverwenden, jeder mit eigener Berechtigung, egal was im Chat eingestellt ist. Mit /flow starten; der Ablauf wartet auf Sie, wenn ein Schritt nicht gelingt oder der Agent etwas fragt. Version 1.9.1 ordnet nur den internen Code neu; an der Bedienung ändert sich nichts.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "Novedad: los flujos de trabajo, pasos que usas una y otra vez, cada uno con su permiso sea cual sea el ajuste del chat. Escribe /flow para ejecutar uno; te espera si un paso no se completa o el agente pregunta algo. La versión 1.9.1 solo reorganiza el código interno; el uso no cambia.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "Novidade: os fluxos de trabalho, etapas reutilizáveis, cada uma com sua permissão seja qual for a configuração do chat. Digite /flow para executar; ele aguarda você quando uma etapa não tem êxito ou o agente pergunta algo. A versão 1.9.1 apenas reorganiza o código interno; o uso não muda.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ใหม่: เวิร์กโฟลว์ คือขั้นตอนที่ใช้ซ้ำได้ แต่ละขั้นมีสิทธิ์ของตัวเองไม่ว่าแชตจะตั้งค่าไว้อย่างไร พิมพ์ /flow เพื่อรัน และจะรอคุณเมื่อขั้นตอนไม่สำเร็จหรือเอเจนต์มีคำถาม เวอร์ชัน 1.9.1 จัดระเบียบโค้ดภายในเท่านั้น วิธีใช้งานเหมือนเดิม", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
