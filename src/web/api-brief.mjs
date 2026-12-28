/*
 * The daily brief on the board (proactive/brief.mjs): when it is made, its settings, and what the page shows of it.
 * Off until you turn it on. Off, nothing is written down and no file is opened.
 *
 * Only this computer's own page can ask for it: the phone has no such request (remote-view.mjs). It starts no turn,
 * runs no check, asks no provider for anything and keeps neither ACVX nor the computer awake.
 */
import { existsSync } from 'node:fs';

import { listChats } from '../chats.mjs';
import { loadState, saveConfig } from '../config.mjs';
import { movesOf, remapPath } from '../path-map.mjs';
import { CLOCK_WRONG, computerZone, due, makeBrief, normalizeBrief, quotaNow, slot, standingBrief } from '../proactive/brief.mjs';
import { createEvents, eventsFile } from '../proactive/events.mjs';
import { normCwd, sameFolder } from '../projects.mjs';
import { quotaUnsupported } from '../quota.mjs';
import { HttpError, readBody, sendJson } from './http.mjs';

const DAY = 86_400_000;

/** Is a folder of one of these projects? One that ACVX moved is still the same project. */
export function amongProjects(c, projects) {
  const moves = movesOf(c.hub);
  const here = projects.map((p) => (existsSync(p) ? p : moves.reduce((q, m) => remapPath(q, [m]), p)));
  const keys = new Set(here.map(normCwd));
  const known = new Map();
  return (cwd) => {
    if (!known.has(cwd)) known.set(cwd, keys.has(normCwd(cwd)) || here.some((p) => sameFolder(p, cwd)));
    return known.get(cwd);
  };
}
/** The folders to choose from: those chosen already, then those of the chats. `list`: the chats, when they were read already. */
export function projectFolders(c, chosen, list = listChats(c)) {
  const seen = new Map();
  for (const x of list) if (!seen.has(normCwd(x.cwd))) seen.set(normCwd(x.cwd), x.cwd);
  return [...new Set([...chosen, ...[...seen.values()].filter((p) => !chosen.some((q) => normCwd(q) === normCwd(p)))])];
}

/** `board()`: what the board shows now. `accounts(cfg)`: those that may be used. */
export function createBrief({ cfg, env, board, accounts, now = Date.now, made: tellMade = () => {} }) {
  let events = null;
  let ended = false; // ACVX is closing: the file is not opened again
  const settingsOf = (c) => normalizeBrief({}, c.brief);

  const among = amongProjects;
  const store = (c) => { events ??= createEvents({ file: eventsFile(c.hub), now }); return events; };
  const chatsOf = (list) => new Map(list.map((x) => [x.id, x.cwd]));
  const quotaOf = (c) => {
    let profiles = {};
    try { profiles = loadState(env).profiles; } catch { /* then nobody knows */ }
    return quotaNow(accounts(c).filter((p) => !quotaUnsupported(p)).map((p) => ({ quota: profiles[p.name]?.quota })), now());
  };

  /** Something has taken place in a chat: { turn, kind, revision, state, tree }. It never throws: no chat depends on it. */
  function record(chat, event) {
    if (ended) return;
    try {
      const c = cfg();
      if (c.brief?.on !== true || !among(c, settingsOf(c).projects)(chat.cwd)) return;
      store(c).record({ chat: chat.id, ...event });
    } catch { /* the settings cannot be read right now */ }
  }

  /** From the timer: makes the brief when its time has come. Returns it when one was made. */
  function tick() {
    if (ended) return null;
    try {
      const c = cfg();
      const s = settingsOf(c);
      if (!s.on) { close(); return null; }
      const e = store(c);
      if (!e.watch(s.projects)) return null;
      e.beat();
      const t = now();
      const since = e.since();
      const made = e.briefs();
      if (!since || !made) return null;
      const day = due(s, t, { since: since.first, made });
      if (!day) return null;
      const last = made.filter((x) => x.at <= t).reduce((m, x) => Math.max(m, x.at), since.first);
      const told = e.between(Math.max(last, t - 7 * DAY), t);
      if (!told) return null;
      const body = makeBrief({ now: t, from: last, since: since.last, view: board(), mine: among(c, s.projects), chats: chatsOf(listChats(c)), ...told, quota: quotaOf(c) });
      if (!e.keep({ day, zone: s.zone ?? computerZone(), at: t, body })) return null;
      tellMade(day, body.counts);
      return body;
    } catch { return null; /* with the next round; the board shows the same things meanwhile */ }
  }

  /** The names and folders are put in here, for the page: the brief itself has only ids. */
  const named = (list, b) => { const all = new Map(list.map((x) => [x.id, x])); return { ...b, rows: b.rows.map((r) => ({ ...r, title: all.get(r.chat)?.title ?? null, cwd: all.get(r.chat)?.cwd ?? '' })) }; };

  function view() {
    const c = cfg();
    const s = settingsOf(c);
    const list = listChats(c); // read once for one answer
    const out = { settings: s, zone: computerZone(), folders: projectFolders(c, s.projects, list), brief: null, trouble: null, next: null };
    if (!s.on) return out;
    out.next = slot(s, now(), true)?.at ?? null;
    const e = store(c);
    const last = e.latest(now() + CLOCK_WRONG);
    if (last) {
      const after = new Set((e.between(last.at, Math.max(now(), last.at))?.events ?? []).filter((x) => x.kind === 'turn').map((x) => x.chat));
      out.brief = named(list, standingBrief(last, { view: board(), mine: among(c, s.projects), chats: chatsOf(list), after }));
    }
    out.trouble = e.trouble();
    return out;
  }

  /** How it would look now with these settings; nothing is kept. */
  function sample(input) {
    const c = cfg();
    const s = normalizeBrief({ ...input, on: true }, c.brief);
    const t = now();
    const e = c.brief?.on === true ? store(c) : null;
    const told = e?.between(t - DAY, t) ?? { events: [], gaps: [] };
    const list = listChats(c);
    return named(list, makeBrief({ now: t, from: t - DAY, since: e?.since()?.last ?? t, view: board(), mine: among(c, s.projects), chats: chatsOf(list), ...told, quota: quotaOf(c) }));
  }

  function set(input) {
    const c = cfg();
    c.brief = normalizeBrief(input, c.brief);
    saveConfig(c, env);
    if (c.brief.on) {
      store(c).open(true); // you just asked for it: not only after the next minute
      store(c).watch(c.brief.projects);
    } else {
      if (events || existsSync(eventsFile(c.hub))) store(c).watch([]); // turned on again, it begins anew
      close();
    }
  }
  function close() { events?.close(); events = null; }
  /** For good: a timer or a turn that ends late does not open the file again. */
  function end() { ended = true; close(); }

  async function route(req, res, { a, b, method }) {
    if (a !== 'brief') return false;
    if (!b && method === 'GET') return sendJson(res, 200, view());
    if (b !== 'settings' || method !== 'POST') return false;
    const { sample: only, ...input } = await readBody(req);
    let looks = null;
    try { if (only === true) looks = sample(input); else set(input); } catch (e) { if (e.code) throw e; throw new HttpError(e.status ?? 400, e.message); }
    return sendJson(res, 200, looks ? { sample: looks } : view());
  }

  return { record, tick, view, route, end };
}
