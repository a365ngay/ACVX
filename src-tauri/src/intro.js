(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "ACVX 2.2.1. Mới: Đối chiếu lời agent. Dưới câu trả lời, ACVX so những câu như \"test đều đạt\" hay \"đã sửa tệp này\" với các bước, mã thoát và tệp mà chính ACVX ghi nhận, rồi cho biết ý nào chưa có bằng chứng.\nThẻ cũng nêu tệp đã đổi mà câu trả lời không nhắc và test thất bại mà không nói. Không dùng AI, không tốn token; đọc tiếng Việt và tiếng Anh, có thể bỏ sót.\nBật sẵn. Tắt ở Cài đặt → Ngữ cảnh & chi phí; ở đó cũng bật được việc tự hỏi lại agent một lần (mặc định tắt, tốn thêm một lượt).", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "ACVX 2.2.1. New: Agent’s claims checked. Below a reply, ACVX holds statements such as “all tests pass” or “I updated this file” against the steps, exit codes and files it saw itself, and tells you which have no evidence.\nThe card also names changed files the reply left out and tests that failed without a word. No AI and no tokens; it reads Vietnamese and English and can miss things.\nOn from the start. Turn it off in Settings → Context & cost, where you can also have the agent asked once to prove what does not hold (off by default, one more turn).", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "ACVX 2.2.1。新增：核对代理的说法。在回复下方，ACVX 会把“测试全部通过”“已修改此文件”等说法与自己记录的步骤、退出码和文件进行比对，并指出哪些没有证据。\n卡片还会列出回复未提到的已更改文件，以及失败却未说明的测试。不使用 AI，不消耗 token；仅识别越南语和英语，可能有遗漏。\n默认开启。可在设置中关闭，也可在那里开启“自动要求代理证明一次”（默认关闭，会多用一轮）。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "ACVX 2.2.1。新機能：エージェントの発言の照合。返信の下で、「テストはすべて成功」「このファイルを修正した」といった発言を、ACVX 自身が記録した手順・終了コード・ファイルと照らし合わせ、根拠のないものを示します。\n返信で触れられていない変更ファイルや、報告されなかったテストの失敗も表示します。AI もトークンも使いません。読み取れるのはベトナム語と英語で、見落とすことがあります。\n初期設定はオンです。設定でオフにでき、エージェントに一度だけ証明を求める機能もそこで有効にできます（初期設定はオフ、1ターン余分に使います）。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "ACVX 2.2.1. 새 기능: 에이전트의 말 대조. 답변 아래에서 “테스트 모두 통과”, “이 파일을 수정함” 같은 말을 ACVX가 직접 기록한 단계, 종료 코드, 파일과 비교해 근거가 없는 것을 알려 줍니다.\n답변에서 언급하지 않은 변경 파일과 말없이 실패한 테스트도 표시합니다. AI와 토큰을 쓰지 않으며, 베트남어와 영어만 읽고 놓치는 것이 있을 수 있습니다.\n기본으로 켜져 있습니다. 설정에서 끌 수 있고, 에이전트에게 한 번 증명을 요구하는 기능도 거기서 켤 수 있습니다(기본값 꺼짐, 턴 하나 추가 사용).", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "ACVX 2.2.1. Nouveau : vérification des affirmations de l’agent. Sous une réponse, ACVX compare des phrases comme « tous les tests passent » ou « j’ai modifié ce fichier » aux étapes, codes de sortie et fichiers qu’il a lui-même relevés, et signale celles qui sont sans preuve.\nLa carte cite aussi les fichiers modifiés que la réponse a omis et les tests échoués passés sous silence. Sans IA ni jetons ; elle lit le vietnamien et l’anglais et peut manquer des choses.\nActivé d’emblée. Les réglages permettent de le désactiver, ou de faire demander une fois à l’agent de prouver ce qui ne tient pas (désactivé par défaut, un tour de plus).", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "ACVX 2.2.1. Neu: Aussagen des Agenten geprüft. Unter einer Antwort vergleicht ACVX Aussagen wie „alle Tests bestanden“ oder „diese Datei geändert“ mit den Schritten, Exit-Codes und Dateien, die es selbst erfasst hat, und zeigt, wofür es keinen Beleg gibt.\nDie Karte nennt auch geänderte Dateien, die in der Antwort fehlen, und verschwiegene Testfehler. Ohne KI und ohne Tokens; gelesen werden Vietnamesisch und Englisch, manches kann übersehen werden.\nVon Anfang an eingeschaltet. In den Einstellungen lässt es sich ausschalten; dort kann ACVX den Agenten auch einmal um einen Beleg bitten (standardmäßig aus, ein weiterer Durchgang).", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "ACVX 2.2.1. Nuevo: comprobación de lo que dice el agente. Debajo de una respuesta, ACVX compara frases como «todas las pruebas pasan» o «he modificado este archivo» con los pasos, códigos de salida y archivos que él mismo registró, e indica cuáles no tienen pruebas que las respalden.\nLa tarjeta también cita los archivos modificados que la respuesta omitió y las pruebas fallidas que no mencionó. Sin IA ni tokens; lee vietnamita e inglés y puede pasar cosas por alto.\nActivado desde el principio. En los ajustes se puede desactivar, o hacer que se pida una vez al agente que demuestre lo que no se sostiene (desactivado de forma predeterminada, un turno más).", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "ACVX 2.2.1. Novo: verificação do que o agente disse. Abaixo de uma resposta, o ACVX compara frases como “todos os testes passaram” ou “alterei este arquivo” com as etapas, os códigos de saída e os arquivos que ele mesmo registrou, e mostra quais não têm evidência.\nO cartão também cita arquivos alterados que a resposta omitiu e testes que falharam sem aviso. Sem IA e sem tokens; lê vietnamita e inglês e pode deixar passar algo.\nJá vem ativado. Nas configurações é possível desativar, ou fazer com que o agente seja questionado uma vez para provar o que não se sustenta (desativado por padrão, um turno a mais).", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ACVX 2.2.1 ใหม่: ตรวจเทียบคำพูดของเอเจนต์ ใต้คำตอบ ACVX จะเทียบคำพูดเช่น “เทสต์ผ่านทั้งหมด” หรือ “แก้ไฟล์นี้แล้ว” กับขั้นตอน รหัสออก และไฟล์ที่ ACVX บันทึกไว้เอง แล้วบอกว่าข้อใดยังไม่มีหลักฐาน\nการ์ดยังระบุไฟล์ที่เปลี่ยนแต่คำตอบไม่ได้พูดถึง และเทสต์ที่ล้มเหลวโดยไม่ได้แจ้ง ไม่ใช้ AI และไม่เสียโทเค็น อ่านได้เฉพาะภาษาเวียดนามและอังกฤษ และอาจมีข้อที่ตกหล่น\nเปิดไว้ตั้งแต่แรก ปิดได้ในการตั้งค่า และเปิดให้ถามเอเจนต์ซ้ำหนึ่งครั้งเพื่อพิสูจน์ได้ที่นั่น (ปิดไว้เป็นค่าเริ่มต้น ใช้เพิ่มหนึ่งรอบ)", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
