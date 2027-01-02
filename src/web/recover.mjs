/* A turn cut off when ACVX stopped: what it had said is kept, and recent ones can go on. */

import { rmSync } from 'node:fs';

import { snapshot, turnChanges } from '../checkpoint.mjs';
import { readJson, writeJsonAtomic } from '../fsx.mjs';
import { resumeDecision, stepNames, stepTracker } from '../step-ledger.mjs';
import { chatPaths, keepChat, keepChatTranscript, listChats, loadChat, readChatTail, readChatTranscript, readQueue, saveChat, turnInHistory, writeQueue } from '../chats.mjs';
import { isSending, settleSending } from '../delivery.mjs';
import { readTranscript } from '../history/parse.mjs';
import { titleFrom } from '../orchestrator.mjs';
import { resolveAttachments } from '../attachments.mjs';
import { locateTranscript } from '../sessions.mjs';

export const RESUME_SHOWN = '↻ Tiếp tục lượt bị ngắt';

/*
 * What a turn is doing, in its own small file, so a restart can tell whether going on by itself is
 * safe: `prepare` (the agent has nothing yet), `run`, and the steps that may change something and are
 * not over. Written before the agent goes on, only when that changes. When it cannot be written, the
 * file is taken away: an old record must not say "nothing open" while a step is (step-ledger.mjs).
 */
export function followRun(c, chatId, turnId, { write = writeJsonAtomic, onBroken = null, again = null } = {}) {
  const { run } = chatPaths(c, chatId);
  const steps = stepTracker({ again });
  let phase = 'prepare';
  let last = null;
  let broken = false; // the last write failed: what is on disk may not be what the turn is doing
  const save = (force = false) => {
    const open = stepNames(steps.open());
    const now = JSON.stringify([phase, open]);
    if (now === last && !force) return true;
    try { write(run, { turn: turnId, phase, open }, { flush: false }); last = now; broken = false; return true; } catch {
      last = null;
      broken = true;
      try { rmSync(run, { force: true }); } catch { /* the old record stays: onBroken marks the turn instead */ }
      // the chat's own file is another file: the next start reads there that the record is not to be trusted
      try { onBroken?.(); } catch { /* both gone: nothing more to do */ }
      return false;
    }
  };
  save();
  return {
    /**
     * Before ACVX lets a step that may change something run (the approval card, a rule you set):
     * can what the turn is doing be written right now? false: the step is not allowed.
     */
    writable: () => save(true),
    get broken() { return broken; },
    /** The steps in doubt, with what they do: in memory only (the record on disk has their names). */
    open: () => steps.open(),
    /** The agent is about to be called. false: that could not be written, so it must not be. */
    started() { phase = 'run'; return save(); },
    /** `cut`: the turn is being stopped, so a step that ends now may have been cut off halfway. */
    event(ev, cut = false) {
      if (!['tool', 'tool-end', 'background'].includes(ev?.type)) return;
      steps.event(ev, cut);
      save();
    },
    over() { try { rmSync(run, { force: true }); } catch { /* not a file any more: the next start does not trust it */ } },
  };
}

/** May a turn that was cut off go on by itself? { ask: null } when it may, else why not and the steps in doubt. `ran`: did the agent have it? */
function whyAsk(c, chat, p) {
  // kept by an older ACVX, which did not note what the turn was doing: it is not known
  // kept by an older ACVX, or this one could not write what the turn was doing: not known
  if (!p.turn || p.ledgerBroken) return { ask: resumeDecision({ known: false }), steps: [], ran: 'unknown' };
  let run = null;
  try { run = readJson(chatPaths(c, chat.id).run); } catch { /* unreadable: not known */ }
  if (run?.turn !== p.turn) return { ask: resumeDecision({ known: false }), steps: [], ran: 'unknown' };
  const open = stepNames(Array.isArray(run.open) ? run.open : []);
  return { ask: resumeDecision({ phase: run.phase, team: Boolean(p.team), open }), steps: open, ran: run.phase === 'prepare' ? 'no' : 'maybe' };
}

/** What you asked in a turn that was cut off, with the messages the agent took in meanwhile. */
export const requestOf = (it) => [it.text, ...(it.added ?? []).map((m) => m.text)].join('\n\n');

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
    // one chat that cannot be read back does not keep the others from it
    try { if (await recoverOne(c, chat, now)) out.push(chat.id); } catch { /* left as it is: asked about at the next start */ }
  }
  return out;
}

async function recoverOne(c, chat, now) {
  try { await recoverQueue(c, chat); } catch { /* the queue stays as it is */ }
  if (!chat.turnAt && !chat.pendingTurn) return false;
  const full = loadChat(c, chat.id);
  delete full.turnAt;
  const p = full.pendingTurn;
  let ask = null;
  let steps = [];
  let ran = 'unknown';
  if (p) {
    // ACVX ended after the turn was in the history: it is over
    const { entries: told, whole, cut } = p.turn ? turnInHistory(c, chat.id, p.turn, p.added?.length) : { entries: [], whole: false };
    // only the beginning of it is there: what the agent answered and did is not known. Nothing is written over that,
    // nothing is said twice, and it never goes on by itself: you are asked
    const torn = told.length > 0 && !whole;
    // `cut`: not even its first line is whole. The turn was over then: its work is not done a second time by itself
    // the updater stopped it, or an earlier start got no further than its history: that has it as far as it got, and it goes on
    const toGoOn = !p.stopped && told.some((e) => ['stopped', 'crashed'].includes(e.cut) || (p.update && e.cut));
    if (!told.length || toGoOn || torn) {
      ({ ask, steps, ran } = whyAsk(c, chat, p));
      if (torn || cut) { ask ??= resumeDecision({ known: false }); ran = 'maybe'; }
      if (!told.length) try { await keepCutTurn(c, full, p); } catch { /* history is best effort; the request is kept below */ }
      const { session, turn, queueIds, update, pre, concurrent, ...rest } = p;
      if (!p.stopped || torn) full.interrupted = { ...rest, stoppedAt: now, ran, ...(ask ? { ask } : {}), ...(ask && steps.length ? { steps } : {}) };
    }
    // the folder as it was before the turn: recordCutChanges tells what the turn changed in it
    if (p.pre && !(full.checkpoints ?? []).some((x) => x.pre === p.pre)) full.cutTurn = { pre: p.pre, idx: readChatTranscript(c, chat.id).length - 1, concurrent: Boolean(p.concurrent) };
    delete full.pendingTurn;
  }
  keepChat(c, full); // not before its history: until both are written, the next start finds the turn cut off as this one did
  rmSync(chatPaths(c, chat.id).run, { force: true });
  const it = full.interrupted;
  return Boolean(it && !it.ask && c.resumeInterrupted !== false && (it.auto ?? 0) < 1 && now - (it.waitSince ?? it.at) < 24 * 3600_000);
}

/**
 * The files a turn had changed when ACVX was cut off with it, as the card a finished turn gets.
 * `cut`: what you changed yourself before ACVX started again cannot be told apart, and the card says so.
 */
export async function recordCutChanges(c) {
  for (const { id } of listChats(c).filter((x) => x.cutTurn)) {
    const { cwd, cutTurn: { pre, idx, concurrent } } = loadChat(c, id);
    let cp = null;
    try { cp = await turnChanges(c, cwd, pre, await snapshot(c, cwd, `acm: sau lượt bị ngắt ở chat ${id}`), { ok: false, cut: true, idx, concurrent }); } catch { /* the folder is gone, or no git: nothing to show */ }
    const fresh = loadChat(c, id);
    delete fresh.cutTurn;
    if (cp && !(fresh.checkpoints ?? []).some((x) => x.pre === pre)) fresh.checkpoints = [...(fresh.checkpoints ?? []), cp].slice(-50);
    saveChat(c, fresh);
  }
}

/** Messages the turn had already: not sent a second time. Those on their way to the agent: settled. */
async function recoverQueue(c, chat) {
  const queue = readQueue(c, chat.id);
  if (!queue.length) return;
  const p = chat.pendingTurn;
  const had = new Set([...(p?.queueIds ?? []), ...(p?.added ?? []).map((m) => m.id)]);
  if (had.size && queue.some((x) => had.has(x.id))) writeQueue(c, chat.id, queue.filter((x) => !had.has(x.id)));
  // the agent's program may still be running: only what its session has is sure
  if (queue.some((x) => isSending(x) || x.state)) await settleSending(c, chat.id, { session: p?.session });
}

async function keepCutTurn(c, chat, p) {
  const ts = new Date(Number(p.at) || Date.now()).toISOString();
  let files = [];
  try { files = resolveAttachments(c, chat.id, p.attachments).map(({ id, name, mime, size, image, path, folder, files }) => ({ id, name, mime, size, image, path, ...(folder ? { folder, files } : {}) })); } catch { /* gone */ }
  const got = await cutTurnReplies(c, chat, p);
  const who = { profile: p.session?.profile ?? null, provider: got.provider ?? null };
  const entries = [];
  const mark = p.turn ? { turn: p.turn } : {};
  // a resumed turn's request is in the history already, from the turn it continues
  if (!p.auto) entries.push({ ts, role: 'user', text: String(p.text ?? ''), ...mark, ...(p.flow ? { step: p.flow } : {}), ...who, ...(files.length ? { attachments: files } : {}) });
  else entries.push({ ts, role: 'user', text: RESUME_SHOWN, ...mark, ...(p.flow ? { step: p.flow } : {}), ...who, resumed: true });
  // your messages added meanwhile, where they came in
  const added = [...(p.added ?? [])].sort((a, b) => a.at - b.at);
  const said = [[], ...added.map(() => [])];
  for (const m of got.replies) said[added.filter((x) => x.at <= Date.parse(m.ts)).length].push(m);
  said.forEach((replies, i) => {
    const x = added[i - 1];
    if (x) entries.push({ ts: new Date(x.at).toISOString(), role: 'user', text: x.text, ...who, injected: true });
    const last = i === added.length;
    if (last || replies.length) entries.push({ ts: replies.at(-1)?.ts ?? ts, role: 'assistant', text: replies.map((m) => m.text).join('\n\n'), ...who, ...(last ? { cut: p.stopped ? 'stopped' : 'crashed' } : {}) });
  });
  keepChatTranscript(c, chat.id, entries);
  chat.title ??= titleFrom(String(p.text ?? ''));
  if (got.id && got.provider) {
    // the native session holds this turn: the same agent resumes it next, already caught up
    chat.vendors = { ...(chat.vendors ?? {}), [got.provider]: { id: got.id, synced: readChatTail(c, chat.id).total } };
    chat.native = { ...(chat.native ?? {}), [got.id]: 'rebase' };
  }
}
