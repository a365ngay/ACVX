/*
 * What a running turn has shown so far, replayed to a page that connects later (reload, another
 * window, the phone). The log itself has a limit. Past it, long output is no longer kept, but what
 * the chat needs in order to go on still is: the approval waiting for you, the current checklist,
 * background work, queue and account, and everything that happens only a few times in a turn.
 */

export const TURN_EVENTS_MAX = 20_000;

/** Each of these replaces the one before it (per team task). */
const LATEST = new Set(['todos', 'background', 'queue', 'status', 'rate', 'warn', 'note']);
/** Few per turn, and nothing later stands in for them. */
const ALWAYS = new Set(['user', 'inject', 'ask', 'team', 'checkpoint', 'done']);

export function createTurnLog(events = [], max = TURN_EVENTS_MAX) {
  const late = new Map(); // past the limit: key -> event, in the order they last happened
  let count = events.length;
  const keep = (key, ev) => { late.delete(key); late.set(key, ev); };
  return {
    events,
    /** Grows with every event, kept or not: tells a follower that something changed. */
    get count() { return count; },
    add(ev) {
      count += 1;
      if (events.length < max) { events.push(ev); return; }
      if (LATEST.has(ev.type)) keep(`${ev.type}/${ev.task ?? ''}`, ev);
      else if (ALWAYS.has(ev.type)) keep(`#${count}`, ev);
      else if (ev.type === 'approval') keep(`approval/${ev.id}`, ev);
      // answered: forget a card only kept here; one in the log needs the answer replayed after it
      else if (ev.type === 'approval-done' && !late.delete(`approval/${ev.id}`)) keep(`approval-done/${ev.id}`, ev);
    },
    replay: () => [...events, ...late.values()],
    /** The end of the log, always with the state kept past its limit. */
    recent: (n) => [...events.slice(-n), ...late.values()],
  };
}
