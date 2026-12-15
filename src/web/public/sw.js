/*
 * ACVX service worker. It caches nothing: every request goes to the local server as usual. Its one
 * job is the installed app's own icon: that opens this page even when the ACVX server is not running,
 * and instead of the browser's "can't reach this page" it shows a page that starts ACVX (through
 * the acvx:// link the launcher registers) and reloads as soon as the server answers.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return; // API calls, scripts, files: straight to the server
  e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, {
    status: 503,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  })));
});

const OFFLINE = `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ACVX</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0f1420; color: #d6dbe6; font: 14px/1.5 system-ui, "Segoe UI", sans-serif; }
  main { max-width: 420px; padding: 24px; text-align: center; }
  h1 { font-size: 18px; margin: 0 0 8px; }
  p { margin: 0 0 16px; color: #9aa3b5; }
  a.btn { display: inline-block; padding: 8px 16px; border-radius: 8px; background: #3b82f6; color: #fff; text-decoration: none; font-weight: 600; }
  a.btn:focus-visible { outline: 2px solid #93c5fd; outline-offset: 2px; }
  small { display: block; margin-top: 16px; color: #6b7487; }
</style></head>
<body><main>
  <h1>ACVX chưa chạy</h1>
  <p id="msg">Đang khởi động ACVX… Cửa sổ sẽ tự mở lại khi sẵn sàng.</p>
  <a class="btn" id="start" href="acvx://start">Khởi động ACVX</a>
  <small>Nếu được hỏi, hãy cho phép mở ACVX. Bạn cũng có thể dùng lối tắt trên màn hình hoặc trong menu Start.</small>
</main>
<script>
  // This page must work without fetching any scripts.
  const labels = [["ACVX chưa chạy","ACVX is not running","ACVX 尚未运行","ACVX は起動していません","ACVX가 실행 중이 아닙니다","ACVX Il ne courait pas","ACVX nicht laufen","ACVX No se corre","ACVX Não corre","ACVX ไม่ทํางาน"],["Đang khởi động ACVX… Cửa sổ sẽ tự mở lại khi sẵn sàng.","Starting ACVX… The window will reopen when ready.","开始 ACVX窗口一旦准备好,就再打开了。","スタート ACVX窓が開くと、準備が整った。","시작하기 ACVX창문이 준비되면 다시 열립니다.","Début ACVXLa fenêtre s’ouvre quand elle est prête.","Startseite ACVXDas Fenster wird wieder geöffnet, wenn es bereit ist.","Comenzando ACVXLa ventana se abrirá cuando esté listo.","Começando ACVXA janela se reabre quando estiver pronta.","เริ่มต้น ACVX...หน้าต่างจะเปิดอีกครั้งเมื่อพร้อม"],["Khởi động ACVX","Start ACVX","开始 ACVX","スタート ACVX","시작하기 ACVX","Début ACVX","Startseite ACVX","Inicio ACVX","Começando ACVX","เริ่มต้น ACVX"],["ACVX vẫn chưa chạy. Bấm \"Khởi động ACVX\" hoặc mở lối tắt ACVX trên Desktop.","ACVX is still offline. Select Start ACVX or use the desktop shortcut.","ACVX 已关闭 已关联 已关节 已关 ACVX 或者使用桌面短片。","ACVX オフラインで、スタートを選択します ACVX デスクトップショートカットを使用する","ACVX 아직도 오프라인으로 진행 중입니다.Selection 시작 ACVX 또는 데스크톱 짧은 짧은 사용.","ACVX Il est en ligne. sélectionnez Démarrer ACVX Ou utiliser le shortcut de bureau.","ACVX Offline ist noch. Wählen Sie Start ACVX oder die Desktop-Shortcut verwenden.","ACVX Está en línea y selecciona Inicio ACVX Uso del Desktop Shortcut.","ACVX Está offline, selecione começo ACVX Ou use o desktop shortcut.","ACVX ยังคง offline. Select เริ่มต้น ACVX หรือใช้เครื่องสั้นเดสก์ท็อป"],["Nếu được hỏi, hãy cho phép mở ACVX. Bạn cũng có thể dùng lối tắt trên màn hình hoặc trong menu Start.","If prompted, allow ACVX to open. You can also use the desktop shortcut or the Start menu.","如果有要求,允许 ACVX 您也可以使用桌面短片或启动菜单。","必要なら、許可 ACVX オープンするには、デスクトップショートカットまたはスタートメニューも使用できます。","만약 원하는 경우, 허용 ACVX 또한 데스크톱 짧은 짧은 또는 시작 메뉴를 사용할 수 있습니다.","Si on le demande, on permet ACVX Vous pouvez également utiliser le menu Start ou le menu Desktop.","Wenn er versucht, erlauben ACVX Sie können auch den Desktop-Schnitt oder das Start-Menü verwenden.","Si se solicita, permita ACVX También puede utilizar el abreviado de escritorio o el menú Inicio.","Se for necessário, permita ACVX Você também pode usar o desktop ou o menu Iniciar.","หากต้องการให้อนุญาตให้ ACVX เปิด คุณยังสามารถใช้เครื่องพิมพ์สั้นหรือเมนูเริ่มต้น"]];
  const language = localStorage.getItem("acvx.language");
  const codes = ["vi","en","zh","ja","ko","fr","de","es","pt","th"];
  const code = codes.includes(language) ? language : navigator.languages.map(tag => tag.split("-")[0]).find(c => codes.includes(c)) || "en";
  document.documentElement.lang = code;
  const label = i => labels[i][codes.indexOf(code)];
  for (const [id,i] of [["h1",0],["#msg",1],["#start",2],["small",4]]) document.querySelector(id).textContent = label(i);
  // try once by itself, then wait for the server and come back to the app
  setTimeout(() => { location.href = 'acvx://start'; }, 300);
  let tries = 0;
  const poll = async () => {
    tries += 1;
    try {
      const r = await fetch('/healthz', { cache: 'no-store' });
      if (r.ok) { location.reload(); return; }
    } catch {}
    if (tries === 40) document.getElementById('msg').textContent = label(3);
    setTimeout(poll, 1500);
  };
  setTimeout(poll, 1500);
</script>
</body></html>`;
