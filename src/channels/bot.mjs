/*
 * The Telegram bot of one ACVX: it tells its owner that something waits, failed or is done. Of what is written to it, it
 * understands the pairing code while the pairing is open on this computer; from its owner alone /mute and /unmute, and,
 * when that is turned on, orders for agents (orders.mjs). Everybody else gets no answer.
 *
 * A question an agent ends its turn with comes with buttons when orders are on (questions.mjs). A reply to a message
 * about a chat goes to that chat.
 *
 * An order is done at most once: that it was taken is written down before it is carried out. One that was sent while
 * ACVX did not run is not carried out hours later: it is told so.
 *
 * You make the bot (@BotFather) and give ACVX its token here; the token goes into the operating system's own secret
 * store or nowhere. Off, no file is opened and Telegram is not asked anything.
 */
import { randomInt } from 'node:crypto';
import { existsSync } from 'node:fs';

import { forgetSecret, nextPlace, openSecret, preopen, sealSecret } from '../secret-store.mjs';
import { commandOf, COMMANDS, nameOf, nextOf, numbered, order, pieces, readable } from './orders.mjs';
import { GAP_MS, normalizeTelegram, OLD_MS, PER_DAY, quietUntil, say, textOf, THEN_MS, WAIT_MS } from './notify.mjs';
import { answerText, buttons, clip, lastId, openQuestion, picked, pressedOf, questionText, simple } from './questions.mjs';
import { channelsFile, openChannels } from './store.mjs';
import { askTelegram, fetchFile, MAX_FILE, TelegramError, TOKEN } from './telegram.mjs';

const PAIR_MS = 5 * 60_000;
const PAIR_TRIES = 5;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // none that looks like another
const POLL_S = 25;
const LOOK_MS = 30_000; // the clock may be put forward, the computer may sleep: looked at again at least this often
const CONFLICTS = 3; // one can be a request of this ACVX before it was started anew
const DAY = 86_400_000;
const QUIET_MS = 6 * DAY;
const UPDATES = ['message', 'callback_query']; // what is written, and buttons
const ASKED = 100; // messages sent about a chat that are still known: a reply to one goes to that chat
const LATE_MS = 10 * 60_000; // an order older than this is not carried out

/** Pictures sent together come as one message each: put together again, with the words that are at one of them. */
export function albums(updates) {
  const out = [];
  for (const u of updates) {
    const m = u.message; const was = out.at(-1);
    if (m?.media_group_id && was?.message?.media_group_id === m.media_group_id && was.message.from?.id === m.from?.id) {
      out[out.length - 1] = { update_id: u.update_id, message: { ...was.message, caption: was.message.caption ?? m.caption, album: [...(was.message.album ?? [was.message]), m] } };
    } else out.push(u);
  }
  return out;
}
/** The files of a message: [{ id, name, size }]. */
function filesOf(m) {
  return (m.album ?? [m]).map((x) => {
    const photo = Array.isArray(x.photo) ? x.photo.reduce((a, b) => ((b?.width ?? 0) * (b?.height ?? 0) >= (a?.width ?? 0) * (a?.height ?? 0) ? b : a), null) : null;
    const f = x.document ?? photo;
    return f?.file_id ? { id: String(f.file_id), name: x.document ? String(f.file_name ?? 'tep') : `anh-${x.message_id}.jpg`, size: Number(f.file_size) || 0 } : null;
  }).filter(Boolean);
}

export class ChannelError extends Error {
  constructor(message, status = 409) { super(message); this.status = status; }
}
const SAYS = {
  token: 'Telegram không nhận token này. Kiểm tra lại, hoặc tạo token mới bằng @BotFather.',
  conflict: 'Bot này đang được một chương trình khác dùng. Mỗi máy cần một bot riêng.',
  limit: 'Telegram yêu cầu chờ một lát rồi thử lại', blocked: 'Không gửi được: bạn đã chặn bot hoặc đã xoá cuộc trò chuyện với bot.',
  offline: 'Không kết nối được tới Telegram', unknown: 'Telegram không trả lời rõ ràng. Tin có thể đã tới hoặc chưa.',
  refused: 'Telegram từ chối yêu cầu này', aborted: 'Đã dừng',
};
const STORE = { damaged: 'Tệp dữ liệu Telegram bị hỏng. ACVX giữ nguyên tệp đó.', newer: 'Dữ liệu Telegram do bản ACVX mới hơn ghi. ACVX giữ nguyên tệp đó.', busy: 'Một ACVX khác đang dùng bot này', io: 'Không mở được dữ liệu Telegram' };

/**
 * `settings()`: the settings as they are now; `save(settings)`: keeps them. `chatOf(id)`: a chat, or null when it is gone.
 * `asks(chatId)`: does a request for permission wait there. `among(projects)`: tells whether a folder is of one of them.
 * `chats`: what orders may do (orders.mjs), and `entries(id)`: the messages of a chat.
 */
export function createBot({ hub, settings, save, chatOf, asks, among, chats: source = null, now = Date.now, fetchImpl, waits = WAIT_MS, gapMs = GAP_MS, albumMs = 700, pollS = POLL_S, backoffMs = 5000, storeAt }) {
  /** The chats, as far as they may be told. Read each time: a switch counts from the moment you turn it. */
  const wordy = () => settings().words === true;
  const shown = (c) => (!c || wordy() ? c : numbered(c, settings()));
  const chats = source && { ...source, list: () => source.list().map(shown), find: (id) => shown(source.find(id)), create: (id) => shown(source.create(id)),
    changes: (id) => { const c = source.changes(id); return !c || wordy() ? c : { ...c, list: [] }; } };
  let store = null;
  let ended = false;
  let trouble = null; // a kind of TelegramError that ends it until you do something, or why the store does not open
  let pairing = null; // { code, until, tries, candidate }: only in memory
  let life = null; // AbortController of all that is asked of Telegram for this owner and token
  let polling = false;
  let pumping = null;
  let timer = null;
  let last = 0; // when something was sent, by the monotonic clock
  let retryAt = 0; let failures = 0;
  let line = Promise.resolve(); // one message after the other
  let turn = Promise.resolve(); // what you do on the page, one after the other
  const inTurn = (job) => { const p = turn.then(() => { if (ended) throw new ChannelError(SAYS.aborted); return job(); }); turn = p.catch(() => {}); return p; };

  const there = () => existsSync(channelsFile(hub()));
  function open() {
    if (ended) throw new ChannelError(SAYS.aborted);
    if (store) return store;
    try { store = openChannels({ file: channelsFile(hub()), now, at: storeAt }); } catch (e) { trouble = e.why; throw new ChannelError(STORE[e.why]); }
    if (STORE[trouble]) trouble = null;
    if (store.get('doing')) store.set({ doing: null, lost: true });
    // a token that was being put away when ACVX ended, or could not be taken out: again
    const left = store.get('placing');
    if (left) forgetSecret(left).then((gone) => { if (gone && store?.get('placing')?.id === left.id) store.set({ placing: null }); }, () => {});
    return store;
  }
  const quietly = (job, otherwise = null) => { try { return job(); } catch { return otherwise; } };
  const signal = () => (life ??= new AbortController()).signal;
  const cut = () => { life?.abort(); life = null; };
  const ask = (method, params, more = {}) => askTelegram(openSecret(open().get('bot').sealed), method, params, { fetchImpl, signal: signal(), ...more });
  const nap = (ms, sig) => new Promise((ok) => { const t = setTimeout(done, ms); t.unref?.(); function done() { clearTimeout(t); sig.removeEventListener('abort', done); ok(); } sig.addEventListener('abort', done, { once: true }); if (sig.aborted) done(); });
  const told = (e) => (e instanceof TelegramError ? new ChannelError(SAYS[e.kind], 502) : e);

  /* ---------------- what is written to the bot ---------------- */

  const openPairing = () => pairing && pairing.until > now() && !pairing.candidate;
  const wanted = () => !ended && !trouble && store?.get('bot') && ((settings().on && store.get('peer')) || openPairing());

  async function poll() {
    if (polling || !quietly(wanted)) return;
    polling = true;
    const sig = signal();
    let conflicts = 0; let backoff = 0;
    try {
      while (!sig.aborted && wanted()) {
        try {
          // after a week without a message Telegram begins at another number, which may be a lower one
          const next = Math.abs(now() - (store.get('heard') ?? 0)) > QUIET_MS ? 0 : store.get('next') ?? 0;
          let got = await ask('getUpdates', { offset: next, timeout: pollS, allowed_updates: UPDATES }, { signal: sig, timeoutMs: (pollS + 15) * 1000 });
          // pictures sent together may still be coming: asked again from the same place, so none is confirmed before it was heard
          for (let i = 0; i < 5 && got.at(-1)?.message?.media_group_id; i += 1) {
            const had = got.length;
            await nap(albumMs, sig);
            if (sig.aborted) return;
            got = await ask('getUpdates', { offset: next, timeout: 0, allowed_updates: UPDATES }, { signal: sig });
            if (got.length <= had) break;
          }
          if (sig.aborted) return;
          const after = got.reduce((m, u) => Math.max(m, u.update_id + 1), next);
          let from = next;
          for (const u of albums(got)) {
            if (sig.aborted) return;
            if (u.update_id < from) continue; // told twice
            from = u.update_id + 1;
            if (u.callback_query) await pressed(u.callback_query, sig, u.update_id); else await hear(u.message, sig, u.update_id);
          }
          if (sig.aborted) return;
          if (got.length) store.set({ next: after, heard: now() });
          conflicts = 0; backoff = 0;
        } catch (e) {
          if (sig.aborted || !(e instanceof TelegramError)) return;
          if (e.kind === 'token' || (e.kind === 'conflict' && (conflicts += 1) >= CONFLICTS)) { trouble = e.kind; return; }
          backoff = Math.min(Math.max(backoff * 2, backoffMs), 5 * 60_000);
          await nap(Math.max(backoff, e.retryMs), sig);
        }
      }
    } catch { /* the store or the secret cannot be read right now: with the next round */ } finally {
      polling = false;
      if (sig.aborted) queueMicrotask(poll); // cut for a change of settings: it listens again at once
    }
  }

  async function hear(m, sig, update) {
    const from = m?.from;
    if (!from || from.is_bot || m.chat?.type !== 'private' || m.chat.id !== from.id || m.forward_origin || m.forward_date || m.via_bot || m.sender_chat) return;
    const whole = String(m.text ?? m.caption ?? '').trim();
    const text = whole.length <= 100 ? whole : '';
    const user = String(from.id);
    if (openPairing()) {
      const code = /^(?:\/start(?:@\w+)?\s+)?([A-Za-z0-9]{8})$/.exec(text)?.[1]?.toUpperCase();
      if (code === pairing.code) {
        pairing.code = null; // once
        pairing.candidate = { user, name: [from.first_name, from.last_name].filter(Boolean).join(' ').replace(/\p{C}/gu, '').slice(0, 60), username: String(from.username ?? '').slice(0, 40) };
        return;
      }
      if (code && (pairing.tries += 1) >= PAIR_TRIES) pairing = null;
    }
    const peer = store.get('peer');
    if (!peer || peer.user !== user || !settings().on) return;
    const [, off, hours] = /^\/(mute|unmute)(?:@\w+)?(?:\s+(\d{1,3}))?$/i.exec(text) ?? [];
    if (!off) { await take(m, whole, sig, update); return; }
    const silent = off.toLowerCase() === 'mute';
    const h = Math.min(Math.max(Number(hours) || 8, 1), 168);
    // from when it was written, not from when this computer woke up and read it
    store.set({ muted: silent ? Math.min(Number(m.date) * 1000 || now(), now()) + h * 3_600_000 : null });
    await send(silent ? say(settings().lang, 'muted', h) : say(settings().lang, 'unmuted'), [], sig).catch(() => {});
    wake();
  }

  /** An order of the owner. */
  async function take(m, text, sig, update) {
    const { control, lang } = settings();
    const answer = (t) => send(t, [], sig).catch(() => {});
    if (!control || !chats) { await answer(say(lang, 'noOrders')); return; }
    const files = filesOf(m);
    if (!text && !files.length) { await answer(say(lang, 'onlyText')); return; }
    if (!(now() - Number(m.date) * 1000 <= LATE_MS) && !/^\/(chats|status|last|changes|help|start)\b/i.test(text)) { await answer(say(lang, 'late')); return; }
    const seen = yours();
    // a reply to a message about a chat goes to that chat, whichever is chosen; to a question, as its answer
    const about = text.startsWith('/') ? null : (store.get('asked') ?? []).find((x) => x.message === m.reply_to_message?.message_id);
    const to = about ? about.chat : store.get('chat');
    store.set({ next: update + 1, heard: now(), doing: true });
    if (about && (!seen.find(to) || (about.id && waitsIn(to)?.id !== about.id))) { store.set({ doing: null }); await answer(say(lang, 'askOver')); return; }
    if (files.length && to && seen.find(to)) {
      const why = await keep(to, files, sig);
      if (why || !text) {
        store.set({ doing: null });
        await answer(why ? say(lang, why) : say(lang, 'kept', files.length === 1 && wordy() ? clip(files[0].name.replace(/\p{C}/gu, ''), 80) : files.length, nameOf(seen.find(to), lang)));
        return;
      }
    }
    if (about) { await answerIt(seen, to, text, about, sig); return; }
    await carryOut(text || '/chats', seen, sig);
  }

  /** The files you sent, in the folder of that chat's files, until your next words go there. Returns why not, or null. */
  async function keep(chat, files, sig) {
    const had = waitingFiles(chat);
    if (files.some((f) => f.size > MAX_FILE)) return 'tooBig';
    if (had.length + files.length > chats.perMessage) return 'fewFiles';
    const ids = [];
    try { for (const f of files) ids.push(chats.keep(chat, f.name, await fetchFile(openSecret(store.get('bot').sealed), f.id, { fetchImpl, signal: sig })).id); } catch { return 'noFile'; }
    store.set({ files: { chat, ids: [...had, ...ids] } });
    return null;
  }
  const waitingFiles = (chat) => { const f = store.get('files'); return f?.chat === chat ? f.ids : []; };

  /** An order, typed or tapped, and what the bot says to it. */
  async function carryOut(text, seen, sig) {
    const { lang } = settings();
    const current = store.get('chat');
    store.set({ doing: true });
    let done;
    try { done = await order(text, { chats: seen, current, lang, files: current ? waitingFiles(current) : [] }); } catch { done = { say: say(lang, 'notSent'), current }; }
    store.set({ doing: null, chat: done.current ?? null, ...(done.sent ? { files: null } : {}) });
    if (done.show) await showLast(done.show, sig);
    else await send(done.say, [], sig, done.keys ? { reply_markup: done.keys } : {}).catch(() => {});
  }

  /** What the agent said last in a chat, when you ask for it. */
  async function showLast(chat, sig) {
    const { lang } = settings();
    if (!wordy()) { await send(say(lang, waitsIn(chat) ? 'asks' : 'hidden'), [], sig).then((m) => about(m, chat, waitsIn(chat)?.id), () => {}); return; }
    const entries = chats.entries(chat);
    const open = waitsIn(chat);
    const reply = entries.findLast((e) => e?.role === 'assistant');
    const name = nameOf(chats.find(chat) ?? {}, lang);
    const parts = pieces(reply ? readable(reply, lang, { apart: Boolean(open) }) : '', lang);
    try {
      if (!parts.length && !open) { await send(say(lang, 'noLast'), [], sig); return; }
      for (const [i, part] of parts.entries()) {
        about(await send(i ? part : `${say(lang, 'from', name)}\n\n${part}`, [], sig, i === parts.length - 1 ? proposal(chat) : {}), chat);
      }
      if (open) about(await send(questionText(name, open, lang), [], sig, keysOf(chat, open)), chat, open.id);
    } catch { /* Telegram is not there: you ask again */ }
  }
  /** A message about a chat went out: a reply to it goes there. */
  const about = (sent, chat, id) => { if (sent?.message_id) quietly(() => store.set({ asked: [...(store.get('asked') ?? []), { message: sent.message_id, chat, ...(id ? { id } : {}) }].slice(-ASKED) })); };
  const keysOf = (chat, open, picks = []) => { const k = buttons(chat, open, picks, settings().lang); return k ? { reply_markup: k } : {}; };
  /** The next message the agent proposes, as a button, while nothing came after it. */
  function proposal(chat) {
    if (!wordy()) return {};
    const entries = chats.entries(chat);
    const last = entries.findLast((e) => e?.role === 'user' || e?.role === 'assistant');
    const next = last?.role === 'assistant' && chats.find(chat)?.running === false && !openQuestion(entries) ? nextOf(last) : null;
    return next ? { reply_markup: { inline_keyboard: [[{ text: `➤ ${clip(next, 60)}`, callback_data: `s:${chat}:${lastId(entries)}` }]] } } : {};
  }

  /** May this person give orders for a folder, now? `user`: who wrote it; the bot may be somebody else's since. */
  function may(cwd, user) {
    return quietly(() => {
      const { on, control, projects } = settings();
      return Boolean(on && control && there() && open().get('peer')?.user === String(user) && (!projects || among(projects)(cwd)));
    }, false);
  }
  /** The chats of the projects you chose: by the settings of each moment, also while an answer of Telegram is waited for. */
  function yours() {
    const user = store.get('peer')?.user;
    const mine = (cwd) => may(cwd, user);
    return { ...chats, list: () => chats.list().filter((c) => mine(c.cwd)), find: (id) => { const c = chats.find(id); return c && mine(c.cwd) ? c : null; },
      send(id, t, files) {
        if (!mine(chats.find(id)?.cwd)) throw new ChannelError(SAYS.refused);
        const { how, item } = chats.send(id, t, files, user);
        // by the message's own number: its turn may be the next one, or go on after ACVX was started anew
        if (how !== 'held') store.set({ awaits: [...(store.get('awaits') ?? []), item].slice(-200) });
        return how;
      } };
  }
  /** The question a chat waits with, unless a turn runs there. */
  const waitsIn = (chat) => (chats.find(chat)?.running === false ? openQuestion(chats.entries(chat)) : null);

  /** One of a question's buttons. */
  async function pressed(cb, sig, update) {
    const peer = store.get('peer');
    const { control, lang, on } = settings();
    const message = cb.message?.message_id;
    if (!peer || !on || String(cb.from?.id) !== peer.user || cb.from.is_bot || cb.message?.chat?.type !== 'private' || String(cb.message.chat.id) !== peer.user) return;
    store.set({ next: update + 1, heard: now() }); // once, whatever becomes of it
    const at = pressedOf(cb.data);
    const reach = async (note) => {
      // Telegram does not say when it was tapped, only that it is too long ago to be answered: then it is not carried out
      try { await ask('answerCallbackQuery', { callback_query_id: cb.id, ...(note ? { text: note } : {}) }, { signal: sig }); return true; } catch {
        if (!sig.aborted) await send(say(lang, 'tapLate'), [], sig).catch(() => {});
        return false;
      }
    };
    const command = commandOf(cb.data);
    const [, from, id] = /^s:([0-9a-f]{8}):([0-9a-f]{10})$/.exec(String(cb.data ?? '')) ?? [];
    if (control && chats && (command || from)) {
      const all = yours();
      const once = command?.startsWith('/new'); // a second chat only from a second list
      if (from) {
        const next = all.find(from)?.running === false && lastId(chats.entries(from)) === id ? nextOf(chats.entries(from).findLast((e) => e?.role === 'assistant')) : null;
        if (!await reach(next ? null : say(lang, 'tapOver'))) return;
        if (next) await answerIt(all, from, next, { message }, sig); else await redraw(message, null, sig);
        return;
      }
      if (once && store.get('made') === message) { await reach(); return; }
      if (!await reach()) return;
      if (once) { store.set({ made: message }); await redraw(message, null, sig); }
      await carryOut(command, all, sig);
      return;
    }
    const seen = control && chats && at ? yours() : null;
    const open = seen?.find(at.chat) ? waitsIn(at.chat) : null;
    const good = open && open.id === at.id && (at.go || open.questions[at.q]?.options[at.k]);
    const before = store.get('picks')?.[at?.id];
    const picks = good && !at.go ? picked(open, before, at.q, at.k) : before;
    const text = good && (at.go || simple(open)) ? answerText(open, picks) : null;
    const note = !control || !chats ? say(lang, 'noOrders') : !good ? say(lang, 'askOver') : at.go && !text ? say(lang, 'pickAll') : null;
    if (!await reach(note)) return;
    if (control && !good) await redraw(message, null, sig);
    if (note) return;
    if (text) { await answerIt(seen, at.chat, text, { message, id: at.id }, sig); return; }
    store.set({ picks: Object.fromEntries([...Object.entries(store.get('picks') ?? {}).filter(([id]) => id !== at.id), [at.id, picks]].slice(-20)) });
    await redraw(message, buttons(at.chat, open, picks, lang), sig);
  }
  /** Only the look of a message: when it does not work, a button that is over says so. */
  const redraw = (message, keys, sig) => ask('editMessageReplyMarkup', { chat_id: Number(store.get('peer').user), message_id: message, reply_markup: keys ?? { inline_keyboard: [] } }, { signal: sig }).catch(() => {});
  /** Words for the chat a message of the bot was about; `of.id`: they answer its question. */
  async function answerIt(seen, chat, text, of, sig) {
    const { lang } = settings();
    const name = nameOf(seen.find(chat), lang);
    store.set({ doing: true });
    let how = null;
    try { how = seen.send(chat, text, waitingFiles(chat)); } catch { /* told below */ }
    const went = how && how !== 'held';
    store.set({ doing: null, ...(went ? { chat, ...(waitingFiles(chat).length ? { files: null } : {}) } : {}) });
    if (went) await redraw(of.message, null, sig);
    if (went && !wordy() && how !== 'running' && how !== 'waits') { await send(say(lang, 'sent', name), [], sig).catch(() => {}); return; }
    await send(went ? say(lang, of.id ? 'chose' : how === 'running' ? 'added' : how === 'waits' ? 'behind' : 'went', ...(of.id || (how !== 'running' && how !== 'waits') ? [text.slice(0, 1000), name] : [name])) : how ? say(lang, 'held', name) : say(lang, 'notSent'), [], sig).catch(() => {});
  }

  /**
   * A turn ended in a chat. When it took a message you sent through the bot (`took`: the numbers of those it had), its
   * reply is told here, and nothing else about that turn. Returns whether it was. The words are read again from the chat when they go out: they are not kept twice.
   */
  const ours = (took) => (store.get('awaits') ?? []).some((x) => took?.includes(x));
  function replied(chat, id, state, took) {
    if (!ours(took)) return false;
    store.set({ awaits: store.get('awaits').filter((x) => !took.includes(x)) });
    const asking = state === 'ok' && Boolean(waitsLast(chat)); // the question goes by itself, with its buttons
    const note = { state, turn: id, ...(asking ? { asking } : {}) };
    const n = Math.max(asking ? 0 : 1, partsOf({ chat, note }).length);
    for (let part = 0; part < n; part += 1) store.add({ key: `reply:${chat}:${id}:${part}`, kind: 'reply', chat, note: { ...note, part } });
    if (asking) store.add({ key: `question:${chat}:${id}`, kind: 'question', chat });
    wake();
    return true;
  }
  const waitsLast = (chat) => openQuestion(chats.entries(chat));
  function partsOf({ chat, note }) {
    const { lang } = settings();
    const over = { failed: 'overFailed', stopped: 'overStopped', unverified: 'overUnverified' }[note.state];
    if (!wordy()) return [over ? say(lang, over) : note.asking ? '' : say(lang, 'overDone')].filter(Boolean);
    // found by its turn, not by its place: the chat may have been taken back meanwhile
    const all = chats.entries(chat);
    const from = all.findLastIndex((e) => e?.role === 'user' && e.turn === note.turn);
    const next = all.findIndex((e, i) => i > from && e?.role === 'user' && !e.injected);
    const reply = from < 0 ? null : all.slice(from, next < 0 ? undefined : next).findLast((e) => e?.role === 'assistant');
    const text = reply ? readable(reply, lang, { apart: note.asking }) : '';
    return pieces([text, over ? say(lang, over) : text || note.asking ? '' : say(lang, 'overEmpty')].filter(Boolean).join('\n\n'), lang);
  }

  /* ---------------- what it tells ---------------- */

  /** One message to the owner. Throws a TelegramError; what became of it is written down either way. */
  function send(text, keys, sig, more) {
    const p = line.then(() => sendNow(text, keys, sig, more));
    line = p.catch(() => {});
    return p;
  }
  async function sendNow(text, keys, sig, more = {}) {
    await nap(Math.max(0, last + gapMs - performance.now()), sig);
    if (sig.aborted) throw new TelegramError('aborted');
    last = performance.now();
    const s = store;
    const peer = s.get('peer');
    const id = s.begin(keys);
    try {
      const sent = await ask('sendMessage', { chat_id: Number(peer.user), text, link_preview_options: { is_disabled: true }, ...more }, { signal: sig });
      quietly(() => s.end(id, 'sent'));
      return sent;
    } catch (e) {
      // ended while it was asked: nobody knows. Everything Telegram said no to surely did not go out
      quietly(() => s.end(id, !(e instanceof TelegramError) ? 'waiting' : ['aborted', 'unknown'].includes(e.kind) ? 'unknown' : ['refused', 'blocked'].includes(e.kind) ? 'dropped' : 'waiting'));
      throw e;
    } finally { last = performance.now(); }
  }

  /** Not before this time: a mute, the quiet hours, too many already, Telegram's own wish. */
  const calmUntil = (s, t) => Math.max(store.get('muted') ?? 0, quietUntil(s.quiet, t), retryAt);
  function heldUntil(s, t) {
    const { n, last: at } = store.since(t - DAY);
    return Math.max(calmUntil(s, t), n >= PER_DAY ? at + THEN_MS : 0);
  }
  function wake(ms = 0) {
    clearTimeout(timer);
    if (ended) return;
    timer = setTimeout(() => { pump(); }, Math.min(Math.max(ms, 0), LOOK_MS));
    timer.unref?.();
  }
  const pump = () => (pumping ??= flush().catch(() => {}).finally(() => { pumping = null; }));
  async function flush() {
    const sig = signal();
    while (!ended && !sig.aborted && !trouble) {
      const s = settings();
      if (!s.on || !store?.get('peer') || !store.get('bot')) return;
      const t = now();
      const mine = s.projects ? among(s.projects) : () => true;
      let rows = []; const gone = [];
      for (const r of store.waiting()) {
        const chat = r.chat && chatOf(r.chat);
        const answers = ['reply', 'step', 'question'].includes(r.kind);
        const over = t - r.at > OLD_MS || !(answers ? s.control : s.kinds.includes(r.kind)) || (r.chat && (!chat || !mine(chat.cwd))) || (['approval', 'step'].includes(r.kind) && !asks(r.chat));
        // with orders on, a question comes with its buttons; one that was answered meanwhile does not come at all
        const asking = !over && s.control && chats && ['ask', 'question'].includes(r.kind);
        const open = asking ? waitsLast(r.chat) : null;
        if (over || (asking && !open && (r.kind === 'question' || wentOn(r.chat)))) gone.push(r.key); else rows.push({ ...r, cwd: chat?.cwd, open });
      }
      store.drop(gone);
      if (!rows.length) return;
      // what you asked for comes at once, at any hour, one by one; only Telegram's own wish holds it up
      const first = rows.find((r) => r.kind === 'reply' || r.kind === 'step') ?? rows.find((r) => r.kind === 'question'); // a question after the reply it ends
      // a question can be answered from here: not held back for the number of messages, only while you want quiet
      const asking = first?.kind === 'question' ? first : first ? null : rows.find((r) => r.open);
      if (asking && (first ? retryAt : calmUntil(s, t)) <= t) {
        const name = nameOf(chats.find(asking.chat) ?? {}, s.lang);
        const sent = await (wordy() ? deliver(questionText(name, asking.open, s.lang), [asking.key], sig, keysOf(asking.chat, asking.open)) : deliver(`❓ ${name}\n\n${say(s.lang, 'asks')}`, [asking.key], sig));
        if (!sent) return;
        about(sent, asking.chat, asking.open.id);
        continue;
      }
      if (!first && asking) {
        rows = rows.filter((r) => !r.open);
        if (!rows.length) { wake(calmUntil(s, t) - t); return; }
      }
      if (first && retryAt <= t) {
        const parts = first.kind === 'step' ? [say(s.lang, 'waitsFor')] : partsOf(first);
        const part = first.kind === 'step' ? 0 : first.note.part;
        if (!parts[part]) { store.drop([first.key]); continue; } // the chat was changed meanwhile
        // which chat it is, when you write to another one by now
        const head = !part && first.chat !== store.get('chat') ? `${say(s.lang, 'from', nameOf(chats.find(first.chat) ?? {}, s.lang))}\n\n` : '';
        const sent = await deliver(head + parts[part], [first.key], sig, first.kind === 'reply' && part === parts.length - 1 ? proposal(first.chat) : {});
        if (!sent) return;
        about(sent, first.chat);
        continue;
      }
      const dueAt = (r) => r.at + (waits[r.kind] ?? 0);
      const ready = first ? [first] : rows.filter((r) => dueAt(r) <= t || r.at > t); // from a time to come: the clock was put back
      const until = first ? retryAt : ready.length ? heldUntil(s, t) : Math.min(...rows.map(dueAt));
      if (until > t) { wake(until - t); return; }
      if (!await deliver(textOf(ready, s), ready.map((r) => r.key), sig)) return;
    }
  }
  /** Sends; what failed for now is tried again later. False: it is over. */
  async function deliver(text, keys, sig, more) {
    try { const sent = await send(text, keys, sig, more); failures = 0; retryAt = 0; return sent ?? true; } catch (e) {
      if (sig.aborted) return false;
      if (['token', 'blocked'].includes(e.kind)) { trouble = e.kind; return false; }
      failures += 1;
      retryAt = now() + Math.max(e.retryMs ?? 0, Math.min(backoffMs * 2 ** failures, 5 * 60_000));
      return true;
    }
  }

  /** Something was written in that chat after its question, or a turn runs. */
  const wentOn = (chat) => chats.find(chat)?.running !== false || chats.entries(chat).findLast((e) => e?.role === 'user' || e?.role === 'assistant')?.role === 'user';

  /** Something took place: { key, kind, chat, note }. It never throws: no chat depends on it. */
  function tell(event) {
    if (ended) return;
    try {
      const s = settings();
      if (!s.on || !there()) return;
      if (event.turn && s.control && open().get('peer')) {
        // about what you sent through the bot: the reply itself, not that there is one
        if (event.waits) { if (ours(event.took)) { if (store.add({ ...event, key: `step:${event.key}`, kind: 'step' })) wake(); return; } }
        else if (replied(event.chat, event.turn, event.state, event.took)) return;
      }
      if (!s.kinds.includes(event.kind)) return;
      if (event.chat && s.projects && !among(s.projects)(event.cwd)) return;
      if (!open().get('peer')) return;
      if (open().add(event)) wake();
    } catch { /* it cannot be written down: the board shows it */ }
  }
  /** Messages that were to go out with a new turn, which did not start: they still wait in the chat. */
  function unsent(ids) {
    if (ended || !store) return;
    quietly(() => { if (settings().control && ours(ids)) send(say(settings().lang, 'notSent'), [], signal()).catch(() => {}); });
  }
  /** From the timer, and when ACVX starts. */
  function tick() {
    if (ended) return;
    try {
      if (!settings().on) { if (store && !pairing && !pumping) shut(); return; }
      if (!there()) return;
      const sealed = open().get('bot')?.sealed;
      if (!sealed) return;
      preopen(sealed).then(() => {
        poll(); wake();
        if (store?.get('lost') && store.get('peer')) { store.set({ lost: null }); send(say(settings().lang, 'lost'), [], signal()).catch(() => {}); }
      }).catch(() => {});
    } catch { /* with the next round */ }
  }
  function shut() { cut(); clearTimeout(timer); store?.close(); store = null; }

  /* ---------------- what you do on the page ---------------- */

  function view() {
    const s = settings();
    const out = { ...s, bot: null, peer: null, pairing: null, muted: null, trouble: null, sent: null };
    if (there()) quietly(open);
    if (store) {
      const bot = store.get('bot');
      const muted = store.get('muted');
      const { n, last: at, unknown } = store.since(now() - DAY);
      Object.assign(out, { bot: bot && { id: bot.id, username: bot.username }, peer: store.get('peer'), muted: muted > now() ? muted : null, sent: { n, last: at, unknown, waiting: store.waiting().length } });
      if (pairing && pairing.until <= now()) pairing = null;
      if (pairing) out.pairing = { code: pairing.code, until: pairing.until, candidate: pairing.candidate, link: pairing.code && `https://t.me/${bot.username}?start=${pairing.code}` };
    }
    if (trouble) out.trouble = STORE[trouble] ?? SAYS[trouble];
    return out;
  }

  const setToken = (input) => inTurn(async () => {
    const token = String(input ?? '').trim();
    if (!TOKEN.test(token)) throw new ChannelError('Đây không phải token của bot Telegram. Token có dạng 123456789:AA…', 400);
    const once = { fetchImpl };
    let me; let next = 0;
    try {
      me = await askTelegram(token, 'getMe', {}, once);
      // it belongs to another program, which would no longer get its messages: never taken away
      if ((await askTelegram(token, 'getWebhookInfo', {}, once)).url) throw new TelegramError('conflict');
      // what was written to it before now is not for this ACVX
      next = (await askTelegram(token, 'getUpdates', { offset: -1, timeout: 0, allowed_updates: UPDATES }, once)).reduce((m, u) => Math.max(m, u.update_id + 1), 0);
    } catch (e) { throw told(e); }
    if (!me?.is_bot || String(me.id) !== token.split(':')[0] || !/^\w{3,40}$/.test(me.username ?? '')) throw new ChannelError(SAYS.unknown, 502);
    const s = open();
    const place = nextPlace();
    if (place) s.set({ placing: place });
    const sealed = await sealSecret(token, place?.id);
    const before = s.get('bot');
    const same = before?.id === String(me.id);
    cut(); pairing = null; trouble = null; retryAt = 0; failures = 0;
    s[same ? 'set' : 'turnOver']({ bot: { id: String(me.id), username: me.username, sealed }, placing: null, next, heard: now(), ...(same ? {} : { peer: null, muted: null, chat: null, awaits: null, lost: null, asked: null, picks: null, files: null, made: null }) });
    if (before?.sealed) await letGo(before.sealed);
    tick();
  });
  /** Out of the store; when it does not answer, it is asked again the next time the file is opened. */
  async function letGo(sealed) {
    if (!(await forgetSecret(sealed)) && sealed.id) store?.set({ placing: sealed });
  }
  const pair = () => inTurn(async () => {
    if (!open().get('bot')) throw new ChannelError('Nhập token của bot trước');
    if (trouble) { trouble = null; cut(); }
    pairing = { code: Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join(''), until: now() + PAIR_MS, tries: 0, candidate: null };
    await preopen(store.get('bot').sealed);
    poll();
  });
  const unpair = () => inTurn(() => { pairing = null; });
  /** `user`: whom you saw on the page. */
  const confirm = (user) => inTurn(async () => {
    const who = pairing && pairing.until > now() ? pairing.candidate : null;
    if (!who || who.user !== user) throw new ChannelError('Phần ghép đã hết hạn. Tạo mã mới.');
    pairing = null;
    cut(); trouble = null;
    open().turnOver({ peer: { ...who, at: now() }, muted: null, chat: null, awaits: null, lost: null, asked: null, picks: null, files: null, made: null });
    save({ ...settings(), on: true, control: false, words: false }); // orders: each time by a switch of its own
    tick();
    try { await send(say(settings().lang, 'hello'), [], signal()); } catch (e) { throw told(e); }
  });
  const change = (input) => inTurn(() => {
    const s = normalizeTelegram(input, settings());
    if (s.on && !(there() && open().get('peer'))) throw new ChannelError('Ghép Telegram của bạn trước khi bật');
    if (input.on !== undefined) { cut(); trouble = null; retryAt = 0; failures = 0; }
    // switched off: what was still to be told is let go, not told when it is on again
    if (!s.on && store) store.drop(store.waiting().map((r) => r.key));
    save(s);
    if (input.control !== undefined && s.on && store) {
      if (!s.control) { store.set({ awaits: null, chat: null, asked: null, picks: null, files: null, made: null }); }
      const menu = Object.entries(say(s.lang, 'menu')).filter(([c]) => s.control ? COMMANDS.includes(c) : ['mute', 'unmute'].includes(c)).map(([command, description]) => ({ command, description }));
      ask('setMyCommands', { commands: menu, scope: { type: 'chat', chat_id: Number(store.get('peer').user) } }).catch(() => {}); // only a help
    }
    if (s.on) tick(); else if (!pairing) shut();
  });
  const test = () => inTurn(async () => {
    if (!there() || !open().get('peer')) throw new ChannelError('Ghép Telegram của bạn trước khi bật');
    try { await preopen(store.get('bot').sealed); await send(say(settings().lang, 'test'), [], signal()); trouble = null; } catch (e) { throw told(e); }
  });
  /** Everything goes: the pairing, what was still to be told, the token. */
  const revoke = () => inTurn(async () => {
    cut(); pairing = null; trouble = null;
    save({ ...settings(), on: false, control: false, words: false });
    if (!there()) return;
    const sealed = open().get('bot')?.sealed;
    store.turnOver({ bot: null, peer: null, next: null, muted: null, chat: null, awaits: null, doing: null, lost: null, asked: null, picks: null, files: null, made: null });
    if (sealed) await letGo(sealed);
    shut();
  });

  return {
    tell, unsent, may, tick, view, setToken, pair, unpair, confirm, change, test, revoke,
    /** ACVX closes: at once, for good. */
    end() { ended = true; shut(); },
    /** For tests: when nothing is under way. */
    idle: async () => { await turn; await pumping; },
  };
}
