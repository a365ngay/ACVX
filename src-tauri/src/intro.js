(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "ACVX 2.0. Chat dùng được máy ảo Android có sẵn trên máy này: agent đọc màn hình, chạm và gõ, còn bạn xem và tự chạm ngay trong ACVX; app và tài khoản trong máy ảo vẫn còn nguyên. Dữ liệu được giữ chắc hơn: ổ đĩa đầy giữa lượt thì câu trả lời vẫn được giữ và ghi lại sau; mất điện làm hỏng một tệp thì các chat, tài khoản và dự án khác vẫn còn. Claude nay tích được từng việc cần làm trong lúc chạy, và chat mới dùng lại chế độ quyền bạn chọn gần nhất trong dự án.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "ACVX 2.0. A chat can use the Android emulator already on this computer: the agent reads the screen, taps and types, and you watch and tap in ACVX yourself; the apps and sign-ins in it stay. Your data is kept more safely: if the disk fills up during a turn, the reply is kept and written later; if a power cut damages one file, your other chats, accounts and projects are still there. Claude can now tick off its tasks while it works, and a new chat starts with the permission mode you last picked in its project.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "ACVX 2.0。聊天可以使用这台电脑上已有的 Android 模拟器：智能体读取屏幕、点按和输入，你可以在 ACVX 中观看并亲自点按；其中的应用和登录状态都会保留。数据保存更可靠：运行中磁盘写满时，回复会保留并稍后写入；断电损坏一个文件时，其他聊天、账号和项目仍在。Claude 现在可以边工作边勾选待办事项，新聊天沿用你在该项目中上次选择的权限模式。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "ACVX 2.0。このパソコンにある Android エミュレーターをチャットで使えます。エージェントが画面を読み、タップと入力を行い、あなたも ACVX の中で見ながらタップできます。中のアプリとログインはそのまま残ります。データの保存もより確実になりました。実行中にディスクがいっぱいになっても返答は保持され、後で書き込まれます。停電で1つのファイルが壊れても、ほかのチャット、アカウント、プロジェクトは残ります。Claude は作業しながらタスクにチェックを付けられるようになり、新しいチャットはそのプロジェクトで最後に選んだ権限モードで始まります。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "ACVX 2.0. 채팅에서 이 컴퓨터에 이미 있는 Android 에뮬레이터를 사용할 수 있습니다. 에이전트가 화면을 읽고 탭하고 입력하며, ACVX 안에서 지켜보면서 직접 탭할 수도 있습니다. 에뮬레이터의 앱과 로그인은 그대로 남습니다. 데이터도 더 안전하게 보관합니다. 실행 중 디스크가 가득 차도 답변은 보관되었다가 나중에 기록되고, 정전으로 파일 하나가 손상되어도 다른 채팅, 계정, 프로젝트는 그대로 남습니다. Claude는 이제 작업하면서 할 일을 체크할 수 있고, 새 채팅은 그 프로젝트에서 마지막으로 고른 권한 모드로 시작합니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "ACVX 2.0. Un chat peut utiliser l’émulateur Android déjà présent sur cet ordinateur : l’agent lit l’écran, touche et saisit du texte, et vous regardez et touchez vous-même dans ACVX ; ses applications et ses connexions restent en place. Vos données sont mieux protégées : si le disque se remplit pendant un tour, la réponse est gardée puis écrite plus tard ; si une coupure de courant abîme un fichier, vos autres chats, comptes et projets restent là. Claude peut désormais cocher ses tâches pendant qu’il travaille, et un nouveau chat reprend le mode d’autorisation choisi en dernier dans son projet.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "ACVX 2.0. Ein Chat kann den Android-Emulator benutzen, der schon auf diesem Computer ist: Der Agent liest den Bildschirm, tippt darauf und gibt Text ein, und Sie sehen in ACVX zu und tippen selbst; Apps und Anmeldungen darin bleiben erhalten. Ihre Daten sind besser geschützt: Läuft die Festplatte während eines Durchgangs voll, bleibt die Antwort erhalten und wird später geschrieben; beschädigt ein Stromausfall eine Datei, bleiben Ihre anderen Chats, Konten und Projekte da. Claude kann seine Aufgaben jetzt während der Arbeit abhaken, und ein neuer Chat beginnt mit dem Berechtigungsmodus, den Sie in seinem Projekt zuletzt gewählt haben.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "ACVX 2.0. Un chat puede usar el emulador de Android que ya está en este equipo: el agente lee la pantalla, toca y escribe, y tú miras y tocas dentro de ACVX; sus aplicaciones y sesiones iniciadas se conservan. Tus datos están más seguros: si el disco se llena durante un turno, la respuesta se conserva y se escribe después; si un corte de luz daña un archivo, tus otros chats, cuentas y proyectos siguen ahí. Claude ya puede marcar sus tareas mientras trabaja, y un chat nuevo empieza con el modo de permisos que elegiste por última vez en su proyecto.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "ACVX 2.0. Um chat pode usar o emulador Android que já está neste computador: o agente lê a tela, toca e digita, e você acompanha e toca dentro do ACVX; os aplicativos e logins dele são mantidos. Seus dados ficam mais seguros: se o disco encher durante um turno, a resposta é mantida e gravada depois; se uma queda de energia danificar um arquivo, seus outros chats, contas e projetos continuam lá. O Claude agora pode marcar as tarefas enquanto trabalha, e um chat novo começa com o modo de permissão que você escolheu por último no projeto.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ACVX 2.0 แชตใช้อีมูเลเตอร์ Android ที่มีอยู่แล้วในเครื่องนี้ได้ เอเจนต์อ่านหน้าจอ แตะ และพิมพ์ ส่วนคุณดูและแตะเองได้ใน ACVX แอปและการเข้าสู่ระบบในนั้นยังอยู่ครบ ข้อมูลเก็บได้ปลอดภัยขึ้น หากดิสก์เต็มระหว่างทำงาน คำตอบจะถูกเก็บไว้และเขียนภายหลัง หากไฟดับทำให้ไฟล์หนึ่งเสียหาย แชต บัญชี และโปรเจกต์อื่นยังอยู่ครบ ตอนนี้ Claude ทำเครื่องหมายสิ่งที่ต้องทำได้ระหว่างทำงาน และแชตใหม่เริ่มด้วยโหมดสิทธิ์ที่คุณเลือกล่าสุดในโปรเจกต์นั้น", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
