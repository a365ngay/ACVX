/*
 * Small marks and names that many parts of the page show: whose turn it was, what runs, how long it took.
 */
import { S, h, toast } from './ui.js';
import { tf, tr } from './i18n.js';
import { icon } from './icons.js';

export const appName = (prov) => ({ codex: 'Codex', gemini: 'Gemini', agy: 'Antigravity', zcli: 'ZCode', zcode: 'ZCode', antigravity: 'Antigravity', vscode: 'VS Code', cursor: 'Cursor' }[prov] ?? 'Claude');
/** Dot classes of an account or message: its platform, plus its API service (glm, deepseek…) when it has one. */
export const dotOf = (x) => `dot ${x?.provider ?? ''}${x?.kind && x.kind !== x.provider ? ` ${x.kind}` : ''}`;
/** The run state of a chat in the lists: running in acm, or its linked session running outside acm. */
export function runMark(c) {
  if (c.running) return h('i', { class: 'pulse', title: tr('Đang chạy trong ACVX') });
  if (c.external) return h('i', { class: 'pulse ext', title: tf`Đang chạy ngoài ACVX, trong ${appName(c.external.provider)}` });
  return null;
}
export const runText = (c) => (c.running ? tr('đang chạy') : c.external ? tf`đang chạy trong ${appName(c.external.provider)}` : null);

export const providerOf = (name) => S.ov?.profiles.find((p) => p.name === name)?.provider ?? null;

export const folderKey = (p) => {
  if (!p) return '';
  let s = String(p).trim().replace(/^\\\\\?\\/, '');
  if (/^[a-z]:/i.test(s) || s.startsWith('\\\\')) return s.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase().replace(/\\\.claude\\worktrees\\[^\\]+(\\.*)?$/, '');
  return s.replace(/\/+$/, '').replace(/\/\.claude\/worktrees\/[^/]+(\/.*)?$/, '');
};

/** The name of a row in a list: cut with "…" where there is no room, so the button after it stays in sight. */
export const itemName = (text) => h('span', { class: 'item-name' }, text);

/** The small button at the end of a row. `not`: why it cannot be used now; it is dim then, and says so when pressed. */
export function itemAction(label, name, fn, not = null) {
  return h('button', {
    class: 'btn ghost icon item-act', type: 'button', title: not ?? label, 'aria-label': not ? `${label}. ${not}` : label, 'aria-disabled': not ? 'true' : null,
    onclick: (e) => { e.stopPropagation(); if (not) toast(not); else fn(); },
    onkeydown: (e) => e.stopPropagation(),
  }, icon(name, { size: 14 }));
}

/** Delete a chat from its row; one that runs has to be stopped first. */
export const deleteAction = (c, fn) => itemAction(tr('Xoá chat'), 'trash', fn, c.running ? tr('Chat đang chạy: dừng trước rồi mới xoá được') : null);

/* Copy buttons on a rendered message body (whole message, and each code block). */
export function copyButton(getText, label = tr('Sao chép')) {
  const b = h('button', { class: 'btn ghost icon copy', type: 'button', title: label, 'aria-label': label });
  b.append(icon('copy', { size: 14 }));
  b.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(getText());
      b.replaceChildren(icon('check', { size: 14 }));
      setTimeout(() => b.replaceChildren(icon('copy', { size: 14 })), 1400);
    } catch { toast(tr('Không sao chép được'), true); }
  });
  return b;
}

/** A chat made with Rẽ nhánh / Thử lại / Sửa: it can have the same name as the one it came from. */
export const branchMark = (c) => (c.branch ? h('span', { class: 'branch-mark', title: tr('Nhánh rẽ từ một chat khác'), 'aria-label': tr('Nhánh rẽ từ một chat khác') }, icon('branch', { size: 12 })) : null);

export function fmtDuration(ms) {
  const s = Math.round(ms / 1000);
  return s < 60 ? tf`${s} giây` : tf`${Math.floor(s / 60)} phút ${s % 60} giây`;
}
