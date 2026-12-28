(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "ACVX 2.2.2. Đối chiếu lời agent chính xác hơn: ít báo oan (như \"40/42 test đạt\", tên trong mã, lệnh chỉ in chữ về test) và ít bỏ lọt (như test thất bại mà câu trả lời có chữ \"lỗi\", hay kết quả cũ sau khi tệp đã đổi).\nKiểm tra nhật ký nay phát hiện cả bản ghi thêm vào và thẻ bị sửa. Việc tự hỏi lại agent không còn làm mất lượt tự kiểm tra của dự án.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "ACVX 2.2.2. The check of the agent’s claims is more accurate: fewer false alarms (such as “40/42 tests pass”, names in code, commands that only print text about tests) and fewer misses (such as failed tests when the reply contains the word “error”, or old results after files changed).\nThe log check now also finds added records and a changed card. Asking the agent for proof no longer drops the project’s automatic check.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "ACVX 2.2.2。核对代理说法更准确：误报更少（如“40/42 测试通过”、代码中的名称、只输出测试文字的命令），漏报也更少（如回复含“错误”一词时未说明的测试失败、文件更改后的旧结果）。\n日志检查现在还能发现添加的记录和被修改的卡片。要求代理证明时，不再丢失项目的自动检查。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "ACVX 2.2.2。エージェントの発言の照合がより正確になりました。誤った指摘（「40/42 テスト成功」、コード内の名前、テストに関する文字を表示するだけのコマンドなど）と、見落とし（返信に「エラー」という語がある場合のテスト失敗、ファイル変更後の古い結果など）が減りました。\nログの確認では、追加された記録や変更されたカードも検出します。エージェントに証明を求めても、プロジェクトの自動チェックが失われなくなりました。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "ACVX 2.2.2. 에이전트의 말 대조가 더 정확해졌습니다. 잘못된 지적(“40/42 테스트 통과”, 코드 속 이름, 테스트 관련 글만 출력하는 명령 등)과 놓치는 경우(답변에 “오류”라는 말이 있을 때의 테스트 실패, 파일 변경 뒤의 오래된 결과 등)가 줄었습니다.\n로그 확인은 이제 추가된 기록과 변경된 카드도 찾아냅니다. 에이전트에게 증명을 요구해도 프로젝트의 자동 검사가 사라지지 않습니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "ACVX 2.2.2. La vérification des affirmations de l’agent est plus précise : moins de fausses alertes (« 40/42 tests réussis », noms dans le code, commandes qui affichent seulement du texte sur des tests) et moins d’oublis (tests échoués quand la réponse contient le mot « erreur », anciens résultats après modification de fichiers).\nLe contrôle du journal détecte aussi les entrées ajoutées et une carte modifiée. Demander une preuve à l’agent ne fait plus perdre la vérification automatique du projet.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "ACVX 2.2.2. Die Prüfung der Aussagen des Agenten ist genauer: weniger Fehlalarme (etwa „40/42 Tests bestanden“, Namen im Code, Befehle, die nur Text über Tests ausgeben) und weniger Lücken (etwa Testfehler, wenn die Antwort das Wort „Fehler“ enthält, oder alte Ergebnisse nach geänderten Dateien).\nDie Protokollprüfung findet nun auch hinzugefügte Einträge und eine veränderte Karte. Die Bitte um einen Beleg lässt die automatische Prüfung des Projekts nicht mehr ausfallen.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "ACVX 2.2.2. La comprobación de lo que dice el agente es más precisa: menos falsas alarmas («40/42 pruebas pasan», nombres en el código, comandos que solo muestran texto sobre pruebas) y menos omisiones (pruebas fallidas cuando la respuesta contiene la palabra «error», resultados antiguos tras cambiar archivos).\nLa revisión del registro detecta también entradas añadidas y una tarjeta modificada. Pedir pruebas al agente ya no hace perder la comprobación automática del proyecto.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "ACVX 2.2.2. A verificação do que o agente disse está mais precisa: menos alarmes falsos (“40/42 testes passaram”, nomes no código, comandos que só mostram texto sobre testes) e menos omissões (testes que falharam quando a resposta contém a palavra “erro”, resultados antigos depois de arquivos alterados).\nA verificação do registro também encontra entradas adicionadas e um cartão alterado. Pedir provas ao agente não faz mais perder a verificação automática do projeto.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "ACVX 2.2.2 การตรวจเทียบคำพูดของเอเจนต์แม่นยำขึ้น แจ้งผิดน้อยลง (เช่น “เทสต์ผ่าน 40/42” ชื่อในโค้ด คำสั่งที่แค่พิมพ์ข้อความเกี่ยวกับเทสต์) และตกหล่นน้อยลง (เช่น เทสต์ล้มเหลวทั้งที่คำตอบมีคำว่า “ข้อผิดพลาด” หรือผลเก่าหลังไฟล์เปลี่ยน)\nการตรวจบันทึกพบรายการที่ถูกเพิ่มและการ์ดที่ถูกแก้ด้วย การขอให้เอเจนต์พิสูจน์ไม่ทำให้การตรวจอัตโนมัติของโปรเจกต์หายไปอีก", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
