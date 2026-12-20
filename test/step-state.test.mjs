/* A step never claims more than its CLI said: files count as changed only when the step ended well. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { recordFlow } from '../src/orchestrator.mjs';
import { codexStep, toolTracker } from '../src/tool-events.mjs';
import { changeNote, changeOf } from '../src/web/public/step-state.js';

const diff = (n) => `@@ -1,${n} +1,${n} @@\n${Array.from({ length: n }, (_, i) => `-a${i}\n+b${i}`).join('\n')}\n`;
const CASES = [];
for (const [status, counted, note] of [['completed', true, null], ['declined', false, 'proposed'], ['failed', false, 'unsure'], ['inProgress', false, 'unsure'], [null, false, 'unsure']]) { // null: never over
  for (const [what, changes, lines] of [['one file', [{ path: 'a', kind: { type: 'update' }, diff: diff(2) }], 2], ['a long diff', [{ path: 'a', kind: { type: 'update' }, diff: diff(3000) }], 3000],
    ['a new file', [{ path: 'b', kind: { type: 'add' }, diff: 'x\ny\n' }], 2], ['two files', [{ path: 'a', kind: { type: 'update' }, diff: diff(1) }, { path: 'b', kind: { type: 'update' }, diff: diff(2) }], 3],
    ['no diff given', [{ path: 'a', kind: { type: 'update' } }], null], ['snake case', [{ path: 'a', kind: 'update', diff: diff(1) }], 1]]) {
    CASES.push({ status, counted, note, what, changes, lines });
  }
}

for (const c of CASES) {
  test(`an edit that is ${c.status ?? 'never over'}: ${c.what}`, () => {
    const events = [];
    const tools = toolTracker((e) => events.push(e));
    const type = c.what === 'snake case' ? 'file_change' : 'fileChange';
    for (const id of ['other', 'x']) codexStep(tools, { id, type, changes: c.changes }, false); // the same name, at once
    if (c.status) codexStep(tools, { id: 'x', type, status: c.status, changes: c.changes }, true);
    tools.finish();
    const [other, mine] = events.filter((e) => e.type === 'tool').map((e) => e.id);
    const ends = events.filter((e) => e.type === 'tool-end');
    assert.deepEqual(ends.map((e) => e.id).sort(), [other, mine].sort(), 'both are over, once');
    const end = ends.find((e) => e.id === mine);
    assert.equal(ends.find((e) => e.id === other).status, 'unknown', 'one step never gets the result of another');
    assert.equal(changeOf(end)?.add ?? null, c.counted ? c.lines : null);
    assert.equal(changeNote(end), c.status ? c.note : null); // never over: nothing is known about its files
    if (c.what === 'a long diff' && c.status) assert.ok(end.files[0].cut && end.files[0].diff.length <= 8000);
    // and the same once it is saved with the reply
    const flow = recordFlow();
    for (const e of events) if (e.type === 'tool-end') flow.end(e); else flow.add(e);
    const saved = flow.entry(1).flow[1];
    assert.deepEqual([changeOf(saved), changeNote(saved)], [changeOf(end), changeNote(end)]);
  });
}

test('a step saved before results were kept looks as it did', () => {
  assert.deepEqual(changeOf({ files: [{ path: 'a', add: 1, del: 2 }] }), { add: 1, del: 2 });
  assert.equal(changeNote({ files: [{ path: 'a' }] }), null);
  assert.equal(changeOf(null), null);
});
