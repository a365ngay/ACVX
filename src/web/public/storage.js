/* Settings → Dữ liệu & chuyển máy: what ACVX's data takes on this computer, and clearing it. */

import { S, $, h, api, fmtTime, guard } from './ui.js';
import { tr, tf, locale } from './i18n.js';

const fmtSize = (n) => {
  const [unit, by] = n >= 1e9 ? ['GB', 1e9] : ['MB', 1e6];
  return `${(n / by).toLocaleString(locale(), { maximumFractionDigits: 1 })} ${unit}`;
};

export function settingsStorage(body) {
  const box = h('section', { class: 'storage', 'aria-labelledby': 'storage-h' });
  body.append(box);
  let use = S.storageUse ?? null; // what was counted last, until the new count is here
  let timer = null;
  const here = () => box.isConnected && $('#settings').open;

  const paint = (v) => {
    const total = use && use.undo + use.chats + use.attachments + use.index;
    const send = (path, how) => guard(async () => { paint(await api(path, how)); });
    const auto = h('input', { type: 'checkbox', checked: v.auto, onchange: (e) => send('storage', { method: 'PATCH', body: { auto: e.target.checked } }) });
    const days = h('select', { id: 'storage-days', onchange: (e) => send('storage', { method: 'PATCH', body: { days: Number(e.target.value) } }) },
      [7, 30, 90].map((n) => h('option', { value: String(n), selected: n === v.days }, tf`${n} ngày`)));
    const w = v.working;
    const last = v.last ? tf`Lần dọn gần nhất: ${fmtTime(v.last.at)}, giảm ${fmtSize(v.last.freed)}` : null;
    box.replaceChildren(
      h('h3', { id: 'storage-h' }, tr('Dung lượng')),
      h('p', {}, use ? tf`ACVX đang dùng ${fmtSize(total)}: mốc hoàn tác ${fmtSize(use.undo)} · chat ${fmtSize(use.chats)} · tệp đính kèm ${fmtSize(use.attachments)} · chỉ mục tìm kiếm ${fmtSize(use.index)}` : tr('Đang tính…')),
      h('p', { class: 'hint' }, tr('Mốc hoàn tác là bản chép tệp của dự án trước và sau mỗi lượt. Khi dọn, ACVX bỏ bản chép của tệp trên 50 MB, và của các tệp lớn nhất khi một dự án vượt 1 GB. Mã và tài liệu vẫn hoàn tác được; chat và tệp gốc trong dự án không bị đụng tới.')),
      h('label', { class: 'check' }, auto, tr('Tự dọn mỗi ngày')),
      h('div', { class: 'storage-days' }, h('label', { for: 'storage-days' }, tr('Giữ mốc hoàn tác ít nhất')), days),
      h('p', {}, w
        ? h('button', { type: 'button', class: 'btn', onclick: () => send('storage/tidy', { method: 'DELETE' }) }, tr('Dừng'))
        : h('button', { type: 'button', class: 'btn', onclick: () => send('storage/tidy', { method: 'POST' }) }, tr('Dọn ngay'))),
      h('p', { class: 'hint', 'aria-live': 'polite' }, w ? tf`Đang dọn ${w.done}/${w.all} dự án, đã giảm ${fmtSize(w.freed)}` : [last, v.last?.left ? tf`${v.last.left} dự án đang bận hoặc chưa dọn được, sẽ thử lại sau` : null].filter(Boolean).join(' · ')));
    clearTimeout(timer);
    if (w) timer = setTimeout(look, 1000);
    else if (paint.was) count();
    paint.was = Boolean(w);
  };
  const look = () => api('storage').then((v) => { if (here()) paint(v); }, () => { if (here()) timer = setTimeout(look, 3000); });
  const count = () => api('storage?use=1').then((v) => { S.storageUse = use = v.use; if (here()) { paint.was = false; paint(v); } }, () => {});
  look();
  count();
}
