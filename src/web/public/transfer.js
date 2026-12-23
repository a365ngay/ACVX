/* Settings → Dữ liệu & chuyển máy: export and import. */

import { S, $, app, h, api, toast, guard, fmtTime } from './ui.js';
import { tr, tf, locale } from './i18n.js';
import { icon } from './icons.js';
import { settingsCopies, settingsStorage } from './storage.js';

const fmtMB = (n) => `${(Number(n || 0) / 1024 / 1024).toLocaleString(locale(), { maximumFractionDigits: 1 })} MB`;

function xferState() {
  S.xfer ??= { exportPath: '', exportNative: false, fromDialog: false, importPath: '', info: null, map: [], importNative: true, job: null };
  return S.xfer;
}

/** Follow a running export/import: refresh only the progress line, then the whole tab when done. */
function pollTransfer() {
  if (S.xferTimer) return;
  S.xferTimer = setInterval(async () => {
    const job = await api('transfer').catch(() => null);
    if (!job) return;
    const x = xferState();
    x.job = job;
    const box = $('#xfer-progress');
    if (box) box.replaceChildren(...transferProgress(job));
    if (job.running) return;
    clearInterval(S.xferTimer);
    S.xferTimer = null;
    if (job.error) toast(job.error, true);
    else if (job.kind === 'export') toast(tr('Đã xuất xong'));
    else { toast(tr('Đã nhập xong')); x.info = null; await app.loadOverview().catch(() => {}); await app.refreshProjects().catch(() => {}); await app.loadChats().catch(() => {}); }
    if ($('#settings').open && S.setTab === 'transfer') app.renderSettings();
  }, 800);
}

function transferProgress(job) {
  if (!job?.running) return [];
  const p = job.progress;
  const pct = p?.totalBytes ? Math.min(100, Math.floor((p.bytes / p.totalBytes) * 100)) : 0;
  const label = job.kind === 'export' ? tr('Đang xuất') : tr('Đang nhập');
  return [
    h('progress', { max: '100', value: String(pct), 'aria-label': `${label} ${pct}%` }),
    h('p', { class: 'hint', 'aria-live': 'polite' }, p ? `${label} ${pct}% · ${p.files.toLocaleString(locale())}/${p.totalFiles.toLocaleString(locale())} file · ${fmtMB(p.bytes)}/${fmtMB(p.totalBytes)}` : `${label}…`),
  ];
}

function transferResult(job) {
  if (!job || job.running || !job.finishedAt) return null;
  if (job.error) return h('p', { class: 'form-error', role: 'alert' }, tf`${job.kind === 'export' ? tr('Xuất') : tr('Nhập')} lỗi: ${job.error}`);
  const r = job.result;
  if (job.kind === 'export') {
    const k = r.manifest.counts;
    return h('div', { class: 'xfer-done' },
      h('p', {}, icon('check', { size: 14 }), tr(' Đã lưu '), h('code', { class: 'mono' }, r.file), ` (${fmtMB(r.size)})`),
      h('p', { class: 'hint' }, tf`${k.chats} chat, ${k.attachments} tệp đính kèm, ${k.trash} chat đã xoá${r.manifest.native ? tf`, ${k.claude.toLocaleString(locale())} phiên Claude, ${k.codex.toLocaleString(locale())} phiên Codex, ${Number(k.gemini ?? 0).toLocaleString(locale())} phiên Gemini` : ''}. Chép file này sang máy mới rồi mở mục Chuyển máy ở đó.`));
  }
  const login = r.profiles.created.filter((n) => !r.profiles.needsKey?.includes(n));
  const twins = (r.twins ?? []).map((t) => `"${t.title ? `${t.title} (2)` : tr('Chat chưa đặt tên')}"`);
  if (twins.length > 6) twins.splice(5, Infinity, '…');
  const lines = [
    tf`Chat: ${r.chats.added} mới, ${r.chats.updated} được nối thêm, ${r.chats.same} đã có, ${r.chats.both} giữ cả hai bản`,
    twins.length ? tf`Khác nội dung với chat đang có nên thành chat riêng: ${twins.join(', ')}` : null,
    r.chats.incomplete ? tf`${r.chats.incomplete} chat trong gói bị thiếu nội dung nên không nhận. Hãy xuất lại từ máy cũ.` : null,
    r.chats.tamed ? tf`${r.chats.tamed} chat có quyền riêng hoặc lịch hẹn ở máy cũ. Hãy chọn lại quyền và bật lại lịch trên máy này nếu cần.` : null,
    r.skipped ? tf`${r.skipped} tệp trong gói không được nhận` : null,
    tf`Nhóm dự án: ${r.projects.added} mới, ${r.projects.merged} gộp · Đính kèm: ${r.attachments.added} mới`,
    r.native.imported ? tf`Lịch sử gốc: ${r.native.added.toLocaleString(locale())} mới, ${r.native.updated} cập nhật, ${r.native.same.toLocaleString(locale())} đã có, ${r.native.keptAside} để riêng` : null,
    login.length ? tf`Tài khoản mới, cần đăng nhập ở mục Tài khoản: ${login.join(', ')}` : null,
    r.profiles.needsKey?.length ? tf`Cần nhập lại API key ở mục Tài khoản: ${r.profiles.needsKey.join(', ')}` : null,
    ...Object.entries(r.profiles.mapped).map(([a, b]) => tf`Tài khoản ${a} của máy cũ dùng ${b} trên máy này`),
  ].filter(Boolean);
  return h('div', { class: 'xfer-done' },
    h('p', {}, icon('check', { size: 14 }), job.resumed ? tr(' Lần nhập bị ngắt trước đó đã được làm tiếp và đã xong.') : tr(' Đã nhập xong. Chỉ mục tìm kiếm đang được cập nhật.')),
    h('ul', { class: 'hint' }, lines.map((l) => h('li', {}, l))),
    r.conflictsDir ? h('p', { class: 'hint' }, tr('Tệp trùng tên nhưng khác nội dung được cất ở '), h('code', { class: 'mono' }, r.conflictsDir), tr(', không mất gì.')) : null);
}

export function settingsTransfer(body) {
  const x = xferState();
  if (!x.checked) {
    // a job started before the page was reloaded: pick it up
    x.checked = true;
    api('transfer').then((j) => {
      if (!j.running && !j.finishedAt) return;
      x.job = j;
      if (j.running) pollTransfer();
      if ($('#settings').open && S.setTab === 'transfer') app.renderSettings();
    }).catch(() => {});
  }
  app.settingsHistory(body);
  settingsStorage(body);
  settingsCopies(body);
  const busy = Boolean(x.job?.running);
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');

  // ---- export
  const outInput = h('input', { type: 'text', id: 'xfer-out', class: 'mono', value: x.exportPath, placeholder: 'C:\\Users\\…\\Downloads\\acm-export.acm.tar.gz', oninput: (e) => { x.exportPath = e.target.value; x.fromDialog = false; } });
  const pickOut = () => guard(async () => {
    const r = await api('transfer/pick', { method: 'POST', body: { save: true, name: `acm-export-${today}.acm.tar.gz` } });
    if (r.path) { x.exportPath = r.path; x.fromDialog = true; outInput.value = r.path; }
  });
  const runExport = () => guard(async () => {
    if (!x.exportPath.trim()) { await pickOut(); if (!x.exportPath.trim()) return; }
    x.job = await api('transfer/export', { method: 'POST', body: { path: x.exportPath.trim(), native: x.exportNative, overwrite: x.fromDialog } });
    pollTransfer();
    app.renderSettings();
  });
  body.append(h('section', { 'aria-labelledby': 'xfer-out-h' },
    h('h3', { id: 'xfer-out-h' }, tr('Xuất sang máy khác')),
    h('p', { class: 'hint' }, tr('Chỉ mang một dự án? Bấm bút chì ở dự án đó trong danh sách rồi để lịch sử vào thư mục của nó.')),
    h('p', { class: 'hint' }, tr('Gồm chat của ACVX, tên/thứ tự/tài khoản của nhóm dự án, tệp đính kèm, chat đã xoá và danh sách tài khoản. Không bao giờ gồm thông tin đăng nhập, MCP (có thể chứa khoá API) và checkpoint.')),
    h('div', { class: 'field xfer-field' }, h('label', { for: 'xfer-out' }, tr('Lưu vào')), h('span', { class: 'field-row' }, outInput, h('button', { type: 'button', class: 'btn', onclick: pickOut, disabled: busy }, tr('Chọn…')))),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: x.exportNative, onchange: (e) => { x.exportNative = e.target.checked; } }),
      tr('Kèm lịch sử gốc Claude/Codex/Gemini'), h('span', { class: 'hint' }, tr(' · chỉ cần khi máy mới chưa có, có thể vài GB và mất vài phút'))),
    h('p', {}, h('button', { type: 'button', class: 'btn primary', onclick: runExport, disabled: busy }, tr('Xuất')))));

  // ---- import
  const inInput = h('input', { type: 'text', id: 'xfer-in', class: 'mono', value: x.importPath, placeholder: tr('Đường dẫn file .acm.tar.gz'), oninput: (e) => { x.importPath = e.target.value; } });
  const inspect = () => guard(async () => {
    if (!x.importPath.trim()) return toast(tr('Chọn file trước'), true);
    x.info = await api('transfer/inspect', { method: 'POST', body: { path: x.importPath.trim() } });
    x.map = x.info.map.map((m) => ({ ...m }));
    x.importNative = Boolean(x.info.native);
    app.renderSettings();
  });
  const pickIn = () => guard(async () => {
    const r = await api('transfer/pick', { method: 'POST', body: { save: false } });
    if (r.path) { x.importPath = r.path; inInput.value = r.path; await inspect(); }
  });
  const runImport = () => guard(async () => {
    x.job = await api('transfer/import', { method: 'POST', body: { path: x.info.file, map: x.map.map(({ from, to }) => ({ from, to })), native: x.importNative } });
    pollTransfer();
    app.renderSettings();
  });
  const info = x.info;
  const k = info?.counts ?? {};
  const profileNote = (p) => (p.action === 'same' ? tr('đã có trên máy này') : p.action === 'map' ? tf`dùng ${p.to} của máy này` : tr('tạo mới, cần đăng nhập'));
  body.append(h('section', { 'aria-labelledby': 'xfer-in-h' },
    h('h3', { id: 'xfer-in-h' }, tr('Nhập từ máy khác')),
    h('p', { class: 'hint' }, tr('Gộp vào dữ liệu đang có, không ghi đè. Chat dài thêm ở máy kia thì nối phần mới; chat mà mỗi máy đi một hướng thì giữ cả hai. Quyền và lịch chạy không đi theo.')),
    h('div', { class: 'field xfer-field' }, h('label', { for: 'xfer-in' }, 'File'), h('span', { class: 'field-row' }, inInput,
      h('button', { type: 'button', class: 'btn', onclick: pickIn, disabled: busy }, tr('Chọn…')),
      h('button', { type: 'button', class: 'btn', onclick: inspect, disabled: busy }, tr('Đọc file')))),
    info ? h('div', { class: 'xfer-info' },
      h('p', {}, tf`Xuất lúc ${fmtTime(info.createdAt)}: ${k.chats} chat, ${k.attachments} tệp đính kèm, ${k.trash} chat đã xoá${info.native ? tf`, ${Number(k.claude).toLocaleString(locale())} phiên Claude, ${Number(k.codex).toLocaleString(locale())} phiên Codex, ${Number(k.gemini ?? 0).toLocaleString(locale())} phiên Gemini` : ''} · ${fmtMB(info.bytes)}`),
      info.profiles.length ? h('p', { class: 'hint' }, tr('Tài khoản: '), info.profiles.map((p) => `${p.name} (${profileNote(p)})`).join(' · ')) : null,
      x.map.length ? h('div', {},
        h('p', { class: 'hint' }, tr('Thư mục dự án trên máy cũ → trên máy này. Sửa cột bên phải nếu dự án nằm ở chỗ khác (VD D:\\Code → E:\\Work); giữ nguyên nếu đường dẫn giống máy cũ.')),
        h('table', { class: 't xfer-map' },
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, tr('Máy cũ')), h('th', { scope: 'col' }, tr('Máy này')), h('th', { scope: 'col' }, tr('Số thư mục')))),
          h('tbody', {}, x.map.map((m) => h('tr', {},
            h('td', { class: 'mono' }, m.from),
            h('td', {}, h('input', { type: 'text', class: 'mono', value: m.to, 'aria-label': tf`Đường dẫn mới cho ${m.from}`, oninput: (e) => { m.to = e.target.value; } })),
            h('td', { class: 'hint' }, String(m.folders))))))) : null,
      info.native ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: x.importNative, onchange: (e) => { x.importNative = e.target.checked; } }),
        tr('Nhập cả lịch sử gốc Claude/Codex/Gemini'), h('span', { class: 'hint' }, tr(' · vào ~/.claude, ~/.codex và ~/.gemini của máy này'))) : null,
      h('p', {}, h('button', { type: 'button', class: 'btn primary', onclick: runImport, disabled: busy }, tr('Nhập vào máy này')))) : null));

  body.append(h('section', { 'aria-label': tr('Tiến độ') },
    h('div', { id: 'xfer-progress' }, ...transferProgress(x.job)),
    transferResult(x.job)));
  if (busy) pollTransfer();
}
