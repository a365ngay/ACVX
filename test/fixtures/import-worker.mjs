/* An ACVX that takes in a pack and may be ended while it does (take-in-cut.test.mjs). `node import-worker.mjs <json>`, the data folder comes with the environment. */
import { loadConfig } from '../../src/config.mjs';
import { importPack, recoverImports } from '../../src/take-in.mjs';

const o = JSON.parse(process.argv[2]);
const steps = [];
const at = (label) => {
  steps.push(label);
  if (steps.length === o.dieAt) process.kill(process.pid, 'SIGKILL');
};
const cfg = loadConfig();
const report = o.recover ? await recoverImports(cfg, { at }) : await importPack(cfg, o.pack, { map: o.map, only: o.only ?? null, taken: o.taken ?? null, at });
process.stdout.write(JSON.stringify({ steps, report }));
