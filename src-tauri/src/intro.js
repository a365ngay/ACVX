(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "ACVX 2.1.3, bản sửa lỗi quan trọng; nên cập nhật. Khi hai ACVX dùng chung dữ liệu và một bên bấm Thử lại hoặc Sửa, tin vừa ghi không còn bị mất. Tin chưa ghi được thì ACVX giữ lại và ghi sau.\nGỡ rồi bật lại “Điều khiển desktop” thì agent đang chạy từ trước không dùng tiếp được; quyền mới có hiệu lực từ tin nhắn kế tiếp.\nTrên macOS và Linux, ACVX không còn bị kẹt khi thoát. Một lỗi lúc thoát cũng không còn làm mất lịch sử đang chờ ghi.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "ACVX 2.1.3, an important release of fixes; please update. When two ACVX share the same data and one of them uses Retry or Edit, a message just written is no longer lost. What cannot be written yet is kept and written later.\nWhen you remove “Desktop control” and turn it on again, an agent that was already running cannot go on with it; the new permission counts from your next message.\nOn macOS and Linux, ACVX no longer gets stuck when it quits. A fault while quitting no longer loses history that was waiting to be written.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "ACVX 2.1.3，重要的修复版本，建议更新。两个 ACVX 使用同一份数据、其中一个执行“重试”或“编辑”时，刚写入的消息不再丢失。暂时无法写入的内容会保留，稍后再写入。\n移除“桌面控制”后重新开启时，之前已在运行的代理不能继续使用它；新权限从你的下一条消息起生效。\n在 macOS 和 Linux 上，ACVX 退出时不再卡住。退出时的错误也不再导致等待写入的历史记录丢失。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "ACVX 2.1.3 は重要な修正版です。更新をおすすめします。2 つの ACVX が同じデータを使い、一方で「再試行」または「編集」をしたとき、書き込まれたばかりのメッセージが失われなくなりました。まだ書き込めない内容は保持し、後で書き込みます。\n「デスクトップ操作」を削除して再びオンにした場合、すでに動いていたエージェントは引き続き使うことができません。新しい許可は次のメッセージから有効です。\nmacOS と Linux で、終了時に ACVX が固まらなくなりました。終了時のエラーで、書き込み待ちの履歴が失われることもなくなりました。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "ACVX 2.1.3은 중요한 수정 버전이므로 업데이트를 권장합니다. 두 ACVX가 같은 데이터를 쓰는 중에 한쪽에서 “다시 시도”나 “편집”을 해도 방금 기록된 메시지가 더 이상 사라지지 않습니다. 아직 기록할 수 없는 내용은 보관했다가 나중에 기록합니다.\n“데스크톱 제어”를 제거했다가 다시 켜면 이미 실행 중이던 에이전트는 계속 사용할 수 없습니다. 새 권한은 다음 메시지부터 적용됩니다.\nmacOS와 Linux에서 ACVX가 종료할 때 더 이상 멈추지 않습니다. 종료 중 오류가 나도 기록을 기다리던 내용이 사라지지 않습니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "ACVX 2.1.3, une version de corrections importante ; la mise à jour est conseillée. Quand deux ACVX partagent les mêmes données et que l’un utilise Réessayer ou Modifier, un message qui vient d’être écrit n’est plus perdu. Ce qui ne peut pas encore être écrit est gardé et écrit plus tard.\nSi vous retirez le « Contrôle du bureau » puis le réactivez, un agent déjà en cours ne peut plus s’en servir ; la nouvelle autorisation vaut à partir de votre prochain message.\nSous macOS et Linux, ACVX ne reste plus bloqué en quittant. Une erreur à ce moment ne fait plus perdre l’historique en attente d’écriture.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "ACVX 2.1.3 ist eine wichtige Fehlerbehebung; bitte aktualisieren. Wenn zwei ACVX dieselben Daten nutzen und eines davon „Erneut versuchen“ oder „Bearbeiten“ ausführt, geht eine gerade geschriebene Nachricht nicht mehr verloren. Was noch nicht geschrieben werden kann, wird aufbewahrt und später geschrieben.\nWenn Sie die „Desktop-Steuerung“ entfernen und wieder einschalten, kann ein bereits laufender Agent sie nicht weiter nutzen; die neue Erlaubnis gilt ab Ihrer nächsten Nachricht.\nUnter macOS und Linux bleibt ACVX beim Beenden nicht mehr hängen. Ein Fehler beim Beenden lässt auch keinen Verlauf mehr verloren gehen, der noch geschrieben werden sollte.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "ACVX 2.1.3, una versión de correcciones importante; se recomienda actualizar. Cuando dos ACVX comparten los mismos datos y uno usa Reintentar o Editar, ya no se pierde un mensaje recién escrito. Lo que aún no se puede escribir se conserva y se escribe después.\nSi quita el «Control del escritorio» y vuelve a activarlo, un agente que ya estaba en marcha no puede seguir usándolo; el nuevo permiso vale desde su próximo mensaje.\nEn macOS y Linux, ACVX ya no se queda bloqueado al salir. Un error al salir tampoco hace perder el historial que esperaba escribirse.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "ACVX 2.1.3, uma versão de correções importante; recomendamos atualizar. Quando dois ACVX usam os mesmos dados e um deles usa Tentar novamente ou Editar, uma mensagem recém-gravada não se perde mais. O que ainda não pode ser gravado é guardado e gravado depois.\nAo remover o “Controle da área de trabalho” e ativá-lo de novo, um agente que já estava em execução não pode continuar a usá-lo; a nova permissão vale a partir da sua próxima mensagem.\nNo macOS e no Linux, o ACVX não trava mais ao sair. Um erro ao sair também não faz mais perder o histórico que esperava ser gravado.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ACVX 2.1.3 เป็นรุ่นแก้ไขข้อผิดพลาดที่สำคัญ แนะนำให้อัปเดต เมื่อ ACVX สองตัวใช้ข้อมูลชุดเดียวกันและตัวหนึ่งใช้ “ลองอีกครั้ง” หรือ “แก้ไข” ข้อความที่เพิ่งเขียนจะไม่หายอีก ส่วนที่ยังเขียนไม่ได้จะถูกเก็บไว้แล้วเขียนภายหลัง\nหากนำ “การควบคุมเดสก์ท็อป” ออกแล้วเปิดใหม่ เอเจนต์ที่ทำงานอยู่ก่อนแล้วจะใช้ต่อไม่ได้ สิทธิ์ใหม่มีผลตั้งแต่ข้อความถัดไปของคุณ\nบน macOS และ Linux ACVX จะไม่ค้างเมื่อปิดอีก และข้อผิดพลาดขณะปิดจะไม่ทำให้ประวัติที่รอเขียนหายไป", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
