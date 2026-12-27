/*
 * Review packages: one change of a chat, exactly as it was, with the project's own check run on a clean copy of it, and
 * your decision on that. Off until you turn it on. A decision is only written down here: nothing is committed, pushed,
 * merged or sent, and no agent hears of it.
 */
import { join } from 'node:path';

import { changes, fileDiff, snapshot } from '../checkpoint.mjs';
import { inputsMoved, markInputs } from '../check-inputs.mjs';
import { listChats, loadChat } from '../chats.mjs';
import { projectCheck } from '../projects.mjs';
import { stepDetail } from '../step-ledger.mjs';
import { runCheck } from '../verify.mjs';
import { ENOUGH, evidence } from './evidence.mjs';
import { CHANGED, openReviews, reviewDir, ReviewError } from './store.mjs';
import { clearLeft, makeWorkspace } from './workspace.mjs';

export { ReviewError };
const OFF = 'Gói duyệt đang tắt';
const OUTPUT_KEPT = 10;

/** `busy(cwd)`: a turn runs in that folder. `at`: see store.mjs. */
export function createReviews({ cfg, env = process.env, busy = () => false, now = Date.now, at }) {
  let store = null;
  let ended = false;
  const active = new Map(); // package -> { ctl, tail, since, done }
  const printed = new Map(); // package -> what its last check printed, in memory only

  const work = (c) => join(reviewDir(c.hub), 'work');
  function open(c = cfg()) {
    if (ended) throw new ReviewError('ACVX đang đóng');
    if (c.review?.on !== true) throw new ReviewError(OFF);
    if (!store) {
      store = openReviews({ dir: reviewDir(c.hub), now, at });
      clearLeft(work(c)); // nobody else has the file open, so nobody else is at work there
    }
    return store;
  }
  const chatOf = (c, id) => { try { return loadChat(c, id); } catch { throw new ReviewError('Không còn chat của gói này', 404); } };
  const commandOf = (check) => check?.command ?? null;

  /** The files of the project that are not as the package has them; null when nobody can tell. */
  async function moved(c, r, chat) {
    try {
      const check = projectCheck(c, chat.cwd);
      const files = (await changes(c, chat.cwd, r.tree, await snapshot(c, chat.cwd, 'acm: xem gói duyệt'))).map((f) => f.path);
      const had = r.run?.result?.inputs;
      return [...files, ...(had || r.run?.state === 'ended' ? inputsMoved(had ?? {}, markInputs(c, chat.cwd, check?.inputs)) : [])];
    } catch { return null; }
  }
  const where = (chat) => ({ title: chat.title ?? null, cwd: chat.cwd });

  async function look(c, r) {
    const chat = chatOf(c, r.chat);
    const check = projectCheck(c, chat.cwd);
    const away = await moved(c, r, chat);
    return { chat, check, away, now: evidence(r.run, { moved: away, command: commandOf(check) }) };
  }

  async function view(id) {
    const c = cfg();
    let r = open(c).get(id);
    let seen = await look(c, r);
    // the check ended, or somebody decided, while the folder was looked at
    const after = open().get(id);
    if (after.version !== r.version) { r = after; seen = await look(c, r); }
    const { chat, check, away, now: is } = seen;
    const job = active.get(r.id);
    const { inputs, ...result } = r.run?.result ?? {};
    return {
      id: r.id, chat: r.chat, change: r.change, state: r.state, version: r.version, at: r.at, decided: r.decided, given: r.evidence, ...where(chat),
      files: await changes(c, chat.cwd, r.base, r.tree).catch(() => null),
      now: is, moved: away?.slice(0, 5) ?? null, busy: busy(chat.cwd),
      command: commandOf(check),
      run: r.run ? { state: r.run.state, at: r.run.at, command: stepDetail(r.run.command, 200), ...(r.run.result ? { result } : {}) } : null,
      running: job ? { ms: now() - job.since, tail: job.tail } : null,
      output: job || !r.run ? '' : (printed.get(r.id) ?? '').slice(-8000),
      // the server decides on it once more
      canApprove: r.state === 'open' && ENOUGH.includes(is.state) && !busy(chat.cwd),
    };
  }

  async function check(c, r, chat, how, run, job) {
    let result = null;
    let ws = null;
    try {
      const had = markInputs(c, chat.cwd, how.inputs);
      ws = await makeWorkspace(c, chat.cwd, r.tree, { root: work(c), env, tag: r.id, inputs: how.inputs, signal: job.ctl.signal });
      const before = await ws.tree();
      // what is linked in may read the project's own files: then those have to be the package's too, before and after
      const apart = async () => ws.linked && (await moved(c, { ...r, run: null }, chat))?.length !== 0;
      const drifted = await apart();
      const { output, command: _, by: __, ...said } = await runCheck({ command: how.command, cwd: ws.path, env: { ...env, GIT_CEILING_DIRECTORIES: work(c) }, minutes: how.minutes, signal: job.ctl.signal, onOutput: (d) => { job.tail = (job.tail + d).slice(-4000); } });
      printed.delete(r.id);
      printed.set(r.id, output);
      if (printed.size > OUTPUT_KEPT) printed.delete(printed.keys().next().value);
      const after = await ws.tree();
      const inputs = markInputs(c, chat.cwd, how.inputs);
      const other = drifted || await apart() || before !== after || inputsMoved(had, inputs).length > 0;
      result = { ...said, before, after, inputs, ...(other ? { changed: true } : {}) };
    } catch (e) { if (!job.ctl.signal.aborted) job.failed = e.message; }
    finally {
      ws?.remove();
      if (!result) printed.set(r.id, job.ctl.signal.aborted ? '' : `ACVX: ${job.failed}`);
      active.delete(r.id);
      try { store?.end(run, result); } catch { /* the file cannot be written: opened again, that run is one that was cut off */ }
    }
  }

  return {
    on: () => cfg().review?.on === true,
    list() {
      const c = cfg();
      const chats = new Map(listChats(c).map((x) => [x.id, x]));
      return open(c).all().filter((r) => chats.has(r.chat)).map((r) => ({ id: r.id, chat: r.chat, ...where(chats.get(r.chat)), state: r.state, at: r.at, decided: r.decided }));
    },
    /** Those nobody has decided on, for the board. Nothing when it cannot be read. */
    waiting() {
      try { return cfg().review?.on === true ? open().all().filter((r) => r.state === 'open').map((r) => ({ id: r.id, chat: r.chat, at: r.at, running: active.has(r.id) })) : []; } catch { return []; }
    },
    create(chatId, change) {
      const c = cfg();
      const s = open(c);
      const chat = chatOf(c, chatId);
      const cp = (chat.checkpoints ?? []).find((x) => x.id === change);
      if (!cp?.files || cp.undone || cp.live) throw new ReviewError('Chỉ tạo được gói duyệt cho thay đổi còn nguyên của một lượt đã xong');
      return s.create({ chat: chat.id, change: cp.id, base: cp.pre, tree: cp.post });
    },
    view,
    async diff(id, path) {
      const c = cfg();
      const r = open(c).get(id);
      const chat = chatOf(c, r.chat);
      if (!(await changes(c, chat.cwd, r.base, r.tree)).some((f) => f.path === path)) throw new ReviewError('Tệp này không có trong gói', 404);
      return fileDiff(c, chat.cwd, r.base, r.tree, path);
    },
    /** Starts the project's check on a clean copy. */
    run(id) {
      const c = cfg();
      const s = open(c);
      const r = s.get(id);
      const chat = chatOf(c, r.chat);
      const how = projectCheck(c, chat.cwd);
      if (!how) throw new ReviewError('Dự án này chưa có lệnh kiểm tra');
      const n = s.begin(r.id, how.command);
      const job = { ctl: new AbortController(), tail: '', since: now(), done: null };
      active.set(r.id, job);
      printed.delete(r.id);
      job.done = check(c, r, chat, how, n, job);
    },
    stop(id) { active.get(id)?.ctl.abort(); },
    /** `decision`: approve or return. `version`: of what you saw. */
    async decide(id, { decision, version }) {
      if (!['approve', 'return'].includes(decision) || !Number.isSafeInteger(version)) throw new ReviewError('Quyết định không hợp lệ', 400);
      const c = cfg();
      const r = open(c).get(id);
      if (r.version !== version || r.state !== 'open') throw new ReviewError(CHANGED);
      if (active.has(r.id)) throw new ReviewError('Đang kiểm tra gói này. Chờ xong hoặc dừng lại rồi quyết định.');
      const { chat, now: is } = await look(c, r);
      if (decision === 'approve') {
        if (busy(chat.cwd)) throw new ReviewError('Có lượt đang chạy trong thư mục này. Chờ xong rồi duyệt.');
        if (!ENOUGH.includes(is.state)) throw new ReviewError(is.state === 'stale' ? 'Kết quả kiểm tra đã cũ, nên không duyệt được' : 'Chưa có kết quả kiểm tra đạt, nên không duyệt được');
      }
      open().decide(r.id, version, decision === 'approve' ? 'approved' : 'returned', is);
    },
    /** Turned off: checks end, the file is closed and kept. */
    async off() {
      for (const j of active.values()) j.ctl.abort();
      await Promise.allSettled([...active.values()].map((j) => j.done));
      store?.close(); store = null;
    },
    /** ACVX closes: at once, and it is not opened again. A check that has not ended is one that was cut off. */
    end() { ended = true; for (const j of active.values()) j.ctl.abort(); },
    idle: () => Promise.allSettled([...active.values()].map((j) => j.done)),
    close() { ended = true; for (const j of active.values()) j.ctl.abort(); store?.close(); store = null; },
  };
}
