/*
 * A queue of jobs you watch over (the "night shift" of 2.5.0; it does not run overnight on its own). Off until you turn
 * it on for a project. One Codex account, at most three jobs, one at a time, and you start each one.
 *
 * A job works on a copy of one commit and may write only the paths you listed (limits.mjs tries that first, each time;
 * where it does not hold, a job can be planned and not started). What comes of it waits for you: only your approval
 * writes it into the project, and nothing is committed, pushed, installed or sent.
 *
 * A job goes on without you in one case: the account had no quota, the agent had done nothing yet, you had allowed it
 * for this job, and not a day has passed since. Whatever is not known stays `unknown`, and is not run again.
 */
import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { listProfiles } from '../config.mjs';
import { profileEnv } from '../profiles.mjs';
import { normCwd, projectAccounts, projectCheck, sameFolder } from '../projects.mjs';
import { runCodexTurn } from '../runners.mjs';
import { checkScope } from '../team-evidence.mjs';
import { testCounts } from '../test-counts.mjs';
import { plainText } from '../tool-output.mjs';
import { cleanBase, listed, space } from './copy.mjs';
import { agentArgs, tryLimits, within } from './limits.mjs';
import { NightError, nightDir, openNights } from './store.mjs';

export { NightError };
export const MOST = 3; // jobs that are planned, running or waiting for quota
export const MINUTES = 40; // of one job: three make two hours
const DAY = 24 * 3_600_000;
const OPEN = ['waiting', 'running', 'quota'];
const OFF = 'Hàng việc đang tắt cho dự án này';

/** `busy(cwd)`: a turn runs in that folder. `quiet()`: ACVX was opened safely, nothing goes on by itself. `run`, `probe`: the tests' own. */
export function createNights({ cfg, env = process.env, busy = () => false, quiet = () => false, now = Date.now, run = runCodexTurn, probe = tryLimits }) {
  let store = null;
  let ended = false;
  let active = null; // { id, ctl, since, done }
  let starting = false;

  const isOn = (c, cwd) => Boolean(normCwd(cwd)) && (c.night?.projects ?? []).some((p) => sameFolder(p, cwd));
  const work = (c) => join(nightDir(c.hub), 'work');
  const at = (c, id) => space(work(c), id);
  function open(c = cfg()) {
    if (ended) throw new NightError('ACVX đang đóng');
    if (!store) {
      store = openNights({ dir: nightDir(c.hub), now });
      // nobody else has the file open: what no job here is waiting to be decided on, goes
      const keep = new Set(store.all().filter((j) => ['review', 'unknown', 'applying', 'failed'].includes(j.state)).map((j) => j.id));
      let names = [];
      try { names = readdirSync(work(c)); } catch { /* nothing yet */ }
      for (const n of names) if (/^(try-)?[0-9a-f]{12,16}$/.test(n) && !keep.has(n)) try { (n.startsWith('try-') ? { remove: () => rmSync(join(work(c), n), { recursive: true, force: true }) } : at(c, n)).remove(); } catch { /* the next time */ }
    }
    return store;
  }
  const bin = (c) => c.providers.codex?.bin || 'codex';
  /** The accounts a job may have: Codex by itself, not a service that only speaks like it. */
  function accounts(c, cwd) {
    const of = projectAccounts(c, cwd);
    return listProfiles(c).filter((p) => p.provider === 'codex' && !p.backend && p.enabled !== false && !(of?.only && !of.use.includes(p.name))).map((p) => p.name);
  }
  const accountOf = (c, j) => {
    if (!accounts(c, j.cwd).includes(j.account)) throw new NightError('Tài khoản của việc này không còn dùng được cho dự án. Tạo việc mới với tài khoản khác.');
    return listProfiles(c).find((p) => p.name === j.account);
  };
  const limitsOf = (c, cwd, account) => {
    const profile = listProfiles(c).find((p) => p.name === account);
    const e = profileEnv(profile, env);
    return probe({ bin: bin(c), env: e, root: work(c), secrets: [cwd, e.CODEX_HOME ?? profile.home].filter(Boolean) });
  };

  /** Runs one job from its start to its result. Everything it finds out is written; what cannot be is `unknown` at the next opening. */
  async function job(c, j, profile, ctl) {
    const s = at(c, j.id);
    const st = open(c);
    let steps = 0; let spawned = false; let lost = null;
    const end = (state, more = {}) => { st.move(j.id, ['running'], state, { ended: now(), ...more }); };
    try {
      const read = await s.fill(j.cwd, j.base, 'copy', { env });
      const limits = { write: j.files, read, tmp: s.tmp };
      const timer = setTimeout(() => ctl.abort(new Error('time')), j.minutes * 60_000);
      let r;
      try {
        if (ctl.signal.aborted) { end('waiting'); s.remove(); return; } // nothing was called
        st.step(j.id, 'call'); // with the disk before the agent is
        spawned = true;
        r = await run({ cfg: c, profile, cwd: s.copy, signal: ctl.signal, settings: { model: j.model ?? null, effort: null, extraArgs: agentArgs(limits) },
          prompt: ask(j), onEvent: (ev) => {
            if (ev.type !== 'tool') return;
            steps += 1;
            try { st.step(j.id, `${ev.name ?? 'tool'}: ${String(ev.detail ?? '')}`); } catch (e) { lost ??= e; ctl.abort(e); } // it cannot be told what it does: it stops
          } });
      } finally { clearTimeout(timer); }
      const made = await s.collect(j.cwd, j.base, j.files, { env });
      const ran = steps > 0 || made.files.length > 0 || made.ignored > 0;
      const base = { tree: made.tree, changed: made.files, ignored: made.ignored, ran, tokens: r.tokens ?? null, cost: r.cost ?? null, answer: String(r.text ?? '').slice(0, 4000) };
      if (lost) throw lost;
      if (made.bad.length) return end('failed', { ...base, why: 'limits', bad: made.bad.slice(0, 20) });
      if (!r.ok) {
        const kind = r.error?.kind ?? 'error';
        const said = { ...base, error: String(r.error?.message ?? '').slice(0, 400) };
        if (kind === 'aborted') return end('failed', { ...said, why: ctl.signal.reason?.message === 'time' ? 'time' : 'stopped' });
        if (kind === 'quota' && !ran) return end('quota', { ...said, why: 'quota', quotaSince: j.quotaSince ?? now(), until: r.error.resetAt ?? null });
        if (kind === 'unconfirmed' || ran) return end('unknown', { ...said, why: kind });
        return end('failed', { ...said, why: kind });
      }
      st.step(j.id, 'check');
      const check = made.files.length ? await checked(c, j, s, made.tree, ctl.signal) : null;
      end('review', { ...base, check, why: null });
    } catch (e) {
      // the agent may have worked, or it is not known: then it stays locked
      try { end(spawned ? 'unknown' : 'failed', { why: spawned ? 'lost' : 'copy', error: String(e.message).slice(0, 400), ran: spawned ? null : false }); } catch { /* cannot be written: unknown at the next opening */ }
    } finally {
      try { s.dropFiles(); } catch { /* at the next opening */ }
    }
  }

  /** The project's own check, on a fresh copy of the result and within the same limits: it runs what the agent wrote. */
  async function checked(c, j, s, tree, signal) {
    const how = projectCheck(c, j.cwd);
    if (!how) return null;
    try {
      const read = await s.fill(j.cwd, tree, 'check', { env });
      const since = now();
      const r = await within({ bin: bin(c), env: profileEnv(listProfiles(c).find((p) => p.name === j.account), env), cwd: s.check, limits: { write: ['.'], read, tmp: s.tmp }, command: how.command, ms: how.minutes * 60_000, signal });
      const scope = checkScope(how.command);
      const counts = scope?.kind === 'build' ? null : testCounts(r.output);
      return { command: how.command, exit: r.code, end: r.end, ms: now() - since, wide: scope?.wide ?? true, ...(counts ? { counts } : {}), output: plainText(r.output).slice(-6000) };
    } catch (e) { return { command: how.command, exit: null, end: 'start', output: String(e.message).slice(0, 400) }; }
  }

  /** `self`: quota is back, and you had allowed it. */
  async function start(id, { self = false } = {}) {
    const c = cfg();
    const st = open(c);
    if (active || starting) throw new NightError('Đang có một việc chạy. Các việc chạy lần lượt.');
    starting = true;
    try {
      let j = st.get(id);
      if (!isOn(c, j.cwd)) throw new NightError(OFF);
      if (!(j.state === 'waiting' || j.state === 'quota' || (j.state === 'failed' && j.ran === false))) throw new NightError(j.state === 'unknown' ? 'Chưa rõ việc này đã làm tới đâu, nên nó bị khóa. Xem thay đổi rồi tạo việc mới nếu cần.' : 'Việc này không còn chờ chạy');
      if (j.quotaSince && now() >= j.quotaSince + DAY) {
        st.move(id, ['quota', 'waiting', 'failed'], 'failed', { why: 'late', ran: true });
        throw new NightError('Đã quá 24 giờ kể từ lần hết quota đầu tiên. Tạo việc mới nếu vẫn cần.');
      }
      const profile = accountOf(c, j);
      const l = await limitsOf(c, j.cwd, j.account);
      if (!l.ok) throw new NightError('Máy này chưa giữ được giới hạn của việc, nên ACVX chỉ lập kế hoạch và không chạy');
      if (ended || (self && quiet())) throw new NightError('ACVX đang đóng');
      j = st.move(id, ['waiting', 'quota', 'failed'], 'running', { step: 'prepare', version: j.version, began: now(), runs: (j.runs ?? 0) + 1 });
      const ctl = new AbortController();
      const me = { id, ctl, since: now(), done: null };
      active = me;
      me.done = job(c, j, profile, ctl).finally(() => { if (active === me) active = null; });
    } finally { starting = false; }
  }

  /** ACVX ended while it wrote a result into the project: what is there tells. */
  async function settle(c, j) {
    try {
      const is = [...(await at(c, j.id).standing(j.cwd, j.base, j.tree, j.changed.map((f) => f.path), { env })).values()];
      return open(c).move(j.id, ['applying'], is.every((x) => x === 'done') ? 'approved' : 'review', is.every((x) => x === 'done') ? { decided: now() } : { half: is.includes('done') });
    } catch { return j; }
  }

  const clash = (all, j) => {
    const mine = new Set((j.changed ?? []).map((f) => f.path));
    return all.filter((x) => x.id !== j.id && x.state === 'review' && sameFolder(x.cwd, j.cwd)).flatMap((x) => (x.changed ?? []).filter((f) => mine.has(f.path)).map((f) => ({ id: x.id, title: x.title, path: f.path })));
  };
  const line = (j) => ({ id: j.id, title: j.title, cwd: j.cwd, state: j.state, step: j.step, at: j.at, ended: j.ended ?? null, until: j.state === 'quota' ? j.until ?? null : null, auto: Boolean(j.auto), files: j.changed?.length ?? null, why: j.why ?? null, ran: j.ran ?? null, check: j.check ? { exit: j.check.exit, end: j.check.end } : null });

  const api = {
    isOn: (cwd) => isOn(cfg(), cwd),
    list() {
      const c = cfg();
      const on = c.night?.projects ?? [];
      if (!on.length && !store) return { on, items: [] };
      return { on, items: open(c).all().map(line) };
    },
    accounts: (cwd) => accounts(cfg(), cwd),
    async limits(cwd, account) {
      const c = cfg();
      if (!accounts(c, cwd).includes(account)) throw new NightError('Chọn một tài khoản Codex được phép dùng cho dự án này', 400);
      return limitsOf(c, cwd, account);
    },
    async add({ cwd, title, text, files, account, model = null, auto = false } = {}) {
      const c = cfg();
      if (!isOn(c, cwd)) throw new NightError(OFF);
      const what = String(text ?? '').trim();
      if (!what || what.length > 20_000) throw new NightError('Nhập việc cần làm (tối đa 20.000 ký tự)', 400);
      const paths = [...new Set((Array.isArray(files) ? files : []).map(listed))];
      if (!paths.length || paths.length > 50 || paths.includes(null)) throw new NightError('Liệt kê từ 1 đến 50 tệp hoặc thư mục trong dự án mà việc này được ghi, không dùng ký tự đại diện', 400);
      if (!accounts(c, cwd).includes(account)) throw new NightError('Chọn một tài khoản Codex được phép dùng cho dự án này', 400);
      const base = await cleanBase(cwd, { env }).catch((e) => { throw new NightError(e.message); });
      const st = open(c);
      if (st.all().filter((j) => OPEN.includes(j.state)).length >= MOST) throw new NightError(`Tối đa ${MOST} việc chờ hoặc đang chạy`);
      return st.add(cwd, { title: String(title ?? '').trim().slice(0, 120) || what.split('\n')[0].slice(0, 80), text: what, files: paths, account, model: model ? String(model).slice(0, 80) : null, base, minutes: MINUTES, auto: auto === true });
    },
    async view(id) {
      const c = cfg();
      const st = open(c);
      let j = st.get(id);
      if (j.state === 'applying' && active?.id !== id) j = await settle(c, j);
      return { ...j, clash: clash(st.all(), j), running: active?.id === id ? { ms: now() - active.since } : null,
        canStart: !active && isOn(c, j.cwd) && (['waiting', 'quota'].includes(j.state) || (j.state === 'failed' && j.ran === false)), canApprove: j.state === 'review' && Boolean(j.changed?.length) && !busy(j.cwd) };
    },
    async diff(id, path) {
      const c = cfg();
      const j = open(c).get(id);
      if (!(j.changed ?? []).some((f) => f.path === path)) throw new NightError('Tệp này không có trong kết quả', 404);
      return { text: await at(c, id).diff(j.cwd, j.base, j.tree, path, { env }) };
    },
    start,
    stop(id = active?.id) { if (active && active.id === id) active.ctl.abort(new Error('stopped')); },
    /** Only what waits for you, as you saw it. Nothing is committed. */
    async approve(id, version) {
      const c = cfg();
      const st = open(c);
      const j = st.get(id);
      if (j.state !== 'review' || j.version !== version) throw new NightError('Việc này vừa thay đổi. Xem lại rồi thử lại.');
      if (!j.changed?.length) throw new NightError('Việc này không đổi tệp nào');
      if (busy(j.cwd)) throw new NightError('Có lượt đang chạy trong thư mục này. Chờ xong rồi duyệt.');
      const s = at(c, id);
      const paths = j.changed.map((f) => f.path);
      const other = [...await s.standing(j.cwd, j.base, j.tree, paths, { env })].filter(([, x]) => x === 'other').map(([p]) => p);
      if (other.length) throw new NightError(`Dự án đã đổi khác từ lúc giao việc, nên không ghi đè: ${other.slice(0, 5).join(', ')}`);
      st.move(id, ['review'], 'applying', { version, step: 'apply' });
      let failed = null;
      try { await s.put(j.cwd, j.tree, paths, { env }); } catch (e) { failed = e; }
      const after = await settle(c, st.get(id));
      if (after.state !== 'approved') throw new NightError(`Chưa ghi đủ kết quả vào dự án: ${failed?.message ?? 'có tệp chưa khớp'}. Xem lại rồi duyệt lại.`, 507);
      try { s.remove(); } catch { /* at the next opening */ }
    },
    /** Not wanted. What was planned and not run goes altogether. */
    decline(id, version) {
      const c = cfg();
      const st = open(c);
      const j = st.get(id);
      if (j.version !== version) throw new NightError('Việc này vừa thay đổi. Xem lại rồi thử lại.');
      if (['waiting', 'quota', 'returned', 'approved'].includes(j.state)) st.drop(id);
      else st.move(id, ['review', 'unknown', 'failed'], 'returned', { version, decided: now() });
      try { at(c, id).remove(); } catch { /* at the next opening */ }
    },
    /** One that waits for quota and may go on by itself, when its time has come. */
    async tick() {
      const c = cfg();
      if (ended || quiet() || active || starting || !(c.night?.projects ?? []).length) return null;
      const j = open(c).all().reverse().find((x) => x.state === 'quota' && x.auto && x.ran === false && x.until && x.until <= now() && isOn(c, x.cwd));
      if (!j) return null;
      await start(j.id, { self: true });
      return j.id;
    },
    running: () => Boolean(active || starting),
    /** Some job goes on by itself when quota is back: ACVX does not close itself meanwhile. */
    waits() {
      try { const c = cfg(); return !quiet() && (c.night?.projects ?? []).length > 0 && open(c).all().some((j) => j.state === 'quota' && j.auto && j.until && now() < j.quotaSince + DAY); } catch { return false; }
    },
    /** The switch of a project was turned off: its job stops. */
    async off(cwd) {
      const a = active;
      if (a && sameFolder(open().get(a.id).cwd, cwd)) { a.ctl.abort(new Error('stopped')); await a.done; }
    },
    idle: async () => { await active?.done; },
    end() { ended = true; active?.ctl.abort(new Error('stopped')); },
    close() { ended = true; active?.ctl.abort(new Error('stopped')); store?.close(); store = null; },
  };
  return api;
}

const ask = (j) => `${j.text}

[ACVX] You work alone on a copy of the project; nobody can answer questions. You may write only these paths: ${j.files.join(', ')}.
Everything else is read-only and commands have no network. Do not commit, push, publish, deploy, install packages or send messages. If the work needs more than that, stop and say what is missing.`;
