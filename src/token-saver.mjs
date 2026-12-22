// Shared by native CLIs and API-backed profiles. Native session memory stays with the CLI.
export const saverModes = ['normal', 'balanced', 'maximum'];

export function saverMode(cfg, chat) {
  return chat.overrides?.saver ?? cfg.tokenSaver?.mode ?? 'balanced';
}

export function handoffLimit(cfg, chat) {
  const cap = { normal: Infinity, balanced: 12000, maximum: 6000 }[saverMode(cfg, chat)];
  return Math.min(cfg.handoff?.maxChars ?? 16000, cap ?? Infinity);
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** The start of `text`, at most `max` long, ending between whole characters (an emoji can be 11 long). */
export function cutText(text, max) {
  if (text.length <= max) return text;
  // only the characters around the cut matter: a long reply is not walked from its start
  const from = Math.max(0, max - 64);
  let end = from;
  for (const { index } of graphemes.segment(text.slice(from, max + 64))) {
    if (from + index > max) break;
    end = from + index;
  }
  return text.slice(0, end);
}

/** The start and the end of `text`, at most `max` long: what you ask for is often said last. */
export function cutMiddle(text, max, mark = '\n… (lược phần giữa) …\n') {
  if (text.length <= max) return text;
  if (max < 200 + mark.length) return `${cutText(text, Math.max(0, max - 2))}${max > 2 ? ' …' : ''}`;
  const head = cutText(text, Math.ceil((max - mark.length) / 2));
  const at = text.length - Math.floor((max - mark.length) / 2);
  const from = Math.max(0, at - 64);
  let start = text.length;
  for (const { index } of graphemes.segment(text.slice(from, at + 64))) if (from + index >= at) { start = from + index; break; }
  return head + mark + text.slice(start);
}

export function saverNote(cfg, chat) {
  const mode = saverMode(cfg, chat);
  if (mode === 'normal') return '';
  return '\n\n[acm] Token saver: reuse unchanged context and project maps. Read relevant ranges, filter tool output, preserve errors and verification.'
    + (mode === 'maximum' ? ' Limit logs to matches and summaries. Avoid optional agents. Reply briefly unless detail is requested.' : '');
}

// Only opt-in text transformations. Never change account, backend or an explicit chat selection.
export function economyModel(cfg, chat, profile, text) {
  const model = cfg.tokenSaver?.models?.[profile.name];
  if (!model || saverMode(cfg, chat) === 'normal' || text.length > 600 || /[\r\n]/.test(text)) return null;
  if (chat.overrides?.byKind?.[profile.backend]?.model || chat.overrides?.byProvider?.[profile.provider]?.model) return null;
  if (!/^(dịch|viết lại|rút gọn|tóm tắt|translate|rewrite|summarize)\s*:\s*\S/iu.test(text.trim())) return null;
  if (/(security|bảo mật|authentication|auth|database|cơ sở dữ liệu|sql|migration|production|deploy|password|mật khẩu|api key)/iu.test(text)) return null;
  return model;
}

// Shorter UI protocol for maximum mode, without dropping the ask or preview capabilities.
export function compactNotes(cfg, { preview = true } = {}) {
  return (cfg.ui?.askCards === false ? '' : '\n\n[acm] If blocked on a decision, ask and stop with a fenced acm-ask JSON block {"questions":[{"question":"…","header":"…","options":[{"label":"…","description":"…"}],"multiSelect":false}]} (2–4 choices, recommended first).')
    + (cfg.ui?.nextSuggest === false ? '' : '\n[acm] Otherwise optionally end with a fenced acm-next block: one likely next user message in their language, <15 words.')
    + (preview ? '\n[acm] For visual changes capture the real UI in the project, embed ![preview](relative-path) on its own line or explain why unavailable.' : '');
}
