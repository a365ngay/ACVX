/*
 * What a team may spend now, decided by ACVX from the quota left, never by the planner. The team's
 * own settings are the ceiling; this only lowers them. Asked again before each task starts.
 *
 *   room   some account has plenty left: as you set it
 *   low    one account left to work with, and it is past LOW: two at a time, no probe
 *   tight  every account is past TIGHT: one task at a time, no probe
 */
export const LOW = 70;
export const TIGHT = 85;

/** The last part of time and tokens, and one call, are kept for the review. */
const FOR_REVIEW = 0.2;
const whole = (v, lo, hi) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : 0);

/** What you allow one team run in all; 0: no ceiling. Three calls are the least that plan, do and review. */
export const normalizeLimits = (l) => ({ calls: whole(l?.calls, 3, 200), minutes: whole(l?.minutes, 1, 600), tokens: whole(l?.tokens, 1000, 1e9) });

/**
 * Counts what one team run uses against its limits. Calls are a hard ceiling: each is taken before it
 * starts, retries on another account too. Time and tokens can only be known afterwards, so nothing
 * new starts once they are used up and what is running ends: what went over is reported.
 * Tokens leave out what was read from the cache; runs that gave no number are told, not counted as 0.
 */
export function spending(limits = {}, now = Date.now) {
  const { calls = 0, minutes = 0, tokens = 0 } = limits;
  const from = now();
  let taken = 0; let spent = 0; let unknown = 0; let ended = null;
  const passed = () => (now() - from) / 60_000;
  const refuse = (what) => {
    const part = what === 'review' ? 1 : 1 - FOR_REVIEW;
    const kept = what === 'review' ? '' : ' (phần còn lại để dành cho review)';
    if (calls && taken >= calls - (what === 'review' ? 0 : 1)) return `đã dùng ${taken}/${calls} lượt gọi của nhóm${kept}`;
    if (minutes && passed() >= minutes * part) return `đã chạy ${Math.round(passed())}/${minutes} phút của nhóm${kept}`;
    if (tokens && spent >= tokens * part) return `đã dùng ${spent}/${tokens} token của nhóm${kept}`;
    return null;
  };
  return {
    refuse,
    /** Take one call; what stops it, or null. */
    take(what) { const why = refuse(what); if (why) ended = why; else taken += 1; return why; },
    used(t) { if (t) spent += t.input + t.output; else unknown += 1; },
    stopped: () => ended,
    report() {
      const parts = [
        calls ? `${taken}/${calls} lượt gọi` : '',
        minutes ? `${passed().toFixed(1)}/${minutes} phút${passed() > minutes ? ' (vượt)' : ''}` : '',
        tokens ? `${spent}/${tokens} token${spent > tokens ? ` (vượt ${spent - tokens})` : ''}${unknown ? `, ${unknown} lượt không báo số token` : ''}` : '',
      ].filter(Boolean);
      return parts.length ? `**Ngân sách:** ${parts.join(' · ')}${ended ? `. Dừng giao việc vì ${ended}` : ''}` : '';
    },
  };
}

/** Percent used of the fullest window that has not reset yet; null when not known. */
export function usedNow(quota, now = Date.now()) {
  const used = (quota?.windows ?? []).filter((w) => Number.isFinite(w.usedPercent) && (!w.resetsAt || w.resetsAt > now)).map((w) => w.usedPercent);
  return used.length ? Math.max(...used) : null;
}

/** Numbers that could not be asked again, or not for half an hour: use only grows until a reset, so they still hold back. */
const old = (quota, now) => Boolean(quota?.stale || (quota?.fetchedAt && now - quota.fetchedAt > 30 * 60_000));

/** `accounts`: the ones that can take this team's tasks now. */
export function teamBudget(team, accounts, state, now = Date.now()) {
  const used = accounts.map((p) => usedNow(state.profiles?.[p.name]?.quota, now) ?? 0); // not known: no reason to hold back
  const known = (p) => { const q = state.profiles?.[p.name]?.quota; return usedNow(q, now) !== null && !old(q, now); };
  const roomy = used.filter((u) => u < TIGHT);
  const level = !accounts.length || !roomy.length ? 'tight' : roomy.length === 1 && roomy[0] >= LOW ? 'low' : 'room';
  return {
    level,
    unknown: accounts.length > 0 && !accounts.some(known),
    parallel: level === 'tight' ? 1 : level === 'low' ? Math.min(2, team.parallel) : team.parallel,
    probe: level === 'room' && team.probe,
    maxTasks: team.maxTasks,
  };
}

export const budgetNote = (b, team) => {
  const less = [
    b.parallel < team.parallel ? (b.parallel === 1 ? 'chạy lần lượt từng task' : `chạy tối đa ${b.parallel} task cùng lúc`) : '',
    team.probe && !b.probe ? 'không thử hai cách làm' : '',
  ].filter(Boolean);
  // only a probe doubles the work: that is when not knowing matters
  if (!less.length) return b.unknown && b.probe ? 'Chưa biết các tài khoản còn bao nhiêu quota. Thử hai cách làm tốn gấp đôi cho task đó.' : '';
  return `${b.level === 'tight' ? 'Quota gần hết' : 'Chỉ còn một tài khoản và quota đã dùng nhiều'}: nhóm ${less.join(', ')}.`;
};
