(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "ACVX 2.0. Dữ liệu được giữ chắc hơn: ổ đĩa đầy giữa lượt thì câu trả lời vẫn được giữ và ghi lại sau; mất điện làm hỏng một tệp thì các chat, tài khoản và dự án khác vẫn còn. Trong các bản gần đây có thêm bảng việc, quy trình, bộ nhớ cho agent và kết quả kiểm chứng của từng thay đổi.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "ACVX 2.0. Your data is kept more safely: if the disk fills up during a turn, the reply is kept and written later; if a power cut damages one file, your other chats, accounts and projects are still there. Recent versions also added the board, workflows, memory for agents and check results for every change.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "ACVX 2.0。数据保存更可靠：运行中磁盘写满时，回复会保留并稍后写入；断电损坏一个文件时，其他聊天、账号和项目仍在。近期版本还新增了任务看板、工作流、智能体记忆以及每次更改的检查结果。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "ACVX 2.0。データをより確実に保存します。実行中にディスクがいっぱいになっても返答は保持され、後で書き込まれます。停電で1つのファイルが壊れても、ほかのチャット、アカウント、プロジェクトは残ります。最近のバージョンでは、ボード、ワークフロー、エージェントのメモリ、変更ごとの確認結果も加わりました。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "ACVX 2.0. 데이터를 더 안전하게 보관합니다. 실행 중 디스크가 가득 차도 답변은 보관되었다가 나중에 기록되고, 정전으로 파일 하나가 손상되어도 다른 채팅, 계정, 프로젝트는 그대로 남습니다. 최근 버전에는 작업 보드, 워크플로, 에이전트 메모리, 변경별 확인 결과도 추가되었습니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "ACVX 2.0. Vos données sont mieux protégées : si le disque se remplit pendant un tour, la réponse est gardée puis écrite plus tard ; si une coupure de courant abîme un fichier, vos autres chats, comptes et projets restent là. Les versions récentes ont aussi ajouté le tableau, les workflows, la mémoire des agents et le résultat des vérifications de chaque modification.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "ACVX 2.0. Ihre Daten sind besser geschützt: Läuft die Festplatte während eines Durchgangs voll, bleibt die Antwort erhalten und wird später geschrieben; beschädigt ein Stromausfall eine Datei, bleiben Ihre anderen Chats, Konten und Projekte da. Neu in den letzten Versionen sind auch das Board, Workflows, ein Gedächtnis für Agenten und Prüfergebnisse zu jeder Änderung.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "ACVX 2.0. Tus datos están más seguros: si el disco se llena durante un turno, la respuesta se conserva y se escribe después; si un corte de luz daña un archivo, tus otros chats, cuentas y proyectos siguen ahí. Las versiones recientes también añadieron el tablero, los flujos de trabajo, la memoria para agentes y el resultado de las comprobaciones de cada cambio.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "ACVX 2.0. Seus dados ficam mais seguros: se o disco encher durante um turno, a resposta é mantida e gravada depois; se uma queda de energia danificar um arquivo, seus outros chats, contas e projetos continuam lá. As versões recentes também trouxeram o quadro, os fluxos de trabalho, a memória para agentes e o resultado das verificações de cada alteração.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ACVX 2.0 เก็บข้อมูลได้ปลอดภัยขึ้น หากดิสก์เต็มระหว่างทำงาน คำตอบจะถูกเก็บไว้และเขียนภายหลัง หากไฟดับทำให้ไฟล์หนึ่งเสียหาย แชต บัญชี และโปรเจกต์อื่นยังอยู่ครบ เวอร์ชันล่าสุดยังเพิ่มกระดานงาน เวิร์กโฟลว์ หน่วยความจำของเอเจนต์ และผลการตรวจสอบของทุกการเปลี่ยนแปลง", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
