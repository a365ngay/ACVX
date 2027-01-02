(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "ACVX 2.6.0. Bảng việc cho thấy mỗi nhóm agent đang làm gì, task nào bị chặn và vì sao. Nhóm có thể làm trong bản sao, chạy kiểm tra rồi chờ bạn duyệt (mặc định tắt), và làm tiếp từ chỗ bị ngắt.\nMới trong mỗi chat: danh sách nghiệm thu, và chuyển việc sang agent khác kèm bản bàn giao. Lượt đầu sau một lúc nghỉ bắt đầu nhanh hơn.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "ACVX 2.6.0. The Board shows what each agent team is doing, which task is blocked and why. A team can work in a copy, run your check and wait for your approval (off by default), and goes on where it was cut off.\nNew in every chat: a list of what the work has to do, and handing it to another agent with a brief. The first turn after a break starts sooner.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "ACVX 2.6.0。任务看板显示每个 agent 团队在做什么、哪个任务被阻塞及原因。团队可以在副本中工作、运行检查并等待您批准（默认关闭），中断后可从原处继续。\n每个聊天新增：验收清单，以及附交接说明移交给另一个 agent。休息后的第一轮启动更快。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "ACVX 2.6.0。ボードに各 agent チームの作業内容、止まっているタスクとその理由が表示されます。チームはコピーで作業し、検査して承認を待つことができ（初期状態はオフ）、中断した所から再開します。\n各チャットの新機能：受け入れ確認の一覧と、引き継ぎメモ付きで別の agent に渡す機能。休憩後の最初のターンが早く始まります。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "ACVX 2.6.0. 보드에서 각 agent 팀이 하는 일과 막힌 작업, 그 이유를 볼 수 있습니다. 팀은 복사본에서 작업하고 검사한 뒤 승인을 기다릴 수 있으며(기본값 꺼짐), 끊긴 곳부터 이어서 합니다.\n모든 채팅의 새 기능: 인수 확인 목록, 인계 내용과 함께 다른 agent에게 넘기기. 쉬었다가 보내는 첫 턴이 더 빨리 시작됩니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "ACVX 2.6.0. Le tableau montre ce que fait chaque équipe d’agents, quelle tâche est bloquée et pourquoi. Une équipe peut travailler dans une copie, lancer le contrôle et attendre votre accord (désactivé par défaut) ; elle reprend là où elle a été coupée.\nNouveau dans chaque discussion : la liste de recette et le passage à un autre agent avec une note. Le premier tour après une pause démarre plus vite.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "ACVX 2.6.0. Die Übersicht zeigt, was jedes Agententeam tut, welche Aufgabe blockiert ist und warum. Ein Team kann in einer Kopie arbeiten, prüfen und auf Ihre Freigabe warten (standardmäßig aus) und macht nach einem Abbruch dort weiter.\nNeu in jedem Chat: eine Abnahmeliste und die Übergabe an einen anderen Agenten. Die erste Runde nach einer Pause beginnt schneller.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "ACVX 2.6.0. El tablero muestra qué hace cada equipo de agentes, qué tarea está bloqueada y por qué. Un equipo puede trabajar en una copia, ejecutar la comprobación y esperar su aprobación (desactivado de forma predeterminada), y sigue donde se interrumpió.\nNuevo en cada chat: la lista de aceptación y pasar el trabajo a otro agente con un traspaso. El primer turno tras una pausa empieza antes.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "ACVX 2.6.0. O quadro mostra o que cada equipe de agentes faz, qual tarefa está bloqueada e por quê. Uma equipe pode trabalhar numa cópia, executar a verificação e aguardar sua aprovação (desativado por padrão), e continua de onde parou.\nNovo em cada chat: a lista de aceitação e a passagem para outro agente com um resumo. O primeiro turno após uma pausa começa mais rápido.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ACVX 2.6.0 กระดานงานแสดงว่าแต่ละทีม agent ทำอะไร งานใดติดขัดและเพราะอะไร ทีมทำงานในสำเนา ตรวจ แล้วรอคุณอนุมัติได้ (ปิดไว้เป็นค่าเริ่มต้น) และทำต่อจากจุดที่ถูกตัด\nใหม่ในทุกแชต: รายการตรวจรับ และการส่งต่องานให้ agent อื่นพร้อมบันทึก รอบแรกหลังพักเริ่มเร็วขึ้น", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
