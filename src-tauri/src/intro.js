(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Giao diện chat dịu mắt hơn, gần với Claude Code và Codex: ô nhắn bo tròn, log lệnh có khung riêng.", "Cột Chat này chia thành từng thẻ; mọi nút vẫn ở chỗ cũ và màu chủ đề không đổi.", "Đã hiểu"],
    en: ["What’s new?", "A calmer chat layout, closer to Claude Code and Codex: a rounded message box and framed command logs.", "The This chat panel is split into cards; every control stays where it was and your theme colours are unchanged.", "Got it"],
    zh: ["新功能", "聊天界面更柔和，更接近 Claude Code 和 Codex：圆角输入框，命令日志有独立边框。", "“此聊天”面板分成卡片；所有按钮位置不变，主题颜色也不变。", "知道了"],
    ja: ["新機能", "チャット画面が Claude Code や Codex に近い落ち着いたデザインに。入力欄は角丸、コマンドログは枠付きで表示されます。", "「このチャット」パネルはカードに分かれました。ボタンの位置もテーマの色も変わりません。", "閉じる"],
    ko: ["새로운 기능", "채팅 화면이 Claude Code와 Codex에 가까운 차분한 디자인으로 바뀌었습니다. 입력창은 둥글고 명령 로그는 테두리 안에 표시됩니다.", "'이 채팅' 패널이 카드로 나뉘었습니다. 모든 버튼 위치와 테마 색상은 그대로입니다.", "확인"],
    fr: ["Nouveautés", "Une mise en page plus apaisée, proche de Claude Code et Codex : zone de message arrondie et journaux de commandes encadrés.", "Le panneau Cette discussion est découpé en cartes ; chaque bouton reste à sa place et les couleurs du thème ne changent pas.", "Compris"],
    de: ["Was ist neu?", "Ein ruhigeres Chat-Layout nah an Claude Code und Codex: abgerundetes Eingabefeld und umrahmte Befehlsprotokolle.", "Das Feld „Dieser Chat“ ist in Karten gegliedert; alle Bedienelemente bleiben an ihrem Platz, die Themenfarben bleiben gleich.", "Verstanden"],
    es: ["Novedades", "Un diseño de chat más sereno, cercano a Claude Code y Codex: cuadro de mensaje redondeado y registros de comandos enmarcados.", "El panel Este chat se divide en tarjetas; cada control sigue en su sitio y los colores del tema no cambian.", "Entendido"],
    pt: ["Novidades", "Um layout de chat mais tranquilo, próximo do Claude Code e do Codex: caixa de mensagem arredondada e logs de comandos emoldurados.", "O painel Este chat foi dividido em cartões; cada controle continua no lugar e as cores do tema não mudam.", "Entendi"],
    th: ["มีอะไรใหม่", "หน้าแชทดูสบายตาขึ้น ใกล้เคียง Claude Code และ Codex: ช่องพิมพ์ขอบมน และบันทึกคำสั่งอยู่ในกรอบแยก", "แผง แชทนี้ แบ่งเป็นการ์ด ปุ่มทุกปุ่มอยู่ที่เดิมและสีธีมไม่เปลี่ยน", "เข้าใจแล้ว"],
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
