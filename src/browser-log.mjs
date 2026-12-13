/*
 * What you do yourself in acm's browser pane, kept in the chat's history: one entry per burst
 * of actions (role "browser"), so you see it later and the agent hears about it next turn.
 * Typed text is never stored, only how many characters; addresses lose their query string.
 */
import { appendChatTranscript, loadChat } from './chats.mjs';

const IDLE_MS = 5000;
const MAX_STEPS = 60;

export function cleanUrl(u) {
  try {
    const x = new URL(u);
    if (!/^https?:$/.test(x.protocol)) return x.protocol === 'about:' ? u : `${x.protocol}…`;
    return `${x.origin}${x.pathname}`.slice(0, 300);
  } catch { return ''; }
}

/** Short Vietnamese line for one step. */
export function stepText(s) {
  const where = s.title ? ` "${s.title}"` : s.url ? ` ${s.url}` : '';
  switch (s.a) {
    case 'navigate': return `mở ${s.url || 'trang'}`;
    case 'newtab': return s.url && s.url !== 'about:blank' ? `mở tab mới ${s.url}` : 'mở tab mới';
    case 'click': return `bấm ${s.count > 1 ? 'đúp ' : ''}vào trang${where}`;
    case 'type': return `gõ ${s.n} ký tự`;
    case 'key': return `nhấn ${[...(s.mods ?? []), s.key].join('+')}`;
    case 'scroll': return `cuộn trang${where}`;
    case 'back': return 'lùi trang';
    case 'forward': return 'tiến trang';
    case 'reload': return 'tải lại trang';
    case 'close': return 'đóng một tab';
    case 'activate': return `chuyển sang tab${where}`;
    default: return s.a;
  }
}
export const entryText = (steps, browser) => `Người dùng tự thao tác trình duyệt ${browser}: ${steps.map(stepText).join('; ')}.`;

export function createBrowserLog(cfg, { isRunning = () => false } = {}) {
  const pending = new Map(); // chat id -> { browser, steps, ts, timer }

  function flush(chatId) {
    const p = pending.get(chatId);
    if (!p) return;
    clearTimeout(p.timer);
    // a turn is running: its messages go in first, these right after it ends
    if (isRunning(chatId)) { p.timer = setTimeout(() => flush(chatId), IDLE_MS); return; }
    pending.delete(chatId);
    const c = cfg();
    if (!loadChat(c, chatId) || !p.steps.length) return;
    appendChatTranscript(c, chatId, [{ ts: p.ts, role: 'browser', browser: p.browser, steps: p.steps, text: entryText(p.steps, p.browser) }]);
  }

  return {
    /** Record one action done in the pane for this chat. */
    add(chatId, browser, step) {
      if (!chatId || !loadChat(cfg(), chatId)) return;
      let p = pending.get(chatId);
      if (p && p.browser !== browser) { flush(chatId); p = null; }
      if (!p) { p = { browser, steps: [], ts: new Date().toISOString(), timer: null }; pending.set(chatId, p); }
      const last = p.steps.at(-1);
      if (step.a === 'type' && last?.a === 'type') last.n += step.n; // one typing burst
      else if (step.a === 'scroll' && last?.a === 'scroll') { /* one scroll */ } else if (p.steps.length < MAX_STEPS) p.steps.push(step);
      clearTimeout(p.timer);
      p.timer = setTimeout(() => flush(chatId), IDLE_MS);
    },
    flush,
    flushAll() { for (const id of [...pending.keys()]) flush(id); },
  };
}
