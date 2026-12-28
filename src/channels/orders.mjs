/*
 * What you may tell your agents through the bot, once you turned that on: choose a chat, begin a new one beside it,
 * send it a message, stop its turn. A message goes the way one typed on the phone goes: into the chat's queue, with what
 * that chat may do and no more. Nothing here allows a step, changes a permission, an account or a setting.
 *
 * And what comes back: the reply's own text, in pieces Telegram takes. Not its steps, changes or files.
 */
import { plainName, say } from './notify.mjs';

const PART = 3800; // Telegram takes 4096
const PARTS = 4;
const TITLE = 60;
const LISTED = 10;

const short = (t) => String(t ?? '').replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, ' ').trim().slice(0, TITLE);
export const nameOf = (c, lang) => `${short(c.title) || say(lang, 'untitled')} (${plainName(c.cwd)})`;
/** What the bot offers in Telegram's own menu. */
export const COMMANDS = ['chats', 'new', 'stop', 'status', 'mute', 'unmute', 'help'];

/**
 * One message of yours. `chats`: { list(), find(id), create(beside), send(id, text), stop(id) }, of the projects you chose.
 * `current`: the chat it goes to. Returns { say, current }.
 */
export async function order(text, { chats, current, lang }) {
  const here = current ? chats.find(current) : null;
  const list = () => {
    const all = chats.list().slice(0, LISTED);
    if (!all.length) return say(lang, 'noChats');
    return [say(lang, 'choose'), ...all.map((c) => `/c_${c.id} ${c.id === here?.id ? '✓ ' : ''}${nameOf(c, lang)}${c.running ? ` · ${say(lang, 'running')}` : ''}`)].join('\n');
  };
  const [, name, picked] = /^\/([a-z]+)(?:_([0-9a-f]{8}))?(?:@\w+)?(?:\s|$)/i.exec(text) ?? [];
  const cmd = name?.toLowerCase();
  if (cmd === 'c' && picked) {
    const c = chats.find(picked.toLowerCase());
    return c ? { say: say(lang, 'now', nameOf(c, lang)), current: c.id } : { say: list(), current };
  }
  if (cmd === 'chats') return { say: list(), current };
  if (cmd === 'new') {
    if (!here) return { say: list(), current };
    const c = chats.create(here.id);
    return { say: say(lang, 'fresh', plainName(c.cwd)), current: c.id };
  }
  if (cmd === 'stop') return { say: here && chats.stop(here.id) ? say(lang, 'stopping') : say(lang, 'idle'), current };
  if (cmd === 'status') return { say: here ? `${nameOf(here, lang)}: ${say(lang, here.running ? 'running' : 'idle')}` : list(), current };
  if (text.startsWith('/')) return { say: say(lang, 'help'), current };
  if (!here) return { say: list(), current: null };
  const how = chats.send(here.id, text);
  return { say: say(lang, how === 'started' ? 'sent' : how === 'running' ? 'added' : 'held', nameOf(here, lang)), current, sent: how !== 'held' };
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
