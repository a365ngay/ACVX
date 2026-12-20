import { recordUndone } from '../team-experience.mjs';

/** A turn you undid counts against the team run that made it (team-experience.mjs). */
export function learnUndone(cfg, chat, cp) {
  if (!cp?.undone) return;
  const at = Date.parse(cp.at);
  const before = Math.max(0, ...(chat.checkpoints ?? []).map((x) => Date.parse(x.at)).filter((t) => t < at));
  try { recordUndone(cfg, chat.cwd, { chat: chat.id, after: before, until: at }); } catch { /* only for learning */ }
}
