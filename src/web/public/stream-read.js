import { tr } from './i18n.js';
/*
 * Following a turn over a connection that can drop (sleep, network, a page that fell behind). The
 * turn runs on in ACVX meanwhile; the page connects again and asks for what came after the last
 * event it got, so nothing is shown twice or out of order.
 */

const RETRY_MS = [300, 1000, 2000, 4000, 8000, 15_000]; // about 30 s without any progress, then give up

/**
 * @param first   the open response that started or joined the turn
 * @param reopen  (turn, lastSeq) => response that goes on from there
 * @param handle  called with each event
 * @param lost    the connection dropped; trying again
 * @param resumed connected again: what was not numbered (the reply being typed) is sent anew
 */
export async function followTurn({ first, reopen, handle, lost = () => {}, resumed = () => {}, wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); }) }) {
  const turn = first.headers.get('x-acm-turn');
  let last = 0;
  let ended = false; // the turn is over: the stream closing is no longer a loss
  let tries = 0;

  async function read(res) {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = ''; // a line cut off by a drop is left here and sent again in full
    for (;;) {
      let chunk;
      try { chunk = await reader.read(); } catch (error) { return error; }
      if (chunk.done) return null;
      buf += dec.decode(chunk.value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        if (!line.trim()) continue;
        const ev = JSON.parse(line);
        if (ev.seq) {
          if (ev.seq <= last) continue;
          last = ev.seq;
          tries = 0;
        }
        if (ev.upTo > last) last = ev.upTo; // these were left out: do not ask for them again
        if (ev.type === 'done' || ev.type === 'idle') ended = true;
        handle(ev);
      }
    }
  }

  let error = await read(first);
  while (!ended) {
    if (!turn || tries >= RETRY_MS.length) throw error ?? new Error(tr('Mất kết nối với ACVX'));
    lost();
    await wait(RETRY_MS[tries]);
    tries += 1;
    let res;
    try { res = await reopen(turn, last); } catch (e) { error = e; continue; }
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
    resumed();
    error = await read(res);
  }
}
