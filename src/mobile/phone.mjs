/*
 * One open emulator: look at its screen and use it. Places are in the device's own pixels with the screen
 * upright, as Android's `input` takes them. An emulator that ACVX opened, and most others, also have a control
 * port: pictures in 40 ms, a finger that moves, text with accents. Without that port all of it goes over adb.
 */
import { emulatorApi } from './emulator-api.mjs';
import { pngSize, shrinkPng } from './png.mjs';
import { readScreen } from './screen.mjs';

const MOVING_S = 8; // a screen that has not come to rest by then (a video, a game) is not read
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const quote = (s) => `'${String(s).replaceAll("'", "'\\''")}'`; // for the shell on the device

export const KEYS = { back: 4, home: 3, recents: 187, enter: 66, delete: 67, tab: 61, escape: 111, up: 19, down: 20, left: 21, right: 22 };

// size, turn, the app in front, the keyboard: one round trip
const STATE = ['wm size', 'dumpsys display | grep -m1 -o "mCurrentOrientation=[0-9]"',
  'dumpsys activity activities | grep -m1 -E "topResumedActivity|mResumedActivity"', 'dumpsys window displays | grep -m1 -E "type=(ime|ITYPE_IME) "'].join('; ');

/** What STATE printed -> { w, h, turn, app, keyboard }. `turn`: quarter turns from how the device is built. */
export function readState(out) {
  const [, a, b] = (/Override size: (\d+)x(\d+)/.exec(out) ?? /Physical size: (\d+)x(\d+)/.exec(out)) ?? [];
  if (!a) throw new Error(`the emulator did not answer: ${out.trim().slice(0, 200)}`);
  const turn = Number(/mCurrentOrientation=(\d)/.exec(out)?.[1] ?? 0);
  const k = /type=(?:ime|ITYPE_IME) .*?frame=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\].*?visible=true/.exec(out)?.slice(1).map(Number);
  const [w, h] = (turn % 2 ? [b, a] : [a, b]).map(Number);
  return {
    w, h, turn, app: /ResumedActivity[=:]\s*ActivityRecord\{\S+ u\d+ ([^/\s]+)/.exec(out)?.[1] ?? null,
    keyboard: k && k[3] > k[1] ? { x: k[0], y: k[1], w: k[2] - k[0], h: k[3] - k[1] } : null,
  };
}

/** An upright place -> where it is on the panel, which does not turn with the picture. */
export function onPanel({ x, y }, { w, h, turn }) {
  return [{ x, y }, { x: h - y, y: x }, { x: w - x, y: h - y }, { x: y, y: w - x }][turn] ?? { x, y };
}

export function createPhone({ adb, serial, api }) {
  const grpc = api && emulatorApi(api);
  const dev = (args, opts) => adb(['-s', serial, ...args], opts);
  const sh = (cmd, opts) => dev(['shell', cmd], opts);
  let last = null; // the newest state, and when it was asked for
  let asked = 0;

  async function state({ signal, maxAge = 0 } = {}) {
    if (last && Date.now() - asked < maxAge) return last;
    asked = Date.now();
    last = readState(await sh(STATE, { signal }));
    return last;
  }

  /**
   * The screen as text once it is at rest: { …state, items, scrolls }. `items` is null when it does not rest.
   * `app` is whose window it is, `front` the app behind a dialog of Android's own, or one that is just coming up.
   */
  async function look({ signal } = {}) {
    for (let tries = 0; ; tries += 1) {
      const out = await dev(['exec-out', `timeout ${MOVING_S} uiautomator dump /dev/tty; echo; ${STATE}`], { signal, timeout: 30_000 });
      const end = out.indexOf('</hierarchy>');
      asked = Date.now();
      last = readState(out.slice(end + 1));
      if (end > 0) {
        const seen = readScreen(out.slice(0, end));
        const { keyboard: k } = last;
        for (const it of k ? seen.items : []) if (it.box.y + it.box.h / 2 > k.y && it.box.x < k.x + k.w) it.covered = true;
        return { ...last, ...seen, app: seen.app ?? last.app, front: last.app };
      }
      if (!/null root node/.test(out) || tries === 4) return { ...last, items: null, scrolls: [] };
      await sleep(400); // one app went, the next one is not drawn yet
    }
  }

  /**
   * A picture, at most `long` pixels on its longer side: { png, turn, w, h, app }. `turn`: the quarter turns it
   * still needs to be upright, always 0 when `upright` is asked for (slower on a turned screen).
   */
  async function picture(long, { upright = false, signal } = {}) {
    const s = await state({ signal, maxAge: upright ? 0 : 60_000 });
    if (!upright && Date.now() - asked > 1500) state().catch(() => {}); // turned since? The next picture knows
    if (grpc && !(upright && s.turn)) {
      const max = Math.min(long, Math.max(s.w, s.h));
      const png = await grpc.picture(max, max);
      if (png) return { ...s, png };
    }
    const png = await dev(['exec-out', 'screencap -p'], { signal, encoding: 'buffer' });
    if (png.length < 100 || png.readUInt32BE(0) !== 0x89504e47) throw new Error(`no picture: ${png.toString('latin1').trim().slice(0, 200) || 'empty'}`);
    const { width: w, height: h } = pngSize(png); // it is upright already
    return { ...s, png: await shrinkPng(png, long), turn: 0, w, h };
  }

  const at = ({ x, y }) => `${Math.round(x)} ${Math.round(y)}`;
  const tap = (p, { long = false, double = false, signal } = {}) => sh(long ? `input swipe ${at(p)} ${at(p)} 900` : `input tap ${at(p)}${double ? ` && input tap ${at(p)}` : ''}`, { signal });
  const swipe = (a, b, { ms = 600, signal } = {}) => sh(`input swipe ${at(a)} ${at(b)} ${Math.round(ms)}`, { signal });
  const hold = (a, b, { signal } = {}) => sh(`input draganddrop ${at(a)} ${at(b)} 1500`, { signal }); // picks it up first
  const key = (name, { times = 1, signal } = {}) => sh(`input keyevent ${Array(times).fill(KEYS[name]).join(' ')}`, { signal });

  /** A finger's way as it was made, `t` in ms from its start: [{ x, y, t }]. For the screen's pane in ACVX. */
  async function finger(points) {
    const [a, b] = [points[0], points.at(-1)];
    if (!grpc) return Math.hypot(b.x - a.x, b.y - a.y) < 12 && b.t < 400 ? tap(a) : swipe(a, b, { ms: Math.max(80, b.t) });
    const s = await state({ maxAge: 5000 });
    const t0 = Date.now();
    try {
      for (const p of points) {
        const wait = p.t - (Date.now() - t0);
        if (wait > 4) await sleep(wait);
        const q = onPanel(p, s);
        await grpc.touch(q.x, q.y, true);
      }
    } finally { // never left lying on the screen
      const q = onPanel(b, s);
      await grpc.touch(q.x, q.y, false);
    }
    return undefined;
  }

  /** Into the field that has the cursor. `input text` knows only the keys of an English keyboard. */
  async function type(text, { signal } = {}) {
    if (/^[\x20-\x7e]+$/.test(text) && (text.length <= 80 || !grpc)) { // %s is a space to it
      return sh(text.split(/(?<=%)(?=s)/).map((t) => `input text ${quote(t)}`).join(' && '), { signal, timeout: 60_000 });
    }
    if (!text) return undefined;
    if (!grpc) throw new Error('This emulator was not opened by ACVX, so only plain English letters, digits and signs can be typed into it.');
    await grpc.clipboard(text);
    return sh('input keyevent 279', { signal }); // paste
  }

  /** Marks all there is in the field that has the cursor: Ctrl+A. */
  const selectAll = () => sh('input keycombination 113 29');
  /** Empties that field. `length`: how much is in it, for an Android without key combinations. */
  const clear = (length = 0, { signal } = {}) => sh(`input keycombination 113 29 && input keyevent 67 || input keyevent 123 $(yes 67 | head -n ${Math.min(length, 500)})`, { signal, timeout: 30_000 });

  /** The apps you can open: package -> its first screen. */
  async function apps({ signal } = {}) {
    const out = await sh('cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER', { signal });
    return new Map([...out.matchAll(/^\s*([\w.]+)\/([\w.$]+)\s*$/gm)].map((m) => [m[1], `${m[1]}/${m[2]}`]));
  }
  async function launch(component, { signal } = {}) {
    const out = await sh(`am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -f 0x10200000 -n ${quote(component)}`, { signal, timeout: 40_000 });
    const bad = /^\s*(Error.*)/m.exec(out);
    if (bad) throw new Error(bad[1].trim());
  }

  /** Screen on, and unlocked if it has no PIN. */
  const wake = ({ signal } = {}) => sh('input keyevent 224; wm dismiss-keyguard', { signal });

  /** Tells an emulator ACVX opened that it is still wanted: left alone for long it closes itself. */
  const ping = async () => { if (grpc) await grpc.picture(32, 32); };

  return { apps, clear, close: () => grpc?.close(), finger, hold, key, launch, look, picture, ping, selectAll, serial, state, swipe, tap, type, typesAll: Boolean(grpc), wake };
}
