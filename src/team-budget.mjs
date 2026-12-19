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

/** Percent used of the fullest window that has not reset yet; null when not known. */
export function usedNow(quota, now = Date.now()) {
  const used = (quota?.windows ?? []).filter((w) => Number.isFinite(w.usedPercent) && (!w.resetsAt || w.resetsAt > now)).map((w) => w.usedPercent);
  return used.length ? Math.max(...used) : null;
}

/** `accounts`: the ones that can take this team's tasks now. */
export function teamBudget(team, accounts, state, now = Date.now()) {
  const used = accounts.map((p) => usedNow(state.profiles?.[p.name]?.quota, now) ?? 0); // not known: no reason to hold back
  const roomy = used.filter((u) => u < TIGHT);
  const level = !accounts.length || !roomy.length ? 'tight' : roomy.length === 1 && roomy[0] >= LOW ? 'low' : 'room';
  return {
    level,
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
  return less.length ? `${b.level === 'tight' ? 'Quota gần hết' : 'Chỉ còn một tài khoản và quota đã dùng nhiều'}: nhóm ${less.join(', ')}.` : '';
};
