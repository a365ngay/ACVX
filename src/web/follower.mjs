/*
 * One page following a turn, at its own pace. Nothing is queued for a page: when its connection is
 * full it is left alone until it has read what was sent, then it goes on from the turn's log. A page
 * that reads slowly, or not at all, therefore costs the agent nothing and holds no copy of the
 * output; if it falls behind the log's limit it gets the condensed part (turn-log.mjs).
 */

const CHUNK = 64 * 1024; // written at once
const NUDGE_MS = [30, 100, 300, 1000, 5000]; // after the last event; then the last one again and again
const STALLED_MS = 60_000; // the turn is over and the page still does not read: let it go

/**
 * WebKit (the window on macOS and Linux, Safari) may keep the end of what arrived until more arrives: a
 * permission card, then nothing, is never shown. Measured on WebKitGTK 2.52 and Safari 27: one more byte
 * brings it all out.
 */
export const holdsBack = (agent = '') => /AppleWebKit/.test(agent) && !/Chrom(e|ium)\//.test(agent);

/**
 * @param res   the page's open response
 * @param turn  { log, draft: { no, text } } `draft` is the reply being typed; `no` changes when it ends
 *              `turn.waiting(ev)`: what is waited for as it is now, for an event that told it a while ago; without one, for a page that comes back
 * @param from  the page has every event up to this number
 * @param nudge send a space after the last event (it is part of the next line, and still JSON)
 */
export function followPage(res, turn, { from = 0, stalledMs = STALLED_MS, nudge = false } = {}) {
  let cursor = from; // last event sent
  let back = from > 0;
  let whole = !from; // everything so far was sent: the log can say how many steps it left out
  let full = false; // the connection takes no more for now
  let closed = false;
  let ending = false;
  let shown = null; // the draft the page shows: { no, length }
  let timer = null;
  let poke = null;

  /** The next piece to send, up to about CHUNK; '' when the page has everything. */
  function next() {
    let out = '';
    const before = cursor;
    const add = (ev) => { out += `${JSON.stringify(ev.type === 'status' && ev.step ? turn.waiting?.(ev) ?? ev : ev)}\n`; };
    const { log, draft } = turn;
    if (back) { const ev = turn.waiting?.(); if (ev) add(ev); back = false; } // it counts on from there, or stops
    if (shown && shown.no !== draft.no) { add({ type: 'preview-end' }); shown = null; }
    for (const ev of log.read(cursor, whole, CHUNK)) {
      add(ev);
      cursor = Math.max(cursor, ev.seq ?? ev.upTo);
      if (cursor >= log.condensedTo) whole = false;
    }
    if (cursor < log.count && cursor > before) return out; // there is more
    // what was typed while the page was busy goes out together
    const sent = shown?.length ?? 0;
    if (draft.text.length > sent) {
      const text = draft.text.slice(sent, sent + CHUNK);
      add({ type: 'preview', text });
      shown = { no: draft.no, length: sent + text.length };
    }
    return out;
  }

  function pokeIn(step) {
    clearTimeout(poke);
    poke = setTimeout(() => {
      if (closed || ending) return;
      if (!full) full = !res.write(' ');
      pokeIn(Math.min(step + 1, NUDGE_MS.length - 1));
    }, NUDGE_MS[step]);
    poke.unref?.();
  }

  function pump() {
    let sent = false;
    while (!closed && !full) {
      const out = next();
      if (!out) break;
      sent = true;
      full = !res.write(out);
    }
    if (ending && !full && !closed) { closed = true; clearTimeout(timer); clearTimeout(poke); res.end(); }
    else if (sent && nudge) pokeIn(0);
  }

  res.on('drain', () => { full = false; timer?.refresh(); pump(); });
  res.on('close', () => { closed = true; clearTimeout(timer); clearTimeout(poke); });
  pump();
  return {
    pump,
    /** The turn is over: send the rest, then close. */
    end() {
      ending = true;
      pump();
      if (!closed) { timer = setTimeout(() => res.destroy(), stalledMs); timer.unref?.(); }
    },
  };
}
