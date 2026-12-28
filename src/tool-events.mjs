/*
 * One contract for the steps of every agent, whatever its CLI calls them:
 *
 *   { type: 'tool', id, name, detail, sub?,       the step starts; `look`: its command only reads,
 *     look?, check?, mark? }                      `check`: it is a test or a build (from the whole command),
 *                                                 `mark`: tells the same command again (step-ledger.mjs)
 *   { type: 'tool-output', id, text }              it printed this (only what a page can follow)
 *   { type: 'tool-stop', id, stop }               it can be stopped on its own (task-stop.mjs)
 *   { type: 'tool-end', id, status, ms?, exit?,    the same step is over
 *     output?, cut?, cutAt?, files?,               what it printed and changed (tool-output.mjs)
 *     said?,                                       `said`: tests counted in what it printed, of a command whose exit
 *                                                  code tells nothing of them, as behind a pipe (claims.mjs);
 *     scope? }                                     `scope`: what those looked at, where the command tells
 *
 * status: ok, error, refused (not allowed to run), stopped (cut off), or unknown (the CLI never said).
 * Every step that started gets exactly one end, at the latest when the turn is over. Ids are made
 * here: the CLIs count from zero again in each process, and several run at once in a team.
 */
import { randomUUID } from 'node:crypto';

import { commandMark, isReadStep } from './step-ledger.mjs';
import { MAYBE_TESTS, checkScope, heardScope } from './team-evidence.mjs';
import { testCounts } from './test-counts.mjs';
import { commandShell, commandText, keepChanges, keepOutput, plainText } from './tool-output.mjs';

const KEEP_MAX = 128_000; // characters of output and changes kept for one turn
const LIVE_MAX = 256_000; // shown while steps run, for one turn
const LIVE_STEP_MAX = 16_000; // and for one step
const LIVE_EVERY_MS = 200;
const HELD = 16_000; // the beginning, and the end, of what a running step printed

export function toolTracker(onEvent) {
  const run = randomUUID().slice(0, 8);
  const open = new Map(); // the CLI's own id -> { id, at }
  const seen = new Set();
  let n = 0;
  let keepLeft = KEEP_MAX;
  let liveLeft = LIVE_MAX;

  /** `key`: the CLI's id for the step. The same one again is the same step. */
  function start(key, { name, detail = '', sub = false, command = null, shell = undefined }) {
    const k = key ?? Symbol(name);
    if (seen.has(k)) return;
    seen.add(k);
    const id = `${run}-${n += 1}`;
    // judged on the command as it was written: `detail` is one line, and cut short
    const check = command == null ? null : checkScope(command);
    const look = command != null && isReadStep(name, command, shell);
    open.set(k, { id, name, at: Date.now(), check, maybe: command != null && !check && !look && MAYBE_TESTS.test(command) ? { scope: heardScope(command) } : null });
    onEvent?.({ type: 'tool', id, name, detail, ...(sub ? { sub: true } : {}), ...(look ? { look: true } : {}), ...(command == null ? {} : { check, mark: commandMark(command) }) });
  }

  /** A running step printed something: passed on a few times a second, up to a limit. */
  function output(key, text) {
    const t = open.get(key);
    if (!t || !text) return;
    const p = (t.printed ??= { head: '', tail: '', missing: 0, live: 0, wait: '', timer: null });
    const room = HELD - p.head.length;
    p.head += text.slice(0, Math.max(0, room));
    p.tail += text.slice(Math.max(0, room));
    if (p.tail.length > 2 * HELD) { p.missing += p.tail.length - HELD; p.tail = p.tail.slice(-HELD); }
    const more = Math.min(LIVE_STEP_MAX - p.live, liveLeft);
    if (more <= 0) return;
    const part = text.slice(0, more);
    p.live += part.length;
    liveLeft -= part.length;
    p.wait += part;
    p.timer ??= setTimeout(() => {
      p.timer = null;
      const shown = plainText(p.wait);
      p.wait = '';
      if (shown) onEvent?.({ type: 'tool-output', id: t.id, text: shown });
    }, LIVE_EVERY_MS);
  }

  /** What is kept of it all, within the turn's limit. */
  function kept(t, text, changes) {
    const p = t.printed;
    const o = typeof text === 'string' && (text || !p) ? keepOutput(text) : !p ? {} : p.missing ? keepOutput(p.head, p.tail, p.missing) : keepOutput(p.head + p.tail);
    const files = keepChanges(changes);
    if (o.output) {
      if (o.output.length > keepLeft) { o.cut = (o.cut ?? 0) + o.output.length; o.cutAt = 0; o.output = ''; }
      keepLeft -= o.output.length;
    }
    for (const f of files) {
      if (f.diff === undefined) continue;
      if (f.diff.length > keepLeft) { delete f.diff; f.cut = true; } else keepLeft -= f.diff.length;
    }
    return { ...o, ...(files.length ? { files } : {}) };
  }

  function close(k, { status = 'ok', ms, exit, text, changes, said }) {
    const t = open.get(k);
    open.delete(k);
    clearTimeout(t.printed?.timer);
    // how many tests ran, where the CLI tells what was printed
    const read = () => testCounts(said ?? text ?? (t.printed ? t.printed.head + t.printed.tail : ''));
    const counts = t.check?.kind === 'tests' ? read() : null;
    const heard = t.maybe && status !== 'refused' ? read() : null;
    const took = Number.isFinite(ms) ? ms : ms === null ? null : Date.now() - t.at;
    onEvent?.({ type: 'tool-end', id: t.id, status, ...(took == null ? {} : { ms: Math.max(0, Math.round(took)) }), ...(Number.isInteger(exit) ? { exit } : {}), ...(counts ? { counts } : {}), ...(heard ? { said: heard, ...(t.maybe.scope ? { scope: t.maybe.scope } : {}) } : {}), ...kept(t, text, changes) });
  }

  return {
    start,
    has: (key) => seen.has(key),
    /** This running step can be stopped on its own: `stop` is its id in task-stop.mjs. */
    stoppable(key, stop) { if (open.has(key)) onEvent?.({ type: 'tool-stop', id: open.get(key).id, stop }); },
    output,
    /**
     * The step is over. `ms`: how long it took when the CLI says so, else it is measured here.
     * `step`: what to show when the CLI reports it only now (name, detail); its time is not known.
     * `text`: all it printed, when the CLI says so at the end. `changes`: files it changed.
     * `said`: what it printed, only to be read here, not kept.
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
  const command = /^command_?execution$/i.test(item.type) ? commandText(item.command) : null;
  const step = command !== null ? { name: 'shell', detail: command.replace(/\s+/g, ' ').trim().slice(0, 200), command, shell: commandShell(item.command) ?? undefined }
    : /^mcp_?tool_?call$/i.test(item.type) ? { name: `${item.server}.${item.tool}`, detail: item.server === 'acvx_code' ? String(item.arguments?.description ?? '').slice(0, 200) : '' }
      : /^file_?change$/i.test(item.type) ? { name: 'edit', detail: (item.changes ?? []).map((c) => c.path).join(', ').slice(0, 300) } : null;
  if (!step) return;
  if (!over) { tools.start(item.id, step); return; }
  const exit = item.exitCode ?? item.exit_code ?? undefined;
  const how = { status: exit ? 'error' : item.status ? CODEX_STATUS[item.status] ?? 'unknown' : 'ok', exit, ms: item.durationMs ?? item.duration_ms ?? undefined,
    text: item.aggregatedOutput ?? item.aggregated_output, changes: step.name === 'edit' ? item.changes : null };
  if (item.id == null && tools.endNamed(step.name, how)) return;
  tools.end(item.id, { ...how, step });
}
