/*
 * Review packages: a turn's change with the project's own check run on a clean copy of it, for you to approve or return.
 * The list and the switch are on the board; a package opens in a window of its own. What the check is worth now the server
 * says each time (review/evidence.mjs); an old result is called old and cannot be approved.
 */
import { S, $, api, app, askYes, baseName, fmtTime, guard, h, toast } from './ui.js';
import { tf, tr } from './i18n.js';
import { icon } from './icons.js';
import { diffEl } from './checkpoints.js';
import { editProjectCheck } from './checks.js';
import { STATES, WHYS } from './verdict.js';

const NOW = { none: 'chưa kiểm tra', running: 'đang kiểm tra…', cut: 'kiểm tra bị ngắt, không có kết quả', stale: 'kết quả đã cũ', ...STATES };
const WHY = { ...WHYS, files: 'tệp trong dự án khác với gói', command: 'lệnh kiểm tra đã đổi', unknown: 'không so được với tệp hiện tại' };
const DECIDED = { open: 'chờ bạn', approved: 'đã duyệt', returned: 'đã trả lại', replaced: 'có gói mới hơn' };
const LOOK_MS = 1500;
const cls = (state) => (state === 'passed' ? 'ok' : ['failed', 'cut'].includes(state) ? 'bad' : state === 'stale' ? 'old' : '');
const secs = (ms) => (ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.floor(ms / 60_000)} m ${Math.round((ms % 60_000) / 1000)} s`);

let changed = () => {}; // the board draws its list again

/** One package in a window of its own. */
export async function openReview(id, openChat) {
  let v = await guard(() => api(`reviews/${encodeURIComponent(id)}`));
  if (!v) return;
  let timer = null;
  let missed = 0; // times in a row that ACVX did not answer
  const files = h('ul', { class: 'cp-files' });
  const state = h('p', { class: 'review-state', role: 'status' });
  const facts = h('p', { class: 'hint' });
  const out = h('pre', { class: 'cp-check-out' });
  const printed = h('details', {}, h('summary', {}, tr('Kết quả in ra')), out);
  const actions = h('div', { class: 'dialog-actions' });
  const post = (what, body) => guard(async () => { v = await api(`reviews/${encodeURIComponent(id)}/${what}`, { method: 'POST', body }); }).finally(() => refresh());

  async function refresh() {
    clearTimeout(timer);
    try { v = await api(`reviews/${encodeURIComponent(id)}`); missed = 0; } catch (error) {
      // while a check runs, a few more times; then it is said once: turned off, or its chat is gone
      if (v.running && dlg.isConnected && (missed += 1) < 5) timer = setTimeout(refresh, LOOK_MS);
      else toast(error.message, true);
      return;
    }
    if (dlg.isConnected) draw();
    changed();
  }
  function draw() {
    const active = document.activeElement?.dataset?.act;
    const why = WHY[v.now.why];
    state.className = `review-state ${cls(v.now.state)}`;
    state.replaceChildren(h('b', {}, tr(NOW[v.now.state])), why ? `: ${tr(why)}` : '', v.now.why === 'files' && v.moved?.length ? ` (${v.moved.join(', ')})` : '',
      ...(v.state === 'open' ? [] : [' · ', h('b', {}, tr(DECIDED[v.state])), v.decided ? ` ${fmtTime(v.decided)}` : '', v.given ? ` (${tf`lúc đó: ${tr(NOW[v.given.state])}`})` : '']));
    const r = v.run?.result;
    const n = r?.counts;
    facts.replaceChildren(h('span', { class: 'mono' }, v.run?.command ?? v.command ?? tr('Dự án này chưa có lệnh kiểm tra')), [v.running ? secs(v.running.ms) : v.run ? fmtTime(v.run.at) : '',
      r?.ms == null ? '' : secs(r.ms), r?.exit == null ? '' : tf`mã thoát ${r.exit}`, n ? tf`test: ${n.passed} đạt, ${n.failed} lỗi, ${n.skipped} bỏ qua` : ''].filter(Boolean).map((x) => ` · ${x}`).join(''));
    out.textContent = (v.running?.tail || v.output || '').trim();
    printed.hidden = !out.textContent;
    const open = v.state === 'open';
    const button = (act, label, onclick, more = {}) => h('button', { type: 'button', class: 'btn', 'data-act': act, onclick, ...more }, label);
    actions.replaceChildren(...[
      button('chat', tr('Mở chat'), () => { dlg.close(); $('#board').close(); guard(() => openChat(v.chat)); }, { class: 'btn ghost' }),
      !open ? null : v.running ? button('stop', tr('Dừng'), () => post('stop'))
        : v.command ? button('run', tr(v.run ? 'Kiểm tra lại' : 'Chạy kiểm tra'), () => post('run'), { title: v.command })
          : button('set', tr('Đặt lệnh kiểm tra…'), () => editProjectCheck(v.cwd, refresh)),
      open ? button('return', tr('Trả lại'), () => post('decide', { decision: 'return', version: v.version }), { disabled: Boolean(v.running) }) : null,
      open ? button('approve', tr('Duyệt'), async () => {
        // less than a whole suite that passed: you say that you know
        if (v.now.state === 'partial' && !await askYes(tf`Kết quả mới đạt một phần: ${tr(why)}. Vẫn duyệt?`)) return;
        post('decide', { decision: 'approve', version: v.version });
      }, { class: 'btn primary', disabled: !v.canApprove, title: v.canApprove ? '' : tr(v.busy ? 'đang có lượt chạy trong thư mục' : 'Chỉ duyệt được khi kiểm tra đạt trên đúng các tệp hiện tại') }) : null,
    ].filter(Boolean));
    if (active) (actions.querySelector(`[data-act="${active}"]:not(:disabled)`) ?? actions.querySelector('button')).focus({ preventScroll: true });
    if (v.running) timer = setTimeout(refresh, LOOK_MS);
  }

  files.replaceChildren(...(v.files ?? []).map((f) => {
    const slot = h('div', { class: 'cp-diff', hidden: true });
    return h('li', {}, h('button', { type: 'button', class: 'cp-file', 'aria-expanded': 'false', onclick: (e) => { const row = e.currentTarget; guard(async () => {
      if (!slot.children.length) slot.append(f.binary ? h('p', { class: 'hint' }, tr('Tệp nhị phân: không hiện diff.')) : diffEl((await api(`reviews/${encodeURIComponent(id)}/diff?path=${encodeURIComponent(f.path)}`)).text));
      slot.hidden = !slot.hidden;
      row.setAttribute('aria-expanded', String(!slot.hidden));
    }); } }, h('span', { class: 'cp-path mono' }, f.path), h('span', { class: 'cp-stat' }, h('b', { class: 'add' }, `+${f.add}`), ' ', h('b', { class: 'del' }, `−${f.del}`))), slot);
  }));
  const dlg = h('dialog', { class: 'small-dialog review-dialog', 'aria-labelledby': 'review-h' }, h('div', { class: 'dialog-form' },
    h('div', { class: 'dialog-head' }, h('h2', { id: 'review-h' }, tr('Xem gói duyệt')), h('button', { type: 'button', class: 'btn ghost icon', 'aria-label': tr('Đóng'), onclick: () => dlg.close() }, icon('x', { size: 16 }))),
    h('p', {}, h('b', {}, v.title || tr('Chat chưa đặt tên')), h('span', { class: 'hint', title: v.cwd }, ` · ${baseName(v.cwd)} · ${fmtTime(v.at)}`)),
    state, facts, printed,
    h('h3', {}, tf`${v.files?.length ?? 0} tệp đã đổi`), v.files ? files : h('p', { class: 'hint warn' }, tr('Mốc của gói này đã được dọn, nên không xem lại được nữa.')),
    h('p', { class: 'hint' }, tr('ACVX chạy lệnh trên một bản sao sạch của đúng các tệp này. Duyệt chỉ ghi lại quyết định của bạn: không commit, không push, không báo cho agent.')),
    actions));
  dlg.addEventListener('close', () => { clearTimeout(timer); dlg.remove(); });
  document.body.append(dlg);
  draw();
  dlg.showModal();
}

/** The button on a card of changed files; null when packages are off or this change cannot be one. */
export function reviewButton(cp, chatId) {
  if (!S.ov?.review || cp.live || cp.undone || !cp.files) return null;
  return h('div', { class: 'cp-checks' }, h('div', { class: 'cp-check-line' }, h('button', { type: 'button', class: 'btn small', onclick: () => guard(async () => {
    const { id } = await api('reviews', { method: 'POST', body: { chat: chatId, change: cp.id } });
    changed();
    await openReview(id, app.openChat);
  }) }, tr('Gói duyệt…'))));
}

/** The section on the board: the switch, and the packages. */
export function initReviews({ openChat }) {
  const box = $('#board-reviews');
  app.openChat ??= openChat;
  function draw({ on, items }) {
    const focus = box.contains(document.activeElement) ? document.activeElement.dataset.focusKey : null;
    const turn = h('button', { type: 'button', class: 'btn small ghost', 'data-focus-key': 'reviews:on', onclick: () => guard(async () => {
      const d = await api('reviews/settings', { method: 'POST', body: { on: !on } });
      if (S.ov) S.ov.review = d.on;
      draw(d);
    }) }, on ? tr('Tắt') : tr('Bật'));
    box.replaceChildren(h('div', { class: 'brief-head' }, h('h3', { id: 'board-h-reviews' }, tr('Gói duyệt')), turn),
      !on ? h('p', { class: 'hint' }, tr('Đang tắt. Khi bật, thẻ tệp đã đổi của mỗi lượt có nút “Gói duyệt…”: ACVX chạy lệnh kiểm tra của dự án trên một bản sao sạch, bạn xem bằng chứng rồi duyệt hoặc trả lại.'))
        : !items.length ? h('p', { class: 'hint' }, tr('Chưa có gói nào. Mở một chat, bấm “Gói duyệt…” trên thẻ tệp đã đổi.'))
          : h('ul', { class: 'board-list' }, items.slice(0, 20).map((x) => h('li', { class: 'board-item' }, h('div', { class: 'board-line' },
            h('button', { type: 'button', class: 'board-chat', 'data-focus-key': `reviews:${x.id}`, title: x.cwd, onclick: () => openReview(x.id, openChat) },
              h('span', { class: 'board-project' }, baseName(x.cwd)), h('span', { class: 'board-title' }, x.title || tr('Chat chưa đặt tên'))),
            h('span', { class: `board-end${x.state === 'approved' ? ' ok' : ''}` }, tr(DECIDED[x.state])), h('span', { class: 'board-when' }, fmtTime(x.decided ?? x.at)))))));
    box.hidden = false;
    if (focus) box.querySelector(`[data-focus-key="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  }
  const refresh = async () => { if ($('#board').open) draw(await api('reviews')); };
  changed = () => { refresh().catch(() => {}); };
  return { refresh };
}
