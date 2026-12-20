import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { chatTasks, stepKind, stepsSummary } from '../src/web/public/tasks.js';

test('steps of every CLI are told apart by what they do', () => {
  const kinds = { Bash: 'command', shell: 'command', run_shell_command: 'command', run_command: 'command', Task: 'agent', Read: 'read', read_file: 'read', Edit: 'edit', apply_patch: 'edit', write_file: 'edit', Grep: 'search', WebFetch: 'web', 'jira.get_issue': 'tool', mcp__x__run_command: 'tool', TodoWrite: 'tool' };
  for (const [name, kind] of Object.entries(kinds)) assert.equal(stepKind(name), kind, name);
});

test('a run of steps reads as one line; the same file twice is one file', () => {
  const s = (name, detail) => ({ name, detail });
  assert.equal(stepsSummary([s('Bash', 'a'), s('Bash', 'a'), s('Read', 'x'), s('Read', 'x')]), 'Chạy 2 lệnh, đọc một tệp');
  assert.equal(stepsSummary([]), 'Suy nghĩ');
  const no = { ...s('Bash', 'b'), status: 'refused' };
  assert.equal(stepsSummary([s('Read', 'x'), no]), 'Đọc một tệp, một bước bị từ chối', 'a refused command was not run');
  assert.equal(stepsSummary([no, no]), '2 bước bị từ chối');
});

test('tasks: steps of any agent, team members apart, and background work until it is gone', () => {
  const t = chatTasks();
  t.track('c', { type: 'tool', id: '1', name: 'shell', detail: 'npm test', at: 5 });
  t.track('c', { type: 'tool', id: '1', name: 'shell', detail: 'lint', task: 'B' });
  t.track('c', { type: 'tool', id: '2', name: 'Read', detail: 'x' });
  t.track('c', { type: 'background', tasks: [{ id: 'b', kind: 'command', label: 'watch' }], at: 7 });
  t.track('c', { type: 'background', tasks: [{ id: 'b', kind: 'command', label: 'watch' }], at: 9 });
  assert.deepEqual(t.of('c').running.map((x) => x.label), ['npm test', 'lint', 'watch']);
  assert.equal(t.of('c').running[2].at, 7, 'told again: it keeps its start');
  t.track('c', { type: 'tool-stop', id: '1', stop: 's1' });
  assert.deepEqual(t.of('c').running.map((x) => x.stop), ['s1', undefined, undefined]);
  t.track('c', { type: 'tool-end', id: '1', status: 'error' });
  t.track('c', { type: 'background', tasks: [] });
  const saved = [{ role: 'assistant', flow: [{ k: 'tool', name: 'Bash', detail: 'old', status: 'ok' }, { k: 'text', text: 'x' }] }];
  assert.deepEqual(t.of('c', saved).running.map((x) => x.label), ['lint']);
  assert.deepEqual(t.of('c', saved).over.map((x) => x.status), ['ok', 'error']);
  t.end('c');
  assert.deepEqual(t.of('c'), { running: [], over: [] });
});

test('only the panes scroll: hidden text cannot make the page itself taller', () => {
  const css = readFileSync(new URL('../src/web/public/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.messages \{ position: relative;/);
  assert.match(css, /html, body \{[^}]*overflow: hidden/);
});
