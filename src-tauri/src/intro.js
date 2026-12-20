(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Thẻ xin phép của Claude giờ hiện cả nội dung sẽ sửa trước khi bạn duyệt. Nếu từ chối làm Codex dừng cả lượt, thẻ sẽ báo trước. Bước bạn từ chối hiện là “bị từ chối”, không còn là lỗi. Chat luôn ở cuối khi có thẻ mới hoặc khi ô nhập cao lên, và dùng tốt hơn ở mức phóng to 200%.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "Claude’s permission cards now show the change itself before you allow it. When a denial would end Codex’s whole turn, the card says so first. A step you refused is shown as refused, not as an error. The chat stays at the end when a new card arrives or the message box grows, and it works better at 200% zoom.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "Claude 的权限卡片现在会在您允许之前显示具体的修改内容。如果拒绝会让 Codex 结束整个轮次，卡片会事先说明。您拒绝的步骤会显示为“被拒绝”，而不是错误。出现新卡片或输入框变高时，聊天会保持在底部；在 200% 缩放下也更好用。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "Claude の許可カードに、許可する前に変更内容そのものが表示されるようになりました。拒否すると Codex のターン全体が終わる場合は、カードで事前に知らせます。拒否したステップはエラーではなく「拒否」と表示されます。新しいカードが届いたときや入力欄が高くなったときもチャットは末尾に留まり、200% の拡大表示でも使いやすくなりました。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "Claude의 권한 카드에 허용하기 전 변경 내용이 직접 표시됩니다. 거부하면 Codex의 턴 전체가 끝나는 경우 카드가 미리 알려 줍니다. 거부한 단계는 오류가 아니라 ‘거부됨’으로 표시됩니다. 새 카드가 오거나 입력란이 커져도 채팅은 맨 아래에 머물며, 200% 확대에서도 더 편하게 사용할 수 있습니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "Les cartes d’autorisation de Claude montrent désormais la modification elle-même avant votre accord. Si un refus met fin à tout le tour de Codex, la carte le signale d’abord. Une étape refusée est affichée comme refusée, et non comme une erreur. Le chat reste en bas quand une carte arrive ou que la zone de saisie grandit, et il s’utilise mieux avec un zoom de 200 %.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "Die Berechtigungskarten von Claude zeigen jetzt die Änderung selbst, bevor Sie sie erlauben. Wenn eine Ablehnung den ganzen Durchgang von Codex beendet, sagt die Karte das vorher. Ein abgelehnter Schritt erscheint als abgelehnt, nicht als Fehler. Der Chat bleibt am Ende, wenn eine neue Karte kommt oder das Eingabefeld wächst, und lässt sich bei 200 % Zoom besser bedienen.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "Las tarjetas de permiso de Claude muestran ahora el propio cambio antes de que lo permitas. Si un rechazo termina todo el turno de Codex, la tarjeta lo avisa antes. Un paso que rechazaste aparece como rechazado, no como error. El chat se mantiene al final cuando llega una tarjeta o crece el cuadro de mensaje, y funciona mejor con un zoom del 200 %.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "Os cartões de permissão do Claude agora mostram a própria alteração antes de você permitir. Quando uma recusa encerra todo o turno do Codex, o cartão avisa antes. Uma etapa recusada aparece como recusada, não como erro. O chat fica no final quando chega um novo cartão ou a caixa de mensagem cresce, e funciona melhor com zoom de 200%.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "การ์ดขออนุญาตของ Claude แสดงเนื้อหาที่จะแก้ไขก่อนที่คุณจะอนุญาต หากการปฏิเสธจะทำให้ Codex จบทั้งรอบ การ์ดจะแจ้งล่วงหน้า ขั้นตอนที่คุณปฏิเสธจะแสดงว่าถูกปฏิเสธ ไม่ใช่ข้อผิดพลาด แชตจะอยู่ท้ายสุดเมื่อมีการ์ดใหม่หรือเมื่อช่องข้อความสูงขึ้น และใช้งานได้ดีขึ้นเมื่อซูม 200%", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
