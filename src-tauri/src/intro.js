(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Lịch sử chung giờ gom cả chat từ Antigravity, VS Code và Cursor, bên cạnh ZCode.", "Chat Antigravity được đọc khi ứng dụng hoặc IDE Antigravity đang mở.", "Đã hiểu"],
    en: ["What’s new?", "Shared history now also gathers chats from Antigravity, VS Code and Cursor, alongside ZCode.", "Antigravity chats are read while the Antigravity app or IDE is open.", "Got it"],
    zh: ["新功能", "共享历史现在还汇集 Antigravity、VS Code 和 Cursor 的聊天，以及 ZCode。", "Antigravity 应用或 IDE 打开时会读取其聊天。", "知道了"],
    ja: ["新機能", "共有履歴に ZCode に加えて Antigravity、VS Code、Cursor のチャットも集まります。", "Antigravity のチャットは、Antigravity アプリまたは IDE が開いている間に読み込まれます。", "閉じる"],
    ko: ["새로운 기능", "공유 기록에 ZCode와 함께 Antigravity, VS Code, Cursor 채팅도 모입니다.", "Antigravity 채팅은 Antigravity 앱이나 IDE가 열려 있을 때 읽어옵니다.", "확인"],
    fr: ["Nouveautés", "L’historique partagé rassemble aussi les discussions d’Antigravity, VS Code et Cursor, en plus de ZCode.", "Les discussions Antigravity sont lues lorsque l’application ou l’IDE Antigravity est ouvert.", "Compris"],
    de: ["Was ist neu?", "Der gemeinsame Verlauf sammelt jetzt auch Chats aus Antigravity, VS Code und Cursor, neben ZCode.", "Antigravity-Chats werden gelesen, während die Antigravity-App oder -IDE geöffnet ist.", "Verstanden"],
    es: ["Novedades", "El historial compartido ahora también reúne chats de Antigravity, VS Code y Cursor, junto con ZCode.", "Los chats de Antigravity se leen mientras la app o el IDE de Antigravity están abiertos.", "Entendido"],
    pt: ["Novidades", "O histórico compartilhado agora também reúne conversas do Antigravity, VS Code e Cursor, além do ZCode.", "As conversas do Antigravity são lidas enquanto o app ou o IDE do Antigravity está aberto.", "Entendi"],
    th: ["มีอะไรใหม่", "ประวัติรวมตอนนี้รวบรวมแชทจาก Antigravity, VS Code และ Cursor ด้วย นอกเหนือจาก ZCode", "แชท Antigravity จะถูกอ่านเมื่อแอปหรือ IDE ของ Antigravity เปิดอยู่", "เข้าใจแล้ว"],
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
