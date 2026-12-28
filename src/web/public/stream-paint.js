/*
 * Painting a streaming reply: chunks only mark what changed, and everything changed is painted once
 * per frame. A fast stream, or replaying a long running turn, costs per frame instead of per chunk.
 */

/** @param after what to do at the end of a paint when `later()` or `mark()` asked for it (scrolling) */
export function framePainter(after) {
  const dirty = new Set();
  let frame = 0;
  let wanted = false;
  const flush = () => {
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    for (const s of dirty) s.paint();
    dirty.clear();
    if (wanted) { wanted = false; after(); }
  };
  const later = () => {
    wanted = true;
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; flush(); });
  };
  return { flush, later, mark(s) { dirty.add(s); later(); }, drop(s) { dirty.delete(s); } };
}

/**
 * The reply as it is being typed, before its final text arrives. `clean` hides acm's own blocks;
 * they can span chunks, so it needs the whole draft each time: that is why it runs once per frame.
 */
export function draftText(painter, node, clean) {
  let raw = '';
  const draft = {
    paint() {
      const shown = clean(raw);
      if (shown !== node.data) node.data = shown;
    },
    add(text) { raw += text; painter.mark(draft); },
    drop() { painter.drop(draft); },
  };
  return draft;
}

/**
 * Keeps the end of `view` in sight while content is added, unless the reader scrolled up. That has to
 * be remembered from how they scrolled: once a long reply is in, its end is far away for everyone.
 * Content that goes away for a moment (the draft, before its final text) makes the browser pull the
 * view up; that is not the reader's doing, and their place is given back when the text is there.
 * Neither is a view that gets lower because the message box under it grew, nor one the browser moves while
 * messages are taken out and put back: up without a hand on it, and with other content than before, is not the reader.
 * WebKit scrolls in another process, against the height it knew: the end it was sent to can be taken back a few pixels
 * a moment later, and again a second after that. Then it is sent there again: eight times at most for less than a
 * line and the same content, twice for more, so it never fights a reader.
 * @param card where something begins that must stay in sight (the permission card you are in), or null: what is
 *   written under it does not push it out. Once it is answered the chat goes to its end again.
 */
export function followBottom(view, near, card = () => null) {
  let on = true;
  let held = null; // where the reader was before the content under them went away
  let top = view.scrollTop;
  let height = view.scrollHeight;
  let tall = view.clientHeight;
  let laid = height; // the height the place was last chosen for, by us or by the reader
  let hand = -Infinity; // when the reader last did something that scrolls
  let dragging = false;
  let jumped = false; // that was a key that goes to a card: the place is ours to keep
  let again = 0;
  const end = () => view.scrollHeight - view.clientHeight;
  const remember = () => { top = view.scrollTop; height = view.scrollHeight; tall = view.clientHeight; };
  /** Take in what moved since last time; call it right after removing content. */
  const sync = () => {
    const now = view.scrollTop;
    if (now < top && view.scrollHeight < height && now >= view.scrollHeight - Math.max(tall, view.clientHeight) - 1) {
      if (!on) held ??= top;
    } else if (now !== top) {
      held = null;
      const grew = view.scrollHeight !== height;
      if (grew) again = 0;
      // after a key that goes to a card nobody has scrolled yet: what moves the view then is the browser, as a long
      // message further up folds to its guessed height
      if (now < top && on && !dragging && (jumped || performance.now() - hand > 1000) && (near(view) ? again < (top - now <= 24 ? 8 : 2) : grew)) { const n = again + 1; follow(); again = n; return; }
      if (now < top) on = on && near(view);
      else if (near(view)) on = true;
    }
    // The browser itself moves the view a few pixels as content comes. That must not pass for having seen the
    // new content (the frame after it would leave the card you are in out of sight); the reader's own hand does
    if (dragging || (!jumped && performance.now() - hand <= 1000)) laid = view.scrollHeight;
    remember();
  };
  // again: how often the browser itself took the end away since the chat last had a reason to go there (WebKit does, by some 18 px)
  const toEnd = (to = view.scrollHeight) => { on = true; held = null; again = 0; view.scrollTop = to; remember(); laid = height; };
  const follow = () => toEnd(Math.min(view.scrollHeight, card() ?? Infinity));
  const resized = () => { if (on) follow(); };
  view.addEventListener('scroll', sync, { passive: true });
  const acts = () => { hand = performance.now(); jumped = false; };
  for (const type of ['wheel', 'touchmove', 'keydown']) view.addEventListener(type, acts, { passive: true });
  // Tab from outside can go to something further up in it: that is the reader too
  globalThis.addEventListener?.('keydown', (e) => { if (e.key === 'Tab') acts(); }, { passive: true });
  view.addEventListener('pointerdown', () => { dragging = true; }, { passive: true }); // the scroll bar
  for (const type of ['pointerup', 'pointercancel']) globalThis.addEventListener?.(type, () => { if (dragging) { dragging = false; acts(); } }, { passive: true });
  if (typeof ResizeObserver === 'function') new ResizeObserver(resized).observe(view);
  // whatever else grows (a note under a finished list, a card that opens): once a frame, like the stream.
  // Not for a clock that ticks: who looks a little further up, at a card, would be pulled back every second
  if (typeof MutationObserver === 'function') {
    let due = 0;
    const look = (again) => { due = requestAnimationFrame(() => { due = 0; if (on && view.scrollHeight !== laid) follow(); if (again) look(false); }); };
    new MutationObserver(() => { if (!due) look(true); }).observe(view, { childList: true, subtree: true, characterData: true });
  }
  return {
    sync,
    /** What follows is meant: a key that goes to a card, for example. */
    acts() { acts(); jumped = true; },
    /** You sent something, or opened a chat: a key or the wheel just before that says nothing about what comes now. */
    toEnd() { hand = -Infinity; toEnd(); },
    resized,
    following: () => on,
    /** After content was added. */
    keep() {
      if (on) return follow();
      if (held !== null && end() >= held) { view.scrollTop = held; held = null; }
      remember();
    },
  };
}
