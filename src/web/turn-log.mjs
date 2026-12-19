/*
 * What a running turn has shown so far. Every event gets the next number (`seq`), so a page that lost
 * its connection asks only for what came after the last one it got; a page that opens later gets all.
 *
 * The log has a limit. Past it the oldest part is condensed: single steps (tools, thinking) go, and
 * the replay says so; the reply's text, your messages, approvals, team progress and the newest
 * checklist, background work, queue and account all stay.
 */

export const TURN_EVENTS_MAX = 20_000;

/** Each of these replaces the one before it (per team task). */
const LATEST = new Set(['todos', 'background', 'queue', 'status', 'rate', 'warn', 'note']);
/** Nothing later stands in for these. Only few per turn, or (text) the reply itself. */
const ALWAYS = new Set(['user', 'inject', 'ask', 'team', 'checkpoint', 'approval', 'approval-done', 'done']);

export function createTurnLog(first = [], max = TURN_EVENTS_MAX) {
  let events = []; // the newest, complete
  let head = []; // kept from what came before them
  let headSeq = 0; // everything up to this number was condensed
  let dropped = 0; // steps left out of `head`
  let droppedSeq = 0; // the newest of them
  let seq = 0;
  const latest = new Map(); // type (and task) -> its newest event
  const keyOf = (ev) => `${ev.type}/${ev.task ?? ''}`;
  const current = (ev) => !LATEST.has(ev.type) || latest.get(keyOf(ev)) === ev;

  function condense() {
    const old = events.slice(0, Math.ceil(max / 4));
    events = events.slice(old.length);
    headSeq = old.at(-1).seq;
    for (const ev of old) {
      if (LATEST.has(ev.type) || ALWAYS.has(ev.type) || (ev.type === 'text' && !ev.task)) head.push(ev);
      else { if (!/^tool-/.test(ev.type)) dropped += 1; droppedSeq = ev.seq; }
    }
    head = head.filter(current);
  }

  const log = {
    /** The newest events, complete. */
    get events() { return events; },
    /** How many there have been: tells a follower that something changed. */
    get count() { return seq; },
    /** Number an event and keep it; returns it as it goes out to the pages. */
    add(ev) {
      const sent = { ...ev, seq: seq += 1 };
      if (LATEST.has(sent.type)) latest.set(keyOf(sent), sent);
      events.push(sent);
      if (events.length > max) condense();
      return sent;
    },
    /** Up to this number the log is condensed. */
    get condensedTo() { return headSeq; },
    /**
     * What a page that has everything up to `from` still needs, in order.
     * @param whole nothing it got so far is missing here: then the number of steps left out is known
     */
    replay(from = 0, whole = !from) {
      if (from >= headSeq) return events.slice(from - headSeq); // numbered without gaps
      return [
        ...head.filter((ev) => ev.seq > from && current(ev)),
        ...(droppedSeq > from ? [{ type: 'trimmed', upTo: headSeq, ...(whole ? { count: dropped } : {}) }] : []),
        ...events,
      ];
    },
    /** The last `n` events (not what steps printed), after the state that was set before them and still holds. */
    recent(n) {
      const last = [];
      for (let i = events.length - 1; i >= 0 && last.length < n; i -= 1) if (events[i].type !== 'tool-output') last.push(events[i]);
      last.reverse();
      const start = last[0]?.seq ?? Infinity;
      return [...[...latest.values()].filter((ev) => ev.seq < start).sort((a, b) => a.seq - b.seq), ...last];
    },
  };
  for (const ev of first) log.add(ev);
  return log;
}
