import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { trimMemory } from '../src/memtrim.mjs';
import { localPackageBin, npxCommand, packageName } from '../src/npx-local.mjs';

test('trimMemory: a full collection gives the heap back', async () => {
  let junk = Array.from({ length: 200_000 }, (_, i) => ({ i, s: `x${i}`.repeat(20) }));
  assert.ok(junk.length);
  junk = null;
  const before = process.memoryUsage().heapTotal;
  const freed = await trimMemory();
  assert.equal(typeof freed, 'number');
  assert.ok(process.memoryUsage().heapTotal <= before);
});

function fakeCache(name, { ageDays = 0, bin = { [name.split('/').pop()]: 'cli.js' } } = {}) {
  const local = mkdtempSync(join(tmpdir(), 'acm-npx-'));
  const dir = join(local, 'npm-cache', '_npx', 'abc123', 'node_modules', name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'cli.js'), '');
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, bin }));
  const t = new Date(Date.now() - ageDays * 24 * 3600_000);
  utimesSync(join(dir, 'package.json'), t, t);
  return { env: { LOCALAPPDATA: local }, cli: join(dir, 'cli.js') };
}

test('npxCommand: runs a recent local copy with node, else npx', () => {
  assert.equal(packageName('chrome-devtools-mcp@latest'), 'chrome-devtools-mcp');
  assert.equal(packageName('@playwright/mcp@latest'), '@playwright/mcp');
  const fresh = fakeCache('@acm-test/mcp-x');
  assert.deepEqual(npxCommand('@acm-test/mcp-x@latest', ['--a'], { env: fresh.env }), { command: process.execPath, args: [fresh.cli, '--a'] });
  // a stale cached copy goes through npx again (which refreshes it)
  const stale = fakeCache('@acm-test/mcp-y', { ageDays: 30 });
  assert.equal(localPackageBin('@acm-test/mcp-y@latest', { env: stale.env }), null);
  const viaNpx = npxCommand('@acm-test/mcp-y@latest', ['--a'], { env: stale.env });
  assert.deepEqual(viaNpx.args.slice(-3), ['-y', '@acm-test/mcp-y@latest', '--a']);
  // a bin given as a plain string
  const str = fakeCache('acm-test-z', { bin: 'cli.js' });
  assert.equal(localPackageBin('acm-test-z@latest', { env: str.env }), str.cli);
});
