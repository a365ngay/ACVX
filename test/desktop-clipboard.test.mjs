import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { test } from 'node:test';

const path = (p) => fileURLToPath(new URL(p, import.meta.url));

// On a clipboard of its own, never the user's (desktop-clipboard.ps1). No key is sent.
test('desktop paste on Windows: what you had copied is there afterwards, also when putting the text there fails halfway', { skip: process.platform !== 'win32' && 'Windows only', timeout: 150_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'acm-clip-')), out = join(dir, 'out.json');
  try {
    await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path('desktop-clipboard.ps1'),
      '-Source', process.env.ACM_TEST_HOST_CS || path('../src/desktop/host.cs'), '-Out', out], { windowsHide: true });
    const r = JSON.parse(readFileSync(out, 'utf8'));
    assert.equal(r.failed, undefined, r.failed);
    assert.match(r.other.error, /vừa đổi/);
    assert.equal(r.other.text, 'OLD', 'refused for another window in front');
    assert.match(r.empty.error, /vừa đổi/);
    assert.equal(r.empty.text, '', 'an empty clipboard is empty again');
    for (const k of ['untouched', 'halfway', 'copied', 'lost']) assert.match(r[k].error, /Không dán được qua clipboard: made to fail/, k);
    assert.equal(r.untouched.text, 'OLD', 'it failed before anything was taken away');
    assert.equal(r.halfway.text, 'OLD', 'it failed when the clipboard was empty already');
    assert.equal(r.copied.text, 'NEW', 'what another program copied meanwhile stays');
    assert.match(r.lost.error, /không trả lại được clipboard cũ/, 'the agent is told when it cannot be given back');
    assert.doesNotMatch(r.halfway.error + r.copied.error + r.untouched.error, /không trả lại được/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
