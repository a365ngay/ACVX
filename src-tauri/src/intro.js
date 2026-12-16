(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Thêm tài khoản Antigravity: dùng được tài khoản Google cá nhân, thay cho Gemini CLI.", "ACVX tự cài CLI còn thiếu khi bạn đăng nhập, và mục Cập nhật ứng dụng trong Cài đặt có nút Cập nhật ngay.", "Đã hiểu"],
    en: ["What’s new?", "Antigravity accounts: use a personal Google account again, in place of Gemini CLI.", "ACVX installs a missing CLI when you sign in, and Settings has an App updates section with Update now.", "Got it"],
    zh: ["新功能", "新增 Antigravity 账户：可再次使用个人 Google 账户，取代 Gemini CLI。", "登录时 ACVX 会自动安装缺少的 CLI；设置中新增“应用更新”，可一键更新。", "知道了"],
    ja: ["新機能", "Antigravity アカウントを追加：Gemini CLI に代わり、個人の Google アカウントが使えます。", "サインイン時に ACVX が不足している CLI を自動でインストールします。設定の「アプリの更新」からワンクリックで更新できます。", "閉じる"],
    ko: ["새로운 기능", "Antigravity 계정 추가: Gemini CLI 대신 개인 Google 계정을 다시 사용할 수 있습니다.", "로그인할 때 ACVX가 없는 CLI를 자동으로 설치하며, 설정의 '앱 업데이트'에서 바로 업데이트할 수 있습니다.", "확인"],
    fr: ["Nouveautés", "Comptes Antigravity : utilisez à nouveau un compte Google personnel, à la place de Gemini CLI.", "ACVX installe la CLI manquante à la connexion, et les réglages ont une section Mises à jour avec Mettre à jour.", "Compris"],
    de: ["Was ist neu?", "Antigravity-Konten: Persönliche Google-Konten funktionieren wieder, anstelle von Gemini CLI.", "ACVX installiert eine fehlende CLI bei der Anmeldung, und die Einstellungen haben einen Bereich App-Updates mit Jetzt aktualisieren.", "Verstanden"],
    es: ["Novedades", "Cuentas de Antigravity: vuelve a usar una cuenta personal de Google, en lugar de Gemini CLI.", "ACVX instala la CLI que falte al iniciar sesión, y Ajustes tiene una sección Actualizaciones con Actualizar ahora.", "Entendido"],
    pt: ["Novidades", "Contas Antigravity: use de novo uma conta pessoal do Google, no lugar do Gemini CLI.", "O ACVX instala a CLI que falta ao entrar, e as Configurações têm uma seção Atualizações com Atualizar agora.", "Entendi"],
    th: ["มีอะไรใหม่", "เพิ่มบัญชี Antigravity: ใช้บัญชี Google ส่วนตัวได้อีกครั้ง แทน Gemini CLI", "ACVX ติดตั้ง CLI ที่ขาดให้เมื่อลงชื่อเข้าใช้ และในการตั้งค่ามีส่วนอัปเดตแอปพร้อมปุ่มอัปเดตเลย", "เข้าใจแล้ว"],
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
