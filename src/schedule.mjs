/*
 * Scheduled messages for a chat: a prompt sent on its own, every N minutes, daily at a time, or on
 * chosen weekdays at a time ("Mỗi sáng 8:30 tóm tắt ticket Jira mới", "Mỗi giờ kiểm tra build").
 *
 * They run while acm runs: with a schedule switched on the app does not close itself when idle.
 * A run missed while acm was closed happens once when it opens again (not once per missed slot).
 * A chat busy with another turn at the due time runs it as soon as that turn ends.
 */
import { randomBytes } from 'node:crypto';

export const MAX_SCHEDULES = 5;
const MIN_EVERY = 15; // minutes

export const hhmm = (s) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s ?? '').trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${m[1].padStart(2, '0')}:${m[2]}`;
};

/** A schedule from the UI, checked. Throws with a message for you when it cannot run. */
export function normalizeSchedule(input, prev = null, now = Date.now()) {
  const kind = ['interval', 'daily', 'weekly'].includes(input?.kind) ? input.kind : 'daily';
  const prompt = String(input?.prompt ?? '').trim().slice(0, 8000);
  if (!prompt) throw new Error('Nhập nội dung tin nhắn cần gửi theo lịch');
  const s = {
    id: prev?.id ?? randomBytes(4).toString('hex'),
    prompt, kind, enabled: input?.enabled !== false,
    lastAt: prev?.lastAt ?? null,
  };
  if (kind === 'interval') {
    const every = Math.round(Number(input.every));
    if (!Number.isFinite(every) || every < MIN_EVERY) throw new Error(`Lặp lại ít nhất mỗi ${MIN_EVERY} phút`);
    s.every = Math.min(every, 7 * 24 * 60);
  } else {
    s.at = hhmm(input.at);
    if (!s.at) throw new Error('Giờ chạy dạng HH:MM, VD 08:30');
    if (kind === 'weekly') {
      s.days = [...new Set((Array.isArray(input.days) ? input.days : []).map(Number).filter((d) => d >= 0 && d <= 6))].sort();
      if (!s.days.length) throw new Error('Chọn ít nhất một ngày trong tuần');
    }
  }
  s.nextAt = nextRun(s, now);
  return s;
}

/** The next run strictly after `from` (local time). */
export function nextRun(s, from = Date.now()) {
  if (s.kind === 'interval') return from + s.every * 60_000;
  const [h, m] = s.at.split(':').map(Number);
  const d = new Date(from);
  for (let i = 0; i < 8; i++) {
    const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i, h, m, 0, 0);
    if (t.getTime() <= from) continue;
    if (s.kind === 'weekly' && !s.days.includes(t.getDay())) continue;
    return t.getTime();
  }
  return from + 86_400_000;
}

/** `stuck`: whether its last run was written down is not known, so it waits for you. Changing it, or switching it off and on, lets it go on (normalizeSchedule). */
export const isDue = (s, now = Date.now()) => Boolean(s?.enabled && !s.stuck && s.nextAt && s.nextAt <= now);

const DAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
/** Short Vietnamese description: "mỗi 60 phút", "hằng ngày 08:30", "T2, T4 lúc 09:00". */
export function describeSchedule(s) {
  if (s.kind === 'interval') return s.every % 60 === 0 ? `mỗi ${s.every / 60} giờ` : `mỗi ${s.every} phút`;
  if (s.kind === 'daily') return `hằng ngày ${s.at}`;
  return `${s.days.map((d) => DAYS[d]).join(', ')} lúc ${s.at}`;
}
