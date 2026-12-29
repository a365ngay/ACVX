/* Settings → Báo cáo: turns, tokens, cost and speed. */

import { S, $, h, api, app, guard, baseName } from './ui.js';
import { tr, tf, locale } from './i18n.js';

export const money = (n) => (n >= 100 ? `$${n.toFixed(0)}` : n >= 1 ? `$${n.toFixed(2)}` : n > 0 ? `$${n.toFixed(3)}` : '$0');
const hours = (ms) => (ms >= 3_600_000 ? tf`${(ms / 3_600_000).toFixed(1)} giờ` : tf`${Math.round(ms / 60_000)} phút`);

export const tokNum = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n ?? 0));
export const tok = (t) => (t?.total ? tokNum(t.total) : '—');
export const tokTitle = (t) => (t?.total ? tf`${Number(t.total).toLocaleString(locale())} token: ${Number(t.input).toLocaleString(locale())} vào, ${Number(t.cached).toLocaleString(locale())} đọc từ cache, ${Number(t.output).toLocaleString(locale())} ra` : '');

/** Where the time of a turn goes, per platform (turn-timing.mjs). */
function speedSection({ providers, keepDays, counts = {}, on = true, again }) {
  const sec = (v) => (v < 1000 ? `${v} ms` : `${(v / 1000).toFixed(v < 10_000 ? 1 : 0)} s`);
  const heads = [['prepare', tr('ACVX chuẩn bị')], ['start', tr('CLI khởi động')], ['wait', tr('Chờ chữ đầu')], ['show', tr('Hiện lên màn hình')], ['total', tr('Cả lượt')]];
  const why = { expired: tr('để lâu quá'), limit: tr('quá số phiên giữ sẵn'), changed: tr('đổi cài đặt, quyền hoặc công cụ'), 'session-changed': tr('phiên đổi từ nơi khác'), ended: tr('tiến trình đã dừng'), none: tr('ACVX vừa mở lại') };
  const cell = (p) => h('td', { class: 'num' }, p ? [sec(p.p50), h('span', { class: 'speed-slow' }, ` / ${sec(p.p95)}`)] : '—');
  const kept = ({ hits, could, cold }) => h('td', { class: 'num', title: Object.entries(cold).filter(([k]) => why[k]).map(([k, n]) => `${why[k]}: ${n}`).join('\n') }, could ? `${Math.round((hits / could) * 100)}% (${hits}/${could})` : '—');
  return h('section', { class: 'stats-sec' }, h('h3', {}, tr('Tốc độ từng lượt')),
    providers.length ? h('div', { class: 'speed-scroll' }, h('table', { class: 'stats-table' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Agent'), h('th', { class: 'num' }, tr('Lượt')), ...heads.map(([, t]) => h('th', { class: 'num' }, t)), h('th', { class: 'num' }, tr('Dùng lại phiên giữ sẵn')))),
      h('tbody', {}, providers.map((r) => h('tr', { title: r.skipped ? tf`Không tính vào tốc độ: ${r.skipped.failed} lỗi, ${r.skipped.stopped} bị dừng, ${r.skipped.switched} đổi tài khoản` : '' }, h('td', {}, h('i', { class: `dot ${r.provider}` }), ' ', S.ov?.providers?.[r.provider]?.label ?? r.provider), h('td', { class: 'num' }, String(r.turns)), ...heads.map(([k]) => cell(r.parts[k])), kept(r.warm)))))) : h('p', { class: 'hint' }, tr('Chưa có lượt nào trong khoảng này.')),
    h('p', { class: 'hint' }, tf`Mỗi ô: một nửa số lượt nhanh hơn số đầu, 95% nhanh hơn số sau. Chỉ đo lượt một agent, chỉ lưu trên máy này trong ${keepDays} ngày, không kèm nội dung, dự án hay tài khoản.`),
    counts['hint-shown'] ? h('p', { class: 'hint' }, tf`Gợi ý tin tiếp theo: hiện ${counts['hint-shown']}, bấm dùng ${counts['hint-tab'] ?? 0}, rồi gửi nguyên ${counts['hint-sent'] ?? 0}, sửa rồi gửi ${counts['hint-edited'] ?? 0}. Không bấm dùng: tự gõ gần giống ${counts['hint-typed'] ?? 0}, gửi tin khác ${counts['hint-dismissed'] ?? 0}.`) : null,
    h('div', { class: 'dialog-actions' },
      h('button', { type: 'button', class: 'btn small', onclick: () => guard(async () => { await api('timings', { method: 'POST', body: { measure: !on } }); again(); }) }, on ? tr('Ngừng đo') : tr('Bật đo')),
      h('button', { type: 'button', class: 'btn small', onclick: () => guard(async () => { await api('timings', { method: 'DELETE' }); again(); }) }, tr('Xoá số đo'))));
}

/** What ACVX puts into messages itself, by kind of turn. Estimated from the text: no CLI counts it apart. */
function addedSection(rows) {
  const names = { edit: tr('Sửa tệp'), look: tr('Đọc và chạy lệnh'), answer: tr('Chỉ trả lời') };
  const per = (r, k) => h('td', { class: 'num' }, r[k] ? tokNum(Math.round(r[k] / r.turns)) : '—');
  const all = (r) => r.notes + r.reminders + r.handoff + r.lessons;
  return h('section', { class: 'stats-sec' }, h('h3', {}, tr('Token ACVX thêm vào mỗi lượt (ước tính)')),
    h('div', { class: 'speed-scroll' }, h('table', { class: 'stats-table' },
      h('thead', {}, h('tr', {}, h('th', {}, tr('Loại lượt')), ...[tr('Lượt'), tr('Hướng dẫn'), tr('Nhắc checklist'), tr('Bàn giao ngữ cảnh'), tr('Bộ nhớ, bài học'), tr('So với token vào')].map((t) => h('th', { class: 'num' }, t)))),
      h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, names[r.kind]), h('td', { class: 'num' }, String(r.turns)), per(r, 'notes'), per(r, 'reminders'), per(r, 'handoff'), per(r, 'lessons'),
        h('td', { class: 'num' }, r.input ? `${((100 * all(r)) / r.turns / (r.input / r.inputTurns)).toFixed(1)}%` : '—')))))),
    h('p', { class: 'hint' }, tr('Trung bình mỗi lượt, chỉ tính lượt một agent từ bản 1.6.7. Phần ACVX thêm được ước tính từ độ dài văn bản; token vào là số CLI báo, gồm cả phần đọc từ cache.')));
}

/** Counts and versions for finding a fault: shown before anything is saved, and only saved by you. */
function diagnosticsSection() {
  const body = h('div', { hidden: true });
  const open = h('button', { type: 'button', class: 'btn small', 'aria-expanded': 'false', onclick: () => guard(async () => {
    if (body.hidden) {
      const d = await api('diagnostics');
      const text = JSON.stringify(d, null, 2);
      const { todo } = d;
      const keys = todo.keys.reentry + todo.keys.locked;
      const { chats } = todo.unconfirmed ? await api('unconfirmed') : { chats: [] };
      const save = () => {
        const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: 'acvx-diagnostics.json' });
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      };
      body.replaceChildren(...[
        todo.unconfirmed ? h('p', { class: 'hint warn' }, tf`${todo.unconfirmed} tin chưa rõ agent đã nhận: mở chat đó rồi chọn gửi lại hoặc bỏ.`) : null,
        chats.length ? h('div', { class: 'todo-chats' }, chats.map((c) => h('button', { type: 'button', class: 'btn small', onclick: () => app.showChat(c.id) }, c.title))) : null,
        keys ? h('p', { class: 'hint warn' }, tf`${keys} tài khoản cần nhập lại API key ở mục Tài khoản.`) : null,
        todo.copies ? h('p', { class: 'hint warn' }, tf`${todo.copies} bản sao nhóm agent để lại ở Nâng cao → Nhóm agent.`) : null,
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: d.exits.on, onchange: (e) => guard(() => api('diagnostics', { method: 'POST', body: { exits: e.target.checked } })) }), tr('Ghi lại cách máy chủ ACVX kết thúc')),
        h('p', { class: 'hint' }, tr('Chỉ lưu trên máy này, tối đa 7 ngày: lúc chạy, lúc dừng, mã thoát, loại lỗi. Không có nội dung chat hay đường dẫn. Không tự mở lại ACVX.')),
        h('pre', { class: 'tool-output', tabindex: '0', 'aria-label': tr('Bản chẩn đoán') }, text),
        h('button', { type: 'button', class: 'btn small', onclick: save }, tr('Lưu thành tệp'))].filter(Boolean));
    }
    body.hidden = !body.hidden;
    open.setAttribute('aria-expanded', String(!body.hidden));
  }) }, tr('Xem bản chẩn đoán'));
  return h('section', { class: 'stats-sec' }, h('h3', {}, tr('Chẩn đoán')),
    h('p', { class: 'hint' }, tr('Chỉ gồm số đếm và phiên bản, không có tin nhắn, key, đường dẫn hay tên tài khoản. Không tự gửi đi đâu.')), open, body);
}

export async function renderStats(box, days = 30) {
  S.statsDays = days;
  const [st, speed] = await Promise.all([guard(() => api(`stats?days=${days}`)), api(`timings?days=${days}`).catch(() => null)]);
  if (box.dataset.tab !== 'stats') return;
  if (!st) {
    box.replaceChildren(h('div', { class: 'fs-inner' }, h('p', { class: 'hint', role: 'alert' }, tr('Không tải được báo cáo. '),
      h('button', { type: 'button', class: 'btn small', onclick: () => { box.replaceChildren(h('p', { class: 'hint' }, tr('Đang tải…'))); renderStats(box, days); } }, tr('Thử lại')))));
    return;
  }
  st.byDay ??= [];
  const range = h('div', { class: 'seg', role: 'group', 'aria-label': tr('Khoảng thời gian') }, ...[7, 30, 90].map((d) =>
    h('button', { type: 'button', class: d === days ? 'on' : '', 'aria-pressed': d === days ? 'true' : 'false', onclick: () => renderStats(box, d) }, tf`${d} ngày`)));
  const tools = $('#settings-tools');
  if (S.setTab === 'stats') tools.replaceChildren(range);
  const tile = (label, value, title) => h('div', { class: 'stat-tile', ...(title ? { title } : {}) }, h('div', { class: 'stat-value' }, value), h('div', { class: 'stat-label' }, label));
  // one series, one hue: turns per day; each bar says its numbers on hover and to screen readers
  const max = Math.max(1, ...st.byDay.map((d) => d.turns));
  const dm = (date) => `${date.slice(8)}/${date.slice(5, 7)}`;
  const bars = h('div', { class: 'day-bars', role: 'list', 'aria-label': tr('Số lượt mỗi ngày') }, st.byDay.map((d) => {
    const label = tf`${dm(d.date)}: ${d.turns} lượt, ${tok(d.tokens)} token, ${money(d.cost)}`;
    return h('div', { class: 'day-col', role: 'listitem', title: label, 'aria-label': label },
      h('div', { class: 'day-bar', style: `height:${d.turns ? Math.max(4, Math.round((d.turns / max) * 100)) : 0}%` }));
  }));
  const axis = h('div', { class: 'day-axis' }, h('span', {}, st.byDay.length ? dm(st.byDay[0].date) : ''), h('span', {}, tf`cao nhất ${max} lượt/ngày`), h('span', {}, tr('hôm nay')));
  const table = (title, rows, first) => h('section', { class: 'stats-sec' }, h('h3', {}, title),
    rows.length ? h('table', { class: 'stats-table' },
      h('thead', {}, h('tr', {}, h('th', {}, first), h('th', { class: 'num' }, tr('Lượt')), h('th', { class: 'num' }, tr('Thời gian')), h('th', { class: 'num' }, 'Token'), h('th', { class: 'num' }, tr('Chi phí')))),
      h('tbody', {}, rows)) : h('p', { class: 'hint' }, tr('Chưa có lượt nào trong khoảng này.')));
  const row = (name, r) => h('tr', {}, h('td', {}, name), h('td', { class: 'num' }, String(r.turns)), h('td', { class: 'num' }, r.ms ? hours(r.ms) : '—'), h('td', { class: 'num', title: tokTitle(r.tokens) }, tok(r.tokens)), h('td', { class: 'num' }, money(r.cost)));
  box.replaceChildren(h('div', { class: 'fs-inner' },
    h('div', { class: 'stat-tiles' }, tile(tr('Lượt chạy'), String(st.totals.turns)), tile(tr('Thời gian agent làm'), hours(st.totals.ms)), tile(tr('Token đã dùng'), tok(st.totals.tokens), tokTitle(st.totals.tokens)), tile(tr('Chi phí quy đổi'), money(st.totals.cost)),
      tile(tr('Trung bình mỗi ngày'), tf`${(st.totals.turns / days).toFixed(1)} lượt`)),
    st.totals.tokens?.total ? h('p', { class: 'hint stat-split' }, tf`Token: ${tokNum(st.totals.tokens.input)} vào · ${tokNum(st.totals.tokens.cached)} đọc từ cache · ${tokNum(st.totals.tokens.output)} ra`) : null,
    st.totals.noTokens || st.totals.noCost ? h('p', { class: 'hint stat-split' }, tf`Tổng trên chỉ gồm số đã biết: ${st.totals.noTokens}/${st.totals.runs} lần chạy không có số token, ${st.totals.noCost}/${st.totals.runs} không có chi phí.`) : null,
    h('section', { class: 'stats-sec' }, h('h3', {}, tf`Số lượt mỗi ngày (${Math.min(days, 60)} ngày gần nhất)`), bars, axis),
    h('div', { class: 'stats-pair' },
      table(tr('Theo tài khoản'), st.byProfile.map((r) => row(h('span', {}, h('i', { class: `dot ${r.provider ?? ''}` }), ' ', r.profile), r)), tr('Tài khoản')),
      table(tr('Theo dự án'), st.byProject.map((r) => row(h('span', { title: r.cwd ?? '' }, r.name ?? baseName(r.cwd ?? r.key)), r)), tr('Dự án'))),
    st.added?.length ? addedSection(st.added) : null,
    speed ? speedSection({ ...speed, again: () => renderStats(box, days) }) : null,
    diagnosticsSection(),
    st.team?.runs ? h('p', { class: 'hint' }, tf`Nhóm agent: ${st.team.runs} lượt, ${st.team.passed} đạt, ${st.team.failed} còn điểm cần sửa, ${st.team.unverified} chưa kiểm chứng (${Math.round((100 * st.team.unverified) / st.team.runs)}%).`) : null,
    st.hints?.shown ? h('p', { class: 'hint' }, tf`Tin bạn gửi giống gợi ý: ${st.hints.used}/${st.hints.shown} (${Math.round((100 * st.hints.used) / st.hints.shown)}%), gồm cả khi bạn tự gõ.`) : null,
    h('p', { class: 'hint' }, tr('Chỉ tính các lượt chạy qua acm. Token là số CLI báo mỗi lượt (vào, đọc từ cache, ra); lượt lỗi, bị dừng và chạy lại ở tài khoản khác cũng được tính. Chi phí là giá API quy đổi mà Claude báo (gói đăng ký không bị tính thêm); Codex và Gemini không báo chi phí nên không có trong tổng. Lượt của nhóm agent tính theo từng tài khoản đã chạy.'))));
}
