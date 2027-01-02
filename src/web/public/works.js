/* The board: what the agent teams of each project do, task by task, and what ACVX takes of this computer. */
import { $, ago, api, guard, h } from './ui.js';
import { tf, tr } from './i18n.js';
import { OUTCOMES } from './held.js';
import { serverText } from './server-text.js';
import { STATES } from './verdict.js';

const TASK = { waiting: 'chờ', running: 'đang chạy', done: 'xong', failed: 'lỗi', blocked: 'bị chặn', uncertain: 'chưa rõ tới đâu' };
const opened = new Map(); // chat -> did you open or close it
const gb = (n) => (n / 2 ** 30).toFixed(1);

/** One run: who does what, what waits for what and why. */
export function workRow(w, link) {
  const n = (s) => w.tasks.filter((t) => t.state === s).length;
  const word = w.live ? tr('đang chạy') : w.stopped ? tr('dừng giữa chừng') : tr(OUTCOMES[w.outcome] ?? OUTCOMES.failed);
  const box = h('details', { class: 'work', open: opened.get(w.chat) ?? w.live, ontoggle: (e) => opened.set(w.chat, e.target.open) },
    h('summary', { 'data-focus-key': `work:${w.chat}` }, tf`${n('done')}/${w.tasks.length} task xong`, n('blocked') ? ` · ${n('blocked')} ${tr('bị chặn')}` : '', n('uncertain') ? ` · ${n('uncertain')} ${tr('chưa rõ tới đâu')}` : ''),
    h('ul', { class: 'work-tasks' }, w.tasks.map((t) => h('li', {},
      h('div', { class: 'work-task' }, h('span', { class: 'work-name' }, `${t.id} · ${t.title}`), h('span', { class: `work-state ${t.state}` }, tr(TASK[t.state]))),
      h('p', { class: 'hint' }, [t.profile, t.waits ? tf`chờ ${t.waits.join(', ')}` : '', t.files.length ? t.files.slice(0, 4).join(', ') + (t.files.length > 4 ? ` +${t.files.length - 4}` : '') : ''].filter(Boolean).join(' · ')),
      t.error && t.state !== 'done' ? h('p', { class: 'work-error' }, serverText(t.error)) : null))),
    w.gate?.command ? h('p', { class: 'hint' }, h('span', { class: 'mono' }, w.gate.command), ` · ${tr(STATES[w.gate.state])}`) : null,
    w.error ? h('p', { class: 'work-error' }, serverText(w.error)) : null);
  return h('li', { class: 'board-item' }, h('div', { class: 'board-line' }, link, h('span', { class: `board-end ${w.outcome === 'passed' ? 'ok' : w.outcome === 'failed' ? 'bad' : ''}` }, word), h('span', { class: 'board-when' }, ago(w.at))), box);
}

/** One quiet line, and the choice to be sparing. */
export async function drawResources(mode = null) {
  const r = await (mode ? guard(() => api('resources', { method: 'PATCH', body: { mode } })) : api('resources').catch(() => null));
  if (!r) return;
  const box = $('#board-resources');
  if (box.contains(document.activeElement) && !mode) { box.firstChild.textContent = facts(r); return; }
  const pick = h('select', { 'aria-label': tr('Mức dùng máy'), title: tr('Tiết kiệm: các task của nhóm chạy lần lượt và ACVX không đọc trước thư mục. Hợp với máy ít RAM.'), onchange: (e) => drawResources(e.target.value) },
    [['balanced', tr('Cân bằng')], ['eco', tr('Tiết kiệm')]].map(([id, label]) => h('option', { value: id, selected: r.mode === id }, label)));
  box.replaceChildren(h('span', {}, facts(r)), pick);
  if (mode) pick.focus({ preventScroll: true });
}
const facts = (r) => [tf`ACVX dùng ${Math.round(r.own / 2 ** 20)} MB (chưa tính agent)`, tf`RAM còn ${gb(r.free)}/${gb(r.total)} GB`, r.cpu === null ? '' : `CPU ${r.cpu}%`, tf`${r.turns} lượt đang chạy`].filter(Boolean).join(' · ');
