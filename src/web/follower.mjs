/*
 * One page following a turn, at its own pace. Nothing is queued for a page: when its connection is
 * full it is left alone until it has read what was sent, then it goes on from the turn's log. A page
 * that reads slowly, or not at all, therefore costs the agent nothing and holds no copy of the
 * output; if it falls behind the log's limit it gets the condensed part (turn-log.mjs).
 */

const CHUNK = 64 * 1024; // written at once
const STALLED_MS = 60_000; // the turn is over and the page still does not read: let it go

/**
 * @param res   the page's open response
 * @param turn  { log, draft: { no, text } } `draft` is the reply being typed; `no` changes when it ends
 * @param from  the page has every event up to this number
 */
export function followPage(res, turn, { from = 0, stalledMs = STALLED_MS } = {}) {
  let cursor = from; // last event sent
  let whole = !from; // everything so far was sent: the log can say how many steps it left out
  let full = false; // the connection takes no more for now
  let closed = false;
  let ending = false;
  let shown = null; // the draft the page shows: { no, length }
  let timer = null;

  /** The next piece to send, up to about CHUNK; '' when the page has everything. */
  function next() {
    let out = '';
    const before = cursor;
    const add = (ev) => { out += `${JSON.stringify(ev)}\n`; };
    const { log, draft } = turn;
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

  function pump() {
    while (!closed && !full) {
      const out = next();
      if (!out) break;
      full = !res.write(out);
    }
    if (ending && !full && !closed) { closed = true; clearTimeout(timer); res.end(); }
  }

  res.on('drain', () => { full = false; timer?.refresh(); pump(); });
  res.on('close', () => { closed = true; clearTimeout(timer); });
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
