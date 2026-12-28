/*
 * What really happened in a team run, best evidence first: the tests and builds the agents ran
 * (their exit codes, not what an agent says about them), then whether you undid the work, then the
 * reviewer's opinion. team-experience.mjs stores it with each run and judges lessons by it.
 */
import { judgeRun } from './web/public/verdict.js';

const SHELL = /^(shell|bash|powershell|run_shell_command|run_command|execute_command|exec)$/i;
const START = String.raw`(?:^|&&|\n)\s*(?:[A-Z_]+=\S+\s+)*(?:npx\s+|pnpm\s+exec\s+|yarn\s+|bunx\s+|uv\s+run\s+|poetry\s+run\s+)?`;
const TESTS = new RegExp(START + String.raw`(?:(?:npm|pnpm|yarn|bun)\s+(?:--?\S+\s+)*(?:run\s+)?(?:t|test)(?![\w/.\\-])|(?:npm|pnpm|yarn|bun)\s+run\s+test[\w:-]*|node\s+(?:\S+\s+)*--test\b|jest\b|vitest\b|mocha\b|playwright\s+test\b|pytest\b|py(?:thon3?)?\s+-m\s+(?:pytest|unittest)\b|phpunit\b|rspec\b|ctest\b|(?:go|cargo|dotnet|flutter|dart|make|swift)\s+test\b|(?:\.[\\/])?(?:mvnw?|gradlew?)(?:\.\w+)?\s+(?:\S+\s+)*(?:test|verify|check)\b)`, 'i');
const BUILDS = new RegExp(START + String.raw`(?:(?:npm|pnpm|yarn|bun)\s+run\s+(?:build|lint|typecheck|check)[\w:-]*|(?:pnpm|yarn|bun)\s+(?:build|lint)\b|tsc\b|eslint\b|ruff\b|mypy\b|vite\s+build\b|next\s+build\b|(?:go|cargo|dotnet|flutter|swift)\s+(?:build|check|clippy|vet|analyze)\b|make(?:\s+(?:build|all|check))?\s*["']?$|(?:\.[\\/])?(?:mvnw?|gradlew?)(?:\.\w+)?\s+(?:\S+\s+)*(?:build|compile|package|assemble)\b)`, 'i');

const SHELL_C = /^\S*(?:sh|shell)(?:\.exe)?["']?\s+(?:-\w+\s+)*-(?:l?c|command)\s+(["'])([\s\S]*)\1$/i; // bash -lc '…'

/** Long runs of spaces would make the patterns slow. */
const oneSpace = (command) => String(command ?? '').trim().replace(/[^\S\n]{2,}/g, ' ');

/** 'tests' | 'build' | null for a command whose exit code tells how the check went. */
export function checkKind(command) {
  let s = oneSpace(command);
  s = (SHELL_C.exec(s)?.[2].trim() ?? s).replace(/\\\r?\n/g, ' ');
  if (/<</.test(s)) return null;
  // of several lines, the exit code is the last one's
  s = s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).at(-1) ?? '';
  if ((s.match(/"/g)?.length ?? 0) % 2 || (s.match(/'/g)?.length ?? 0) % 2) return null; // the end of a longer text
  // behind a pipe, ";" or "||" the exit code is another command's
  // cut short: what is missing may be just that
  if (!s || /…$/.test(s) || /;|\|/.test(s) || /(?<![&>])&(?![&>])/.test(s)) return null; // "a & b": both run, and the exit code says nothing of a
  return TESTS.test(s) ? 'tests' : BUILDS.test(s) ? 'build' : null;
}

/**
 * What a check looked at: { kind, dir, family, wide }. `wide`: all of it, as the project has it set
 * up, not files or names picked on the command line. Only a wide one can answer for a narrow one.
 */
export function checkScope(command) {
  const kind = checkKind(command);
  if (!kind) return null;
  let s = oneSpace(command);
  s = (SHELL_C.exec(s)?.[2] ?? s).replace(/\s*\d?>&?\s*\S+/g, '').trim();
  const steps = s.split(/&&|\n/).map((x) => x.trim()).filter(Boolean);
  const dir = steps.map((x) => /^cd\s+(.+)$/.exec(x)?.[1]).filter(Boolean).join('/').replace(/["']/g, '');
  const step = (steps.findLast((x) => checkKind(x) === kind) ?? s).replace(/^(?:[A-Z_]+=\S+\s+)+/, '');
  const script = /^(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(t|test|build|lint|typecheck|check)(?![\w:.-])(.*)$/i.exec(step);
  if (script) {
    const name = script[1] === 't' ? 'test' : script[1].toLowerCase();
    return { kind, dir, family: kind === 'tests' ? 'js' : name === 'typecheck' ? 'tsc' : name === 'lint' ? 'eslint' : name, wide: !script[2].split(/\s+/).some((x) => x && x !== '--' && !/^--(?:silent|coverage|ci|if-present|verbose)$/.test(x)), text: step };
  }
  const tool = step.replace(/^(?:npx|pnpm\s+exec|yarn|bunx|uv\s+run|poetry\s+run)\s+/i, '').replace(/^py(?:thon3?)?\s+-m\s+/i, '');
  const [name = '', ...rest] = tool.split(/\s+/);
  const own = /^(?:npm|pnpm|yarn|bun)$/i.test(name); // a script of its own: test:unit is not all tests
  const family = kind === 'tests' && /^(?:npm|pnpm|yarn|bun|node|jest|vitest|mocha)$/i.test(name) ? 'js' : name.toLowerCase();
  const verb = /^(?:go|cargo|dotnet|flutter|dart|make|swift|vite|next|(?:\.[\\/])?(?:mvnw?|gradlew?)(?:\.\w+)?)$/i.test(name) ? rest.shift() ?? '' : '';
  const wide = !own && !rest.some((x) => x !== './...' && x !== '.' && !/^(?:--test|--noEmit|--workspace|--all|-q|-v|--verbose|--coverage|--ci|run)$/.test(x));
  return { kind, dir, family: verb ? `${family} ${verb}` : family, wide, text: step };
}

/** The commands of a line, split where the shell does, outside quotes: { text, at }. */
export function commandParts(line) {
  const out = [];
  let quote = '';
  let from = 0;
  const cut = (to, next) => { if (line.slice(from, to).trim()) out.push({ text: line.slice(from, to).trim(), at: from }); from = next; };
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'") quote = c;
    else if (c === ';' || c === '\n') cut(i, i + 1);
    else if (c === '|' || (c === '&' && line[i - 1] !== '>' && line[i + 1] !== '>')) { const two = line[i + 1] === c || (c === '|' && line[i + 1] === '&'); cut(i, i + (two ? 2 : 1)); if (two) i += 1; }
  }
  cut(line.length, line.length);
  return out;
}

/** checkScope of the tests somewhere in a longer command, as before a pipe. The widest of them; null when none is known. */
export function heardScope(command) {
  let s = oneSpace(command);
  s = withoutHeredocs(SHELL_C.exec(s)?.[2].trim() ?? s).replace(/\\\r?\n/g, ' ');
  const parts = commandParts(s).map((p) => bareCommand(p.text));
  const dir = parts.map((x) => /^cd\s+(.+)$/.exec(x)?.[1]).filter(Boolean).join('/').replace(/["']/g, '');
  const all = parts.map((p) => checkScope(p)).filter((x) => x?.kind === 'tests');
  const best = all.find((x) => x.wide) ?? all[0];
  if (best) return { ...best, dir };
  // a script of the project's own: "./run-tests.sh", "node tools/test-run.mjs a.test.mjs"
  for (const p of parts) {
    const words = p.replace(/\s\d?(?:>>?&?|<)\s?\S+/g, '').split(/\s+/);
    const at = ownRunner(words);
    if (at < 0) continue;
    const rest = words.slice(at + 1);
    return { kind: 'tests', dir, family: words.slice(0, at + 1).join(' '), // "run-tests.sh unit", "npm run test:unit": not all of them, as far as can be told
      wide: !/(?:tests?|specs?):\w/i.test(words[at]) && rest.every((w) => WHOLE_FLAG.test(w)), text: [...words.slice(0, at + 1), ...rest].join(' ') };
  }
  return null;
}

/** "(npx vitest run", ".venv/Scripts/python.exe -m pytest", "$PY -m pytest": the command as it is known. */
function bareCommand(text) {
  let s = text;
  for (let m; (m = /^(?:[({]\s*|(?:do|then|else|sudo|env|time|nohup|exec)\s+|timeout\s+\S+\s+|[A-Za-z_]\w*=\S*\s+)/.exec(s));) s = s.slice(m[0].length);
  const first = /^\S+/.exec(s)?.[0] ?? '';
  const name = first.replace(/["']/g, '').replace(/^.*[\\/](?=(?:py(?:thon)?[\d.]*|pytest|node|npx|npm|php|dotnet|flutter|go|cargo)(?:\.exe)?$)/i, '').replace(/\.exe$/i, '');
  s = (/^\$\{?\w+\}?$/.test(name) && /^\s+-m\s/.test(s.slice(first.length)) ? 'python' : name) + s.slice(first.length);
  return s.endsWith(')') && !s.includes('(') ? s.slice(0, -1).trimEnd() : s;
}

const WHOLE_FLAG = /^(?:-[qv]|discover|--(?:watch(?:All)?=false|no-\S+|silent|coverage|ci|verbose|bail|runInBand|(?:test-)?(?:reporter|concurrency)=\S+)|--)$/;
const STARTS = /^(?:time|npx|uv|poetry|run|node|bun|deno|python3?|bash|sh|pwsh|npm|pnpm|yarn|ng|nx|php|artisan|composer|bundle|[A-Za-z_]\w*=.*)$/;
const RUNS_TESTS = /(?:^|[-_:.])(?:run)?(?:tests?|specs?|verify|check|jest|vitest|pytest|unittest|mocha|karma|playwright|phpunit|rspec|ctest)(?:$|[-_:.])/i;

/** The place of the program or script among the words, when its name says tests; -1 when it is another one. */
function ownRunner(words) {
  let begun = false; // "node", "npm run": the name may follow flags
  for (let i = 0; i < Math.min(words.length, 12); i += 1) {
    const w = words[i];
    if (w === 'timeout') { i += 1; continue; }
    if (STARTS.test(w)) { begun ||= !w.includes('='); continue; }
    if (begun && w.startsWith('-')) {
      if (/^-(?:e|c|p|-eval|-print|-check)$/.test(w)) return -1; // the code itself follows
      if (/^(?:-C|--prefix|--filter|--dir|-w|--workspace|-r|--import|--require)$/.test(w)) i += 1; // and its value
      continue;
    }
    return RUNS_TESTS.test(w.slice(Math.max(w.lastIndexOf('/'), w.lastIndexOf('\\')) + 1)) ? i : -1;
  }
  return -1;
}

/** The command without the texts it only hands on ("cat > a.txt <<'E'"). */
export function withoutHeredocs(s) {
  if (!s.includes('<<')) return s;
  const kept = [];
  let end = null;
  for (const line of s.split(/\r?\n/)) {
    if (end != null) { if (line.trim() === end) end = null; continue; }
    const m = /<<-?[ \t]*(['"]?)(\w+)\1/.exec(line);
    if (m) end = m[2];
    kept.push(m ? line.replace(m[0], '') : line);
  }
  return kept.join('\n');
}

/** Names a test runner somewhere: only good for reading what it printed, the exit code may be of another command. */
export const MAYBE_TESTS = /(?<![a-z])(tests?|specs?|pytest|jest|vitest|mocha|playwright|phpunit|rspec|unittest|ctest|junit|verify|check)(?![a-z])/i;

export const EDITS = /^(edit|write|multiedit|notebookedit|apply_patch|filechange|file_change|write_file|replace|replace_file_content|write_to_file|create_file)$/i;

/**
 * Follows the steps of a run. `review`: the lane of the agent that checks everyone's work.
 *   - a check that passed clears a failure only when it looked at the same things, or at all of them
 *   - a pass from before a later change is out of date: it no longer counts as one
 *   - a failure counts until it is seen to pass, whatever was changed since
 * Changes are the ones the agents' edit tools made; one made by a shell command is not seen.
 */
export function checkWatcher({ review = 'review', onCheck = null } = {}) {
  const open = new Map(); // running step -> its check
  const edits = new Set();
  let seen = []; // { lane, kind, dir, family, wide, text, ok, stale }
  const apart = new Map(); // lane with a folder of its own -> changes in the shared one when it got it
  let shared = 0;

  const outdate = (which) => { for (const c of [...seen, ...open.values()]) if (which(c)) c.stale = true; };
  function changed(lane) {
    if (apart.has(lane)) { outdate((c) => c.lane === lane); return; }
    shared += 1;
    outdate((c) => !apart.has(c.lane));
  }
  const answers = (now, before) => now.kind === before.kind && now.dir === before.dir && (now.text === before.text || (now.wide && now.family === before.family));

  return {
    event(lane, ev) {
      if (lane === null) return; // not part of the work
      if (ev?.type === 'tool') {
        if (EDITS.test(ev.name ?? '')) edits.add(ev.id);
        // `check` comes from the whole command (tool-events.mjs); `detail` alone may be cut short
        const scope = !SHELL.test(ev.name ?? '') ? null : ev.check === undefined ? checkScope(ev.detail) : ev.check;
        if (scope) open.set(ev.id, { ...scope, lane, stale: false, at: Date.now() });
      } else if (ev?.type === 'tool-end') {
        const c = open.get(ev.id);
        open.delete(ev.id);
        if (edits.delete(ev.id) ? ev.status !== 'refused' : ev.files?.length) changed(lane);
        if (!c) return;
        const ok = ev.status === 'ok' && !ev.exit ? true : ev.status === 'error' ? false : null; // refused, stopped, not known: says nothing
        if (ok === null) return;
        if (ok && ev.counts && !ev.counts.passed) return; // no test ran: not a pass
        // the reviewer runs it on everything together: it answers for what each agent saw before
        seen = seen.filter((x) => !((x.lane === lane || lane === review) && answers(c, x)));
        seen.push({ ...c, ok: ok && !ev.counts?.failed, ...(ev.counts ? { counts: ev.counts } : {}), ...(Number.isInteger(ev.exit) ? { exit: ev.exit } : {}), ms: ev.ms ?? null });
        onCheck?.(seen.at(-1));
      }
    },
    /** This lane works in a folder of its own from now on. */
    alone(lane) { apart.set(lane, shared); },
    /** Its changes went into the shared folder. What it saw holds only if nothing else came in meanwhile. */
    merged(lane) {
      const since = apart.get(lane);
      apart.delete(lane);
      outdate((c) => (c.lane === lane ? since !== shared : !apart.has(c.lane)));
      shared += 1;
    },
    /** What a lane saw belongs to another one now, or (null) no longer counts. */
    move(from, to) {
      seen = seen.filter((c) => c.lane !== from || to);
      for (const c of seen) if (c.lane === from) c.lane = to;
      if (apart.has(from)) { if (to) apart.set(to, apart.get(from)); apart.delete(from); }
    },
    /** Every check that still says something, oldest first. */
    runs: () => [...seen],
    /**
     * How the checks stand now: { tests?: bool, build?: bool }, with `partial` (kinds where only a
     * part was run, or nothing says how many), `unread` (those of them that ended well without a count)
     * and `stale` (kinds that passed, but before the last change), when there are any.
     */
    state() {
      const out = {};
      const partial = []; const stale = []; const unread = [];
      for (const kind of ['tests', 'build']) {
        const all = seen.filter((c) => c.kind === kind);
        const now = all.filter((c) => !c.ok || !c.stale);
        if (now.length) out[kind] = now.every((c) => c.ok);
        else if (all.length) stale.push(kind);
        // the same rule as on the change card (verdict.js); of a build, that all of it was built is enough
        const full = (c) => { const j = judgeRun({ ...c, exit: 0, stale: false }); return j.state === 'passed' || j.why === 'build'; };
        if (!out[kind] || now.some((c) => c.wide && full(c))) continue;
        partial.push(kind);
        if (now.some((c) => c.wide) && now.every((c) => !c.wide || !c.counts)) unread.push(kind);
      }
      return { ...out, ...(partial.length ? { partial } : {}), ...(unread.length ? { unread } : {}), ...(stale.length ? { stale } : {}) };
    },
  };
}

/** { ok, by } from the best evidence there is. A build that passes does not say the work is right, nor do a few tests alone. */
export function judge(checks, reviewOk) {
  if (checks?.tests === false) return { ok: false, by: 'tests' };
  if (checks?.build === false) return { ok: false, by: 'build' };
  if (checks?.tests && !checks.partial?.includes('tests')) return { ok: true, by: 'tests' };
  return { ok: Boolean(reviewOk), by: 'review' };
}
