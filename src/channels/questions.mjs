/*
 * A question an agent ended its turn with, as a message with buttons. What you tap becomes a plain message to that chat,
 * worded as the card on the page words it. A button names its question: once that is answered, here or on the computer, or
 * the chat went on, it does nothing. Only for who turned orders on (bot.mjs).
 */
import { createHash } from 'node:crypto';

import { say } from './notify.mjs';

const MAX = 3900; // Telegram takes 4096
const LABEL = 56;

export const clip = (t, n) => { const s = String(t ?? '').trim(); if (s.length <= n) return s; const c = s.slice(0, n - 1); return `${/[\uD800-\uDBFF]$/.test(c) ? c.slice(0, -1) : c}…`; };

/** The questions of a reply, as the page reads them (web/public/ask.js): [{ question, header, multi, options: [{ label, description }] }]. */
export function questionsOf(entry) {
  const list = (entry?.flow ?? []).filter((f) => f?.k === 'ask').flatMap((f) => f.questions ?? []);
  for (const [, body] of String(entry?.text ?? '').matchAll(/```acm-ask[^\n]*\n([\s\S]*?)```/g)) {
    try { const j = JSON.parse(body); list.push(...[j.questions ?? j].flat()); } catch { /* not a question */ }
  }
  const seen = new Set();
  return list.map((q) => ({
    question: String(q?.question ?? '').trim(), header: q?.header ? String(q.header) : null, multi: Boolean(q?.multiSelect ?? q?.multi),
    options: (Array.isArray(q?.options) ? q.options : []).map((o) => (typeof o === 'string' ? { label: o } : { label: String(o?.label ?? ''), description: o?.description ? String(o.description) : null })).filter((o) => o.label).slice(0, 6),
  })).filter((q) => q.question && !seen.has(q.question) && seen.add(q.question)).slice(0, 6);
}

/** What a chat waits for you to answer: { id, questions }; null when its last word is not a question. */
export function openQuestion(entries) {
  const at = entries.findLastIndex((e) => e?.role === 'user' || e?.role === 'assistant');
  const last = entries[at];
  const questions = last?.role === 'assistant' ? questionsOf(last) : [];
  return questions.length ? { id: createHash('sha256').update(JSON.stringify([last.ts ?? null, at, questions])).digest('hex').slice(0, 10), questions } : null;
}

/** Which word was the last in a chat: a proposed next message goes with that one only. */
export function lastId(entries) {
  const at = entries.findLastIndex((e) => e?.role === 'user' || e?.role === 'assistant');
  return at < 0 ? null : createHash('sha256').update(JSON.stringify([entries[at].ts ?? null, at, entries[at].role, entries[at].text ?? null])).digest('hex').slice(0, 10);
}

export function questionText(name, { questions }, lang) {
  const many = questions.length > 1;
  const body = questions.map((q, i) => [
    `${many ? `${i + 1}. ` : ''}${clip(q.question, 600)}${q.multi ? ` ${say(lang, 'several')}` : ''}`,
    ...q.options.map((o, k) => `${many ? `${i + 1}.` : ''}${k + 1}. ${clip(o.label, 200)}${o.description ? `\n    ${clip(o.description, 300)}` : ''}`),
  ].join('\n')).join('\n\n');
  const buttons = questions.some((q) => q.options.length);
  const end = say(lang, buttons ? 'pick' : 'reply');
  const head = `❓ ${name}`;
  return `${head}\n\n${clip(body, MAX - head.length - end.length)}\n\n${end}`;
}

/** Can one tap answer it? */
export const simple = ({ questions }) => questions.length === 1 && !questions[0].multi;
/** Can taps alone answer all of it? */
const whole = ({ questions }) => questions.every((q) => q.options.length);

/** The buttons, one to a line. `picks`: for each question, the numbers of the options you chose. */
export function buttons(chat, open, picks = [], lang) {
  if (!whole(open)) return null;
  const data = (what) => `q:${chat}:${open.id}:${what}`;
  const many = open.questions.length > 1;
  const rows = open.questions.flatMap((q, i) => q.options.map((o, k) => [{ text: `${picks[i]?.includes(k) ? '✓ ' : ''}${many ? `${i + 1}.` : ''}${k + 1}. ${clip(o.label, LABEL)}`, callback_data: data(`${i}:${k}`) }]));
  if (!simple(open)) rows.push([{ text: say(lang, 'sendIt'), callback_data: data('go') }]);
  return { inline_keyboard: rows };
}

/** What a button says: { chat, id, q, k }, or { chat, id, go }; null: not one of these. */
export function pressedOf(data) {
  const m = /^q:([0-9a-f]{8}):([0-9a-f]{10}):(?:(go)|(\d):(\d))$/.exec(String(data ?? ''));
  return m && { chat: m[1], id: m[2], ...(m[3] ? { go: true } : { q: Number(m[4]), k: Number(m[5]) }) };
}

/** The choices after one tap. */
export function picked({ questions }, picks, q, k) {
  const out = questions.map((_, i) => [...(picks?.[i] ?? [])]);
  if (!questions[q].multi) out[q] = [k];
  else out[q] = out[q].includes(k) ? out[q].filter((x) => x !== k) : [...out[q], k].sort();
  return out;
}

/** The message that answers, or null while a question has no answer. */
export function answerText({ questions }, picks) {
  const lines = questions.map((q, i) => (picks?.[i] ?? []).map((k) => q.options[k].label).join('; '));
  if (lines.some((l) => !l)) return null;
  return questions.length === 1 ? lines[0] : lines.map((l, i) => `${questions[i].header ?? questions[i].question}: ${l}`).join('\n');
}
