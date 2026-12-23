/*
 * How a turn's changes were checked: the word on the change card, the list of what ran, and the
 * project's own check command, which you set here and ACVX runs. What a result is worth: verdict.js.
 */
import { S, app, h, api, toast, guard, baseName, fmtTime } from './ui.js';
import { tr, tf } from './i18n.js';
import { icon } from './icons.js';
import { STATES, WHYS, judgeRun, standing } from './verdict.js';

const views = new Map(); // chat/change -> what the server said last
const FRESH_MS = 3000; // the messages are drawn again often

const secs = (ms) => (ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.floor(ms / 60_000)} m ${Math.round((ms % 60_000) / 1000)} s`);

/** { chip, body } for one change card. The newest change can be checked; the others only tell how it was. */
export function checksPart(cp, chatId) {
  const key = `${chatId}/${cp.id}`;
  const url = `chats/${encodeURIComponent(chatId)}/checkpoints/${cp.id}/check`;
  const chip = h('span', { class: 'cp-check' });
  const body = h('div', { class: 'cp-checks' });
  const others = S.chat?.id === chatId ? S.chat.checkpoints ?? [] : [];
  let newest = !cp.live && !cp.undone && !others.some((x) => x.at > cp.at);
  if (cp.live || cp.undone || (!newest && !cp.checks)) return { chip: null, body: null };
  let timer = null;
  let tick = null;

  async function look(ask = {}) {
    clearTimeout(timer);
    let view = ask.method || ask.again ? null : views.get(key);
    if (!view || Date.now() - view.got > FRESH_MS) {
      view = await api(url, ask).catch((e) => { if (ask.method) throw e; return null; }); // the chat is gone
      if (view) views.set(key, { ...view, got: Date.now() });
      if (views.size > 200) views.delete(views.keys().next().value);
    }
    paint();
    // the end of a check or of the turn shows by itself, as long as the card is on the page
    if (view?.running || view?.busy) timer = setTimeout(() => { if (body.isConnected) look({ again: true }); }, view.running ? 1500 : 4000);
  }

  function paint() {
    clearInterval(tick);
    const view = newest ? views.get(key) : null;
    const runs = view?.runs ?? cp.checks ?? [];
    const now = standing(runs, { newest, stale: view?.stale, busy: view?.busy, known: !newest || Boolean(view) });
    const why = WHYS[now.why];
    chip.className = `cp-check ${view?.running ? 'running' : now.state}`;
    chip.replaceChildren(view?.running ? tr('đang kiểm tra…') : tr(STATES[now.state]));
    chip.title = why ? tr(why) : '';
    if (cp.outcome && !runs.length && !view?.running) chip.replaceChildren(); // the team said it already
    body.replaceChildren();
    if (view?.running) {
      const since = Date.now() - view.running.ms;
      const time = h('span', {}, secs(view.running.ms));
      tick = setInterval(() => { if (body.isConnected) time.textContent = secs(Date.now() - since); else clearInterval(tick); }, 1000);
      body.append(h('p', { class: 'cp-check-line' }, h('span', { class: 'mono' }, view.project?.command ?? ''), ' · ', time,
        h('button', { type: 'button', class: 'btn small', onclick: () => guard(() => look({ method: 'DELETE' })) }, tr('Dừng'))));
      if (view.running.tail.trim()) body.append(h('pre', { class: 'cp-check-out' }, view.running.tail.trim().split('\n').slice(-8).join('\n')));
      return;
    }
    if (why) body.append(h('p', { class: 'hint' }, `${tr(STATES[now.state])}: ${tr(why)}${now.why === 'stale' && view?.moved ? ` (${view.moved.join(', ')})` : ''}.`));
    if (runs.length) body.append(h('ul', {}, runs.map((r) => runLine(r, now))));
    if (view?.output) body.append(h('details', {}, h('summary', {}, tr('Kết quả in ra')), h('pre', { class: 'cp-check-out' }, view.output.trim())));
    if (!newest || !view) return;
    const edit = () => editProjectCheck(S.chat?.id === chatId ? S.chat.cwd : null, () => { views.delete(key); look(); });
    body.append(h('div', { class: 'cp-check-line' }, view.project
      ? [h('button', { type: 'button', class: 'btn small', disabled: view.busy, title: view.project.command, onclick: (e) => { e.currentTarget.disabled = true; guard(() => look({ method: 'POST' })).finally(paint); } }, icon('check', { size: 13 }), tr('Kiểm chứng')),
        h('span', { class: 'mono hint' }, view.project.command), h('button', { type: 'button', class: 'linkish', onclick: edit }, tr('Đổi…'))]
      : h('button', { type: 'button', class: 'btn small', onclick: edit }, tr('Đặt lệnh kiểm tra…'))));
  }

  function runLine(r, now) {
    const one = judgeRun(r);
    const n = r.counts;
    // it passed then, which says nothing about the files as they are now
    const past = now.state === 'unverified' && one.state !== 'failed';
    return h('li', { class: past ? '' : one.state }, h('b', {}, tr(STATES[one.state])), h('span', { class: 'mono' }, r.command),
      h('span', { class: 'hint' }, [r.by === 'acvx' ? 'ACVX' : tr('agent chạy'), fmtTime(r.at), r.ms == null ? '' : secs(r.ms), r.exit == null ? '' : tf`mã thoát ${r.exit}`,
        n ? tf`test: ${n.passed} đạt, ${n.failed} lỗi, ${n.skipped} bỏ qua` : '', one.why ? tr(WHYS[one.why]) : '', Array.isArray(r.changed) ? r.changed.join(', ') : ''].filter(Boolean).join(' · ')));
  }

  paint();
  if (newest) {
    current?.older();
    current = { body, look, older() { if (current?.body !== body || !S.chat?.checkpoints?.some((x) => x.at > cp.at)) return; newest = false; clearTimeout(timer); paint(); } };
    look();
  }
  return { chip, body };
}

// back in the window: a file may have been edited meanwhile
let current = null;
globalThis.addEventListener?.('focus', () => { if (current?.body.isConnected) current.look({ again: true }); });

/** The project's check command: ACVX runs it in the project folder, with your rights. */
export async function editProjectCheck(cwd, saved = () => {}) {
  if (!cwd) return;
  const got = await guard(() => api(`projects/check?cwd=${encodeURIComponent(cwd)}`));
  if (!got) return;
  const command = h('input', { type: 'text', class: 'ask-field mono', maxlength: 500, spellcheck: 'false', autocomplete: 'off', placeholder: 'npm test', 'aria-label': tr('Lệnh kiểm tra') });
  command.value = got.check?.command ?? '';
  const minutes = h('input', { type: 'number', min: 1, max: 120, 'aria-label': tr('Dừng sau (phút)') });
  minutes.value = got.check?.minutes ?? 15;
  const auto = h('input', { type: 'checkbox', checked: Boolean(got.check?.auto) });
  const inputs = h('textarea', { class: 'ask-field mono', rows: 2, spellcheck: 'false', autocomplete: 'off', placeholder: '.env.local' });
  inputs.value = (got.check?.inputs ?? []).join('\n');
  const send = (check) => guard(async () => {
    const r = await api('projects', { method: 'PATCH', body: { cwd, check } });
    dlg.close();
    toast(r.check ? tr('Đã lưu lệnh kiểm tra') : tr('Đã bỏ lệnh kiểm tra'));
    if (S.chat?.cwd === cwd) { S.chat.projectCheck = r.check; app.renderChatSettings(); }
    saved();
  });
  const form = h('form', { class: 'dialog-form', onsubmit: (e) => { e.preventDefault(); send({ command: command.value, minutes: Number(minutes.value), auto: auto.checked, inputs: inputs.value.split('\n') }); } },
    h('div', { class: 'dialog-head' }, h('h2', {}, tr('Lệnh kiểm tra của dự án')), h('button', { type: 'button', class: 'btn ghost icon', 'aria-label': tr('Đóng'), onclick: () => dlg.close() }, icon('x', { size: 16 }))),
    h('p', { class: 'hint' }, h('span', { class: 'mono' }, cwd)),
    h('p', { class: 'hint' }, tr('ACVX chạy lệnh này trong thư mục dự án bằng quyền của bạn, để biết thay đổi của agent có qua được test hay build không. Chỉ đặt lệnh bạn tin.')),
    command,
    got.suggest.length ? h('div', { class: 'cp-check-line' }, h('span', { class: 'hint' }, tr('Dự án có sẵn:')), got.suggest.map((s) => h('button', { type: 'button', class: 'btn small mono', onclick: () => { command.value = s; command.focus(); } }, s))) : null,
    h('label', { class: 'cp-check-line' }, tr('Dừng sau (phút)'), minutes),
    h('label', { class: 'check' }, auto, tr('Tự chạy sau mỗi lượt có đổi tệp')),
    h('label', { class: 'field' }, tr('Tệp ngoài Git ảnh hưởng tới kết quả (mỗi dòng một đường dẫn)'), inputs),
    h('p', { class: 'hint' }, tr('Khi một tệp trong đó đổi, kết quả cũ hết giá trị. ACVX chỉ giữ dấu để so sánh, không giữ nội dung.')),
    h('div', { class: 'dialog-actions' },
      got.check ? h('button', { type: 'button', class: 'btn', onclick: () => send(null) }, tr('Bỏ lệnh này')) : null,
      h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, tr('Huỷ')),
      h('button', { type: 'submit', class: 'btn primary' }, tr('Lưu'))));
  const dlg = h('dialog', { class: 'small-dialog', 'aria-label': tf`Lệnh kiểm tra của dự án ${baseName(cwd)}` }, form);
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  command.focus();
}
