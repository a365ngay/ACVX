(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "ACVX 2.1.1. Thử lại và Sửa nay chạy ngay trong chat đang mở: hội thoại quay về ngay trước tin đó rồi đi tiếp. Nếu các lượt sau đó đã đổi tệp, ACVX hỏi bạn giữ hay hoàn tác. “Rẽ nhánh từ đây” vẫn tạo chat mới.\nHoàn tác và nhập lịch sử xem lại tệp trước mỗi lần thử, nên nội dung vừa được lưu trong lúc đó không bị ghi đè.\n“Điều khiển desktop” nay có cả trên macOS 14 trở lên và Linux dùng phiên X11. ACVX hỏi trước khi bật, và nhớ riêng quyền xem với quyền điều khiển. Chỉ Claude được điều khiển; Codex chỉ được xem, trừ khi bạn cho phép riêng hoặc đã bật từ bản 2.1.0.\nĐổi thư mục dự án: ghi nhớ và kinh nghiệm của nhóm luôn đi theo.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "ACVX 2.1.1. Retry and Edit now work in the open chat: the conversation goes back to just before that message and goes on from there. If later turns changed files, ACVX asks whether to keep or undo them. “Branch from here” still makes a new chat.\nUndo and taking in a history look at a file again before each try, so what was saved in the meantime is not written over.\n“Desktop control” now also works on macOS 14 or later and on Linux with an X11 session. ACVX asks before turning it on and remembers looking and controlling separately. Only Claude may control; Codex may only look, unless you allow it separately or turned it on in 2.1.0.\nChanging a project’s folder always brings its memory and team experience along.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "ACVX 2.1.1。“重试”和“编辑”现在直接在当前聊天中进行：对话回到该消息之前，然后从那里继续。如果之后的对话更改过文件，ACVX 会询问保留还是撤销。“从这里分支”仍会创建新聊天。\n撤销和导入历史记录在每次尝试前都会重新检查文件，因此期间保存的内容不会被覆盖。\n“桌面控制”现在也支持 macOS 14 及以上版本和使用 X11 会话的 Linux。ACVX 会在开启前询问，并分别记住查看和控制权限。只有 Claude 可以控制；Codex 只能查看，除非你单独允许或已在 2.1.0 中开启。\n更改项目文件夹时，其记忆和团队经验始终会一并转移。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "ACVX 2.1.1。「再試行」と「編集」は、開いているチャットの中で行われるようになりました。会話はそのメッセージの直前に戻り、そこから続きます。その後のターンでファイルが変更されていた場合は、残すか元に戻すかを確認します。「ここから分岐」はこれまでどおり新しいチャットを作ります。\n元に戻す操作と履歴の取り込みは、試すたびにファイルを確認し直すため、その間に保存された内容は上書きされません。\n「デスクトップ操作」が macOS 14 以降と、X11 セッションの Linux でも使えるようになりました。オンにする前に確認し、表示と操作の許可を別々に記憶します。操作できるのは Claude だけです。Codex は、個別に許可した場合や 2.1.0 でオンにしていた場合を除き、表示のみです。\nプロジェクトのフォルダーを変更しても、メモリとチームの経験は必ず引き継がれます。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "ACVX 2.1.1. 이제 “다시 시도”와 “편집”이 열려 있는 채팅에서 바로 작동합니다. 대화가 해당 메시지 바로 앞으로 돌아가 거기서 이어집니다. 이후 턴에서 파일이 변경되었다면 유지할지 되돌릴지 묻습니다. “여기서 분기”는 그대로 새 채팅을 만듭니다.\n실행 취소와 기록 가져오기는 시도할 때마다 파일을 다시 확인하므로 그사이 저장된 내용을 덮어쓰지 않습니다.\n“데스크톱 제어”를 이제 macOS 14 이상과 X11 세션을 쓰는 Linux에서도 사용할 수 있습니다. 켜기 전에 먼저 묻고, 보기와 제어 권한을 따로 기억합니다. 제어는 Claude만 할 수 있으며, Codex는 따로 허용했거나 2.1.0에서 이미 켠 경우가 아니면 보기만 할 수 있습니다.\n프로젝트 폴더를 변경해도 메모리와 팀 경험이 항상 함께 옮겨집니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "ACVX 2.1.1. Réessayer et Modifier agissent maintenant dans la discussion ouverte : la conversation revient juste avant ce message et repart de là. Si les tours suivants ont modifié des fichiers, ACVX demande s’il faut les garder ou les annuler. « Créer une branche ici » crée toujours une nouvelle discussion.\nL’annulation et l’import d’un historique revérifient le fichier avant chaque essai : ce qui a été enregistré entre-temps n’est pas écrasé.\nLe « Contrôle du bureau » fonctionne aussi sous macOS 14 ou plus récent et sous Linux avec une session X11. ACVX demande avant de l’activer et retient séparément la vue et le contrôle. Seul Claude peut contrôler ; Codex peut seulement voir, sauf si vous l’autorisez à part ou l’aviez activé dans la 2.1.0.\nChanger le dossier d’un projet emporte toujours sa mémoire et l’expérience de l’équipe.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "ACVX 2.1.1. „Erneut versuchen“ und „Bearbeiten“ arbeiten jetzt im geöffneten Chat: Die Unterhaltung geht bis kurz vor diese Nachricht zurück und läuft von dort weiter. Haben spätere Durchgänge Dateien geändert, fragt ACVX, ob sie bleiben oder rückgängig gemacht werden sollen. „Von hier abzweigen“ legt weiterhin einen neuen Chat an.\nRückgängig und das Übernehmen eines Verlaufs prüfen die Datei vor jedem Versuch neu, damit inzwischen Gespeichertes nicht überschrieben wird.\nDie „Desktop-Steuerung“ gibt es jetzt auch unter macOS 14 oder neuer und unter Linux mit X11-Sitzung. ACVX fragt vor dem Einschalten und merkt sich Ansehen und Steuern getrennt. Nur Claude darf steuern; Codex darf nur ansehen, außer Sie erlauben es eigens oder hatten es schon in 2.1.0 eingeschaltet.\nBeim Ändern des Projektordners kommen Gedächtnis und Teamerfahrung immer mit.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "ACVX 2.1.1. Reintentar y Editar ahora funcionan en el chat abierto: la conversación vuelve justo antes de ese mensaje y sigue desde ahí. Si los turnos posteriores cambiaron archivos, ACVX pregunta si conservarlos o deshacerlos. «Crear una rama desde aquí» sigue creando un chat nuevo.\nDeshacer e importar un historial vuelven a mirar el archivo antes de cada intento, así que no se sobrescribe lo guardado entretanto.\nEl «Control del escritorio» ahora también funciona en macOS 14 o posterior y en Linux con sesión X11. ACVX pregunta antes de activarlo y recuerda por separado ver y controlar. Solo Claude puede controlar; Codex solo puede ver, salvo que lo permitas aparte o ya lo activaras en 2.1.0.\nAl cambiar la carpeta de un proyecto, su memoria y la experiencia del equipo siempre van con él.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "ACVX 2.1.1. Tentar novamente e Editar agora funcionam no chat aberto: a conversa volta para logo antes daquela mensagem e segue dali. Se os turnos seguintes alteraram arquivos, o ACVX pergunta se deve mantê-los ou desfazê-los. “Criar um ramo a partir daqui” continua criando um novo chat.\nDesfazer e importar um histórico verificam o arquivo de novo antes de cada tentativa, então o que foi salvo nesse meio-tempo não é sobrescrito.\nO “Controle da área de trabalho” agora também funciona no macOS 14 ou mais recente e no Linux com sessão X11. O ACVX pergunta antes de ativar e lembra separadamente ver e controlar. Só o Claude pode controlar; o Codex só pode ver, a menos que você permita à parte ou já tenha ativado na 2.1.0.\nAo alterar a pasta de um projeto, a memória e a experiência da equipe sempre vão junto.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ACVX 2.1.1 “ลองอีกครั้ง” และ “แก้ไข” ทำงานในแชตที่เปิดอยู่ได้แล้ว: บทสนทนาจะย้อนกลับไปก่อนข้อความนั้นแล้วดำเนินต่อจากตรงนั้น หากรอบการทำงานหลังจากนั้นเปลี่ยนไฟล์ ACVX จะถามว่าจะเก็บไว้หรือเลิกทำ “แยกแชตจากตรงนี้” ยังคงสร้างแชตใหม่\nการเลิกทำและการนำเข้าประวัติจะตรวจไฟล์ใหม่ก่อนลองแต่ละครั้ง เนื้อหาที่บันทึกไว้ในระหว่างนั้นจึงไม่ถูกเขียนทับ\n“ควบคุมเดสก์ท็อป” ใช้ได้บน macOS 14 ขึ้นไปและ Linux ที่ใช้เซสชัน X11 แล้ว ACVX จะถามก่อนเปิด และจำสิทธิ์การดูกับการควบคุมแยกกัน มีเพียง Claude ที่ควบคุมได้ ส่วน Codex ดูได้อย่างเดียว เว้นแต่คุณอนุญาตแยกต่างหากหรือเปิดไว้แล้วใน 2.1.0\nเมื่อเปลี่ยนโฟลเดอร์ของโปรเจกต์ ความจำและประสบการณ์ของทีมจะย้ายตามไปด้วยเสมอ", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
