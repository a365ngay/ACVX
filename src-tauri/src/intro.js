(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Bộ cài Windows giờ hỏi đóng ACVX đang chạy nền trước khi cài, không còn cài dở vì node.exe bị khóa.", "Cập nhật chỉ cài khi ACVX rảnh, hết lỗi khóa node.exe. Bấm lại Check for updates sẽ hiện tiến trình đang chạy.", "Đã hiểu"],
    en: ["What’s new?", "The Windows installer now offers to close ACVX running in the background first, so it no longer stops on a locked node.exe.", "Updates install only when ACVX is idle, so node.exe is no longer locked. Clicking Check for updates again shows the running update.", "Got it"],
    zh: ["新功能", "Windows 安装程序现在会先提示关闭后台运行的 ACVX，不会再因 node.exe 被占用而中途失败。", "更新只在 ACVX 空闲时安装，不再出现 node.exe 被占用的错误。再次点击“检查更新”会显示正在进行的更新。", "知道了"],
    ja: ["新機能", "Windows インストーラーは、バックグラウンドで動く ACVX を先に閉じるよう確認するようになり、node.exe のロックで止まらなくなりました。", "更新は ACVX が待機中のときだけインストールされ、node.exe のロックエラーは起きなくなりました。もう一度「更新を確認」を押すと進行中の更新が表示されます。", "閉じる"],
    ko: ["새로운 기능", "Windows 설치 프로그램이 백그라운드에서 실행 중인 ACVX를 먼저 닫을지 물어, node.exe 잠금으로 멈추지 않습니다.", "ACVX가 유휴 상태일 때만 업데이트를 설치해 node.exe 잠금 오류가 사라졌습니다. 업데이트 확인을 다시 누르면 진행 중인 업데이트가 표시됩니다.", "확인"],
    fr: ["Nouveautés", "L’installateur Windows propose d’abord de fermer ACVX en arrière-plan : il ne s’arrête plus sur un node.exe verrouillé.", "Les mises à jour s’installent seulement quand ACVX est inactif : plus d’erreur node.exe verrouillé. Recliquer sur Rechercher des mises à jour affiche celle en cours.", "Compris"],
    de: ["Was ist neu?", "Der Windows-Installer bietet jetzt an, ein im Hintergrund laufendes ACVX zuerst zu schließen – kein Abbruch mehr an gesperrtem node.exe.", "Updates werden nur installiert, wenn ACVX untätig ist – kein gesperrtes node.exe mehr. Erneutes Klicken auf Nach Updates suchen zeigt das laufende Update.", "Verstanden"],
    es: ["Novedades", "El instalador de Windows ahora ofrece cerrar primero ACVX en segundo plano, así que ya no se detiene por un node.exe bloqueado.", "Las actualizaciones se instalan solo cuando ACVX está inactivo: se acabó el error de node.exe bloqueado. Volver a pulsar Buscar actualizaciones muestra la que está en curso.", "Entendido"],
    pt: ["Novidades", "O instalador do Windows agora oferece fechar antes o ACVX em segundo plano, então não para mais por um node.exe bloqueado.", "As atualizações só são instaladas quando o ACVX está ocioso: acabou o erro de node.exe bloqueado. Clicar de novo em Procurar atualizações mostra a que está em andamento.", "Entendi"],
    th: ["มีอะไรใหม่", "ตัวติดตั้ง Windows จะถามให้ปิด ACVX ที่ทำงานเบื้องหลังก่อน จึงไม่หยุดกลางทางเพราะ node.exe ถูกล็อกอีก", "อัปเดตจะติดตั้งเมื่อ ACVX ว่างเท่านั้น ไม่มีข้อผิดพลาด node.exe ถูกล็อกอีก กดตรวจหาอัปเดตซ้ำจะแสดงอัปเดตที่กำลังทำอยู่", "เข้าใจแล้ว"],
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
