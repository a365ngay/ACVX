/*
 * Step list for agents that have no task-list tool in headless mode (Claude -p, Antigravity, ZCode).
 * The agent writes a fenced acm-plan block and writes it again as steps start and finish:
 *
 *   ```acm-plan
 *   Trích khung hình, phân tích nghiệp vụ rồi viết SRS     <- optional title (a line with no box)
 *   [x] Kiểm tra video
 *   [>] Chuyển giọng nói thành văn bản
 *   [ ] Viết SRS
 *   ```
 *
 * acm shows the latest block as the same checklist as Claude TodoWrite / Codex plan, and hides it
 * from the reply.
 */

/** Providers whose CLI reports its own task list (Codex plan, Gemini write_todos). */
export const NATIVE_TODOS = new Set(['codex', 'gemini']);

export const PLAN_NOTE = '[acm] Step list: for work of 3 or more steps, begin the turn with a fenced acm-plan block: one line that sums up the work, then one `[ ] step` per line (under 12 words, in the language of the user). Send the whole block again each time a step starts (`[>]`) or is done (`[x]`), and always one last time right before your final answer, with `[x]` only on what is really done: it does not update by itself. ACVX shows it as a checklist, so do not repeat the steps in words.';
export const PLAN_NOTE_COMPACT = '[acm] For 3+ step work, post a fenced acm-plan block at the start (first line: one-sentence summary; then `[ ] step` per line) and repost it whole as steps change (`[>]` doing, `[x]` done). Always repost it one last time right before your final answer, marking `[x]` only what is really done: the checklist does not update by itself. ACVX shows it as a checklist.';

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
