/*
 * Stop one command or subagent of a running turn while the turn goes on, as in the Claude app. The
 * runner of an agent whose CLI can do this offers each such task here and tells the page the id it got
 * (tool-events.mjs); the page sends that id back. Nothing is offered for the other CLIs.
 */
import { randomUUID } from 'node:crypto';

const offered = new Map(); // id -> stops the task; resolves to whether it did

/** One per turn. */
export function stopDesk() {
  const ids = new Map(); // the CLI's own name for the task -> id
  return {
    /** The same task again keeps its id. */
    offer(key, stop) {
      if (!ids.has(key)) ids.set(key, randomUUID());
      offered.set(ids.get(key), stop);
      return ids.get(key);
    },
    end() { for (const id of ids.values()) offered.delete(id); },
  };
}

export async function stopTask(id) {
  try { return Boolean(await offered.get(id)?.()); } catch { return false; } // over already, or the CLI refused
}
