(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "D?ng t?i kho?n ?? ??ng nh?p trong ZCode ?? chat v?i ZCode ngay trong ACVX.", "Khi b?n ??ng ? c?p nh?t, ACVX ng?t chat ?ang ch?y v? t? ti?p t?c c?c l??t ?? ?i?u ki?n sau khi kh?i ??ng l?i.", "Đã hiểu"],
    en: ["What’s new?", "Chat with ZCode using your existing ZCode sign-in.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "?????? ZCode ??? ZCode ???", "????????????????????????????????", "知道了"],
    ja: ["新機能", "??????? ZCode ???????????????", "??????????????????????????????????????", "閉じる"],
    ko: ["새로운 기능", "?? ZCode ????? ?????.", "????? ???? ?? ?? ??? ???? ??? ? ??? ??? ???? ?????.", "확인"],
    fr: ["Nouveautés", "Discutez avec ZCode via votre session existante.", "La mise ? jour confirm?e interrompt les discussions. Les ?changes admissibles reprennent au red?marrage.", "Compris"],
    de: ["Was ist neu?", "Nutzen Sie Ihre bestehende ZCode-Anmeldung zum Chatten.", "Best?tigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "Chatea con ZCode usando tu sesi?n actual.", "Al confirmar la actualizaci?n se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "Converse com o ZCode usando sua sess?o atual.", "Ao confirmar a atualiza??o, os chats s?o interrompidos. As conversas eleg?veis s?o retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "?????? ZCode ???????????????????????????", "???????????????????? ???????????????????????????????????????????????????????????????????", "เข้าใจแล้ว"],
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
