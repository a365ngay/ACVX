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
