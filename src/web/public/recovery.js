/*
 * ACVX was opened safely after its server ended by itself: what was cut off, for you to look at, one request at a time.
 * Nothing is sent from here but by a button you press (web/safe.mjs).
 */
import { S, $, api, app, askYes, baseName, fmtTime, guard, h, toast } from './ui.js';
import { locale, tf, tr } from './i18n.js';
import { icon } from './icons.js';

const RAN = { no: 'Chưa chạy', maybe: 'Có thể đã chạy', unknown: 'Chưa xác định' };
let told = null; // the language the page for when there is no server has
let bar = null;

const load = () => api(`recovery?lang=${encodeURIComponent(locale())}`);

function changeText(x) {
  if (x.change?.looking) return tr('đang so tệp với lúc trước lượt…');
  if (!x.change) return tr('Tệp đã đổi: chưa xác định');
  const more = x.change.files - x.change.list.length;
  return `${tf`${x.change.files} tệp đã đổi`}${x.change.list.length ? `: ${x.change.list.join(', ')}${more > 0 ? ` +${more}` : ''}` : ''}${x.change.concurrent ? ` (${tr('có chat khác cùng thư mục')})` : ''}`;
}

export async function openRecovery() {
  let d = await guard(load);
  if (!d) return;
  let timer = null;
  const list = h('ul', { class: 'board-list recovery-list' });
  const dlg = h('dialog', { class: 'small-dialog recovery-dialog', 'aria-labelledby': 'recovery-h' }, h('div', { class: 'dialog-form' },
    h('div', { class: 'dialog-head' }, h('h2', { id: 'recovery-h' }, tr('Việc bị ngắt')), h('button', { type: 'button', class: 'btn ghost icon', 'aria-label': tr('Đóng'), onclick: () => dlg.close() }, icon('x', { size: 16 }))),
    h('p', { class: 'hint' }, tr('Xem tệp đã đổi rồi tiếp tục từng việc. ACVX không tự gửi lại việc nào.')),
    list,
    d.safe ? h('div', { class: 'dialog-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => endSafe(dlg) }, tr('Thoát chế độ mở an toàn'))) : null));
  const draw = () => {
    clearTimeout(timer);
    list.replaceChildren(...(d.items.length ? d.items.map((x) => h('li', { class: 'board-item' },
      h('div', { class: 'recovery-name', title: x.cwd }, h('b', {}, x.title || tr('Chat chưa đặt tên')), h('span', { class: 'hint' }, ` · ${baseName(x.cwd)}`)),
      h('div', {}, h('span', { class: `recovery-ran ${x.ran}` }, x.running ? tr('Đang chạy') : tr(RAN[x.ran])), h('span', { class: 'hint' }, ` · ${x.at ? tf`gửi lúc ${fmtTime(x.at)}` : tr('không rõ lúc gửi')}`)),
      x.steps.length ? h('div', { class: 'hint' }, tf`Bước cuối chưa có kết quả: ${x.steps.join(', ')}`) : null,
      h('div', { class: 'hint recovery-files' }, changeText(x)),
      x.queued ? h('div', { class: 'hint' }, tf`${x.queued} tin trong hàng chờ, chưa gửi`) : null,
      h('div', { class: 'recovery-actions' },
        h('button', { type: 'button', class: 'btn small', onclick: () => { dlg.close(); app.showChat(x.chat); } }, tr('Xem thay đổi')),
        x.running ? null : h('button', { type: 'button', class: 'btn small', onclick: () => guard(async () => {
          if (x.ran !== 'no' && !await askYes(tr('Việc này có thể đã chạy một phần. Bạn đã xem tệp đã đổi và vẫn muốn tiếp tục?'))) return;
          await api(`chats/${encodeURIComponent(x.chat)}/resume`, { method: 'POST', body: {} });
          d = await load(); draw();
        }) }, tr('Tiếp tục việc này')))))
      : [h('li', { class: 'hint' }, tr('Không có việc nào bị ngắt trong 7 ngày qua.'))]));
    if (d.items.some((x) => x.change?.looking)) timer = setTimeout(async () => { const n = await load().catch(() => null); if (n && dlg.isConnected) { d = n; draw(); } }, 2000);
  };
  dlg.addEventListener('close', () => { clearTimeout(timer); dlg.remove(); });
  document.body.append(dlg);
  draw();
  dlg.showModal();
}

async function endSafe(dlg = null) {
  if (!await askYes(tr('Lịch hẹn, Telegram và các việc nền sẽ hoạt động lại. Việc bị ngắt và tin đang giữ vẫn chờ bạn gửi. Thoát chế độ mở an toàn?'))) return;
  await guard(async () => {
    const d = await api('recovery/end', { method: 'POST', body: {} });
    if (S.ov) S.ov.safe = d.safe;
    dlg?.close();
    draw();
    toast(d.skipped ? tf`Đã thoát chế độ mở an toàn. ${d.skipped} lịch hẹn quá giờ được bỏ qua lần này.` : tr('Đã thoát chế độ mở an toàn.'));
  });
}

async function draw() {
  if (!S.ov?.safe) { bar?.remove(); bar = null; return; }
  if (bar) return;
  bar = h('div', { class: 'safe-bar', role: 'status' });
  $('#chat-head').after(bar);
  const d = await load().catch(() => null);
  if (!bar) return;
  const n = d?.items.length;
  bar.replaceChildren(...[h('b', {}, tr('Đang mở an toàn')), h('span', {}, n ? tf`${n} chat bị ngắt` : d ? tr('không có chat bị ngắt') : tr('chưa đọc được việc bị ngắt')),
    n === 0 ? null : h('button', { type: 'button', class: 'btn small primary', onclick: openRecovery }, tr('Xem thay đổi')),
    h('button', { type: 'button', class: 'btn small ghost', onclick: () => endSafe() }, tr('Thoát chế độ mở an toàn'))].filter(Boolean));
}

/** With every overview that is read. */
export function showRecovery() {
  draw();
  if (told !== locale()) { told = locale(); load().catch(() => {}); }
}

/** For Settings: the button on the page for when there is no server, and the way here by hand. */
export function recoverySettings(on) {
  return h('div', {}, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: on, onchange: (e) => guard(() => api('recovery/button', { method: 'POST', body: { on: e.target.checked } })) }), tr('Hiện nút “Mở lại an toàn” khi máy chủ dừng')),
    h('p', { class: 'hint' }, tr('Chỉ có trong ứng dụng máy tính. ACVX không bao giờ tự mở lại.')),
    h('button', { type: 'button', class: 'btn small', onclick: openRecovery }, tr('Xem việc bị ngắt')));
}
