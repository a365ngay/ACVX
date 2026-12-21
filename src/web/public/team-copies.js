/* Settings → Nhóm agent: copies of a project a team left behind, deleted only when you say so. */

import { api, baseName, fmtTime, guard, h, toast, askYes } from './ui.js';
import { diffEl } from './checkpoints.js';
import { tr, tf } from './i18n.js';

export async function renderTeamCopies(box) {
  let copies;
  try { ({ copies } = await api('team-copies')); } catch (e) {
    box.replaceChildren(h('p', { class: 'hint', role: 'alert' }, e.message, ' ',
      h('button', { type: 'button', class: 'btn small', onclick: () => renderTeamCopies(box) }, tr('Thử lại'))));
    return;
  }
  show(box, copies);
}

function show(box, copies) {
  box.replaceChildren(copies.length
    ? h('ul', { class: 'team-copies' }, copies.map((c) => row(box, c)))
    : h('p', { class: 'hint' }, tr('Không có bản sao nào còn lại.')));
}

function row(box, c) {
  const name = c.task || c.name;
  const slot = h('div', { class: 'cp-diff', hidden: true });
  const view = h('button', { type: 'button', class: 'btn small', disabled: c.busy || c.gone, 'aria-expanded': 'false', onclick: () => guard(async () => {
    if (slot.hidden && !slot.firstChild) {
      view.disabled = true;
      try {
        const d = await api(`team-copies/${encodeURIComponent(c.name)}/diff`);
        slot.append(d.text.trim() ? diffEl(d.text) : h('p', { class: 'hint' }, d.lost ? tr('Không còn dự án gốc nên không xem được thay đổi.') : tr('Agent chưa thay đổi gì trong bản sao này.')),
          d.cut ? h('p', { class: 'hint' }, tr('Thay đổi quá dài, chỉ hiện phần đầu.')) : '');
      } finally { view.disabled = false; }
    }
    slot.hidden = !slot.hidden;
    view.setAttribute('aria-expanded', String(!slot.hidden));
  }) }, tr('Xem thay đổi'));
  const why = c.gone ? tr('thư mục không còn') : c.why === 'undecided' ? tr('review không chọn được bản nào') : c.why === 'conflict' ? tr('không gộp được vào dự án') : c.why === 'uncertain' ? tr('có bước chưa rõ kết quả, cần kiểm tra') : null;
  const del = h('button', { type: 'button', class: 'btn small danger', disabled: c.busy, 'aria-label': tf`Xoá bản sao ${name}`, onclick: () => guard(async () => {
    const { files, lost } = await api(`team-copies/${encodeURIComponent(c.name)}/diff`);
    if (!await askYes(lost ? tf`Không còn dự án gốc nên không xem được thay đổi trong bản sao "${name}". Chuyển cả thư mục sang chỗ lưu riêng?` : !files ? tf`Xoá bản sao ${name}? Trong đó không có thay đổi nào.` : `${tf`${files} tệp đã đổi trong bản sao này.`}\n\n` + tf`Xoá bản sao "${name}"?\n\nThay đổi trong đó chưa có trong dự án. ACVX giữ lại một bản vá để bạn lấy lại khi cần. Thư mục dự án không bị đụng tới.`)) return;
    del.disabled = true;
    try {
      const r = await api(`team-copies/${encodeURIComponent(c.name)}?files=${files}`, { method: 'DELETE' });
      show(box, r.copies);
      box.tabIndex = -1;
      box.focus({ preventScroll: true });
      toast(r.saved ? tf`Đã xoá bản sao. Thay đổi được giữ ở ${r.saved}` : tr('Đã xoá bản sao'));
    } finally { del.disabled = false; }
  }) }, tr('Xoá'));
  return h('li', {},
    h('div', { class: 'team-copy' },
      h('div', { class: 'team-copy-text' }, h('b', {}, name),
        h('span', { class: 'hint' }, [c.project ? baseName(c.project) : tr('không rõ dự án'), fmtTime(c.at), c.busy ? tr('đang chạy') : null, why].filter(Boolean).join(' · ')),
        h('span', { class: 'hint mono' }, c.path)),
      h('div', { class: 'row' }, view, del)),
    slot);
}
