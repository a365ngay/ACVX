/*
 * What you may tell your agents through the bot, once you turned that on: choose a chat, begin a new one beside it,
 * send it a message with pictures and files, see its last reply and which files changed, stop its turn. A message goes the way one typed on the phone goes: into the chat's queue, with what
 * that chat may do and no more. Nothing here allows a step, changes a permission, an account or a setting.
 *
 * And what comes back: the reply's own text, in pieces Telegram takes. Not its steps, changes or files.
 */
import { createHash } from 'node:crypto';

import { plainName, say } from './notify.mjs';

const PART = 3800; // Telegram takes 4096
const PARTS = 4;
const TITLE = 60;
const LISTED = 8;
const FILES = 20;

const short = (t) => String(t ?? '').replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, ' ').trim().slice(0, TITLE);
/** What stands for a chat while no words of it go out: its number, and its folder when you turned that on. */
export const numbered = (c, { lang, names }) => {
  const place = names ? plainName(c.cwd) : say(lang, 'placeNo', placeOf(c.cwd).slice(0, 4));
  return { ...c, title: null, place, label: `${say(lang, 'chatNo', c.id.slice(0, 4))} (${place})` };
};
const placeName = (c) => c.place ?? plainName(c.cwd);
export const nameOf = (c, lang) => c.label ?? `${short(c.title) || say(lang, 'untitled')} (${plainName(c.cwd)})`;
const plain = (t) => String(t).normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();
/** A project in a button: its folder's name does not fit there, and is nobody else's business. */
const placeOf = (cwd) => createHash('sha256').update(String(cwd)).digest('hex').slice(0, 10);
/** What the bot offers in Telegram's own menu. */
export const COMMANDS = ['chats', 'last', 'new', 'projects', 'changes', 'stop', 'status', 'mute', 'unmute', 'help'];
const button = (text, data) => [{ text, callback_data: data }];
const rows = (list) => ({ inline_keyboard: list });

/** A button of these lists as the command it stands for; null: another one. */
export function commandOf(data) {
  const [, kind, arg, find] = /^([clnvx]):([0-9a-f]{1,10})(?::(.*))?$/s.exec(String(data ?? '')) ?? [];
  if (kind === 'l') return `/chats ${find ?? ''}\n${arg}`;
  return kind ? `/${{ c: 'c', n: 'new', v: 'last', x: 'stop' }[kind]}_${arg}` : null;
}

/**
 * One message of yours. `chats`: { list(), find(id), create(beside), send(id, text, files), stop(id), changes(id) }, of the
 * projects you chose. `current`: the chat it goes to; `files`: what goes along.
 * Returns { say, current }, and maybe `keys`: buttons, or `show`: the chat whose last reply you want.
 */
export async function order(text, { chats, current, lang, files = [] }) {
  const here = current ? chats.find(current) : null;
  const list = (find = '', page = 0) => {
    const all = chats.list().filter((c) => !find || plain(nameOf(c, lang)).includes(plain(find)));
    if (!all.length) return { say: find ? say(lang, 'noFound', find) : say(lang, 'noChats'), current };
    const at = page * LISTED < all.length ? page * LISTED : 0;
    const keys = all.slice(at, at + LISTED).map((c) => button(`${c.id === here?.id ? '✓ ' : ''}${nameOf(c, lang)}${c.running ? ` · ${say(lang, 'running')}` : ''}`, `c:${c.id}`));
    // 64 bytes are all a button can hold
    if (at + LISTED < all.length) keys.push(button(say(lang, 'more_'), `l:${at / LISTED + 1}${find && Buffer.byteLength(find) <= 48 ? `:${find}` : ''}`));
    return { say: say(lang, 'choose'), keys: rows(keys), current };
  };
  const [, name, picked, rest = ''] = /^\/([a-z]+)(?:_([0-9a-f]{8,10}))?(?:@\w+)?(?:\s([\s\S]*))?$/i.exec(text) ?? [];
  const cmd = name?.toLowerCase();
  const of = picked ? chats.find(picked.toLowerCase()) : here;
  if (cmd === 'c' && picked) return of ? { say: say(lang, 'now', nameOf(of, lang)), keys: rows([button(say(lang, 'last'), `v:${of.id}`)]), current: of.id } : list();
  if (cmd === 'chats') { const [find, page] = rest.split('\n'); return list(find.trim().slice(0, 60), Number(page) || 0); }
  if (cmd === 'projects') {
    const seen = new Map();
    for (const c of chats.list()) if (!seen.has(placeOf(c.cwd))) seen.set(placeOf(c.cwd), placeName(c));
    return seen.size ? { say: say(lang, 'choosePlace'), keys: rows([...seen].slice(0, 20).map(([id, n]) => button(n || '?', `n:${id}`))), current } : list();
  }
  if (cmd === 'new') {
    // beside the chat you used there last: with what that one may do
    const beside = picked ? chats.list().find((c) => placeOf(c.cwd) === picked) : here;
    if (!beside) return list();
    const c = chats.create(beside.id);
    return { say: say(lang, 'fresh', placeName(c)), current: c.id };
  }
  if (cmd === 'last') return of ? { show: of.id, current } : list();
  if (cmd === 'changes') {
    if (!here) return list();
    const c = chats.changes(here.id);
    if (!c) return { say: say(lang, 'noChanges', nameOf(here, lang)), current };
    const shown = c.list.slice(0, FILES).map((f) => `${short(f.path.length > TITLE ? `…${f.path.slice(1 - TITLE)}` : f.path)}  +${f.add} −${f.del}`);
    return { say: [say(lang, 'changed', nameOf(here, lang), c), '', ...shown, ...(c.files > shown.length && shown.length ? [say(lang, 'others', c.files - shown.length)] : [])].join('\n'), current };
  }
  if (cmd === 'stop') return { say: of && chats.stop(of.id) ? say(lang, 'stopping') : say(lang, 'idle'), current };
  if (cmd === 'status' && here?.waits) return { say: say(lang, 'waits', nameOf(here, lang), new Date(here.waits).toLocaleString(lang === 'en' ? 'en-GB' : 'vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })), current };
  if (cmd === 'status') return here ? { say: `${nameOf(here, lang)}: ${say(lang, here.running ? 'running' : 'idle')}`, current } : list();
  if (text.startsWith('/')) return { say: say(lang, 'help'), current };
  if (!here) return { ...list(), current: null };
  const how = chats.send(here.id, text, files);
  return { say: say(lang, how === 'started' ? 'sent' : how === 'running' ? 'added' : how === 'waits' ? 'behind' : 'held', nameOf(here, lang)), current, sent: how !== 'held', ...(how === 'held' ? {} : { keys: rows([button(say(lang, 'stopIt'), `x:${here.id}`)]) }) };
}

/** The message a reply proposes as your next one, as the page reads it; null: none. */
export function nextOf(entry) {
  const body = [...String(entry?.text ?? '').matchAll(/```acm-next[^\n]*\n([\s\S]*?)```/g)].at(-1)?.[1];
  return body?.replace(/\s+/g, ' ').trim().replace(/^["“'`]+|["”'`]+$/g, '').trim().slice(0, 300) || null;
}

/** A reply as plain text: ACVX's own blocks are taken out, and what they ask is written below unless `apart`. */
export function readable(entry, lang, { apart = false } = {}) {
  const asks = (entry?.flow ?? []).filter((f) => f?.k === 'ask').flatMap((f) => f.questions ?? []);
  const text = String(entry?.text ?? '').replace(/```acm-([a-z]+)[^\n]*\n([\s\S]*?)(?:```|$)/g, (_, kind, body) => {
    if (kind === 'ask') try { const j = JSON.parse(body); asks.push(...[j.questions ?? j].flat()); } catch { /* not a question */ }
    return '';
  }).trim();
  if (apart) return text;
  const seen = new Set();
  const questions = asks.filter((q) => q?.question && !seen.has(q.question) && seen.add(q.question)).map((q) => [`❓ ${q.question}`, ...(Array.isArray(q.options) ? q.options : []).map((o) => `- ${o?.label ?? o}`)].join('\n'));
  return [text, ...questions, ...(questions.length ? [say(lang, 'answer')] : [])].filter(Boolean).join('\n\n');
}

/** In pieces, cut at the end of a line or a word where there is one near; what is too much is said, not sent. */
export function pieces(text, lang) {
  const out = [];
  let rest = text;
  while (rest && out.length < PARTS) {
    let n = Math.min(rest.length, PART);
    if (n < rest.length) {
      const at = Math.max(rest.lastIndexOf('\n', n), rest.lastIndexOf(' ', n));
      if (at > PART / 2) n = at;
      else if (/[\uD800-\uDBFF]/.test(rest[n - 1])) n -= 1; // not half a character
    }
    out.push(rest.slice(0, n).trimEnd());
    rest = rest.slice(n).trimStart();
  }
  if (rest) out[out.length - 1] += `\n\n${say(lang, 'cut', rest.length)}`;
  return out;
}
