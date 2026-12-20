(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Trên macOS, xoá, hoàn tác, đổi tên và đổi API key đã dùng được trong cửa sổ ACVX. Trên macOS và Linux, thẻ xin phép hiện ngay khi agent cần bạn. Chat luôn đứng ở cuối sau khi trả lời xong. Trên Windows, thêm tài khoản đầu tiên khi máy chưa có CLI không còn bị treo. Bản sao của đội lưu lại thay đổi trước khi bị xoá. Nếu ACVX bị tắt giữa lượt, các tệp agent đã sửa vẫn hiện lại và hoàn tác được.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "On macOS, deleting, undoing, renaming and changing an API key now work in the ACVX window. On macOS and Linux, permission cards appear as soon as an agent needs you. The chat stays at its end once a reply is done. On Windows, adding your first account no longer hangs when its CLI is not installed yet. Team copies save their changes before they are deleted. If ACVX is closed during a turn, the files the agent had changed are shown again and can be undone.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "在 macOS 上，ACVX 窗口中的删除、撤销、重命名和更换 API 密钥现在可以正常使用。在 macOS 和 Linux 上，代理需要您时权限卡片会立即显示。回复完成后，聊天会停留在底部。在 Windows 上，尚未安装 CLI 时添加第一个账户不再卡住。团队副本在删除前会先保存更改。如果 ACVX 在轮次进行中被关闭，代理已修改的文件会重新显示，并且可以撤销。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "macOS の ACVX ウィンドウで、削除、元に戻す、名前の変更、API キーの変更が使えるようになりました。macOS と Linux では、エージェントが確認を必要とするとすぐに許可カードが表示されます。返信が終わってもチャットは末尾に留まります。Windows では、CLI が未インストールのまま最初のアカウントを追加しても止まらなくなりました。チームのコピーは、削除される前に変更を保存します。ターンの途中で ACVX が終了しても、エージェントが変更したファイルは再び表示され、元に戻せます。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "macOS의 ACVX 창에서 삭제, 실행 취소, 이름 변경, API 키 변경이 이제 작동합니다. macOS와 Linux에서는 에이전트가 확인을 필요로 하면 권한 카드가 바로 나타납니다. 답변이 끝나면 채팅은 맨 아래에 머뭅니다. Windows에서는 CLI가 아직 설치되지 않은 상태로 첫 계정을 추가해도 더 이상 멈추지 않습니다. 팀 복사본은 삭제되기 전에 변경 내용을 저장합니다. 턴 도중 ACVX가 종료되어도 에이전트가 변경한 파일이 다시 표시되며 실행 취소할 수 있습니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "Sur macOS, supprimer, annuler, renommer et changer une clé API fonctionnent maintenant dans la fenêtre d’ACVX. Sur macOS et Linux, les cartes d’autorisation s’affichent dès qu’un agent a besoin de vous. Le chat reste en bas une fois la réponse terminée. Sur Windows, l’ajout du premier compte ne se bloque plus quand sa CLI n’est pas encore installée. Les copies d’équipe enregistrent leurs modifications avant d’être supprimées. Si ACVX est fermé pendant un échange, les fichiers modifiés par l’agent réapparaissent et peuvent être rétablis.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "Unter macOS funktionieren Löschen, Rückgängigmachen, Umbenennen und das Ändern eines API-Schlüssels jetzt im ACVX-Fenster. Unter macOS und Linux erscheinen Berechtigungskarten sofort, wenn ein Agent Sie braucht. Der Chat bleibt nach einer fertigen Antwort am Ende. Unter Windows hängt das Hinzufügen des ersten Kontos nicht mehr, wenn dessen CLI noch nicht installiert ist. Team-Kopien sichern ihre Änderungen, bevor sie gelöscht werden. Wird ACVX während eines Durchgangs beendet, werden die vom Agenten geänderten Dateien wieder angezeigt und lassen sich zurücksetzen.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "En macOS, eliminar, deshacer, cambiar el nombre y cambiar una clave de API ya funcionan en la ventana de ACVX. En macOS y Linux, las tarjetas de permiso aparecen en cuanto un agente te necesita. El chat se queda al final cuando termina la respuesta. En Windows, añadir la primera cuenta ya no se bloquea si su CLI aún no está instalada. Las copias del equipo guardan sus cambios antes de eliminarse. Si ACVX se cierra durante un turno, los archivos que cambió el agente vuelven a mostrarse y se pueden deshacer los cambios.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "No macOS, excluir, desfazer, renomear e trocar uma chave de API agora funcionam na janela do ACVX. No macOS e no Linux, os cartões de permissão aparecem assim que um agente precisa de você. O chat fica no final quando a resposta termina. No Windows, adicionar a primeira conta não trava mais quando a CLI ainda não está instalada. As cópias da equipe salvam suas alterações antes de serem excluídas. Se o ACVX for fechado durante um turno, os arquivos alterados pelo agente aparecem de novo e podem ser desfeitos.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "บน macOS การลบ เลิกทำ เปลี่ยนชื่อ และเปลี่ยนคีย์ API ใช้งานได้แล้วในหน้าต่าง ACVX บน macOS และ Linux การ์ดขออนุญาตจะแสดงทันทีเมื่อเอเจนต์ต้องการคุณ แชตจะอยู่ท้ายสุดเมื่อตอบเสร็จ บน Windows การเพิ่มบัญชีแรกจะไม่ค้างอีกเมื่อยังไม่ได้ติดตั้ง CLI สำเนาของทีมจะบันทึกการเปลี่ยนแปลงก่อนถูกลบ หาก ACVX ถูกปิดระหว่างรอบ ไฟล์ที่เอเจนต์แก้ไขจะแสดงอีกครั้งและเลิกทำได้", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
