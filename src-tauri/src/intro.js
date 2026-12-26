(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "ACVX 2.1.5 thêm code mode (thử nghiệm): agent viết một đoạn mã để tìm và đọc nhiều tệp trong một lần, rồi chỉ nhận lại phần kết quả cần dùng.\nBật hoặc tắt trong Cài đặt → Ngữ cảnh & chi phí; mặc định tắt. Dùng được với Claude, Codex và Gemini.\nĐoạn mã chỉ đọc tệp trong dự án, không có mạng và bỏ qua tệp có thể chứa bí mật.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "ACVX 2.1.5 adds code mode (experimental): the agent writes a piece of code that searches and reads many files at once, and gets back only the result it needs.\nTurn it on or off in Settings → Context & cost; it is off by default. It works with Claude, Codex and Gemini.\nThe code only reads files of the project, has no network, and skips files that may hold secrets.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "ACVX 2.1.5 新增代码模式（实验性）：代理编写一段代码，一次搜索和读取多个文件，只取回需要的结果。\n可在“设置 → 上下文与成本”中开启或关闭，默认关闭。适用于 Claude、Codex 和 Gemini。\n代码只读取项目中的文件，没有网络，并跳过可能包含机密的文件。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "ACVX 2.1.5 にコードモード（試験的）が加わりました。エージェントがコードを書いて多くのファイルをまとめて検索・読み取りし、必要な結果だけを受け取ります。\n「設定 → コンテキストと費用」でオン・オフを切り替えられます。初期設定はオフです。Claude、Codex、Gemini で使えます。\nコードはプロジェクト内のファイルを読むだけで、ネットワークは使えず、機密を含む可能性のあるファイルは飛ばします。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "ACVX 2.1.5에 코드 모드(실험적)가 추가되었습니다. 에이전트가 코드를 작성해 여러 파일을 한 번에 검색하고 읽은 뒤 필요한 결과만 받습니다.\n설정 → 컨텍스트 및 비용에서 켜고 끌 수 있으며 기본값은 꺼짐입니다. Claude, Codex, Gemini에서 사용할 수 있습니다.\n코드는 프로젝트 파일을 읽기만 하고 네트워크가 없으며 비밀이 있을 수 있는 파일은 건너뜁니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "ACVX 2.1.5 ajoute le mode code (expérimental) : l’agent écrit du code qui cherche et lit de nombreux fichiers à la fois, et ne reçoit que le résultat utile.\nÀ activer ou désactiver dans Paramètres → Contexte et coût ; désactivé par défaut. Fonctionne avec Claude, Codex et Gemini.\nLe code lit seulement les fichiers du projet, n’a pas de réseau et ignore les fichiers qui peuvent contenir des secrets.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "ACVX 2.1.5 bringt den Code-Modus (experimentell): Der Agent schreibt Code, der viele Dateien auf einmal durchsucht und liest, und erhält nur das Ergebnis, das er braucht.\nEin- und ausschalten unter Einstellungen → Kontext & Kosten; standardmäßig aus. Für Claude, Codex und Gemini.\nDer Code liest nur Dateien des Projekts, hat kein Netzwerk und überspringt Dateien, die Geheimnisse enthalten können.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "ACVX 2.1.5 añade el modo código (experimental): el agente escribe código que busca y lee muchos archivos a la vez y recibe solo el resultado que necesita.\nActívelo o desactívelo en Ajustes → Contexto y coste; está desactivado de forma predeterminada. Funciona con Claude, Codex y Gemini.\nEl código solo lee archivos del proyecto, no tiene red y omite los archivos que pueden contener secretos.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "O ACVX 2.1.5 traz o modo código (experimental): o agente escreve código que pesquisa e lê vários arquivos de uma vez e recebe apenas o resultado necessário.\nAtive ou desative em Configurações → Contexto e custo; vem desativado por padrão. Funciona com Claude, Codex e Gemini.\nO código apenas lê arquivos do projeto, não tem rede e ignora arquivos que podem conter segredos.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ACVX 2.1.5 เพิ่มโหมดโค้ด (ทดลอง): เอเจนต์เขียนโค้ดเพื่อค้นหาและอ่านหลายไฟล์พร้อมกัน แล้วรับกลับเฉพาะผลลัพธ์ที่ต้องใช้\nเปิดหรือปิดได้ในการตั้งค่า → บริบทและค่าใช้จ่าย ค่าเริ่มต้นคือปิด ใช้ได้กับ Claude, Codex และ Gemini\nโค้ดอ่านเฉพาะไฟล์ในโปรเจกต์ ไม่มีเครือข่าย และข้ามไฟล์ที่อาจมีข้อมูลลับ", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
    form.style.paddingTop = '16px';
    const label = document.createElement('h2');
    label.id = 'desktop-release-title';
    label.textContent = title + ' — ' + heading;
    form.append(label);
    for (const text of [...first.split('\n'), second]) {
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
