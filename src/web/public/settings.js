/*
 * The settings screen and its pages.
 */
import { $, S, api, app, askText, askYes, guard, h, toast } from './ui.js';
import { languagePicker, locale, tf, tr } from './i18n.js';
import { HISTORY_SCOPE, effortSelect, modelSelect, refreshChat, refreshQuota, renameButton, renderAccounts, saveHistory } from './accounts.js';
import { renderBrowserSettings } from './browser-settings.js';
import { icon } from './icons.js';
import { learningSettings } from './learning.js';
import { dotOf } from './marks.js';
import { guaranteeOf, permissionOptions } from './permissions.js';
import { remoteSettings } from './remote.js';
import { settingsSaver } from './saver.js';
import { serverText } from './server-text.js';
import { renderStats } from './stats.js';
import { telegramSettings } from './telegram.js';
import { renderTeamCopies } from './team-copies.js';
import { presetName, teamEditor, teamFlow } from './team.js';
import { settingsTransfer } from './transfer.js';

async function patchAndRefresh(path, body) {
  await guard(async () => {
    S.ov = await api(path, { method: 'PATCH', body });
    await refreshChat();
  });
}

const SETTINGS_TABS = [
  { id: 'accounts', label: 'Tài khoản & model', icon: 'laptop' },
  { id: 'pool', label: 'Điều phối', icon: 'listChecks' },
  { id: 'saver', label: 'Ngữ cảnh & chi phí', icon: 'gauge' },
  { id: 'appearance', label: 'Giao diện', icon: 'eye' },
  { id: 'stats', label: 'Báo cáo', icon: 'gauge' },
  { id: 'transfer', label: 'Dữ liệu & chuyển máy', icon: 'copy' },
  { id: 'updates', label: 'Cập nhật ứng dụng', icon: 'arrowDown' },
  // not needed to chat: folded under "Nâng cao"
  { id: 'team', label: 'Nhóm agent', icon: 'listChecks', adv: true },
  { id: 'flows', label: 'Quy trình', icon: 'retry', adv: true },
  { id: 'library', label: 'Skill & MCP', icon: 'plug', adv: true },
  { id: 'browsers', label: 'Trình duyệt', icon: 'globe', adv: true },
  { id: 'remote', label: 'Điện thoại', icon: 'phone', adv: true },
  { id: 'telegram', label: 'Telegram', icon: 'bell', adv: true },
  { id: 'learning', label: 'Tự học', icon: 'brain', adv: true },
];

/** Tabs that were folded into another one: old links still land on the right page. */
const SETTINGS_ALIAS = { platforms: 'accounts', history: 'transfer' };

/** Full-screen settings, like the Claude app: a section list on the left, one section at a time. */
export function openSettings(tab) {
  if (tab) S.setTab = SETTINGS_ALIAS[tab] ?? tab;
  if (SETTINGS_TABS.find((t) => t.id === S.setTab)?.adv) S.setAdvOpen = true;
  renderSettings();
  const dlg = $('#settings');
  if (!dlg.open) dlg.showModal();
  $('#settings-nav .fs-tab.on')?.focus();
}

export function renderSettings() {
  if (!S.ov) return;
  const tab = SETTINGS_TABS.find((t) => t.id === S.setTab) ?? SETTINGS_TABS[0];
  S.setTab = tab.id;
  const advOpen = S.setAdvOpen ??= localStorage.getItem('acm.setAdv') === '1';
  const tabButton = (t) => h('button', {
    type: 'button', role: 'tab', class: `fs-tab${t.id === tab.id ? ' on' : ''}`, 'aria-selected': String(t.id === tab.id),
    onclick: () => { if (S.setTab !== t.id) { S.setTab = t.id; renderSettings(); $('#settings-body').scrollTop = 0; } },
  }, icon(t.icon, { size: 15 }), h('span', {}, tr(t.label)),
    t.id === 'updates' && window.acvxUpdates?.available ? h('span', { class: 'update-dot', 'aria-label': tr('Đã có bản mới') }) : null);
  const advHasFocus = document.activeElement?.classList.contains('fs-more');
  const more = h('button', {
    type: 'button', class: 'fs-more', 'aria-expanded': String(advOpen),
    onclick: () => {
      S.setAdvOpen = !advOpen;
      localStorage.setItem('acm.setAdv', S.setAdvOpen ? '1' : '0');
      if (!S.setAdvOpen && tab.adv) S.setTab = SETTINGS_TABS[0].id; // the open section would be out of sight
      renderSettings();
    },
  }, icon(advOpen ? 'chevronDown' : 'chevronRight', { size: 14 }), h('span', {}, tr('Nâng cao')));
  $('#settings-nav').replaceChildren(...SETTINGS_TABS.filter((t) => !t.adv).map(tabButton), more, ...(advOpen ? SETTINGS_TABS.filter((t) => t.adv).map(tabButton) : []));
  if (advHasFocus) more.focus();
  const nav = $('#settings-nav');
  if (!nav.dataset.keys) {
    nav.dataset.keys = '1';
    nav.addEventListener('keydown', (e) => {
      const shown = SETTINGS_TABS.filter((t) => !t.adv || S.setAdvOpen);
      const i = shown.findIndex((t) => t.id === S.setTab);
      const j = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: shown.length - 1 }[e.key];
      if (j === undefined || e.target.classList.contains('fs-more')) return;
      e.preventDefault();
      S.setTab = shown[(j + shown.length) % shown.length].id;
      renderSettings();
      $('#settings-body').scrollTop = 0;
      nav.querySelector('.fs-tab.on')?.focus();
    });
  }
  for (const b of nav.querySelectorAll('.fs-tab')) b.tabIndex = b.classList.contains('on') ? 0 : -1;
  // a quiet line at the foot of the section list, outside the tabs
  let support = $('#settings .fs-support');
  if (!support) {
    support = h('button', { type: 'button', class: 'fs-support', onclick: app.showSupport });
    nav.closest('.fs-nav').append(support);
  }
  support.replaceChildren(h('span', { 'aria-hidden': 'true' }, '☕'), h('span', {}, tr('Mời mình ly cà phê')));
  $('#settings-title').textContent = tr(tab.label);
  const tools = $('#settings-tools');
  tools.replaceChildren();
  const body = $('#settings-body');
  // stats keep their own range and only reload when asked: polls must not wipe them
  if (tab.id === 'stats') {
    if (body.dataset.tab !== 'stats') { body.dataset.tab = 'stats'; body.replaceChildren(h('p', { class: 'hint' }, tr('Đang tải…'))); renderStats(body, S.statsDays ?? 30); }
    return;
  }
  if (tab.id === 'learning') {
    if (body.dataset.tab === 'learning' && body.firstElementChild?.childElementCount && $('#settings').open) return;
    body.dataset.tab = 'learning';
    const panel = h('div', { class: 'fs-inner fs-learning' });
    body.replaceChildren(panel);
    guard(() => learningSettings(panel, { h, api, guard, chat: S.chat, lang: locale(), askYes, openLimits: app.openHandoff }));
    return;
  }
  if (tab.id === 'flows') {
    if (body.dataset.tab === 'flows' && body.firstElementChild?.childElementCount && $('#settings').open) return; // what you are writing stays
    body.dataset.tab = 'flows';
    const panel = h('div', { class: 'fs-inner fs-flows' });
    body.replaceChildren(panel);
    guard(() => app.flows.settings(panel));
    return;
  }
  if (tab.id === 'telegram') {
    if (body.dataset.tab === 'telegram' && body.firstElementChild?.childElementCount && $('#settings').open) return; // what you are typing stays
    body.dataset.tab = 'telegram';
    const panel = h('div', { class: 'fs-inner fs-telegram' });
    body.replaceChildren(panel);
    guard(() => telegramSettings(panel));
    return;
  }
  if (tab.id === 'remote') {
    if (body.dataset.tab === 'remote' && body.firstElementChild) return;
    body.dataset.tab = 'remote';
    const panel = h('div', { class: 'fs-inner fs-remote' });
    body.replaceChildren(panel);
    remoteSettings(panel, { h, api, guard, chat: S.chat });
    return;
  }
  body.dataset.tab = tab.id;
  body.replaceChildren();
  const inner = h('div', { class: `fs-inner fs-${tab.id}` });
  body.append(inner);
  ({ accounts: settingsAccounts, pool: settingsPool, team: settingsTeam, library: settingsLibrary, browsers: settingsBrowsers, transfer: settingsTransfer, appearance: settingsAppearance, saver: settingsSaver, updates: settingsUpdates })[tab.id](inner, tools);
}

/** App updates. Only the desktop app can update itself: its window script provides window.acvxUpdates. */
/** The agents' own programs: their versions, and bringing them up to date. Kept while the page is drawn again and again. */
let cliPanel = null;
function cliUpdates() {
  if (cliPanel && Date.now() - cliPanel.at < 10 * 60_000) { cliPanel.refresh(); return cliPanel.box; }
  const box = h('section', { class: 'cli-updates' }, h('h3', {}, tr('Phần mềm của các agent')), h('p', { class: 'hint' }, tr('Đang tải…')));
  let timer = null;
  let going = false;
  const said = (c) => {
    if (c.state === 'updating') return tr('Đang cập nhật…');
    if (c.state === 'waiting') return c.last?.error ? tr('Đang chờ: một cửa sổ khác đang dùng chương trình này') : tr('Đang chờ các lượt đang chạy xong');
    if (c.last?.error) return tf`Lần cập nhật trước không thành công: ${serverText(c.last.error, locale())}`;
    if (!c.npm) return tr('Không cài bằng npm: cập nhật theo cách bạn đã cài');
    if (c.newer && c.locked) return tf`Có bản ${c.newer}, nhưng ACVX không có quyền ghi vào thư mục cài`;
    return c.newer ? tf`Có bản ${c.newer}` : c.checked ? tr('Đang là bản mới nhất') : tr('Chưa hỏi được bản mới nhất');
  };
  const draw = (d) => {
    clearTimeout(timer);
    if (!d) return;
    const now = d.list.some((c) => c.state);
    if (going && !now) api('overview').then((ov) => { S.ov = ov; }, () => {}); // the models it can run now
    going = now;
    const auto = h('input', { type: 'checkbox', checked: d.auto, onchange: async (e) => draw(await guard(() => api('clis', { method: 'PATCH', body: { auto: e.target.checked } }))) });
    box.replaceChildren(h('h3', {}, tr('Phần mềm của các agent')),
      ...d.list.map((c) => h('div', { class: 'cli-row' },
        h('span', { class: 'cli-name' }, h('strong', {}, c.label), ' ', c.version ?? ''),
        h('span', { class: 'hint', role: 'status' }, said(c)),
        c.newer && !c.locked && !c.state
          ? h('button', { type: 'button', class: 'btn', onclick: async () => draw(await guard(() => api(`clis/${c.id}`, { method: 'POST', body: {} }))) }, tf`Cập nhật lên ${c.newer}`) : null)),
      h('label', { class: 'check' }, auto, tr('Tự cập nhật khi không có lượt nào chạy')),
      h('p', { class: 'hint' }, tr('Model mới thường cần bản mới. Các chương trình này chỉ tự cập nhật khi mở trong terminal, còn ACVX chạy chúng ngầm. Nếu bản mới không chạy được, ACVX trả lại bản cũ.')));
    if (now) timer = setTimeout(async () => { draw(await api('clis').catch(() => null)); }, 2000);
  };
  guard(async () => draw(await api('clis?fresh=1')));
  cliPanel = { box, at: Date.now(), refresh: () => api('clis').then(draw, () => {}) };
  return box;
}

function settingsUpdates(body) {
  settingsAppUpdate(body);
  body.append(cliUpdates());
}

function settingsAppUpdate(body) {
  const U = window.acvxUpdates;
  if (!U) {
    body.append(h('section', {}, h('h3', {}, tr('Phiên bản đang dùng')),
      h('p', { class: 'hint' }, tr('Bạn đang mở ACVX trong trình duyệt. Chỉ ứng dụng desktop tự cập nhật được; tải bản mới tại trang phát hành.')),
      h('a', { class: 'btn', href: 'https://github.com/a365ngay/ACVX/releases/latest', target: '_blank', rel: 'noopener noreferrer' }, tr('Mở trang phát hành'))));
    return;
  }
  const card = h('div', { class: `update-card${U.available ? ' ready' : ''}` },
    h('div', {}, h('small', {}, tr('Phiên bản đang dùng')), h('strong', {}, U.current)),
    U.available ? h('div', {}, h('small', {}, tr('Đã có bản mới')), h('strong', {}, U.available)) : null);
  const action = U.busy
    ? h('p', { class: 'hint' }, tr('Đang tải bản cập nhật, xem tiến trình ở góc dưới bên phải.'))
    : U.available
      ? h('button', { type: 'button', class: 'btn primary update-go', onclick: U.check }, icon('arrowDown', { size: 15 }), h('span', {}, tr('Cập nhật ngay')))
      : h('button', { type: 'button', class: 'btn update-go', onclick: U.check }, icon('refresh', { size: 15 }), h('span', {}, tr('Kiểm tra cập nhật')));
  body.append(h('section', {}, card, action,
    h('p', { class: 'hint' }, tr('ACVX tự kiểm tra bản mới khi mở và mỗi 6 giờ. Bản cập nhật được kiểm tra chữ ký trước khi cài. Hãy lưu công việc trước khi cập nhật vì ACVX sẽ khởi động lại.'))));
}

/** The home screen's update button: shown only when the desktop app has a new version ready. */
export function syncUpdateButton() {
  const btn = $('#btn-update');
  if (!btn) return;
  const U = window.acvxUpdates;
  btn.hidden = !U?.available;
  if (btn.hidden) return;
  const label = U.busy ? tr('Đang cập nhật…') : tf`Cập nhật lên ${U.available}`;
  btn.querySelector('span').textContent = label;
  btn.title = U.busy ? tr('Đang tải bản cập nhật, xem tiến trình ở góc dưới bên phải.') : tf`Đang dùng ${U.current}. Bấm để tải và cài ${U.available}; ACVX sẽ khởi động lại.`;
  btn.disabled = Boolean(U.busy);
  btn.onclick = () => U.check();
}

/** Settings › Giao diện: palette, light/dark mode, accent, text size, density, motion. Saved per machine (localStorage). */
function settingsAppearance(body) {
  const T = window.acmTheme;
  if (!T) { body.append(h('p', { class: 'hint' }, tr('Không tải được bộ giao diện (theme.js).'))); return; }
  const draw = () => {
    const cur = T.read();
    const live = T.apply(cur);
    const radio = (label, checked, onpick, extra = {}, ...kids) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(checked), 'aria-label': label, onclick: onpick, ...extra,
    }, ...kids);
    const seg = (name, value, opts, key) => h('div', { class: 'theme-seg', role: 'radiogroup', 'aria-label': name },
      opts.map(([v, label]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(value === v), class: value === v ? 'on' : '', onclick: () => T.set({ [key]: v }) }, label)));
    const card = (t) => {
      t = { ...t, name: tr(t.name), note: tr(t.note) };
      const active = t.scheme === 'light' ? cur.light === t.id : cur.dark === t.id;
      const shown = live.theme === t.id;
      const [desk, panel, raised, ink, acc] = t.c;
      const bar = (bg, w) => { const b = h('b'); b.style.background = bg; b.style.width = w; return b; };
      const col = (bg, ...bars) => { const i = h('i', {}, ...bars); i.style.background = bg; return i; };
      const mini = h('span', { class: 'tc-mini', 'aria-hidden': 'true' },
        col(panel, bar(acc, '80%'), bar(raised, '90%'), bar(raised, '70%'), bar(raised, '60%')),
        col(desk, bar(raised, '55%'), bar(ink, '75%'), bar(raised, '90%'), bar(raised, '40%')),
        col(panel, bar(ink, '60%'), bar(acc, '85%'), bar(raised, '70%')));
      mini.style.borderColor = raised;
      return radio(`${t.name} (${t.scheme === 'light' ? tr('sáng') : tr('tối')})`, active, () => {
        const patch = t.scheme === 'light' ? { light: t.id } : { dark: t.id };
        if (cur.mode !== 'system') patch.mode = t.scheme; // picking a palette shows it right away
        T.set(patch);
      }, { class: 'theme-card', title: `${t.name} · ${t.note}` },
      mini, h('span', { class: 'tc-name' }, h('span', { class: 'tc-title' }, active ? icon('check', { size: 13 }) : null, t.name),
        h('small', {}, `${t.scheme === 'light' ? tr('Sáng') : tr('Tối')}${shown ? ' · ' + tr('đang hiện') : ''}`)));
    };
    const swatch = (a) => {
      a = { ...a, name: tr(a.name) };
      const b = radio(a.name, cur.accent === a.id, () => T.set({ accent: a.id }), { class: `swatch${a.id === 'auto' ? ' auto' : ''}`, title: a.name });
      if (a.c) b.style.background = a.c;
      return b;
    };
    const size = h('input', { type: 'range', min: '12', max: '17', step: '1', value: String(cur.size), 'aria-label': tr('Cỡ chữ') });
    const sizeOut = h('span', { class: 'mono' }, `${cur.size}px`);
    size.addEventListener('input', () => { sizeOut.textContent = `${size.value}px`; T.set({ size: Number(size.value) }, { quiet: true }); });
    body.replaceChildren(
      h('section', { class: 'theme-section' }, h('h3', {}, tr('Ngôn ngữ')), languagePicker(h, app.changeLanguage)),
      h('section', { class: 'theme-section' }, h('h3', {}, tr('Chế độ')),
        seg(tr('Chế độ sáng tối'), cur.mode, [['system', tr('Theo hệ thống')], ['dark', tr('Tối')], ['light', tr('Sáng')]], 'mode'),
        h('p', { class: 'hint' }, cur.mode === 'system' ? tr('Tự đổi giữa chủ đề tối và sáng bên dưới theo cài đặt hệ thống.') : tr('Chọn "Theo hệ thống" để tự đổi theo hệ điều hành.'))),
      h('section', { class: 'theme-section' }, h('h3', {}, tr('Chủ đề')),
        h('p', { class: 'hint' }, tr('Chọn một chủ đề tối và một chủ đề sáng; chế độ ở trên quyết định cái nào đang hiện.')),
        h('div', { class: 'theme-grid', role: 'group', 'aria-label': tr('Chủ đề') }, T.THEMES.map(card))),
      h('section', { class: 'theme-section' }, h('h3', {}, tr('Màu nhấn')),
        h('div', { class: 'theme-row', role: 'radiogroup', 'aria-label': tr('Màu nhấn') }, T.ACCENTS.map(swatch),
          h('span', { class: 'hint' }, tr(T.ACCENTS.find((a) => a.id === cur.accent)?.name ?? '')))),
      h('section', { class: 'theme-section' }, h('h3', {}, tr('Cỡ chữ & mật độ')),
        h('div', { class: 'theme-row' }, size, sizeOut),
        seg(tr('Mật độ'), cur.density, [['compact', tr('Gọn')], ['normal', tr('Vừa')], ['comfy', tr('Thoáng')]], 'density')),
      h('section', { class: 'theme-section' }, h('h3', {}, tr('Chuyển động')),
        seg(tr('Chuyển động'), cur.motion, [['system', tr('Theo hệ thống')], ['full', tr('Đầy đủ')], ['reduce', tr('Giảm')]], 'motion'),
        h('p', { class: 'hint' }, tr('Giảm: tắt hiệu ứng trượt / mờ dần, hợp với máy yếu hoặc điều khiển từ xa.'))),
      h('div', {}, h('button', { type: 'button', class: 'btn small', onclick: () => T.set({ ...T.DEFAULTS }) }, tr('Về mặc định'))));
  };
  draw();
}

function settingsAccounts(body, tools) {
  const ov = S.ov;
  tools.append(h('button', { class: 'btn small with-icon', id: 'btn-quota', type: 'button', onclick: refreshQuota }, icon('refresh', { size: 13 }), h('span', {}, tr('Làm mới quota'))));
  body.append(h('section', {},
    h('div', { class: 'acct-head' },
      h('div', {}, h('h3', {}, tr('Quota từng tài khoản')), h('p', { id: 'accounts-summary', class: 'hint acct-summary', role: 'status' })),
      h('div', { id: 'acct-add-slot' })),
    h('div', { id: 'accounts', class: 'acct-grid' })));
  renderAccounts();
  const keep = h('input', { type: 'checkbox', checked: Boolean(ov.quotaHistory), onchange: () => { keep.disabled = true; saveHistory(keep.checked); } });
  body.append(h('section', {}, h('h3', {}, tr('Lịch sử quota')),
    h('label', { class: 'check' }, keep, tr('Lưu lịch sử quota trên máy')),
    h('p', { class: 'hint' }, tr(HISTORY_SCOPE)),
    h('button', { type: 'button', class: 'btn small ghost', onclick: async () => {
      if (await askYes(tr('Xoá lịch sử quota đã lưu của mọi tài khoản? Không lấy lại được.'))) guard(async () => { S.ov = await api('quota-history', { method: 'DELETE' }); toast(tr('Đã xoá lịch sử quota')); renderSettings(); });
    } }, tr('Xoá lịch sử quota'))));
  settingsPlatforms(body);
  const seal = h('input', { type: 'checkbox', checked: Boolean(ov.secretStore), onchange: async () => {
    seal.disabled = true;
    await guard(async () => { S.ov = await api('secret-store', { method: 'PUT', body: { on: seal.checked } }); if (S.ov.keyProblems) throw new Error(tf`Nhập lại API key cho tài khoản này: ${S.ov.keyProblems}`); toast(tr('Đã chuyển API key')); });
    renderSettings();
  } });
  body.append(h('section', {}, h('h3', {}, tr('Nơi cất API key')),
    h('label', { class: 'check' }, seal, tr('Cất trong kho bí mật của hệ điều hành')),
    h('p', { class: 'hint' }, tr('Windows DPAPI, macOS Keychain hoặc keyring của Linux. Bật thì bản sao thư mục ACVX không mở được key; tắt thì key trở lại file chỉ mình bạn đọc được. Chuyển máy phải nhập lại key, như trước giờ.')),
    ov.keysInFiles?.length ? h('p', { class: 'hint warn', role: 'status' }, tf`Chưa đưa vào kho được, key vẫn nằm trong file: ${ov.keysInFiles.join(', ')}`) : null));
  settingsGuarantees(body);
  body.append(h('details', { class: 'fs-adv', open: S.acctCfgOpen ?? true, ontoggle: (e) => { S.acctCfgOpen = e.target.open; } },
    h('summary', {}, h('h3', { style: 'display:inline' }, tr('Cấu hình tài khoản')), h('span', { class: 'hint' }, tr(' · ưu tiên, model, effort, bật/tắt, gỡ'))),
    h('table', { class: 't' },
      h('tr', {}, h('th', {}, tr('Tên')), h('th', {}, tr('Ưu tiên')), h('th', {}, 'Model'), h('th', {}, 'Effort'), h('th', {}, tr('Bật')), h('th', {}, '')),
      ...ov.profiles.map((p) => {
        const path = `profiles/${encodeURIComponent(p.name)}`;
        const prio = h('input', { type: 'number', value: p.priority, style: 'width:70px' });
        prio.addEventListener('change', () => patchAndRefresh(path, { priority: Number(prio.value) }));
        const model = modelSelect(p.provider, p.model, (v) => patchAndRefresh(path, { model: v }), tr('theo nền tảng'));
        const on = h('input', { type: 'checkbox', checked: p.enabled, 'aria-label': tf`Bật ${p.name}` });
        on.addEventListener('change', () => patchAndRefresh(path, { enabled: on.checked }));
        return h('tr', {},
          h('td', {}, h('span', { class: 'sub' }, h('i', { class: dotOf(p), title: p.kindLabel ?? '' }), p.name, renameButton(p.name))),
          h('td', {}, prio), h('td', {}, model),
          h('td', {}, effortSelect(p.provider, p.effort, (v) => patchAndRefresh(path, { effort: v }), tr('theo nền tảng'), p.model ?? ov.providers[p.provider]?.model)),
          h('td', {}, on),
          h('td', {}, p.base ? h('span', { class: 'hint', title: tr('Tài khoản gốc (~/.claude, ~/.codex, ~/.gemini)') }, tr('gốc')) : h('button', {
            class: 'btn small ghost',
            onclick: async () => { if (await askYes(tf`Gỡ ${p.name} khỏi ACVX? Lịch sử chung không bị xoá; thư mục đăng nhập vẫn còn ở ~/.acm/profiles/${p.name}.`)) guard(async () => {
              const key = p.hasKey && await askYes(tf`Xoá luôn API key đã lưu của ${p.name}?\n\nOK: xoá key khỏi máy này, không lấy lại được. Huỷ: chỉ gỡ tài khoản, key vẫn còn.`);
              S.ov = await api(key ? `${path}?key=delete` : path, { method: 'DELETE' }); await refreshChat();
            }); },
          }, tr('Gỡ'))));
      }))));
}

function settingsPlatforms(body) {
  const ov = S.ov;
  body.append(h('section', {},
    h('h3', {}, tr('Nền tảng · mặc định')),
    h('table', { class: 't' },
      h('tr', {}, h('th', {}, tr('Nền tảng')), h('th', {}, 'Model'), h('th', {}, 'Effort')),
      ...Object.entries(ov.providers).map(([id, p]) => {
        const model = modelSelect(id, p.model, (v) => patchAndRefresh(`providers/${id}`, { model: v }), tr('mặc định của CLI'));
        return h('tr', {}, h('td', {}, h('span', { class: 'sub' }, h('i', { class: `dot ${id}` }), p.label)), h('td', {}, model),
          h('td', {}, effortSelect(id, p.effort, (v) => patchAndRefresh(`providers/${id}`, { effort: v }), tr('mặc định của CLI'), p.model)));
      })),
    h('p', { class: 'hint' }, tr('Dùng khi tài khoản và chat không chọn riêng. Đổi cho từng chat ở nút chọn model cạnh ô nhắn.')),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: Boolean(ov.providers.codex?.askApproval), onchange: (e) => patchAndRefresh('providers/codex', { askApproval: e.target.checked }) }), tr('Codex hỏi xin quyền ngay trong chat (thử nghiệm)')),
    h('p', { class: 'hint' }, tr('Chế độ "Hỏi trước": hỏi trước khi sửa file và chạy lệnh, trừ lệnh đọc mà Codex coi là vô hại. Chế độ "Tự sửa file": tự làm trong sandbox, chỉ hỏi khi cần ra ngoài. Chat Codex có trình duyệt chưa hỏi được. Không ai trả lời trong 30 phút thì coi như từ chối.'))));
}

/** What each permission mode really guarantees, per platform: asked, refused, or stopped by a sandbox. */
function settingsGuarantees(body) {
  const modes = permissionOptions();
  const section = h('section', { class: 'guarantees' });
  const draw = (mode) => section.replaceChildren(
    h('h3', {}, tr('Mức bảo đảm quyền')),
    h('p', { class: 'hint' }, tr('Cùng một chế độ, mỗi agent bị chặn theo cách khác nhau. Chọn chế độ để so sánh.')),
    h('div', { class: 'seg', role: 'group', 'aria-label': tr('Chế độ quyền') }, ...modes.map((m) =>
      h('button', { type: 'button', 'aria-pressed': String(m === mode), class: m === mode ? 'on' : '', onclick: () => { S.guaranteeMode = m.id; draw(m); section.querySelector('.seg .on').focus(); } }, m.label))),
    h('table', { class: 't' }, Object.entries(S.ov.providers).map(([id, p]) => {
      const g = guaranteeOf(id, mode.id);
      return g && h('tr', {}, h('th', { scope: 'row' }, h('span', { class: 'sub' }, h('i', { class: `dot ${id}` }), p.label)),
        h('td', {}, h('span', { class: `guarantee ${g[0][0]}` }, g[0][1])), h('td', {}, g[1]));
    })),
    h('p', { class: 'hint' }, tr('Sandbox do hệ điều hành chặn; các cách khác dựa vào CLI tự giữ quy tắc. Công cụ MCP chạy ngoài sandbox.')));
  draw(modes.find((m) => m.id === S.guaranteeMode) ?? modes[1]);
  body.append(section);
}

function settingsPool(body) {
  const ov = S.ov;
  // Pool
  const pool = ov.pool;
  const seg = h('div', { class: 'seg' }, ...[
    ['priority', tr('Theo ưu tiên'), tr('Dùng theo thứ tự ưu tiên của tài khoản')],
    ['least-used', tr('Ít dùng nhất'), tr('Tài khoản còn nhiều % quota nhất trước')],
    ['reset-soon', tr('Sắp reset trước'), tr('Tài khoản còn nhiều quota mà sắp reset (quota tuần) dùng trước, để không bỏ phí')],
  ].map(([v, l, t]) =>
    h('button', { type: 'button', title: t, class: pool.strategy === v ? 'on' : '', onclick: () => patchAndRefresh('pool', { strategy: v }) }, l)));
  const check = (key, label) => {
    const el = h('input', { type: 'checkbox', checked: pool[key] });
    el.addEventListener('change', () => patchAndRefresh('pool', { [key]: el.checked }));
    return h('label', { class: 'check' }, el, label);
  };
  // kept as the used share it is reached at, shown as what is left, like every quota on this page
  const switchAt = h('input', { type: 'number', min: 0, max: 99, value: 100 - pool.switchAtPercent, style: 'width:80px' });
  switchAt.addEventListener('change', () => {
    const left = switchAt.value.trim() === '' ? NaN : Number(switchAt.value);
    if (Number.isFinite(left)) patchAndRefresh('pool', { switchAtPercent: 100 - Math.min(99, Math.max(0, left)) });
    else switchAt.value = String(100 - pool.switchAtPercent);
  });
  const cooldown = h('input', { type: 'number', min: 1, value: pool.defaultCooldownMinutes, style: 'width:80px' });
  cooldown.addEventListener('change', () => patchAndRefresh('pool', { defaultCooldownMinutes: Number(cooldown.value) }));
  body.append(h('section', {},
    h('h3', {}, tr('Điều phối')),
    h('div', { style: 'display:grid;gap:10px' },
      h('div', { class: 'row', style: 'justify-content:flex-start' }, h('span', { class: 'hint', style: 'flex:none' }, tr('Chọn tài khoản')), h('span', { style: 'flex:none' }, seg)),
      check('preferSameProvider', tr('Thử hết tài khoản cùng nền tảng trước khi đổi nền tảng')),
      check('crossProvider', tr('Cho phép chuyển Claude ↔ Codex')),
      check('autoContinue', tr('Khi mọi tài khoản hết quota: chờ rồi tự chạy tiếp')),
      pool.autoContinue ? check('keepAwake', tr('Giữ máy không ngủ khi agent đang chạy hoặc chờ quota')) : null,
      pool.autoContinue ? h('p', { class: 'hint' }, tr('ACVX và máy tính phải mở; gập máy tính xách tay vẫn có thể làm máy ngủ. Lượt nhóm, bước của quy trình và lượt có bước chưa rõ kết quả vẫn chờ bạn.')) : null,
      h('details', { class: 'fs-adv', open: Boolean(S.poolAdvOpen), ontoggle: (e) => { S.poolAdvOpen = e.target.open; } },
        h('summary', {}, h('b', {}, tr('Nâng cao')), h('span', { class: 'hint' }, tf` · bỏ qua khi còn ≤ ${100 - pool.switchAtPercent}%, nghỉ ${pool.defaultCooldownMinutes} phút`)),
        h('div', { style: 'display:grid;gap:10px;padding-top:8px' },
      h('label', { class: 'check' }, tr('Bỏ qua tài khoản khi quota còn ≤'), switchAt, '%'),
      h('label', { class: 'check' }, tr('Nghỉ mặc định khi không rõ giờ reset'), cooldown, tr('phút')),
      h('div', {}, h('button', { class: 'btn small', onclick: () => guard(async () => { S.ov = await api('reset', { method: 'POST', body: {} }); toast(tr('Đã reset mọi tài khoản')); await refreshChat(); }) }, tr('Reset mọi tài khoản'))))))));
}

const teamModes = () => [
  ['off', tr('Luôn 1 agent'), tr('Mỗi tin chỉ một agent làm, như chat thường')],
  ['auto', tr('Tự quyết theo từng tin'), tr('Agent lập kế hoạch xem trước: câu hỏi hay việc nhỏ thì một agent làm, việc lớn thì cả nhóm làm song song')],
  ['always', tr('Luôn chạy nhóm'), tr('Mọi tin đều chạy thành nhóm: lập kế hoạch, làm song song, review')],
];

/** Settings: when chats run as an agent team, the default team, and every team: how it works, its setup. */
function settingsTeam(body) {
  const team = S.ov.team ?? { mode: 'off', preset: 'default' };
  const seg = h('div', { class: 'seg', style: 'flex-wrap:wrap', role: 'group', 'aria-label': tr('Chế độ nhóm agent') }, ...teamModes().map(([v, l, t]) =>
    h('button', { type: 'button', title: t, 'aria-pressed': String(team.mode === v), class: team.mode === v ? 'on' : '', onclick: () => patchAndRefresh('team', { mode: v }) }, l)));
  const presetSel = h('select', { 'aria-label': tr('Nhóm mặc định'), onchange: (e) => patchAndRefresh('team', { preset: e.target.value }) },
    h('option', { value: team.preset }, tr('Đang tải nhóm…')));
  const groups = h('div', { class: 'team-groups' }, h('p', { class: 'hint' }, tr('Đang tải nhóm…')));
  const copies = h('div', {}, h('p', { class: 'hint' }, tr('Đang tải…')));
  body.append(h('section', {},
    h('h3', {}, tr('Nhóm agent')),
    h('div', { style: 'display:grid;gap:10px' },
      h('div', { class: 'row', style: 'justify-content:flex-start;flex-wrap:wrap' }, h('span', { class: 'hint', style: 'flex:none' }, tr('Khi nào chạy nhóm')), h('span', { style: 'min-width:0' }, seg)),
      h('p', { class: 'hint' }, teamModes().find(([v]) => v === team.mode)?.[2] ?? ''),
      h('label', { class: 'field' }, tr('Nhóm mặc định cho chat chưa tự chọn'), presetSel),
      h('p', { class: 'hint' }, tr('Mỗi chat chỉ chọn tên nhóm trong khung Chat này. Chat đã chọn một nhóm thì chạy theo "Khi nào chạy nhóm" ở trên; nếu đang là "Luôn 1 agent" thì chat đó tự quyết theo từng tin. Một tin bắt đầu bằng /team luôn chạy nhóm, /solo luôn chỉ 1 agent.')))),
    h('section', {},
      h('h3', {}, tr('Các nhóm')),
      h('p', { class: 'hint' }, tr('Mở một nhóm để xem nó làm việc thế nào. Nhóm có sẵn không sửa được: nhân bản rồi sửa bản của bạn. Sửa nhóm thì mọi chat đang dùng nhóm đó đổi theo.')),
      groups),
    h('section', {},
      h('h3', {}, tr('Bản sao dự án còn giữ lại')),
      h('p', { class: 'hint' }, tr('Khi không chọn được giữa hai cách làm, hoặc thay đổi không gộp được vào dự án, nhóm giữ lại bản sao đang làm để bạn xem. ACVX không tự xoá.')),
      copies));
  renderTeamCopies(copies);
  (async () => {
    S.presets ??= (await api('team-presets')).presets;
    presetSel.replaceChildren(...S.presets.map((p) => h('option', { value: p.id, selected: p.id === team.preset }, `${p.builtin ? '' : '★ '}${presetName(p)}`)));
    renderTeamGroups(groups, team);
  })().catch((e) => groups.replaceChildren(h('p', { class: 'hint' }, tf`Không tải được nhóm: ${e.message}`)));
}

function renderTeamGroups(box, global) {
  // re-render keeping the scroll place: each change saves at once
  const reload = async (r, focus) => {
    S.presets = r.presets;
    if (focus !== undefined) S.teamFocus = focus;
    const sc = $('#settings-body').scrollTop;
    renderSettings();
    $('#settings-body').scrollTop = sc;
    await refreshChat();
  };
  const copy = (p, suggest = tf`${p.name} (bản của tôi)`) => guard(async () => {
    const name = await askText(tr('Tên nhóm mới:'), suggest);
    if (!name?.trim()) return;
    const r = await api('team-presets', { method: 'POST', body: { name, team: p.team } });
    toast(tf`Đã tạo nhóm "${r.preset.name}"`);
    await reload(r, r.preset.id);
  });
  const update = (p, patch) => guard(async () => reload(await api(`team-presets/${encodeURIComponent(p.id)}`, { method: 'PUT', body: patch }), p.id));
  const remove = (p) => guard(async () => {
    if (!await askYes(tf`Xoá nhóm "${p.name}"? Chat đang dùng nhóm này sẽ quay về nhóm mặc định.`)) return;
    await reload(await api(`team-presets/${encodeURIComponent(p.id)}`, { method: 'DELETE' }), null);
  });
  const def = S.presets.find((p) => p.id === 'default') ?? S.presets[0];
  box.replaceChildren(...S.presets.map((p) => {
    const open = S.teamFocus === p.id;
    const d = h('details', { class: 'team-group', open },
      h('summary', {},
        h('b', {}, presetName(p)),
        h('span', { class: 'pill' }, p.builtin ? tr('có sẵn') : tr('của bạn')),
        p.id === global.preset ? h('span', { class: 'pill' }, tr('mặc định')) : null),
      h('div', { class: 'team-group-body' },
        teamFlow(p.team, p.builtin),
        p.builtin
          ? null
          : h('details', { class: 'team-edit', open: S.teamEditOpen === p.id, ontoggle: (e) => { S.teamEditOpen = e.target.open ? p.id : null; } }, h('summary', {}, tr('Sửa nhóm')),
            h('label', { class: 'field' }, tr('Tên nhóm'), h('input', { type: 'text', value: p.name, onchange: (e) => update(p, { name: e.target.value }) })),
            teamEditor(p.team, (next) => update(p, { team: next }))),
        h('div', { class: 'acct-actions' },
          h('button', { type: 'button', class: 'btn small', onclick: () => copy(p) }, p.builtin ? tr('Nhân bản để sửa') : tr('Nhân bản')),
          p.builtin ? null : h('button', { type: 'button', class: 'btn small ghost', onclick: () => remove(p) }, tr('Xoá nhóm')))));
    d.addEventListener('toggle', () => { if (d.open) S.teamFocus = p.id; else if (S.teamFocus === p.id) S.teamFocus = null; });
    if (open) requestAnimationFrame(() => d.scrollIntoView({ block: 'nearest' }));
    return d;
  }), h('div', {}, h('button', { type: 'button', class: 'btn small', onclick: () => copy(def, tr('Nhóm mới')) }, tr('+ Tạo nhóm mới'))));
}

function settingsLibrary(body) {
  const ov = S.ov;
  // Library: skills + MCP already installed, shared across platforms and accounts
  const libBox = h('div', {}, h('span', { class: 'hint' }, tr('Đang quét skill và MCP đã cài…')));
  body.append(h('section', {}, h('h3', {}, tr('Kho skill & MCP · dùng lại cái đã cài')), libBox));
  loadLibrary(libBox);

  // MCP
  // [preset, label, what you are asked first]. The desktop ones hand an agent this machine's screen, so they ask.
  const onMac = ov.mac ? `\n\n${tr('Trên máy Mac: lần đầu agent dùng, macOS hỏi bạn quyền ghi màn hình (Screen Recording) và, để điều khiển, quyền Accessibility cho ACVX. Bật trong System Settings → Privacy & Security.')}` : '';
  const presets = [['chrome', 'Chrome DevTools'], ['playwright', 'Playwright (CDP)'], ['codex-agent', tr('Codex làm tool cho Claude')], ['claude-agent', tr('Claude làm tool cho Codex')],
    ...(ov.desktopPreset ? [
      ['desktop', tr('Điều khiển desktop'), tr('Cho Claude nhìn màn hình và điều khiển chuột, bàn phím của máy này?\n\nÁp cho mọi tài khoản Claude. ACVX hỏi bạn trước từng thao tác, trừ khi chat đang ở mức Toàn quyền hoặc bạn đã chọn Luôn cho phép trong chat đó; xem và điều khiển được nhớ riêng. Codex không được thêm ở đây vì Codex thao tác mà không hỏi từng bước; muốn Codex xem màn hình, hãy chọn Chỉ xem desktop. Bấm Gỡ ở bảng này thì agent đang chạy cũng không dùng tiếp được.') + onMac],
      ['desktop-view', tr('Chỉ xem desktop'), tr('Cho agent chụp màn hình và xem danh sách cửa sổ của máy này?\n\nẢnh chụp gồm mọi thứ đang hiện trên màn hình, kể cả cửa sổ ngoài dự án, và được gửi cho AI như nội dung chat. Agent không bấm hay gõ được. Áp cho mọi tài khoản Claude và Codex; Codex chụp mà không hỏi từng lần. Bấm Gỡ ở bảng này thì agent đang chạy cũng không dùng tiếp được.') + onMac],
    ] : [])];
  // both desktop presets add the one server "desktop"; a server of yours named desktop-… is not it
  const added = (n) => ov.mcp.some((s) => (n.startsWith('desktop') ? s.name === 'desktop' : s.name.startsWith(n === 'chrome' ? 'chrome-devtools' : n === 'playwright' ? 'playwright' : n)));
  body.append(h('section', {},
    h('h3', {}, tr('MCP · áp cho mọi tài khoản')),
    ov.mcp.length
      ? h('table', { class: 't' }, h('tr', {}, h('th', {}, tr('Tên')), h('th', {}, tr('Lệnh')), h('th', {}, 'Cho'), h('th', {}, '')),
        ...ov.mcp.map((s) => h('tr', {},
          h('td', {}, s.name),
          h('td', { class: 'mono' }, s.url ?? [s.command, ...(s.args ?? [])].join(' ').slice(0, 70)),
          h('td', {}, (s.targets ?? []).join(', '), s.imported ? h('span', { class: 'hint' }, tf` (lấy từ ${s.origin})`) : null, s.enabled === false ? h('span', { class: 'hint' }, tr(' · tắt')) : null),
          h('td', {}, h('button', { class: 'btn small ghost', onclick: async () => { if (await askYes(tf`Gỡ MCP ${s.name} khỏi mọi tài khoản?`)) guard(async () => { S.ov = await api(`mcp/${encodeURIComponent(s.name)}`, { method: 'DELETE' }); renderSettings(); }); } }, tr('Gỡ'))))))
      : h('p', { class: 'hint' }, tr('Chưa có MCP nào do ACVX quản lý. MCP bạn tự cài vẫn giữ nguyên.')),
    ov.desktopMissing ? h('p', { class: 'hint' }, serverText(ov.desktopMissing)) : null,
    h('div', { class: 'acct-actions', style: 'margin-top:8px' },
      ...presets.filter(([n]) => !added(n)).map(([n, l, ask]) =>
        h('button', { class: 'btn small', onclick: () => guard(async () => { if (ask && !await askYes(ask)) return; S.ov = await api('mcp/preset', { method: 'POST', body: { name: n, ...(ask ? { confirm: n } : {}) } }); toast(tf`Đã thêm ${l}`); renderSettings(); }) }, `+ ${l}`)),
      h('button', { class: 'btn small ghost', onclick: () => guard(async () => { S.ov = await api('mcp/sync', { method: 'POST' }); toast(tr('Đã đồng bộ MCP')); }) }, tr('Đồng bộ lại')))));
}

function settingsBrowsers(body) {
  // Browsers agents can drive
  const bBox = h('div', {}, h('p', { class: 'hint' }, tr('Đang kiểm tra…')));
  body.append(h('section', {},
    h('h3', {}, tr('Trình duyệt cho agent điều khiển')),
    h('p', { class: 'hint' }, tr('"Chrome/Edge của bạn" là trình duyệt bạn dùng hằng ngày, đã đăng nhập sẵn: bật "Remote debugging" một lần trong trang inspect, rồi mỗi lần ACVX hoặc agent nối vào thì trình duyệt hỏi bạn cho phép. Hồ sơ riêng của ACVX là cửa sổ tách biệt, đăng nhập web một lần trong đó là giữ. Chọn trình duyệt cho từng chat ở nút cạnh ô nhập.')),
    bBox));
  renderBrowserSettings(bBox);
}

export function settingsHistory(body) {
  const ov = S.ov;
  // Shared history
  const stats = ov.index?.stats ?? [];
  body.append(h('section', {},
    h('h3', {}, tr('Lịch sử chung')),
    h('p', { class: 'hint mono' }, ov.hub),
    h('p', { class: 'hint' }, stats.length ? stats.map((s) => tf`${s.provider}: ${s.sessions.toLocaleString(locale())} phiên, ${Number(s.messages).toLocaleString(locale())} tin`).join(' · ') : tr('Chưa index.'), tr(' Cập nhật chỉ mục: '), h('code', { class: 'mono' }, 'acm index'))));
}

const getLevel = () => ({
  error: ['bad', tr('Cần cài lại')],
  action: ['warn', tr('Cần bạn làm')],
  warn: ['warn', tr('Lưu ý')],
  skip: ['mute', tr('Không chép')],
  info: ['mute', tr('Ghi chú')],
});

async function loadLibrary(box, report) {
  let r = report;
  if (!r) {
    try { r = await api('library'); } catch (e) { box.replaceChildren(h('p', { class: 'hint' }, e.message)); return; }
  }
  const all = [...r.skills.map((i) => ({ ...i, type: 'skill' })), ...r.mcp.map((i) => ({ ...i, type: 'mcp' }))];
  const issues = all.filter((i) => i.problems.some((p) => p.level !== 'info'));
  const mark = (on) => h('span', { class: on ? 'ok' : 'hint' }, on ? '✓' : '·');
  const showGemini = S.ov?.profiles?.some(p => p.provider === 'gemini');
  const tableOf = (items, type) => h('table', { class: 't lib' },
    h('tr', {}, h('th', {}, tr('Tên')), h('th', {}, 'Claude'), h('th', {}, 'Codex'), showGemini ? h('th', {}, 'Gemini') : null, h('th', {}, '')),
    ...items.map((i) => h('tr', { title: i.description ?? i.summary ?? '' },
      h('td', {}, i.name, type === 'mcp' ? h('span', { class: 'hint' }, ` · ${i.summary}`) : null),
      h('td', {}, mark(i.platforms.claude)), h('td', {}, mark(i.platforms.codex)), showGemini ? h('td', {}, mark(i.platforms.gemini)) : null,
      h('td', {}, i.canShare ? h('span', { class: 'pill' }, `→ ${i.missing.join(', ')}`) : i.sharedByAcm ? h('span', { class: 'hint' }, tr('ACVX đã chia sẻ')) : null,
        i.ignored ? h('button', { class: 'btn small ghost', onclick: () => guard(async () => { await loadLibrary(box, await api('library/unignore', { method: 'POST', body: { name: i.name } })); }) }, tr('Dùng lại')) : null,
        ...i.problems.filter((p) => p.level !== 'info').map((p) => h('span', { class: `lvl ${getLevel()[p.level]?.[0] ?? ''}`, title: p.text }, getLevel()[p.level]?.[1] ?? p.level))))));
  const auto = h('input', { type: 'checkbox', checked: r.auto, onchange: (e) => guard(async () => { await api('library/auto', { method: 'POST', body: { on: e.target.checked } }); toast(e.target.checked ? tr('Sẽ tự dùng chung khi setup') : tr('Đã tắt tự dùng chung')); }) });
  box.replaceChildren(
    h('p', { class: 'hint' }, tf`${r.counts.skills} skill, ${r.counts.mcp} MCP đã cài trên máy. `,
      r.counts.toShare ? h('b', {}, tf`${r.counts.toShare} mục chưa dùng được ở nền tảng kia.`) : tr('Mọi mục dùng được đã có ở cả hai nền tảng.'),
      tr(' Skill được liên kết (không chép, không cài lại) vào thư mục skill chung; MCP được thêm cho mọi tài khoản.')),
    h('div', { class: 'acct-actions' },
      h('button', { class: 'btn small primary', disabled: !r.counts.toShare, onclick: () => guard(async () => {
        const res = await api('library/apply', { method: 'POST' });
        toast(tf`Đã dùng chung ${res.skills.length} skill, ${res.mcp.length} MCP${res.failed.length ? tf` · ${res.failed.length} lỗi` : ''}`);
        S.ov = await api('overview');
        renderSettings();
      }) }, tr('Dùng chung ngay')),
      h('button', { class: 'btn small ghost', onclick: async () => { if (await askYes(tr('Gỡ các liên kết skill và MCP mà ACVX đã chia sẻ? Bản gốc trong Claude/Codex không bị đụng.'))) guard(async () => { const res = await api('library/undo', { method: 'POST' }); toast(tf`Đã gỡ ${res.skills} skill, ${res.mcp} MCP`); S.ov = await api('overview'); renderSettings(); }); } }, tr('Gỡ phần ACVX đã chia sẻ')),
      h('label', { class: 'check small' }, auto, tr(' Tự làm khi setup / thêm tài khoản / mở app'))),
    issues.length ? h('div', { class: 'lib-issues' },
      h('h4', {}, tf`Cần xem (${issues.length})`),
      ...issues.map((i) => h('div', { class: 'lib-issue' },
        h('b', {}, `${i.type === 'mcp' ? 'MCP' : 'Skill'} ${i.name}`),
        ...i.problems.filter((p) => p.level !== 'info').map((p) => h('div', {}, h('span', { class: `lvl ${getLevel()[p.level]?.[0] ?? ''}` }, getLevel()[p.level]?.[1] ?? p.level), ' ', p.text))))) : null,
    h('details', {}, h('summary', {}, `Skill (${r.skills.length})`), tableOf(r.skills, 'skill')),
    h('details', {}, h('summary', {}, `MCP (${r.mcp.length})`), tableOf(r.mcp, 'mcp')));
}
