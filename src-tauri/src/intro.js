(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "ACVX 2.2.0. Mới: Gói duyệt trong Bảng việc (mặc định tắt). ACVX chạy lệnh kiểm tra của dự án trên một bản sao sạch của đúng thay đổi đó; bạn xem bằng chứng rồi duyệt hoặc trả lại. Kết quả cũ không duyệt được, và không có gì được commit hay push.\nTin mà ACVX không chắc đã có trong chat hay chưa nay xem lại và đưa vào chat được.\nLượt Gemini đã trả lời rồi thoát lỗi không còn bị chạy lại ở tài khoản khác. Trên Windows, liên kết thư mục trỏ ngược lên trên dự án không còn làm lượt chờ tới hai phút.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "ACVX 2.2.0. New: Review packages on the Board (off by default). ACVX runs the project’s own check on a clean copy of exactly that change; you look at the evidence, then approve or return it. An out-of-date result cannot be approved, and nothing is committed or pushed.\nMessages that ACVX was not sure the chat already had can now be looked at and put back into the chat.\nA Gemini turn that answered and then ended with an error is no longer run again on another account. On Windows, a folder link that leads back above the project no longer makes a turn wait for up to two minutes.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "ACVX 2.2.0。新增：任务面板中的“审核包”（默认关闭）。ACVX 在该次更改的干净副本上运行项目自己的检查，您查看证据后批准或退回。过期的结果无法批准，也不会提交或推送任何内容。\n对于 ACVX 不确定聊天中是否已有的消息，现在可以查看并放回聊天。\nGemini 已经回答、随后异常退出的轮次，不会再在其他账号上重新运行。在 Windows 上，指向项目上级目录的文件夹链接不再让一轮等待长达两分钟。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "ACVX 2.2.0。新機能：ボードの「レビューパッケージ」（初期設定はオフ）。ACVX がその変更だけのクリーンなコピーでプロジェクトの確認を実行し、根拠を見て承認または差し戻しできます。古い結果は承認できず、コミットもプッシュもされません。\nチャットに既にあるか ACVX が判断できなかったメッセージを、確認してチャットに戻せるようになりました。\n回答したあとエラーで終了した Gemini のターンが、別のアカウントで再実行されることはなくなりました。Windows で、プロジェクトの上位を指すフォルダーリンクのためにターンが最大2分待つ問題も直しました。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "ACVX 2.2.0. 새 기능: 작업 보드의 “검토 패키지”(기본값 꺼짐). ACVX가 해당 변경만 담은 깨끗한 사본에서 프로젝트의 검사를 실행하고, 근거를 본 뒤 승인하거나 반려할 수 있습니다. 오래된 결과는 승인할 수 없으며 커밋이나 푸시는 하지 않습니다.\n채팅에 이미 있는지 ACVX가 확신하지 못한 메시지를 이제 확인하고 채팅에 다시 넣을 수 있습니다.\n답변한 뒤 오류로 종료된 Gemini 턴을 다른 계정에서 다시 실행하지 않습니다. Windows에서 프로젝트 상위를 가리키는 폴더 링크 때문에 턴이 최대 2분 기다리던 문제도 고쳤습니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "ACVX 2.2.0. Nouveau : les « Dossiers de revue » du Tableau (désactivés par défaut). ACVX lance la vérification du projet sur une copie propre de cette modification précise ; vous examinez les preuves, puis approuvez ou renvoyez. Un résultat périmé ne peut pas être approuvé, et rien n’est validé ni poussé dans Git.\nLes messages dont ACVX ne savait pas si la discussion les avait déjà peuvent maintenant être consultés et remis dans la discussion.\nUn tour Gemini qui a répondu puis s’est terminé par une erreur n’est plus relancé sur un autre compte. Sous Windows, un lien de dossier qui remonte au-dessus du projet ne fait plus attendre un tour jusqu’à deux minutes.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "ACVX 2.2.0. Neu: „Prüfpakete“ in der Übersicht (standardmäßig aus). ACVX führt die Prüfung des Projekts auf einer sauberen Kopie genau dieser Änderung aus; Sie sehen die Belege und genehmigen oder geben zurück. Ein veraltetes Ergebnis kann nicht genehmigt werden, und nichts wird committet oder gepusht.\nNachrichten, bei denen ACVX nicht sicher war, ob der Chat sie schon hat, können jetzt angesehen und in den Chat zurückgeholt werden.\nEin Gemini-Durchgang, der geantwortet hat und dann mit einem Fehler endete, wird nicht mehr mit einem anderen Konto wiederholt. Unter Windows lässt ein Ordnerlink, der über das Projekt hinaus nach oben führt, einen Durchgang nicht mehr bis zu zwei Minuten warten.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "ACVX 2.2.0. Nuevo: «Paquetes de revisión» en el Tablero (desactivados de forma predeterminada). ACVX ejecuta la comprobación del proyecto en una copia limpia de ese cambio exacto; usted ve las pruebas y aprueba o devuelve. Un resultado desactualizado no se puede aprobar, y no se hace commit ni push de nada.\nLos mensajes que ACVX no sabía si el chat ya tenía ahora se pueden ver y devolver al chat.\nUn turno de Gemini que respondió y luego terminó con un error ya no se repite en otra cuenta. En Windows, un enlace de carpeta que lleva por encima del proyecto ya no hace esperar un turno hasta dos minutos.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "ACVX 2.2.0. Novo: “Pacotes de revisão” no Quadro (desativados por padrão). O ACVX executa a verificação do projeto em uma cópia limpa exatamente dessa alteração; você vê as evidências e aprova ou devolve. Um resultado desatualizado não pode ser aprovado, e nada recebe commit ou push.\nMensagens que o ACVX não sabia se o chat já tinha agora podem ser vistas e devolvidas ao chat.\nUm turno do Gemini que respondeu e depois terminou com erro não é mais repetido em outra conta. No Windows, um link de pasta que leva acima do projeto não faz mais um turno esperar até dois minutos.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ACVX 2.2.0 ใหม่: “ชุดตรวจทาน” ในบอร์ดงาน (ปิดไว้เป็นค่าเริ่มต้น) ACVX รันคำสั่งตรวจของโปรเจกต์บนสำเนาสะอาดของการเปลี่ยนแปลงนั้นเท่านั้น คุณดูหลักฐานแล้วอนุมัติหรือส่งกลับ ผลที่เก่าแล้วอนุมัติไม่ได้ และไม่มีการ commit หรือ push\nข้อความที่ ACVX ไม่แน่ใจว่ามีอยู่ในแชตแล้วหรือไม่ ตอนนี้ดูและนำกลับเข้าแชตได้\nรอบของ Gemini ที่ตอบแล้วแต่จบด้วยข้อผิดพลาดจะไม่ถูกรันซ้ำด้วยบัญชีอื่นอีก บน Windows ลิงก์โฟลเดอร์ที่ชี้ขึ้นไปเหนือโปรเจกต์จะไม่ทำให้รอบต้องรอนานถึงสองนาทีอีก", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
