(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Bấm Dừng rồi gửi tin ngay giờ vẫn được trả lời, không còn bị “No response requested.” hay câu trả lời rỗng.", "Kéo thả tệp vào ô chat đã hoạt động lại trên bản desktop.", "Đã hiểu"],
    en: ["What’s new?", "Stopping a turn and sending right away now gets a real answer, no more “No response requested.” or empty replies.", "Dragging files onto the chat works again in the desktop app.", "Got it"],
    zh: ["新功能", "停止当前回合后立即发送消息，现在也会得到正常回复，不再出现 “No response requested.” 或空回复。", "桌面版再次支持将文件拖放到聊天中。", "知道了"],
    ja: ["新機能", "ターンを停止してすぐ送信しても、正しく返信されるようになりました（“No response requested.” や空の返信は出ません）。", "デスクトップ版でファイルをチャットにドラッグ＆ドロップできるようになりました。", "閉じる"],
    ko: ["새로운 기능", "응답을 중지한 뒤 바로 보내도 이제 제대로 답변합니다. “No response requested.”나 빈 답변이 더 이상 나오지 않습니다.", "데스크톱 앱에서 파일을 채팅으로 끌어다 놓을 수 있습니다.", "확인"],
    fr: ["Nouveautés", "Arrêter un tour puis envoyer aussitôt donne désormais une vraie réponse, sans « No response requested. » ni réponse vide.", "Le glisser-déposer de fichiers dans le chat fonctionne à nouveau dans l’application de bureau.", "Compris"],
    de: ["Was ist neu?", "Wer einen Durchlauf stoppt und sofort weiterschreibt, bekommt jetzt eine echte Antwort statt „No response requested.“ oder einer leeren Antwort.", "Dateien lassen sich in der Desktop-App wieder in den Chat ziehen.", "Verstanden"],
    es: ["Novedades", "Detener un turno y enviar enseguida ya obtiene una respuesta real, sin “No response requested.” ni respuestas vacías.", "Arrastrar archivos al chat vuelve a funcionar en la app de escritorio.", "Entendido"],
    pt: ["Novidades", "Parar uma resposta e enviar logo em seguida agora recebe uma resposta de verdade, sem “No response requested.” nem respostas vazias.", "Arrastar arquivos para o chat voltou a funcionar no app para desktop.", "Entendi"],
    th: ["มีอะไรใหม่", "กดหยุดแล้วส่งข้อความต่อทันทีจะได้คำตอบจริงแล้ว ไม่มี “No response requested.” หรือคำตอบว่างอีก", "ลากไฟล์ใส่แชตได้อีกครั้งในแอปเดสก์ท็อป", "เข้าใจแล้ว"],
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
