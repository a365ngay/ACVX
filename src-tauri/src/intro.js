(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Khung chat ở lại cuối khi câu trả lời dài vừa xong, và giữ chỗ khi bạn đang cuộn lên đọc. Câu trả lời dài hiện mượt hơn khi đang gõ. Trên macOS và Linux, API key và tệp đăng nhập chỉ mình bạn đọc được. Phần tóm tắt khi chuyển agent không vượt giới hạn nữa.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "The chat stays at the end when a long reply finishes, and keeps your place while you read further up. Long replies appear more smoothly as they are typed. On macOS and Linux, only you can read API keys and sign-in files. Summaries passed between agents no longer exceed their limit.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "长回复完成后，聊天会停留在末尾；向上翻阅时会保留您的位置。长回复在输出过程中显示更流畅。在 macOS 和 Linux 上，只有您本人能读取 API 密钥和登录文件。在智能体之间传递的摘要不再超出限制。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "長い返信が完了してもチャットは末尾にとどまり、上にスクロールして読んでいるときは位置を保ちます。長い返信が入力中もより滑らかに表示されます。macOS と Linux では、API キーとサインイン用ファイルを本人だけが読めます。エージェント間で渡す要約が上限を超えなくなりました。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "긴 답변이 끝나도 채팅이 맨 아래에 머물고, 위로 스크롤해 읽는 동안에는 위치를 유지합니다. 긴 답변이 작성되는 동안 더 부드럽게 표시됩니다. macOS와 Linux에서는 본인만 API 키와 로그인 파일을 읽을 수 있습니다. 에이전트 간에 전달되는 요약이 더 이상 한도를 넘지 않습니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "La discussion reste en bas quand une longue réponse se termine, et garde votre position si vous lisez plus haut. Les longues réponses s’affichent plus fluidement pendant leur rédaction. Sous macOS et Linux, vous seul pouvez lire les clés API et les fichiers de connexion. Les résumés transmis entre agents ne dépassent plus leur limite.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "Der Chat bleibt am Ende, wenn eine lange Antwort fertig ist, und behält Ihre Position, während Sie weiter oben lesen. Lange Antworten erscheinen beim Schreiben flüssiger. Unter macOS und Linux können nur Sie API-Schlüssel und Anmeldedateien lesen. Zusammenfassungen zwischen Agenten überschreiten ihr Limit nicht mehr.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "El chat se queda al final cuando termina una respuesta larga y conserva tu posición mientras lees más arriba. Las respuestas largas se muestran con más fluidez mientras se escriben. En macOS y Linux, solo tú puedes leer las claves API y los archivos de inicio de sesión. Los resúmenes entre agentes ya no superan su límite.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "O chat permanece no final quando uma resposta longa termina e mantém sua posição enquanto você lê mais acima. Respostas longas aparecem com mais fluidez enquanto são escritas. No macOS e no Linux, só você pode ler as chaves de API e os arquivos de login. Os resumos passados entre agentes não ultrapassam mais o limite.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "แชตจะอยู่ที่ท้ายสุดเมื่อคำตอบยาวเสร็จ และคงตำแหน่งไว้ขณะคุณเลื่อนขึ้นไปอ่าน คำตอบยาวแสดงได้ลื่นขึ้นระหว่างพิมพ์ บน macOS และ Linux มีเพียงคุณที่อ่านคีย์ API และไฟล์ลงชื่อเข้าใช้ได้ สรุปที่ส่งต่อระหว่างเอเจนต์ไม่เกินขีดจำกัดอีกต่อไป", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
