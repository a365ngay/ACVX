/*
 * What an agent new to a chat must not miss, taken from what ACVX already saved (no AI is asked):
 * the first request, the limits you set, your choices on question cards, the files changed, how the
 * last checks went and what is left. Only your own words are given as requests or limits; what an
 * agent said never is.
 */
import { isAbsolute, relative } from 'node:path';

import { cutMiddle, cutText } from './token-saver.mjs';

const CHECK = /\b(test|tests|jest|vitest|mocha|pytest|unittest|phpunit|rspec|ctest|lint|eslint|ruff|mypy|tsc|typecheck|clippy|build|check|verify)\b/i;
const SHELL = /^(shell|bash|powershell|run_shell_command|run_command|execute_command|exec)$/i;
// what a sentence that sets a limit looks like; Vietnamese first, then English
const LIMIT = /(?<![\p{L}\p{N}])(không được|không (?:dùng|sửa|xo[áa]|thêm|đổi|động|chạm|commit|push|cài|tự|cần hỏi)|đừng|chớ|cấm|bắt buộc|phải|luôn luôn|luôn|chỉ (?:được|dùng|sửa|làm|cần|chạy|đọc)|giữ nguyên|tránh|tuyệt đối|ưu tiên|never|do not|don['’]t|must|mustn['’]t|only|always|without|avoid|keep|no new|required?|make sure|ensure)(?![\p{L}\p{N}])/iu;

// what a sentence that takes a limit back, or decides anew, looks like
const CHANGE = /(?<![\p{L}\p{N}])(được phép|(?:bây )?giờ (?:được|có thể|thì|dùng)|từ giờ|đổi (?:ý|sang|thành)|chuyển sang|không cần [^.!?]{1,60} nữa|bỏ (?:yêu cầu|giới hạn|ràng buộc|quy tắc|điều)|thay vì|instead|from now on|no longer|you (?:can|may) now|now you (?:can|may)|switch to|changed my mind|allowed to)(?![\p{L}\p{N}])/iu;
// a line a program printed, pasted without a fence: what it says is not asked by you
const PRINTED = /^\s*(?:\[?\d{4}-\d\d-\d\d[T ]|\[?\d\d:\d\d:\d\d|\[?(?:error|warn(?:ing)?|info|debug|trace|fatal|notice)\b\]?\s*[:\]|-]|[\w.]*(?:Error|Exception|Warning)\b(?:\s*\[[^\]]*\])?:|npm (?:ERR!|WARN|error|warn)|at\s+\S+.*[(:]\S*:\d+|Traceback |File "|Caused by:|[+\-]{3} |@@ |[$>#]\s+\S|PS [A-Z]:|\S+\.\w{1,5}[:(]\d+)/i;
const QUOTED = /"[^"\n]*"|“[^”\n]*”|«[^»\n]*»|`[^`\n]*`/g;

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const short = (s, max) => { const t = oneLine(s); return t.length <= max ? t : `${cutText(t, max - 2)} …`; };
/** Your message without what you pasted: a log or a file full of "must not" sets no limit. */
export const ownWords = (text) => String(text ?? '')
  .replace(/<pasted_content[^>]*>[\s\S]*?(<\/pasted_content[^>]*>|$)/g, ' ')
  .replace(/```[\s\S]*?(```|$)/g, ' ')
  .replace(/^\s*>.*$/gm, ' ')
  .split('\n').filter((line) => !PRINTED.test(line)).join('\n');

/** The limits you set, oldest first; said again later counts where it was said last. */
export function limitsOf(entries) {
  const found = new Map();
  for (const e of entries) {
    if (e.role !== 'user') continue;
    for (const part of ownWords(e.text).split(/(?<=[.!?;。！？])\s+|\n+/)) {
      const s = oneLine(part).replace(/^[-*•\d.)\s]+/, '');
      // a question asks for something, it does not set a limit
      const said = s.replace(QUOTED, ' '); // what you quote is what something else says
      if (s.length < 6 || /[?？]$/.test(s) || !(LIMIT.test(said) || CHANGE.test(said))) continue;
      const key = s.toLowerCase();
      found.delete(key);
      found.set(key, cutMiddle(s, 600, ' … '));
    }
  }
  return [...found.values()];
}

export const allLimits = (entries, keep) => [
  ...(keep?.text ? keep.text.split('\n').map(oneLine).filter(Boolean) : []),
  ...limitsOf(keep ? entries.filter((e) => !(Date.parse(e.ts ?? '') <= keep.at)) : entries),
];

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
 * The brief, at most `max` long, and `missing`: the limits it has no room for (you are told).
 * `omitted`: how many of the oldest entries the agent will not read in full; without any, what you
 * asked is all there and only the facts are added. `keep` ({ text, at }): your own list of limits,
 * in place of the ones found in what you wrote before it.
 */
export function handoffBrief(entries, { max, omitted = 0, checkpoints = [], cwd = null, keep = null }) {
  const parts = [];
  const add = (title, lines) => { if (lines.length) parts.push([title, lines]); };
  const unread = entries.slice(0, omitted);
  const limits = allLimits(unread, keep);
  let missing = [];
  if (omitted || limits.length) {
    const asks = unread.filter((e) => e.role === 'user' && oneLine(e.text));
    if (asks.length) add('Yêu cầu gốc', [cutMiddle(oneLine(asks[0].text), Math.min(800, Math.floor(max / 4)), ' … ')]);
    // the latest ones matter most when there is no room for all; told in the order you said them
    const room = max - 250 - parts.reduce((n, [title, lines]) => n + title.length + lines[0].length + 10, 0);
    let used = 0;
    let from = limits.length;
    while (from > 0 && used + limits[from - 1].length + 3 <= room) used += limits[from -= 1].length + 3;
    missing = limits.slice(0, from);
    if (limits.length) add('Ràng buộc người dùng đã đặt (trái nhau thì theo câu sau)', [...(from ? [`(thiếu ${from} ràng buộc cũ hơn vì hết chỗ: đọc toàn văn lịch sử trước khi sửa)`] : []), ...limits.slice(from)]);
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
  return { text, missing };
}

/**
 * What is given along when you hand a chat to another agent while something is under way, for you to read and change first
 * (the history goes along anyway, see above). Everything here is from what ACVX saved; what is not known is said to be so.
 * `now`: what the turn that is stopped was asked. `open`: steps nobody knows the end of. `accept`: [{ text, state }].
 * `tasks`: of a team (team-run.mjs). `from`: who had it.
 */
export function takeoverBrief(entries, { checkpoints = [], cwd = null, now = null, open = [], accept = [], tasks = [], from = null } = {}) {
  const asked = entries.filter((e) => e.role === 'user' && !e.injected && e.text);
  const goal = asked[0] ? short(ownWords(asked[0].text) || asked[0].text, 700) : '';
  const last = now ?? asked.at(-1)?.text ?? '';
  const files = filesOf(entries, checkpoints, cwd);
  const cp = checkpoints.at(-1);
  const line = (x) => `- ${x}`;
  const part = (title, lines) => (lines.length ? `${title}\n${lines.join('\n')}` : '');
  const done = [...tasks.filter((t) => t.state === 'done').map((t) => `Task ${t.id} · ${t.title}`), ...accept.filter((a) => a.state === 'passed').map((a) => `${a.text} (đã kiểm tra)`)];
  const left = [...tasks.filter((t) => t.state !== 'done').map((t) => `Task ${t.id} · ${t.title}: ${{ failed: 'lỗi', blocked: 'bị chặn', uncertain: 'dở dang, chưa rõ tới đâu' }[t.state] ?? 'chưa làm'}`), ...accept.filter((a) => a.state !== 'passed').map((a) => `${a.text}: ${{ failed: 'kiểm tra thất bại', stale: 'tệp đã đổi sau khi kiểm tra' }[a.state] ?? 'chưa kiểm chứng'}`), ...openOf(entries)];
  return [
    `Bạn tiếp quản công việc của chat này${from ? ` từ ${from}` : ''}. Agent cũ đã dừng hẳn.`,
    part('Mục tiêu:', goal ? [goal] : []),
    last && short(last, 1500) !== goal ? part('Yêu cầu đang làm dở:', [short(last, 1500)]) : '',
    part('Đã xong, có bằng chứng:', done.map(line)),
    part('Còn lại:', left.map(line)),
    part('Tệp đã đổi:', files.list.length ? [line(files.list.join(', ') + (files.more ? ` và ${files.more} tệp khác` : '')), ...(cp && !cp.undone ? [line(`lần gần nhất: ${cp.files} tệp, +${cp.add ?? 0} −${cp.del ?? 0}`)] : [])] : []),
    part('Lệnh kiểm tra đã chạy, kết quả cuối:', checksOf(entries).map(line)),
    part('Đã quyết định:', choicesOf(entries).map(line)),
    part('CHƯA RÕ đã chạy xong hay chưa, không tự chạy lại; xem trạng thái thật trước:', open.map(line)),
    'Việc tiếp theo: xem phần đã có trong thư mục, rồi làm tiếp phần còn lại. Đừng làm lại phần đã xong.',
  ].filter(Boolean).join('\n\n');
}
