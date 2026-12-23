/*
 * The Android emulators in use, shared by the screen's pane and the agents of your chats. What an agent wants to
 * do on one (it comes from src/mobile-mcp.mjs) is asked about first where the chat's permission mode says so, the
 * same for every CLI, and is done one step at a time.
 */
import { createHash, randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createAndroid, listMobiles, pidOf } from './android.mjs';
import { KEYS, createPhone } from './phone.mjs';
import { describe, lineOf, middle, named } from './screen.mjs';
import { MOBILE_MCP_NAME, TOOLS, badArgs } from './tools.mjs';

const MCP_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', 'mobile-mcp.mjs');
const LONG = 1200; // the longer side of an agent's picture: no service shrinks it, so places in it stay right
const STALE_MS = 4000; // the screen was read longer ago than this: it may be another one now
const PING_MS = 5 * 60_000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const words = (text) => ({ type: 'text', text });
const scaleOf = ({ w, h }) => Math.min(1, LONG / Math.max(w, h));
const short = (s) => JSON.stringify(s.length > 80 ? `${s.slice(0, 80)}…` : s);
// clocks, progress and ages ("2 min ago") go on by themselves
const TICKS = /\d+(?::\d\d)+|\d+(?:[.,]\d+)? ?(?:%|(?:[KMGkmg]?B(?:\/s|ps)?|m?s|secs?|seconds?|mins?|minutes?|h|hrs?|hours?|giây|phút|giờ)(?![\p{L}\p{N}]))/gu;
const calm = (s) => s.replace(TICKS, '\0'); // no text has one of these itself
/** All a look says, in full, to compare it with another one. A place counts only where there are no words. */
const told = ({ app, front, keyboard, scrolls, items }) => JSON.stringify([app, front, Boolean(keyboard), scrolls.length, items.map(({ label, box, area, ...it }) => [calm(label) || middle({ box }), it])]);
const upright = (a, b) => a.w === b.w && a.h === b.h; // not turned meanwhile
/** Whether both looks show the same, but for clocks and such; `places`: with everything where it was. One that never rests has only its app. */
const same = (a, b, places) => (a.items && b.items
  ? told(a) === told(b) && (!places || (upright(a, b) && a.items.every(({ box }, i) => ['x', 'y', 'w', 'h'].every((k) => box[k] === b.items[i].box[k]))))
  : !a.items && !b.items && a.app === b.app && upright(a, b));
/** Whether `now`, the field that has the cursor in `items`, is the one that was `was` among `before`. The keyboard may have moved it. */
function sameField(was, before, now, items) {
  if (now.type !== was.type || now.id !== was.id) return false;
  const alike = (list) => list.filter((x) => x.kind === 'input' && x.type === was.type && x.id === was.id);
  const [a, b] = [alike(before), alike(items)];
  return a.length === b.length && a.indexOf(was) === b.indexOf(now); // several without a name, or one in each row: the same one of them
}
/** A thing in words for you. Where others look like it, as a "Delete" in each row, also which one it is. */
function nameOf(it, items) {
  const name = it.label ? short(it.label) : `[${it.n}] ${it.type}${it.id ? ` #${it.id}` : ''}`;
  const alike = items.filter((x) => x.n && x.label === it.label && (it.label || (x.type === it.type && x.id === it.id)));
  if (alike.length < 2) return name;
  const before = items.slice(0, items.indexOf(it)).findLast((x) => x.label && items.filter((y) => y.label === x.label).length === 1);
  return `${name} (${alike.indexOf(it) + 1} of ${alike.length}${before ? `, after ${short(before.label)}` : ''})`;
}

export function createDesk({ cfg, env = process.env, proc }) {
  const android = createAndroid({ cfg, env, proc });
  const phones = new Map(); // id -> { m, pid, ours, phone, line, turn }: the open ones ACVX is joined to
  const turns = new Map(); // token -> the running turn that has it
  const tokens = new Map(); // chat id -> token: the same while ACVX runs, as a warm Claude process keeps its servers

  const known = (id) => {
    const m = listMobiles(env)[id];
    if (!m) throw new Error('Không còn máy ảo này trên máy');
    return m;
  };
  const userOf = (id) => [...turns.values()].find((t) => t.id === id)?.chat;

  function attach(m, run) {
    const has = phones.get(m.id);
    if (has?.pid === run.pid) return has;
    has?.phone.close();
    const p = { m, pid: run.pid, ours: run.ours, phone: createPhone({ adb: android.adb, serial: run.serial, api: run.api }), line: Promise.resolve(), turn: null };
    phones.set(m.id, p);
    return p;
  }
  /** The emulator while it is up; null when it is closed or still starting. */
  async function up(id) {
    const p = phones.get(id);
    if (p && pidOf(p.m) === p.pid) return p;
    if (p) { p.phone.close(); phones.delete(id); }
    const m = known(id);
    const run = android.opening(id) || android.closing(id) ? null : await android.running(m);
    return run?.serial && await android.booted(run.serial) ? attach(m, run) : null;
  }

  /** What the picker shows. Files only: no program is started for it. */
  const list = () => Object.values(listMobiles(env)).map((m) => ({ id: m.id, name: m.name, api: m.api, running: pidOf(m) !== null, chat: userOf(m.id)?.title ?? null }));

  async function open(id, how = {}) {
    const run = await android.open(known(id), how);
    const p = attach(known(id), run);
    await p.phone.wake({ signal: how.signal });
    return { p, already: Boolean(run.already) };
  }

  /** Closes one that ACVX opened. Everything in it is kept. */
  async function close(id) {
    const m = known(id);
    if (userOf(id)) throw new Error('Máy ảo này đang được một lượt chat dùng: dừng lượt đó trước');
    const run = await android.running(m);
    if (run && !run.ours) throw new Error('Máy ảo này được mở ở ngoài ACVX: tắt nó ở nơi đã mở');
    phones.get(id)?.phone.close();
    phones.delete(id);
    await android.close(m);
  }

  /** ACVX quits, and the emulators it opened go with it. */
  async function quit() {
    const ours = [...phones.values()].filter((p) => p.ours && pidOf(p.m) === p.pid).map((p) => p.m);
    for (const p of phones.values()) p.phone.close();
    phones.clear();
    await android.quit(ours);
  }

  /* ---------- the pane ---------- */

  /** The screen now. `was`: the picture the pane has, so one that did not change is not sent again. */
  async function shot(id, { long, was }) {
    const p = await up(id);
    if (!p) return { running: false, starting: android.opening(id) || (!android.closing(id) && pidOf(known(id)) !== null) };
    const { png, turn, w, h } = await p.phone.picture(long);
    const hash = createHash('sha1').update(png).update(String(turn)).digest('base64url').slice(0, 12);
    return { running: true, ours: p.ours, slow: !p.phone.typesAll, w, h, turn, hash, ...(hash === was ? {} : { png: png.toString('base64') }) };
  }

  /** What you do in the pane. Places are parts of the upright picture, from 0 to 1. */
  async function act(id, { action, points, text, key, times }) {
    const p = await up(id);
    if (!p) throw new Error('Máy ảo chưa mở');
    if (action === 'finger') {
      const all = (Array.isArray(points) ? points : []).slice(0, 500).filter((q) => [q?.x, q?.y, q?.t].every(Number.isFinite));
      if (!all.length) throw new Error('Thiếu điểm chạm');
      const { w, h } = await p.phone.state({ maxAge: 60_000 });
      const within = (v, max) => Math.min(max - 1, Math.max(0, Math.round(v * max)));
      return p.phone.finger(all.map((q) => ({ x: within(q.x, w), y: within(q.y, h), t: Math.min(20_000, Math.max(0, q.t)) })));
    }
    if (action === 'key' && key === 'all') return p.phone.selectAll();
    if (action === 'key' && Object.hasOwn(KEYS, key)) return p.phone.key(key, { times: Math.min(50, Math.max(1, Math.trunc(times) || 1)) });
    if (action === 'text' && typeof text === 'string') {
      if (!p.phone.typesAll && !/^[\x20-\x7e]*$/.test(text)) throw new Error('Máy ảo này được mở ở ngoài ACVX nên ở đây chỉ gõ được chữ không dấu');
      return p.phone.type(text.slice(0, 10_000));
    }
    throw new Error('Thao tác không hợp lệ');
  }

  /* ---------- an agent's turn ---------- */

  /** Gives a chat's turn its emulator, opened if it is not. What comes back is all a runner needs. */
  async function begin(chat, { url, signal, ask, onStart }) {
    if (!tokens.has(chat.id)) tokens.set(chat.id, randomBytes(24).toString('hex'));
    const token = tokens.get(chat.id);
    const turn = { id: chat.mobile, chat: { id: chat.id, title: chat.title || 'chat' }, ask, signal, mode: 'ask', seen: null, list: null, kept: false };
    turns.set(token, turn); // from now on it is in use: nobody closes it under this turn
    const { p, already } = await open(chat.mobile, { signal, onStart }).catch((e) => { turns.delete(token); throw e; });
    const ping = setInterval(() => phones.get(turn.id)?.phone.ping().catch(() => {}), PING_MS);
    ping.unref();
    return {
      id: p.m.id, name: p.m.name, already, serial: p.phone.serial, adb: android.adbPath(), mcpName: MOBILE_MCP_NAME,
      mcp: { command: process.execPath, args: [MCP_FILE, url, token] },
      use: (mode) => { turn.mode = mode; }, // what the account that now runs the turn may do (orchestrator.mjs)
      end: () => {
        clearInterval(ping);
        turn.over = true; // a step of it that is still on its way does nothing any more
        turns.delete(token);
        for (const q of phones.values()) if (q.turn === turn) q.turn = null;
      },
    };
  }

  /** One call of an agent's tool -> MCP's answer; null when its turn is over. `gone`: nobody waits for it any more. */
  async function call(token, name, args, gone) {
    const turn = turns.get(token);
    if (!turn) return null;
    const signal = AbortSignal.any([turn.signal, gone]);
    try {
      const tool = TOOLS.find((x) => x.name === name);
      const wrong = tool ? badArgs(tool, args) : `There is no tool ${name}.`;
      if (wrong) throw new Error(wrong);
      const p = await up(turn.id);
      if (!p) throw new Error('The emulator was closed. Tell the user; the next message in this chat opens it again.');
      if (p.turn && p.turn !== turn) throw new Error(`The chat ${short(p.turn.chat.title)} is using this emulator in its running turn. Do what needs no emulator, or tell the user.`);
      p.turn = turn;
      const job = p.line.then(() => { signal.throwIfAborted(); return step(p.phone, turn, tool, args, signal); });
      p.line = job.catch(() => {});
      return { content: await job };
    } catch (e) {
      return { isError: true, content: [words(e.message)] };
    }
  }

  /**
   * `turn.seen`: the newest look at the screen. `turn.list`: the one the agent was given, whose numbers it uses.
   * `turn.kept`: you allowed its steps for the whole chat, as far as the last answer told.
   */
  async function step(phone, turn, tool, a, signal) {
    /** Before each thing that is done to the phone: you may have pressed Stop, or the turn is over. */
    const live = () => {
      signal.throwIfAborted();
      if (turn.over) throw new Error('This turn is over, so nothing was done.');
    };
    live();
    const look = async () => { turn.seen = { ...await phone.look({ signal }), at: Date.now() }; return turn.seen; };
    const seen = async () => turn.seen ?? look();
    /** The screen now. Trying to read one that never rests takes long, so of that only the app is asked for. */
    const anew = async () => {
      if (turn.seen && !turn.seen.items) turn.seen = { ...await phone.state({ signal }), items: null, scrolls: [], at: Date.now() };
      else await look();
    };
    /** For the words of a card. What you allowed is never done by a look from before you did. */
    const recent = async () => { if (!turn.seen || Date.now() - turn.seen.at >= STALE_MS) await anew(); };
    const picture = async () => {
      const { png, app } = await phone.picture(LONG, { upright: true, signal });
      return [{ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }, words(`App: ${app ?? '?'}`)];
    };
    const tell = (s) => { turn.list = s; return s.items ? describe(s, scaleOf(s)) : `App: ${s.app}`; };
    const show = async (s, note = '') => (s.items ? [words(note + tell(s))]
      : [...await picture(), words(`${note}This screen does not come to rest (a video, a game), so it has no list: use x and y of the picture.`)]);

    /** Where the agent means, with the words for the card. */
    const place = async (x, y) => {
      const s = await phone.state({ signal, maxAge: 60_000 });
      const at = { x: x / scaleOf(s), y: y / scaleOf(s) };
      const under = (turn.seen?.items ?? []).filter(({ n, box: b }) => n && at.x >= b.x && at.y >= b.y && at.x < b.x + b.w && at.y < b.y + b.h)
        .sort((i, j) => i.box.w * i.box.h - j.box.w * j.box.h)[0];
      return { ...at, app: turn.seen?.app ?? s.app, say: `${under?.label || under?.id ? `${nameOf(under, turn.seen.items)} at ` : ''}${Math.round(x)},${Math.round(y)}` };
    };
    /**
     * Whether the newest look shows what `was` did: the agent's numbers then hold in it. A clock or a progress may have
     * gone on since, if it is seen to go on; one that stands still now never did, so that is another row.
     */
    const holds = async (was, places) => {
      const now = turn.seen;
      if (now === was) return true;
      if (!same(was, now, places)) return false;
      let went = (was.items ?? []).flatMap((it, i) => (it.label === now.items[i].label ? [] : [i]));
      for (let looks = 0; went.length; looks += 1) {
        if (looks === 3) return false;
        await sleep(500);
        if (!same(now, await look(), places)) return false;
        went = went.filter((i) => turn.seen.items[i].label === now.items[i].label);
      }
      if (turn.list === was) turn.list = turn.seen;
      return true;
    };
    /** What has number n in the agent's list, in the newest look. */
    const numbered = async (n) => {
      const i = turn.list.items?.findIndex((x) => x.n === n) ?? -1;
      return i >= 0 && await holds(turn.list) ? turn.seen.items[i] : null;
    };
    const target = async ({ n, label, x, y }) => {
      if (n == null && !label) {
        if (x == null || y == null) throw new Error('Give n, label, or x and y.');
        return place(x, y);
      }
      let s = await seen();
      if (n == null && !named(s.items ?? [], label).length) s = await look(); // it may have come up since
      if (!s.items) throw new Error('This screen has no list of elements: give x and y of a screenshot.');
      if (n != null && !turn.list) throw new Error(`You have no list of this turn yet, so [${n}] says nothing. The screen now:\n${tell(s)}`);
      const hits = n == null ? named(s.items, label) : [await numbered(n)].filter(Boolean);
      s = turn.seen; // it may have looked again
      if (!hits.length) {
        const lost = n == null ? `${short(label)} is not on the screen now` : turn.list.items?.some((x) => x.n === n) ? `The screen has changed, and it is not sure what your [${n}] is now. Choose again, by label if it keeps changing` : `Your list has no [${n}]`;
        throw new Error(`${lost}:\n${tell(s)}`);
      }
      if (hits.length > 1) { tell(s); throw new Error(`${hits.length} elements fit ${short(label)}, give n:\n${hits.map((it) => lineOf(it)).join('\n')}`); }
      const [it] = hits;
      if (it.covered) throw new Error(`${lineOf(it)}. Close the keyboard first: key back.`);
      return { ...middle(it), it, app: s.app, say: nameOf(it, s.items) };
    };

    // what each tool does: an answer at once, or { say, app, to, run }, a step you may be asked about
    const tools = {
      elements: async () => show(await look()),
      screenshot: picture,
      wait_for: async ({ text, gone = false, seconds = 15 }) => {
        const until = Date.now() + Math.min(60, Math.max(1, seconds)) * 1000;
        for (;;) {
          const s = await look();
          if (s.items && Boolean(named(s.items, text).length) !== gone) return show(s);
          if (Date.now() > until) return show(s, `${short(text)} is ${gone ? 'still' : 'not'} there.\n`);
          await sleep(300);
        }
      },
      tap: async (how) => {
        const to = await target(how);
        return { say: `${how.long ? 'long press' : how.double ? 'double tap' : 'tap'} ${to.say}`, app: to.app, to, run: () => phone.tap(to, { long: how.long, double: how.double, signal }) };
      },
      type: async ({ text, n, clear, enter }) => {
        const to = n == null ? null : await target({ n });
        const before = turn.seen?.items;
        const field = to?.it ?? before?.find((it) => it.kind === 'input' && it.focused);
        return {
          say: `${clear ? 'clear, ' : ''}type ${JSON.stringify(text)}${field ? ` → ${nameOf(field, turn.seen.items)}` : ''}${enter ? ' + enter' : ''}`,
          app: to?.app ?? turn.seen?.app, to,
          async run() {
            if (to && !to.it.focused) {
              await phone.tap(to, { signal });
              await sleep(500); // the cursor, the keyboard
              live();
              const now = await look();
              const cursor = now.items?.filter((it) => it.kind === 'input' && it.focused) ?? [];
              if (!now.items) throw new Error('The field was tapped, but this screen does not come to rest, so it is not sure that the cursor is in it: nothing was typed. Take a screenshot; type without n goes to where the cursor is.');
              if (now.app !== to.app || cursor.length !== 1 || !sameField(to.it, before, cursor[0], now.items)) throw new Error(`The field was tapped, but the cursor is not in it, so nothing was typed. Choose again:\n${tell(now)}`);
            }
            live();
            if (clear) { await phone.clear(field?.label.length || 100, { signal }); live(); }
            await phone.type(text, { signal });
            if (enter) { live(); await phone.key('enter', { signal }); }
          },
        };
      },
      scroll: async ({ to: way, n }) => {
        const s = await seen();
        const list = (n == null ? null : (await target({ n })).it.area)
          ?? s.scrolls.reduce((a1, b1) => (a1 && a1.w * a1.h >= b1.w * b1.h ? a1 : b1), null) ?? { x: 0, y: s.h * 0.15, w: s.w, h: s.h * 0.7 };
        const h = Math.min(list.y + list.h, s.keyboard?.y ?? Infinity) - list.y; // the part you can see
        const [dx, dy] = { down: [0, h], up: [0, -h], right: [list.w, 0], left: [-list.w, 0] }[way].map((d) => d * 0.3);
        const [x, y] = [list.x + list.w / 2, list.y + h / 2];
        return { say: `scroll ${way}`, app: s.app, before: s, run: () => phone.swipe({ x: x + dx, y: y + dy }, { x: x - dx, y: y - dy }, { signal }) };
      },
      drag: async (d) => {
        const [from, to] = [await place(d.x, d.y), await place(d.to_x, d.to_y)];
        return { say: `${d.hold ? 'hold and ' : ''}drag ${from.say} → ${to.say}`, app: from.app, run: () => (d.hold ? phone.hold : phone.swipe)(from, to, { signal }) };
      },
      key: async ({ key }) => ({ say: `press ${key}`, app: turn.seen?.app, run: () => phone.key(key, { signal }) }),
      open_app: async ({ app }) => {
        const apps = await phone.apps({ signal });
        const all = [...apps.keys()].sort();
        if (!app) return [words(all.join('\n'))];
        const want = app.toLowerCase().replace(/\s+/g, '');
        const hits = [(p) => p === want, (p) => p.split('.').includes(want), (p) => p.includes(want)].map((fits) => all.filter((p) => fits(p.toLowerCase()))).find((x) => x.length) ?? [];
        if (hits.length !== 1) throw new Error(`${hits.length || 'No'} apps fit ${short(app)}. ${hits.length ? 'They' : 'The apps here'} are:\n${(hits.length ? hits : all).join('\n')}`);
        return { say: `open ${hits[0]}`, run: () => phone.launch(apps.get(hits[0]), { signal }) };
      },
    };

    const here = !tool.reads && tool.name !== 'open_app'; // it is done to what is on the screen
    if (here && !turn.kept && (turn.mode === 'ask' || turn.mode === 'edits')) await recent(); // the card speaks of the screen as it is
    const meant = await tools[tool.name](a);
    if (Array.isArray(meant)) return meant;
    const todo = await allowed(meant);
    live();
    await todo.run();
    const now = await look();
    const still = todo.before?.items && now.items && describe(now) === describe(todo.before);
    return show(now, still ? 'Nothing moved: this is the end of it, or it does not scroll that way.\n' : '');

    /**
     * Asks you, unless the chat's mode lets it act, and gives back what to do. However quick you were, the screen is
     * read again after your answer: it must still be the same and what the card said still right, to the letter. What
     * is left is the moment between that look and the tap, a call of adb: Android cannot be asked for both at once.
     */
    async function allowed(what) {
      const looksOnly = () => { if (turn.mode === 'plan') throw new Error('This chat is in plan mode: you can look at the screen but not act on it. Say in the plan what you would do.'); };
      if (turn.mode === 'full') return what;
      looksOnly();
      const was = turn.seen;
      const d = await turn.ask({ tool: `mcp__${MOBILE_MCP_NAME}__${tool.name}`, input: a, detail: what.app ? `${what.say} · ${what.app}` : what.say, rule: `mcp:${MOBILE_MCP_NAME}` }, signal);
      turn.kept = Boolean(d?.allow && (d.auto || d.always));
      if (!d?.allow) throw new Error(d?.message || 'The user did not allow this step.');
      live();
      looksOnly(); // the turn may have gone on with an account that may do less
      if (!here || d.auto) return what;
      await anew();
      const again = was && await holds(was, !what.to?.it) ? await tools[tool.name](a).catch(() => null) : null; // things may have moved
      if (again?.say !== what.say) throw new Error(`The user allowed it, but the screen had changed by then, so nothing was done.\n${tell(turn.seen)}`);
      return again;
    }
  }

  return { act, begin, call, close, list, open: async (id, how) => ({ already: (await open(id, how)).already }), quit, shot };
}
