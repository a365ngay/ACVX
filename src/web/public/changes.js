// Align each run of removals and additions inside a hunk. Header-like source lines are code.
export function diffRows(text, split) {
  const rows = [], before = [], after = [];
  let left = 0, right = 0, inHunk = false;
  function flush() {
    for (let i = 0; i < Math.max(before.length, after.length); i++) rows.push([before[i], after[i]]);
    before.length = after.length = 0;
  }
  for (const line of text.split('\n')) {
    const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (match) {
      flush();
      left = Number(match[1]);
      right = Number(match[2]);
      inHunk = true;
      rows.push([{ cls: 'hunk', line }]);
    } else if (inHunk && line) {
      const cls = line[0] === '-' ? 'del' : line[0] === '+' ? 'add' : '';
      const old = cls === 'add' || line[0] === '\\' ? '' : left++;
      const next = cls === 'del' || line[0] === '\\' ? '' : right++;
      if (!split) rows.push([{ cls, line, number: next || old }]);
      else if (cls === 'del') before.push({ cls, line, number: old });
      else if (cls === 'add') after.push({ cls, line, number: next });
      else {
        flush();
        rows.push([{ line, number: old }, { line, number: next }]);
      }
    }
  }
  flush();
  return rows;
}

export function chatUsage(entries) {
  const usage = { input: 0, cached: 0, output: 0, cost: null };
  for (const e of entries) {
    if (e.role !== 'assistant' || e.imported || e.external || e.injected) continue;
    for (const k of ['input', 'cached', 'output']) {
      const n = e.tokens?.[k];
      if (Number.isFinite(n) && n > 0) usage[k] += n;
    }
    if (Number.isFinite(e.cost)) usage.cost = (usage.cost ?? 0) + e.cost;
  }
  usage.total = usage.input + usage.cached + usage.output;
  return usage;
}
