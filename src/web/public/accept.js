/*
 * What the work of this chat has to do before it is done: your list, and how each line stands (acceptance.mjs). A line is
 * shown by a command ACVX runs or by you; what another agent says after reading the work is beside it and sets nothing.
 */
import { S, api, app, baseName, fmtTime, guard, h } from './ui.js';
import { tf, tr } from './i18n.js';
import { icon } from './icons.js';
import { editProjectCheck } from './checks.js';
import { STATES, WHYS } from './verdict.js';

export const LINE = { ...STATES, stale: 'kết quả đã cũ', blocked: 'không kiểm tra được' };
const ALL = { none: 'chưa có tiêu chí', passed: 'đã kiểm chứng', partial: 'đạt một phần', failed: 'kiểm tra thất bại', stale: 'kết quả đã cũ', blocked: 'có tiêu chí không kiểm tra được', unverified: 'chưa kiểm chứng' };
const WHY = { ...WHYS, nocheck: 'dự án chưa có lệnh kiểm tra', command: 'lệnh kiểm tra đã đổi', unknown: 'không so được với tệp hiện tại', files: 'tệp đã đổi sau khi kiểm tra' };
const SAYS = { true: 'đạt', false: 'chưa đạt', null: 'chưa kết luận được' };

export async function openAccept(chat) {
  const url = `chats/${encodeURIComponent(chat.id)}/accept`;
  let v = await guard(() => api(url));
  if (!v) return;
  let editing = !v.items.length;
  let timer = null;
  const body = h('div', { class: 'accept' });
  const ask = (path, method, data) => guard(async () => { v = await api(`${url}${path}`, { method, ...(data ? { body: data } : {}) }); }).then(draw);
  const look = async () => { clearTimeout(timer); const now = await api(url).catch(() => null); if (!now || !dlg.isConnected) return; v = now; if (!editing) draw(); };

  function lines() {
    const row = (i) => {
      const note = v.read?.notes?.find((n) => n.item === i.id);
      const why = [WHY[i.why] && !(i.how === 'you' && i.why === 'none') ? tr(WHY[i.why]) : '', i.moved?.length ? i.moved.join(', ') : '', i.proof?.you ? tf`bạn xem lúc ${fmtTime(i.proof.at)}` : i.proof?.at ? fmtTime(i.proof.at) : ''].filter(Boolean).join(' · ');
      return h('li', {},
        h('div', { class: 'accept-line' }, h('span', { class: 'accept-text' }, i.text), h('b', { class: `accept-state ${i.state}` }, i.looking && i.proof ? tr('đang chờ so lại') : tr(LINE[i.state]))),
        h('div', { class: 'cp-check-line hint' }, h('span', { class: i.how === 'you' ? '' : 'mono' }, i.how === 'you' ? tr('bạn tự xem') : i.command ?? v.project?.command ?? ''), why ? h('span', {}, why) : null,
          i.how === 'you' ? [[true, tr('Đạt')], [false, tr('Chưa đạt')]].map(([ok, label]) => h('button', { type: 'button', class: 'btn small', disabled: v.busy || Boolean(v.running), 'aria-pressed': String(i.proof?.ok === ok && i.state !== 'stale'), 'aria-label': `${label}: ${i.text}`, onclick: () => ask('/tick', 'POST', { id: i.id, ok }) }, label)) : null),
        i.proof?.tail && i.state !== 'passed' ? h('details', {}, h('summary', { class: 'hint' }, tr('Kết quả in ra')), h('pre', { class: 'cp-check-out' }, i.proof.tail)) : null,
        note ? h('p', { class: 'hint accept-note' }, h('b', {}, tf`${v.read.by} đọc và cho là: ${tr(SAYS[note.ok])}`), v.read.old ? ` (${tr('trước khi tệp đổi')})` : '', note.where ? h('span', { class: 'mono' }, ` ${note.where}`) : '', note.why ? ` ${note.why}` : '') : null);
    };
    const runs = v.items.some((i) => i.how !== 'you');
    const passed = v.items.filter((i) => i.state === 'passed').length;
    return [
      h('p', { role: 'status' }, h('b', { class: `accept-state ${v.state}` }, tr(ALL[v.state])), h('span', { class: 'hint' }, ` · ${passed}/${v.items.length}`), v.running ? ` · ${v.running.what === 'read' ? tr('agent khác đang đọc…') : tr('đang kiểm tra…')}` : v.busy ? h('span', { class: 'hint' }, ` · ${tr('đang có lượt chạy trong thư mục')}`) : ''),
      h('ul', { class: 'accept-list' }, v.items.map(row)),
      v.items.some((i) => i.how === 'project') && !v.project ? h('button', { type: 'button', class: 'btn small', onclick: () => editProjectCheck(chat.cwd, look) }, tr('Đặt lệnh kiểm tra…')) : null,
      v.read?.error ? h('p', { class: 'warn-ink' }, tf`Không đối chiếu được: ${v.read.error}`) : null,
      h('p', { class: 'hint' }, tr('Trạng thái chỉ đến từ lệnh đã chạy hoặc từ chính bạn. Lời của agent chỉ để tham khảo.')),
      h('div', { class: 'dialog-actions' },
        h('button', { type: 'button', class: 'btn ghost', disabled: Boolean(v.running), onclick: () => { editing = true; draw(); } }, tr('Sửa danh sách')),
        h('button', { type: 'button', class: 'btn', disabled: v.busy || Boolean(v.running), title: tr('Một agent không tham gia việc này đọc mã nguồn theo từng tiêu chí. Nó chỉ đọc và dùng một lượt quota.'), onclick: () => ask('/read', 'POST', {}) }, tr('Nhờ agent khác đối chiếu')),
        v.running ? h('button', { type: 'button', class: 'btn', onclick: () => ask('/run', 'DELETE') }, tr('Dừng')) : h('button', { type: 'button', class: 'btn primary', disabled: v.busy || !runs, onclick: () => ask('/run', 'POST', {}) }, tr('Chạy kiểm tra'))),
    ];
  }

  function editor() {
    const rows = h('div', { class: 'accept-edit' });
    const add = (i = {}) => {
      const text = h('input', { type: 'text', maxlength: 300, value: i.text ?? '', 'aria-label': tr('Tiêu chí'), placeholder: tr('Việc này phải…') });
      const how = h('select', { 'aria-label': tr('Cách chứng minh') }, [['you', tr('bạn tự xem')], ['project', tr('lệnh kiểm tra của dự án')], ['command', tr('lệnh riêng')]].map(([id, label]) => h('option', { value: id, selected: (i.how ?? 'you') === id }, label)));
      const command = h('input', { type: 'text', class: 'mono', maxlength: 500, spellcheck: 'false', value: i.command ?? '', placeholder: 'npm test -- login', 'aria-label': tr('Lệnh riêng'), hidden: how.value !== 'command' });
      how.addEventListener('change', () => { command.hidden = how.value !== 'command'; if (!command.hidden) command.focus(); });
      const el = h('div', { class: 'accept-row' }, text, how, h('button', { type: 'button', class: 'btn ghost icon', 'aria-label': tr('Bỏ tiêu chí này'), onclick: () => { const next = el.nextElementSibling ?? el.previousElementSibling; el.remove(); (next?.querySelector('input') ?? plus).focus(); } }, icon('x', { size: 14 })), command);
      el.value = () => ({ id: i.id, text: text.value, how: how.value, ...(how.value === 'command' ? { command: command.value } : {}) });
      rows.append(el);
      return text;
    };
    const from = v.items.length ? v.items : (v.suggest ?? []).map((text) => ({ text }));
    for (const i of from) add(i);
    if (!from.length) add();
    const plus = h('button', { type: 'button', class: 'btn small', onclick: () => add().focus() }, tr('Thêm tiêu chí'));
    return [
      h('p', { class: 'hint' }, v.items.length ? tr('Đổi lời hoặc lệnh của một tiêu chí thì kết quả cũ của nó bị bỏ.') : tr('Lấy từ tin nhắn của bạn. Sửa lại cho đúng, rồi chọn cách chứng minh từng dòng.')),
      rows, plus,
      h('div', { class: 'dialog-actions' },
        v.items.length ? h('button', { type: 'button', class: 'btn', onclick: () => { editing = false; draw(); } }, tr('Huỷ')) : null,
        h('button', { type: 'button', class: 'btn primary', onclick: () => guard(async () => {
          v = await api(url, { method: 'PUT', body: { items: [...rows.children].map((x) => x.value()).filter((x) => x.text.trim()) } });
          if (S.chat?.id === chat.id) { S.chat.accept = v.items.length; app.renderChatSettings(); }
          editing = !v.items.length;
          if (editing) dlg.close(); else draw();
        }) }, tr('Lưu'))),
    ];
  }

  function draw() {
    clearTimeout(timer);
    body.replaceChildren(...(editing ? editor() : lines()).filter(Boolean));
    if (!editing && (v.running || v.busy)) timer = setTimeout(look, 1500);
  }
  const dlg = h('dialog', { class: 'small-dialog review-dialog', 'aria-labelledby': 'accept-h' }, h('div', { class: 'dialog-form' },
    h('div', { class: 'dialog-head' }, h('h2', { id: 'accept-h' }, tr('Nghiệm thu')), h('button', { type: 'button', class: 'btn ghost icon', 'aria-label': tr('Đóng'), onclick: () => dlg.close() }, icon('x', { size: 16 }))),
    h('p', { class: 'hint' }, `${chat.title || tr('Chat chưa đặt tên')} · ${baseName(chat.cwd)}`), body));
  dlg.addEventListener('close', () => { clearTimeout(timer); dlg.remove(); });
  document.body.append(dlg);
  draw();
  dlg.showModal();
}
