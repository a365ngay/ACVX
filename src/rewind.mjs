/*
 * Thử lại / Sửa, the way the Claude apps do it: in the chat itself. The conversation goes back to just before one of
 * your messages and that message is sent again, as it was or as you changed it. What came from it on leaves the chat
 * (and is kept beside it: chats.mjs, cutChatTranscript).
 *
 * Each agent's own session has to go back as well, or it would still remember what the chat no longer shows:
 *  - Claude (and the services that run through Claude Code) resumes its session at the message before the one that is
 *    taken out (`--resume-session-at`); Codex goes on in a fork of its thread from before that turn (`thread/fork`
 *    with `beforeTurnId`). Both need to know which message of the session that turn began with: every turn writes it
 *    on your message in the history (`native`, see orchestrator.mjs), with how much of the chat the session had seen
 *    by then (`seen`) and, for a Codex fork, the thread it was forked from (`of`): a fork holds the turns of that
 *    thread from before the fork under the ids they had there, so it can be taken back to before one of them too.
 *  - A session whose CLI cannot do that (Gemini CLI, Antigravity, ZCode, Codex without its app server), one that
 *    began with the turn that is taken out, and one that cannot be taken back far enough (it holds a turn that
 *    leaves the chat and that no mark was kept of, as the turns from before ACVX kept those marks): the session is
 *    let go. That agent's next turn opens a new one and is given the messages that stay, like any agent that takes over.
 * Nothing is run here. The session is taken back by that agent's next turn (`rewind` on its entry in chat.vendors,
 * which stays there until a turn has done it).
 */
import { cutChatTranscript, keepChat } from './chats.mjs';
import { PERMISSION_MODES, ceilingWith, narrower, widestMode } from './config.mjs';
import { linkedSessionIds } from './native-sync.mjs';

/** The message is not the one that was meant: the list changed since the page drew it. */
const changed = () => Object.assign(new Error('Tin này đã đổi, mở lại chat rồi thử lại'), { status: 409 });

/**
 * What each session of `vendors` is after the chat lost everything from message `at` on. `removed`: those messages.
 * Returns the new `vendors`.
 */
export function rewoundVendors(vendors, removed, at) {
  // What each turn that is taken out began with in the sessions it was given to, in the order of the chat. And the
  // thread a Codex fork was forked from, for a turn among them: that thread's turns from before then are the fork's too.
  const marks = [];
  const of = new Map();
  for (const e of removed) {
    for (const n of Array.isArray(e?.native) ? e.native : []) {
      if (!n?.id) continue;
      marks.push(n);
      if (n.of && !of.has(n.id)) of.set(n.id, n.of);
    }
  }
  const out = {};
  for (const [provider, v] of Object.entries(vendors ?? {})) {
    if (!v?.id) continue;
    const line = new Set([v.id]); // the session, and those it came from
    for (let id = of.get(v.id); id && !line.has(id); id = of.get(id)) line.add(id);
    // the first thing it holds among what is taken out: it goes back to just before that
    const began = marks.find((n) => line.has(n.id));
    if (!began) {
      // nothing of what is taken out was said in it. Told of it some other way (another app wrote there, a turn of
      // an older ACVX): there is no telling where to take it back to
      if ((v.synced ?? Infinity) <= at) out[provider] = v;
      continue;
    }
    if (typeof began.mark !== 'string' || !began.mark || !Number.isSafeInteger(began.seen)) continue; // it began there
    // Before that turn it already held something that leaves the chat: a turn no mark was kept of (an older ACVX),
    // or one of a thread it was forked from without that being written down. It cannot be taken back far enough.
    if (began.seen > at) continue;
    // what it was told of ACVX's own notes may be among what it forgets: they are said again
    out[provider] = { id: v.id, synced: Math.min(began.seen, v.synced ?? Infinity), ...(v.from ? { from: v.from } : {}), rewind: { before: began.mark } };
  }
  return out;
}

/**
 * Take `chat` back to just before its message number `at`, which was written at `ts` (yours: an agent's reply is
 * never where a chat goes back to). Throws, with `status` 409, when that message is not there any more.
 * Returns { entry, removed }: that message, and everything that left the chat with it.
 */
export function rewindChat(cfg, chat, { at, ts }) {
  if (!Number.isSafeInteger(at) || at < 0 || typeof ts !== 'string') throw changed();
  const lost = (chat.checkpoints ?? []).filter((cp) => cp.idx >= at);
  const claims = (chat.claims ?? []).filter((x) => x.idx >= at);
  const { removed } = cutChatTranscript(cfg, chat.id, at, {
    check: (e) => { if (e?.role !== 'user' || e.ts !== ts) throw changed(); },
    more: { ...(lost.length ? { checkpoints: lost } : {}), ...(claims.length ? { claims } : {}), vendors: chat.vendors ?? {} },
  });
  const [entry] = removed;
  chat.vendors = rewoundVendors(chat.vendors, removed, at);
  // what the turns that are gone changed in the folder is theirs no longer: it has no place in the chat to show at
  if (chat.checkpoints) chat.checkpoints = chat.checkpoints.filter((cp) => !(cp.idx >= at));
  if (claims.length) chat.claims = chat.claims.filter((x) => !(x.idx >= at)); // their log keeps them (claim-log.mjs)
  if (chat.cutTurn?.idx >= at) delete chat.cutTurn;
  delete chat.interrupted; // the turn that was to go on is among them
  delete chat.context; // how full the agent's window was after them
  // the sessions hold more than the chat now: counted again, not copied in as if another app had written it
  chat.native ??= {};
  for (const id of linkedSessionIds(chat)) chat.native[id] = 'rebase';
  // a workflow's step sent again is a turn of the chat: it may do what that step might, not more, as a branch of it may
  const step = entry.step?.permission;
  if (PERMISSION_MODES[step]) {
    const may = narrower(chat.overrides?.permission, step, widestMode(cfg, chat.overrides));
    chat.overrides = { ...chat.overrides, ...(may ? { permission: may } : {}), ceiling: ceilingWith(chat.overrides, step) };
  }
  keepChat(cfg, chat);
  return { entry, removed };
}
