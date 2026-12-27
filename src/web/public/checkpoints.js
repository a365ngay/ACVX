/* The card of files a turn changed: diffs and undo. */

import { S, app, h, api, toast, guard, baseName, askYes } from './ui.js';
import { tr, tf } from './i18n.js';
import { icon } from './icons.js';
import { diffRows } from './changes.js';
import { checksPart } from './checks.js';
import { reviewButton } from './review.js';

const getStatus = () => ({ A: [tr('mới'), 'add'], M: [tr('sửa'), 'mod'], D: [tr('xoá'), 'del'] });

export function diffEl(text, split = false) {
  const pre = h('pre', { class: split ? 'diff split' : 'diff' });
  const rows = diffRows(text, split);
  let index = 0;
  function more() {
    for (const row of rows.slice(index, index + 500)) {
      for (const cell of row) pre.append(h('span', { class: cell?.cls || '', 'data-number': cell?.number ?? '' }, cell?.line ?? ''));
    }
    index += 500;
    if (index < rows.length) pre.append(h('button', { type: 'button', class: 'btn small', onclick: e => { e.currentTarget.remove(); more(); } }, tr('Xem thêm')));
  }
  if (rows.length) more(); else pre.textContent = text;
  return pre;
}

const stillHeld = (n) => tf`${n} tệp đang được chương trình khác mở nên chưa đưa về. Đóng chương trình đó rồi hoàn tác lần nữa.`;
const keptLarge = (n) => (n ? tf`, giữ ${n} tệp quá lớn` : '');
const CUT = 'ACVX bị tắt giữa lượt này. Thẻ gồm cả những gì bạn tự sửa trước khi ACVX mở lại.';

export function checkpointCard(cp, chatId = S.chat?.id) {
  const files = cp.list ?? [];
  const head = h('span', { class: 'cp-title' }, tf`${cp.ok === false && !cp.outcome ? tr('Lượt dừng giữa chừng đã đổi') : tr('Đã đổi')} ${cp.files} tệp`);
  const stat = h('span', { class: 'cp-stat' }, h('b', { class: 'add' }, `+${cp.add ?? 0}`), ' ', h('b', { class: 'del' }, `−${cp.del ?? 0}`));
  const unsure = cp.outcome && cp.outcome !== 'passed' ? (cp.outcome === 'unverified' ? tr('chưa kiểm chứng') : tr('chưa đạt')) : '';
  const state = h('span', { class: 'cp-state' }, unsure && cp.undone ? `${unsure} · ` : unsure, cp.undone ? tf`đã hoàn tác${cp.undone.conflicts?.length ? tf`, giữ ${cp.undone.conflicts.length} tệp đã sửa tiếp` : ''}` + keptLarge(cp.undone.large) : '');
  const undoBtn = h('button', {
    type: 'button', class: 'btn ghost small', disabled: Boolean(cp.undone || cp.live || cp.concurrent), title: tr('Đưa các tệp lượt này đã đổi về như trước lượt (tệp đã bị sửa tiếp sau đó được giữ nguyên)'),
    onclick: (e) => { e.preventDefault(); guard(() => undoCheckpoint(cp, chatId, card)); },
  }, icon('restore', { size: 13 }), tr('Hoàn tác'));
  const list = h('ul', { class: 'cp-files' }, files.map((f) => {
    const [label, cls] = getStatus()[f.status] ?? ['?', ''];
    const slot = h('div', { class: 'cp-diff', hidden: true });
    const base = `chats/${encodeURIComponent(chatId)}/checkpoints/${cp.id}`;
    const reverted = cp.reverted?.includes(f.path);
    const row = h('button', {
      type: 'button', class: 'cp-file', title: tr('Xem thay đổi'),
      onclick: () => guard(async () => {
        if (!slot.hidden) { slot.hidden = true; return; }
        if (!slot.children.length) {
          row.disabled = true;
          let d;
          try { if (!f.binary) d = await api(`${base}/diff?path=${encodeURIComponent(f.path)}`); }
          finally { row.disabled = false; }
          const tools = h('div', { class: 'cp-tools' });
          const content = h('div');
          if (d?.text.trim()) {
            let split = false;
            const toggle = h('button', { class: 'btn small', type: 'button', onclick: () => {
              split = !split;
              toggle.textContent = split ? tr('Từng dòng') : tr('Song song');
              content.replaceChildren(diffEl(d.text, split));
            } }, tr('Song song'));
            tools.append(toggle);
            content.append(diffEl(d.text));
          } else content.append(f.large ? tr('Tệp quá lớn: ACVX chỉ ghi nhận tệp đã đổi, không lưu nội dung nên không xem hay hoàn tác được.') : f.binary ? tr('Tệp nhị phân: không hiện diff.') : tr('Không có khác biệt về nội dung.'));
          if (f.status !== 'D') tools.append(h('button', { class: 'btn small', type: 'button',
            onclick: () => guard(() => api(base + '/vscode', { method: 'POST', body: { path: f.path } })) }, 'VS Code'));
          if (!cp.live && !cp.undone && !cp.concurrent && !reverted && !f.large) tools.append(h('button', {
            class: 'btn small', type: 'button', onclick: () => guard(async () => {
              if (!await askYes(tr('Hoàn tác') + ' ' + f.path + '?\n' + undoBtn.title)) return;
              const r = await api(base + '/undo-file', { method: 'POST', body: { path: f.path } });
              if (r.conflicts.length) return toast(tr('Giữ nguyên tệp đã sửa tiếp'), true);
              if (r.held.length) return toast(stillHeld(r.held.length), true);
              if (S.chat?.id === chatId) app.refreshChanges(r.chat);
            }) }, tr('Hoàn tác') + ' · ' + baseName(f.path)));
          slot.append(tools, content);
        }
        slot.hidden = false;
      }),
    }, h('span', { class: `cp-badge ${cls}` }, label), h('span', { class: 'cp-path mono' }, f.path),
    f.binary ? h('span', { class: 'hint' }, f.large ? tr('tệp quá lớn') : tr('nhị phân')) : h('span', { class: 'cp-stat' }, h('b', { class: 'add' }, `+${f.add}`), ' ', h('b', { class: 'del' }, `−${f.del}`)));
    return h('li', { class: reverted ? 'reverted' : '' }, row, slot);
  }));
  if (cp.files > files.length) list.append(h('li', {}, h('button', { type: 'button', class: 'btn small',
    onclick: () => guard(async () => {
      const full = await api(`chats/${encodeURIComponent(chatId)}/checkpoints/${cp.id}/diff`);
      const expanded = checkpointCard({ ...cp, list: full.files }, chatId);
      expanded.open = true;
      card.replaceWith(expanded);
    }) }, tf`… và ${cp.files - files.length} tệp khác`)));
  // Closed by default; one you opened stays open when the chat is redrawn.
  const openKey = `${chatId}:${cp.live ? 'live' : cp.id}`;
  const checked = checksPart(cp, chatId);
  const card = h('details', { open: S.cpOpen.has(openKey), class: `cp-card${cp.undone ? ' undone' : ''}`,
    ontoggle: (e) => { if (e.target.dataset.temp) return; if (e.target.open) S.cpOpen.add(openKey); else S.cpOpen.delete(openKey); } },
    h('summary', {}, icon('chevronRight', { size: 12 }), icon('file', { size: 14 }), head, stat, state, checked.chip, h('span', { class: 'cp-spacer' }), undoBtn),
    cp.concurrent ? h('p', { class: 'hint' }, tr('Nhiều chat cùng sửa thư mục. Đã khóa hoàn tác.')) : null,
    cp.shared ? h('p', { class: 'cp-shared' }, tf`Chat khác cũng sửa trong lúc lượt này chạy, nên xem lại: ${cp.shared.map((s) => `${s.path} (${s.chats.join(', ')})`).join(', ')}`) : null,
    cp.cut ? h('p', { class: 'hint' }, tr(CUT)) : null, checked.body, reviewButton(cp, chatId), list);
  card.mark = (undone) => { card.classList.add('undone'); undoBtn.disabled = true; state.textContent = undone; };
  return card;
}

/**
 * Undo what several turns changed, the newest first: each puts back the files that are still as its turn left them.
 * For "Thử lại" / "Sửa" that takes the files back along with the chat (app.js, sendAgain). false: a file is still open
 * in another program, so not everything is back and the rest was not tried.
 */
export async function undoTurns(cps, chatId) {
  let kept = 0;
  for (const cp of [...cps].sort((a, b) => b.at - a.at)) {
    const r = await api(`chats/${encodeURIComponent(chatId)}/checkpoints/${cp.id}/undo`, { method: 'POST' });
    if (S.chat?.id === chatId) app.refreshChanges(r.chat);
    if (r.held.length) { toast(stillHeld(r.held.length), true); return false; }
    kept += r.conflicts.length + r.large.length;
  }
  if (kept) toast(tf`Giữ nguyên ${kept} tệp đã bị sửa tiếp hoặc quá lớn.`, true);
  return true;
}

async function undoCheckpoint(cp, chatId, card) {
  const later = (S.chat?.checkpoints ?? []).filter((x) => x.at > cp.at && !x.undone).length;
  const ok = await askYes(tf`Hoàn tác ${cp.files} tệp mà lượt này đã đổi?\n\nTệp mới tạo sẽ bị xoá, tệp đã sửa/xoá được đưa về như trước lượt. Tệp nào đã bị sửa tiếp sau đó (bởi bạn hoặc lượt sau) sẽ được giữ nguyên.${later ? tf`\n\nLưu ý: sau lượt này còn ${later} lượt khác cũng đổi tệp.` : ''}\n\nacm chụp lại thư mục trước khi hoàn tác.` + (cp.cut ? `\n\n${tr(CUT)}` : ''));
  if (!ok) return;
  const r = await api(`chats/${encodeURIComponent(chatId)}/checkpoints/${cp.id}/undo`, { method: 'POST' });
  if (S.chat?.id === chatId) app.refreshChanges(r.chat);
  if (r.held.length) return toast(stillHeld(r.held.length), true);
  const n = r.restored.length + r.removed.length;
  card.mark(tf`đã hoàn tác${r.conflicts.length ? tf`, giữ ${r.conflicts.length} tệp đã sửa tiếp` : ''}` + keptLarge(r.large.length));
  const text = r.conflicts.length ? tf`Đã hoàn tác ${n} tệp; giữ nguyên ${r.conflicts.length} tệp đã bị sửa tiếp: ${r.conflicts.slice(0, 3).join(', ')}${r.conflicts.length > 3 ? '…' : ''}` : tf`Đã hoàn tác ${n} tệp`;
  toast(r.large.length ? `${text}. ${tf`${r.large.length} tệp quá lớn được giữ nguyên.`}` : text, Boolean(r.conflicts.length || r.large.length));
  app.viewer?.refresh();
}
