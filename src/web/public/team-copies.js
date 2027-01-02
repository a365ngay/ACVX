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
  const put = h('button', { type: 'button', class: 'btn small', disabled: c.busy || c.gone, 'aria-label': tf`Đưa bản sao ${name} vào dự án`, onclick: () => guard(async () => {
    put.disabled = true;
    try {
      const plan = await api(`team-copies/${encodeURIComponent(c.name)}/restore`);
      const by = (state) => plan.files.filter((f) => f.state === state).map((f) => f.path);
      const [fits, there, clash] = [by('fits'), by('there'), by('clash')];
      const rest = [
        there.length ? tf`${there.length} tệp đã có sẵn trong dự án.` : '',
        clash.length ? tf`${clash.length} tệp không khớp vì dự án đã đổi ở cùng chỗ, sẽ được để nguyên:` : '',
        ...clash.slice(0, 10), clash.length > 10 ? '…' : '',
      ].filter(Boolean).join('\n');
      if (!fits.length) { toast(rest || tr('Agent chưa thay đổi gì trong bản sao này.')); return; }
      if (!await askYes([tf`Đưa thay đổi của ${fits.length} tệp vào dự án ${baseName(plan.project)}?`, ...fits.slice(0, 10), fits.length > 10 ? '…' : '', rest].filter(Boolean).join('\n'))) return;
      const r = await api(`team-copies/${encodeURIComponent(c.name)}/restore`, { method: 'POST', body: { files: fits.length, part: true } });
      show(box, r.copies);
      box.tabIndex = -1;
      box.focus({ preventScroll: true });
      toast([tf`Đã đưa ${fits.length} tệp vào dự án.`, r.undo ? tr('Hoàn tác được trong chat đã tạo bản sao.') : ''].filter(Boolean).join(' '));
    } finally { put.disabled = false; }
  }) }, tr('Đưa vào dự án'));
  const why = c.gone ? tr('thư mục không còn') : c.why === 'undecided' ? tr('review không chọn được bản nào') : c.why === 'approve' ? tr('chờ bạn duyệt') : c.why === 'conflict' ? tr('không gộp được vào dự án') : c.why === 'uncertain' ? tr('có bước chưa rõ kết quả, cần kiểm tra') : c.why === 'unfinished' ? tr('phần việc dở, chưa có trong dự án') : null;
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
        h('span', { class: 'hint' }, [c.project ? baseName(c.project) : tr('không rõ dự án'), fmtTime(c.at), c.busy ? tr('đang chạy') : null, c.restored ? tr('đã đưa vào dự án') : why].filter(Boolean).join(' · ')),
        c.clash?.length && !c.restored ? h('span', { class: 'hint' }, tf`Dự án đã có thay đổi khác ở ${c.clash.slice(0, 5).concat(c.clash.length > 5 ? '…' : []).join(', ')}`) : null,
        h('span', { class: 'hint mono' }, c.patchOnly ? `${c.path}.patch` : c.path)),
      h('div', { class: 'row' }, view, put, del)),
    slot);
}
