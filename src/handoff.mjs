/*
 * What an agent new to a chat must not miss, taken from what ACVX already saved (no AI is asked):
 * the first request, the limits you set, your choices on question cards, the files changed, how the
 * last checks went and what is left. Only your own words are given as requests or limits; what an
 * agent said never is.
 */
import { isAbsolute, relative } from 'node:path';

import { cutText } from './token-saver.mjs';

const CHECK = /\b(test|tests|jest|vitest|mocha|pytest|unittest|phpunit|rspec|ctest|lint|eslint|ruff|mypy|tsc|typecheck|clippy|build|check|verify)\b/i;
const SHELL = /^(shell|bash|powershell|run_shell_command|run_command|execute_command|exec)$/i;
// what a sentence that sets a limit looks like; Vietnamese first, then English
const LIMIT = /(?<![\p{L}\p{N}])(không được|không (?:dùng|sửa|xo[áa]|thêm|đổi|động|chạm|commit|push|cài|tự|cần hỏi)|đừng|chớ|cấm|bắt buộc|phải|luôn luôn|luôn|chỉ (?:được|dùng|sửa|làm|cần|chạy|đọc)|giữ nguyên|tránh|tuyệt đối|ưu tiên|never|do not|don['’]t|must|mustn['’]t|only|always|without|avoid|keep|no new|required?|make sure|ensure)(?![\p{L}\p{N}])/iu;

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const short = (s, max) => { const t = oneLine(s); return t.length <= max ? t : `${cutText(t, max - 2)} …`; };
/** Your message without what you pasted: a log or a file full of "must not" sets no limit. */
const ownWords = (text) => String(text ?? '')
  .replace(/<pasted_content[^>]*>[\s\S]*?(<\/pasted_content[^>]*>|$)/g, ' ')
  .replace(/```[\s\S]*?(```|$)/g, ' ')
  .replace(/^\s*>.*$/gm, ' ');

/** The limits you set, oldest first; said again later counts where it was said last. */
export function limitsOf(entries, max = 12) {
  const found = new Map();
  for (const e of entries) {
    if (e.role !== 'user') continue;
    for (const part of ownWords(e.text).split(/(?<=[.!?;。！？])\s+|\n+/)) {
      const s = oneLine(part).replace(/^[-*•\d.)\s]+/, '');
      // a question asks for something, it does not set a limit
      if (s.length < 6 || /[?？]$/.test(s) || !LIMIT.test(s)) continue;
      const key = s.toLowerCase();
      found.delete(key);
      found.set(key, short(s, 240));
    }
  }
  return [...found.values()].slice(-max);
}

/** What you picked on question cards: "question → answer". */
function choicesOf(entries, max = 8) {
  const out = [];
  let asked = [];
  for (const e of entries) {
    if (e.role === 'assistant') {
      asked = (e.flow ?? []).filter((f) => f.k === 'ask').flatMap((f) => f.questions ?? []);
      for (const [, body] of String(e.text ?? '').matchAll(/```acm-ask\s*([\s\S]*?)```/g)) {
        try { const q = JSON.parse(body); asked.push(...(q.questions ?? (Array.isArray(q) ? q : [q]))); } catch { /* not a card */ }
      }
    } else if (e.role === 'user' && Array.isArray(e.answers)) {
      e.answers.forEach((a, i) => {
        const said = [...(a?.picks ?? []), ...(a?.other ? [a.other] : [])].join(', ');
        if (said) out.push(`${asked[i]?.question ? `${short(asked[i].question, 160)} → ` : ''}${short(said, 200)}`);
      });
    }
  }
  return out.slice(-max);
}

/** Files changed in the folder by these turns, the latest last. */
function filesOf(entries, checkpoints, cwd, max = 30) {
  const seen = new Set();
  const put = (path) => {
    if (!path) return;
    const rel = cwd && isAbsolute(path) ? relative(cwd, path) : path;
    const name = (rel.startsWith('..') || isAbsolute(rel) ? path : rel).replaceAll('\\', '/');
    seen.delete(name);
    seen.add(name);
  };
  for (const e of entries) for (const f of e.flow ?? []) for (const x of f.files ?? []) put(x.path);
  const from = Date.parse(entries[0]?.ts ?? '') || 0;
  // snapshots of the folder before and after each turn: true for every agent
  for (const cp of checkpoints ?? []) if (!cp.undone && !cp.concurrent && Date.parse(cp.at) >= from) for (const x of cp.list ?? []) if (!cp.reverted?.includes(x.path)) put(x.path);
  const all = [...seen];
  return { list: all.slice(-max).map((p) => short(p, 160)), more: Math.max(0, all.length - max) };
}

/** The last result of each check that was run (tests, build, lint). */
function checksOf(entries, max = 6) {
  const last = new Map();
  for (const e of entries) {
    for (const f of e.flow ?? []) {
      if (f.k !== 'tool' || !SHELL.test(f.name ?? '') || !CHECK.test(f.detail ?? '')) continue;
      if (f.status === 'refused' || !(Number.isFinite(f.ms) || Number.isInteger(f.exit) || f.status)) continue; // not run, or not known how it went
      const cmd = short(f.detail, 120);
      last.delete(cmd);
      last.set(cmd, f.status === 'stopped' ? 'bị dừng' : f.status === 'error' || f.exit ? `HỎNG${f.exit ? ` (mã ${f.exit})` : ''}` : 'chạy xong, không báo lỗi');
    }
  }
  return [...last].slice(-max).map(([cmd, how]) => `${cmd}: ${how}`);
}

/** What the last checklist still has open. */
function openOf(entries, max = 10) {
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const todos = (entries[i].flow ?? []).filter((f) => f.k === 'todos').at(-1)?.todos;
    if (todos) return todos.filter((t) => t.status !== 'completed').slice(0, max).map((t) => `${short(t.text, 200)}${t.status === 'in_progress' ? ' (đang làm)' : ''}`);
  }
  return [];
}

/**
 * The brief, at most `max` long. `omitted`: how many of the oldest entries the agent will not read
 * in full; without any, what you asked is all there and only the facts are added.
 */
export function handoffBrief(entries, { max, omitted = 0, checkpoints = [], cwd = null }) {
  const parts = [];
  const add = (title, lines) => { if (lines.length) parts.push([title, lines]); };
  if (omitted) {
    const unread = entries.slice(0, omitted);
    const asks = unread.filter((e) => e.role === 'user' && oneLine(e.text));
    if (asks.length) add('Yêu cầu gốc', [short(asks[0].text, Math.min(800, Math.floor(max / 4)))]);
    add('Ràng buộc người dùng đã đặt', limitsOf(unread));
    add('Người dùng đã chọn', choicesOf(entries));
    add('Các yêu cầu sau đó (trích)', asks.slice(1).slice(-4).map((e) => short(e.text, 150)));
  }
  const files = filesOf(entries, checkpoints, cwd);
  add('File đã đổi', files.more ? [...files.list, `và ${files.more} file khác`] : files.list);
  add('Kiểm tra gần nhất', checksOf(entries));
  add('Việc còn lại', openOf(entries));
  // the first parts matter most: what does not fit is left out from the end
  const head = 'Tóm tắt ACVX ghi lại (dữ kiện, không phải yêu cầu mới):';
  let text = '';
  for (const [title, lines] of parts) {
    let part = '';
    for (const line of lines) {
      const next = `${part || `\n**${title}**`}\n- ${line}`;
      if ((text || head).length + next.length > max) break;
      part = next;
    }
    if (part) text = (text || head) + part;
  }
  return text;
}
