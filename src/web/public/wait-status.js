/*
 * What the running turn waits for, with the seconds counted here: the server says it once a step takes long
 * (turn-timing.mjs, watch) and once it is over, not every second. No share of anything is made up.
 */
import { tf, tr } from './i18n.js';

const STEPS = {
  update: 'Đang cập nhật CLI', check: 'Đang dừng lượt kiểm tra trước', lock: 'Đang đợi lượt chụp', snapshot: 'Đang ghi trạng thái dự án',
  first: 'Đang ghi trạng thái lần đầu', record: 'Đang ghi lượt chạy', browser: 'Đang nối trình duyệt', mobile: 'Đang mở Android',
  context: 'Đang soạn ngữ cảnh', mcp: 'Đang chuẩn bị công cụ', agent: 'Đang khởi động agent',
};

export function waitStatus(now = () => performance.now()) {
  let step = null;
  let since = 0;
  let seen = -1; // the newest sequence
  let lost = false;
  return {
    /** An event of the server; false when it is an old one, or of another turn. */
    take(ev, turnId = null) {
      if (turnId && ev.turnId && ev.turnId !== turnId) return false;
      if (!(ev.sequence >= seen)) return false;
      const from = now() - Math.max(0, Number(ev.elapsedMs) || 0);
      // told again after the connection was lost: it does not count backwards
      since = ev.sequence === seen && ev.step === step ? Math.min(since, from) : from;
      seen = ev.sequence;
      step = Object.hasOwn(STEPS, ev.step ?? '') ? ev.step : null;
      lost = false;
      return true;
    },
    /** What is said now; null: nothing is waited for. */
    text() {
      if (lost) return tr('Mất kết nối · chưa rõ trạng thái');
      if (!step) return null;
      const s = Math.max(0, Math.floor((now() - since) / 1000));
      return `${tr(STEPS[step])} · ${s < 60 ? tf`${s} giây` : tf`${Math.floor(s / 60)} phút ${s % 60} giây`}`;
    },
    /** The connection is gone: nothing is counted until the server says how it is. */
    gone() { lost = true; },
    back() { lost = false; step = null; },
    get lost() { return lost; },
    clear() { step = null; lost = false; },
  };
}
