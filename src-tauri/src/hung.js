(() => {
  // The server has the port and does not answer (reopen.rs): window.__acvxHung({ on, own }). A card beside the page, not
  // in its place: what you have typed and not sent is only there. `own`: this window started that server and may end it.
  const copy = {
    vi: { title: 'Máy chủ ACVX không trả lời', wait: 'Nó vẫn đang chạy nhưng không trả lời, có thể vì máy đang bận. Bạn có thể chờ thêm.', own: 'Dừng máy chủ sẽ ngắt các lượt đang chạy; ACVX mở lại an toàn và không tự gửi lại gì. Hãy chép phần bạn đang gõ mà chưa gửi.', other: 'Cửa sổ này không mở máy chủ đó nên không tự dừng nó. Nếu chờ không được, hãy kết thúc tiến trình node của ACVX trong trình quản lý tác vụ của máy.', stop: 'Dừng và mở lại an toàn' },
    en: { title: 'The ACVX server does not answer', wait: 'It is still running but does not answer, perhaps because the computer is busy. You can wait.', own: 'Stopping it cuts off the turns that are running; ACVX then opens safely and sends nothing again by itself. Copy what you have typed and not sent.', other: 'This window did not start that server, so it does not stop it. If waiting does not help, end the node process of ACVX in the task manager of this computer.', stop: 'Stop and reopen safely' },
    zh: { title: 'ACVX 服务器没有响应', wait: '它仍在运行但没有响应，可能是电脑繁忙。你可以继续等待。', own: '停止服务器会中断正在运行的轮次；ACVX 随后会安全打开，不会自动重新发送任何内容。请先复制已输入但未发送的文字。', other: '该服务器不是由此窗口启动的，因此不会由它停止。如果等待无效，请在系统的任务管理器中结束 ACVX 的 node 进程。', stop: '停止并安全重新打开' },
    ja: { title: 'ACVX サーバーが応答しません', wait: '動作中ですが応答がありません。PC が混み合っている可能性があります。そのまま待つこともできます。', own: '停止すると実行中のターンは中断されます。その後 ACVX は安全に開き、自動で再送信することはありません。未送信の入力はコピーしておいてください。', other: 'このウィンドウが起動したサーバーではないため、停止しません。待っても直らない場合は、タスクマネージャーで ACVX の node プロセスを終了してください。', stop: '停止して安全に開き直す' },
    ko: { title: 'ACVX 서버가 응답하지 않습니다', wait: '아직 실행 중이지만 응답이 없습니다. 컴퓨터가 바쁠 수 있습니다. 더 기다려도 됩니다.', own: '서버를 중지하면 실행 중인 턴이 끊깁니다. 이후 ACVX는 안전하게 열리며 아무것도 스스로 다시 보내지 않습니다. 입력하고 보내지 않은 내용은 복사해 두세요.', other: '이 창이 시작한 서버가 아니므로 중지하지 않습니다. 기다려도 해결되지 않으면 작업 관리자에서 ACVX의 node 프로세스를 종료하세요.', stop: '중지하고 안전하게 다시 열기' },
    fr: { title: 'Le serveur ACVX ne répond pas', wait: 'Il tourne encore mais ne répond pas, peut-être parce que l’ordinateur est occupé. Vous pouvez attendre.', own: 'L’arrêter interrompt les tours en cours ; ACVX s’ouvre ensuite en sécurité et ne renvoie rien de lui-même. Copiez ce que vous avez saisi sans l’envoyer.', other: 'Cette fenêtre n’a pas démarré ce serveur et ne l’arrête donc pas. Si l’attente ne suffit pas, terminez le processus node d’ACVX dans le gestionnaire de tâches.', stop: 'Arrêter et rouvrir en sécurité' },
    de: { title: 'Der ACVX-Server antwortet nicht', wait: 'Er läuft noch, antwortet aber nicht, vielleicht weil der Computer ausgelastet ist. Sie können warten.', own: 'Beim Beenden werden laufende Durchgänge abgebrochen; ACVX öffnet danach sicher und sendet nichts von selbst erneut. Kopieren Sie, was Sie eingegeben und nicht gesendet haben.', other: 'Dieses Fenster hat den Server nicht gestartet und beendet ihn daher nicht. Hilft Warten nicht, beenden Sie den node-Prozess von ACVX im Task-Manager.', stop: 'Beenden und sicher öffnen' },
    es: { title: 'El servidor de ACVX no responde', wait: 'Sigue en marcha pero no responde, quizá porque el equipo está ocupado. Puedes esperar.', own: 'Detenerlo corta los turnos en curso; después ACVX se abre de forma segura y no reenvía nada por sí solo. Copia lo que hayas escrito sin enviar.', other: 'Esta ventana no inició ese servidor, así que no lo detiene. Si esperar no sirve, finaliza el proceso node de ACVX en el administrador de tareas.', stop: 'Detener y reabrir de forma segura' },
    pt: { title: 'O servidor do ACVX não responde', wait: 'Ele ainda está em execução, mas não responde, talvez porque o computador esteja ocupado. Você pode esperar.', own: 'Pará-lo interrompe os turnos em execução; depois o ACVX abre com segurança e não reenvia nada sozinho. Copie o que você digitou e não enviou.', other: 'Esta janela não iniciou esse servidor, por isso não o para. Se esperar não resolver, encerre o processo node do ACVX no gerenciador de tarefas.', stop: 'Parar e reabrir com segurança' },
    th: { title: 'เซิร์ฟเวอร์ ACVX ไม่ตอบสนอง', wait: 'ยังทำงานอยู่แต่ไม่ตอบสนอง อาจเพราะเครื่องกำลังยุ่ง คุณรอต่อได้', own: 'การหยุดจะตัดรอบที่กำลังทำงาน จากนั้น ACVX จะเปิดอย่างปลอดภัยและไม่ส่งอะไรซ้ำเอง โปรดคัดลอกข้อความที่พิมพ์ไว้แต่ยังไม่ได้ส่ง', other: 'หน้าต่างนี้ไม่ได้เริ่มเซิร์ฟเวอร์นั้นจึงไม่หยุดให้ หากรอแล้วไม่หาย ให้จบโปรเซส node ของ ACVX ในตัวจัดการงานของเครื่อง', stop: 'หยุดและเปิดใหม่อย่างปลอดภัย' },
  };
  // an open dialog covers everything outside it and takes no press there: the card goes into it, and out again
  const place = (el) => {
    const open = [...document.querySelectorAll('dialog[open]')];
    const to = open.find((d) => d.contains(document.activeElement) && !open.some((x) => x !== d && d.contains(x))) ?? open.at(-1) ?? document.body ?? document.documentElement;
    if (el.parentNode !== to) to.append(el);
  };
  let moving = null;
  window.__acvxHung = ({ on, own }) => {
    clearInterval(moving);
    document.getElementById('acvx-hung')?.remove();
    if (!on) return;
    const t = copy[(document.documentElement.lang || navigator.language || 'en').split('-')[0]] || copy.en;
    const el = document.createElement('section');
    el.id = 'acvx-hung';
    el.setAttribute('role', 'alert');
    el.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483000;width:min(400px,calc(100vw - 32px));padding:14px 16px;border:1px solid var(--line-strong,#343941);border-radius:12px;background:var(--raised,#1c1f23);color:var(--ink,#e7e4dd);font:13px/1.5 var(--sans,system-ui,sans-serif);display:grid;gap:8px';
    const add = (tag, text) => { const x = document.createElement(tag); x.textContent = text; el.append(x); return x; };
    add('strong', t.title).style.fontSize = '14px';
    add('div', t.wait);
    add('div', own ? t.own : t.other);
    if (own) {
      const b = add('button', t.stop);
      b.type = 'button';
      b.className = 'btn small';
      b.style.justifySelf = 'end';
      b.addEventListener('click', () => { b.disabled = true; location.href = '__ACVX_STOP__'; });
    }
    place(el);
    moving = setInterval(() => place(el), 400);
  };
})();
