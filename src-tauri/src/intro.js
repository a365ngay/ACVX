(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Giao diện gọn hơn: công cụ ở chân thanh bên gộp thành một hàng, vùng đọc rộng hơn, bấm vào ảnh trong chat để xem lớn.", "Liên kết ngoài mở bằng trình duyệt của máy. Cảnh báo sắp hết quota chỉ còn một dòng.", "Đã hiểu"],
    en: ["What’s new?", "A roomier layout: the sidebar tools fit on one row, the reading column is wider, and chat images open full size.", "External links open in your browser. The low-quota warning now shows as a single line.", "Got it"],
    zh: ["新功能", "界面更紧凑：侧栏工具合并为一行，阅读区更宽，点击聊天中的图片即可放大查看。", "外部链接会在系统浏览器中打开。配额即将用尽的提醒只显示一行。", "知道了"],
    ja: ["新機能", "レイアウトを改善：サイドバーのツールを1行にまとめ、閲覧エリアを広げ、チャット内の画像をクリックで拡大表示できます。", "外部リンクは既定のブラウザーで開きます。クォータ残りわずかの警告は1行だけ表示されます。", "閉じる"],
    ko: ["새로운 기능", "더 넓은 화면: 사이드바 도구를 한 줄로 정리하고 읽기 영역을 넓혔으며, 채팅 이미지를 클릭하면 크게 볼 수 있습니다.", "외부 링크는 기본 브라우저에서 열립니다. 할당량 부족 경고는 한 줄만 표시됩니다.", "확인"],
    fr: ["Nouveautés", "Une interface plus aérée : les outils de la barre latérale tiennent sur une ligne, la zone de lecture est plus large et les images du chat s’ouvrent en grand.", "Les liens externes s’ouvrent dans votre navigateur. L’alerte de quota presque épuisé n’apparaît plus qu’une fois.", "Compris"],
    de: ["Was ist neu?", "Mehr Platz: Die Werkzeuge der Seitenleiste passen in eine Zeile, der Lesebereich ist breiter und Bilder im Chat öffnen sich groß.", "Externe Links öffnen sich im Standardbrowser. Die Warnung zum knappen Kontingent erscheint nur noch einmal.", "Verstanden"],
    es: ["Novedades", "Interfaz más espaciosa: las herramientas de la barra lateral caben en una fila, la zona de lectura es más ancha y las imágenes del chat se abren en grande.", "Los enlaces externos se abren en tu navegador. El aviso de cuota casi agotada aparece en una sola línea.", "Entendido"],
    pt: ["Novidades", "Layout mais espaçoso: as ferramentas da barra lateral cabem em uma linha, a área de leitura ficou mais larga e as imagens do chat abrem em tamanho grande.", "Links externos abrem no seu navegador. O aviso de cota quase esgotada aparece em uma única linha.", "Entendi"],
    th: ["มีอะไรใหม่", "หน้าจอโล่งขึ้น: เครื่องมือแถบด้านข้างรวมเป็นแถวเดียว พื้นที่อ่านกว้างขึ้น และคลิกรูปในแชตเพื่อดูขนาดใหญ่ได้", "ลิงก์ภายนอกจะเปิดในเบราว์เซอร์ของเครื่อง คำเตือนโควตาใกล้หมดแสดงเพียงบรรทัดเดียว", "เข้าใจแล้ว"],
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
