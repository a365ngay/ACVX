/* Messages a chat sends by itself on a schedule. */

import { S, app, h, api, toast, guard, askYes } from './ui.js';
import { tr, tf, locale } from './i18n.js';
import { icon } from './icons.js';

const weekdays = () => Array.from({ length: 7 }, (_, i) => new Date(2023, 0, 1 + i).toLocaleDateString(locale(), { weekday: 'short' }));
const schedText = (s) => (s.kind === 'interval'
  ? (s.every % 60 === 0 ? tf`mỗi ${s.every / 60} giờ` : tf`mỗi ${s.every} phút`)
  : s.kind === 'daily' ? tf`hằng ngày ${s.at}` : tf`${s.days.map((d) => weekdays()[d]).join(', ')} lúc ${s.at}`);
const fmtWhen = (ms) => new Date(ms).toLocaleString(locale(), { weekday: 'short', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });

async function scheduleApi(path, opts) {
  const r = await api(`chats/${encodeURIComponent(S.chat.id)}/schedules${path}`, opts);
  S.chat = r.chat;
  app.renderChatSettings();
}

export function scheduleSettings(chat) {
  const list = chat.schedules ?? [];
  const wrap = h('details', { class: 'sched', open: list.length > 0 },
    h('summary', {}, h('b', {}, tr('Lịch hẹn')), h('span', { class: 'hint' }, list.length ? tf` · ${list.filter((s) => s.enabled).length}/${list.length} đang bật` : ' · ' + tr('gửi tin nhắn tự động theo giờ'))));
  for (const s of list) {
    const on = h('input', { type: 'checkbox', checked: s.enabled, 'aria-label': tf`Bật lịch ${schedText(s)}`, onchange: (e) => guard(() => scheduleApi(`/${s.id}`, { method: 'PATCH', body: { enabled: e.target.checked } })) });
    wrap.append(h('div', { class: `sched-item${s.enabled ? '' : ' off'}` },
      h('div', { class: 'sched-top' }, h('label', { class: 'check' }, on, h('b', {}, schedText(s))),
        h('button', { type: 'button', class: 'btn ghost icon', title: tr('Xoá lịch này'), 'aria-label': tf`Xoá lịch ${schedText(s)}`, onclick: async () => { if (await askYes(tr('Xoá lịch hẹn này?'))) guard(() => scheduleApi(`/${s.id}`, { method: 'DELETE' })); } }, icon('trash', { size: 13 }))),
      h('div', { class: 'sched-prompt' }, s.prompt),
      h('div', { class: 'hint' }, s.enabled ? tf`Lần tới: ${fmtWhen(s.nextAt)}` : tr('Đang tắt'), s.lastAt ? tf` · lần trước: ${fmtWhen(new Date(s.lastAt).getTime())}` : ''),
      s.stuck ? h('div', { class: 'hint warn' }, tr('Lịch này đang được giữ lại: ACVX không chắc lần chạy vừa rồi đã được ghi xuống đĩa hay chưa. Xem lại chat, rồi tắt và bật lại lịch để chạy tiếp.')) : null,
      s.missedAt && !s.stuck ? h('div', { class: 'hint warn' }, tf`Lần chạy lúc ${fmtWhen(new Date(s.missedAt).getTime())} không bắt đầu được và không tự gửi lại.`) : null));
  }
  if (list.length < 5) {
    const prompt = h('textarea', { rows: 2, placeholder: tr('VD: Tóm tắt các ticket Jira mới giao cho tôi và đề xuất việc làm trước'), 'aria-label': tr('Tin nhắn gửi theo lịch') });
    const kind = h('select', { 'aria-label': tr('Kiểu lặp') }, h('option', { value: 'daily' }, tr('Hằng ngày')), h('option', { value: 'weekly' }, tr('Theo thứ')), h('option', { value: 'interval' }, tr('Mỗi N phút')));
    const at = h('input', { type: 'time', value: '08:30', 'aria-label': tr('Giờ chạy') });
    const every = h('input', { type: 'number', min: 15, step: 15, value: 60, class: 'num', 'aria-label': tr('Số phút') });
    const days = weekdays().map((d, i) => h('label', { class: 'check day' }, h('input', { type: 'checkbox', value: i, checked: i >= 1 && i <= 5 }), d));
    const dayRow = h('div', { class: 'sched-days' }, days);
    const everyRow = h('label', { class: 'field inline' }, tr('Mỗi'), every, tr('phút'));
    const sync = () => { at.hidden = kind.value === 'interval'; everyRow.hidden = kind.value !== 'interval'; dayRow.hidden = kind.value !== 'weekly'; };
    kind.addEventListener('change', sync);
    sync();
    const add = () => guard(async () => {
      await scheduleApi('', { method: 'POST', body: {
        prompt: prompt.value, kind: kind.value, at: at.value, every: Number(every.value),
        days: days.map((l) => l.querySelector('input')).filter((x) => x.checked).map((x) => Number(x.value)),
      } });
      toast(tr('Đã thêm lịch hẹn'));
    });
    wrap.append(h('div', { class: 'sched-new' }, prompt, h('div', { class: 'sched-when' }, kind, at, everyRow), dayRow,
      h('button', { type: 'button', class: 'btn small', onclick: add }, tr('+ Thêm lịch'))),
      h('p', { class: 'hint' }, tr('Chạy khi ACVX đang mở; có lịch đang bật thì app không tự tắt khi rảnh. Lịch lỡ lúc ACVX đóng sẽ chạy một lần khi mở lại. Lượt theo lịch dùng chế độ quyền của chat này.')));
  }
  return wrap;
}
