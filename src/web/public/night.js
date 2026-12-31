/*
 * The queue you watch over (night/service.mjs): jobs planned for one project, each on a copy of one commit, started by
 * you one after another, and what came of each for you to approve. The section on the board and its two windows.
 */
import { S, $, api, askYes, baseName, fmtTime, guard, h, toast } from './ui.js';
import { tf, tr } from './i18n.js';
import { icon } from './icons.js';
import { diffEl } from './checkpoints.js';
import { editProjectCheck } from './checks.js';

const STATE = { waiting: 'chờ bạn bắt đầu', running: 'đang làm', review: 'chờ duyệt', quota: 'chờ quota', unknown: 'chưa rõ', failed: 'lỗi', applying: 'đang ghi vào dự án', approved: 'đã duyệt', returned: 'đã trả lại' };
const WHY = { limits: 'có thay đổi ngoài danh sách được ghi', time: 'quá thời gian', stopped: 'bạn đã dừng', quota: 'hết quota', auth: 'tài khoản cần đăng nhập lại', late: 'đã chờ quota quá 24 giờ', cut: 'ACVX dừng giữa chừng', lost: 'không ghi lại được kết quả', copy: 'không tạo được bản sao', unconfirmed: 'agent không xác nhận kết thúc' };
const LIMIT = { write: 'chỉ ghi được nơi cho phép', kept: 'tệp khác trong bản sao được giữ', outside: 'không ghi ra ngoài', read: 'không đọc được bên ngoài', network: 'không có mạng' };
const LOOK_MS = 1500;
const cls = (s) => (s === 'review' || s === 'approved' ? 'ok' : s === 'failed' ? 'bad' : ['unknown', 'quota'].includes(s) ? 'old' : '');
let changed = () => {};

const head = (id, title, dlg) => h('div', { class: 'dialog-head' }, h('h2', { id }, title), h('button', { type: 'button', class: 'btn ghost icon', 'aria-label': tr('Đóng'), onclick: () => dlg().close() }, icon('x', { size: 16 })));

/** What trying the limits said. */
function limitText(l) {
  if (l.ok) return tr('Máy này giữ được mọi giới hạn. Mỗi việc vẫn được thử lại trước khi chạy.');
  const lost = Object.entries(l.checks).filter(([, ok]) => ok === false).map(([k]) => tr(LIMIT[k]));
  return `${tr('Máy này chưa giữ được giới hạn, nên chỉ lập kế hoạch được, không chạy được.')} ${l.why ? l.why : lost.length ? tf`Chưa đạt: ${lost.join(', ')}` : ''}`;
}

async function planJob(cwd) {
  const got = await guard(() => api(`nights/accounts?cwd=${encodeURIComponent(cwd)}`));
  if (!got) return;
  if (!got.accounts.length) { toast(tr('Dự án này chưa có tài khoản Codex dùng được cho hàng việc.'), true); return; }
  const account = h('select', { id: 'night-account' }, got.accounts.map((n) => h('option', { value: n }, n)));
  const text = h('textarea', { id: 'night-text', rows: 6, required: true, maxlength: 20000 });
  const files = h('textarea', { id: 'night-files', rows: 3, required: true, class: 'mono', placeholder: 'src/\ntest/a.test.js' });
  const auto = h('input', { type: 'checkbox' });
  const said = h('p', { class: 'hint', role: 'status' });
  const attempt = h('button', { type: 'button', class: 'btn', onclick: () => guard(async () => {
    attempt.disabled = true; said.textContent = tr('Đang thử giới hạn…');
    try { said.textContent = limitText(await api('nights/limits', { method: 'POST', body: { cwd, account: account.value } })); } catch (e) { said.textContent = ''; throw e; } finally { attempt.disabled = false; }
  }) }, tr('Thử giới hạn'));
  const dlg = h('dialog', { class: 'small-dialog review-dialog', 'aria-labelledby': 'night-new' }, h('form', { class: 'dialog-form', onsubmit: (e) => {
    e.preventDefault();
    guard(async () => {
      await api('nights', { method: 'POST', body: { cwd, account: account.value, text: text.value, files: files.value.split('\n').map((x) => x.trim()).filter(Boolean), auto: auto.checked } });
      dlg.close(); changed();
    });
  } }, head('night-new', tr('Thêm việc'), () => dlg),
  h('p', { class: 'hint', title: cwd }, tf`${baseName(cwd)}: việc chạy trên bản sao riêng của commit hiện tại. Dự án phải không còn thay đổi chưa commit.`),
  h('label', { for: 'night-text' }, tr('Việc cần làm')), text,
  h('label', { for: 'night-files' }, tr('Tệp hoặc thư mục được ghi, mỗi dòng một mục')), files,
  h('label', { for: 'night-account' }, tr('Tài khoản Codex')), account,
  h('label', { class: 'check' }, auto, tr('Nếu hết quota khi chưa làm gì, tự chạy lại một khi có quota (tối đa 24 giờ)')),
  h('p', { class: 'hint' }, tr('Không cài thư viện, commit, push, gửi tin hay dùng mạng. Kết quả chỉ vào dự án khi bạn duyệt.')),
  said,
  h('div', { class: 'dialog-actions' }, attempt, h('button', { type: 'submit', class: 'btn primary' }, tr('Lưu việc')))));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  text.focus();
}

async function openJob(id) {
  const path = `nights/${encodeURIComponent(id)}`;
  let v = await guard(() => api(path));
  if (!v) return;
  let timer = null; let missed = 0; let shown = null;
  const state = h('p', { role: 'status' });
  const facts = h('div', { class: 'night-facts' });
  const files = h('ul', { class: 'cp-files' });
  const note = h('p', { class: 'hint' }, tr('Duyệt sẽ ghi các tệp này vào dự án. ACVX không commit, không push.'));
  const actions = h('div', { class: 'dialog-actions' });
  const post = (what, body = {}) => guard(async () => { v = await api(`${path}/${what}`, { method: 'POST', body }); }).finally(() => refresh());
  async function refresh() {
    clearTimeout(timer);
    try { v = await api(path); missed = 0; } catch (e) { if (dlg.isConnected && (missed += 1) < 5) timer = setTimeout(refresh, LOOK_MS); else toast(e.message, true); return; }
    if (dlg.isConnected) draw();
    changed();
  }
  const row = (f) => {
    const slot = h('div', { class: 'cp-diff', hidden: true });
    return h('li', {}, h('button', { type: 'button', class: 'cp-file', 'aria-expanded': 'false', onclick: (e) => { const b = e.currentTarget; guard(async () => {
      if (!slot.children.length) slot.append(f.binary ? h('p', { class: 'hint' }, tr('Tệp nhị phân: không hiện diff.')) : diffEl((await api(`${path}/diff?path=${encodeURIComponent(f.path)}`)).text));
      slot.hidden = !slot.hidden; b.setAttribute('aria-expanded', String(!slot.hidden));
    }); } }, h('span', { class: 'cp-path mono' }, f.path), h('span', { class: 'cp-stat' }, h('b', { class: 'add' }, `+${f.add}`), ' ', h('b', { class: 'del' }, `−${f.del}`))), slot);
  };
  function draw() {
    const active = document.activeElement?.dataset?.act;
    state.className = `review-state ${cls(v.state)}`;
    state.replaceChildren(h('b', {}, tr(STATE[v.state])), v.why ? `: ${WHY[v.why] ? tr(WHY[v.why]) : v.error || v.why}` : '', v.state === 'quota' && v.until ? ` · ${tf`có lại lúc ${fmtTime(v.until)}`}` : '', v.running && v.step ? ` · ${{ prepare: tr('đang tạo bản sao'), call: tr('đang gọi agent'), check: tr('đang kiểm tra') }[v.step] ?? v.step}` : '');
    note.hidden = !(v.state === 'review' && v.changed?.length);
    const c = v.check;
    const tokens = v.tokens ? (v.tokens.input ?? 0) + (v.tokens.output ?? 0) : 0;
    facts.replaceChildren(...[
      v.state === 'unknown' ? h('p', { class: 'hint warn' }, tr('Việc này có thể đã chạy một phần trong bản sao, nên bị khóa: không chạy lại, không duyệt được. Xem thay đổi rồi tạo việc mới nếu cần.')) : null,
      v.bad?.length ? h('p', { class: 'hint warn' }, tf`Ngoài phạm vi: ${v.bad.map((x) => x.path).join(', ')}`) : null,
      v.clash.length ? h('p', { class: 'hint warn' }, tf`Trùng tệp với việc khác đang chờ duyệt: ${[...new Set(v.clash.map((x) => `${x.path} (${x.title})`))].join(', ')}`) : null,
      v.half ? h('p', { class: 'hint warn' }, tr('Lần duyệt trước mới ghi được một phần. Duyệt lại để ghi nốt.')) : null,
      ['review', 'approved'].includes(v.state) ? h('p', { class: `review-state ${c ? (c.exit === 0 ? 'ok' : 'bad') : ''}` }, h('b', {}, c ? c.exit === 0 ? tr('Kiểm tra đạt') : c.end ? tr('Kiểm tra không chạy được') : tr('Kiểm tra thất bại') : v.changed?.length ? tr('Chưa có kiểm tra') : tr('Không có tệp nào đổi')),
        c ? h('span', { class: 'mono' }, ` ${c.command}`) : '', c?.counts ? ` · ${tf`test: ${c.counts.passed} đạt, ${c.counts.failed} lỗi, ${c.counts.skipped} bỏ qua`}` : '') : null,
      c?.output?.trim() ? h('details', {}, h('summary', {}, tr('Kết quả in ra')), h('pre', { class: 'cp-check-out' }, c.output.trim())) : null,
      v.answer ? h('details', {}, h('summary', {}, tr('Agent trả lời')), h('p', { class: 'night-text' }, v.answer)) : null,
      v.ignored ? h('p', { class: 'hint' }, tf`${v.ignored} mục bị Git bỏ qua không nằm trong kết quả.`) : null,
      h('p', { class: 'hint' }, [tf`Tài khoản ${v.account}`, tf`commit ${v.base.slice(0, 8)}`, tf`được ghi: ${v.files.join(', ')}`, v.ran ? (Number.isFinite(v.cost) ? tf`chi phí ${v.cost} USD` : tr('chi phí chưa biết')) : '', tokens ? tf`${tokens} token` : ''].filter(Boolean).join(' · ')),
    ].filter(Boolean));
    const list = JSON.stringify(v.changed ?? []);
    if (list !== shown) { shown = list; files.replaceChildren(...(v.state === 'approved' ? (v.changed ?? []).map((f) => h('li', { class: 'mono' }, f.path)) : v.state === 'returned' ? [] : (v.changed ?? []).map(row))); }
    const button = (act, label, onclick, more = {}) => h('button', { type: 'button', class: 'btn', 'data-act': act, onclick, ...more }, label);
    actions.replaceChildren(...[
      ['waiting', 'quota', 'review', 'unknown', 'failed'].includes(v.state) ? button('decline', ['waiting', 'quota'].includes(v.state) ? tr('Xóa việc') : tr('Trả lại'), async () => {
        if (!await askYes(['waiting', 'quota'].includes(v.state) ? tr('Xóa việc này khỏi hàng?') : tr('Trả lại việc này? Thay đổi trong bản sao sẽ bị xóa.'))) return;
        await guard(async () => { await api(`${path}/decline`, { method: 'POST', body: { version: v.version } }); dlg.close(); changed(); });
      }, { class: 'btn ghost' }) : null,
      v.state === 'review' && !v.check && v.changed?.length ? button('set', tr('Đặt lệnh kiểm tra…'), () => editProjectCheck(v.cwd, refresh)) : null,
      v.running ? button('stop', tr('Dừng'), () => post('stop')) : null,
      ['waiting', 'quota', 'failed'].includes(v.state) && (v.state !== 'failed' || v.ran === false) ? button('start', tr('Bắt đầu'), (e) => { e.currentTarget.disabled = true; post('start'); }, { class: 'btn primary', disabled: !v.canStart, title: v.canStart ? '' : tr('Đang có việc khác chạy, hoặc hàng việc đã tắt cho dự án này') }) : null,
      v.state === 'review' ? button('approve', tr('Duyệt và ghi vào dự án'), async () => {
        if (v.check?.exit !== 0 && !await askYes(tr('Chưa có kiểm tra đạt cho kết quả này. Vẫn ghi vào dự án?'))) return;
        post('approve', { version: v.version });
      }, { class: 'btn primary', disabled: !v.canApprove }) : null,
    ].filter(Boolean));
    if (active) (actions.querySelector(`[data-act="${active}"]:not(:disabled)`) ?? actions.querySelector('button'))?.focus({ preventScroll: true });
    if (v.running) timer = setTimeout(refresh, LOOK_MS);
  }
  const dlg = h('dialog', { class: 'small-dialog review-dialog', 'aria-labelledby': 'night-h' }, h('div', { class: 'dialog-form' }, head('night-h', v.title, () => dlg),
    h('p', { class: 'hint', title: v.cwd }, `${baseName(v.cwd)} · ${fmtTime(v.at)}`), state,
    h('details', {}, h('summary', {}, tr('Việc cần làm')), h('p', { class: 'night-text' }, v.text)), facts, files,
    note, actions));
  dlg.addEventListener('close', () => { clearTimeout(timer); dlg.remove(); });
  document.body.append(dlg);
  draw();
  dlg.showModal();
}

/** The section on the board. */
export function initNights() {
  const box = $('#board-nights');
  const same = (a, b) => a.replaceAll('\\', '/').toLowerCase() === b.replaceAll('\\', '/').toLowerCase();
  function draw({ on, items }) {
    const focus = box.contains(document.activeElement) ? document.activeElement.dataset.focusKey : null;
    const set = (cwd, value) => guard(async () => {
      if (!value && items.some((x) => x.state === 'running' && same(x.cwd, cwd)) && !await askYes(tr('Việc đang chạy của dự án này sẽ dừng. Tắt?'))) return;
      draw(await api('nights/settings', { method: 'POST', body: { cwd, on: value } }));
    });
    const others = (S.projects ?? []).filter((p) => p.cwd && !on.some((x) => same(x, p.cwd)));
    const pick = h('select', { 'aria-label': tr('Dự án'), 'data-focus-key': 'nights:pick' }, h('option', { value: '' }, tr('Bật cho dự án…')), others.map((p) => h('option', { value: p.cwd }, p.name || baseName(p.cwd))));
    pick.addEventListener('change', () => { if (pick.value) set(pick.value, true); });
    box.replaceChildren(h('div', { class: 'brief-head' }, h('h3', { id: 'board-h-nights' }, tr('Hàng việc có giám sát')), pick),
      h('p', { class: 'hint' }, tr('Tối đa 3 việc, chạy lần lượt bằng một tài khoản Codex, trên bản sao riêng. Bạn bấm bắt đầu từng việc và duyệt từng kết quả. Chưa dùng để chạy qua đêm khi không có người.')),
      ...on.map((cwd) => h('div', { class: 'board-line' }, h('span', { class: 'board-project', title: cwd }, baseName(cwd)),
        h('button', { type: 'button', class: 'btn small', 'data-focus-key': `nights:add:${cwd}`, onclick: () => planJob(cwd) }, tr('Thêm việc')),
        h('button', { type: 'button', class: 'btn small ghost', 'data-focus-key': `nights:off:${cwd}`, onclick: () => set(cwd, false) }, tr('Tắt')))),
      items.length ? h('ul', { class: 'board-list' }, items.slice(0, 20).map((x) => h('li', { class: 'board-item' }, h('div', { class: 'board-line' },
        h('button', { type: 'button', class: 'board-chat', 'data-focus-key': `nights:${x.id}`, title: x.cwd, onclick: () => openJob(x.id) }, h('span', { class: 'board-project' }, baseName(x.cwd)), h('span', { class: 'board-title' }, x.title)),
        h('span', { class: `board-end${['review', 'approved'].includes(x.state) ? ' ok' : ''}` }, tr(STATE[x.state])), h('span', { class: 'board-when' }, fmtTime(x.ended ?? x.at)))))) : '');
    box.hidden = false;
    if (focus) box.querySelector(`[data-focus-key="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  }
  const refresh = async () => { if ($('#board').open) draw(await api('nights')); };
  changed = () => { refresh().catch(() => {}); };
  return { refresh };
}
