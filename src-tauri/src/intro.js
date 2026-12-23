(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "ACVX 2.1. Việc bạn chưa yêu cầu thì không được làm: lượt bị ngắt giữa chừng sẽ hỏi bạn trước khi làm lại một bước có thể đã thay đổi gì đó, và bấm Dừng lúc agent còn đang khởi động cũng được tính.\nKho hoàn tác chỉ được dọn sau khi bạn xem trước và đồng ý. “Tự dọn mỗi ngày” nay tắt cho tới khi bạn bật trong Cài đặt, và ba thay đổi mới nhất của mỗi dự án luôn được giữ.\nMới có “Bản sao nội dung chat” trong Cài đặt, để lấy lại chat khi tệp của nó bị hỏng hoặc mất. Mục này tắt cho tới khi bạn bật.\nNhập lịch sử từ máy khác: cả file được kiểm trước, chat đi hai hướng thì giữ cả hai bản, và không mang theo quyền.\nKết quả kiểm tra ghi đạt, đạt một phần hoặc không đạt theo cùng một quy tắc ở mọi nơi. Quy trình và nhóm agent nay nằm trong mục “Nâng cao” của khung chat.\nTrên Windows, Cài đặt thêm được “Điều khiển desktop” cho agent, và hỏi bạn trước.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "ACVX 2.1. Nothing is done that you did not ask for: a turn that was cut off asks before it repeats a step that may have changed something, and Stop counts even while the agent is still starting.\nThe undo store is cleared only after you have seen what goes and agreed. “Clear automatically every day” is now off until you turn it on in Settings, and the three latest changes of each project always stay.\nNew: “Copies of your chats” in Settings brings back a chat whose file is damaged or gone. It is off until you turn it on.\nTaking in a history from another computer checks the whole file first, keeps both copies when a chat went two ways, and brings no permissions.\nA check says passed, partly passed or failed by one rule everywhere. Workflows and agent teams are now under “Advanced” in the chat panel.\nOn Windows, Settings can add “Desktop control” for agents, and asks you first.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "ACVX 2.1。你没有要求的事不会被执行：被中断的对话在重做可能已造成更改的步骤之前会先询问你；智能体还在启动时按下停止同样有效。\n撤销存储只有在你查看将被清理的内容并同意后才会清理。“每天自动清理”现在默认关闭，需在设置中开启；每个项目最近的三次更改始终保留。\n新增：设置中的“聊天内容副本”，可在聊天文件损坏或丢失时找回聊天。开启之前处于关闭状态。\n从另一台电脑导入历史记录时会先检查整个文件；同一聊天走向两个方向时两份都保留，并且不带入任何权限。\n检查结果在各处按同一规则显示为通过、部分通过或未通过。工作流和智能体团队现在位于聊天面板的“高级”中。\n在 Windows 上，可在设置中为智能体添加“桌面控制”，添加前会先询问你。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "ACVX 2.1。頼んでいないことは行いません。途中で中断されたターンは、何かを変更した可能性のあるステップをやり直す前に確認します。エージェントの起動中に押した停止も有効です。\n取り消し用の保存領域は、何が消えるかを確認して同意した後にだけ整理されます。「毎日自動で整理」は設定でオンにするまでオフになり、各プロジェクトの最新3件の変更は常に残ります。\n新機能：設定の「チャット内容のコピー」で、ファイルが壊れたり失われたりしたチャットを復元できます。オンにするまでオフです。\n別のパソコンから履歴を取り込むときは、まずファイル全体を検査します。チャットが2通りに分かれていた場合は両方を残し、権限は持ち込みません。\nチェック結果は、どこでも同じ基準で「合格」「一部合格」「不合格」と表示されます。ワークフローとエージェントチームは、チャットパネルの「詳細設定」に移りました。\nWindows では、設定からエージェント用の「デスクトップ操作」を追加できます。追加の前に確認します。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "ACVX 2.1. 요청하지 않은 일은 하지 않습니다. 중간에 끊긴 턴은 무언가를 변경했을 수 있는 단계를 다시 실행하기 전에 먼저 묻고, 에이전트가 아직 시작 중일 때 누른 중지도 적용됩니다.\n실행 취소 저장소는 무엇이 지워지는지 확인하고 동의한 뒤에만 정리됩니다. “매일 자동 정리”는 이제 설정에서 켤 때까지 꺼져 있으며, 각 프로젝트의 최근 변경 3개는 항상 남습니다.\n새 기능: 설정의 “채팅 내용 사본”으로 파일이 손상되거나 사라진 채팅을 되살릴 수 있습니다. 켤 때까지 꺼져 있습니다.\n다른 컴퓨터의 기록을 가져올 때 먼저 파일 전체를 검사하고, 채팅이 두 갈래로 나뉜 경우 둘 다 보관하며, 권한은 가져오지 않습니다.\n확인 결과는 어디서나 같은 기준으로 통과, 일부 통과, 실패로 표시됩니다. 워크플로와 에이전트 팀은 이제 채팅 패널의 “고급”에 있습니다.\nWindows에서는 설정에서 에이전트용 “데스크톱 제어”를 추가할 수 있으며, 추가하기 전에 먼저 묻습니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "ACVX 2.1. Rien n’est fait sans que vous l’ayez demandé : un tour interrompu vous demande avant de refaire une étape qui a pu modifier quelque chose, et Arrêter compte même pendant que l’agent démarre encore.\nLes points d’annulation ne sont nettoyés qu’après que vous avez vu ce qui part et donné votre accord. « Nettoyer automatiquement chaque jour » reste désactivé tant que vous ne l’activez pas dans les Paramètres, et les trois dernières modifications de chaque projet sont toujours gardées.\nNouveau : « Copies de vos discussions », dans les Paramètres, permet de retrouver une discussion dont le fichier est abîmé ou perdu. Désactivé tant que vous ne l’activez pas.\nL’import d’un historique venu d’un autre ordinateur vérifie d’abord tout le fichier, garde les deux copies quand une discussion a pris deux chemins et n’apporte aucune autorisation.\nUne vérification indique validé, partiellement validé ou échoué selon la même règle partout. Les processus et les équipes d’agents se trouvent maintenant sous « Avancé », dans le panneau de discussion.\nSous Windows, les Paramètres peuvent ajouter le « Contrôle du bureau » pour les agents, après vous avoir demandé.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "ACVX 2.1. Nichts wird getan, worum Sie nicht gebeten haben: Ein unterbrochener Durchgang fragt, bevor er einen Schritt wiederholt, der schon etwas geändert haben kann, und Stopp zählt auch, während der Agent noch startet.\nDer Rückgängig-Speicher wird erst aufgeräumt, nachdem Sie gesehen haben, was wegfällt, und zugestimmt haben. „Täglich automatisch aufräumen“ ist jetzt aus, bis Sie es in den Einstellungen einschalten, und die drei neuesten Änderungen jedes Projekts bleiben immer erhalten.\nNeu: „Kopien Ihrer Chats“ in den Einstellungen holt einen Chat zurück, dessen Datei beschädigt oder verschwunden ist. Aus, bis Sie es einschalten.\nBeim Übernehmen eines Verlaufs von einem anderen Computer wird zuerst die ganze Datei geprüft; ging ein Chat zwei Wege, bleiben beide Fassungen, und Berechtigungen werden nicht übernommen.\nEine Prüfung meldet überall nach derselben Regel bestanden, teilweise bestanden oder nicht bestanden. Abläufe und Agententeams stehen jetzt unter „Erweitert“ im Chat-Bereich.\nUnter Windows können die Einstellungen die „Desktop-Steuerung“ für Agenten hinzufügen und fragen Sie vorher.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "ACVX 2.1. No se hace nada que no hayas pedido: un turno interrumpido pregunta antes de repetir un paso que pudo haber cambiado algo, y Detener cuenta aunque el agente todavía esté arrancando.\nLos puntos para deshacer solo se limpian después de que veas qué se va y lo aceptes. «Limpiar automáticamente cada día» ahora está desactivado hasta que lo actives en Ajustes, y los tres últimos cambios de cada proyecto siempre se conservan.\nNovedad: «Copias de tus chats», en Ajustes, recupera un chat cuyo archivo está dañado o se perdió. Desactivado hasta que lo actives.\nAl importar un historial de otro equipo se comprueba primero todo el archivo; si un chat siguió dos caminos se guardan las dos copias, y no se trae ningún permiso.\nUna comprobación indica aprobado, aprobado en parte o fallido con la misma regla en todas partes. Los flujos de trabajo y los equipos de agentes están ahora en «Avanzado», en el panel del chat.\nEn Windows, Ajustes puede añadir el «Control del escritorio» para los agentes, y te pregunta antes.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "ACVX 2.1. Nada é feito sem você pedir: um turno interrompido pergunta antes de repetir uma etapa que pode ter alterado algo, e Parar vale mesmo enquanto o agente ainda está iniciando.\nOs pontos de desfazer só são limpos depois que você vê o que sai e concorda. “Limpar automaticamente todos os dias” agora fica desativado até você ativar nas Configurações, e as três últimas alterações de cada projeto sempre ficam.\nNovidade: “Cópias das suas conversas”, nas Configurações, recupera um chat cujo arquivo foi danificado ou perdido. Desativado até você ativar.\nAo importar um histórico de outro computador, o arquivo inteiro é verificado primeiro; se um chat seguiu dois caminhos, as duas cópias ficam, e nenhuma permissão é trazida.\nUma verificação indica aprovado, aprovado em parte ou reprovado pela mesma regra em todo lugar. Os fluxos de trabalho e as equipes de agentes agora ficam em “Avançado”, no painel do chat.\nNo Windows, as Configurações podem adicionar o “Controle da área de trabalho” para os agentes, e perguntam antes.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ACVX 2.1 สิ่งที่คุณไม่ได้สั่งจะไม่ถูกทำ: รอบการทำงานที่ถูกตัดกลางคันจะถามคุณก่อนทำซ้ำขั้นตอนที่อาจเปลี่ยนแปลงบางอย่างไปแล้ว และการกดหยุดขณะที่เอเจนต์ยังเริ่มทำงานอยู่ก็มีผล\nที่เก็บจุดย้อนกลับจะถูกล้างหลังจากคุณดูสิ่งที่จะถูกลบและตกลงแล้วเท่านั้น “ล้างอัตโนมัติทุกวัน” ตอนนี้ปิดอยู่จนกว่าคุณจะเปิดในการตั้งค่า และการเปลี่ยนแปลงล่าสุดสามครั้งของแต่ละโปรเจกต์จะถูกเก็บไว้เสมอ\nใหม่: “สำเนาเนื้อหาแชท” ในการตั้งค่า ใช้กู้แชตที่ไฟล์เสียหายหรือหายไป ปิดอยู่จนกว่าคุณจะเปิด\nการนำเข้าประวัติจากคอมพิวเตอร์เครื่องอื่นจะตรวจทั้งไฟล์ก่อน เก็บทั้งสองฉบับเมื่อแชตเดียวกันแยกไปสองทาง และไม่นำสิทธิ์ใดเข้ามา\nผลการตรวจสอบแสดงว่า ผ่าน ผ่านบางส่วน หรือไม่ผ่าน ตามเกณฑ์เดียวกันทุกที่ เวิร์กโฟลว์และทีมเอเจนต์ย้ายไปอยู่ใน “ขั้นสูง” ของแผงแชต\nบน Windows การตั้งค่าเพิ่ม “ควบคุมเดสก์ท็อป” ให้เอเจนต์ได้ โดยจะถามคุณก่อน", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
