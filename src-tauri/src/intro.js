(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Mọi agent giờ hiện danh sách bước dạng checklist, ảnh agent đã xem hiện thành thumbnail bấm để phóng to. Đính kèm không giới hạn dung lượng, kéo thả hoặc chọn được cả thư mục; trong app, tệp được dùng thẳng bản gốc, không chép.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "Every agent now shows its steps as a checklist, and pictures it looks at appear as thumbnails you can click to zoom. Attachments have no size limit and whole folders can be dropped or picked; in the app, files are used in place, never copied.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "所有智能体现在都以清单显示步骤，智能体查看过的图片显示为缩略图，点击即可放大。附件不限大小，可拖入或选择整个文件夹；在应用中直接使用原文件，不再复制。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "すべてのエージェントが手順をチェックリストで表示し、エージェントが見た画像はクリックで拡大できるサムネイルになります。添付はサイズ無制限で、フォルダーごとドロップ・選択できます。アプリでは元のファイルをそのまま使い、コピーしません。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "모든 에이전트가 단계를 체크리스트로 보여 주고, 에이전트가 본 이미지는 클릭해 확대할 수 있는 썸네일로 표시됩니다. 첨부는 용량 제한이 없고 폴더째 끌어 놓거나 선택할 수 있으며, 앱에서는 원본 파일을 복사하지 않고 그대로 씁니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "Chaque agent affiche désormais ses étapes sous forme de liste, et les images qu’il consulte apparaissent en vignettes à agrandir d’un clic. Les pièces jointes n’ont plus de limite de taille et des dossiers entiers peuvent être déposés ou choisis ; dans l’app, les fichiers sont utilisés sur place, sans copie.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "Jeder Agent zeigt seine Schritte jetzt als Checkliste, und Bilder, die er ansieht, erscheinen als Vorschaubilder zum Vergrößern. Anhänge haben kein Größenlimit, ganze Ordner lassen sich ablegen oder auswählen; in der App werden Dateien direkt verwendet, nicht kopiert.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "Todos los agentes muestran ahora sus pasos como lista de verificación, y las imágenes que miran aparecen como miniaturas que se amplían con un clic. Los adjuntos no tienen límite de tamaño y se pueden soltar o elegir carpetas enteras; en la app los archivos se usan en su sitio, sin copiarlos.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "Todos os agentes agora mostram as etapas como checklist, e as imagens que eles veem aparecem como miniaturas que ampliam com um clique. Anexos não têm limite de tamanho e pastas inteiras podem ser soltas ou escolhidas; no app, os arquivos são usados no lugar, sem cópia.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "เอเจนต์ทุกตัวแสดงขั้นตอนเป็นเช็กลิสต์ และรูปที่เอเจนต์ดูจะแสดงเป็นภาพย่อที่คลิกเพื่อขยายได้ ไฟล์แนบไม่จำกัดขนาดและลากหรือเลือกทั้งโฟลเดอร์ได้ ในแอปจะใช้ไฟล์ต้นฉบับโดยตรงโดยไม่คัดลอก", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
