/*
 * Gives memory back to Windows. V8 grows its heap in bursts (indexing history, reading long
 * transcripts, the quota and native-session checks every few seconds) and, with RAM to spare, keeps
 * the free space and the garbage: measured on a running acm, 244 MB resident while only 16 MB was
 * live. A full collection through the in-process inspector (HeapProfiler.collectGarbage, the
 * "reduce memory" kind; it opens no port) shrinks the heap again: 244 → 101 MB there, ~25 ms.
 *
 * startMemoryTrim checks every `everyMs` and collects only when the heap has grown `slackMb` past
 * what was live after the last collection (heapUsed alone counts garbage as used), so an idle acm
 * costs nothing and a busy one pauses ~25 ms now and then.
 */
let busy = false;
let live = null; // heap in use right after the last collection: about what acm really holds

async function collect() {
  const { Session } = await import('node:inspector');
  // connected only for the collection: no inspector session stays attached in between
  const session = new Session();
  session.connect();
  try {
    await new Promise((resolve) => session.post('HeapProfiler.collectGarbage', () => resolve()));
  } finally {
    session.disconnect();
  }
}

/** One full collection now (at most one at a time). Resolves to the MB freed from the heap, or null. */
export async function trimMemory() {
  if (busy) return null;
  busy = true;
  try {
    const before = process.memoryUsage().heapTotal;
    await collect();
    live = process.memoryUsage().heapUsed;
    return Math.round((before - process.memoryUsage().heapTotal) / 1048576);
  } catch {
    return null; // a Node built without the inspector: V8's own pace, as before
  } finally {
    busy = false;
  }
}

/** Trims whenever the heap has grown `slackMb` past what was live. Returns a stop function. */
export function startMemoryTrim({ everyMs = 60_000, slackMb = 48 } = {}) {
  const tick = () => {
    const { heapTotal, heapUsed } = process.memoryUsage();
    if (heapTotal - (live ?? Math.min(heapUsed, heapTotal / 2)) >= slackMb * 1048576) trimMemory();
  };
  const timer = setInterval(tick, everyMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
