/*
 * What a running turn has shown so far. Every event gets the next number (`seq`), so a page that lost
 * its connection asks only for what came after the last one it got; a page that opens later gets all.
 *
 * The log has a limit, in events and in bytes. Past it the oldest part is condensed: single steps
 * (tools, thinking) go, and the replay says so; the reply's text, your messages, approvals, team
 * progress and the newest checklist, background work, queue and account all stay. When even those
 * are too much to hold, the oldest of them wait in a file and are read back for a page that asks.
 */
import { appendFileSync, closeSync, openSync, readSync, rmSync } from 'node:fs';

export const TURN_EVENTS_MAX = 20_000;
export const TURN_BYTES_MAX = 8 * 1024 * 1024; // of one turn in memory: 5/8 newest events, 2/8 what stays of older ones, 1/8 the draft
const PIECE = 64 * 1024; // read back from the file at once

/** Each of these replaces the one before it (per team task). */
const LATEST = new Set(['todos', 'background', 'queue', 'status', 'rate', 'warn', 'note']);
/** Nothing later stands in for these. Only few per turn, or (text) the reply itself. */
const ALWAYS = new Set(['user', 'inject', 'ask', 'team', 'checkpoint', 'claims', 'approval', 'approval-done', 'done']);
/** Stay in memory whatever their age: a page must be able to answer. */
const AT_HAND = new Set(['approval', 'approval-done', 'ask']);

/**
 * @param file where the oldest part goes when it is too much to hold; without one it is left out, and said so
 */
export function createTurnLog(first = [], max = TURN_EVENTS_MAX, { maxBytes = TURN_BYTES_MAX, file = null } = {}) {
  const eventsMax = maxBytes * 5 / 8;
  const headMax = maxBytes / 4;
  let events = []; // the newest, complete
  let sizes = []; // bytes of each
  let eventBytes = 0;
  let head = []; // kept from what came before them: { ev, size }
  let headBytes = 0;
  let pieces = []; // in the file: { first, last, at, size }
  let fileSize = 0;
  let broken = false; // the file could not be written
  let headSeq = 0; // everything up to this number was condensed
  let dropped = 0; // steps left out of `head`
  let droppedSeq = 0; // the newest of them
  let seq = 0;
  const latest = new Map(); // type (and task) -> its newest event
  const keyOf = (ev) => `${ev.type}/${ev.task ?? ''}${ev.step === undefined ? '' : '/step'}`; // what is waited for says nothing of which account it is
  const current = (ev) => !LATEST.has(ev.type) || latest.get(keyOf(ev)) === ev;

  function condense() {
    let n = 0;
    let left = eventBytes;
    while (n < events.length - 1 && (events.length - n > max * 0.75 || left > eventsMax * 0.75)) left -= sizes[n++];
    if (!n) return; // one event larger than all there is room for
    for (let i = 0; i < n; i += 1) {
      const ev = events[i];
      if (LATEST.has(ev.type) || ALWAYS.has(ev.type) || (ev.type === 'text' && !ev.task)) head.push({ ev, size: sizes[i] });
      else { if (!/^tool-/.test(ev.type)) dropped += 1; droppedSeq = ev.seq; }
    }
    headSeq = events[n - 1].seq;
    events = events.slice(n);
    sizes = sizes.slice(n);
    eventBytes = left;
    head = head.filter((h) => current(h.ev));
    headBytes = head.reduce((s, h) => s + h.size, 0);
    if (headBytes > headMax) putAway();
  }

  /** The oldest of `head` into the file, until half of its room is free. */
  function putAway() {
    const away = [];
    const stay = [];
    let left = headBytes;
    for (const h of head) {
      if (left > headMax / 2 && !LATEST.has(h.ev.type) && !AT_HAND.has(h.ev.type)) { away.push(h); left -= h.size; } else stay.push(h);
    }
    if (!away.length) return;
    const added = [];
    let text = '';
    let start = fileSize;
    let from = away[0].ev.seq;
    let data = [];
    const close = (last) => { const buf = Buffer.from(text); added.push({ first: from, last, at: start, size: buf.length }); data.push(buf); start += buf.length; text = ''; };
    away.forEach((h, i) => {
      if (!text) from = h.ev.seq;
      text += `${JSON.stringify(h.ev)}\n`;
      if (text.length >= PIECE || i === away.length - 1) close(h.ev.seq);
    });
    try {
      if (!file || broken) throw new Error('no file');
      appendFileSync(file, Buffer.concat(data), { mode: 0o600 });
      pieces.push(...added);
      fileSize = start;
    } catch {
      broken = true; // a part may have been written: nothing after it can be found by its place
      dropped += away.length;
      droppedSeq = Math.max(droppedSeq, away.at(-1).ev.seq);
    }
    data = null;
    head = stay;
    headBytes = left;
  }

  function readPiece(p) {
    let fd;
    try {
      fd = openSync(file, 'r');
      const buf = Buffer.alloc(p.size);
      readSync(fd, buf, 0, p.size, p.at);
      return buf.toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    } catch { return [{ type: 'trimmed', upTo: p.last }]; } finally { if (fd !== undefined) closeSync(fd); }
  }

  const log = {
    /** The newest events, complete. */
    get events() { return events; },
    /** How many there have been: tells a follower that something changed. */
    get count() { return seq; },
    /** Bytes held for this turn, and put away. */
    get size() { return { events: eventBytes, head: headBytes, file: fileSize }; },
    /** Number an event and keep it; returns it as it goes out to the pages. */
    add(ev) {
      const sent = { ...ev, seq: seq += 1 };
      const size = Buffer.byteLength(JSON.stringify(sent));
      if (LATEST.has(sent.type)) latest.set(keyOf(sent), sent);
      events.push(sent);
      sizes.push(size);
      eventBytes += size;
      if (events.length > max || eventBytes > eventsMax) condense();
      return sent;
    },
    /** Up to this number the log is condensed. */
    get condensedTo() { return headSeq; },
    /**
     * The next of what a page that has everything up to `from` still needs, in order: about `bytes`
     * of it, at least one event when there is any.
     * @param whole nothing it got so far is missing here: then the number of steps left out is known
     */
    read(from = 0, whole = !from, bytes = Infinity) {
      const out = [];
      let room = bytes;
      const put = (ev, size) => { out.push(ev); room -= size; return room > 0; };
      if (from < headSeq) {
        let h = head.findIndex((x) => x.ev.seq > from);
        if (h < 0) h = head.length;
        for (const p of pieces) {
          if (p.last <= from) continue;
          for (const ev of readPiece(p)) {
            const at = ev.seq ?? ev.upTo;
            if (at <= from) continue;
            for (; h < head.length && head[h].ev.seq < at; h += 1) if (current(head[h].ev) && !put(head[h].ev, head[h].size)) return out;
            if (!put(ev, p.size / 8)) return out;
          }
        }
        for (; h < head.length; h += 1) if (current(head[h].ev) && !put(head[h].ev, head[h].size)) return out;
        if (droppedSeq > from) out.push({ type: 'trimmed', upTo: headSeq, ...(whole ? { count: dropped } : {}) });
      }
      for (let i = Math.max(0, from - headSeq); i < events.length; i += 1) if (!put(events[i], sizes[i])) break; // numbered without gaps
      return out;
    },
    /** All of it. */
    replay(from = 0, whole = !from) { return log.read(from, whole); },
    /** The last `n` events (not what steps printed), after the state that was set before them and still holds. */
    recent(n) {
      const last = [];
      for (let i = events.length - 1; i >= 0 && last.length < n; i -= 1) if (events[i].type !== 'tool-output') last.push(events[i]);
      last.reverse();
      const start = last[0]?.seq ?? Infinity;
      return [...[...latest.values()].filter((ev) => ev.seq < start).sort((a, b) => a.seq - b.seq), ...last];
    },
    /** Nobody reads it any more. */
    close() { if (fileSize || broken) try { rmSync(file, { force: true }); } catch { /* removed at the next start */ } },
  };
  for (const ev of first) log.add(ev);
  return log;
}
