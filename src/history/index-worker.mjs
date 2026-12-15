import { parentPort, workerData } from 'node:worker_threads';

import { indexAll, openIndex } from './indexer.mjs';

// Runs one incremental index pass off the main thread, so the app stays responsive.
const db = openIndex(workerData.dbPath);
try {
  const stats = await indexAll(db, workerData.hub, { files: workerData.files ?? undefined, external: workerData.external ?? null });
  parentPort.postMessage({ ok: true, stats });
} catch (error) {
  parentPort.postMessage({ ok: false, error: error.message });
} finally {
  db.close();
}
