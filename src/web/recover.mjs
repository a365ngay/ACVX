/* A turn cut off when ACVX stopped: what it had said is kept, and recent ones can go on. */

import { appendChatTranscript, listChats, loadChat, readChatTail, saveChat } from '../chats.mjs';
import { readTranscript } from '../history/parse.mjs';
import { titleFrom } from '../orchestrator.mjs';
import { resolveAttachments } from '../attachments.mjs';
import { locateTranscript } from '../sessions.mjs';

export const RESUME_SHOWN = '↻ Tiếp tục lượt bị ngắt';

/**
 * What the agent wrote during a turn cut off by acm stopping, read back from the native session
 * the turn was writing (Claude/Codex/Gemini keep it on disk as it goes). Only its replies from the
 * turn's start on; the prompt acm sent is not your words. [] when there is nothing to read.
 */
async function cutTurnReplies(c, chat, p) {
  const ids = p.session?.id ? [p.session.id] : (chat.ownSessions ?? []).slice(-1); // older acm: the newest own session
  for (const id of ids) {
    let found = null;
    try { found = locateTranscript(c, id); } catch { /* index busy: disk scan below failed too */ }
    if (!found || (p.session?.provider && found.provider !== p.session.provider)) continue;
    try {
      const t = await readTranscript(found.provider, found.file);
      const from = Number(p.at) - 2000;
      const replies = t.messages.filter((m) => m.role === 'assistant' && m.text && Date.parse(m.ts) >= from);
      return { provider: found.provider, id: t.id ?? id, replies };
    } catch { /* unreadable: keep the request only */ }
  }
  return { provider: p.session?.provider ?? null, id: null, replies: [] };
}

/**
 * After acm (re)starts: turns left running by the previous run were cut off. Clear their marks,
 * put the cut-off turn in the chat's history (your message and what the agent wrote before acm
 * stopped, read back from its native session), keep the request as chat.interrupted, and return
 * the chats to resume by themselves: recent ones (24 h), once per request (a resumed turn cut off
 * again waits for you), unless cfg.resumeInterrupted is false.
 */
export async function recoverInterrupted(c, now = Date.now()) {
  const out = [];
  for (const chat of listChats(c)) {
    if (!chat.turnAt && !chat.pendingTurn) continue;
    const full = loadChat(c, chat.id);
    delete full.turnAt;
    const p = full.pendingTurn;
    if (p) {
      try { await keepCutTurn(c, full, p); } catch { /* history is best effort; the request is kept below */ }
      const { session, ...rest } = p;
      full.interrupted = { ...rest, stoppedAt: now };
      delete full.pendingTurn;
    }
    saveChat(c, full);
    const it = full.interrupted;
    if (it && c.resumeInterrupted !== false && (it.auto ?? 0) < 1 && now - it.at < 24 * 3600_000) out.push(full.id);
  }
  return out;
}

async function keepCutTurn(c, chat, p) {
  const ts = new Date(Number(p.at) || Date.now()).toISOString();
  let files = [];
  try { files = resolveAttachments(c, chat.id, p.attachments).map(({ id, name, mime, size, image, path, folder, files }) => ({ id, name, mime, size, image, path, ...(folder ? { folder, files } : {}) })); } catch { /* gone */ }
  const got = await cutTurnReplies(c, chat, p);
  const who = { profile: p.session?.profile ?? null, provider: got.provider ?? null };
  const entries = [];
  // a resumed turn's request is in the history already, from the turn it continues
  if (!p.auto) entries.push({ ts, role: 'user', text: String(p.text ?? ''), ...who, ...(files.length ? { attachments: files } : {}) });
  else entries.push({ ts, role: 'user', text: RESUME_SHOWN, ...who, resumed: true });
  entries.push({ ts: got.replies.at(-1)?.ts ?? ts, role: 'assistant', text: got.replies.map((m) => m.text).join('\n\n'), ...who, cut: 'crashed' });
  appendChatTranscript(c, chat.id, entries);
  chat.title ??= titleFrom(String(p.text ?? ''));
  if (got.id && got.provider) {
    // the native session holds this turn: the same agent resumes it next, already caught up
    chat.vendors = { ...(chat.vendors ?? {}), [got.provider]: { id: got.id, synced: readChatTail(c, chat.id).total } };
    chat.native = { ...(chat.native ?? {}), [got.id]: 'rebase' };
  }
}
