(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Tin kèm tệp giờ vào ngay giữa lượt, không phải dừng agent; bấm Dừng thì phần đã làm vẫn còn trong lịch sử.", "Phản hồi nhanh hơn: Claude và Codex giữ phiên giữa các lượt; tệp đính kèm tới 100 MB.", "Đã hiểu"],
    en: ["What’s new?", "Messages with files now go in mid-turn, no need to stop the agent; stopping keeps what was done in the history.", "Faster replies: Claude and Codex keep their session between turns; attachments up to 100 MB.", "Got it"],
    zh: ["新功能", "带文件的消息现在可在回合进行中直接发送，无需停止代理；停止后已完成的内容仍保留在历史中。", "回复更快：Claude 和 Codex 在回合之间保持会话；附件最大 100 MB。", "知道了"],
    ja: ["新機能", "ファイル付きメッセージもターンの途中でそのまま送れるようになり、エージェントを止める必要がありません。停止しても進んだ内容は履歴に残ります。", "応答が速くなりました：Claude と Codex はターン間でセッションを保持します。添付ファイルは最大 100 MB。", "閉じる"],
    ko: ["새로운 기능", "파일이 첨부된 메시지도 이제 진행 중인 응답에 바로 들어가므로 에이전트를 멈출 필요가 없습니다. 중지해도 진행된 내용은 기록에 남습니다.", "더 빠른 응답: Claude와 Codex가 응답 사이에 세션을 유지합니다. 첨부 파일은 최대 100 MB.", "확인"],
    fr: ["Nouveautés", "Les messages avec fichiers entrent désormais en cours de tour, sans arrêter l’agent ; un arrêt garde le travail déjà fait dans l’historique.", "Réponses plus rapides : Claude et Codex gardent leur session entre les tours ; pièces jointes jusqu’à 100 Mo.", "Compris"],
    de: ["Was ist neu?", "Nachrichten mit Dateien gehen jetzt mitten im Durchlauf ein, ohne den Agenten zu stoppen; nach einem Stopp bleibt das bisher Erledigte im Verlauf.", "Schnellere Antworten: Claude und Codex behalten ihre Sitzung zwischen Durchläufen; Anhänge bis 100 MB.", "Verstanden"],
    es: ["Novedades", "Los mensajes con archivos ahora entran a mitad del turno, sin detener al agente; al detener, lo ya hecho queda en el historial.", "Respuestas más rápidas: Claude y Codex mantienen la sesión entre turnos; adjuntos de hasta 100 MB.", "Entendido"],
    pt: ["Novidades", "Mensagens com arquivos agora entram no meio da resposta, sem parar o agente; ao parar, o que já foi feito fica no histórico.", "Respostas mais rápidas: Claude e Codex mantêm a sessão entre as respostas; anexos de até 100 MB.", "Entendi"],
    th: ["มีอะไรใหม่", "ข้อความที่แนบไฟล์ส่งเข้าไประหว่างรอบได้ทันที ไม่ต้องหยุดเอเจนต์ และเมื่อกดหยุด งานที่ทำไปแล้วยังอยู่ในประวัติ", "ตอบเร็วขึ้น: Claude และ Codex เก็บเซสชันไว้ระหว่างรอบ แนบไฟล์ได้ถึง 100 MB", "เข้าใจแล้ว"],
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
