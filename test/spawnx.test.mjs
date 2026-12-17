import test from 'node:test';
import assert from 'node:assert/strict';
import { runJsonLines } from '../src/spawnx.mjs';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCodexTurn } from '../src/runners.mjs';

test('exit releases a turn when close is delayed, flushing the last line once', async () => {
  const events = [];
  const { child, done } = runJsonLines(process.execPath, ['-e', `
    process.stderr.write('diagnostic');
    process.stdout.write('{"type":"turn.completed"}');
    process.exitCode = 7;
  `], { onLine: event => events.push(event) });
  // Windows does not reliably inherit pipes. Delay only the close notification.
  const emit = child.emit.bind(child);
  child.emit = (name, ...args) => name === 'close' || emit(name, ...args);
  const timer = setTimeout(() => emit('close', 99), 3000);
  try {
    assert.deepEqual(await done, { code: 7, stderr: 'diagnostic' });
    emit('close', 7);
    assert.deepEqual(events, [{ type: 'turn.completed' }]);
  } finally { clearTimeout(timer); }
});

test('a quiet running CLI may still send its final reply', async () => {
  const events = [];
  const { done } = runJsonLines(process.execPath, ['-e',
    `setTimeout(() => console.log('{"text":"ok"}'), 1300)`],
  { onLine: event => events.push(event) });
  assert.equal((await done).code, 0);
  assert.deepEqual(events, [{ text: 'ok' }]);
});

test('Codex exec stuck after turn.completed returns its answer', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'acm-exec-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const bin = join(cwd, 'codex.cmd');
  writeFileSync(bin, '"%dp0%\\fake.cjs"');
  writeFileSync(join(cwd, 'fake.cjs'), `
    console.log(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'answer' } }));
    console.log(JSON.stringify({ type: 'turn.completed' }));
    setTimeout(() => process.exit(9), 10000);
  `);
  const result = await runCodexTurn({
    cfg: { providers: { codex: { bin } } }, profile: { provider: 'codex', home: cwd },
    settings: { extraArgs: [] }, prompt: 'test', cwd,
  });
  assert.equal(result.ok, true);
  assert.equal(result.text, 'answer');
});
