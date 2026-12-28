/*
 * The steps of one try of a turn, and the one rule that decides, after a turn was cut off (ACVX
 * stopped, the account ran out, it lost its sign-in), whether going on by itself is safe.
 *
 * ACVX does not run the agent's steps: the CLI does. What ACVX sees is the step starting ('tool')
 * and, when the CLI tells it, the step ending ('tool-end'). A step that started and has no end may
 * or may not have done what it was for, so nothing goes on by itself after it: you are asked.
 * A step that ended is told to whoever goes on, so it is not done a second time without need.
 */
import { createHash } from 'node:crypto';

import { EDITS } from './team-evidence.mjs';

/** Steps that only read: going on after one cut off in the middle cannot do anything twice. */
export const READS = /^(read|grep|glob|ls|notebookread|todowrite|websearch|webfetch|read_file|read_many_files|list_directory|search_file_content|grep_search|view_file|list_dir|update_plan|(mcp_+)?acm_mobile(__|[._])(elements|screenshot|wait_for))$/i;

/** Tools that run a command line: one is read-only only when its whole command is (readOnlyCommand). */
const SHELLS = /^(bash|shell|powershell|local_shell|run_shell_command|runcommand|run_command|exec_command)$/i;

/*
 * Commands that only look at things. A command line counts as read-only only if every part of it
 * (split at |, &&, || and ;) is one of these and nothing in it writes: no redirection, no command
 * substitution, no background, nothing cut short. This is no shell parser: it knows a few plain forms,
 * and anything else is treated as able to change something.
 */
// no option of theirs writes a file or runs a program
const LOOK = new Set(['cat', 'head', 'tail', 'ls', 'dir', 'pwd', 'cd', 'echo', 'wc', 'grep', 'egrep', 'fgrep',
  'cut', 'tr', 'nl', 'stat', 'du', 'df', 'which', 'where', 'type', 'diff', 'cmp',
  'basename', 'dirname', 'realpath', 'readlink', 'true', 'whoami', 'uname',
  'get-childitem', 'get-content', 'select-string', 'get-location', 'test-path', 'get-item', 'resolve-path', 'gci', 'gc', 'sls']);

/** In a word: something the shell fills in (a variable, a file name for `*`, an escape). It may turn out to be an option. */
const LIVE = '\u0002';

/** Every option is one of these, written in full: GNU tools take a long name cut short, and one letter after the other. */
const optionsIn = (args, known) => args.every((a) => !a.startsWith('-') || a === '-' || known.test(a));

/*
 * sed: only "print these lines". Its other commands write files and run programs, and one can hide in a
 * second -e, after ';', or in an option after the file name.
 */
const SED_ADDR = String.raw`(?:\d+|\$|\/(?:[^/\\]|\\[^/])*\/)`;
const SED_LOOK = new RegExp(String.raw`^\s*(?:${SED_ADDR}(?:,(?:${SED_ADDR}|\+\d+))?)?!?[pq=]\s*$`);
function sedLooks(args) {
  const scripts = [];
  const rest = [];
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (/^(?:-[nErsuz]*e)$/.test(a)) scripts.push(args[i += 1] ?? '');
    else if (!/^(?:-[nErsuz]+|--quiet|--silent)$/.test(a)) rest.push(a);
  }
  if (rest.length + scripts.length === args.length || rest.some((a) => a.startsWith('-'))) return false;
  if (!scripts.length) scripts.push(rest[0] ?? '');
  return scripts.every((x) => x.split(';').every((c) => SED_LOOK.test(c)));
}

/** awk: only -F and -v before the program, and nothing in the program that runs or loads something. */
function awkLooks(args) {
  let i = 0;
  while (/^-[Fv]/.test(args[i] ?? '')) i += args[i].length === 2 ? 2 : 1;
  const [program, ...files] = args.slice(i);
  return program !== undefined && !program.startsWith('-') && !/system\s*\(|[|@]|getline/.test(program) && !files.some((a) => a.startsWith('-') && a !== '-');
}

const GIT_LOOK = new Set(['status', 'log', 'diff', 'show', 'rev-parse', 'ls-files', 'grep', 'blame', 'describe', 'shortlog', 'cat-file', 'merge-base', 'ls-tree']);
const GIT_ACTS = ['--output', '--ext-diff', '--open-files-in-pager', '--textconv', '--filters'];
function gitLooks(args) {
  let i = 0;
  // -c can set a pager or a diff tool that runs a program: not a look
  while (args[i] === '-C' || args[i] === '--no-pager') i += args[i] === '--no-pager' ? 1 : 2;
  const [sub, ...rest] = args.slice(i);
  // git takes the beginning of an option's name for the option
  const acts = (a) => { const name = a.split('=')[0]; return name !== '--' && name !== '--text' && GIT_ACTS.some((x) => x.startsWith(name)); };
  if (GIT_LOOK.has(sub)) return !rest.some((a) => (a.startsWith('--') ? acts(a) : /^-(?:[oO]|\w*O)/.test(a)));
  if (sub === 'branch') return rest.every((a) => /^(-a|-r|-v|-vv|--list|--show-current|--all|--remotes)$/.test(a));
  if (sub === 'remote') return !rest.length || (rest[0] === '-v' && rest.length === 1) || ['show', 'get-url'].includes(rest[0]);
  if (sub === 'config') return /^(--get|--get-all|--list|-l)$/.test(rest[0] ?? '') && !rest.slice(1).some((a) => a.startsWith('-'));
  return false;
}

// commands that look, except with some of their options: judged by all their words
const WITH_CARE = {
  find: (args) => !args.some((a) => /^-(exec|ok|delete|fprint|fls)/.test(a)),
  sed: sedLooks,
  awk: awkLooks,
  // `/O file` is how the sort of Windows writes one
  sort: (args) => optionsIn(args, /^(?:-[bdfghiMnRrVcCmsuz]*(?:[kt].*)?|--(?:numeric-sort|reverse|unique|human-numeric-sort|version-sort|ignore-case|check|stable|(?:key|field-separator)=.*)|-(?:property|descending|unique))$/i)
    && !args.some((a) => /^-[a-z]*o/i.test(a.replace(/[kt].*/, '')) || /(?:^|[,;=])\/o[a-z]*$/i.test(a)),
  tree: (args) => optionsIn(args, /^(?:-[adfilpsuhgDFqNACSULPIx]+|--(?:dirsfirst|noreport|du|prune|si|inodes|gitignore))$/),
  rg: (args) => !args.some((a) => /^--(pre|hostname-bin)(=|$)/.test(a)),
  file: (args) => optionsIn(args, /^(?:-[bikLhNnrsz0v]+|--(?:brief|mime|mime-type|mime-encoding|dereference))$/),
  date: (args) => args.every((a) => /^(\+.*|-u|-R|-I\w*|--utc|--iso-8601.*)$/.test(a)),
  jq: (args) => !args.some((a) => /^(?:-\w*i|--in-place)/.test(a)),
  git: gitLooks,
};

function lookOnly([cmd, ...args]) {
  const name = String(cmd ?? '').toLowerCase().replace(/\.exe$/, '');
  if (LOOK.has(name)) return true;
  // a word the shell fills in may turn out to be the very option this is about
  return Object.hasOwn(WITH_CARE, name) && !args.some((a) => a.includes(LIVE)) && WITH_CARE[name](args);
}

/**
 * Whether a whole command line only reads, in bash, PowerShell and cmd alike. Give it the command as
 * the agent wrote it: shortened or put on one line, a second command can no longer be seen.
 * Unsure (too long, cut short, anything unusual) means no.
 * `powershell`: it is sure to run there, where $null is nothing. To another shell it is a variable like any
 * other, and `> $null` writes the file it names.
 */
export function readOnlyCommand(command, { powershell = false } = {}) {
  let line = String(command ?? '').trim();
  if (!line || line.length > 2000 || /…$/.test(line)) return false;
  // a second line; a control character (some mark places below); a space only some shells split at
  if (/[\x00-\x08\x0a-\x1f\x7f\u0085\u00a0\u2000-\u200b\u2028\u2029\u202f\u3000\ufeff]/.test(line)) return false; // eslint-disable-line no-control-regex
  // where a quote ends differs between shells once one is escaped; PowerShell takes curly ones for quotes
  if (/[\\^]["']|[\u2018-\u201f]/.test(line)) return false;
  // output thrown away writes nothing
  line = line.replace(powershell ? /\s\d?>(?:&\d|\s*\/dev\/null|\s*\$null)(?=\s|$)/gi : /\s\d?>(?:&\d|\s*\/dev\/null)(?=\s|$)/g, ' ');
  // writes or runs something hidden: redirection, substitution, here-docs
  if (/[>`]|<\(|\$\(|<<|@\(/.test(line)) return false;
  const quoted = [];
  let odd = false;
  line = line.replace(/"([^"]*)"|'([^']*)'/g, (_, d, s) => {
    if (s !== undefined && /[|;&]/.test(s)) odd = true; // cmd does not know this quote
    quoted.push(d === undefined ? s : d.replace(/\$(?=[\w{@*#?!$-])/g, LIVE));
    return `\u0001${quoted.length - 1}\u0001`;
  });
  // a quote left open, a group or script block, something in the background
  if (odd || /["'(){}]/.test(line) || /(^|[^&])&($|[^&])/.test(line)) return false;
  const word = (w) => {
    // a variable; a file name put in place of `*`; an escape before or inside an option
    const live = /\$|^[*?[\\^]/.test(w) || (w.startsWith('-') && /[\\^]/.test(w));
    return (live ? LIVE : '') + w.replace(/\u0001(\d+)\u0001/g, (_, i) => quoted[i]);
  };
  return line.split(/\|\||&&|;|\|/).every((p) => p.trim() && lookOnly(p.trim().split(/\s+/).map(word)));
}

/** A step that cannot change anything: a read tool, or a command (whole, as written) that only reads. `shell`: the one it runs in, when the CLI says so. */
export const isReadStep = (name, command = null, shell = name) => READS.test(String(name ?? ''))
  || (SHELLS.test(String(name ?? '')) && command != null && readOnlyCommand(command, { powershell: /^(powershell|pwsh)(\.exe)?$/i.test(String(shell ?? '')) }));

/** Tells the same command line again, without its text. Where its output goes on screen makes no difference. */
export const commandMark = (command) => createHash('sha256').update(String(command ?? '').trim().replace(/(?<!\s)\s+2>&1$/, '')).digest('hex').slice(0, 16);

const SECRET = /(sk-[\w-]{8,}|gh[pousr]_[\w]{8,}|xox[abpr]-[\w-]{8,}|AKIA[\w]{12,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]*|\b(?:bearer|token|apikey|api_key|password|passwd|secret)\b\s*[:=]?\s*["']?[^\s"']{6,})/gi;

/** A step's detail as told to another agent: short, one line, with what looks like a key hidden. */
export function stepDetail(detail, max = 160) {
  const one = String(detail ?? '').replace(/\s+/g, ' ').trim().replace(SECRET, '[ẩn]');
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

/*
 * An end that is a result: the CLI said it went well, it failed, or it was not allowed to run.
 * 'stopped' and 'unknown' are not: the runners close every open step with them when the CLI ends
 * (tool-events.mjs finish()), so after an account runs out a step in the middle shows as 'stopped'.
 */
const RESULTS = new Set(['ok', 'error', 'refused']);

/**
 * Follow the steps of one try: which ones that may change something ended, and which did not.
 * `cut`: the turn is being stopped, so a step that ends now (not with 'ok') may have been cut halfway.
 *
 * A step that failed may have done a part of what it was for, whatever its command is called: `npm test`
 * runs what the project put there. That the agent went on, or looked at a log, does not tell what the step
 * did, so it stays in doubt until something says it of that very step:
 *   - the same command, started after the failure, ended well: it is done now;
 *   - it was a tool that edits a file, and the same agent edited that file since, and that went well: an edit only goes
 *     through on the file as it is, so what is in it is what the agent meant. That it read the file is not enough
 *     (review 2, F03): a read shows a part of the file to the agent, and tells ACVX nothing of what the edit did;
 *   - it is `again`, the command you set for the project to be run by itself after each turn: made to be repeated.
 */
export function stepTracker({ again = null } = {}) {
  const running = new Map(); // key -> { name, detail, acts, … }: started, no end
  const failed = new Map(); // key -> the same: ended with an error, and nothing says yet what it did
  const done = [];
  const repeats = again ? commandMark(again) : null;
  let n = 0;
  const fileOf = (step) => (step.file && !step.file.endsWith('…') ? step.file : null);
  const settles = (step, was) => step.task === was.task && step.at > was.ended && (
    (step.mark && step.mark === was.mark && step.name === was.name)
    || (fileOf(step) && step.file === was.file && EDITS.test(was.name) && EDITS.test(step.name) && (!step.sub || was.sub)));
  return {
    event(ev, cut = false) {
      if (ev?.type === 'tool') {
        const name = String(ev.name ?? '').slice(0, 80);
        // `look`: the runner saw the whole command and it only reads (tool-events.mjs); `detail` is cut short
        running.set(`${ev.task ?? ''}/${ev.id}`, { name, detail: stepDetail(ev.detail), acts: !ev.look && !isReadStep(name), task: ev.task ?? '', at: n += 1, sub: Boolean(ev.sub), mark: ev.mark ?? null,
          file: EDITS.test(name) ? String(ev.detail ?? '') : null });
      } else if (ev?.type === 'tool-end') {
        const key = `${ev.task ?? ''}/${ev.id}`;
        const step = running.get(key);
        if (!step || !RESULTS.has(ev.status) || (cut && ev.status !== 'ok')) return;
        running.delete(key);
        if (ev.status === 'ok') for (const [k, was] of failed) if (settles(step, was)) failed.delete(k);
        if (!step.acts) return;
        done.push({ name: step.name, detail: step.detail, status: ev.status });
        if (ev.status === 'error' && !(repeats && step.mark === repeats)) failed.set(key, { ...step, ended: n });
      } else if (ev?.type === 'background') {
        if (ev.tasks?.length) running.set('background', { name: 'background', detail: '', acts: true });
        else running.delete('background');
      }
    },
    /** Steps that may change something and whose effect is not known: no end yet, or failed. */
    open: () => [...[...running.values()].filter((s) => s.acts), ...failed.values()].map(({ name, detail }) => ({ name, detail })),
    /** Steps that may change something and ended (ok or not), in order. */
    done: () => [...done],
  };
}

/** The names of steps with no result, for the chat card and for what is kept on disk (no detail). */
export function stepNames(steps) {
  const count = new Map();
  for (const s of steps ?? []) { const name = String(s?.name ?? s ?? '').slice(0, 80); if (name) count.set(name, (count.get(name) ?? 0) + 1); }
  return [...count].slice(0, 10).map(([name, times]) => (times > 1 ? `${name} ×${times}` : name)); // each one counts, not each kind
}

/**
 * The one rule (restart, "Tiếp tục", another account): may the turn go on by itself?
 * null when it may; else why you are asked:
 *   'unknown' nothing on disk tells what the turn was doing (older data, a record that could not be written or read);
 *   'team'    a team turn would start again from its plan;
 *   'step'    a step that may change something has no result, or failed and nothing tells what it did.
 */
export function resumeDecision({ known = true, phase = 'run', team = false, open = [] } = {}) {
  if (!known) return 'unknown';
  if (phase === 'prepare') return null; // the agent had nothing yet
  if (team) return 'team';
  return open.length ? 'step' : null;
}

/**
 * What the next agent is told about the try that was cut off: the steps that ended (not to be done
 * again without need) and those with no result (to be checked first). '' when there were none.
 */
export function stepNote({ done = [], open = [] } = {}, max = 12) {
  const line = (s) => `- ${String(s.name ?? '').slice(0, 80)}${s.detail ? `: ${stepDetail(s.detail)}` : ''}${s.status && s.status !== 'ok' ? ` (kết thúc: ${s.status})` : ''}`;
  const parts = [];
  const list = (steps, head) => { if (steps.length) parts.push(`${head}\n${steps.slice(-max).map(line).join('\n')}${steps.length > max ? `\n(và ${steps.length - max} bước trước đó)` : ''}`); };
  list(done.filter((s) => s.status !== 'error'), 'Các bước có thể thay đổi dữ liệu đã chạy xong ở lần trước (đừng chạy lại nếu không cần, kiểm tra kết quả của chúng trước):');
  list(done.filter((s) => s.status === 'error'), 'Các bước KẾT THÚC BẰNG LỖI (có thể đã làm được một phần, kiểm tra trước khi chạy lại):');
  if (open.length) parts.push(`Các bước CHƯA RÕ kết quả (có thể đã chạy):\n${open.slice(0, max).map(line).join('\n')}\nKiểm tra tác động của chúng (file, git, dịch vụ ngoài) trước khi chạy lại; không chạy lại khi chưa chắc.`);
  return parts.join('\n\n');
}
