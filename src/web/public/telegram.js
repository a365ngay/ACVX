/*
 * Settings → Telegram: your own bot, its token, whom it listens to, what it tells and whether it takes orders.
 * The token is typed here and goes to the server once; the server never sends it back.
 */
import { api, askYes, baseName, fmtTime, guard, h, toast } from './ui.js';
import { locale, tf, tr } from './i18n.js';

const LOOK_MS = 1500;
const KINDS = { approval: 'Chờ bạn duyệt', ask: 'Agent hỏi bạn', failed: 'Lượt kết thúc với lỗi', check: 'Kiểm tra thất bại', unverified: 'Xong nhưng chưa kiểm chứng', done: 'Lượt đã xong', brief: 'Bản tin hằng ngày' };

export async function telegramSettings(box) {
  let v = await api('telegram');
  let timer = null;
  let refused = null; // why the token was not taken: it stays beside the field, which is empty again
  const post = (what, body = {}) => guard(async () => { v = await api(`telegram/${what}`, { method: 'POST', body }); return true; }).then((ok) => { draw(); return ok; });
  const change = (body) => post('settings', { ...body, lang: locale() });
  const button = (label, onclick, more = {}) => h('button', { type: 'button', class: 'btn small', onclick: async (e) => { const b = e.currentTarget; b.disabled = true; try { await onclick(); } finally { b.disabled = false; } }, ...more }, label);
  const check = (on, label, onchange, more = {}) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: on, onchange: (e) => onchange(e.target), ...more }), label);

  function tokenForm() {
    const token = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', maxlength: 100, required: true, placeholder: '123456789:AA…', 'aria-label': tr('Token của bot') });
    const save = h('button', { type: 'submit', class: 'btn small primary' }, tr('Lưu token'));
    return h('form', { class: 'tg-row', onsubmit: async (e) => {
      e.preventDefault(); save.disabled = true;
      const value = token.value; token.value = '';
      refused = null;
      try { v = await api('telegram/token', { method: 'POST', body: { token: value } }); } catch (error) { refused = error.message; }
      draw();
      save.disabled = false;
    } }, token, save);
  }

  function pairing() {
    const p = v.pairing;
    if (p?.candidate) {
      const c = p.candidate;
      return [h('p', { role: 'status' }, tr('Có người vừa gửi đúng mã. Đây có phải bạn không?')),
        h('p', {}, h('b', {}, c.name || c.user), c.username ? ` @${c.username}` : '', h('span', { class: 'hint' }, ` · ID ${c.user}`)),
        h('div', { class: 'tg-row' }, button(tr('Đúng là tôi'), () => post('confirm', { user: c.user }), { class: 'btn small primary' }), button(tr('Không phải'), () => post('unpair')))];
    }
    if (p) {
      return [h('p', {}, tr('Mở liên kết này trên thiết bị có Telegram của bạn rồi bấm Start, hoặc nhắn mã cho bot:')),
        h('p', {}, h('a', { href: p.link, target: '_blank', rel: 'noreferrer' }, `t.me/${v.bot.username}`), ' · ', h('code', { class: 'tg-code' }, p.code)),
        h('p', { class: 'hint', role: 'status' }, tf`Đang chờ mã, đến ${fmtTime(p.until)}.`),
        h('div', { class: 'tg-row' }, button(tr('Huỷ'), () => post('unpair')))];
    }
    return [h('div', { class: 'tg-row' }, button(v.peer ? tr('Ghép người khác') : tr('Ghép Telegram của tôi'), () => post('pair'), { class: `btn small${v.peer ? '' : ' primary'}` }))];
  }

  function choices() {
    const set = (list, x, on) => (on ? [...new Set([...list, x])] : list.filter((y) => y !== x));
    const from = h('input', { type: 'time', value: v.quiet?.from ?? '22:00', required: true, 'aria-label': tr('Từ') });
    const to = h('input', { type: 'time', value: v.quiet?.to ?? '07:00', required: true, 'aria-label': tr('Đến') });
    const hours = () => { if (from.value && to.value && from.value !== to.value) change({ quiet: { from: from.value, to: to.value } }); };
    from.onchange = hours; to.onchange = hours;
    return [
      h('section', {}, h('h3', {}, tr('Nhắn cho agent qua bot')),
        check(v.control, tr('Cho phép giao việc cho agent bằng tin nhắn Telegram'), async (box_) => {
          if (box_.checked && !await askYes(tr('Ai dùng được tài khoản Telegram của bạn sẽ giao việc được cho agent trên máy này, với quyền mà từng chat đang có.\nTin nhắn, tên chat và câu trả lời đi qua máy chủ Telegram, không mã hoá đầu cuối.\nBật?'))) { box_.checked = false; return; }
          change({ control: box_.checked });
        }, { id: 'tg-control' }),
        v.control ? check(v.words, tr('Gửi cả nội dung: tên chat, câu trả lời, câu hỏi, tên tệp'), async (box_) => {
          if (box_.checked && !await askYes(tr('Nội dung chat sẽ đi qua máy chủ Telegram, không mã hoá đầu cuối, và nằm lại trong lịch sử Telegram của bạn.\nBật?'))) { box_.checked = false; return; }
          change({ words: box_.checked });
        }, { id: 'tg-words' }) : null,
        v.control && !v.words ? h('p', { class: 'hint' }, tr('Đang tắt: bot chỉ nói chat nào, bằng số, và lượt đã xong hay đang chờ bạn. Nội dung xem ở đây.')) : null,
        h('p', { class: 'hint' }, tr('Trong Telegram: /chats để chọn chat, rồi nhắn như bình thường. /new tạo chat mới, /stop dừng lượt. Duyệt từng bước vẫn làm ở đây hoặc trên trang điện thoại.')),
        h('p', { class: 'hint' }, tr('Gửi được cả ảnh và tệp tới 20 MB. /last xem trả lời cuối, /projects tạo chat ở dự án khác, /changes xem tên các tệp đã đổi; những nội dung này đi qua máy chủ Telegram. Trả lời (Reply) tin nào thì vào chat của tin đó.')),
        v.control && !v.words ? null : h('p', { class: 'hint' }, tr('Khi bật, câu hỏi của agent trong các dự án đã chọn cũng được gửi tới Telegram cùng nút để chọn, kể cả câu hỏi từ việc bạn giao trên máy tính. Muốn trả lời khác, dùng Trả lời (Reply) trên tin đó.'))),
      h('section', {}, h('h3', {}, tr('Báo những gì')),
        h('div', { class: 'tg-kinds' }, Object.entries(KINDS).map(([k, label]) => check(v.kinds.includes(k), tr(label), (x) => change({ kinds: set(v.kinds, k, x.checked) })))),
        h('p', { class: 'hint' }, tr('Tin báo chỉ có loại việc và số lượng, không có nội dung chat. Quá 5 tin trong 24 giờ thì gộp lại, mỗi giờ một tin.')),
        v.control && v.words ? h('p', { class: 'hint' }, tr('Khi cho phép giao việc, câu hỏi của agent là ngoại lệ: gửi cả nội dung và không chờ gộp.')) : null,
        check(v.names, tr('Ghi thêm tên thư mục dự án'), (x) => change({ names: x.checked })),
        check(Boolean(v.quiet), tr('Giờ yên lặng'), (x) => change({ quiet: x.checked ? { from: from.value || '22:00', to: to.value || '07:00' } : null })),
        v.quiet ? h('div', { class: 'tg-row' }, from, '–', to) : null),
      h('section', {}, h('h3', {}, tr('Dự án')),
        check(!v.projects, tr('Tất cả dự án'), (x) => change({ projects: x.checked ? null : v.folders }), { disabled: !v.folders.length }),
        v.projects ? h('div', { class: 'brief-projects' }, v.folders.map((p) => h('label', { class: 'check', title: p }, h('input', { type: 'checkbox', checked: v.projects.includes(p), onchange: (e) => change({ projects: set(v.projects, p, e.target.checked) }) }), baseName(p)))) : null),
    ];
  }

  function draw() {
    clearTimeout(timer);
    const typed = box.querySelector('input[type=password]')?.value;
    // drawn anew, the page stays where it was and so does the keyboard
    const top = box.parentElement?.scrollTop;
    const nameOf = (x) => x.getAttribute('aria-label') ?? (x.closest('label') ?? x).textContent;
    const had = box.contains(document.activeElement) ? nameOf(document.activeElement) : null;
    const state = !v.bot ? null : !v.peer ? tr('Chưa ghép') : !v.on ? tr('Đang tắt') : v.muted ? tf`Tạm ngừng báo đến ${fmtTime(v.muted)}` : tr('Đang bật');
    box.replaceChildren(...[
      h('section', {}, h('h3', {}, tr('Bot của bạn')),
        v.trouble ? h('p', { class: 'hint warn', role: 'alert' }, v.trouble) : null,
        v.bot ? h('p', {}, h('b', {}, `@${v.bot.username}`), ` · ${state}`, v.peer ? h('span', { class: 'hint' }, ` · ${v.peer.name || v.peer.user} (ID ${v.peer.user})`) : null)
          : h('p', { class: 'hint' }, tr('Trong Telegram, mở @BotFather, gửi /newbot và làm theo. Dán token nhận được vào đây. Mỗi máy cần một bot riêng.')),
        v.peer ? check(v.on, tr('Bật bot'), (x) => change({ on: x.checked })) : null,
        v.bot ? h('details', { class: 'fs-adv' }, h('summary', {}, tr('Đổi token')), tokenForm()) : tokenForm(),
        refused ? h('p', { class: 'hint warn', role: 'alert' }, refused) : null,
        h('p', { class: 'hint' }, tr('Token được cất trong kho bí mật của hệ điều hành, không nằm trong tệp cài đặt hay gói chuyển máy. ACVX phải đang mở thì bot mới hoạt động.')),
        ...(v.bot ? pairing() : []),
        v.sent?.unknown ? h('p', { class: 'hint' }, tf`${v.sent.unknown} tin trong 24 giờ qua không rõ đã tới chưa. ACVX không gửi lại.`) : null,
        v.bot ? h('div', { class: 'tg-row' },
          v.peer ? button(tr('Gửi tin thử'), async () => { if (await post('test')) toast(tr('Đã gửi')); }) : null,
          button(tr('Gỡ bot'), async () => { if (await askYes(tr('Gỡ bot khỏi ACVX? Token và phần ghép sẽ bị xoá khỏi máy này. Muốn token hết hiệu lực, thu hồi nó trong @BotFather.'))) await post('revoke'); }, { class: 'btn small ghost' })) : null),
      ...(v.peer ? choices() : []),
    ].filter(Boolean));
    if (typed) box.querySelector('input[type=password]').value = typed;
    if (had) [...box.querySelectorAll('input, button, summary')].find((x) => nameOf(x) === had)?.focus({ preventScroll: true });
    if (box.parentElement) box.parentElement.scrollTop = top;
    if (v.pairing) timer = setTimeout(look, LOOK_MS);
  }
  /** While the pairing is open: did somebody send the code. */
  async function look() {
    if (!box.isConnected) return;
    const before = JSON.stringify(v.pairing);
    try { v = await api('telegram'); } catch { /* the next time */ }
    if (JSON.stringify(v.pairing) === before) timer = setTimeout(look, LOOK_MS); else draw();
  }
  draw();
}
