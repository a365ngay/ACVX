import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';

/** Opens the same new index from several threads at the same moment, like the first start does. */
const open = `
  const { workerData, parentPort } = require('node:worker_threads');
  import(workerData.module).then(({ openIndex }) => {
    const gate = new Int32Array(workerData.gate);
    const said = [];
    for (let round = 0; round < workerData.files.length; round += 1) {
      Atomics.add(gate, round, 1); Atomics.notify(gate, round);
      for (let n; (n = Atomics.load(gate, round)) < workerData.all;) Atomics.wait(gate, round, n, 1000);
      try { const db = openIndex(workerData.files[round]); db.exec("BEGIN IMMEDIATE; DELETE FROM sessions; COMMIT"); db.close(); } catch (e) { said.push(e.message); }
    }
    parentPort.postMessage(said);
  });
`;

test('the first start: the history index is opened while it is being made, and nobody is told it is locked', { timeout: 60_000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'acm-index-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const files = Array.from({ length: 25 }, (_, i) => join(dir, `${i}.db`));
  const gate = new SharedArrayBuffer(4 * files.length);
  const all = 3;
  const said = await Promise.all(Array.from({ length: all }, () => new Promise((ok, no) => {
    const w = new Worker(open, { eval: true, workerData: { module: new URL('../src/history/indexer.mjs', import.meta.url).href, files, gate, all } });
    w.once('message', ok); w.once('error', no);
  })));
  assert.deepEqual(said.flat(), []);
});
