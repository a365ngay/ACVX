(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Gemini giờ chỉ dùng API key từ Google AI Studio; tài khoản Google cá nhân hãy dùng Antigravity.", "Sửa lỗi thêm tài khoản Antigravity báo “mã 2316632107” khi máy đã cài sẵn Antigravity CLI.", "Đã hiểu"],
    en: ["What’s new?", "Gemini now runs on a Google AI Studio API key only; use Antigravity for a personal Google account.", "Fixed adding an Antigravity account failing with “code 2316632107” when Antigravity CLI was already installed.", "Got it"],
    zh: ["新功能", "Gemini 现在仅使用 Google AI Studio API key；个人 Google 账户请使用 Antigravity。", "修复：已安装 Antigravity CLI 时添加 Antigravity 账户报错“代码 2316632107”。", "知道了"],
    ja: ["新機能", "Gemini は Google AI Studio の API キーのみで動作します。個人の Google アカウントは Antigravity を使ってください。", "Antigravity CLI がインストール済みのとき、Antigravity アカウントの追加が「コード 2316632107」で失敗する問題を修正。", "閉じる"],
    ko: ["새로운 기능", "Gemini는 이제 Google AI Studio API 키로만 동작합니다. 개인 Google 계정은 Antigravity를 사용하세요.", "Antigravity CLI가 이미 설치된 경우 Antigravity 계정 추가가 \"코드 2316632107\"로 실패하던 문제 수정.", "확인"],
    fr: ["Nouveautés", "Gemini fonctionne désormais uniquement avec une clé API Google AI Studio ; pour un compte Google personnel, utilisez Antigravity.", "Corrigé : l’ajout d’un compte Antigravity échouait avec « code 2316632107 » si Antigravity CLI était déjà installé.", "Compris"],
    de: ["Was ist neu?", "Gemini läuft jetzt nur noch mit einem Google-AI-Studio-API-Schlüssel; für ein persönliches Google-Konto Antigravity verwenden.", "Behoben: Hinzufügen eines Antigravity-Kontos schlug mit „Code 2316632107“ fehl, wenn Antigravity CLI schon installiert war.", "Verstanden"],
    es: ["Novedades", "Gemini ahora solo funciona con una clave de API de Google AI Studio; para una cuenta personal de Google, usa Antigravity.", "Corregido: añadir una cuenta de Antigravity fallaba con «código 2316632107» si Antigravity CLI ya estaba instalado.", "Entendido"],
    pt: ["Novidades", "O Gemini agora funciona só com uma chave de API do Google AI Studio; para conta pessoal do Google, use o Antigravity.", "Corrigido: adicionar uma conta Antigravity falhava com “código 2316632107” quando o Antigravity CLI já estava instalado.", "Entendi"],
    th: ["มีอะไรใหม่", "Gemini ใช้ได้เฉพาะ API key จาก Google AI Studio แล้ว บัญชี Google ส่วนตัวให้ใช้ Antigravity", "แก้ไขการเพิ่มบัญชี Antigravity ที่ล้มเหลวด้วย “รหัส 2316632107” เมื่อติดตั้ง Antigravity CLI ไว้แล้ว", "เข้าใจแล้ว"],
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
