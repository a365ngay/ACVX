(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "ACVX 2.1.6, bản sửa lỗi quan trọng; nên cập nhật. Chat còn tin chưa ghi được xuống đĩa thì không xoá được, nên tin không bị mất. Tin của một lượt được ghi vào chat đủ cả hoặc không có gì.\nGói chuyển sang máy khác luôn khớp giữa các chat.\nMới: Bản tin hằng ngày trong Bảng việc cho biết việc chờ bạn, việc lỗi và số lượt đã xong. Mặc định tắt, không dùng AI và không gửi gì đi.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "ACVX 2.1.6, an important release of fixes; please update. A chat with messages that could not be saved to disk yet cannot be deleted, so nothing is lost. The messages of one turn are written to the chat all together or not at all.\nA package for another computer always has all chats as they were at one moment.\nNew: the Daily brief on the Board tells what waits for you, what failed and how many turns were done. It is off by default, uses no AI and sends nothing.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "ACVX 2.1.6，重要的修复版本，建议更新。如果聊天中还有未能保存到磁盘的消息，则无法删除该聊天，因此不会丢失消息。同一轮的消息要么全部写入聊天，要么都不写入。\n转移到其他电脑的数据包始终保存所有聊天在同一时刻的状态。\n新增：任务面板中的“每日简报”会显示等待您处理的事项、失败的事项和已完成的轮次数。默认关闭，不使用 AI，也不发送任何内容。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "ACVX 2.1.6 は重要な修正版です。更新をおすすめします。ディスクにまだ保存できていないメッセージがあるチャットは削除できないため、メッセージは失われません。1つのターンのメッセージは、すべて書き込まれるか、まったく書き込まれないかのどちらかです。\n別のパソコンへ移すパッケージには、常に同じ時点のすべてのチャットが入ります。\n新機能：ボードの「毎日のまとめ」で、対応待ち、失敗、完了したターン数がわかります。初期設定はオフで、AI は使わず、何も送信しません。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "ACVX 2.1.6은 중요한 수정 버전이므로 업데이트를 권장합니다. 아직 디스크에 저장하지 못한 메시지가 있는 채팅은 삭제할 수 없으므로 메시지가 사라지지 않습니다. 한 턴의 메시지는 모두 기록되거나 전혀 기록되지 않습니다.\n다른 컴퓨터로 옮기는 패키지에는 항상 같은 시점의 모든 채팅이 들어갑니다.\n새 기능: 작업 보드의 “일일 브리핑”이 응답을 기다리는 일, 실패한 일, 완료된 턴 수를 알려 줍니다. 기본값은 꺼짐이며 AI를 사용하지 않고 아무것도 전송하지 않습니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "ACVX 2.1.6, une version de corrections importante ; la mise à jour est conseillée. Une discussion dont des messages n’ont pas encore pu être enregistrés sur le disque ne peut pas être supprimée : rien n’est perdu. Les messages d’un tour sont écrits tous ensemble ou pas du tout.\nUn paquet destiné à un autre ordinateur contient toujours toutes les discussions telles qu’elles étaient au même moment.\nNouveau : le « Bilan quotidien » du Tableau indique ce qui vous attend, ce qui a échoué et le nombre de tours terminés. Désactivé par défaut, sans IA et sans aucun envoi.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "ACVX 2.1.6 ist eine wichtige Fehlerbehebung; bitte aktualisieren. Ein Chat mit Nachrichten, die noch nicht auf die Festplatte geschrieben werden konnten, lässt sich nicht löschen, sodass nichts verloren geht. Die Nachrichten eines Durchgangs kommen alle zusammen in den Chat oder gar nicht.\nEin Paket für einen anderen Computer enthält immer alle Chats vom selben Zeitpunkt.\nNeu: Die „Tagesübersicht“ in der Übersicht zeigt, was auf Sie wartet, was fehlgeschlagen ist und wie viele Durchgänge fertig wurden. Standardmäßig aus, ohne KI, und es wird nichts gesendet.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "ACVX 2.1.6, una versión de correcciones importante; se recomienda actualizar. Un chat con mensajes que aún no se han podido guardar en el disco no se puede eliminar, así que no se pierde nada. Los mensajes de un turno se escriben en el chat todos juntos o no se escribe ninguno.\nUn paquete para otro ordenador contiene siempre todos los chats tal como estaban en un mismo momento.\nNuevo: el «Resumen diario» del Tablero indica lo que le espera, lo que falló y cuántos turnos terminaron. Está desactivado de forma predeterminada, no usa IA y no envía nada.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "ACVX 2.1.6, uma versão de correções importante; recomendamos atualizar. Um chat com mensagens que ainda não puderam ser salvas no disco não pode ser excluído, então nada se perde. As mensagens de um turno são gravadas no chat todas juntas ou nenhuma é gravada.\nUm pacote para outro computador contém sempre todos os chats como estavam no mesmo momento.\nNovo: o “Resumo diário” no Quadro mostra o que espera por você, o que falhou e quantos turnos terminaram. Vem desativado por padrão, não usa IA e não envia nada.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ACVX 2.1.6 เป็นรุ่นแก้ไขข้อผิดพลาดที่สำคัญ แนะนำให้อัปเดต แชตที่ยังมีข้อความซึ่งบันทึกลงดิสก์ไม่ได้จะลบไม่ได้ จึงไม่มีข้อความสูญหาย ข้อความของหนึ่งรอบจะถูกเขียนลงแชตครบทั้งหมดหรือไม่เขียนเลย\nแพ็กเกจสำหรับย้ายไปคอมพิวเตอร์เครื่องอื่นมีทุกแชต ณ เวลาเดียวกันเสมอ\nใหม่: “สรุปประจำวัน” ในบอร์ดงานบอกว่ามีอะไรรอคุณ อะไรล้มเหลว และเสร็จไปกี่รอบ ค่าเริ่มต้นคือปิด ไม่ใช้ AI และไม่ส่งข้อมูลใด", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
