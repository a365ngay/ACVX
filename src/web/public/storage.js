/*
 * Settings → Dữ liệu & chuyển máy: what ACVX's data takes on this computer, and clearing it.
 * Nothing is cleared before you saw what goes. A store that would go whole is ticked by you, and asked about once more.
 * Below it: the second copy of what was said in the chats, and getting a chat back from it.
 */

import { S, $, h, api, app, askYes, fmtTime, guard, keepFocus, toast } from './ui.js';
import { tr, tf, locale } from './i18n.js';

const fmtSize = (n) => {
  const [unit, by] = n >= 1e9 ? ['GB', 1e9] : ['MB', 1e6];
  return `${(n / by).toLocaleString(locale(), { maximumFractionDigits: 1 })} ${unit}`;
};

/** What a look found: what would go, what stays, and the stores nobody used for long. */
function found(v, send) {
  const l = v.look;
  if (!l) return null;
  const ticked = new Set();
  const name = (s) => s.folder ?? tr('Không rõ thư mục');
  const some = l.projects > 0;
  const go = h('button', { type: 'button', class: 'btn', 'data-focus-key': 'storage-go', disabled: !some, onclick: async () => {
    if (ticked.size && !await askYes(tf`Xoá hẳn kho hoàn tác của ${ticked.size} dự án? Không lấy lại được.`)) return;
    send('storage/tidy', { method: 'POST', body: { look: l.id, whole: [...ticked] } });
  } }, tr('Dọn những mục này'));
  return h('div', { class: 'storage-look', role: 'region', 'aria-label': tr('Xem trước khi dọn') },
    some ? h('p', {}, h('b', {}, tf`Sẽ dọn ${l.projects} dự án, giảm khoảng ${fmtSize(l.bytes)}`)) : h('p', {}, tr('Không có gì cần dọn.')),
    l.points ? h('p', {}, tf`${l.points} mốc cũ hơn ${l.days} ngày sẽ mất, không xem lại hay hoàn tác được nữa.`) : null,
    l.files ? h('p', {}, tf`${l.files} tệp lớn mất bản chép. ${l.turns} lượt vẫn hoàn tác được mã, nhưng không trả lại được các tệp này.`) : null,
    l.over ? h('p', { class: 'hint' }, tf`Vẫn giữ ${fmtSize(l.over)} vượt mức, vì thuộc các thay đổi mới nhất.`) : null,
    some ? h('details', {}, h('summary', {}, tr('Chi tiết')), h('ul', {}, l.stores.map((s) => h('li', {},
      h('span', {}, `${name(s)} · ${fmtSize(s.bytes)}`),
      s.files.length ? h('ul', {}, s.files.map((f) => h('li', { class: 'hint' }, `${f.path} · ${f.size === null ? '> 4 GB' : fmtSize(f.size)}`)), s.fileCount > s.files.length ? h('li', { class: 'hint' }, `+ ${s.fileCount - s.files.length}`) : null) : null)))) : null,
    l.unused.length ? h('fieldset', {}, h('legend', {}, tr('Kho của dự án lâu không dùng')),
      h('p', { class: 'hint' }, tr('Đánh dấu kho muốn xoá hẳn. Mọi mốc hoàn tác của dự án đó sẽ mất và không lấy lại được.')),
      l.unused.map((s) => h('label', { class: 'check' },
        h('input', { type: 'checkbox', onchange: (e) => { if (e.target.checked) ticked.add(s.key); else ticked.delete(s.key); go.disabled = !some && !ticked.size; } }),
        h('span', {}, tf`${name(s)}: ${s.points} mốc, ${fmtSize(s.bytes)}, dùng lần cuối ${new Date(s.used).toLocaleDateString(locale())}`)))) : null,
    l.left ? h('p', { class: 'hint' }, tf`${l.left} dự án đang bận hoặc chưa xem được`) : null,
    h('p', { class: 'storage-act' }, some || l.unused.length ? go : null, h('button', { type: 'button', class: 'btn', 'data-focus-key': 'storage-act', onclick: () => send('storage/look', { method: 'DELETE' }) }, some || l.unused.length ? tr('Huỷ') : tr('Đóng'))));
}

export function settingsStorage(body) {
  const box = h('section', { class: 'storage', 'aria-labelledby': 'storage-h' });
  body.append(box);
  let use = S.storageUse ?? null; // what was counted last, until the new count is here
  let timer = null;
  const here = () => box.isConnected && $('#settings').open;

  const paint = (v) => {
    const total = use && use.undo + use.chats + use.copies + use.attachments + use.index;
    const send = (path, how) => guard(async () => { paint(await api(path, how)); });
    const auto = h('input', { type: 'checkbox', checked: v.auto, 'data-focus-key': 'storage-auto', onchange: (e) => send('storage', { method: 'PATCH', body: { auto: e.target.checked } }) });
    const days = h('select', { id: 'storage-days', 'data-focus-key': 'storage-days', onchange: (e) => send('storage', { method: 'PATCH', body: { days: Number(e.target.value) } }) },
      [7, 30, 90].map((n) => h('option', { value: String(n), selected: n === v.days }, tf`${n} ngày`)));
    const w = v.working;
    const last = v.last ? tf`Lần dọn gần nhất: ${fmtTime(v.last.at)}, giảm ${fmtSize(v.last.freed)}` : null;
    // drawn anew after every change and while it works: the control you were at with the keyboard is yours again
    keepFocus(box, () => box.replaceChildren(
      h('h3', { id: 'storage-h' }, tr('Dung lượng')),
      h('p', {}, use ? tf`ACVX đang dùng ${fmtSize(total)}: mốc hoàn tác ${fmtSize(use.undo)} · chat ${fmtSize(use.chats)} · bản sao chat ${fmtSize(use.copies)} · tệp đính kèm ${fmtSize(use.attachments)} · chỉ mục tìm kiếm ${fmtSize(use.index)}` : tr('Đang tính…')),
      h('p', { class: 'hint' }, tr('Mốc hoàn tác là bản chép tệp của dự án trước và sau mỗi lượt. Khi dọn, ACVX bỏ bản chép của tệp trên 50 MB, và của các tệp lớn nhất khi một dự án vượt 1 GB. Mã và tài liệu vẫn hoàn tác được; chat và tệp gốc trong dự án không bị đụng tới.')),
      h('p', { class: 'hint' }, tr('Ba thay đổi mới nhất của mỗi dự án luôn được giữ nguyên. ACVX chỉ dọn khi bạn xem trước rồi đồng ý, hoặc khi bạn bật tự dọn.')),
      h('label', { class: 'check' }, auto, tr('Tự dọn mỗi ngày')),
      h('div', { class: 'storage-days' }, h('label', { for: 'storage-days' }, tr('Giữ mốc hoàn tác ít nhất')), days),
      w
        ? h('p', {}, h('button', { type: 'button', class: 'btn', 'data-focus-key': 'storage-act', onclick: () => send(w.kind === 'look' ? 'storage/look' : 'storage/tidy', { method: 'DELETE' }) }, tr('Dừng')))
        : found(v, send) ?? h('p', {}, h('button', { type: 'button', class: 'btn', 'data-focus-key': 'storage-act', onclick: () => send('storage/look', { method: 'POST' }) }, tr('Xem trước khi dọn'))),
      h('p', { class: 'hint', 'aria-live': 'polite' }, w?.kind === 'look' ? tf`Đang xem ${w.done}/${w.all} dự án` : w ? tf`Đang dọn ${w.done}/${w.all} dự án, đã giảm ${fmtSize(w.freed)}` : [
        last,
        v.last?.left ? tf`${v.last.left} dự án đang bận hoặc chưa dọn được, sẽ thử lại sau` : null,
        v.last?.changed ? tf`${v.last.changed} dự án đã thay đổi sau khi xem trước nên được giữ nguyên` : null,
        v.last?.over && !v.look ? tf`Vẫn giữ ${fmtSize(v.last.over)} vượt mức, vì thuộc các thay đổi mới nhất.` : null].filter(Boolean).join(' · '))));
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

/** The copies of the chats: how far they go, what is the matter with some, and a new chat from one. */
export function settingsCopies(body) {
  const box = h('section', { class: 'storage', 'aria-labelledby': 'copies-h' });
  body.append(box);
  const name = (c) => c.title || tr('Chat chưa đặt tên');
  const change = (path, how) => guard(async () => { paint(await api(path, how)); });

  const restore = (c, n = null) => guard(async () => {
    const r = await api(`storage/copies/${c.id}/restore`, { method: 'POST', body: n === null ? {} : { n } });
    toast(tf`Đã tạo chat mới với ${r.messages} tin, chat cũ giữ nguyên`);
    if (r.missing) toast(tf`${r.missing} tin trong bản sao bị hỏng, không lấy lại được`, true);
    await app.loadChats();
    app.showChat(r.id);
  });
  const check = (c) => guard(async () => {
    const r = await api(`storage/copies/${c.id}/check`, { method: 'POST', body: {} });
    // whole is one thing, the same as the chat now another: both are told
    if (r.left) toast(tf`${r.left} đoạn của bản sao bị hỏng, chat không còn phần đó`, true);
    else if (r.differs) toast(tf`Bản sao khác chat hiện nay ở ${r.differs} đoạn và chưa chép lại được`, true);
    else if (r.differed) toast(tf`Bản sao khác chat ở ${r.differed} đoạn, đã chép lại theo chat; bản trước đó vẫn được giữ`);
    else if (r.bad) toast(tf`${r.bad} đoạn của bản sao bị hỏng, đã chép lại từ chat`);
    else toast(tr('Bản sao còn nguyên vẹn và khớp với chat'));
    load();
  });
  const drop = async (c, n = null) => {
    if (await askYes(tf`Xoá bản sao của "${name(c)}"? Không lấy lại được.`)) change(`storage/copies/${c.id}${n === null ? '' : `?n=${n}`}`, { method: 'DELETE' });
  };
  const button = (text, onclick, key) => h('button', { type: 'button', class: 'btn small', 'data-focus-key': key, onclick }, text);
  /** One copy: what it holds, and what is the matter. */
  const row = (c) => h('li', {},
    h('b', {}, name(c)), ' ', h('span', { class: 'hint' }, tf`${c.messages} tin, chép lúc ${fmtTime(c.at)}`),
    c.gone ? h('p', {}, tr('Tệp của chat này không còn')) : c.less ? h('p', {}, tf`Chat đang thiếu ${c.less} tin so với bản sao`) : null,
    h('p', { class: 'storage-act' }, button(tr('Khôi phục thành chat mới'), () => restore(c), `copy:${c.id}:restore`), button(tr('Kiểm tra bản sao'), () => check(c), `copy:${c.id}:check`), c.gone ? button(tr('Xoá bản sao'), () => drop(c), `copy:${c.id}:drop`) : null),
    c.older.map((g) => h('div', {}, h('p', {}, g.more ? tf`Bản chép lúc ${fmtTime(g.at)} có nhiều hơn ${g.more} tin` : tf`Bản chép lúc ${fmtTime(g.at)} khác với chat hiện nay: tệp của chat đã bị sửa ngoài ACVX`),
      h('p', { class: 'storage-act' }, button(tr('Khôi phục thành chat mới'), () => restore(c, g.n), `copy:${c.id}:${g.n}:restore`), button(tr('Xoá bản sao'), () => drop(c, g.n), `copy:${c.id}:${g.n}:drop`)))));

  const paint = (v) => {
    const max = h('select', { id: 'copies-max', 'data-focus-key': 'copies-max', onchange: (e) => change('storage/copies', { method: 'PATCH', body: { max: Number(e.target.value) } }) },
      [250e6, 1e9, 5e9].map((n) => h('option', { value: String(n), selected: n === v.max }, fmtSize(n))));
    const list = h('ul', {});
    const every = h('details', { ontoggle: (e) => { if (e.target.open && !list.children.length) guard(async () => { list.replaceChildren(...(await api('storage/copies?all=1')).chats.slice(0, 100).map(row)); }); } },
      h('summary', {}, tr('Bản sao của từng chat')), list);
    // the control you changed with the keyboard is yours again; one that is gone (a copy you deleted) gives way to the switch
    keepFocus(box, () => box.replaceChildren(...[
      h('h3', { id: 'copies-h' }, tr('Bản sao nội dung chat')),
      h('p', { class: 'hint' }, tr('Sau mỗi lượt, ACVX chép thêm phần mới của chat để lấy lại được khi tệp của chat bị hỏng hoặc mất. Bản sao nằm trên cùng ổ đĩa, không thay được bản sao lưu ở nơi khác.')),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: v.on, 'data-focus-key': 'copies-on', onchange: (e) => change('storage/copies', { method: 'PATCH', body: { on: e.target.checked } }) }), tr('Chép nội dung chat sau mỗi lượt')),
      h('div', { class: 'storage-days' }, h('label', { for: 'copies-max' }, tr('Bản sao dùng nhiều nhất')), max),
      h('p', {}, v.at ? tf`Đã chép ${v.count} chat, ${v.messages} tin (${fmtSize(v.bytes)}), lần cuối ${fmtTime(v.at)}` : tr('Chưa có bản sao nào.'),
        v.waiting ? ` · ${tf`${v.waiting} tin chưa có bản sao`}` : '', v.unsure ? ` · ${tf`${v.unsure} chat vừa thay đổi, chưa đối chiếu lại với bản sao`}` : '', !v.on && v.none ? ` · ${tf`${v.none} chat chưa có bản sao`}` : ''),
      v.on ? null : h('p', { class: 'hint' }, tr('Đang tắt. ACVX không chép thêm; bản sao đã có vẫn xem, kiểm tra và khôi phục được.')),
      v.short ? h('p', { class: 'hint warn', role: 'status' }, v.short === 'quota' ? tr('Bản sao đã dùng hết mức cho phép, phần mới chưa được chép.') : tr('Ổ đĩa gần đầy, phần mới chưa được chép.')) : null,
      v.error ? h('p', { class: 'hint warn', role: 'status' }, tf`Không chép được: ${v.error}`) : null,
      v.chats.length ? h('div', { class: 'storage-look' }, h('p', {}, h('b', {}, tr('Cần bạn xem'))), h('ul', {}, v.chats.map(row))) : null,
      v.count ? every : null].filter(Boolean)), () => box.querySelector('[data-focus-key="copies-on"]'));
  };
  const load = () => api('storage/copies').then((v) => { if (box.isConnected) paint(v); }, () => {});
  load();
}
