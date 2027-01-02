/*
 * What a chat's work has to do before you call it done: your own list, one line a requirement, each with how it is shown:
 * by a command (its own, or the project's check) that ACVX runs, or by you, who looked at it. Kept with the chat.
 *
 * The state of a line comes from what ran and how it ended, never from what an agent says: nothing here lets one set it.
 * It belongs to the files as they were (a snapshot): once one is different the line is old. What another agent finds when
 * it reads the work (team.mjs reviewItems) is shown beside it and changes no state.
 */
import { randomUUID } from 'node:crypto';

import { changes, snapshot, snapshotAllowed } from './checkpoint.mjs';
import { ownWords } from './handoff.mjs';
import { loadChat, readChatTranscript, saveChat } from './chats.mjs';
import { normCwd, projectCheck } from './projects.mjs';
import { commandProblem, judgeRun, runCheck } from './verify.mjs';

export const ITEMS_MAX = 30;
const TEXT_MAX = 300;
const HOWS = ['project', 'command', 'you'];
const fail = (status, message) => Object.assign(new Error(message), { status });

/** Lines to begin with, out of your own last long message: its list, else its sentences. No AI is asked; you change them. */
export function suggestItems(entries) {
  const asked = entries.filter((e) => e.role === 'user' && !e.injected && typeof e.text === 'string').map((e) => ownWords(e.text).trim()).filter((t) => t.length > 20);
  const text = asked.findLast((t) => /^\s*(?:[-*•]|\d+[.)])\s+/m.test(t)) ?? asked.at(-1);
  if (!text) return [];
  const list = [...text.matchAll(/^\s*(?:[-*•]|\d+[.)])\s+(.+)$/gm)].map((m) => m[1]);
  const lines = list.length > 1 ? list : text.split(/(?<=[.!?;])\s+|\n+/);
  return [...new Set(lines.map((s) => s.replace(/\s+/g, ' ').trim().slice(0, TEXT_MAX)).filter((s) => s.length > 5))].slice(0, 12);
}

/** Your list as you saved it. A line whose words or command are others now has nothing to show for it any more. */
export function mergeItems(input, old = []) {
  if (!Array.isArray(input)) throw fail(400, 'Danh sách nghiệm thu không hợp lệ');
  if (input.length > ITEMS_MAX) throw fail(400, `Nhiều nhất ${ITEMS_MAX} tiêu chí`);
  const seen = new Set();
  return input.map((x) => {
    const text = String(x?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, TEXT_MAX);
    if (!text) throw fail(400, 'Tiêu chí trống');
    const how = HOWS.includes(x.how) ? x.how : 'you';
    const command = how === 'command' ? String(x.command ?? '').trim() : null;
    const wrong = how === 'command' ? commandProblem(command) : null;
    if (wrong) throw fail(400, wrong);
    const was = old.find((o) => o.id === x.id && !seen.has(o.id));
    if (was) seen.add(was.id);
    const same = was && was.text === text && was.how === how && (was.command ?? null) === command;
    return { id: was?.id ?? randomUUID().slice(0, 8), text, how, ...(command ? { command } : {}), ...(same && was.proof ? { proof: was.proof } : {}) };
  });
}

/**
 * How one line stands: passed, partial, failed, stale, unverified, or blocked (nothing can show it: the project has no check,
 * or the command did not start). `moved`: the files that are others now than what its proof looked at; null: cannot be told.
 */
export function stateOf(item, { moved = [], check = null } = {}) {
  const p = item.proof;
  if (item.how === 'project' && !check) return { state: 'blocked', why: 'nocheck' };
  if (!p) return { state: 'unverified', why: 'none' };
  if (item.how === 'project' && p.command !== check.command) return { state: 'stale', why: 'command' };
  const own = p.you ? { state: p.ok ? 'passed' : 'failed' } : judgeRun(p);
  if (own.why === 'start') return { state: 'blocked', why: 'start' };
  if (own.state === 'failed' || own.state === 'unverified') return own;
  if (!moved) return { state: 'stale', why: 'unknown' };
  return moved.length ? { state: 'stale', why: 'files' } : own;
}

/** All of them together. Only lines that all passed make a pass. */
export function overall(states) {
  if (!states.length) return 'none';
  const has = (s) => states.includes(s);
  if (states.every((s) => s === 'passed')) return 'passed';
  return has('failed') ? 'failed' : has('stale') ? 'stale' : has('blocked') ? 'blocked' : has('passed') || has('partial') ? 'partial' : 'unverified';
}

/** `busy(key)`: a turn or a check runs in that folder. `review(chat, items, signal)`: another agent reads the work. */
export function createAcceptance({ cfg, env = process.env, busy = () => false, review = null }) {
  const active = new Map(); // chat -> { key, ctl, what, item, since, done }

  const mark = (c, cwd) => (snapshotAllowed(cwd) ? snapshot(c, cwd, 'acm: nghiệm thu', { env }) : Promise.resolve(null));
  const put = (c, id, change) => { const chat = loadChat(c, id); if (!chat.accept) return; change(chat.accept); saveChat(c, chat); };

  async function view(id) {
    const c = cfg();
    const chat = loadChat(c, id);
    const items = chat.accept?.items ?? [];
    const check = projectCheck(c, chat.cwd);
    const key = normCwd(chat.cwd);
    const job = active.get(id);
    const shut = busy(key);
    const trees = [...new Set([...items.map((i) => i.proof?.tree), chat.accept?.read?.tree].filter(Boolean))];
    const moved = new Map();
    if (trees.length && !shut && !job) {
      const now = await mark(c, chat.cwd).catch(() => null);
      for (const t of trees) moved.set(t, now ? await changes(c, chat.cwd, t, now, { env }).then((l) => l.map((f) => f.path), () => null) : null);
    }
    const rows = items.map(({ proof, ...i }) => {
      // while something runs there the files may be others by now: no pass until they are compared
      const s = shut || job ? (proof || i.how === 'project' ? { ...stateOf({ ...i, proof }, { check, moved: null }), looking: true } : { state: 'unverified', why: 'none' })
        : stateOf({ ...i, proof }, { check, moved: proof?.tree ? moved.get(proof.tree) : proof ? null : [] });
      const { tree, ...shown } = proof ?? {};
      return { ...i, ...s, ...(proof ? { proof: shown } : {}), ...(s.why === 'files' ? { moved: moved.get(proof.tree).slice(0, 5) } : {}) };
    });
    const read = chat.accept?.read;
    return {
      items: rows, state: overall(rows.map((r) => r.state)), at: chat.accept?.at ?? null, project: check ? { command: check.command } : null, busy: shut,
      running: job ? { what: job.what, item: job.item, ms: Date.now() - job.since } : null,
      ...(read ? { read: { at: read.at, by: read.by, notes: read.notes, ...(read.error ? { error: read.error } : {}), old: !(read.tree && moved.get(read.tree)?.length === 0) } } : {}),
      ...(items.length ? {} : { suggest: suggestItems(readChatTranscript(c, id)) }),
    };
  }

  function begin(id, what, work) {
    const c = cfg();
    const chat = loadChat(c, id);
    if (!chat.accept?.items?.length) throw fail(409, 'Chat này chưa có tiêu chí nghiệm thu');
    const key = normCwd(chat.cwd);
    if (busy(key)) throw fail(409, 'Có lượt đang chạy trong thư mục này. Chờ xong rồi kiểm tra.');
    if ([...active.values()].some((j) => j.key === key)) throw fail(409, 'Thư mục này đang được kiểm tra');
    const job = { key, ctl: new AbortController(), what, item: null, since: Date.now(), done: null };
    active.set(id, job);
    job.done = work(c, chat, job).catch(() => {}).finally(() => active.delete(id)); // what it did not get to stays as it was
  }

  /** Runs what shows these lines (all of them: no `ids`), each command once. */
  function run(id, ids = null) {
    begin(id, 'run', async (c, chat, job) => {
      const check = projectCheck(c, chat.cwd);
      const todo = new Map(); // command -> the lines it shows
      for (const i of chat.accept.items) {
        const command = i.how === 'project' ? check?.command : i.command;
        if (command && (!ids || ids.includes(i.id))) todo.set(command, [...(todo.get(command) ?? []), i]);
      }
      for (const [command, items] of todo) {
        if (job.ctl.signal.aborted) return;
        job.item = items[0].id;
        const before = await mark(c, chat.cwd);
        const { output, ...r } = await runCheck({ command, cwd: chat.cwd, env, minutes: check?.minutes, signal: job.ctl.signal });
        const tree = await mark(c, chat.cwd);
        const moved = before && tree ? (await changes(c, chat.cwd, before, tree, { env })).map((f) => f.path) : [];
        const proof = { ...r, ...(tree ? { tree } : {}), ...(moved.length ? { changed: moved.slice(0, 5) } : {}), tail: output.trim().slice(-1500) };
        put(c, id, (a) => { for (const i of a.items) if (items.some((x) => x.id === i.id && x.text === i.text && x.command === i.command && x.how === i.how)) i.proof = proof; });
      }
    });
  }

  return {
    view,
    run,
    save(id, input) {
      if (active.has(id)) throw fail(409, 'Đang kiểm tra. Chờ xong hoặc dừng lại rồi sửa danh sách.');
      const c = cfg();
      const chat = loadChat(c, id);
      const items = mergeItems(input, chat.accept?.items);
      if (items.length) chat.accept = { ...chat.accept, items, at: new Date().toISOString() }; else delete chat.accept;
      saveChat(c, chat);
    },
    /** You looked at it yourself. Only for a line that is yours to show. */
    async tick(id, item, ok) {
      const c = cfg();
      const chat = loadChat(c, id);
      if (chat.accept?.items.find((i) => i.id === item)?.how !== 'you') throw fail(409, 'Tiêu chí này do lệnh kiểm tra quyết định');
      if (busy(normCwd(chat.cwd))) throw fail(409, 'Có lượt đang chạy trong thư mục này. Chờ xong rồi kiểm tra.');
      const tree = ok === null ? null : await mark(c, chat.cwd);
      put(c, id, (a) => { const i = a.items.find((x) => x.id === item); if (!i) return; if (ok === null) delete i.proof; else i.proof = { you: true, ok: Boolean(ok), at: new Date().toISOString(), ...(tree ? { tree } : {}) }; });
    },
    /** Another agent reads the work against the list. It can change nothing, and its word is no state. */
    read(id) {
      if (!review) throw fail(409, 'Không đối chiếu được');
      begin(id, 'read', async (c, chat, job) => {
        const tree = await mark(c, chat.cwd);
        const r = await review(c, chat, chat.accept.items, job.ctl.signal).catch((e) => ({ error: e.message }));
        if (job.ctl.signal.aborted) return;
        put(c, id, (a) => { a.read = { at: new Date().toISOString(), by: r.by ?? null, notes: (r.notes ?? []).filter((n) => a.items.some((i) => i.id === n.item)), ...(r.error ? { error: String(r.error).slice(0, 500) } : {}), ...(tree ? { tree } : {}) }; });
      });
    },
    stop(id) { active.get(id)?.ctl.abort(); },
    at: (key) => [...active.values()].some((j) => j.key === key && j.what === 'run'),
    /** A turn begins there: what it changes would mix with the check. Resolves once nothing runs. */
    stopFolder(key) {
      const jobs = [...active.values()].filter((j) => j.key === key);
      for (const j of jobs) j.ctl.abort();
      return jobs.length ? Promise.allSettled(jobs.map((j) => j.done)) : null;
    },
    close() { for (const j of active.values()) j.ctl.abort(); },
    idle: () => Promise.allSettled([...active.values()].map((j) => j.done)),
  };
}
