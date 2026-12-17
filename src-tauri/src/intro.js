(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Hết credit hay hết quota, ACVX đều tự chuyển chat sang tài khoản kế tiếp. Lượt Codex không còn bị kẹt sau khi xong, và mở lại ACVX sẽ thay backend còn chạy code cũ.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "Out of credits now switches the chat to the next account, like any quota limit. Codex turns no longer hang after finishing, and reopening ACVX replaces a backend running older code.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "额度或积分用尽时，ACVX 会自动切换到下一个账号。Codex 完成后不再卡住，重新打开 ACVX 会替换仍在运行旧代码的后台。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "クレジットやクォータが尽きると次のアカウントに自動で切り替わります。Codex の完了後に止まらなくなり、ACVX を開き直すと古いバックエンドを置き換えます。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "크레딧이나 할당량이 소진되면 다음 계정으로 자동 전환합니다. Codex가 끝난 뒤 멈추지 않으며, ACVX를 다시 열면 이전 코드의 백엔드를 교체합니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "À court de crédits ou de quota, ACVX passe au compte suivant. Codex ne reste plus bloqué après la fin, et rouvrir ACVX remplace un backend obsolète.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "Bei fehlenden Credits oder erschöpftem Kontingent wechselt ACVX zum nächsten Konto. Codex hängt nach dem Ende nicht mehr, und ein Neustart ersetzt ein veraltetes Backend.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "Sin créditos o sin cuota, ACVX pasa a la siguiente cuenta. Codex ya no se queda bloqueado al terminar y reabrir ACVX reemplaza un backend obsoleto.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "Sem créditos ou cota, o ACVX passa para a próxima conta. O Codex não trava mais ao terminar e reabrir o ACVX substitui um backend desatualizado.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "เมื่อเครดิตหรือโควตาหมด ACVX จะสลับไปบัญชีถัดไปอัตโนมัติ Codex ไม่ค้างหลังทำงานเสร็จ และการเปิด ACVX ใหม่จะแทนที่แบ็กเอนด์ที่ใช้โค้ดเก่า", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
