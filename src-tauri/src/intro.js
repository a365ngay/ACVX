(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "ACVX 2.1.2, bản sửa lỗi. Thử lại và Sửa không còn làm mất tin vừa được ghi vào cùng chat từ nơi khác: ACVX giữ tin đó và nhắc bạn thử lại.\nĐiều khiển desktop kiểm lại cửa sổ đang ở trước trong lúc gõ và ngay trước khi dán; cửa sổ khác lên trước thì dừng. Không sao lưu được thứ bạn đã chép thì không dán. Gỡ rồi bật lại thì ACVX hỏi quyền lại; “Luôn cho phép” đã chọn trước bản này cũng được hỏi lại một lần.\nDự án có tệp lớn nằm trong thư mục về sau được đưa vào .gitignore nay lại hoàn tác được.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "ACVX 2.1.2, a release of fixes. Retry and Edit no longer lose a message written to the same chat from elsewhere at that moment: ACVX keeps it and asks you to try again.\nDesktop control checks the window in front again while typing and right before pasting, and stops when another window comes forward. If what you had copied cannot be saved, nothing is pasted. Removing it and turning it on again asks for permission anew; an “Always allow” from before this version is asked for once more too.\nProjects with a large file in a folder that was later added to .gitignore can be undone again.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "ACVX 2.1.2，修复版本。“重试”和“编辑”不再丢失此刻从别处写入同一聊天的消息：ACVX 会保留该消息并提示你重试。\n桌面控制在输入过程中和粘贴之前会再次检查最前面的窗口，有其他窗口移到前面时会停止。如果无法保存你已复制的内容，则不会粘贴。移除后重新开启时会重新请求权限；此版本之前选择的“始终允许”也会再询问一次。\n如果大文件所在的文件夹后来被加入 .gitignore，该项目现在又可以撤销了。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "ACVX 2.1.2 は修正版です。「再試行」と「編集」の最中に、同じチャットへ別の場所から書き込まれたメッセージが失われなくなりました。ACVX はそのメッセージを残し、もう一度試すよう案内します。\nデスクトップ操作は、入力中と貼り付けの直前に最前面のウィンドウを確認し直し、別のウィンドウが前に出ると停止します。コピー済みの内容を保存できない場合は貼り付けません。削除して再びオンにすると許可を改めて確認します。このバージョンより前に選んだ「常に許可」も、もう一度だけ確認します。\n大きなファイルを含むフォルダーを後から .gitignore に加えたプロジェクトでも、再び元に戻せるようになりました。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "ACVX 2.1.2는 수정 버전입니다. “다시 시도”와 “편집”을 하는 순간 다른 곳에서 같은 채팅에 기록된 메시지가 더 이상 사라지지 않습니다. ACVX가 그 메시지를 보존하고 다시 시도하도록 안내합니다.\n데스크톱 제어는 입력하는 동안과 붙여넣기 직전에 맨 앞 창을 다시 확인하며, 다른 창이 앞으로 나오면 멈춥니다. 복사해 둔 내용을 저장할 수 없으면 붙여넣지 않습니다. 제거한 뒤 다시 켜면 권한을 새로 묻고, 이 버전 이전에 선택한 “항상 허용”도 한 번 더 묻습니다.\n큰 파일이 있는 폴더를 나중에 .gitignore에 추가한 프로젝트도 다시 실행 취소할 수 있습니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "ACVX 2.1.2, une version de corrections. Réessayer et Modifier ne perdent plus un message écrit ailleurs dans la même discussion à ce moment-là : ACVX le garde et vous invite à réessayer.\nLe contrôle du bureau revérifie la fenêtre au premier plan pendant la saisie et juste avant de coller, et s’arrête si une autre fenêtre passe devant. Si ce que vous aviez copié ne peut pas être sauvegardé, rien n’est collé. Le retirer puis le réactiver redemande l’autorisation ; un « Toujours autoriser » choisi avant cette version est aussi redemandé une fois.\nLes projets contenant un fichier volumineux dans un dossier ajouté plus tard à .gitignore peuvent de nouveau être annulés.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "ACVX 2.1.2 ist eine Fehlerbehebung. „Erneut versuchen“ und „Bearbeiten“ verlieren keine Nachricht mehr, die in diesem Moment von anderswo in denselben Chat geschrieben wird: ACVX behält sie und bittet Sie, es noch einmal zu versuchen.\nDie Desktop-Steuerung prüft das vorderste Fenster beim Tippen und direkt vor dem Einfügen erneut und hält an, wenn ein anderes Fenster nach vorn kommt. Kann das von Ihnen Kopierte nicht gesichert werden, wird nichts eingefügt. Nach dem Entfernen und erneuten Einschalten wird neu um Erlaubnis gefragt; auch ein „Immer erlauben“ aus der Zeit vor dieser Version wird einmal neu abgefragt.\nProjekte mit einer großen Datei in einem Ordner, der später in .gitignore kam, lassen sich wieder rückgängig machen.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "ACVX 2.1.2, una versión de correcciones. Reintentar y Editar ya no pierden un mensaje escrito en ese momento en el mismo chat desde otro lugar: ACVX lo conserva y le pide que lo intente de nuevo.\nEl control del escritorio vuelve a comprobar la ventana que está delante mientras escribe y justo antes de pegar, y se detiene si otra ventana pasa delante. Si no se puede guardar lo que había copiado, no se pega nada. Al quitarlo y volver a activarlo se pide permiso de nuevo; un «Permitir siempre» elegido antes de esta versión también se pregunta una vez más.\nLos proyectos con un archivo grande en una carpeta añadida después a .gitignore se pueden deshacer de nuevo.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "ACVX 2.1.2, uma versão de correções. Tentar novamente e Editar não perdem mais uma mensagem gravada naquele momento no mesmo chat a partir de outro lugar: o ACVX a mantém e pede que você tente de novo.\nO controle da área de trabalho verifica de novo a janela da frente enquanto digita e logo antes de colar, e para quando outra janela vem para a frente. Se o que você copiou não puder ser salvo, nada é colado. Remover e ativar de novo volta a pedir permissão; um “Sempre permitir” escolhido antes desta versão também é perguntado mais uma vez.\nProjetos com um arquivo grande em uma pasta adicionada depois ao .gitignore podem ser desfeitos novamente.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ACVX 2.1.2 เป็นรุ่นแก้ไขข้อผิดพลาด “ลองอีกครั้ง” และ “แก้ไข” ไม่ทำให้ข้อความที่ถูกเขียนลงในแชตเดียวกันจากที่อื่นในขณะนั้นหายไปอีก: ACVX จะเก็บข้อความนั้นไว้และแจ้งให้คุณลองใหม่\nการควบคุมเดสก์ท็อปจะตรวจหน้าต่างที่อยู่หน้าสุดอีกครั้งระหว่างพิมพ์และก่อนวาง และจะหยุดเมื่อมีหน้าต่างอื่นขึ้นมาข้างหน้า หากสำรองสิ่งที่คุณคัดลอกไว้ไม่ได้ จะไม่วางอะไรเลย เมื่อนำออกแล้วเปิดใหม่ ACVX จะขอสิทธิ์อีกครั้ง ส่วน “อนุญาตเสมอ” ที่เลือกไว้ก่อนรุ่นนี้ก็จะถูกถามอีกหนึ่งครั้ง\nโปรเจกต์ที่มีไฟล์ขนาดใหญ่ในโฟลเดอร์ซึ่งถูกเพิ่มลงใน .gitignore ภายหลัง เลิกทำได้อีกครั้งแล้ว", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
