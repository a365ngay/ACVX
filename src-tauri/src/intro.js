(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Trang Tự học, thông báo tổng kết tuần và trang điện thoại nay hiện bằng ngôn ngữ bạn chọn. Lỗi từ máy tính gửi sang điện thoại cũng vậy, hoặc bằng tiếng Anh nếu chưa có bản dịch. Khi kho key của hệ điều hành trả lời chậm hoặc chờ bạn mở khoá, ACVX đợi tới một phút thay vì báo lỗi sớm. Phần ACVX tự viết trong bản tổng kết của nhóm agent cũng hiện theo ngôn ngữ bạn chọn, hoặc bằng tiếng Anh. Trên Windows, khi bạn dừng Codex, ACVX không còn có thể tắt nhầm tiến trình của chương trình khác. Bạn có thể sửa tin nhắn đang chờ gửi, và danh sách việc cần làm không còn hiện hai lần khi bạn mở chat khác giữa lượt. Dưới mỗi tin của bạn có thêm nút Rẽ nhánh, Thử lại và Sửa, dùng được với mọi agent; chat đang mở cũng xoá được ngay trên thanh tiêu đề.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "The Learning page, the weekly review notice and the phone page now appear in the language you chose. So do errors your computer sends to the phone, or in English where there is no translation yet. When your system’s key store is slow to answer or waits for you to unlock it, ACVX waits up to a minute instead of failing early. What ACVX itself writes in an agent team’s report also appears in your language, or in English. On Windows, stopping Codex can no longer end another program’s processes by mistake. You can edit a message waiting to be sent, and the task list no longer appears twice when you open another chat during a turn. Under each of your messages you can now branch, retry or edit, with every agent, and the open chat can be deleted from its header.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "学习页面、每周汇总通知和手机页面现在都以您选择的语言显示。电脑发送到手机的错误也是如此，尚无翻译时则显示英语。当系统的密钥库响应缓慢或等待您解锁时，ACVX 最多会等待一分钟，而不是过早报错。智能体团队报告中由 ACVX 自己写的部分也会以您选择的语言显示，或显示为英语。在 Windows 上，停止 Codex 时不会再误结束其他程序的进程。您可以编辑等待发送的消息；在对话进行中切换到其他聊天时，任务清单也不会再显示两次。您的每条消息下方新增了分支、重试和编辑按钮，适用于所有智能体；当前聊天也可以直接在标题栏中删除。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "学習ページ、週間まとめの通知、スマートフォンのページが、選んだ言語で表示されるようになりました。パソコンからスマートフォンに届くエラーも同様で、翻訳がない場合は英語で表示されます。システムのキーストアの応答が遅いときやロック解除を待っているとき、ACVX はすぐに失敗せず最長 1 分待ちます。エージェントチームの報告のうち ACVX が書く部分も、選んだ言語または英語で表示されます。Windows で Codex を停止したときに、ほかのプログラムのプロセスを誤って終了することがなくなりました。送信待ちのメッセージを編集できるようになり、応答中に別のチャットを開いてもタスクリストが二重に表示されなくなりました。自分のメッセージの下に分岐・再試行・編集ボタンが追加され、すべてのエージェントで使えます。開いているチャットはタイトルバーから削除できます。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "학습 페이지, 주간 요약 알림, 휴대폰 페이지가 이제 선택한 언어로 표시됩니다. 컴퓨터가 휴대폰으로 보내는 오류도 마찬가지이며, 번역이 없으면 영어로 표시됩니다. 시스템 키 저장소의 응답이 느리거나 잠금 해제를 기다릴 때 ACVX는 일찍 실패하지 않고 최대 1분 동안 기다립니다. 에이전트 팀 보고서에서 ACVX가 직접 쓰는 부분도 선택한 언어 또는 영어로 표시됩니다. Windows에서 Codex를 중지할 때 다른 프로그램의 프로세스를 실수로 종료하는 일이 더 이상 없습니다. 전송 대기 중인 메시지를 수정할 수 있으며, 응답 중에 다른 채팅을 열어도 할 일 목록이 두 번 표시되지 않습니다. 내 메시지 아래에 분기, 다시 시도, 편집 버튼이 추가되어 모든 에이전트에서 사용할 수 있으며, 열려 있는 채팅은 제목 표시줄에서 바로 삭제할 수 있습니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "La page Apprentissage, l’avis de bilan hebdomadaire et la page du téléphone s’affichent maintenant dans la langue choisie. Les erreurs envoyées par l’ordinateur au téléphone aussi, ou en anglais si la traduction manque encore. Quand le trousseau du système répond lentement ou attend d’être déverrouillé, ACVX patiente jusqu’à une minute au lieu d’échouer trop tôt. Ce qu’ACVX écrit lui-même dans le rapport d’une équipe d’agents s’affiche aussi dans la langue choisie, ou en anglais. Sous Windows, arrêter Codex ne peut plus mettre fin par erreur aux processus d’un autre programme. Vous pouvez modifier un message en attente d’envoi, et la liste des tâches ne s’affiche plus deux fois si vous ouvrez une autre discussion pendant une réponse. Sous chacun de vos messages, vous pouvez créer une branche, réessayer ou modifier, avec tous les agents, et supprimer la discussion ouverte depuis son en-tête.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "Die Seite „Lernen“, der Hinweis auf den Wochenrückblick und die Telefonseite erscheinen jetzt in der gewählten Sprache. Fehler, die der Computer an das Telefon sendet, ebenfalls, oder auf Englisch, wenn die Übersetzung noch fehlt. Antwortet der Schlüsselspeicher des Systems langsam oder wartet er auf das Entsperren, wartet ACVX bis zu einer Minute, statt vorzeitig abzubrechen. Was ACVX selbst in den Bericht eines Agententeams schreibt, erscheint ebenfalls in der gewählten Sprache oder auf Englisch. Unter Windows kann das Stoppen von Codex nicht mehr versehentlich Prozesse eines anderen Programms beenden. Sie können eine wartende Nachricht bearbeiten, und die Aufgabenliste erscheint nicht mehr doppelt, wenn Sie während einer Antwort einen anderen Chat öffnen. Unter jeder Ihrer Nachrichten können Sie jetzt abzweigen, erneut senden oder bearbeiten, mit jedem Agenten, und den geöffneten Chat in seiner Kopfzeile löschen.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "La página Aprendizaje, el aviso del resumen semanal y la página del teléfono ya aparecen en el idioma que elegiste. También los errores que el ordenador envía al teléfono, o en inglés si aún no hay traducción. Cuando el almacén de claves del sistema tarda en responder o espera a que lo desbloquees, ACVX espera hasta un minuto en lugar de fallar antes de tiempo. Lo que ACVX escribe en el informe de un equipo de agentes también aparece en el idioma que elegiste, o en inglés. En Windows, detener Codex ya no puede cerrar por error procesos de otro programa. Puedes editar un mensaje en espera de envío, y la lista de tareas ya no aparece dos veces si abres otro chat durante una respuesta. Bajo cada uno de tus mensajes puedes crear una rama, reintentar o editar, con cualquier agente, y el chat abierto se puede eliminar desde su encabezado.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "A página Aprendizado, o aviso do resumo semanal e a página do celular agora aparecem no idioma que você escolheu. Os erros que o computador envia ao celular também, ou em inglês quando ainda não há tradução. Quando o cofre de chaves do sistema demora a responder ou espera você desbloqueá-lo, o ACVX aguarda até um minuto em vez de falhar cedo demais. O que o próprio ACVX escreve no relatório de uma equipe de agentes também aparece no idioma que você escolheu, ou em inglês. No Windows, parar o Codex não pode mais encerrar por engano processos de outro programa. Você pode editar uma mensagem que aguarda envio, e a lista de tarefas não aparece mais duas vezes se você abrir outro chat durante uma resposta. Abaixo de cada mensagem sua, você pode criar um ramo, tentar de novo ou editar, com qualquer agente, e o chat aberto pode ser excluído no cabeçalho.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "หน้าการเรียนรู้ การแจ้งเตือนสรุปประจำสัปดาห์ และหน้าบนโทรศัพท์แสดงเป็นภาษาที่คุณเลือกแล้ว ข้อผิดพลาดที่คอมพิวเตอร์ส่งไปยังโทรศัพท์ก็เช่นกัน หรือเป็นภาษาอังกฤษหากยังไม่มีคำแปล เมื่อที่เก็บคีย์ของระบบตอบช้าหรือรอให้คุณปลดล็อก ACVX จะรอสูงสุดหนึ่งนาทีแทนที่จะแจ้งข้อผิดพลาดเร็วเกินไป ส่วนที่ ACVX เขียนเองในรายงานของทีมเอเจนต์จะแสดงเป็นภาษาที่คุณเลือกหรือภาษาอังกฤษด้วย บน Windows การหยุด Codex จะไม่ปิดโปรเซสของโปรแกรมอื่นโดยไม่ตั้งใจอีกต่อไป คุณแก้ไขข้อความที่รอส่งได้ และรายการงานจะไม่แสดงซ้ำสองครั้งเมื่อคุณเปิดแชตอื่นระหว่างที่กำลังตอบ ใต้ข้อความของคุณมีปุ่มแยกแชต ลองใหม่ และแก้ไข ใช้ได้กับทุกเอเจนต์ และลบแชตที่เปิดอยู่ได้จากแถบหัวเรื่อง", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
