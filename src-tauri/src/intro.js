(() => {
  if (window !== window.top || location.origin !== 'http://127.0.0.1:4317') return;
  const title = '__ACVX_TITLE__';
  const key = 'acvx.desktop.release';
  const copy = {
    vi: ["Có gì mới?", "Bạn có thể ghi điều agent cần nhớ, cho mọi dự án hoặc riêng một dự án; mọi tài khoản đều nhận được, kể cả khi chế độ học đang tắt. Trang Tự học xếp bộ nhớ thành bốn loại: về bạn, của dự án, của chat và kinh nghiệm nhóm agent. Thẻ thay đổi cho biết kết quả đã được kiểm chứng hay chưa. Bước chưa rõ đã chạy hay chưa không còn bị tự chạy lại. ACVX cũng gửi kèm ít ghi chú hơn để đỡ tốn token. Nếu muốn biết bài học có giúp ích không, bạn có thể bật phần đo: ACVX so các chat có và không có bài học, và chỉ kết luận khi đủ dữ liệu. Menu agent gợi ý tài khoản phù hợp hơn khi có lý do rõ, như kết quả kiểm tra, quota hoặc chi phí; chỉ đổi khi bạn bấm.", "Khi bạn đồng ý cập nhật, ACVX ngắt chat đang chạy và tự tiếp tục các lượt đủ điều kiện sau khi khởi động lại nếu đã bật tự khôi phục.", "Đã hiểu"],
    en: ["What’s new?", "You can write down what agents should remember, for all projects or just one; every account gets it, also with learning off. The Learning page shows memory in four kinds: about you, the project, the chat, and what agent teams learned. The change card says whether the result was verified. A step that may or may not have run is no longer run again by itself. ACVX also adds fewer notes to save tokens. To see whether lessons help, you can turn on a comparison: ACVX compares chats with and without them, and concludes only with enough data. The agent menu suggests a better account when there is a clear reason, such as test results, quota or cost; it changes only when you click.", "Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.", "Got it"],
    zh: ["新功能", "您可以写下智能体需要记住的内容，适用于所有项目或仅一个项目；即使关闭学习，每个账号也都会收到。学习页面将记忆分为四类：关于您、项目、聊天以及智能体团队的经验。更改卡片会说明结果是否已验证。不确定是否已执行的步骤不会再被自动重新执行。ACVX 附加的说明也更少，以节省令牌。如果想知道经验是否有用，可以开启对比：ACVX 会比较有经验和没有经验的聊天，并且只在数据足够时得出结论。智能体菜单会在有明确理由（如检查结果、配额或费用）时建议更合适的账号；只有您点击后才会切换。", "确认更新后，正在进行的聊天将中断。重启后自动恢复符合条件的对话。", "知道了"],
    ja: ["新機能", "エージェントに覚えてほしいことを、すべてのプロジェクト用または 1 つのプロジェクト用に書いておけます。学習がオフでも、すべてのアカウントに伝わります。学習ページでは記憶を「あなた」「プロジェクト」「チャット」「エージェントチームの経験」の 4 種類に分けて表示します。変更カードには結果が検証済みかどうかが表示されます。実行されたか不明なステップが自動で再実行されることはありません。注記も減らしてトークンを節約します。学んだことが役立つかを知りたいときは比較をオンにできます。ACVX は使ったチャットと使わないチャットを比べ、データが十分なときだけ結論を出します。テスト結果・クォータ・費用など明確な理由があるとき、エージェントメニューがより適したアカウントを提案します。切り替わるのはクリックしたときだけです。", "更新を承認するとチャットは中断され、再起動後に対象の会話が自動で再開します。", "閉じる"],
    ko: ["새로운 기능", "에이전트가 기억할 내용을 모든 프로젝트 또는 한 프로젝트에 맞게 적어 둘 수 있습니다. 학습이 꺼져 있어도 모든 계정이 받습니다. 학습 페이지는 기억을 나, 프로젝트, 채팅, 에이전트 팀의 경험 네 가지로 나누어 보여 줍니다. 변경 카드에는 결과가 검증되었는지 표시됩니다. 실행 여부가 불확실한 단계는 더 이상 자동으로 다시 실행되지 않습니다. 토큰을 아끼도록 덧붙이는 안내도 줄였습니다. 학습 내용이 도움이 되는지 알고 싶다면 비교를 켤 수 있습니다. ACVX는 학습 내용이 있는 채팅과 없는 채팅을 비교하고, 데이터가 충분할 때만 결론을 냅니다. 검사 결과, 할당량, 비용처럼 분명한 이유가 있으면 에이전트 메뉴가 더 알맞은 계정을 제안합니다. 클릭할 때만 바뀝니다.", "업데이트를 승인하면 실행 중인 채팅이 중단되고 재시작 후 가능한 대화가 자동으로 재개됩니다.", "확인"],
    fr: ["Nouveautés", "Vous pouvez noter ce que les agents doivent retenir, pour tous les projets ou un seul ; chaque compte le reçoit, même quand l’apprentissage est désactivé. La page Apprentissage présente la mémoire en quatre types : vous, le projet, la discussion et l’expérience des équipes d’agents. La carte des modifications indique si le résultat a été vérifié. Une étape dont on ne sait pas si elle a été exécutée n’est plus relancée automatiquement. ACVX ajoute aussi moins de notes pour économiser des tokens. Pour savoir si les leçons aident, vous pouvez activer une comparaison : ACVX compare les discussions avec et sans elles, et ne conclut qu’avec assez de données. Le menu des agents suggère un compte mieux adapté quand il y a une raison claire (résultats des contrôles, quota ou coût) ; rien ne change sans votre clic.", "La mise à jour confirmée interrompt les discussions. Les échanges admissibles reprennent au redémarrage.", "Compris"],
    de: ["Was ist neu?", "Sie können notieren, was Agenten sich merken sollen, für alle Projekte oder nur eines; jedes Konto erhält es, auch bei ausgeschaltetem Lernen. Die Seite „Lernen“ zeigt das Gedächtnis in vier Arten: über Sie, das Projekt, den Chat und die Erfahrung von Agententeams. Die Änderungskarte zeigt, ob das Ergebnis geprüft wurde. Ein Schritt, von dem unklar ist, ob er lief, wird nicht mehr von selbst wiederholt. ACVX fügt außerdem weniger Hinweise hinzu, um Tokens zu sparen. Um zu sehen, ob Gelerntes hilft, können Sie einen Vergleich einschalten: ACVX vergleicht Chats mit und ohne und zieht nur bei genug Daten ein Fazit. Das Agentenmenü schlägt ein passenderes Konto vor, wenn es einen klaren Grund gibt, etwa Prüfergebnisse, Kontingent oder Kosten; gewechselt wird nur per Klick.", "Bestätigte Updates unterbrechen aktive Chats. Geeignete Anfragen werden nach dem Neustart automatisch fortgesetzt.", "Verstanden"],
    es: ["Novedades", "Puedes anotar lo que los agentes deben recordar, para todos los proyectos o solo uno; todas las cuentas lo reciben, también con el aprendizaje desactivado. La página Aprendizaje muestra la memoria en cuatro tipos: sobre ti, del proyecto, del chat y la experiencia de los equipos de agentes. La tarjeta de cambios indica si el resultado se verificó. Un paso que no se sabe si se ejecutó ya no se repite solo. ACVX también añade menos notas para ahorrar tokens. Para saber si las lecciones ayudan, puedes activar una comparación: ACVX compara chats con y sin ellas, y solo concluye con datos suficientes. El menú de agentes sugiere una cuenta más adecuada cuando hay una razón clara, como resultados de pruebas, cuota o coste; solo cambia si haces clic.", "Al confirmar la actualización se interrumpen los chats. Las conversaciones compatibles se reanudan al reiniciar.", "Entendido"],
    pt: ["Novidades", "Você pode anotar o que os agentes devem lembrar, para todos os projetos ou só um; todas as contas recebem, mesmo com o aprendizado desligado. A página Aprendizado mostra a memória em quatro tipos: sobre você, do projeto, do chat e a experiência das equipes de agentes. O cartão de alterações informa se o resultado foi verificado. Uma etapa que não se sabe se foi executada não é mais repetida sozinha. O ACVX também acrescenta menos notas para economizar tokens. Para saber se as lições ajudam, você pode ativar uma comparação: o ACVX compara chats com e sem elas e só conclui com dados suficientes. O menu de agentes sugere uma conta mais adequada quando há um motivo claro, como resultados de testes, cota ou custo; só muda quando você clica.", "Ao confirmar a atualização, os chats são interrompidos. As conversas elegíveis são retomadas ao reiniciar.", "Entendi"],
    th: ["มีอะไรใหม่", "คุณเขียนสิ่งที่เอเจนต์ควรจำได้ ทั้งสำหรับทุกโปรเจกต์หรือเฉพาะโปรเจกต์เดียว ทุกบัญชีจะได้รับแม้ปิดการเรียนรู้อยู่ หน้าการเรียนรู้แบ่งความจำเป็นสี่ประเภท: เกี่ยวกับคุณ ของโปรเจกต์ ของแชต และประสบการณ์ของทีมเอเจนต์ การ์ดการเปลี่ยนแปลงบอกว่าผลได้รับการตรวจสอบแล้วหรือไม่ ขั้นตอนที่ไม่แน่ใจว่าทำไปแล้วหรือยังจะไม่ถูกทำซ้ำเองอีก ACVX ยังแนบหมายเหตุน้อยลงเพื่อประหยัดโทเค็น หากอยากรู้ว่าบทเรียนช่วยหรือไม่ คุณเปิดการเปรียบเทียบได้: ACVX เทียบแชตที่มีและไม่มีบทเรียน และสรุปเมื่อข้อมูลเพียงพอเท่านั้น เมนูเอเจนต์จะแนะนำบัญชีที่เหมาะกว่าเมื่อมีเหตุผลชัดเจน เช่น ผลการตรวจ โควตา หรือค่าใช้จ่าย และจะเปลี่ยนเมื่อคุณคลิกเท่านั้น", "เมื่อยืนยันการอัปเดต แชตจะหยุดชั่วคราวและกลับมาทำงานอัตโนมัติหลังรีสตาร์ตหากเข้าเงื่อนไข", "เข้าใจแล้ว"],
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
