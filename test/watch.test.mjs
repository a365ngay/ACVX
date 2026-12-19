import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { watchTranscripts } from '../src/history/watch.mjs';
import { initAcm } from '../src/profiles.mjs';

import { keepWriting, makeSandbox, silent } from './helpers.mjs';

const sb = makeSandbox();
const cfg = initAcm({ log: silent });

test('a transcript written by any account is reported right away (subagent files ignored)', async () => {
  const batches = [];
  const w = watchTranscripts(cfg.hub, (b) => batches.push(b), { debounceMs: 200, maxWaitMs: 1000 });
  let stop;
  try {
    const proj = join(sb.claudeBase, 'projects', 'D--work-app');
    stop = keepWriting(() => {
      appendFileSync(join(proj, '11111111-2222-3333-4444-555555555555.jsonl'), `${JSON.stringify({ type: 'user', message: { role: 'user', content: 'mới' } })}\n`);
      mkdirSync(join(proj, 'sub', 'subagents'), { recursive: true });
      writeFileSync(join(proj, 'sub', 'subagents', 'agent-1.jsonl'), '{}\n');
      const day = join(sb.codexBase, 'sessions', '2026', '12', '11');
      mkdirSync(day, { recursive: true });
      writeFileSync(join(day, 'rollout-2026-12-11T10-00-00-bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee.jsonl'), '{}\n');
    });
    const reported = (provider) => batches.flat().some((f) => f.provider === provider);
    for (let i = 0; i < 80 && !(reported('claude') && reported('codex')); i++) await new Promise((r) => setTimeout(r, 100));
    const files = batches.flat();
    assert.ok(files.some((f) => f.provider === 'claude' && f.file.endsWith('555555555555.jsonl')));
    assert.ok(files.some((f) => f.provider === 'codex'));
    assert.ok(!files.some((f) => f.file.includes('subagents')));
  } finally {
    stop?.();
    w.close();
  }
});
