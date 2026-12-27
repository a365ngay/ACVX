/* Settings → Ngữ cảnh & chi phí: how much context is used, per chat and by default. */

import { S, app, h, api, guard, baseName } from './ui.js';
import { tr, locale } from './i18n.js';
import { chatUsage } from './changes.js';
import { money, tokTitle } from './stats.js';

const saverLabels = { normal: 'Bình thường', balanced: 'Cân bằng', maximum: 'Gọn nhất' };
export function modePicker(value, onChange, inherit = false) {
  const modes = inherit ? { '': 'Mặc định', ...saverLabels } : saverLabels;
  const select = h('select', { 'aria-label': tr('Cách dùng ngữ cảnh'), onchange: () => guard(async () => {
    select.disabled = true;
    try { await onChange(select.value); value = select.value; }
    finally { select.value = value; select.disabled = false; }
  }) }, Object.entries(modes).map(([key, label]) => h('option', { value: key, selected: key === value },
    key ? tr(label) : tr(label) + ' · ' + tr(saverLabels[S.ov?.tokenSaver?.mode ?? 'balanced']))));
  return select;
}

export async function saveChatSaver(id, body) {
  const r = await api('chats/' + encodeURIComponent(id), { method: 'PATCH', body });
  if (S.chat?.id !== id) return;
  S.chat.overrides = r.chat.overrides;
  app.renderTurnBar();
}

export function settingsSaver(body) {
  const chat = S.chat;
  const global = modePicker(S.ov.tokenSaver?.mode ?? 'balanced', async mode => {
    S.ov.tokenSaver = await api('token-saver', { method: 'PUT', body: { mode } });
    app.renderTurnBar();
    if (body.isConnected) app.renderSettings();
  });
  body.append(h('section', {}, h('h3', {}, tr('Mặc định')), global,
    h('p', { class: 'hint' }, tr('Áp dụng từ lượt tiếp theo cho mọi provider. Mặc định giữ nguyên model và mức suy luận.'))));
  const descriptions = [
    'Giữ nguyên hướng dẫn và giới hạn lịch sử hiện có.',
    'Ưu tiên đọc đúng đoạn cần thiết, lọc log và dùng lại ngữ cảnh. Chuyển tối đa 12.000 ký tự lịch sử.',
    'Rút gọn hướng dẫn, hạn chế agent phụ và log dài. Chuyển tối đa 6.000 ký tự lịch sử.',
  ];
  body.append(h('section', { class: 'saver-modes' }, Object.values(saverLabels).map((name, i) =>
    h('div', {}, h('strong', {}, tr(name)), h('p', { class: 'hint' }, tr(descriptions[i]))))),
    h('p', { class: 'hint' }, tr('Giới hạn chỉ áp dụng khi chuyển lịch sử giữa các phiên. CLI tự quản lý cache và ngữ cảnh riêng.')),
    h('p', { class: 'hint' }, tr('Đo tháng 12/2026 trên 20 task nhỏ, Claude Haiku 5.5, mỗi chế độ 60 lượt: Gọn nhất dùng 12.521 token mới cho mỗi task đạt, Bình thường 13.478. Chênh lệch nằm trong sai số, nên đừng trông vào đây để giảm chi phí.')));
  const next = h('input', { type: 'checkbox', checked: S.ov.nextSuggest !== false, onchange: () => guard(async () => {
    await api('token-saver', { method: 'PUT', body: { nextSuggest: next.checked } });
    S.ov.nextSuggest = next.checked;
  }) });
  body.append(h('section', { class: 'saver-chat' }, h('h3', {}, tr('Gợi ý tin nhắn tiếp theo')),
    h('label', { class: 'check' }, next, tr('Agent gợi ý một câu ở cuối câu trả lời, bấm Tab để dùng')),
    h('p', { class: 'hint' }, tr('Tốn thêm vài chục token mỗi lượt. Trang Báo cáo cho biết bạn dùng bao nhiêu gợi ý.'))));
  const code = h('input', { type: 'checkbox', checked: S.ov.codeMode === true, onchange: () => guard(async () => {
    code.disabled = true;
    try {
      await api('token-saver', { method: 'PUT', body: { codeMode: code.checked } });
      S.ov.codeMode = code.checked;
    } finally { code.checked = S.ov.codeMode === true; code.disabled = false; }
  }) });
  body.append(h('section', { class: 'saver-chat' }, h('h3', {}, tr('Code mode (thử nghiệm)')),
    h('label', { class: 'check' }, code, tr('Cho agent viết một đoạn mã để đọc và tìm trong nhiều tệp cùng lúc')),
    h('p', { class: 'hint' }, tr('Chỉ đọc tệp trong dự án, không hỏi trước, không có mạng, bỏ qua tệp có thể chứa bí mật. Dùng cho Claude, Codex và Gemini, từ lượt tiếp theo. Dự án có quy tắc hạn chế agent đọc tệp thì không dùng.'))));
  const setClaims = (key, box) => guard(async () => {
    box.disabled = true;
    try {
      await api('token-saver', { method: 'PUT', body: { claims: { [key]: box.checked } } });
      S.ov.claims = { ...S.ov.claims, [key]: box.checked };
    } finally {
      check.checked = S.ov.claims?.on !== false; gate.checked = S.ov.claims?.gate === true;
      check.disabled = false; gate.disabled = !check.checked;
    }
  });
  const check = h('input', { type: 'checkbox', checked: S.ov.claims?.on !== false, onchange: () => setClaims('on', check) });
  const gate = h('input', { type: 'checkbox', checked: S.ov.claims?.gate === true, disabled: S.ov.claims?.on === false, onchange: () => setClaims('gate', gate) });
  body.append(h('section', { class: 'saver-chat' }, h('h3', {}, tr('Đối chiếu lời agent')),
    h('label', { class: 'check' }, check, tr('Sau mỗi lượt, so lời agent nói với những gì thật sự đã chạy và đã đổi')),
    h('p', { class: 'hint' }, tr('Không tốn token. Đọc được câu trả lời tiếng Việt và tiếng Anh.')),
    h('label', { class: 'check' }, gate, tr('Khi có ý không khớp, tự hỏi lại agent một lần để chứng minh')),
    h('p', { class: 'hint' }, tr('Mỗi lần hỏi là thêm một lượt, có tính vào quota. Chỉ áp dụng cho lượt bạn gửi từ máy này, không áp dụng cho nhóm agent và quy trình.'))));
  body.append(h('details', { class: 'saver-routing' },
    h('summary', {}, tr('Model nhẹ theo tài khoản')),
    h('p', { class: 'hint' }, tr('Không dùng ở chế độ Bình thường, chỉ khi gửi yêu cầu ngắn dạng “Dịch: …”, “Viết lại: …”, “Rút gọn: …” hoặc “Tóm tắt: …”. Model chọn riêng trong chat luôn được ưu tiên.')),
    S.ov.profiles.filter(p => p.enabled).map(p => {
      const current = S.ov.tokenSaver?.models?.[p.name];
      const picker = app.modelSelect(p.kind || p.provider, current, model => guard(async () => {
        picker.disabled = true;
        try {
          S.ov.tokenSaver = await api('token-saver', { method: 'PUT', body: { profile: p.name, model } });
        } finally {
          if (body.isConnected) app.renderSettings();
        }
      }), tr('Tắt'));
      return h('label', {}, p.name + ' · ' + (p.kindLabel || p.provider), picker);
    })));
  if (!chat) return;
  const u = chatUsage(S.transcript);
  const budget = h('input', { type: 'number', min: 0, step: 1, required: true, value: String(chat.overrides?.tokenBudget ?? 0) });
  const saved = h('span', { role: 'status', class: 'hint' });
  budget.oninput = () => { saved.textContent = ''; };
  body.append(h('section', { class: 'saver-chat' }, h('h3', {}, tr('Chat hiện tại') + ' · ' + (chat.title || baseName(chat.cwd))),
    modePicker(chat.overrides?.saver ?? '', saver => saveChatSaver(chat.id, { saver: saver || null }), true),
    h('form', { onsubmit: e => {
      e.preventDefault();
      guard(async () => {
        await saveChatSaver(chat.id, { tokenBudget: budget.valueAsNumber });
        saved.textContent = tr('Đã lưu');
      });
    } }, h('label', {}, tr('Ngân sách token · Cảnh báo từ 80%, nhập 0 để tắt'), budget),
    h('button', { class: 'btn primary', type: 'submit' }, tr('Lưu')), saved),
    h('strong', {}, tr('Token đã dùng') + ' · ' + (u.total ? u.total.toLocaleString(locale()) : '—')),
    h('p', { class: 'hint' }, tokTitle(u) || tr('Chưa có số liệu')),
    h('p', { class: 'hint' }, tr('Chi phí quy đổi') + ' · ' + (u.cost === null ? '—' : money(u.cost)))));
}
