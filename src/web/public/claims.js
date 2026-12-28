/*
 * What the agent said it did, against what ACVX saw, below its reply (claims.mjs finds it, on the server): each
 * claim with its evidence, a failure it kept to itself, parts of your list that may be left out, and files it
 * did not name. Open by itself only when something does not hold.
 */
import { h, api, guard } from './ui.js';
import { tr, tf } from './i18n.js';
import { icon } from './icons.js';
import { WHYS } from './verdict.js';
import { CLAIM_STATES, CLAIM_WHYS, LOG_NOTES, LOG_WHYS } from './claim-words.js';

const opened = new Map(); // chat/turn -> as you left it: the messages are drawn again often
const LOOK = { backed: 'passed', partial: 'partial', unclear: '', unbacked: 'failed', contradicted: 'failed' };

const line = (state, text, why, by) => h('li', { class: LOOK[state] }, h('b', {}, tr(CLAIM_STATES[state])), h('span', { class: 'claim-text' }, text),
  why || by ? h('span', { class: 'hint' }, why ? tr(why) : '', by ? [why ? ' · ' : '', h('span', { class: 'mono' }, by)] : null) : null);

const files = (title, { list, n }) => h('details', {}, h('summary', {}, title),
  h('ul', {}, list.map((p) => h('li', {}, h('span', { class: 'mono' }, p)))), n > list.length ? h('p', { class: 'hint' }, tf`và ${n - list.length} tệp nữa`) : null);

/** The card, or null when a turn left nothing to say. */
export function claimsCard(record, chatId) {
  const claims = record.claims ?? [];
  const { hushed, asked, quiet, unseen } = record;
  if (!claims.length && !hushed && !asked && !quiet && !unseen) return null;
  const count = (...states) => claims.filter((c) => states.includes(c.state)).length;
  const against = count('contradicted') + (hushed ? 1 : 0);
  const without = count('unbacked');
  const chips = [
    against && h('span', { class: 'cp-check failed' }, tf`${against} ý trái với ghi nhận`),
    without && h('span', { class: 'cp-check failed' }, tf`${without} ý chưa thấy bằng chứng`),
    count('partial', 'unclear') && h('span', { class: 'cp-check partial' }, tf`${count('partial', 'unclear')} ý chưa chắc`),
    count('backed') && h('span', { class: 'cp-check passed' }, tf`${count('backed')} ý có bằng chứng`),
    asked && h('span', { class: 'cp-check partial' }, tf`có thể sót ${asked.missed.length} việc`),
    quiet && h('span', { class: 'cp-check' }, tf`${quiet.n} tệp đổi không được nhắc tới`),
  ].filter(Boolean);
  const said = h('span', { class: 'hint', role: 'status' });
  const check = h('button', { type: 'button', class: 'btn small', onclick: () => guard(async () => {
    check.disabled = true;
    try {
      const r = await api(`chats/${encodeURIComponent(chatId)}/claims`);
      said.className = r.ok ? 'hint' : 'hint claim-bad';
      said.textContent = r.ok ? [tf`Nhật ký còn nguyên: ${r.n} bản ghi nối liền nhau.`, ...Object.keys(LOG_NOTES).filter((k) => r[k]).map((k) => tr(LOG_NOTES[k]))].join(' ') : tr('Nhật ký không còn nguyên') + ': ' + tr(LOG_WHYS[r.why]) + (r.line ? ' (' + tf`dòng ${r.line}` + ')' : '') + '.';
    } finally { check.disabled = false; }
  }) }, tr('Kiểm tra nhật ký'));
  const key = `${chatId}/${record.id}`;
  return h('details', { class: 'cp-card claims', open: opened.get(key) ?? against + without > 0, ontoggle: (e) => { if (e.target.isConnected) opened.set(key, e.target.open); } },
    h('summary', {}, icon('chevronRight', { size: 12 }), icon('eye', { size: 14 }), h('span', { class: 'cp-title' }, record.proof ? tr('Đối chiếu lại sau khi hỏi') : tr('Đối chiếu lời agent')), chips),
    h('div', { class: 'cp-checks' },
      claims.length || hushed ? h('ul', {},
        hushed ? line('contradicted', tr('Test thất bại nhưng câu trả lời không nói tới'), null, hushed.command) : null,
        claims.map((c) => line(c.state, `“${c.text}”`, CLAIM_WHYS[c.why] ?? WHYS[c.why], c.by))) : null,
      asked ? h('details', { open: true }, h('summary', {}, tf`Có thể sót ${asked.missed.length} trong ${asked.of} việc bạn liệt kê`), h('ul', {}, asked.missed.map((x) => h('li', {}, x)))) : null,
      quiet ? files(tf`${quiet.n} tệp đã đổi mà câu trả lời không nhắc tới`, quiet) : null,
      unseen ? files(unseen.by === 'command' ? tf`${unseen.n} tệp đổi do lệnh chạy, không qua bước sửa tệp` : tf`${unseen.n} tệp đổi không phải do bước nào của agent: bạn hoặc chương trình khác`, unseen) : null,
      h('div', { class: 'cp-check-line' }, check, said),
      h('p', { class: 'hint' }, tr('So bằng luật cố định với các bước, mã thoát và tệp trước/sau lượt, không hỏi AI. Có thể bỏ sót; hãy đọc lại chỗ quan trọng.'))));
}
