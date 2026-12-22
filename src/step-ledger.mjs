/*
 * The steps of one try of a turn, and the one rule that decides, after a turn was cut off (ACVX
 * stopped, the account ran out, it lost its sign-in), whether going on by itself is safe.
 *
 * ACVX does not run the agent's steps: the CLI does. What ACVX sees is the step starting ('tool')
 * and, when the CLI tells it, the step ending ('tool-end'). A step that started and has no end may
 * or may not have done what it was for, so nothing goes on by itself after it: you are asked.
 * A step that ended is told to whoever goes on, so it is not done a second time without need.
 */

/** Steps that only read: going on after one cut off in the middle cannot do anything twice. */
export const READS = /^(read|grep|glob|ls|notebookread|todowrite|websearch|webfetch|read_file|read_many_files|list_directory|search_file_content|grep_search|view_file|list_dir|update_plan|(mcp_+)?acm_mobile(__|[._])(elements|screenshot|wait_for))$/i;

/** Tools that run a command line: one is read-only only when its whole command is (readOnlyCommand). */
const SHELLS = /^(bash|shell|powershell|local_shell|run_shell_command|runcommand|run_command|exec_command)$/i;

/*
 * Commands that only look at things. A command line counts as read-only only if every part of it
 * (split at |, &&, || and ;) is one of these and nothing in it writes: no redirection, no command
 * substitution, no background, nothing cut short. Anything else is treated as able to change something.
 */
const LOOK = new Set(['cat', 'head', 'tail', 'ls', 'dir', 'pwd', 'cd', 'echo', 'wc', 'grep', 'egrep', 'fgrep', 'rg', 'find',
  'sed', 'awk', 'sort', 'cut', 'tr', 'nl', 'stat', 'file', 'du', 'df', 'which', 'where', 'type', 'tree', 'diff', 'cmp',
  'basename', 'dirname', 'realpath', 'readlink', 'true', 'date', 'whoami', 'uname', 'jq', 'git',
  'get-childitem', 'get-content', 'select-string', 'get-location', 'test-path', 'get-item', 'resolve-path', 'gci', 'gc', 'sls']);
const GIT_LOOK = new Set(['status', 'log', 'diff', 'show', 'rev-parse', 'ls-files', 'grep', 'blame', 'describe', 'shortlog', 'cat-file', 'merge-base', 'ls-tree']);

// sed: only "print these lines"; its other commands can write files and run programs
const SED_LOOK = /^(?:(?:\d+|\$|\/[^/]*\/)(?:,(?:\d+|\$|\+\d+|\/[^/]*\/))?!?[pq=]?\s*;?\s*)+$/;

function lookOnly([cmd, ...args]) {
  const name = String(cmd ?? '').toLowerCase().replace(/\.exe$/, '');
  if (!LOOK.has(name)) return false;
  const flag = (re) => args.some((a) => re.test(a));
  if (name === 'find') return !flag(/^-(exec|execdir|ok|okdir|delete|fprint|fprint0|fprintf|fls)$/);
  if (name === 'sed') {
    const rest = args.filter((a) => !/^(-n|-E|-r|-e|-nE|-ne|-nr|--quiet|--silent)$/.test(a));
    return rest.length < args.length && !rest.some((a) => a.startsWith('-')) && SED_LOOK.test(rest[0] ?? '') && (!args.includes('-e') || args.filter((a) => a === '-e').length === 1);
  }
  if (name === 'awk') return !flag(/system\s*\(|\||getline|@load|@include/) && !flag(/^-(?:[filE]|-(?:file|include|load|exec))/);
  if (name === 'sort') return !flag(/^(-\w*o|--output|--compress-program|-T)/);
  if (name === 'tree') return !flag(/^(-o|--output)/);
  if (name === 'rg') return !flag(/^--(pre|hostname-bin)(=|$)/);
  if (name === 'file') return !flag(/^(-C|--compile)$/);
  if (name === 'date') return args.every((a) => /^(\+.*|-u|-R|-I\w*|--utc|--iso-8601.*)$/.test(a));
  if (name === 'git') {
    let i = 0;
    // -c can set a pager or a diff tool that runs a program: not a look
    while (args[i] === '-C' || args[i] === '--no-pager') i += args[i] === '--no-pager' ? 1 : 2;
    const [sub, ...rest] = args.slice(i);
    if (GIT_LOOK.has(sub)) return !rest.some((a) => /^(--output|--ext-diff|--open-files-in-pager|--textconv|--filters)(=|$)|^-[oO]/.test(a));
    if (sub === 'branch') return rest.every((a) => /^(-a|-r|-v|-vv|--list|--show-current|--all|--remotes)$/.test(a));
    if (sub === 'remote') return !rest.length || (rest[0] === '-v' && rest.length === 1) || ['show', 'get-url'].includes(rest[0]);
    if (sub === 'config') return /^(--get|--get-all|--list|-l)$/.test(rest[0] ?? '') && !rest.slice(1).some((a) => a.startsWith('-'));
    return false;
  }
  return true;
}

/**
 * Whether a whole command line only reads, in bash, PowerShell and cmd alike. Give it the command as
 * the agent wrote it: shortened or put on one line, a second command can no longer be seen.
 * Unsure (too long, cut short, anything unusual) means no.
 */
export function readOnlyCommand(command) {
  let line = String(command ?? '').trim();
  if (!line || line.length > 2000 || /…$/.test(line) || /[\r\n]/.test(line)) return false;
  // where a quote ends differs between shells once one is escaped
  if (/\\["']/.test(line)) return false;
  // output thrown away writes nothing
  line = line.replace(/\s\d?>(?:&\d|\s*\/dev\/null|\s*\$null)(?=\s|$)/g, ' ');
  // writes or runs something hidden: redirection, substitution, here-docs
  if (/[>`]|<\(|\$\(|<<|@\(/.test(line)) return false;
  const quoted = [];
  let odd = false;
  line = line.replace(/"([^"]*)"|'([^']*)'/g, (_, d, s) => {
    if (s !== undefined && /[|;&]/.test(s)) odd = true; // cmd does not know this quote
    quoted.push(d ?? s);
    return `\u0001${quoted.length - 1}\u0001`;
  });
  // a quote left open, a group or script block, something in the background
  if (odd || /["'(){}]/.test(line) || /(^|[^&])&($|[^&])/.test(line)) return false;
  const word = (w) => w.replace(/\u0001(\d+)\u0001/g, (_, i) => quoted[i]);
  return line.split(/\|\||&&|;|\|/).every((p) => p.trim() && lookOnly(p.trim().split(/\s+/).map(word)));
}

/** A step that cannot change anything: a read tool, or a command (whole, as written) that only reads. */
export const isReadStep = (name, command = null) => READS.test(String(name ?? '')) || (SHELLS.test(String(name ?? '')) && command != null && readOnlyCommand(command));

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
 */
export function stepTracker() {
  const open = new Map(); // key -> { name, detail }
  const done = [];
  return {
    event(ev, cut = false) {
      // `look`: the runner saw the whole command and it only reads (tool-events.mjs); `detail` is cut short
      if (ev?.type === 'tool' && !ev.look && !isReadStep(ev.name)) open.set(`${ev.task ?? ''}/${ev.id}`, { name: String(ev.name ?? '').slice(0, 80), detail: stepDetail(ev.detail) });
      else if (ev?.type === 'tool-end') {
        const key = `${ev.task ?? ''}/${ev.id}`;
        const step = open.get(key);
        if (!step || !RESULTS.has(ev.status) || (cut && ev.status !== 'ok')) return;
        open.delete(key);
        done.push({ ...step, status: ev.status });
      } else if (ev?.type === 'background') {
        if (ev.tasks?.length) open.set('background', { name: 'background', detail: '' });
        else open.delete('background');
      }
    },
    /** Steps that may change something and have no end yet. */
    open: () => [...open.values()],
    /** Steps that may change something and ended (ok or not), in order. */
    done: () => [...done],
  };
}

/** The names of steps with no result, for the chat card and for what is kept on disk (no detail). */
export const stepNames = (steps) => [...new Set((steps ?? []).map((s) => String(s?.name ?? s ?? '').slice(0, 80)).filter(Boolean))].slice(0, 10);

/**
 * The one rule (restart, "Tiếp tục", another account): may the turn go on by itself?
 * null when it may; else why you are asked:
 *   'unknown' nothing on disk tells what the turn was doing (older data, a record that could not be written or read);
 *   'team'    a team turn would start again from its plan;
 *   'step'    a step that may change something has no result.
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
  if (done.length) parts.push(`Các bước có thể thay đổi dữ liệu đã chạy xong ở lần trước (đừng chạy lại nếu không cần, kiểm tra kết quả của chúng trước):\n${done.slice(-max).map(line).join('\n')}${done.length > max ? `\n(và ${done.length - max} bước trước đó)` : ''}`);
  if (open.length) parts.push(`Các bước CHƯA RÕ kết quả (có thể đã chạy):\n${open.slice(0, max).map(line).join('\n')}\nKiểm tra tác động của chúng (file, git, dịch vụ ngoài) trước khi chạy lại; không chạy lại khi chưa chắc.`);
  return parts.join('\n\n');
}
