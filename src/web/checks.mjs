/*
 * The checks of what a turn changed, for the server: it follows the tests and builds the agent runs
 * during a turn, and runs the project's own check command when you ask (or after each turn, when you
 * set that). See verify.mjs for what a result is worth.
 *
 * Kept with the chat: the command, how it ended, when, the snapshot it belongs to and a mark of each file
 * outside Git that you named (check-inputs.mjs). What it printed stays in memory only.
 */
import { changes, snapshot } from '../checkpoint.mjs';
import { inputsMoved, markInputs } from '../check-inputs.mjs';
import { loadChat, saveChat } from '../chats.mjs';
import { normCwd, projectCheck } from '../projects.mjs';
import { stepDetail } from '../step-ledger.mjs';
import { checkWatcher } from '../team-evidence.mjs';
import { runCheck, standing, verdict } from '../verify.mjs';

const RUNS_MAX = 6; // of the agent, per turn
const OUTPUT_KEPT = 20; // checks whose output can still be shown
const LOOK_EVERY_MS = 20_000; // a phone asks every few seconds

/**
 * Follows one agent's turn. Each check also gets a snapshot of the folder as it ended: a change made
 * by a command (which no edit step tells of) shows when the turn is over.
 */
export function followChecks(cfg, cwd) {
  const names = projectCheck(cfg, cwd)?.inputs;
  const watch = checkWatcher({ onCheck: (run) => { run.inputs = markInputs(cfg, cwd, names); run.tree = snapshot(cfg, cwd, 'acm: sau khi kiểm tra').catch(() => null); } });
  return {
    event(ev) { if (!ev?.task) watch.event('chat', ev); }, // a team follows its own (team.mjs)
    /** The turn is over and left the folder as `post`. */
    async finish(post) {
      const out = [];
      const inputs = markInputs(cfg, cwd, names);
      for (const r of watch.runs().slice(-RUNS_MAX)) {
        const tree = await r.tree;
        const same = !inputsMoved(r.inputs, inputs).length && (tree ? await changes(cfg, cwd, tree, post).then((l) => !l.length, () => false) : !r.stale);
        out.push({ by: 'agent', kind: r.kind, wide: r.wide, command: stepDetail(r.text, 200), exit: r.exit ?? (r.ok ? 0 : 1), at: new Date(r.at).toISOString(),
          ...(r.ms == null ? {} : { ms: r.ms }), ...(r.counts ? { counts: r.counts } : {}), ...(names?.length ? { inputs } : {}), ...(r.stale || !same ? { stale: true } : {}) });
      }
      return out;
    },
  };
}

/** `onResult(chat, cp, run)`: the project's own check gave a result, and it is kept with the chat. */
export function createChecks({ cfg, env, busy, onResult = () => {} }) {
  const active = new Map(); // folder -> { chat, cp, at, tail, ctl, done }
  const printed = new Map(); // `${chat}/${cp}` -> output
  const looked = new Map(); // chat -> { cp, at, stale, looking }: for the phone

  const find = (c, id, cpId) => {
    const chat = loadChat(c, id);
    return { chat, cp: (chat.checkpoints ?? []).find((x) => x.id === cpId) };
  };

  async function run(c, chat, cp, check, job) {
    const before = await snapshot(c, chat.cwd, 'acm: trước khi kiểm tra');
    const had = markInputs(c, chat.cwd, check.inputs);
    const r = await runCheck({ command: check.command, cwd: chat.cwd, env, minutes: check.minutes, signal: job.ctl.signal, onOutput: (d) => { job.tail = (job.tail + d).slice(-4000); } });
    const { output, ...record } = r;
    const after = await snapshot(c, chat.cwd, 'acm: sau khi kiểm tra');
    const inputs = markInputs(c, chat.cwd, check.inputs);
    const moved = [...(await changes(c, chat.cwd, before, after)).map((f) => f.path), ...inputsMoved(had, inputs)];
    const kept = { ...record, command: stepDetail(record.command, 200), tree: after, ...(check.inputs ? { inputs } : {}), ...(moved.length ? { changed: moved.slice(0, 5) } : {}) };
    printed.delete(`${chat.id}/${cp.id}`);
    printed.set(`${chat.id}/${cp.id}`, output);
    if (printed.size > OUTPUT_KEPT) printed.delete(printed.keys().next().value);
    const fresh = find(c, chat.id, cp.id);
    if (!fresh.cp) return kept; // taken out meanwhile
    fresh.cp.checks = [...(fresh.cp.checks ?? []).filter((x) => x.by !== 'acvx'), kept];
    saveChat(c, fresh.chat);
    onResult(fresh.chat, fresh.cp, kept);
    return kept;
  }

  /** Starts the project's check for the newest change of a chat. Throws what is in the way. */
  function start(id, cpId) {
    const c = cfg();
    const { chat, cp } = find(c, id, cpId);
    if (!cp || cp !== chat.checkpoints.at(-1) || cp.undone) throw new Error('Chỉ kiểm tra được thay đổi mới nhất, chưa hoàn tác, của chat');
    const check = projectCheck(c, chat.cwd);
    if (!check) throw new Error('Dự án này chưa có lệnh kiểm tra');
    const key = normCwd(chat.cwd);
    if (busy(key)) throw new Error('Có lượt đang chạy trong thư mục này. Chờ xong rồi kiểm tra.');
    if (active.has(key)) throw new Error('Thư mục này đang được kiểm tra');
    const job = { chat: id, cp: cpId, at: Date.now(), tail: '', ctl: new AbortController(), done: null };
    active.set(key, job);
    job.done = run(c, chat, cp, check, job).finally(() => active.delete(key));
    job.done.catch(() => {}); // shown as not checked
    return job;
  }

  /** How the check of one change stands, looked at against the folder as it is now. */
  async function view(id, cpId) {
    const c = cfg();
    const { chat, cp } = find(c, id, cpId);
    if (!cp) throw new Error('Không còn mốc này');
    const key = normCwd(chat.cwd);
    const job = active.get(key);
    const mine = job?.chat === id && job.cp === cpId ? job : null;
    const runs = cp.checks ?? [];
    const out = { runs, project: projectCheck(c, chat.cwd), running: mine ? { ms: Date.now() - mine.at, tail: mine.tail } : null, stale: false, busy: busy(key) };
    const last = runs.findLast((r) => r.by === 'acvx');
    if (!mine && last) out.output = (printed.get(`${id}/${cpId}`) ?? '').slice(-8000);
    if (!mine && !out.busy) {
      const now = await moved(c, chat, cp);
      out.stale = now.length > 0;
      if (now[0]) out.moved = now.slice(0, 5);
    }
    return out;
  }

  /** The files that are different now from what the check of `cp` looked at, also those outside Git that you named. */
  async function moved(c, chat, cp) {
    const runs = cp.checks ?? [];
    if (!['passed', 'partial'].includes(verdict(runs).state)) return []; // nothing to lose
    const own = runs.findLast((r) => r.by === 'acvx');
    const inputs = inputsMoved((own ?? runs.at(-1)).inputs, markInputs(c, chat.cwd, projectCheck(c, chat.cwd)?.inputs));
    try { return [...inputs, ...(await changes(c, chat.cwd, own?.tree ?? cp.post, await snapshot(c, chat.cwd, 'acm: xem kết quả kiểm tra'))).map((f) => f.path)]; }
    catch { return ['']; } // cannot be compared any more: it does not count
  }

  /** How a change stands, at once: the folder is looked at in the background, now and then. */
  function quick(c, chat, cp) {
    const newest = cp.id === chat.checkpoints.at(-1).id;
    if (!newest || !['passed', 'partial'].includes(verdict(cp.checks).state)) return standing(cp.checks, { newest });
    if (busy(normCwd(chat.cwd))) return standing(cp.checks, { busy: true });
    const tree = cp.checks.findLast((r) => r.by === 'acvx')?.tree ?? cp.post;
    let l = looked.get(chat.id);
    if (l?.tree !== tree) looked.set(chat.id, l = { tree, at: 0, stale: null, looking: false });
    if (!l.looking && Date.now() - l.at > LOOK_EVERY_MS) {
      l.looking = true;
      moved(c, chat, cp).then((x) => { l.stale = x.length > 0; l.at = Date.now(); l.looking = false; });
    }
    return standing(cp.checks, { stale: Boolean(l.stale), known: l.stale !== null });
  }

  return {
    start,
    view,
    quick,
    /** What the check of a change is still worth, against the folder as it is now: { state, why? } (verdict.js). */
    async holds(id, cpId) {
      const c = cfg();
      const { chat, cp } = find(c, id, cpId);
      return cp ? standing(cp.checks, { stale: (await moved(c, chat, cp)).length > 0 }) : { state: 'unverified', why: 'none' };
    },
    /** After a turn: the project's check, when you asked for one each time. */
    auto(id, cpId) {
      try { if (projectCheck(cfg(), loadChat(cfg(), id).cwd)?.auto) start(id, cpId); } catch { /* the folder is busy again: you can still start it */ }
    },
    stop(id, cpId) { for (const j of active.values()) if (j.chat === id && j.cp === cpId) j.ctl.abort(); },
    /** A turn starts there: its changes would mix with the check's. Resolves once nothing runs. */
    stopFolder(key) {
      const job = active.get(key);
      job?.ctl.abort();
      return job ? job.done.then(() => {}, () => {}) : null;
    },
    /** A check runs in that folder. */
    at: (key) => active.has(key),
    close() { for (const j of active.values()) j.ctl.abort(); },
    /** Every running check is over (tests). */
    idle: () => Promise.allSettled([...active.values()].map((j) => j.done)),
  };
}
