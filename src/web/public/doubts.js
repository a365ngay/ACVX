/*
 * Messages of a chat that ACVX kept apart, as nobody can be sure whether the history had them already
 * (history-journal.mjs). You see them, and which of them the chat has in the same words, and say what becomes of
 * them. Nothing goes in by itself.
 */
import { api, guard, h, toast } from './ui.js';
import { tf, tr } from './i18n.js';
import { icon } from './icons.js';

export async function openDoubts({ chat, title }, changed) {
  const path = `chats/${encodeURIComponent(chat)}/doubts`;
  const first = await guard(() => api(path));
  if (!first) return;
  const list = h('div', { class: 'doubt-list' });
  const decide = (part, back) => guard(async () => {
    const { parts } = await api(path, { method: 'POST', body: { name: part.name, sha: part.sha, back } });
    toast(back ? tr('Đã thêm vào cuối chat.') : tr('Đã cất đi. Tệp vẫn được giữ trong thư mục dữ liệu.'));
    changed();
    if (parts.length) draw(parts); else dlg.close();
  });
  function draw(parts) {
    list.replaceChildren(...parts.map((p, i) => h('section', { class: 'doubt-part', 'aria-label': tf`Phần ${i + 1}` },
      h('ol', {}, p.messages.map((m) => h('li', {}, h('p', { class: 'hint' }, m.role === 'user' ? tr('Bạn') : 'Agent', m.ts ? ` · ${new Date(m.ts).toLocaleString()}` : '', ' · ', h('b', { class: m.there ? '' : 'missing' }, m.there ? tr('chat đang có tin giống hệt') : tr('chat không có tin này'))),
        h('p', { class: 'doubt-text' }, m.text)))),
      p.broken ? h('p', { class: 'hint warn' }, tf`${p.broken} dòng không đọc được`) : null,
      h('div', { class: 'dialog-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => decide(p, false) }, tr('Không cần, cất đi')),
        h('button', { type: 'button', class: 'btn primary', disabled: !p.messages.length, onclick: () => decide(p, true) }, tr('Thêm vào cuối chat'))))));
    if (!dlg.contains(document.activeElement)) list.querySelector('button')?.focus();
  }
  const dlg = h('dialog', { class: 'small-dialog review-dialog', 'aria-labelledby': 'doubt-h' }, h('div', { class: 'dialog-form' },
    h('div', { class: 'dialog-head' }, h('h2', { id: 'doubt-h' }, tr('Tin được giữ riêng')), h('button', { type: 'button', class: 'btn ghost icon', 'aria-label': tr('Đóng'), onclick: () => dlg.close() }, icon('x', { size: 16 }))),
    h('p', {}, h('b', {}, title || tr('Chat chưa đặt tên'))),
    h('p', { class: 'hint' }, tr('ACVX không chắc các tin này đã nằm trong lịch sử chat hay chưa, nên giữ riêng thay vì tự thêm. Nếu chat đã có rồi, thêm lần nữa sẽ thành hai tin giống nhau.')), list));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  draw(first.parts);
  dlg.showModal();
}
