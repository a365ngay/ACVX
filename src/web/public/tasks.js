/* What agents do, in few words: the one-line summary of a run of steps, and the "agent tasks" list of
 * the chat's side panel. Every CLI reports its steps the same way (src/tool-events.mjs), so this works
 * for all of them; background work that outlives its step is told only by Claude (type 'background'). */

import { icon } from './icons.js';
import { tr, tf } from './i18n.js';

/** command, agent, read, edit, search, web or tool, whatever the CLI calls its tool. */
export function stepKind(name = '') {
  const n = String(name).toLowerCase();
  if (n.startsWith('mcp__') || n.includes('.')) return 'tool';
  if (/^(task|agent|subagent)$|_agent$/.test(n)) return 'agent';
  if (/web|fetch|browser/.test(n)) return 'web';
  if (/^(bash|powershell|exec|run|terminal)$|shell|command/.test(n)) return 'command';
  if (/^(ls|glob|grep)$|search|find|list_dir/.test(n)) return 'search';
  if (/edit|write|patch|replace|create_file/.test(n) && !/todo/.test(n)) return 'edit';
  if (/read|^view|open_file/.test(n)) return 'read';
  return 'tool';
}

const WORDS = {
  command: (n) => (n === 1 ? tr('chạy một lệnh') : tf`chạy ${n} lệnh`),
  read: (n) => (n === 1 ? tr('đọc một tệp') : tf`đọc ${n} tệp`),
  edit: (n) => (n === 1 ? tr('sửa một tệp') : tf`sửa ${n} tệp`),
  search: (n) => (n === 1 ? tr('tìm một lần') : tf`tìm ${n} lần`),
  web: (n) => (n === 1 ? tr('xem web một lần') : tf`xem web ${n} lần`),
  agent: (n) => (n === 1 ? tr('giao một agent') : tf`giao ${n} agent`),
  tool: (n) => (n === 1 ? tr('dùng một công cụ') : tf`dùng ${n} công cụ`),
};

/** "Chạy 4 lệnh, đọc 2 tệp": kinds in the order they first came. The same file twice is one file.
 * A step you refused did not happen: it is told apart. */
export function stepsSummary(steps) {
  const kinds = new Map();
  const refused = steps.filter((s) => s.status === 'refused').length;
  steps.forEach((s, i) => {
    if (s.status === 'refused') return;
    const kind = stepKind(s.name);
    const set = kinds.get(kind) ?? kinds.set(kind, new Set()).get(kind);
    const files = s.detail && (kind === 'edit' || kind === 'read') ? String(s.detail).split(', ') : [i];
    for (const f of files) set.add(f);
  });
  const text = [...kinds].map(([kind, set]) => WORDS[kind](set.size)).concat(refused ? (refused === 1 ? tr('một bước bị từ chối') : tf`${refused} bước bị từ chối`) : []).join(', ');
  return text ? text[0].toLocaleUpperCase() + text.slice(1) : tr('Suy nghĩ');
}

/** "1 lỗi", for a count next to a summary. */
export const errorsText = (n) => (n === 1 ? tr('1 lỗi') : tf`${n} lỗi`);

/* ---------- tasks: the commands and subagents of a chat, running and over ---------- */

const isTask = (name) => ['command', 'agent'].includes(stepKind(name));
const failed = (status) => status === 'error';

export function chatTasks() {
  const turns = new Map(); // chat id -> { run: Map(key -> task), over: [task] } of the turn that runs now
  return {
    /** An event of a running turn (of one team member, when it has `task`). */
    track(chatId, ev) {
      if (!['tool', 'tool-stop', 'tool-end', 'background'].includes(ev.type)) return;
      const turn = turns.get(chatId) ?? turns.set(chatId, { run: new Map(), over: [] }).get(chatId);
      const who = `${ev.task ?? ''}/`;
      const at = ev.at ?? Date.now();
      if (ev.type === 'tool') {
        if (ev.id && isTask(ev.name)) turn.run.set(who + ev.id, { kind: stepKind(ev.name), label: ev.detail || ev.name, at });
      } else if (ev.type === 'tool-stop') {
        const t = turn.run.get(who + ev.id);
        if (t) t.stop = ev.stop;
      } else if (ev.type === 'tool-end') {
        const t = turn.run.get(who + ev.id);
        if (!t) return;
        turn.run.delete(who + ev.id);
        turn.over.push({ ...t, status: ev.status });
      } else if (Array.isArray(ev.tasks)) {
        // the whole list each time. One that is gone is over; the step that started it was counted already
        const now = new Map(ev.tasks.map((t) => [`${who}bg/${t.id || t.label}`, t]));
        for (const key of turn.run.keys()) if (key.startsWith(`${who}bg/`) && !now.has(key)) turn.run.delete(key);
        for (const [key, t] of now) if (!turn.run.has(key)) turn.run.set(key, { kind: t.kind, label: t.label || t.id, at, background: true, stop: t.stop });
      }
    },
    /** The turn is over: nothing of it runs; its steps are in the saved conversation. */
    end(chatId) { turns.delete(chatId); },
    /** { running, over }: oldest first, the saved turns' tasks included. */
    of(chatId, transcript = []) {
      const turn = turns.get(chatId);
      const saved = transcript.flatMap((e) => (Array.isArray(e.flow) ? e.flow : []))
        .filter((f) => f.k === 'tool' && isTask(f.name))
        .map((f) => ({ kind: stepKind(f.name), label: f.detail || f.name, status: f.status }));
      return { running: [...(turn?.run.values() ?? [])], over: [...saved, ...(turn?.over ?? [])] };
    },
  };
}

/** Short like a clock in a list: 45s, 6m, 1h 5m. */
const age = (at) => {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h ${Math.floor(s / 60) % 60}m`;
};

const SHOW_OVER = 12;
const ICONS = { command: 'terminal', agent: 'bot' };

/** Stops one task. `stopIt(id)` resolves to whether it did; the row goes when the agent says the task is over. */
export function stopButton(h, task, stopIt) {
  const label = tr('Dừng tác vụ này');
  return h('button', { type: 'button', class: 'task-stop', title: label, 'aria-label': `${label}: ${task.label}`,
    onclick: async (e) => {
      const b = e.currentTarget;
      e.stopPropagation();
      b.disabled = true;
      if (!await stopIt(task.stop)) b.disabled = false;
    } }, icon('stop', { size: 14 }));
}

/** Draws the list into `box`; only the times change while the tasks stay the same. */
export function drawTasks(h, box, { running, over }, stopIt) {
  box.hidden = !running.length && !over.length;
  const sig = JSON.stringify([running.map((t) => [t.label, t.at, t.stop]), over.length]);
  if (box.hidden) { box.replaceChildren(); box.sig = null; return; }
  if (box.sig !== sig) {
    box.sig = sig;
    const open = box.querySelector('details')?.open ?? false;
    const focused = box.contains(document.activeElement);
    const bad = over.filter((t) => failed(t.status)).length;
    const row = (t, end) => h('div', { class: 'task-row', title: t.label }, icon(ICONS[t.kind] ?? 'wrench', { size: 14 }), h('span', { class: 'task-label' }, t.label), end);
    const sec = h('section', { class: 'env-sec' }, h('h3', {}, tr('Tác vụ của agent')),
      running.map((t) => row(t, [t.background ? h('span', { class: 'task-tag' }, tr('chạy ngầm')) : null, h('span', { class: 'task-time' }), t.stop ? stopButton(h, t, stopIt) : null])),
      over.length ? h('details', { class: 'env-fold', open },
        h('summary', {}, icon('chevronRight', { size: 14 }), h('span', { class: 'task-label' }, tf`${over.length} đã xong`), bad ? h('span', { class: 'task-bad' }, errorsText(bad)) : null),
        over.slice(-SHOW_OVER).reverse().map((t) => row(t, failed(t.status) ? h('span', { class: 'task-bad' }, tr('lỗi')) : t.status === 'stopped' ? h('span', { class: 'task-tag' }, tr('đã dừng')) : null))) : null);
    box.replaceChildren(sec);
    if (focused) box.querySelector('summary')?.focus();
  }
  box.querySelectorAll('.task-time').forEach((el, i) => { el.textContent = age(running[i].at); });
}
