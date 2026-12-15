import { tr, locale } from './i18n.js';
export function remoteSettings(body, { h, api, guard, chat }) {
  const origin = h('input', { type: 'url', required: true, placeholder: 'https://remote.example.com',
    'aria-label': tr('Địa chỉ Relay'), value: localStorage.getItem('acvx.remote.origin') || '' });
  const control = h('input', { type: 'checkbox' });
  const approval = h('input', { type: 'checkbox' });
  const selected = new Set();
  const running = new Set();
  const maxExtra = 10, maxTotal = 20;
  const list = h('div', { class: 'remote-chats' });
  const summary = h('strong');
  let rows = [], expanded = false;
  const search = h('input', { type: 'search', placeholder: tr('Tìm trong tất cả chat hoặc dự án'), oninput: renderChats });
  const expand = h('button', { type: 'button', class: 'btn small', onclick: () => {
    expanded = !expanded;
    renderChats();
  } });
  const more = h('section', { class: 'remote-picker' }, summary, search, list, expand);
  function count() {
    const extra = [...selected].filter(id => !running.has(id)).length;
    summary.textContent = tr('Đã chọn') + ' ' + selected.size + '/' + maxTotal + ' · ' + tr('Chat khác') + ' ' + extra + '/' + maxExtra;
    for (const input of list.querySelectorAll('input')) {
      input.disabled = !input.checked && (selected.size >= maxTotal || (!running.has(input.value) && extra >= maxExtra));
    }
    button.disabled = busy || !selected.size;
  }
  function renderChats() {
    const q = search.value.trim().toLowerCase();
    const visible = q ? rows.filter(r => [r.title, r.cwd, r.id].join(' ').toLowerCase().includes(q))
      : expanded ? rows : rows.filter((r, i) => i < running.size + maxExtra || selected.has(r.id));
    expand.hidden = !!q || rows.length <= running.size + maxExtra;
    expand.textContent = expanded ? tr('Thu gọn') : tr('Xem tất cả (') + rows.length + ')';
    list.replaceChildren();
    for (const row of visible) {
      const check = h('input', { type: 'checkbox', value: row.id, onchange: () => {
        if (check.checked) selected.add(row.id);
        else selected.delete(row.id);
        count();
      } });
      check.checked = selected.has(row.id);
      list.append(h('label', {}, check, h('span', {},
        row.running ? h('strong', { class: 'remote-running' }, tr('Đang chạy ·') + ' ') : null,
        (row.title || row.id) + (row.id === chat?.id ? tr(' · Đang mở') : ''), h('small', { class: 'hint' }, row.cwd))));
    }
    if (!visible.length) list.append(tr('Không có chat phù hợp.'));
    count();
  }
  function confirmSelection(message) {
    return confirm(message + '\n' + rows.filter(r => selected.has(r.id)).map(r => '• ' + (r.title || r.id)).join('\n'));
  }
  const token = h('input', { type: 'password', autocomplete: 'off', maxlength: 128, placeholder: 'ACVX_RELAY_TOKEN' });
  let localOrigin, edited = false;
  const useLocal = () => !!localOrigin && origin.value.trim() === localOrigin && !token.value;
  function updateHint() {
    token.placeholder = useLocal() ? tr('Tự dùng khoá trên máy này') : 'ACVX_RELAY_TOKEN';
  }
  for (const field of [origin, token]) field.addEventListener('input', () => {
    edited = true;
    updateHint();
  });
  const button = h('button', { class: 'btn primary', type: 'submit', disabled: true }, tr('Tạo mã QR'));
  const pair = h('section', { class: 'remote-pair' });
  const devices = h('section', { class: 'remote-list' });
  const form = h('form', { class: 'remote-form', onsubmit: event => {
    event.preventDefault();
    if (!selected.size || !confirmSelection(tr("Chia sẻ các chat sau với điện thoại?"))) return;
    if ((control.checked || approval.checked) && !confirm(tr('Quyền đã chọn áp dụng cho tất cả chat được chia sẻ. Điện thoại có thể cho phép agent chạy lệnh và sửa tệp. Chỉ cấp cho thiết bị bạn tin cậy.'))) return;
    localStorage.setItem('acvx.remote.origin', origin.value.trim());
    command('pair', { origin: origin.value, token: token.value, useLocal: useLocal(), chat: selected.has(chat?.id) ? chat.id : selected.values().next().value, chats: [...selected], control: control.checked, approval: approval.checked });
  } },
  h('h3', {}, tr('Ghép nối điện thoại')),
  more,
  h('section', { class: 'remote-options' },
  h('label', {}, tr('Địa chỉ Relay của bạn'), origin),
  h('label', {}, tr('Khoá Relay'), token),
  h('p', { class: 'hint' }, tr('Chỉ dùng máy chủ do bạn tin cậy vận hành. Trang web từ máy chủ này sẽ đọc được chat trên điện thoại.')),
  h('label', { class: 'remote-control' }, control, tr('Cho phép gửi tin, ảnh và dừng lượt')),
  h('label', { class: 'remote-control' }, approval, tr('Cho phép xem và duyệt từng yêu cầu công cụ')),
  h('div', {}, button)));
  body.append(form, pair, devices, h('p', { class: 'hint' },
    tr('Khi còn thiết bị được ghép nối, ACVX chạy nền trên PC. Thu hồi tất cả thiết bị để tắt truy cập từ xa.')));
  let timer, last = '', busy = false;
  guard(async () => {
    rows = await api('chats');
    rows.sort((a, b) => Number(!!b.running) - Number(!!a.running));
    for (const row of rows) {
      if (!row.running) break;
      running.add(row.id);
      if (selected.size < maxTotal) selected.add(row.id);
    }
    renderChats();
  });
  function draw(state) {
    localOrigin = state.localOrigin;
    if (!edited && localOrigin) origin.value = localOrigin;
    updateHint();
    if (!body.isConnected) return;
    const { invite, devices: rows } = state;
    form.hidden = Boolean(invite);
    pair.hidden = !invite;
    const stamp = JSON.stringify([invite?.id, invite?.code, invite?.connected, rows]);
    if (stamp !== last) {
      last = stamp;
      pair.replaceChildren();
      if (invite) {
        const info = h('div', { class: 'remote-form' },
          h('h3', {}, invite.titles.join(' · ')), h('span', {}, rights(invite)),
          h('p', { class: 'hint' }, invite.connected ? tr('Dùng camera điện thoại quét mã QR. Chỉ duyệt khi mã trên hai màn hình trùng nhau.') : tr('Đang kết nối Relay…')),
          h('span', { class: 'hint', 'data-countdown': true }));
        if (invite.code) info.append(h('strong', { class: 'remote-code' }, invite.code),
          h('button', { class: 'btn primary', onclick: () => command('approve', { id: invite.id, code: invite.code }) }, tr('Mã khớp, cho phép')));
        else info.append(h('button', { class: 'btn', onclick: () => guard(async () => {
          await navigator.clipboard.writeText(invite.url);
        }) }, tr('Sao chép liên kết ghép nối')));
        info.append(h('button', { class: 'btn ghost', onclick: () => command('cancel') }, tr('Huỷ ghép nối')));
        pair.append(h('img', { src: invite.qr, alt: tr('Mã ghép nối ACVX'), width: 220, height: 220 }), info);
      }
      devices.replaceChildren(h('h3', {}, tr('Thiết bị đã ghép nối')));
      if (!rows.length) devices.append(h('p', { class: 'hint' }, tr('Chưa có điện thoại nào được cấp quyền.')));
      for (const d of rows) devices.append(h('div', { class: 'remote-device' },
        h('div', {}, h('strong', {}, d.titles.join(' · ')),
          h('p', { class: 'hint' }, (d.online ? tr('Đang kết nối') : tr('Ngoại tuyến')) + ' · ' + rights(d) + (d.subscribed ? tr(' · Đã bật thông báo') : '') +
            ' · ' + new Date(d.at).toLocaleString(locale()) + ' · ' + d.origin)),
        h('button', { type: 'button', class: 'btn small', onclick: () => {
          if (!selected.size) return alert(tr('Chọn chat ở trên trước.'));
          if (confirmSelection(tr('Thêm các chat sau vào thiết bị này với quyền ') + rights(d) + '?')) command('extend', { id: d.id, chats: [...selected] });
        } }, tr('Thêm chat đã chọn')),
        h('button', { class: 'btn small', onclick: () => {
          if (confirm(tr('Thu hồi tất cả chat đã cấp cho kết nối này?'))) command('revoke', { id: d.id });
        } }, tr('Thu hồi'))));
    }
    if (invite) pair.querySelector('[data-countdown]').textContent = tr('Mã hết hạn sau ') + Math.max(0, Math.ceil((invite.until - Date.now()) / 1000)) + tr(' giây');
  }
  function rights(item) {
    return [item.control && tr('Điều khiển'), item.approval && tr('Duyệt công cụ')].filter(Boolean).join(' · ') || tr('Chỉ xem');
  }
  let generation = 0;
  async function command(action, data = {}) {
    if (busy) return;
    busy = true;
    generation++;
    button.disabled = true;
    const result = await guard(() => api('remote/' + action, { method: 'POST', body: data }));
    if (result) { token.value = ''; draw(result); }
    busy = false;
    count();
  }
  async function refresh() {
    if (!body.isConnected || !body.closest('dialog')?.open) return;
    const before = generation;
    if (!busy) {
      const state = await api('remote').catch(() => null);
      if (state && before === generation) draw(state);
    }
    timer = setTimeout(refresh, pair.hidden ? 5000 : 1000);
  }
  timer = setTimeout(refresh, 0);
  body.closest('dialog')?.addEventListener('close', () => { clearTimeout(timer); body.remove(); }, { once: true });
}
