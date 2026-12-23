/*
 * What a step printed and which files it changed, made fit to show and to keep with the reply: plain
 * text, the beginning and the end of it when it is long.
 */

export const OUTPUT_MAX = 4000; // characters kept of what one step printed
const OUTPUT_HEAD = 1000;
export const DIFF_MAX = 8000; // characters kept of one file's changes
const FILES_MAX = 50;

/** Never cut a character written as two (an emoji) in half. */
const pair = (s, i) => (s.charCodeAt(i) >= 0xdc00 && s.charCodeAt(i) <= 0xdfff ? 1 : 0);
const first = (s, n) => (s.length <= n ? s : s.slice(0, n - pair(s, n)));
const last = (s, n) => (s.length <= n ? s : s.slice(s.length - n + pair(s, s.length - n)));

/** Colours and cursor moves out; a progress line that was drawn over keeps its last state. */
export function plainText(s) {
  return String(s)
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-?]*[ -/]*[@-~]|\x1b[@-_]/g, '')
    .replace(/\r+\n/g, '\n')
    .replace(/^.*\r(?=[^\n])/gm, '')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
}

/** { output, cut?, cutAt? }: `cut` characters are missing at position `cutAt` of `output`. */
export function keepOutput(head, tail = '', missing = 0) {
  // only what can end up in the result is worth cleaning: the rest may be megabytes
  let gap = missing;
  let a = head;
  let b = tail;
  if (!gap && a.length > 16 * OUTPUT_MAX) { gap = a.length - 12 * OUTPUT_MAX; b = last(a, 8 * OUTPUT_MAX); a = first(a, 4 * OUTPUT_MAX); }
  a = plainText(a).replace(/^\n+/, '');
  b = plainText(b).trimEnd();
  if (!gap) {
    a = a.trimEnd();
    if (!a) return {};
    if (a.length <= OUTPUT_MAX) return { output: a };
    b = a;
  }
  let start = first(a, OUTPUT_HEAD);
  let end = last(b, OUTPUT_MAX - OUTPUT_HEAD);
  // at a line's end when one is near
  const nl = start.lastIndexOf('\n');
  if (nl > OUTPUT_HEAD / 2) start = start.slice(0, nl);
  const from = end.indexOf('\n');
  if (from >= 0 && from < end.length / 3) end = end.slice(from + 1);
  const cut = gap ? gap + (a.length - start.length) + (b.length - end.length) : a.length - start.length - end.length;
  return { output: start + end, cut, cutAt: start.length };
}

/** The changes of a patch, from Codex: an update is a diff, a new or deleted file is its content. */
export function keepChanges(changes, { diff: max = DIFF_MAX, files = FILES_MAX } = {}) {
  return (changes ?? []).slice(0, files).map((c) => {
    const kind = { add: 'add', delete: 'delete' }[c.kind?.type ?? c.kind] ?? 'update';
    const file = { path: String(c.path ?? '').slice(0, 1000), kind, ...(c.kind?.move_path ? { to: String(c.kind.move_path).slice(0, 1000) } : {}) };
    if (typeof c.diff !== 'string') return file;
    let lines = c.diff.replace(/\r\n/g, '\n').split('\n');
    if (kind !== 'update' && !/^@@ /.test(c.diff)) {
      if (lines.at(-1) === '') lines.pop();
      const n = lines.length;
      lines = lines.map((l) => (kind === 'add' ? '+' : '-') + l);
      lines.unshift(kind === 'add' ? `@@ -0,0 +1,${n} @@` : `@@ -1,${n} +0,0 @@`);
    }
    const count = (sign) => lines.filter((l) => l[0] === sign).length;
    Object.assign(file, { add: count('+'), del: count('-') });
    const diff = lines.join('\n').trimEnd();
    if (diff.length <= max) return { ...file, diff };
    const part = first(diff, max);
    const nl = part.lastIndexOf('\n');
    return { ...file, diff: nl > 0 ? part.slice(0, nl) : part, cut: true };
  });
}

const wrapped = (command) => {
  const s = String(Array.isArray(command) ? command.join(' ') : command ?? '').trim();
  const m = /^(?:"([^"]+)"|'([^']+)'|(\S+))\s+(?:-(?:NoProfile|NoLogo|NonInteractive)\s+)*-(?:Command|l?c)\s+([\s\S]+)$/i.exec(s);
  const shell = (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').split(/[\\/]+/).pop();
  return { s, m, shell: /^(powershell|pwsh|bash|zsh|sh|dash)(\.exe)?$/i.test(shell) ? shell : null };
};

/** The shell Codex wraps a command in, when it says so. */
export const commandShell = (command) => wrapped(command).shell;

/** Codex wraps each command in a shell ("…\powershell.exe" -Command '…', /bin/zsh -lc "…"): the command itself. */
export function commandText(command) {
  const { s, m, shell } = wrapped(command);
  if (!shell) return s;
  const inner = m[4].trim();
  if (/^'(?:[^']|''|'\\'')*'$/.test(inner)) return inner.slice(1, -1).replace(/'\\''|''/g, "'");
  if (/^"(?:[^"\\]|\\[\s\S])*"$/.test(inner)) return inner.slice(1, -1).replace(/\\(["\\$`])/g, '$1');
  return /^["']/.test(inner) ? s : inner; // several quoted pieces: better shown whole
}
