/*
 * One contract for the steps of every agent, whatever its CLI calls them:
 *
 *   { type: 'tool', id, name, detail, sub? }       the step starts
 *   { type: 'tool-end', id, status, ms?, exit? }   the same step is over
 *
 * status: ok, error, refused (not allowed to run), stopped (cut off), or unknown (the CLI never said).
 * Every step that started gets exactly one end, at the latest when the turn is over. Ids are made
 * here: the CLIs count from zero again in each process, and several run at once in a team.
 */
import { randomUUID } from 'node:crypto';

export function toolTracker(onEvent) {
  const run = randomUUID().slice(0, 8);
  const open = new Map(); // the CLI's own id -> { id, at }
  const seen = new Set();
  let n = 0;

  /** `key`: the CLI's id for the step. The same one again is the same step. */
  function start(key, { name, detail = '', sub = false }) {
    const k = key ?? Symbol(name);
    if (seen.has(k)) return;
    seen.add(k);
    const id = `${run}-${n += 1}`;
    open.set(k, { id, name, at: Date.now() });
    onEvent?.({ type: 'tool', id, name, detail, ...(sub ? { sub: true } : {}) });
  }

  function close(k, { status = 'ok', ms, exit }) {
    const t = open.get(k);
    open.delete(k);
    const took = Number.isFinite(ms) ? ms : ms === null ? null : Date.now() - t.at;
    onEvent?.({ type: 'tool-end', id: t.id, status, ...(took == null ? {} : { ms: Math.max(0, Math.round(took)) }), ...(Number.isInteger(exit) ? { exit } : {}) });
  }

  return {
    start,
    has: (key) => seen.has(key),
    /**
     * The step is over. `ms`: how long it took when the CLI says so, else it is measured here.
     * `step`: what to show when the CLI reports it only now (name, detail); its time is not known.
     */
    end(key, { step = null, ...how } = {}) {
      if (!open.has(key)) {
        if (!step || seen.has(key)) return; // not a step that is shown, or over already
        start(key, step);
        how.ms ??= null;
      }
      close(key, how);
    },
    /** For a CLI that gives its steps no id: the newest one with this name. */
    endNamed(name, how = {}) {
      const k = [...open.keys()].findLast((x) => open.get(x).name === name);
      if (k !== undefined) close(k, how);
      return k !== undefined;
    },
    /** Nothing runs any more. */
    finish(status = 'unknown') {
      for (const k of [...open.keys()]) close(k, { status });
    },
  };
}

const CODEX_STATUS = { completed: 'ok', failed: 'error', declined: 'refused' };

/** A step of Codex, from its app server (camelCase) or `codex exec --json` (snake_case). */
export function codexStep(tools, item, over) {
  const step = /^command_?execution$/i.test(item.type) ? { name: 'shell', detail: String(item.command ?? '').replace(/\s+/g, ' ').trim().slice(0, 100) }
    : /^mcp_?tool_?call$/i.test(item.type) ? { name: `${item.server}.${item.tool}`, detail: '' }
      : /^file_?change$/i.test(item.type) ? { name: 'edit', detail: (item.changes ?? []).map((c) => c.path).join(', ').slice(0, 300) } : null;
  if (!step) return;
  if (!over) { tools.start(item.id, step); return; }
  const exit = item.exitCode ?? item.exit_code ?? undefined;
  const how = { status: exit ? 'error' : item.status ? CODEX_STATUS[item.status] ?? 'unknown' : 'ok', exit, ms: item.durationMs ?? item.duration_ms ?? undefined };
  if (item.id == null && tools.endNamed(step.name, how)) return;
  tools.end(item.id, { ...how, step });
}
