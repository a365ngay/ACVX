/* When a saved checklist needs a note. No page code here: the server uses it for the phone too. */

const listOf = (e) => (Array.isArray(e?.flow) ? e.flow.findLast((f) => f?.k === 'todos')?.todos : null);

/** Steps left open. Only the agent moves a checklist, so after the turn this may not match the work. */
export const openSteps = (todos) => Array.isArray(todos) && todos.some((t) => t?.status !== 'completed');

/**
 * Whether the reply at `at` holds the last checklist of a turn that finished with steps still open.
 * A message added mid-turn splits a turn into parts: a later part's list replaces this one, and a
 * turn that was stopped, failed or cut off says so itself.
 */
export function leftOpen(entries, at) {
  if (!openSteps(listOf(entries[at]))) return false;
  let end = entries[at];
  for (let i = at + 1; entries[i]?.role === 'user' && entries[i].injected && entries[i + 1]?.role === 'assistant'; i += 2) {
    end = entries[i + 1];
    if (listOf(end)) return false;
  }
  return !end.cut;
}
