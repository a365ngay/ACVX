import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { HISTORY_FILTER, readTranscript } from '../src/history/parse.mjs';

for (const provider of ['claude', 'codex']) {
  test(`native history preserves ${provider} messages and metadata`, { skip: !existsSync(HISTORY_FILTER) }, async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'acm-history-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const file = join(dir, 'test.jsonl');
    const records = [
      { type: 'api-request', data: 'x'.repeat(16 * 1024 * 1024) },
      { type: 'custom-title', customTitle: 'Tiếng Việt' },
      { type: 'session_meta', payload: { cwd: '/project' } },
      { type: 'event_msg', payload: { type: 'task_started', turn_id: 'external-import-turn-1', started_at: 42 } },
      ...['user', 'assistant'].map(role => {
        const message = { role, content: [{ type: 'text', text: role + ' tiếng Việt' }] };
        return provider === 'claude' ? { type: role, message, cwd: '/project' }
          : { type: 'response_item', payload: { type: 'message', ...message } };
      }),
    ];
    writeFileSync(file, '{bad json}\r\n' + records.map(r => JSON.stringify(r)).join('\r\n'));
    for (const maxMessages of [1, 2]) {
      const expected = await readTranscript(provider, file, { native: false, maxMessages });
      assert.equal(expected.messages.length, maxMessages);
      assert.deepEqual(await readTranscript(provider, file, { native: true, maxMessages }), expected);
    }
  });
}
