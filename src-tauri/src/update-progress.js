(() => {
  // Progress of a desktop update, pushed by the native updater (updates.rs) through eval:
  // window.__acvxUpdate({ phase, version, done, total }). Non-modal, so the chat stays usable.
  const copy = {
    vi: { download: 'Đang tải ACVX {v}', verify: 'Đã tải xong, đang kiểm tra chữ ký…', install: 'Đang cài ACVX {v}. Ứng dụng sẽ tự mở lại sau ít giây.', failed: 'Cập nhật không thành công', left: 'còn khoảng {t}', calc: 'đang tính thời gian…', close: 'Đóng', note: 'Có thể tiếp tục dùng ACVX trong lúc tải.', now: 'Cập nhật {v}', nowTip: 'Đã có ACVX {v}. Bấm để tải và cài ngay.' },
    en: { download: 'Downloading ACVX {v}', verify: 'Downloaded, verifying the signature…', install: 'Installing ACVX {v}. The app restarts in a few seconds.', failed: 'Update failed', left: 'about {t} left', calc: 'estimating time…', close: 'Close', note: 'You can keep using ACVX while it downloads.', now: 'Update to {v}', nowTip: 'ACVX {v} is available. Click to download and install now.' },
    zh: { download: '正在下载 ACVX {v}', verify: '下载完成，正在验证签名…', install: '正在安装 ACVX {v}，应用将在几秒后重新启动。', failed: '更新失败', left: '剩余约 {t}', calc: '正在估算时间…', close: '关闭', note: '下载期间可以继续使用 ACVX。', now: '更新到 {v}', nowTip: 'ACVX {v} 已发布。点击立即下载并安装。' },
    ja: { download: 'ACVX {v} をダウンロード中', verify: 'ダウンロード完了。署名を確認しています…', install: 'ACVX {v} をインストール中です。数秒後に再起動します。', failed: '更新に失敗しました', left: '残り約 {t}', calc: '残り時間を計算中…', close: '閉じる', note: 'ダウンロード中も ACVX を使えます。', now: '{v} に更新', nowTip: 'ACVX {v} が利用可能です。クリックするとすぐにダウンロードしてインストールします。' },
    ko: { download: 'ACVX {v} 다운로드 중', verify: '다운로드 완료, 서명 확인 중…', install: 'ACVX {v} 설치 중입니다. 몇 초 후 다시 시작됩니다.', failed: '업데이트 실패', left: '약 {t} 남음', calc: '남은 시간 계산 중…', close: '닫기', note: '다운로드 중에도 ACVX를 계속 사용할 수 있습니다.', now: '{v}(으)로 업데이트', nowTip: 'ACVX {v}을(를) 사용할 수 있습니다. 클릭하면 바로 다운로드하고 설치합니다.' },
    fr: { download: 'Téléchargement d’ACVX {v}', verify: 'Téléchargé, vérification de la signature…', install: 'Installation d’ACVX {v}. L’app redémarre dans quelques secondes.', failed: 'Échec de la mise à jour', left: 'environ {t} restantes', calc: 'estimation du temps…', close: 'Fermer', note: 'Vous pouvez continuer à utiliser ACVX pendant le téléchargement.', now: 'Mettre à jour vers {v}', nowTip: 'ACVX {v} est disponible. Cliquez pour le télécharger et l’installer maintenant.' },
    de: { download: 'ACVX {v} wird geladen', verify: 'Geladen, Signatur wird geprüft…', install: 'ACVX {v} wird installiert. Die App startet in wenigen Sekunden neu.', failed: 'Update fehlgeschlagen', left: 'noch etwa {t}', calc: 'Zeit wird geschätzt…', close: 'Schließen', note: 'ACVX bleibt während des Downloads nutzbar.', now: 'Auf {v} aktualisieren', nowTip: 'ACVX {v} ist verfügbar. Klicken, um es jetzt zu laden und zu installieren.' },
    es: { download: 'Descargando ACVX {v}', verify: 'Descargado, verificando la firma…', install: 'Instalando ACVX {v}. La app se reinicia en unos segundos.', failed: 'La actualización falló', left: 'quedan unos {t}', calc: 'calculando el tiempo…', close: 'Cerrar', note: 'Puedes seguir usando ACVX mientras se descarga.', now: 'Actualizar a {v}', nowTip: 'ACVX {v} está disponible. Haz clic para descargarlo e instalarlo ahora.' },
    pt: { download: 'Baixando ACVX {v}', verify: 'Baixado, verificando a assinatura…', install: 'Instalando ACVX {v}. O app reinicia em alguns segundos.', failed: 'Falha na atualização', left: 'faltam cerca de {t}', calc: 'calculando o tempo…', close: 'Fechar', note: 'Você pode continuar usando o ACVX durante o download.', now: 'Atualizar para {v}', nowTip: 'ACVX {v} está disponível. Clique para baixar e instalar agora.' },
    th: { download: 'กำลังดาวน์โหลด ACVX {v}', verify: 'ดาวน์โหลดเสร็จแล้ว กำลังตรวจลายเซ็น…', install: 'กำลังติดตั้ง ACVX {v} แอปจะเปิดใหม่ในไม่กี่วินาที', failed: 'อัปเดตไม่สำเร็จ', left: 'เหลืออีกประมาณ {t}', calc: 'กำลังประเมินเวลา…', close: 'ปิด', note: 'ใช้ ACVX ต่อได้ระหว่างดาวน์โหลด', now: 'อัปเดตเป็น {v}', nowTip: 'มี ACVX {v} แล้ว คลิกเพื่อดาวน์โหลดและติดตั้งทันที' },
  };
  let started = 0;
  let speed = 0; // bytes/s, smoothed
  let last = null;
  const lang = () => copy[(document.documentElement.lang || navigator.language || 'en').split('-')[0]] || copy.en;
  const mb = (n) => (n / 1048576).toFixed(n < 10485760 ? 1 : 0);
  const duration = (s) => {
    const locale = document.documentElement.lang || undefined;
    const unit = s >= 90 ? ['minute', Math.round(s / 60)] : ['second', Math.max(1, Math.round(s))];
    try { return new Intl.NumberFormat(locale, { style: 'unit', unit: unit[0], unitDisplay: 'long' }).format(unit[1]); } catch { return `${unit[1]} ${unit[0]}s`; }
  };
  function card() {
    let el = document.getElementById('acvx-update');
    if (el) return el;
    el = document.createElement('section');
    el.id = 'acvx-update';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:70;width:min(360px,calc(100vw - 32px));padding:14px 16px;border:1px solid var(--line-strong,#343941);border-radius:12px;background:var(--raised,#1c1f23);color:var(--ink,#e7e4dd);box-shadow:0 12px 40px rgba(0,0,0,.5);font:13px/1.45 var(--sans,system-ui,sans-serif);display:grid;gap:8px';
    el.innerHTML = '<strong data-k="title" style="font-size:14px"></strong>'
      + '<div data-k="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" style="height:6px;border-radius:3px;background:var(--line,#262a2f);overflow:hidden"><div data-k="fill" style="height:100%;width:0;background:var(--accent-ink,#6fd3b8);transition:width .25s ease-out"></div></div>'
      + '<div data-k="line" style="display:flex;justify-content:space-between;gap:12px;color:var(--ink-soft,#b9b6ae);font-variant-numeric:tabular-nums"><span data-k="pct"></span><span data-k="eta"></span></div>'
      + '<div data-k="note" style="color:var(--mute,#858a92);font-size:12px"></div>'
      + '<button type="button" data-k="close" class="btn small" hidden style="justify-self:end"></button>';
    el.querySelector('[data-k="close"]').addEventListener('click', () => el.remove());
    (document.body || document.documentElement).append(el);
    return el;
  }
  function render(s) {
    const t = lang();
    const el = card();
    const $ = (k) => el.querySelector(`[data-k="${k}"]`);
    const v = s.version || '';
    const bar = $('bar'), fill = $('fill');
    $('close').hidden = s.phase !== 'error';
    bar.hidden = s.phase === 'error';
    $('close').textContent = t.close;
    if (s.phase === 'download') {
      const now = Date.now();
      if (!started || (last && s.done < last.done)) { started = now; speed = 0; last = null; }
      if (last && now > last.at) {
        const rate = ((s.done - last.done) * 1000) / (now - last.at);
        speed = speed ? speed * 0.8 + rate * 0.2 : rate;
      }
      last = { done: s.done, at: now };
      const pct = s.total ? Math.min(100, Math.floor((s.done * 100) / s.total)) : null;
      $('title').textContent = t.download.replace('{v}', v);
      fill.style.width = pct == null ? '35%' : `${pct}%`;
      if (pct == null) bar.removeAttribute('aria-valuenow'); else bar.setAttribute('aria-valuenow', String(pct));
      $('pct').textContent = (pct == null ? '' : `${pct}% · `) + `${mb(s.done)}${s.total ? ` / ${mb(s.total)}` : ''} MB`;
      const remain = s.total && speed > 0 ? (s.total - s.done) / speed : null;
      $('eta').textContent = remain == null || now - started < 1500 ? t.calc : t.left.replace('{t}', duration(remain));
      $('note').textContent = t.note;
    } else if (s.phase === 'verify' || s.phase === 'install') {
      $('title').textContent = (s.phase === 'verify' ? t.verify : t.install).replace('{v}', v);
      fill.style.width = '100%';
      bar.setAttribute('aria-valuenow', '100');
      $('pct').textContent = '100%';
      $('eta').textContent = '';
      $('note').textContent = '';
    } else if (s.phase === 'error') {
      $('title').textContent = t.failed;
      fill.style.width = '0';
      $('pct').textContent = '';
      $('eta').textContent = '';
      $('note').textContent = s.message || '';
      started = 0;
    } else {
      el.remove();
    }
  }
  // "Update now" button in the chat header, shown while a newer signed version is available.
  // Clicking it navigates to a path the native window intercepts (main.rs) to start the update.
  let ready = null;
  let busy = false;
  const start = () => location.assign('/__acvx/update-now');
  function button() {
    let el = document.getElementById('acvx-update-now');
    if (!ready || busy) { el?.remove(); return; }
    const t = lang();
    if (!el) {
      el = document.createElement('button');
      el.id = 'acvx-update-now';
      el.type = 'button';
      el.className = 'btn update-now';
      el.addEventListener('click', start);
      const head = document.getElementById('chat-head');
      const anchor = document.getElementById('toggle-files');
      if (head && anchor?.parentNode === head) head.insertBefore(el, anchor);
      else { el.classList.add('floating'); (document.body || document.documentElement).append(el); }
    }
    el.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg><span></span>';
    el.lastChild.textContent = t.now.replace('{v}', ready);
    el.title = t.nowTip.replace('{v}', ready);
  }
  // Settings (app.js) reads this and listens for acvx:update-state to draw its update section.
  window.acvxUpdates = { current: '__ACVX_VERSION__', available: null, busy: false, check: start };
  const publish = () => {
    Object.assign(window.acvxUpdates, { available: ready, busy });
    window.dispatchEvent(new Event('acvx:update-state'));
  };
  const whenReady = (fn) => {
    if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', fn, { once: true });
    else fn();
  };
  window.__acvxUpdate = (s) => {
    // the progress card replaces the button; a failed update offers it again
    busy = s.phase === 'download' || s.phase === 'verify' || s.phase === 'install';
    whenReady(() => { render(s); button(); publish(); });
  };
  window.__acvxUpdateReady = (version) => {
    ready = version || null;
    whenReady(() => { button(); publish(); });
  };
})();
