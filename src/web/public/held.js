/*
 * What a team made in a copy of the project (gate: hold): the whole change, what the project's check said of it, and the
 * one button that puts it into the project. Until then the project is as it was.
 */
import { S, api, app, askYes, baseName, guard, h, toast } from './ui.js';
import { tf, tr } from './i18n.js';
import { icon } from './icons.js';
import { diffEl } from './checkpoints.js';
import { STATES, WHYS } from './verdict.js';

export const OUTCOMES = { passed: 'đạt', failed: 'chưa đạt', unverified: 'chưa kiểm chứng' };
const FILES_SHOWN = 30;

/** The row under the messages of its chat; null when nothing waits. */
export function heldCard(chat) {
  if (!chat?.held?.length || chat.running) return null;
  return h('div', { class: 'held', role: 'status' }, chat.held.map((x) => h('div', { class: 'cp-check-line' }, icon('file', { size: 14 }),
    h('span', {}, h('b', {}, tr('Kết quả của nhóm chờ bạn duyệt')), ` · ${tr(OUTCOMES[x.outcome])} · ${tr('dự án chưa thay đổi')}`),
    h('button', { type: 'button', class: 'btn small primary', onclick: () => openHeld(x.name) }, tr('Xem và áp dụng…')))));
}

export async function openHeld(name, done = () => {}) {
  const url = `team-copies/${encodeURIComponent(name)}`;
  const got = await guard(() => Promise.all([api(`${url}/restore`), api(`${url}/diff`)]));
  if (!got) return;
  const [plan, diff] = got;
  const by = (state) => plan.files.filter((f) => f.state === state);
  const [fits, clash] = [by('fits'), by('clash')];
  const g = plan.gate;
  // what was checked is the copy as it was made from the project then
  const moved = plan.moved === null ? tr('Không so được dự án với lúc nhóm bắt đầu. Kiểm tra lại sau khi áp dụng.')
    : plan.moved?.length ? tf`Dự án đã đổi ${plan.moved.length} tệp từ lúc nhóm bắt đầu (${plan.moved.slice(0, 5).join(', ')}), nên kết quả kiểm tra không còn đúng cho bản sau khi gộp. Kiểm tra lại sau khi áp dụng.` : '';
  const after = async () => {
    dlg.close();
    if (S.chat?.id === plan.chat) { const d = await api(`chats/${encodeURIComponent(plan.chat)}`).catch(() => null); if (d && S.chat?.id === plan.chat) app.refreshChanges(d.chat); }
    done();
  };
  const put = (part) => guard(async () => {
    const r = await api(`${url}/restore`, { method: 'POST', body: { files: fits.length, ...(part ? { part: true } : {}) } });
    toast([tf`Đã đưa ${fits.length} tệp vào dự án.`, r.undo ? tr('Hoàn tác được trong chat đã tạo bản sao.') : ''].filter(Boolean).join(' '));
    await after();
  });
  const drop = () => guard(async () => {
    if (!await askYes(tf`Bỏ kết quả này? ${diff.files} tệp không được đưa vào dự án; ACVX giữ riêng một bản thay đổi.`)) return;
    const r = await api(`${url}?files=${diff.files}`, { method: 'DELETE' });
    toast(r.saved ? tf`Đã xoá bản sao. Thay đổi được giữ ở ${r.saved}` : tr('Đã xoá bản sao'));
    await after();
  });
  const dlg = h('dialog', { class: 'small-dialog review-dialog', 'aria-labelledby': 'held-h' }, h('div', { class: 'dialog-form' },
    h('div', { class: 'dialog-head' }, h('h2', { id: 'held-h' }, tr('Kết quả của nhóm')), h('button', { type: 'button', class: 'btn ghost icon', 'aria-label': tr('Đóng'), onclick: () => dlg.close() }, icon('x', { size: 16 }))),
    h('p', {}, h('b', {}, baseName(plan.project)), ` · ${tr(OUTCOMES[plan.outcome])}`),
    h('p', { class: 'hint' }, g ? [h('span', { class: 'mono' }, g.command), ` · ${tr(STATES[g.state])}`, g.why ? `: ${tr(WHYS[g.why])}` : '', g.counts ? ` · ${tf`test: ${g.counts.passed} đạt, ${g.counts.failed} lỗi, ${g.counts.skipped} bỏ qua`}` : ''] : tr('Dự án này chưa có lệnh kiểm tra, nên chưa có gì chạy trên kết quả này.')),
    moved ? h('p', { class: 'warn-ink' }, moved) : null,
    clash.length ? h('p', { class: 'warn-ink', role: 'alert' }, tf`${clash.length} tệp không khớp vì dự án đã đổi ở cùng chỗ: ${clash.slice(0, 10).map((f) => f.path).join(', ')}. Chưa áp dụng gì.`) : null,
    h('h3', {}, tf`${plan.files.length} tệp đã đổi`),
    h('ul', { class: 'held-files mono' }, plan.files.slice(0, FILES_SHOWN).map((f) => h('li', {}, f.path)), plan.files.length > FILES_SHOWN ? h('li', {}, '…') : null),
    h('details', {}, h('summary', {}, tr('Xem thay đổi')), h('div', { class: 'cp-diff' }, diff.text.trim() ? diffEl(diff.text) : ''), diff.cut ? h('p', { class: 'hint' }, tr('Thay đổi quá dài, chỉ hiện phần đầu.')) : null),
    h('div', { class: 'dialog-actions' },
      h('button', { type: 'button', class: 'btn ghost', onclick: drop }, tr('Bỏ kết quả')),
      clash.length && fits.length ? h('button', { type: 'button', class: 'btn', onclick: () => put(true) }, tf`Chỉ áp dụng ${fits.length} tệp khớp`) : null,
      h('button', { type: 'button', class: 'btn primary', disabled: Boolean(clash.length || !fits.length), onclick: () => put(false) }, tr('Áp dụng vào dự án')))));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}
