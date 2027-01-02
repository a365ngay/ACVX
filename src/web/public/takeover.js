/* Hand this chat to another account while it is at work: you read and change what the next one is told (web/takeover.mjs). */
import { api, app, askYes, guard, h } from './ui.js';
import { tf, tr } from './i18n.js';
import { icon } from './icons.js';
import { serverText } from './server-text.js';

export async function openTakeover(chat) {
  const url = `chats/${encodeURIComponent(chat.id)}/takeover`;
  const d = await guard(() => api(url));
  if (!d) return;
  const others = d.to.filter((p) => !p.now);
  const to = h('select', { 'aria-label': tr('Chuyển cho') }, others.map((p) => h('option', { value: p.name, disabled: Boolean(p.why) }, p.why ? `${p.name} (${serverText(p.why)})` : p.name)));
  to.value = others.find((p) => !p.why)?.name ?? '';
  const text = h('textarea', { rows: 14, maxlength: 20_000 });
  text.value = d.text;
  const sure = h('input', { type: 'checkbox' });
  const go = h('button', { type: 'submit', class: 'btn primary', disabled: !to.value || d.open.length > 0 }, d.running ? tr('Dừng và chuyển') : tr('Chuyển'));
  sure.addEventListener('change', () => { go.disabled = !to.value || !sure.checked; });
  const send = async () => {
    go.disabled = true;
    const ok = await guard(async () => {
      let known = d.open;
      for (;;) {
        const r = await api(url, { method: 'POST', body: { to: to.value, text: text.value, known } });
        if (r.ok) return true;
        // another step had begun meanwhile
        if (!await askYes(tf`Có bước chưa rõ đã chạy xong hay chưa: ${r.ask.join(', ')}. Agent mới được dặn không tự chạy lại. Vẫn chuyển?`)) return false;
        known = [...new Set([...known, ...r.ask])];
      }
    });
    if (ok) { dlg.close(); await app.openChat(chat.id); } else go.disabled = false;
  };
  const dlg = h('dialog', { class: 'small-dialog review-dialog', 'aria-labelledby': 'takeover-h' }, h('form', { class: 'dialog-form', onsubmit: (e) => { e.preventDefault(); send(); } },
    h('div', { class: 'dialog-head' }, h('h2', { id: 'takeover-h' }, tr('Chuyển việc sang agent khác')), h('button', { type: 'button', class: 'btn ghost icon', 'aria-label': tr('Đóng'), onclick: () => dlg.close() }, icon('x', { size: 16 }))),
    h('p', { class: 'hint' }, d.running ? tf`${d.from ?? 'Agent'} đang chạy. ACVX dừng hẳn agent này rồi agent mới mới bắt đầu, nên không có hai bên cùng ghi.` : tr('Agent mới nhận lịch sử chat cùng bản bàn giao dưới đây.')),
    others.length ? h('label', { class: 'field' }, tr('Chuyển cho'), to) : h('p', { class: 'warn-ink' }, tr('Chưa có tài khoản nào khác.')),
    h('label', { class: 'field' }, tr('Bản bàn giao, sửa được'), text),
    d.open.length ? h('label', { class: 'check warn-ink' }, sure, h('span', {}, tf`Tôi biết bước này chưa rõ đã chạy xong hay chưa: ${d.open.map((x) => serverText(x)).join(', ')}`)) : null,
    h('div', { class: 'dialog-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, tr('Huỷ')), go)));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}
