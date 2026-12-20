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

// Longer than the other notes on purpose: in 14 real runs of the same tasks the list came in 3 of 7 turns
// with these words, and in none of 7 with a short English form. Measure before making it shorter.
export const PLAN_NOTE = '[acm] Danh sách bước: với việc từ 3 bước trở lên, ngay đầu lượt gửi một khối ```acm-plan, dòng đầu là một câu tóm tắt việc sẽ làm, mỗi dòng sau là một bước dạng `[ ] bước` (ngắn, dưới 12 từ); mỗi khi bắt đầu hoặc xong một bước thì gửi lại cả khối, đánh `[>]` bước đang làm và `[x]` bước đã xong. Trước khi viết câu trả lời cuối, luôn gửi lại khối lần chót theo đúng thực tế: chỉ đánh `[x]` bước đã xong thật, bước chưa làm để `[ ]`; không gửi lại thì checklist đứng yên ở trạng thái cũ. ACVX hiện khối này thành checklist và ẩn nó khỏi câu trả lời; đừng nhắc lại các bước bằng chữ.';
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
