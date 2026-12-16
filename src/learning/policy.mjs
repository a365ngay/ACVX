// Only curated content can reach a prompt. Never interpolate a conversation fragment.
export const rules = {
  short: ['Trả lời ngắn gọn.', 'Keep answers concise.', 'length'],
  detail: ['Trình bày chi tiết.', 'Give detailed answers.', 'length'],
  vi: ['Trả lời bằng tiếng Việt.', 'Respond in Vietnamese.', 'language'],
  en: ['Trả lời bằng tiếng Anh.', 'Respond in English.', 'language'],
  bullets: ['Ưu tiên gạch đầu dòng.', 'Prefer bullet points.', 'format'],
  report: ['Báo cáo chỉ liệt kê đầu mục lớn.', 'Show only major report headings.', 'report'],
  regions: ['Kiểm tra đủ ba miền trước khi kết luận báo cáo.', 'Check coverage of all three regions in reports.', 'report-check'],
  ui: ['Khi sửa UI, ghi rõ kết quả kiểm tra giao diện thực tế hoặc giới hạn kiểm thử.', 'Report UI verification results or limitations.', 'ui'],
  scope: ['Khi sửa lỗi, giữ thay đổi trong phạm vi yêu cầu.', 'Keep fixes within the requested scope.', 'fix'],
  verify: ['Nêu rõ đã kiểm thử gì, kết quả và phần chưa xác minh.', 'Describe actual checks, outcomes and unverified parts.', 'verify'],
  git: ['Báo riêng trạng thái commit, push và triển khai. Không suy diễn quyền triển khai.', 'Distinguish commit, push and deployment status. Do not infer permission.', 'git'],
  template: ['Khi điền biểu mẫu, giữ bố cục và các cột của tệp mẫu.', 'Preserve the supplied template layout and columns.', 'template'],
};
export const safe = key => ['length', 'language', 'format'].includes(rules[key]?.[2]);
const plain = s => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ','d');
const phrases = [
  ['short', /^(?:(?:tra loi|viet|noi|ghi) )?(?:ngan gon|ngan|concise)(?: thoi)?$|^keep (?:answers|it) short$/],
  ['detail', /^(?:tra loi|viet|trinh bay) chi tiet$/],
  ['vi', /^(?:tra loi|viet|phan hoi|dung)(?: bang)? tieng viet$|^reply in vietnamese$/],
  ['en', /^(?:tra loi|viet|phan hoi|dung)(?: bang)? tieng anh$|^reply in english$/],
  ['bullets', /^(?:dung|uu tien|viet|trinh bay)(?: dang)? gach dau dong$|^use bullet points$/],
  ['report', /^bao cao(?: tuan)?(?: cua du an nay)? chi (?:can |liet ke )?(?:cac )?dau muc lon$/],
  ['regions', /^(?:bao cao )?(?:(?:phai )?(?:lay|kiem tra) du(?: ca)?|thieu) (?:3|ba) mien(?: nua)?$/],
  ['ui', /^(?:khi sua (?:ui|giao dien) )?(?:phai )?(?:kiem tra|test)(?: lai)? (?:tren )?(?:web|giao dien) thuc te$/],
  ['scope', /^(?:toi bao )?chi sua loi(?: thoi)?(?:,? (?:dung|khong) refactor)?$/],
  ['verify', /^(?:phai )?(?:bao|ghi|neu) ro (?:da )?(?:test|kiem thu) (?:gi|nhung gi)(?: va ket qua)?$/],
  ['git', /^commit (?:va )?push(?: len)?,? (?:dung|khong) (?:co )?deploy$/],
  ['template', /^(?:dien dung theo (?:file|mau)(?: cho toi)?|giu nguyen (?:cac cot|bo cuc) (?:cua )?file mau)$/],
];

export function detect(text) {
  if (typeof text !== 'string' || text.length > 240 || /[\r\n<>"\x60]/.test(text)) return;
  let s = plain(text.trim()).replace(/[.! ]+$/, '').replace(/\s+/g, ' ');
  const personal = /^(?:moi du an|tat ca du an|across projects),? /.test(s);
  s = s.replace(/^(?:moi du an|tat ca du an|across projects),? /,'');
  const correction = /^(?:sai roi|chua dung|toi da nhac|toi bao|van sai|y toi la)[,.: ]+/;
  const corrected = correction.test(s);
  s = s.replace(correction,'');
  const prefix = /^(?:tu (?:nay|gio)(?: tro di)?|lan sau|luon|hay luon|from now on|always),? /;
  const revoke = /^(?:dung|khong can|bo thoi quen) .+ nua$/.test(s);
  if (revoke) s = s.replace(/^(?:dung|khong can|bo thoi quen) /,'').replace(/ nua$/,'');
  const explicit = prefix.test(s);
  s = s.replace(prefix,'').replace(/^(?:hay |luon )+/, '').replace(/ (?:nhe|giup toi)$/, '');
  const key = phrases.find(([,pattern]) => pattern.test(s))?.[0];
  if (key) return { key, explicit: explicit || personal, global: personal && safe(key), revoke, corrected };
}

export function relevant(key, text) {
  const s = plain(text.slice(0, 8000));
  if (/\b(?:lan nay|rieng lan|this time|bo qua (?:bai hoc|ghi nho))\b/.test(s)) return false;
  switch (rules[key]?.[2]) {
    case 'length': return !/\b(ngan|dai|chi tiet|tom tat|short|detail\w*|concise)\b/.test(s);
    case 'language': return !/\b(dich|tieng|translate|english|vietnamese|language)\b/.test(s);
    case 'format': return !/\b(bang|table|doan van|json|format|gach dau dong)\b/.test(s);
    case 'report': return /\b(bao cao|report)\b/.test(s) && !/chi tiet|detail/.test(s);
    case 'report-check': return /\b(bao cao|report)\b/.test(s) && !/\bmien\b/.test(s);
    case 'ui': return /\b(ui|css|giao dien|frontend)\b/.test(s);
    case 'fix': return /\b(sua loi|fix|bug)\b/.test(s);
    case 'verify': return /\b(test|kiem thu|sua loi|fix|trien khai)\b/.test(s);
    case 'git': return /\b(git|commit|push|deploy)\b/.test(s);
    case 'template': return /\b(excel|bieu mau|file mau|xlsx)\b/.test(s);
    default: return false;
  }
}

// Week boundaries use the local calendar, including daylight-saving transitions.
export function week(date = new Date()) {
  const d = new Date(date);
  d.setHours(0,0,0,0);
  d.setDate(d.getDate() - (d.getDay()+6)%7);
  return d;
}
export function weekId(d) {
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
