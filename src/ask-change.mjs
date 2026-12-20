/*
 * What a file edit that Claude asks for would do, as the permission card shows it: the same shape as a
 * step's `files` (tool-output.mjs). Claude sends the text to replace, not a diff, so it is tried on the
 * file here, in memory. Nothing is written. Null: not an edit, or it cannot be shown (the card then
 * shows the path alone, as before).
 */
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

import { keepChanges } from './tool-output.mjs';

const FILE_MAX = 2_000_000; // bytes of a file read for this
const CONTEXT = 3; // unchanged lines around the change
const lf = (s) => s.replace(/\r\n/g, '\n');

/** One hunk from the first line that differs to the last. */
export function oneHunk(before, after) {
  const a = before === '' ? [] : before.replace(/\n$/, '').split('\n');
  const b = after === '' ? [] : after.replace(/\n$/, '').split('\n');
  let top = 0;
  while (top < a.length && top < b.length && a[top] === b[top]) top += 1;
  let end = 0;
  while (end < a.length - top && end < b.length - top && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  const from = Math.max(0, top - CONTEXT); const tail = Math.min(end, CONTEXT);
  const lines = [...a.slice(from, top).map((l) => ` ${l}`), ...a.slice(top, a.length - end).map((l) => `-${l}`), ...b.slice(top, b.length - end).map((l) => `+${l}`), ...a.slice(a.length - end, a.length - end + tail).map((l) => ` ${l}`)];
  const at = (list) => { const n = list.length - end + tail - from; return `${n ? from + 1 : from},${n}`; };
  return `@@ -${at(a)} +${at(b)} @@\n${lines.join('\n')}`;
}

export function askedChange(tool, input, cwd) {
  const path = input?.file_path;
  if (!['Edit', 'MultiEdit', 'Write'].includes(tool) || typeof path !== 'string' || !path) return null;
  const file = resolve(cwd, path);
  let now = null; // null: there is none
  try {
    const s = statSync(file);
    if (!s.isFile() || s.size > FILE_MAX) return null;
    now = lf(readFileSync(file, 'utf8'));
  } catch (e) { if (e.code !== 'ENOENT') return null; }
  if (now?.includes('\0')) return null;
  let next = now ?? '';
  if (tool === 'Write') {
    if (typeof input.content !== 'string') return null;
    next = lf(input.content);
  } else {
    for (const e of tool === 'MultiEdit' ? input.edits ?? [] : [input]) {
      if (typeof e?.old_string !== 'string' || typeof e.new_string !== 'string') return null;
      const old = lf(e.old_string); const put = lf(e.new_string);
      if (old === '' ? next !== '' : !next.includes(old)) return null; // Claude will refuse it too
      next = e.replace_all && old ? next.split(old).join(put) : next.replace(old, () => put);
    }
  }
  if (next === now) return null;
  return keepChanges([{ path, kind: now === null ? 'add' : 'update', diff: oneHunk(now ?? '', next) }], { diff: 40_000 });
}
