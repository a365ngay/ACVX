/*
 * What really happened in a team run, best evidence first: the tests and builds the agents ran
 * (their exit codes, not what an agent says about them), then whether you undid the work, then the
 * reviewer's opinion. team-experience.mjs stores it with each run and judges lessons by it.
 */
const SHELL = /^(shell|bash|powershell|run_shell_command|run_command|execute_command|exec)$/i;
const START = String.raw`(?:^|&&|\n)\s*(?:[A-Z_]+=\S+\s+)*(?:npx\s+|pnpm\s+exec\s+|yarn\s+|bunx\s+|uv\s+run\s+|poetry\s+run\s+)?`;
const TESTS = new RegExp(START + String.raw`(?:(?:npm|pnpm|yarn|bun)\s+(?:--?\S+\s+)*(?:run\s+)?(?:t|test)(?![\w/.\\-])|(?:npm|pnpm|yarn|bun)\s+run\s+test[\w:-]*|node\s+(?:\S+\s+)*--test\b|jest\b|vitest\b|mocha\b|playwright\s+test\b|pytest\b|py(?:thon3?)?\s+-m\s+(?:pytest|unittest)\b|phpunit\b|rspec\b|ctest\b|(?:go|cargo|dotnet|flutter|dart|make|swift)\s+test\b|(?:\.[\\/])?(?:mvnw?|gradlew?)(?:\.\w+)?\s+(?:\S+\s+)*(?:test|verify|check)\b)`, 'i');
const BUILDS = new RegExp(START + String.raw`(?:(?:npm|pnpm|yarn|bun)\s+run\s+(?:build|lint|typecheck|check)[\w:-]*|(?:pnpm|yarn|bun)\s+(?:build|lint)\b|tsc\b|eslint\b|ruff\b|mypy\b|vite\s+build\b|next\s+build\b|(?:go|cargo|dotnet|flutter|swift)\s+(?:build|check|clippy|vet|analyze)\b|make(?:\s+(?:build|all|check))?\s*["']?$|(?:\.[\\/])?(?:mvnw?|gradlew?)(?:\.\w+)?\s+(?:\S+\s+)*(?:build|compile|package|assemble)\b)`, 'i');

const SHELL_C = /^\S*(?:sh|shell)(?:\.exe)?["']?\s+(?:-\w+\s+)*-(?:l?c|command)\s+(["'])([\s\S]*)\1$/i; // bash -lc '…'

/** 'tests' | 'build' | null for a command whose exit code tells how the check went. */
export function checkKind(command) {
  let s = String(command ?? '').trim();
  s = SHELL_C.exec(s)?.[2].trim() ?? s;
  // behind a pipe, ";" or "||" the exit code is another command's
  if (!s || /;|\|/.test(s) || /(^|[^>&])&\s*$/.test(s)) return null;
  return TESTS.test(s) ? 'tests' : BUILDS.test(s) ? 'build' : null;
}

/** Follows the steps of a run. `review`: the lane of the agent that checks everyone's work. */
export function checkWatcher({ review = 'review' } = {}) {
  const open = new Map();
  let last = new Map(); // "lane kind" -> { kind, ok }
  return {
    event(lane, ev) {
      if (lane === null) return; // not part of the work
      if (ev?.type === 'tool' && SHELL.test(ev.name ?? '')) {
        const kind = checkKind(ev.detail);
        if (kind) open.set(ev.id, kind);
      } else if (ev?.type === 'tool-end' && open.has(ev.id)) {
        const kind = open.get(ev.id);
        open.delete(ev.id);
        const ok = ev.status === 'ok' && !ev.exit ? true : ev.status === 'error' ? false : null; // refused, stopped: says nothing
        if (ok === null) return;
        // the reviewer runs it on everything together: what each agent saw before is out of date
        if (lane === review) last = new Map([...last].filter(([, c]) => c.kind !== kind));
        last.set(`${lane} ${kind}`, { kind, ok });
      }
    },
    /** What a lane saw belongs to another one now, or (null) no longer counts. */
    move(from, to) {
      for (const kind of ['tests', 'build']) {
        const c = last.get(`${from} ${kind}`);
        last.delete(`${from} ${kind}`);
        if (c && to) last.set(`${to} ${kind}`, c);
      }
    },
    /** How the checks stand now: { tests?: bool, build?: bool }. */
    state() {
      const out = {};
      for (const { kind, ok } of last.values()) out[kind] = (out[kind] ?? true) && ok;
      return out;
    },
  };
}

/** { ok, by } from the best evidence there is. A build that passes does not say the work is right. */
export function judge(checks, reviewOk) {
  if (typeof checks?.tests === 'boolean') return { ok: checks.tests && checks.build !== false, by: checks.tests && checks.build === false ? 'build' : 'tests' };
  if (checks?.build === false) return { ok: false, by: 'build' };
  return { ok: Boolean(reviewOk), by: 'review' };
}
