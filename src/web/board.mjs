/*
 * The board: everything across your projects that waits for you, what runs now and what was done
 * lately; and chats that changed the same file while both ran, which are told so at once.
 *
 * It only reads. A step is allowed or refused through the approval itself (server.mjs), and shows
 * here exactly as it does in its chat.
 */
import { closeSync, fstatSync, openSync, readSync, readdirSync, statSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';

import { chatPaths, viewChats, loadChat, readQueue } from '../chats.mjs';
import { doubts } from '../history-journal.mjs';
import { sameFolder } from '../projects.mjs';
import { EDITS } from '../team-evidence.mjs';
import { fileLedger, followEdits, inProject } from '../team-files.mjs';
import { listCopies } from '../team-copies.mjs';
import { readRun, runsDir, tasksOf } from '../team-run.mjs';

const RECENT_MS = 7 * 86_400_000;
const DONE_MAX = 20;
const TAIL = 512 * 1024; // enough for the last message, without reading a long chat whole

/** The last saved message of a chat, or null (none, or longer than what is read). */
function lastEntry(file, seen) {
  let fd;
  try { fd = openSync(file, 'r'); } catch { return null; }
  try {
    const st = fstatSync(fd);
    const key = `${st.size}:${st.mtimeMs}`;
    if (seen?.key === key) return seen;
    const from = Math.max(0, st.size - TAIL);
    const buf = Buffer.alloc(st.size - from);
    readSync(fd, buf, 0, buf.length, from);
    const lines = buf.toString('utf8').split('\n');
    if (from) lines.shift(); // begins somewhere inside a line
    for (const line of lines.reverse()) {
      if (!line.trim()) continue;
      try { const e = JSON.parse(line); return { key, role: e.role, at: e.ts, ask: e.role === 'assistant' ? asked(e) : null }; } catch { /* cut short: the one before */ }
    }
    return { key };
  } catch { return null; } finally { closeSync(fd); }
}

/** The question a reply ends with: an acm-ask block, or Claude's own question tool. */
export function asked(e) {
  const list = (e.flow ?? []).filter((f) => f.k === 'ask').flatMap((f) => f.questions ?? []);
  for (const [, body] of String(e.text ?? '').matchAll(/```acm-ask[^\n]*\n([\s\S]*?)```/g)) {
    try { const j = JSON.parse(body); list.push(...[j.questions ?? j].flat()); } catch { /* not a question */ }
  }
  const text = list.map((q) => String(q?.question ?? '').trim()).find(Boolean);
  return text ? text.slice(0, 300) : null;
}

export function createBoard({ cfg, turns, approvals, checkOf, flowOf = () => null, reviewsOf = () => [] }) {
  const tails = new Map(); // chat -> what lastEntry() found
  // which turn changed which file: of every folder, so nested projects meet too
  let ledger = fileLedger();
  const chats = new Map(); // turn in the ledger -> its chat

  const runs = new Map(); // chat -> its team's run as it was read last
  /** The runs of agent teams, newest first: the tasks, who has them, what each waits for (team-run.mjs). */
  function works(c, byId, now) {
    let names = [];
    try { names = readdirSync(runsDir(c)).filter((f) => f.endsWith('.json')); } catch { /* none yet */ }
    const out = [];
    for (const f of names) {
      const id = f.slice(0, -5);
      const x = byId.get(id);
      if (!x) continue;
      let at;
      try { const s = statSync(resolve(runsDir(c), f)); at = `${s.mtimeMs}:${s.size}`; } catch { continue; }
      let had = runs.get(id);
      if (had?.key !== at) runs.set(id, had = { key: at, run: readRun(c, id) });
      const r = had.run;
      if (!r || !(now - (r.over ?? r.seen) < RECENT_MS)) continue;
      const live = !r.over && turns.has(id);
      const g = r.gate;
      out.push({
        chat: id, title: x.title ?? null, cwd: x.cwd, at: r.over ?? r.seen, live, summary: String(r.plan.summary ?? '').slice(0, 300), tasks: tasksOf(r, { live }),
        ...(r.over ? { outcome: r.outcome } : live ? {} : { stopped: true }), ...(g ? { gate: { state: g.state, why: g.why ?? null, command: g.command } } : {}), ...(r.error ? { error: r.error } : {}),
      });
    }
    for (const id of runs.keys()) if (!byId.has(id)) runs.delete(id);
    return out.sort((a, b) => Number(b.live) - Number(a.live) || b.at - a.at).slice(0, DONE_MAX);
  }

  const chatOf = (id) => { try { return loadChat(cfg(), id); } catch { return null; } };
  const nameOf = (id) => String(chatOf(id)?.title || id).slice(0, 80);
  const seenFrom = (path, cwd) => inProject(path, cwd) ?? path;

  /** A turn begins. Returns what follows its events. */
  function follow(chat, turn) {
    if (turns.size <= 1) { ledger = fileLedger(); chats.clear(); } // nothing runs beside it
    chats.set(turn.id, chat.id);
    ledger.start(turn.id);
    return followEdits((files) => {
      for (const s of ledger.change(turn.id, files.map((f) => resolve(chat.cwd, String(f))))) {
        for (const id of s.tasks) {
          const t = id === turn.id ? turn : turns.get(chats.get(id));
          if (!t?.emit || t.id !== id) continue; // over: its reply is written
          const cwd = id === turn.id ? chat.cwd : chatOf(chats.get(id))?.cwd ?? chat.cwd;
          t.emit({ type: 'warn', text: `Chat "${othersOf(s, id).join('", "')}" cũng sửa ${seenFrom(s.path, cwd)} trong lúc lượt này chạy. Xem lại tệp đó: thay đổi của một bên có thể đã bị ghi đè.` });
        }
      }
    });
  }
  /** The chats, other than that of turn `id`, that changed this file. */
  const othersOf = (s, id) => [...new Set(s.tasks.filter((x) => x !== id).map((x) => chats.get(x)))].filter((x) => x !== chats.get(id)).map(nameOf);
  /** Files of this turn that another chat changed while it ran: kept with the change. */
  const sharedBy = (chat, turn) => ledger.shared().filter((s) => s.tasks.includes(turn.id)).map((s) => ({ path: seenFrom(s.path, chat.cwd), chats: othersOf(s, turn.id) }));

  function view() {
    const c = cfg();
    const now = Date.now();
    const all = viewChats(c);
    const byId = new Map(all.map((x) => [x.id, x]));
    const where = (x) => ({ chat: x.id, title: x.title ?? null, cwd: x.cwd });
    const waiting = [];
    for (const [id, a] of approvals) {
      const x = byId.get(a.chatId);
      if (x) waiting.push({ kind: 'approval', id, ...where(x), at: a.at, account: x.current ?? null, ev: a.ev });
    }
    // a review package you have not decided on (review/service.mjs); whether its check still counts, the package itself tells
    for (const r of reviewsOf()) if (byId.has(r.chat) && !r.running) waiting.push({ kind: 'review', id: r.id, ...where(byId.get(r.chat)), at: r.at });
    // what a team made in a copy, for you to let into the project (team.mjs, gate: hold)
    for (const k of listCopies(c)) if (k.why === 'approve' && !k.restored && !k.busy && !k.gone && byId.has(k.chat)) waiting.push({ kind: 'approve', id: k.name, ...where(byId.get(k.chat)), at: k.at, outcome: k.outcome });
    // messages kept because nobody can be sure whether the history had them (history-journal.mjs)
    const kept = new Map();
    try { for (const d of doubts(c.hub)) if (byId.has(d.id)) { const k = kept.get(d.id) ?? { n: 0, at: 0 }; kept.set(d.id, { n: k.n + 1, at: Math.max(k.at, statSync(d.file).mtimeMs) }); } } catch { /* decided on this moment, or not to be read: next time */ }
    for (const [id, k] of kept) waiting.push({ kind: 'doubt', ...where(byId.get(id)), at: Math.round(k.at), n: k.n });
    let files = [];
    try { files = readdirSync(resolve(chatPaths(c, 'x').queue, '..')); } catch { /* no chats yet */ }
    const ids = (kind) => files.filter((f) => f.endsWith(kind)).map((f) => f.slice(0, -kind.length));
    const unsure = new Map(ids('.queue').map((id) => [id, readQueue(c, id).filter((q) => q.state === 'unknown').length]));
    // where a workflow stands in a chat (flows.mjs)
    const flows = new Map(ids('.flow').map((id) => [id, flowOf(id)]));
    const stepOf = (id) => { const f = flows.get(id); return f && f.at < f.steps.length ? { name: f.name, at: f.at + 1, of: f.steps.length, title: f.steps[f.at].title } : null; };
    const running = [];
    for (const [id, t] of turns) {
      const x = byId.get(id);
      if (!x) continue;
      const beside = [...turns].filter(([other, o]) => other !== id && sameFolder(o.cwd, t.cwd)).map(([other]) => where(byId.get(other) ?? { id: other, cwd: x.cwd }));
      running.push({ ...where(x), at: t.startedAt, account: x.current ?? null, ...(t.now ? { step: { ...t.now, detail: EDITS.test(t.now.name ?? '') || isAbsolute(t.now.detail) ? seenFrom(t.now.detail, x.cwd) : t.now.detail } } : {}), ...(t.todos ? { todos: t.todos } : {}), ...(beside.length ? { beside } : {}), ...(flows.get(id)?.state === 'running' ? { flow: stepOf(id) } : {}) });
    }
    const done = [];
    for (const x of all) {
      if (unsure.get(x.id)) { waiting.push({ kind: 'delivery', ...where(x), at: Date.parse(x.updatedAt), n: unsure.get(x.id) }); continue; }
      if (turns.has(x.id)) continue;
      if (x.interrupted?.text) { waiting.push({ kind: 'cut', ...where(x), at: x.interrupted.at, text: String(x.interrupted.text).slice(0, 300), ...(x.interrupted.ask ? { ask: x.interrupted.ask } : {}) }); continue; }
      const flow = flows.get(x.id);
      if (flow?.state === 'paused') { waiting.push({ kind: 'flow', ...where(x), at: flow.since, why: flow.why, flow: stepOf(x.id) }); continue; }
      const at = Date.parse(x.updatedAt);
      if (!(now - at < RECENT_MS)) continue;
      const last = lastEntry(chatPaths(c, x.id).transcript, tails.get(x.id));
      tails.set(x.id, last);
      if (!last?.role) continue; // nothing said yet
      if (last.ask) { waiting.push({ kind: 'ask', ...where(x), at, text: last.ask }); continue; }
      const cp = x.checkpoints?.at(-1);
      const mine = cp && !cp.undone && Date.parse(cp.at) >= Date.parse(last.at) ? cp : null; // of the last turn, not an earlier one
      const state = mine && !mine.outcome ? checkOf(c, x, mine) : null;
      const row = { ...where(x), at, account: x.current ?? null, ...(mine ? { files: mine.files, ok: mine.ok !== false, ...(mine.outcome ? { outcome: mine.outcome } : {}), ...(state ? { check: state } : {}) } : {}) };
      if (state?.state === 'failed') waiting.push({ kind: 'failed', ...row }); else if (last.role === 'assistant') done.push(row);
    }
    for (const id of tails.keys()) if (!byId.has(id)) tails.delete(id);
    const shared = ledger.shared().map((s) => {
      const between = [...new Set(s.tasks.map((id) => chats.get(id)))].filter((id) => byId.has(id)).map((id) => where(byId.get(id)));
      return { path: seenFrom(s.path, between[0]?.cwd ?? '.'), chats: between, now: s.tasks.some((id) => turns.get(chats.get(id))?.id === id) };
    }).filter((s) => s.now).map(({ now: _, ...s }) => s);
    done.sort((a, b) => b.at - a.at);
    return { waiting, running, done: done.slice(0, DONE_MAX), shared, works: works(c, byId, now) };
  }

  return { follow, sharedBy, view };
}
