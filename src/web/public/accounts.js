/*
 * Accounts: how much each has left, adding, signing in, renaming, and choosing models.
 */
import { $, DEFAULT_KINDS, S, api, app, askText, askYes, fmtTime, guard, h, toast } from './ui.js';
import { locale, tf, tr } from './i18n.js';
import { icon } from './icons.js';
import { dotOf } from './marks.js';
import { isOld, leftLevel, leftShare, leftText, toldAt } from './quota-view.js';
import { renderSettings } from './settings.js';
import { serverText } from './server-text.js';

/** The provider's window as the server names it: "5h", "tuần", "tuần Opus". */
const windowName = (name) => String(name).replace(/^tuần(?= |$)/, () => tr('tuần'));

function gauge(w, q, lately) {
  const v = leftShare(w);
  const old = v !== null && isOld(q, w);
  const title = v === null ? tr('Nhà cung cấp không cho biết còn bao nhiêu') : old ? tr('Số liệu cũ, có thể đã khác') : '';
  const bar = h('div', { class: `gauge-bar${v === null ? ' unknown' : old ? ' old' : ''}`, title }, h('i', { class: v === null ? '' : leftLevel(v) }));
  bar.firstChild.style.width = `${v ?? 0}%`;
  return [
    h('span', {}, windowName(w.name)),
    bar,
    h('span', { class: `gauge-val${v === null || old ? ' muted' : leftLevel(v) === 'high' ? ' high' : ''}`, title }, v === null ? tr('chưa rõ') : leftText(v)),
    old ? oldLabel(q, w) : resetLabel(w),
    lately ? h('span', { class: 'gauge-reset gauge-lately' }, usedLately(lately)) : null,
  ];
}

/** Whose numbers they still are: when they were told, then when that window is over. */
function oldLabel(q, w) {
  const at = toldAt(q);
  const reset = resetLabel(w);
  return h('span', { class: 'gauge-reset' }, at === null ? tr('số cũ') : tf`số cũ lúc ${fmtTime(at)}`, reset ? ' · ' : null, reset && h('span', { 'data-reset-at': reset.dataset.resetAt, 'data-unused': reset.dataset.unused, title: reset.title }, reset.textContent));
}

/** The provider was asked and gave no numbers. Asked too often, it says when to come back: there is nothing to press then. */
function noQuota(p, q) {
  return [tr('Không lấy được quota'), ...(q.errorKind === 'rate' ? [] : [' · ', h('button', { type: 'button', class: 'linkish', 'data-fk': `quota:${p.name}`, onclick: () => refreshQuota() }, tr('Thử lại'))]), h('div', { class: 'acct-why' }, serverText(q.error))];
}

const fmtCount = (n) => n.toLocaleString(locale());
const fmtPoints = (n) => n.toLocaleString(locale(), { maximumFractionDigits: 1 });
/** "14:00–15:00"; with the day where it began on another one. */
function fmtSpan(from, to) {
  const a = new Date(from), b = new Date(to);
  const hour = (d) => d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  return `${hour(a)}${a.toDateString() === b.toDateString() ? '' : ` ${a.toLocaleDateString(locale(), { day: '2-digit', month: '2-digit' })}`}–${hour(b)}`;
}

/** What one window did lately (quota-history.mjs): seen, never worked out. */
export function usedLately(s) {
  if (!s) return '';
  if (s.old) return tf`Cập nhật lần cuối ${fmtTime(s.to)} · số cũ`;
  if (s.from === null) return tr('Đang thu thập · 1 mốc');
  const runs = tf`ACVX ghi nhận ${fmtCount(s.turns)} lượt`;
  return `${fmtSpan(s.from, s.to)} · ${s.delta > 0 ? tf`quota giảm ${fmtPoints(s.delta)} điểm %` : tr('Chưa thấy thay đổi')} · ${runs}`;
}

/** Under the windows of an account: the way to turn it on, why there is nothing, or how to read what is said above. */
function historyLine(p) {
  const v = p.history;
  if (!v || !p.quota?.windows?.length) return null;
  const line = (...x) => h('div', { class: 'acct-detail muted acct-lately' }, ...x);
  if (!v.supported) return line(tr('Chưa có lịch sử cho nhà cung cấp này'));
  if (!v.on) return line(tr('Xem mức dùng gần đây'), ' · ', h('button', { type: 'button', class: 'linkish', 'data-fk': `lately:${p.name}`, onclick: turnOnHistory }, tr('Bật lịch sử')));
  return line(
    v.failed ? [tr('Không lưu được mẫu'), ' · '] : [],
    v.failed ? h('button', { type: 'button', class: 'linkish', 'data-fk': `lately:${p.name}`, onclick: () => guard(async () => { S.ov = await api('quota-history/retry', { method: 'POST' }); renderAccounts(); }) }, tr('Thử lại')) : null,
    v.failed ? ' · ' : null,
    h('button', { type: 'button', class: 'linkish', 'data-fk': `how:${p.name}`, onclick: () => explainHistory(p.name) }, tr('Cách tính')));
}

async function turnOnHistory() {
  if (await askYes(`${tr('Lưu lịch sử quota trên máy')}?\n\n${tr(HISTORY_SCOPE)}`)) await saveHistory(true);
}
export const HISTORY_SCOPE = 'ACVX giữ lại các mốc % mà nhà cung cấp đã trả lời, cùng số token của từng lượt chạy, tối đa 30 ngày và chỉ trên máy này. Không lưu email, nội dung chat hay API key, không hỏi nhà cung cấp thêm lần nào. Hiện có cho tài khoản Codex.';
export async function saveHistory(on) {
  await guard(async () => { S.ov = await api('quota-history', { method: 'PUT', body: { on } }); });
  renderSettings();
}

/** What the numbers of one account are made of, and what they do not say. */
export function historyDetails(p) {
  const rows = Object.entries(p.history?.windows ?? {}).filter(([, s]) => s).map(([name, s]) => h('section', { class: 'lately-window' },
    h('h3', {}, windowName(name)),
    h('p', {}, usedLately(s)),
    s.from === null ? h('p', { class: 'hint' }, tr('Cần thêm một mốc trong cùng kỳ hạn mức để so.')) : [
      h('p', { class: 'hint' }, tf`Đã dùng ${fmtPoints(s.first)}% lúc ${fmtTime(s.from)}, ${fmtPoints(s.last)}% lúc ${fmtTime(s.to)}.`),
      h('p', { class: 'hint' }, s.tokens ? tf`Token của các lượt đó: vào ${fmtCount(s.tokens.input)}, cache ${fmtCount(s.tokens.cached)}, ra ${fmtCount(s.tokens.output)}` : tr('Chưa đủ số token')),
    ]));
  return [
    ...(rows.length ? rows : [h('p', {}, tr('Chưa có mốc nào.'))]),
    h('p', { class: 'hint' }, tr('Có thể gồm hoạt động ngoài ACVX'), '. ', tr('Hai mốc nằm trong cùng một kỳ hạn mức, cách nhau tối đa 24 giờ. Lượt được tính vào lúc nó kết thúc; số vào chưa gồm phần cache.')),
    h('p', { class: 'hint' }, tr('Nhà cung cấp không công bố cách đổi token ra %, nên ACVX không suy ra một lượt tốn bao nhiêu hay còn chạy được mấy lượt, và không chọn tài khoản theo số này.')),
  ];
}

function explainHistory(name) {
  const p = S.ov?.profiles?.find((x) => x.name === name);
  if (!p) return;
  const dlg = h('dialog', { class: 'small-dialog', 'aria-labelledby': 'lately-title' });
  dlg.append(h('div', { class: 'dialog-form' },
    h('div', { class: 'dialog-head' }, h('h2', { id: 'lately-title' }, tf`Mức dùng gần đây của ${name}`), h('button', { type: 'button', class: 'btn ghost icon', 'aria-label': tr('Đóng'), onclick: () => dlg.close() }, icon('x', { size: 16 }))),
    historyDetails(p)));
  dlg.addEventListener('close', () => { dlg.remove(); [...document.querySelectorAll('[data-fk]')].find((b) => b.dataset.fk === `how:${name}`)?.focus(); });
  document.body.append(dlg);
  dlg.showModal();
}

/** "còn 1g 39p" until a reset time; empty once it has passed. */
function fmtLeft(at, now = Date.now()) {
  const m = Math.ceil((at - now) / 60_000);
  if (!(m > 0)) return '';
  const d = Math.floor(m / 1440), hr = Math.floor((m % 1440) / 60), mi = m % 60;
  const [D, H, M] = locale() === 'vi' ? ['n', 'g', 'p'] : ['d', 'h', 'm'];
  return tf`còn ${d ? `${d}${D} ${hr}${H}` : hr ? `${hr}${H} ${mi}${M}` : `${mi}${M}`}`;
}

export function resetText(at, unused) {
  const left = fmtLeft(at);
  return `${unused ? tr('chưa dùng · ') : ''}${left ? `reset ${fmtTime(at)} · ${left}` : tr('đã tới giờ reset')}`;
}

function resetLabel(w) {
  if (!w.resetsAt) return w.active === false ? h('span', { class: 'gauge-reset' }, tr('chưa dùng')) : null;
  return h('span', { class: 'gauge-reset', 'data-reset-at': String(w.resetsAt), 'data-unused': w.active === false ? '1' : '', title: new Date(w.resetsAt).toLocaleString(locale()) },
    resetText(w.resetsAt, w.active === false));
}

/** ChatGPT limit-reset passes ("Đặt lại giới hạn sử dụng"). Claude has them too, but tells only its own apps: a way there. */
function resetCreditsLine(p, rc) {
  if (p.provider === 'claude' && !p.backend) {
    return h('div', { class: 'acct-detail', title: tr('Claude chỉ cho ứng dụng của họ đọc và dùng lượt đặt lại, nên ACVX không biết bạn còn mấy lượt.') },
      tr('Lượt đặt lại giới hạn: '), h('a', { href: 'https://claude.ai/settings/usage', target: '_blank', rel: 'noopener noreferrer' }, tr('xem trên claude.ai')));
  }
  if (!rc) return null;
  const why = rc.available > 0 && rc.usable === 0 ? tr(' · chỉ dùng được khi chạm giới hạn 5h/tuần') : '';
  // Spent through the account's own Codex app-server (account/rateLimitResetCredit/consume).
  const use = rc.usable > 0 && p.provider === 'codex'
    ? h('button', { type: 'button', class: 'linkish', style: 'margin-left:.35em', 'data-fk': `credit:${p.name}`, disabled: S.redeeming?.has(p.name), onclick: () => useResetCredit(p.name) },
      S.redeeming?.has(p.name) ? tr('· đang dùng lượt…') : tr('· dùng lượt'))
    : null;
  return h('div', { class: 'acct-detail', title: tr('Số lượt đặt lại giới hạn 5 giờ / hằng tuần còn có trong tài khoản ChatGPT. ChatGPT chỉ cho dùng khi một giới hạn đã chạm trần.') },
    tr('Lượt đặt lại giới hạn: '), h('b', { class: rc.available > 0 ? 'ok' : '' }, String(rc.available)), why, use);
}

const RESET_OUTCOME = {
  reset: ['Đã dùng 1 lượt đặt lại cho {}: giới hạn đã được xoá', false],
  alreadyRedeemed: ['Lượt đặt lại cho {} đã được dùng trước đó', false],
  nothingToReset: ['{} chưa chạm giới hạn nào nên chưa cần dùng lượt (không bị trừ lượt)', true],
  noCredit: ['{} không còn lượt đặt lại nào', true],
};

// randomUUID needs a secure context (missing when the page is opened over plain http on the LAN)
const newKey = () => crypto.randomUUID?.() ?? [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

async function useResetCredit(name) {
  if (!await askYes(tf`Dùng 1 lượt đặt lại giới hạn của ${name}?

Giới hạn 5 giờ / tuần đang chạm trần sẽ được xoá ngay. Lượt đã dùng thì không lấy lại được.`)) return;
  S.redeeming ??= new Set();
  S.redeeming.add(name);
  renderAccounts();
  try {
    await guard(async () => {
      // one key per click: if the request is retried the backend answers "alreadyRedeemed" instead of spending twice
      const r = await api(`profiles/${encodeURIComponent(name)}/reset-credit`, { method: 'POST', body: { idempotencyKey: newKey() } });
      S.ov = r.overview;
      const [msg, bad] = RESET_OUTCOME[r.outcome] ?? [`${r.outcome}`, true];
      toast(tr(msg).replace('{}', name), bad);
    });
  } finally {
    S.redeeming.delete(name);
    await refreshChat();
  }
}

export function stateOf(p) {
  if (!p.enabled) return ['off', tr('đã tắt')];
  if (p.loggingIn) return ['warn', tr('đang đăng nhập…')];
  if (!p.loggedIn) return ['bad', tr('chưa đăng nhập')];
  if (p.needsLogin) return ['bad', tr('cần đăng nhập')];
  if (p.unavailable) return ['warn', tr('tạm nghỉ')];
  return ['ok', tr('sẵn sàng')];
}

export function renderAccounts() {
  app.renderAgentBtn();
  const box = $('#accounts');
  if (!box || !S.ov) return;
  // polls re-render the cards: keep keyboard focus on the same button instead of dropping it to <body>
  const had = box.contains(document.activeElement) ? document.activeElement.dataset.fk : null;
  box.replaceChildren();
  const sum = $('#accounts-summary');
  if (sum) {
    const tally = {};
    for (const p of S.ov.profiles) { const [c] = p.enabled ? stateOf(p) : ['off']; tally[c] = (tally[c] ?? 0) + 1; }
    sum.textContent = [tally.ok ? tf`${tally.ok} sẵn sàng` : '', tally.warn ? tf`${tally.warn} tạm nghỉ/đang đăng nhập` : '', tally.bad ? tf`${tally.bad} cần đăng nhập` : '', tally.off ? tf`${tally.off} đang tắt` : '']
      .filter(Boolean).join(' · ') || tr('Chưa có tài khoản nào.');
    sum.className = `hint acct-summary${tally.ok ? '' : ' bad'}`;
  }
  for (const p of S.ov.profiles) {
    const [cls, label] = stateOf(p);
    const q = p.quota;
    box.append(h('div', { class: `card acct${p.enabled ? '' : ' off'}` },
      h('div', { class: 'acct-top' },
        h('i', { class: dotOf(p), title: p.kindLabel ?? '' }),
        h('span', { class: 'acct-name', title: p.name }, p.name),
        renameButton(p.name),
        h('span', { class: `state ${cls}` }, label)),
      p.identity?.email || p.identity?.org ? h('div', { class: 'acct-detail', title: tr('Tài khoản đang đăng nhập trong profile này') }, [p.identity.email, p.identity.org].filter(Boolean).join(' · ')) : null,
      p.unavailable ? h('div', { class: 'acct-detail' }, serverText(p.unavailable)) : null,
      q?.windows?.length
        ? h('div', { class: 'gauge' }, ...q.windows.map((w) => gauge(w, q, p.history?.windows?.[w.name])))
        : q?.note && !q?.error ? null : h('div', { class: `acct-detail${q?.errorKind === 'rate' ? ' muted' : ''}` }, q?.error ? noQuota(p, q) : tr('Chưa lấy quota')),
      historyLine(p),
      q?.note ? h('div', { class: 'acct-detail muted' }, serverText(q.note)) : null,
      resetCreditsLine(p, q?.resetCredits),
      q?.newFields?.length ? h('div', { class: 'acct-detail muted', title: q.newFields.map((f) => `${f.key}: ${f.preview}`).join('\n') },
        tf`API quota có trường mới: ${q.newFields.map((f) => f.key).join(', ')} (có thể là lượt reset; di chuột để xem)`) : null,
      h('div', { class: 'acct-detail' }, `${q?.plan ? tf`gói ${q.plan} · ` : ''}${p.effective.model ?? tr('model mặc định')} · ${p.effective.effort ?? tr('effort mặc định')}${q?.fetchedAt ? ` · ${q.stale ? tr('số liệu cũ từ') : tr('cập nhật')} ${fmtTime(q.fetchedAt)}` : ''}`),
      h('div', { class: 'acct-actions' },
        (p.unavailable || p.needsLogin) ? h('button', { class: 'btn small', 'data-fk': `reset:${p.name}`, onclick: () => resetAccount(p.name) }, 'Reset') : null,
        // Gemini CLI runs on an API key only (Google stopped personal sign-ins): no login button
        p.apiKey || p.provider === 'gemini' ? null : h('button', { class: `btn small${!p.loggedIn || p.needsLogin ? '' : ' ghost'}`, 'data-fk': `login:${p.name}`, disabled: p.loggingIn, onclick: () => loginAccount(p.name) }, p.loggedIn ? tr('Đăng nhập lại') : p.provider === 'agy' ? tr('Đăng nhập Google') : tr('Đăng nhập')),
        p.apiKey || p.provider === 'gemini' ? h('button', { class: `btn small${!p.hasKey || !p.loggedIn || p.needsLogin ? '' : ' ghost'}`, 'data-fk': `key:${p.name}`, onclick: () => setAccountKey(p) }, p.hasKey ? tr('Đổi API key') : tr('Nhập API key')) : null,
        p.keyState === 'locked' ? h('p', { class: 'hint warn' }, tr('Kho bí mật của máy chưa mở được key này. Mở khoá kho rồi gửi lại, hoặc nhập lại key.'))
          : p.keyState === 'reentry' ? h('p', { class: 'hint warn' }, tr('Key đã lưu không đọc được trên máy này. Nhập lại API key.')) : null,
        h('button', { class: 'btn small ghost', 'data-fk': `toggle:${p.name}`, 'aria-label': tf`${p.enabled ? tr('Tắt') : tr('Bật')} tài khoản ${p.name}`, onclick: () => toggleAccount(p) }, p.enabled ? tr('Tắt') : tr('Bật')))));
  }
  if (had) [...box.querySelectorAll('[data-fk]')].find((b) => b.dataset.fk === had && !b.disabled)?.focus();
  const slot = $('#acct-add-slot');
  if (slot && !slot.firstChild) slot.append(h('button', { class: 'btn small primary', type: 'button', onclick: openAddAccountDialog }, tr('+ Thêm tài khoản')));
}

function openAddAccountDialog() {
  const kinds = S.ov?.kinds?.length ? S.ov.kinds : DEFAULT_KINDS;
  const kind = h('select', {}, ...kinds.map((k) => h('option', { value: k.id }, k.title ?? k.label)));
  const cur = () => kinds.find((k) => k.id === kind.value) ?? kinds[0];
  const suggest = () => {
    const used = new Set((S.ov?.profiles ?? []).map((p) => p.name));
    let i = (S.ov?.profiles ?? []).some((p) => (p.kind ?? p.provider) === kind.value) ? 2 : 1;
    while (used.has(`${kind.value}-${i}`)) i += 1;
    return `${kind.value}-${i}`;
  };
  const name = h('input', { type: 'text', required: true, maxlength: 60, autocomplete: 'off', spellcheck: 'false' });
  const key = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false' });
  const url = h('input', { type: 'url', placeholder: 'https://…/anthropic', autocomplete: 'off', spellcheck: 'false' });
  const model = h('input', { type: 'text', placeholder: 'VD: kimi-k2, qwen3-coder', autocomplete: 'off', spellcheck: 'false' });
  const keyField = h('label', { class: 'field' }, 'API key', key);
  const urlField = h('label', { class: 'field' }, tr('Địa chỉ API (tương thích Anthropic)'), url);
  const modelField = h('label', { class: 'field' }, tr('Tên model'), model);
  const submit = h('button', { class: 'btn primary', type: 'submit' });
  const note = h('p', { class: 'hint acct-add-note', role: 'note' });
  const sync = () => {
    const k = cur();
    name.value = suggest();
    keyField.hidden = k.auth === 'login';
    key.required = k.auth === 'key';
    key.placeholder = k.auth === 'login-or-key' ? tr('Để trống = đăng nhập Google') : '';
    urlField.hidden = !k.needsBaseUrl;
    url.required = !!k.needsBaseUrl;
    modelField.hidden = !k.needsModel;
    model.required = !!k.needsModel;
    submit.textContent = k.auth === 'key' ? tr('Thêm') : tr('Thêm & đăng nhập');
    const parts = [];
    if (k.installed === false && k.autoInstall) parts.push(h('span', { class: 'warn-ink' }, k.auth === 'key' ? tf`Máy này chưa có ${k.provider === 'claude' ? 'Claude Code' : k.label} CLI. ACVX sẽ tự cài khi bấm thêm. ` : tf`Máy này chưa có ${k.label} CLI. ACVX sẽ tự cài khi bấm thêm, rồi mở đăng nhập. `));
    else if (k.installed === false) parts.push(h('span', { class: 'warn-ink' }, tf`Máy này chưa có ${k.provider === 'claude' ? 'Claude Code' : k.label} CLI${k.install ? tf`: chạy ${k.install}` : ''}. `));
    if (k.auth !== 'key') parts.push(tr('Một cửa sổ đăng nhập sẽ mở và tự bật trình duyệt; chọn đúng tài khoản muốn thêm. '));
    if (k.keyHint) parts.push(k.keyHint, ' ');
    if (k.keyUrl) parts.push(h('a', { href: k.keyUrl, target: '_blank', rel: 'noopener noreferrer' }, tr('Lấy API key')));
    if (k.backend) parts.push(h('span', {}, tr(' · chạy qua Claude Code, chung lịch sử với các tài khoản Claude')));
    note.replaceChildren(...parts);
    note.hidden = !parts.length;
  };
  kind.addEventListener('change', () => { sync(); (keyField.hidden ? name : key).focus(); });
  const dlg = h('dialog', { class: 'small-dialog acct-add-dlg', 'aria-labelledby': 'acct-add-title' });
  const close = () => dlg.close();
  const form = h('form', {
    class: 'dialog-form',
    onsubmit: async (e) => {
      e.preventDefault();
      const k = cur();
      submit.disabled = true;
      const label = submit.textContent;
      kind.disabled = true;
      if (k.installed === false && k.autoInstall) submit.textContent = tr('Đang cài CLI…');
      const ok = await addAccount({ kind: k.id, name: name.value.trim(), apiKey: keyField.hidden ? '' : key.value.trim(), baseUrl: urlField.hidden ? '' : url.value.trim(), model: modelField.hidden ? '' : model.value.trim() }, k);
      submit.disabled = false;
      kind.disabled = false;
      submit.textContent = label;
      if (ok) close();
    },
  },
  h('div', { class: 'dialog-head' }, h('h2', { id: 'acct-add-title' }, tr('Thêm tài khoản')), h('button', { type: 'button', class: 'btn ghost icon', 'aria-label': tr('Đóng'), onclick: close }, icon('x', { size: 16 }))),
  h('label', { class: 'field' }, tr('Loại agent'), kind),
  h('label', { class: 'field' }, tr('Tên tài khoản'), name),
  keyField, urlField, modelField, note,
  h('div', { class: 'dialog-actions' },
    h('button', { type: 'button', class: 'btn', onclick: close }, tr('Huỷ')),
    submit));
  sync();
  dlg.append(form);
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  kind.focus();
}

async function addAccount(body, k) {
  let ok = false;
  await guard(async () => {
    S.ov = await api('profiles', { method: 'POST', body: { ...body, login: true } });
    ok = true;
    toast(body.apiKey ? tf`Đã thêm ${body.name} (${k?.title ?? k?.label ?? body.kind})`
      : tf`Đã thêm ${body.name}, đang mở cửa sổ đăng nhập`);
    renderAccounts();
  });
  return ok;
}

async function setAccountKey(p) {
  const v = await askText(tf`API key mới cho "${p.name}" (${p.kindLabel ?? p.provider}):`, '', { secret: true });
  if (!v || !v.trim()) return;
  await guard(async () => {
    S.ov = await api(`profiles/${encodeURIComponent(p.name)}/key`, { method: 'POST', body: { apiKey: v.trim() } });
    toast(tf`Đã lưu API key cho ${p.name}`);
    renderAccounts();
  });
}

async function loginAccount(name) {
  await guard(async () => {
    const p = S.ov?.profiles?.find((x) => x.name === name);
    const k = S.ov?.kinds?.find((x) => !x.backend && x.provider === p?.provider);
    S.ov = await api(`profiles/${encodeURIComponent(name)}/login`, { method: 'POST' });
    toast(k?.installed === false ? tf`Đang cài ${k.label} rồi mở đăng nhập cho ${name}` : tf`Đang mở cửa sổ đăng nhập cho ${name}`);
    renderAccounts();
  });
}

export function renameButton(name) {
  return h('button', { class: 'btn ghost icon rename', type: 'button', title: tf`Đổi tên ${name}`, 'aria-label': tf`Đổi tên ${name}`, onclick: () => renameAccount(name) }, icon('pencil', { size: 13 }));
}

async function renameAccount(name) {
  const next = await askText(tf`Tên mới cho "${name}" (chữ, số, . _ -):`, name);
  if (!next || next.trim() === name) return;
  await guard(async () => {
    S.ov = await api(`profiles/${encodeURIComponent(name)}/rename`, { method: 'POST', body: { name: next.trim() } });
    toast(tf`Đã đổi ${name} → ${next.trim()}`);
    await app.loadChats();
    await refreshChat();
  });
}

async function resetAccount(name) {
  await guard(async () => {
    S.ov = await api('reset', { method: 'POST', body: { names: [name] } });
    // Reset only clears acm's own pause; an account the provider still limits stays paused.
    const still = S.ov.profiles?.find((p) => p.name === name)?.unavailable;
    if (still) toast(tf`${name} vẫn bị nhà cung cấp giới hạn: ${still}. Reset chỉ xoá trạng thái tạm nghỉ của acm, không trả lại quota.`, true);
    else toast(tf`Đã reset ${name}`);
    await refreshChat();
  });
}

async function toggleAccount(p) {
  await guard(async () => {
    S.ov = await api(`profiles/${encodeURIComponent(p.name)}`, { method: 'PATCH', body: { enabled: !p.enabled } });
    await refreshChat();
  });
}

export async function refreshChat() {
  if (S.chat) {
    const d = await api(`chats/${encodeURIComponent(S.chat.id)}`);
    S.chat = d.chat;
  }
  renderAccounts(); app.renderChatHead(); app.renderChatSettings();
  if ($('#settings').open) renderSettings();
}

export async function refreshQuota() {
  const label = () => $('#btn-quota span');
  if ($('#btn-quota')) { $('#btn-quota').disabled = true; label().textContent = tr('Đang lấy…'); }
  await guard(async () => {
    S.ov = await api('quota/refresh', { method: 'POST' });
    await refreshChat();
  });
  if ($('#btn-quota')) { $('#btn-quota').disabled = false; label().textContent = tr('Làm mới quota'); }
}

export function modelInfo(providerId, model) {
  return model ? (S.ov?.models?.[providerId] ?? []).find((m) => m.id === model) ?? null : null;
}

/** Levels the given model accepts (from the Codex catalogue), else every level of the platform. */
export function effortsFor(providerId, model) {
  return modelInfo(providerId, model)?.efforts ?? S.ov?.providers[providerId]?.efforts ?? [];
}

/** Model picker: catalogue list + "default" + "type another id". */
export function modelSelect(providerId, value, onchange, emptyLabel = tr('mặc định')) {
  const list = S.ov?.models?.[providerId] ?? [];
  const known = list.some((m) => m.id === value);
  const sel = h('select', { 'aria-label': 'Model' },
    h('option', { value: '' }, emptyLabel),
    ...list.map((m) => (m.needs !== undefined ? h('option', { value: m.id, disabled: true }, tf`${m.label} (cần Claude Code ${m.needs} trở lên)`)
      : h('option', { value: m.id, selected: m.id === value, title: m.description ?? '' }, m.label === m.id ? m.id : `${m.label} · ${m.id}`))),
    value && !known ? h('option', { value, selected: true }, tf`${value} (tự nhập)`) : null,
    h('option', { value: '__custom' }, tr('Nhập tên model khác…')));
  sel.addEventListener('change', async () => {
    if (sel.value === '__custom') {
      const typed = await askText(tr('Tên model (id đầy đủ hoặc alias):'), value ?? '');
      if (typed && typed.trim()) onchange(typed.trim());
      else sel.value = value ?? '';
      return;
    }
    onchange(sel.value || null);
  });
  return sel;
}

export function effortSelect(providerId, value, onchange, emptyLabel = tr('mặc định'), model = null) {
  const efforts = effortsFor(providerId, model);
  const sel = h('select', { onchange: (e) => onchange(e.target.value || null) },
    h('option', { value: '' }, emptyLabel),
    ...efforts.map((e) => h('option', { value: e, selected: e === value }, e)),
    value && !efforts.includes(value) ? h('option', { value, selected: true }, tf`${value} (model này không hỗ trợ, sẽ tự hạ)`) : null);
  return sel;
}
