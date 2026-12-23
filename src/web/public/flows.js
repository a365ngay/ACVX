/*
 * Workflows on the page: the card over the message box that says where a run is and what you can do,
 * the dialog that starts one, and the page in Settings where they are written.
 * What a step may do is always spelled out: before you start, while it runs, and where you write it.
 */
import { S, $, h, api, askYes, guard, toast } from './ui.js';
import { locale, tr, tf } from './i18n.js';
import { serverText } from './server-text.js';
import { icon } from './icons.js';
import { WHYS } from './verdict.js';

const LOOK_MS = 1500; // the project's check has no stream to follow
const enc = encodeURIComponent;

/** What is enough for a check step, in words. One written before there was a choice says nothing: you are asked. */
const ACCEPTS = { full: 'Chỉ khi đạt đầy đủ', partial: 'Cả khi chỉ đạt một phần' };

/** `perms()`: the permission modes; `follow(chatId)`: loads the chat again and follows its turn; `changes()`: opens what the chat changed. */
export function initFlows({ box, perms, follow, openSettings, editCheck, changes }) {
  let timer = null;
  let open = false; // the list of steps
  const permOf = (id) => perms().find((p) => p.id === id);
  const permChip = (id) => { const p = permOf(id); return p ? h('span', { class: `flow-perm${id === 'full' ? ' full' : ''}`, title: p.desc }, icon(p.icon, { size: 12 }), p.label) : null; };
  const whatOf = (s) => (s.kind === 'check' ? h('span', { class: 'flow-perm' }, icon('check', { size: 12 }), tr('Lệnh kiểm tra của dự án'), s.accept === 'partial' ? ` · ${tr('chấp nhận đạt một phần')}` : '') : permChip(s.permission));

  async function act(body) {
    const id = S.chat.id;
    const r = await api(`chats/${enc(id)}/flow`, { method: 'POST', body });
    if (S.chat?.id !== id) return;
    S.chat.flow = r.flow;
    render();
    if (r.running) await follow(id);
  }

  function why(run) {
    const s = run.steps[run.at];
    const perm = s.kind === 'agent' ? permOf(s.permission)?.label ?? '' : '';
    const text = {
      pause: () => tr('Đang chờ bạn trước bước này.'),
      question: () => tf`Agent hỏi bạn. Trả lời ở ô nhắn: bước này chạy tiếp với quyền ${perm}.`,
      failed: () => tr('Bước này chưa đạt.'),
      stopped: () => tr('Bạn đã dừng bước này.'),
      closed: () => tr('ACVX đã đóng khi bước này đang chạy.'),
      check: () => tr('Lệnh kiểm tra chưa đạt. Nhắn agent sửa tiếp rồi bấm Kiểm tra lại.'),
      nocheck: () => tr('Dự án này chưa có lệnh kiểm tra.'),
      partial: () => tf`Kiểm tra mới đạt một phần: ${tr(run.note ?? '')}. Bước này chỉ cho đi tiếp khi đạt đầy đủ.`,
      policy: () => tf`Kiểm tra mới đạt một phần: ${tr(run.note ?? '')}. Quy trình này chưa nói có được đi tiếp hay không, nên bạn quyết định trước khi bước sau thay đổi tệp.`,
      stale: () => tr('Tệp đã đổi sau khi kiểm tra nên kết quả cũ không còn giá trị. Bước sau chưa chạy.'),
    }[run.why]?.() ?? '';
    if (run.why === 'partial' || run.why === 'policy') return text;
    return run.note ? `${text} ${serverText(run.note)}` : text;
  }

  function buttons(run) {
    const b = (label, body, cls = '') => h('button', { type: 'button', class: `btn small ${cls}`.trim(), 'data-focus-key': `flow-${body.do}`, onclick: (e) => { e.currentTarget.disabled = true; guard(() => act(body)).finally(() => { e.target.disabled = false; }); } }, label);
    if (run.state === 'done' || run.state === 'ended') return [b(tr('Đóng'), { do: 'close' }, 'ghost')];
    const end = h('button', { type: 'button', class: 'btn small ghost', 'data-focus-key': 'flow-end', onclick: () => guard(async () => { if (await askYes(tr('Kết thúc quy trình? Các bước sau không chạy nữa. Bước đang chạy, nếu có, vẫn chạy cho xong.'))) await act({ do: 'end' }); }) }, tr('Kết thúc'));
    if (run.state === 'running') return [end];
    const held = ['partial', 'policy', 'stale'].includes(run.why); // less than a full pass: yours to let through
    const again = run.steps[run.at].kind === 'check' ? tr('Kiểm tra lại') : tr('Chạy tiếp bước này');
    return [
      run.why === 'nocheck' ? h('button', { type: 'button', class: 'btn small primary', onclick: () => editCheck(S.chat.cwd) }, tr('Đặt lệnh kiểm tra')) : null,
      run.why === 'question' ? null : b(run.why === 'pause' ? tr('Chạy bước này') : again, { do: 'go' }, run.why === 'nocheck' ? '' : 'primary'),
      ['check', 'partial', 'policy', 'stale'].includes(run.why) ? h('button', { type: 'button', class: 'btn small', 'data-focus-key': 'flow-diff', onclick: () => changes() }, tr('Xem thay đổi')) : null,
      held ? b(tr('Vẫn đi tiếp'), { do: 'accept' }) : b(tr('Bỏ qua bước này'), { do: 'skip' }), end,
    ].filter(Boolean);
  }

  function render() {
    clearTimeout(timer);
    const run = S.chat?.flow;
    box.hidden = !run;
    if (!run) { box.replaceChildren(); return; }
    const over = run.at >= run.steps.length;
    const s = run.steps[Math.min(run.at, run.steps.length - 1)];
    const skipped = run.results.filter((r) => r?.state === 'skipped').length;
    const state = run.state === 'done' ? (skipped ? tf`Đã xong, bỏ qua ${skipped} bước` : tr('Đã xong')) : run.state === 'ended' ? tf`Đã kết thúc ở bước ${run.at + 1}/${run.steps.length}` : tf`Bước ${run.at + 1}/${run.steps.length} · ${s.title}`;
    const mark = (i) => (run.results[i] ? ({ ok: '✓', nothing: '–', skipped: '–' }[run.results[i].state]) : i === run.at && run.state !== 'ended' ? '●' : '○');
    /** What a check went on with, when that was less than a full pass. */
    const trace = (r) => (r?.part ? `${tr(WHYS[r.part] ?? '')} · ${r.by === 'you' ? tr('bạn cho đi tiếp') : tr('quy trình cho phép')}` : '');
    const word = (i) => trace(run.results[i]) || ({ ok: tr('xong'), nothing: tr('không có gì để kiểm tra'), skipped: tr('bỏ qua') }[run.results[i]?.state] ?? '');
    const active = document.activeElement?.dataset?.focusKey;
    const had = box.contains(document.activeElement);
    box.className = `flow-card ${run.state}`;
    box.replaceChildren(
      h('div', { class: 'flow-line' },
        run.state === 'running' ? h('i', { class: 'pulse', 'aria-hidden': 'true' }) : icon('retry', { size: 14 }),
        h('button', { type: 'button', class: 'flow-name', 'data-focus-key': 'flow-name', 'aria-expanded': String(open), title: tr('Xem các bước'), onclick: () => { open = !open; render(); } }, h('b', {}, run.name), h('span', {}, state)),
        over || run.state === 'ended' ? null : whatOf(s),
        h('span', { class: 'flow-actions' }, ...buttons(run))),
      run.state === 'paused' ? h('p', { class: 'flow-why' }, why(run)) : '',
      open ? h('ol', { class: 'flow-steps' }, ...run.steps.map((x, i) => h('li', { class: i === run.at && !over ? 'on' : '' }, h('span', { class: 'flow-mark', 'aria-hidden': 'true' }, mark(i)), h('span', {}, x.title), whatOf(x), word(i) ? h('span', { class: 'hint' }, word(i)) : null))) : '');
    if (had && active) box.querySelector(`[data-focus-key="${CSS.escape(active)}"]`)?.focus({ preventScroll: true });
    // the project's check runs without a turn: look now and then until it is over
    if (run.state === 'running' && !S.chat.running && !S.streaming) timer = setTimeout(look, LOOK_MS);
  }

  async function look() {
    const id = S.chat?.id;
    if (!id || !S.chat.flow) return;
    const r = await api(`chats/${enc(id)}/flow`).catch(() => null);
    if (!r || S.chat?.id !== id || S.streaming) return;
    const moved = r.flow?.at !== S.chat.flow.at || r.flow?.state !== S.chat.flow.state;
    S.chat.flow = r.flow;
    if (moved || r.running) await guard(() => follow(id)); else render();
  }

  /** Choose one, see what each step may do, say what it is about, start. */
  async function startDialog() {
    const chat = S.chat;
    if (!chat) return;
    if (chat.flow && ['running', 'paused'].includes(chat.flow.state)) { toast(tr('Chat này đang có một quy trình chưa xong'), true); return; }
    const { workflows } = await api(`workflows?lang=${locale()}`);
    let picked = workflows.find((w) => w.id === localStorage.getItem('acm.flow')) ?? workflows[0];
    const input = h('textarea', { rows: 4, id: 'flow-input' });
    input.value = $('#input').value.replace(/^\/\S*\s*/, '');
    const inputRow = h('label', { class: 'field', for: 'flow-input' }, tr('Yêu cầu của bạn'), input);
    const steps = h('div', {});
    const error = h('p', { class: 'form-error', role: 'alert' });
    const show = () => {
      inputRow.hidden = !picked.input;
      steps.replaceChildren(h('ol', { class: 'flow-steps' }, ...picked.steps.map((s, i) => h('li', {}, h('span', { class: 'flow-mark' }, `${i + 1}`), h('span', {}, s.title), whatOf(s), s.pause ? h('span', { class: 'hint' }, tr('chờ bạn bấm rồi mới chạy')) : null))),
        picked.steps.some((s) => s.permission === 'full') ? h('p', { class: 'flow-warn' }, tr('Có bước toàn quyền: agent sửa tệp và chạy lệnh mà không hỏi bạn.')) : '');
    };
    const select = h('select', { id: 'flow-pick', onchange: (e) => { picked = workflows.find((w) => w.id === e.target.value); show(); } }, ...workflows.map((w) => h('option', { value: w.id, selected: w === picked }, w.name)));
    const go = h('button', { type: 'submit', class: 'btn primary' }, tr('Bắt đầu'));
    const dlg = h('dialog', { class: 'small-dialog flow-dialog', 'aria-labelledby': 'flow-h' },
      h('form', { onsubmit: async (e) => {
        e.preventDefault();
        go.disabled = true; error.textContent = '';
        try {
          await act({ start: picked.id, input: picked.input ? input.value : '', lang: locale() });
          localStorage.setItem('acm.flow', picked.id);
          if (picked.input) { $('#input').value = ''; $('#input').dispatchEvent(new Event('input')); }
          dlg.close();
        } catch (x) { error.textContent = x.message; go.disabled = false; }
      } },
      h('div', { class: 'dialog-head' }, h('h2', { id: 'flow-h' }, tr('Chạy quy trình')), h('button', { class: 'btn ghost', type: 'button', 'aria-label': tr('Đóng'), onclick: () => dlg.close() }, '×')),
      h('div', { class: 'dialog-body flow-form' },
        h('label', { class: 'field', for: 'flow-pick' }, tr('Quy trình'), select), steps, inputRow,
        h('p', { class: 'hint' }, tr('Mỗi bước là một lượt của chat này, chạy với đúng quyền ghi ở trên, dù chat đang đặt quyền nào. Quy trình dừng lại khi có bước chưa đạt, khi agent hỏi, hoặc khi bạn bấm Dừng.')), error,
        h('div', { class: 'dlg-foot' }, h('button', { type: 'button', class: 'btn ghost', onclick: () => { dlg.close(); openSettings('flows'); } }, tr('Soạn quy trình')), go))));
    dlg.addEventListener('close', () => dlg.remove(), { once: true });
    show();
    document.body.append(dlg);
    dlg.showModal();
    (picked.input ? input : go).focus();
  }

  /** Settings: the ready-made ones and yours. */
  async function settings(panel) {
    const load = async (method = 'GET', id = '', body = undefined) => (await api(`workflows${id ? `/${enc(id)}` : ''}?lang=${locale()}`, { method, ...(body ? { body } : {}) })).workflows;
    const list = (workflows) => {
      const copy = (w) => edit({ name: tf`${w.name} (bản của tôi)`, steps: structuredClone(w.steps) }, workflows);
      panel.replaceChildren(
        h('p', { class: 'hint' }, tr('Quy trình là các bước làm đi làm lại, mỗi bước có quyền riêng. Chạy trong chat: gõ / rồi chọn flow, hoặc bấm "Chạy quy trình" ở cột Chat này.')),
        h('ul', { class: 'flow-list' }, ...workflows.map((w) => h('li', {},
          h('div', { class: 'flow-line' }, h('b', {}, w.name), h('span', { class: 'hint' }, w.builtin ? tr('mẫu có sẵn') : ''), h('span', { class: 'flow-actions' },
            ...(w.builtin ? [h('button', { type: 'button', class: 'btn small', onclick: () => copy(w) }, tr('Tạo bản sao để sửa'))]
              : [h('button', { type: 'button', class: 'btn small', onclick: () => edit(w, workflows) }, tr('Sửa')), h('button', { type: 'button', class: 'btn small ghost', onclick: () => guard(async () => { if (await askYes(tf`Xoá quy trình ${w.name}? Lượt đang chạy theo nó không bị ảnh hưởng.`)) list(await load('DELETE', w.id)); }) }, tr('Xoá'))]))),
          h('ol', { class: 'flow-steps' }, ...w.steps.map((s, i) => h('li', {}, h('span', { class: 'flow-mark' }, `${i + 1}`), h('span', {}, s.title), whatOf(s), s.pause ? h('span', { class: 'hint' }, tr('chờ bạn bấm rồi mới chạy')) : null)))))),
        h('button', { type: 'button', class: 'btn small', onclick: () => edit({ name: '', steps: [{ kind: 'agent', title: '', prompt: '', permission: '' }] }, workflows) }, tr('+ Quy trình mới')));
    };

    function edit(w, workflows) {
      const steps = w.steps.map((s) => ({ ...s }));
      const name = h('input', { type: 'text', value: w.name, maxlength: 80 });
      const error = h('p', { class: 'form-error', role: 'alert' });
      const rows = h('div', { class: 'flow-edit' });
      const draw = (focus = null) => {
        rows.replaceChildren(...steps.map((s, i) => {
          const n = i + 1;
          const move = (by, label, glyph) => h('button', { type: 'button', class: 'btn ghost icon', disabled: !steps[i + by], title: label, 'aria-label': `${label}: ${tf`bước ${n}`}`, 'data-focus-key': `step-${i}-${by}`, onclick: () => { [steps[i], steps[i + by]] = [steps[i + by], steps[i]]; draw(`step-${i + by}-${by}`); } }, icon(glyph, { size: 14 }));
          return h('fieldset', { class: 'flow-step' }, h('legend', {}, tf`Bước ${n}`),
            h('div', { class: 'flow-row' },
              h('label', { class: 'field' }, tr('Tên bước'), h('input', { type: 'text', value: s.title ?? '', maxlength: 80, 'data-focus-key': `step-${i}-title`, oninput: (e) => { s.title = e.target.value; } })),
              h('label', { class: 'field' }, tr('Ai làm'), h('select', { onchange: (e) => { s.kind = e.target.value; draw(); } }, h('option', { value: 'agent', selected: s.kind !== 'check' }, 'Agent'), h('option', { value: 'check', selected: s.kind === 'check' }, tr('Lệnh kiểm tra của dự án')))),
              s.kind === 'check' ? null : h('label', { class: 'field' }, tr('Quyền của bước này'), h('select', { required: true, onchange: (e) => { s.permission = e.target.value; draw(); } },
                h('option', { value: '', disabled: true, selected: !s.permission }, tr('Chọn quyền…')), ...perms().map((p) => h('option', { value: p.id, selected: s.permission === p.id }, p.label)))),
              h('span', { class: 'flow-tools' }, move(-1, tr('Lên'), 'arrowUp'), move(1, tr('Xuống'), 'arrowDown'),
                h('button', { type: 'button', class: 'btn ghost icon', disabled: steps.length === 1, title: tr('Bỏ bước này'), 'aria-label': tf`Bỏ bước ${n}`, onclick: () => { steps.splice(i, 1); draw(`step-${Math.max(0, i - 1)}-title`); } }, icon('x', { size: 14 })))),
            s.kind === 'check' ? null : h('label', { class: 'field' }, tr('Việc cần làm'), h('textarea', { rows: 4, placeholder: tr('{{input}} là chỗ chèn yêu cầu bạn nhập khi bắt đầu'), oninput: (e) => { s.prompt = e.target.value; } }, s.prompt ?? '')),
            s.kind === 'check' ? h('label', { class: 'field' }, tr('Được đi tiếp khi nào'), h('select', { onchange: (e) => { s.accept = e.target.value; } },
              ...Object.entries(ACCEPTS).map(([id, label]) => h('option', { value: id, selected: (s.accept ?? 'full') === id }, tr(label))))) : null,
            s.kind === 'check' ? h('p', { class: 'hint' }, tr('Đạt một phần: mới build, có test bị bỏ qua, chỉ chạy một phần test, hoặc không đọc được số test. Quy trình ghi lại lần nào đi tiếp như vậy.')) : null,
            s.permission && s.kind !== 'check' ? h('p', { class: `hint${s.permission === 'full' ? ' flow-warn' : ''}` }, permOf(s.permission)?.desc) : null,
            i ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: Boolean(s.pause), onchange: (e) => { s.pause = e.target.checked; } }), tr('Chờ tôi bấm rồi mới chạy bước này')) : null);
        }));
        if (focus) rows.querySelector(`[data-focus-key="${focus}"]`)?.focus();
      };
      const add = (s, label) => h('button', { type: 'button', class: 'btn small ghost', onclick: () => { steps.push(s()); draw(`step-${steps.length - 1}-title`); } }, label);
      panel.replaceChildren(h('form', { class: 'flow-form', novalidate: true, onsubmit: async (e) => {
        e.preventDefault();
        error.textContent = '';
        try { list(await load(w.id ? 'PUT' : 'POST', w.id ?? '', { name: name.value, steps })); toast(tr('Đã lưu quy trình')); } catch (x) { error.textContent = x.message; }
      } },
      h('label', { class: 'field' }, tr('Tên quy trình'), name), rows,
      h('div', { class: 'flow-line' }, add(() => ({ kind: 'agent', title: '', prompt: '', permission: '' }), tr('+ Bước cho agent')), add(() => ({ kind: 'check', title: tr('Kiểm tra'), accept: 'full' }), tr('+ Bước kiểm tra'))),
      error, h('div', { class: 'dlg-foot' }, h('button', { type: 'button', class: 'btn ghost', onclick: () => list(workflows) }, tr('Huỷ')), h('button', { type: 'submit', class: 'btn primary' }, tr('Lưu')))));
      draw();
      name.focus();
    }
    list(await load());
  }

  return { render, startDialog, settings };
}
