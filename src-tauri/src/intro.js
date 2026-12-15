(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Giao diện chat dịu mắt hơn, gần với Claude Code và Codex: ô nhắn bo tròn, log lệnh có khung riêng.", "Lịch sử chung giờ gom cả chat từ Antigravity, VS Code và Cursor, bên cạnh ZCode.", "Đã hiểu"],
    en: ["What’s new?", "A calmer chat layout, closer to Claude Code and Codex: a rounded message box and framed command logs.", "Shared history now also gathers chats from Antigravity, VS Code and Cursor, alongside ZCode.", "Got it"],
    zh: ["新功能", "聊天界面更柔和，更接近 Claude Code 和 Codex：圆角输入框，命令日志有独立边框。", "共享历史现在还汇集 Antigravity、VS Code 和 Cursor 的聊天，以及 ZCode。", "知道了"],
    ja: ["新機能", "チャット画面が Claude Code や Codex に近い落ち着いたデザインに。入力欄は角丸、コマンドログは枠付きで表示されます。", "共有履歴に ZCode に加えて Antigravity、VS Code、Cursor のチャットも集まります。", "閉じる"],
    ko: ["새로운 기능", "채팅 화면이 Claude Code와 Codex에 가까운 차분한 디자인으로 바뀌었습니다. 입력창은 둥글고 명령 로그는 테두리 안에 표시됩니다.", "공유 기록에 ZCode와 함께 Antigravity, VS Code, Cursor 채팅도 모입니다.", "확인"],
    fr: ["Nouveautés", "Une mise en page plus apaisée, proche de Claude Code et Codex : zone de message arrondie et journaux de commandes encadrés.", "L’historique partagé rassemble aussi les discussions d’Antigravity, VS Code et Cursor, en plus de ZCode.", "Compris"],
    de: ["Was ist neu?", "Ein ruhigeres Chat-Layout nah an Claude Code und Codex: abgerundetes Eingabefeld und umrahmte Befehlsprotokolle.", "Der gemeinsame Verlauf sammelt jetzt auch Chats aus Antigravity, VS Code und Cursor, neben ZCode.", "Verstanden"],
    es: ["Novedades", "Un diseño de chat más sereno, cercano a Claude Code y Codex: cuadro de mensaje redondeado y registros de comandos enmarcados.", "El historial compartido ahora también reúne chats de Antigravity, VS Code y Cursor, junto con ZCode.", "Entendido"],
    pt: ["Novidades", "Um layout de chat mais tranquilo, próximo do Claude Code e do Codex: caixa de mensagem arredondada e logs de comandos emoldurados.", "O histórico compartilhado agora também reúne conversas do Antigravity, VS Code e Cursor, além do ZCode.", "Entendi"],
    th: ["มีอะไรใหม่", "หน้าแชทดูสบายตาขึ้น ใกล้เคียง Claude Code และ Codex: ช่องพิมพ์ขอบมน และบันทึกคำสั่งอยู่ในกรอบแยก", "ประวัติรวมตอนนี้รวบรวมแชทจาก Antigravity, VS Code และ Cursor ด้วย นอกเหนือจาก ZCode", "เข้าใจแล้ว"],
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
