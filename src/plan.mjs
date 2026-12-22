/*
 * Step list for agents that report none of their own in headless mode. Claude is given a tool for it
 * (plan-tool.mjs). Antigravity and ZCode write a fenced acm-plan block, and write it again as steps start
 * and finish:
 *
 *   ```acm-plan
 *   Trích khung hình, phân tích nghiệp vụ rồi viết SRS     <- optional title (a line with no box)
 *   [x] Kiểm tra video
 *   [>] Chuyển giọng nói thành văn bản
 *   [ ] Viết SRS
 *   ```
 *
 * acm shows the latest block as the same checklist as Codex's plan, and hides it from the reply.
 */

import { PLAN_CALL } from './plan-tool.mjs';

/** Providers whose CLI reports its own task list (Codex plan, Gemini write_todos). */
export const NATIVE_TODOS = new Set(['codex', 'gemini']);

// Longer than the other notes on purpose: in 14 real runs of the same tasks the list came in 3 of 7 turns
// with these words, and in none of 7 with a short English form. Measure before making it shorter.
export const PLAN_NOTE = '[acm] Danh sách bước: với việc từ 3 bước trở lên, ngay đầu lượt gửi một khối ```acm-plan, dòng đầu là một câu tóm tắt việc sẽ làm, mỗi dòng sau là một bước dạng `[ ] bước` (ngắn, dưới 12 từ); mỗi khi bắt đầu hoặc xong một bước thì gửi lại cả khối, đánh `[>]` bước đang làm và `[x]` bước đã xong. Trước khi viết câu trả lời cuối, luôn gửi lại khối lần chót theo đúng thực tế: chỉ đánh `[x]` bước đã xong thật, bước chưa làm để `[ ]`; không gửi lại thì checklist đứng yên ở trạng thái cũ. ACVX hiện khối này thành checklist và ẩn nó khỏi câu trả lời; đừng nhắc lại các bước bằng chữ.';
export const PLAN_NOTE_COMPACT = '[acm] For 3+ step work, post a fenced acm-plan block at the start (first line: one-sentence summary; then `[ ] step` per line) and repost it whole as steps change (`[>]` doing, `[x]` done). Always repost it one last time right before your final answer, marking `[x]` only what is really done: the checklist does not update by itself. ACVX shows it as a checklist.';

/** For Claude, with every message that is more than a quick question; the tool says the rest (plan-tool.mjs). */
export const PLAN_TOOL_NOTE = `[acm] For 3+ step work, keep the user's checklist with the tool ${PLAN_CALL} (it replaces the acm-plan block): title and all steps together with your first tool call, then {"advance": true} in the same message as the call that begins the next step, and once more before your final answer.`;

// Claude is told while it works when its list has not moved for a while.
export const PLAN_REMINDER = `[acm] The checklist the user is watching has not moved for a while. If a step has finished or started since, call ${PLAN_CALL} now, together with your next tool call: {"advance": true}, or all steps with their status when more has changed. Mark only steps really done. If nothing changed, just go on. Do not mention this note.`;
const REMIND_EVERY = 5; // tool steps without a new list

/** The list of one Claude turn: what a call of its tool makes of it, and after which steps to remind it. */
export function planWatch() {
  let list = null; // { title, todos }
  let since = 0;
  return {
    /** An acm-plan block in the reply: a session told of it before may still write one. */
    text(s) {
      const { plan } = splitPlan(s);
      if (plan) { list = plan; since = 0; }
    },
    /** The agent called its tool: { plan, said }, or { error } for what cannot be done. */
    call(input) {
      const next = nextPlan(list, input);
      if (next.plan) { list = next.plan; since = 0; }
      return next;
    },
    /** One tool step ended: the note to give the agent, or null. */
    step() {
      if (!list?.todos.some((t) => t.status !== 'completed')) return null;
      since += 1;
      // a list with no step marked as being done shows nothing at all: said at once, then at the usual pace
      const unmarked = since === 1 && !list.todos.some((t) => t.status === 'in_progress');
      return unmarked || since % REMIND_EVERY === 0 ? PLAN_REMINDER : null;
    },
  };
}

const STATES = new Set(['pending', 'in_progress', 'completed']);
const wordsOf = (x) => (typeof x === 'string' ? x.trim().slice(0, 300) : ''); // what an agent sends can be anything

/** What a call with { title, steps } or { advance } makes of the list. */
function nextPlan(list, { title, steps, advance }) {
  let todos;
  if (Array.isArray(steps) && steps.length) {
    todos = steps.map((s) => ({ text: wordsOf(typeof s === 'string' ? s : s?.text), status: STATES.has(s?.status) ? s.status : 'pending' })).filter((t) => t.text).slice(0, 50);
    if (!todos.length) return { error: 'Every step needs its "text".' };
  } else if (!list) {
    return { error: 'There is no list in this turn yet: send all its "steps" first.' };
  } else if (advance) {
    const on = list.todos.findIndex((t) => t.status === 'in_progress');
    todos = list.todos.map((t, i) => (i === on ? { ...t, status: 'completed' } : t));
  } else {
    return { error: 'Send "steps" (all of them) or "advance": true.' };
  }
  // the work goes on with the first one open, whether the agent said so or not
  const next = todos.some((t) => t.status === 'in_progress') ? -1 : todos.findIndex((t) => t.status === 'pending');
  if (next >= 0) todos[next] = { ...todos[next], status: 'in_progress' };
  const now = todos.find((t) => t.status === 'in_progress');
  return {
    plan: { title: wordsOf(title) || (list?.title ?? null), todos },
    said: `${todos.filter((t) => t.status === 'completed').length}/${todos.length} done${now ? `, now: ${now.text}` : ''}`,
  };
}

const BLOCK = /```acm-plan[^\n]*\n([\s\S]*?)```/g;
const STEP = /^\s*(?:[-*+]|\d+[.)])?\s*\[([ xX>~\-/])\]\s+(.+?)\s*$/;

function parseBody(body) {
  let title = null;
  const todos = [];
  for (const line of String(body).split('\n')) {
    const m = line.match(STEP);
    if (m) {
      const box = m[1].toLowerCase();
      todos.push({ text: m[2].slice(0, 300), status: box === 'x' ? 'completed' : box === ' ' ? 'pending' : 'in_progress' });
    } else if (!todos.length && !title && line.trim()) {
      title = line.trim().replace(/^#+\s*/, '').replace(/^\*\*(.*)\*\*$/, '$1').slice(0, 300);
    }
  }
  return todos.length ? { title, todos: todos.slice(0, 50) } : null;
}

/** Text without its acm-plan blocks, and the last block's checklist (null when there is none). */
export function splitPlan(text) {
  const s = String(text ?? '');
  if (!s.includes('```acm-plan')) return { text: s, plan: null };
  let plan = null;
  const rest = s.replace(BLOCK, (_, body) => {
    plan = parseBody(body) ?? plan;
    return '';
  }).replace(/\n{3,}/g, '\n\n').trim();
  return { text: rest, plan };
}
