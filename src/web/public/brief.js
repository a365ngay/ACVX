/*
 * The daily brief, a card on the board: what waits, what failed and how much was done in the projects you chose, once
 * a day. It stands below what waits for you, so that no "allow" button moves when it comes or goes. Off, it is one line.
 */
import { $, api, baseName, fmtTime, guard, h } from './ui.js';
import { locale, tf, tr } from './i18n.js';
import { STATES } from './verdict.js';

const WHAT = {
  approval: 'Chờ bạn duyệt', ask: 'Agent hỏi bạn', cut: 'Lượt bị ngắt, chưa tiếp tục', delivery: 'Có tin chưa rõ agent đã nhận chưa', flow: 'Quy trình chờ bạn', review: 'Gói duyệt chờ bạn quyết định', doubt: 'Có tin chưa rõ đã vào lịch sử chưa',
  expired: 'Hết giờ chờ bạn duyệt, bước đó đã bị từ chối', failed: 'Kiểm tra thất bại', 'turn-failed': 'Lượt kết thúc với lỗi', 'old-failed': 'Kiểm tra từng thất bại, kết quả đã cũ',
  unverified: STATES.unverified, done: 'đã xong',
};
const BAD = ['failed', 'turn-failed'];
const weekdays = () => Array.from({ length: 7 }, (_, i) => new Date(2023, 0, 1 + i).toLocaleDateString(locale(), { weekday: 'short' }));

export function initBrief({ openChat }) {
  const box = $('#board-brief');
  let data = null;
  let form = null; // while you change the settings: what is typed stays, whatever is read meanwhile

  /** "2 việc chờ bạn · 1 việc lỗi · 4 lượt xong · quota chưa cập nhật" */
  function summary({ counts: n, quota: q }) {
    return [tf`${n.waiting} việc chờ bạn`, tf`${n.failed} việc lỗi`, n.unverified ? tf`${n.unverified} việc chưa kiểm chứng` : '', tf`${n.done} lượt xong`,
      q.low ? tf`${q.low} tài khoản còn dưới 10% quota` : '', q.unknown ? tr('quota chưa cập nhật') : ''].filter(Boolean).join(' · ');
  }
  function card(b) {
    return [
      h('p', { class: 'brief-sum' }, h('b', {}, summary(b))),
      h('p', { class: 'hint' }, tf`Lúc ${fmtTime(b.at)}, tính từ ${fmtTime(b.from)}.`, b.partial ? ` ${tr('Dữ liệu có khoảng trống, nên số lượt xong có thể thiếu.')}` : '', b.handled ? ` ${tf`${b.handled} việc đã được xử lý sau đó.`}` : ''),
      h('ul', { class: 'board-list' }, b.rows.map((r) => h('li', { class: 'board-item' }, h('div', { class: 'board-line' },
        h('button', { type: 'button', class: 'board-chat', 'data-focus-key': `brief:${r.kind}:${r.chat}`, title: r.cwd, onclick: () => { $('#board').close(); guard(() => openChat(r.chat)); } },
          h('span', { class: 'board-project' }, baseName(r.cwd)), h('span', { class: 'board-title' }, r.title || tr('Chat chưa đặt tên'))),
        h('span', { class: `board-end${BAD.includes(r.kind) ? ' bad' : r.kind === 'done' ? ' ok' : ''}` }, tr(WHAT[r.kind])))))),
    ];
  }

  function settings() {
    const { settings: s, zone, folders } = data;
    const at = h('input', { type: 'time', value: s.at, required: true });
    const zones = [...new Set([...(s.zone ? [s.zone] : []), ...(Intl.supportedValuesOf?.('timeZone') ?? [])])];
    const pickZone = h('select', {}, h('option', { value: '' }, tf`Theo máy này (${zone})`), zones.map((z) => h('option', { value: z }, z)));
    pickZone.value = s.zone ?? '';
    const days = weekdays().map((d, i) => h('label', { class: 'check day' }, h('input', { type: 'checkbox', value: i, checked: s.days.includes(i) }), d));
    const projects = folders.map((p) => h('label', { class: 'check', title: p }, h('input', { type: 'checkbox', value: p, checked: s.projects.includes(p) }), baseName(p)));
    const picked = (list) => list.map((l) => l.querySelector('input')).filter((x) => x.checked).map((x) => x.value);
    const values = () => ({ at: at.value, zone: pickZone.value || null, days: picked(days).map(Number), projects: picked(projects) });
    const shown = h('div', { class: 'brief-sample', role: 'status' });
    const save = (more) => guard(async () => { data = await api('brief/settings', { method: 'POST', body: { ...values(), ...more } }); form = null; draw(); $('#brief-set')?.focus({ preventScroll: true }); });
    return h('form', { class: 'brief-form', onsubmit: (e) => { e.preventDefault(); save({ on: true }); } },
      h('fieldset', {}, h('legend', {}, tr('Dự án')), h('div', { class: 'brief-projects' }, projects)),
      h('fieldset', {}, h('legend', {}, tr('Các ngày trong tuần')), h('div', { class: 'sched-days' }, days)),
      h('div', { class: 'sched-when' }, h('label', { class: 'field inline' }, tr('Giờ'), at), h('label', { class: 'field inline' }, tr('Múi giờ'), pickZone)),
      h('div', { class: 'brief-actions' },
        h('button', { type: 'submit', class: 'btn small primary' }, s.on ? tr('Lưu') : tr('Bật bản tin')),
        h('button', { type: 'button', class: 'btn small', onclick: () => guard(async () => {
          const { sample } = await api('brief/settings', { method: 'POST', body: { ...values(), sample: true } });
          shown.replaceChildren(h('p', { class: 'hint' }, tr('Mẫu theo dữ liệu hiện có, chưa lưu gì:')), ...card(sample));
        }) }, tr('Xem mẫu')),
        s.on ? h('button', { type: 'button', class: 'btn small', onclick: () => guard(async () => { data = await api('brief/settings', { method: 'POST', body: { on: false } }); form = null; draw(); $('#brief-set')?.focus({ preventScroll: true }); }) }, tr('Tắt bản tin')) : null,
        h('button', { type: 'button', class: 'btn small ghost', onclick: () => { form = null; draw(); $('#brief-set')?.focus({ preventScroll: true }); } }, tr('Đóng'))),
      shown);
  }

  function draw() {
    const { settings: s, brief, trouble, next } = data;
    const focus = document.activeElement?.closest?.('#board-brief') ? document.activeElement.dataset.focusKey ?? null : null;
    const trouble_ = ['damaged', 'newer'].includes(trouble) ? tr('Không đọc được dữ liệu của bản tin: tệp hỏng hoặc do bản ACVX mới hơn ghi. ACVX giữ nguyên tệp đó. Bảng việc vẫn đúng.')
      : trouble ? tr('Tạm thời chưa ghi được dữ liệu của bản tin. ACVX sẽ thử lại. Bảng việc vẫn đúng.') : null;
    const parts = !s.on ? [h('p', { class: 'hint' }, tr('Đang tắt. Khi bật, mỗi ngày một lần ACVX tóm tắt ở đây những việc chờ bạn, việc lỗi và số lượt đã xong của các dự án bạn chọn. Không dùng AI, không gửi đi đâu.'))]
      : [trouble_ ? h('p', { class: 'hint warn', role: 'status' }, trouble_) : null, ...(brief ? card(brief) : [h('p', { class: 'hint' }, tr('Chưa có bản tin nào.'))]), next ? h('p', { class: 'hint' }, tf`Bản tin tới: ${fmtTime(next)}. ACVX phải đang mở; lỡ giờ thì làm một bản khi mở lại.`) : null];
    box.replaceChildren(
      h('div', { class: 'brief-head' }, h('h3', { id: 'board-h-brief' }, tr('Bản tin hằng ngày')),
        form ? null : h('button', { type: 'button', class: 'btn small ghost', id: 'brief-set', 'data-focus-key': 'brief:set', onclick: () => { form = settings(); draw(); form.querySelector('input')?.focus({ preventScroll: true }); } }, tr('Thiết lập'))),
      ...parts.filter(Boolean), ...(form ? [form] : []));
    box.hidden = false;
    if (focus) box.querySelector(`[data-focus-key="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  }

  return {
    async refresh() { const d = await api('brief'); data = d; if (!form) draw(); },
    /** The board was closed: what was typed and not saved is let go. */
    reset() { form = null; },
  };
}
