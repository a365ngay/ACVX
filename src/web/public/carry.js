/*
 * A project's history, carried in its own folder: put there on one computer, taken in on the other.
 */
import { S, api, app, askYes, h, toast } from './ui.js';
import { tf, tr, locale } from './i18n.js';

const num = (n) => Number(n || 0).toLocaleString(locale());
const size = (n) => (n >= 2 ** 30 ? `${(n / 2 ** 30).toLocaleString(locale(), { maximumFractionDigits: 1 })} GB` : `${Math.max(1, Math.round(n / 2 ** 20)).toLocaleString(locale())} MB`);

/** Starts one and waits for its end; `say` hears how far it is, in percent. */
async function run(path, cwd, say = () => {}) {
  await api(path, { method: 'POST', body: { cwd } });
  for (;;) {
    await new Promise((done) => { setTimeout(done, 400); });
    const job = await api('transfer');
    if (job.running) { say(job.progress?.totalBytes ? Math.min(99, Math.floor((job.progress.bytes / job.progress.totalBytes) * 100)) : 0); continue; }
    if (job.error) throw new Error(job.error);
    return job.result;
  }
}

async function take(cwd, say) {
  const r = await run('projects/pack/take', cwd, say);
  toast(tf`Đã nhận lịch sử: ${num(r.chats.added + r.chats.updated)} chat, ${num(r.native.added + r.native.updated)} tệp phiên của agent`);
  await app.loadChats();
  await app.refreshProjects();
}

/** The folder just added has a history with it: take it in? */
export async function offerPack(cwd, pack) {
  if (!pack) return;
  if (!await askYes(tf`Thư mục này mang theo lịch sử từ máy khác: ${num(pack.chats)} chat, ${num(pack.sessions)} phiên của agent (trước ở ${pack.from}). Nhận vào ACVX?\n\nChỉ nhận khi bạn biết nó từ đâu tới: agent sẽ đọc lại những gì ghi trong đó.`)) return;
  toast(tr('Đang nhận lịch sử…'));
  try { await take(cwd); } catch (e) { toast(e.message, true); }
}

/** The part of a project's dialog about it. */
export function carrySection(p) {
  const box = h('fieldset', { class: 'carry' }, h('legend', {}, tr('Mang sang máy khác')));
  const note = h('p', { class: 'hint', 'aria-live': 'polite' }, tr('Đang xem lịch sử của dự án…'));
  const buttons = h('div', { class: 'field-row' });
  box.append(note, buttons);
  const act = (label, primary, job) => {
    const b = h('button', { type: 'button', class: `btn${primary ? ' primary' : ''}` }, label);
    b.addEventListener('click', async () => {
      for (const x of buttons.children) x.disabled = true;
      try { await job((pct) => { note.textContent = tf`Đang làm… ${pct}%`; }); } catch (e) { toast(e.message, true); }
      if (box.isConnected) await look();
    });
    return b;
  };
  async function look() {
    let r;
    try { r = await api(`projects/pack?cwd=${encodeURIComponent(p.cwd)}`); } catch (e) { note.textContent = e.message; return; }
    const { found, would } = r;
    const has = would.chats + would.sessions > 0;
    const incoming = found && !found.taken;
    note.textContent = incoming
      ? tf`Trong thư mục có lịch sử mang từ máy khác: ${num(found.chats)} chat, ${num(found.sessions)} phiên của agent (trước ở ${found.from}). Chỉ nhận khi bạn biết nó từ đâu tới.`
      : !has ? tr('Dự án này chưa có lịch sử nào để mang đi.')
        : (found ? tf`Đã để lịch sử vào thư mục lúc ${new Date(found.at).toLocaleString(locale())} (${size(found.size)}). Chép cả thư mục sang máy kia rồi thêm dự án ở đó, ACVX sẽ hỏi nhận.`
          : tf`Để ${num(would.chats)} chat và ${num(would.sessions)} phiên của agent (${size(would.bytes)}, chưa nén) vào thư mục .acvx của dự án. Chép cả thư mục sang máy kia rồi thêm dự án ở đó, ACVX sẽ hỏi nhận và tự đổi đường dẫn.`)
          + tr(' Đó là nội dung trò chuyện của bạn: ACVX không cho nó vào git, và mốc hoàn tác không đi theo.');
    buttons.replaceChildren(...[
      incoming ? act(tr('Nhận lịch sử'), true, (say) => take(p.cwd, say)) : null,
      has ? act(found && !incoming ? tr('Cập nhật lịch sử trong thư mục') : tr('Để lịch sử vào thư mục'), false, async (say) => {
        if (incoming && !await askYes(tr('Lịch sử mang từ máy khác chưa được nhận sẽ bị thay. Vẫn để lịch sử của máy này vào?'))) return;
        await run('projects/pack', p.cwd, say);
      }) : null].filter(Boolean));
  }
  look();
  return box;
}
