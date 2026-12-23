/* An ACVX that takes in a pack and may be ended while it does (take-in-cut.test.mjs). `node import-worker.mjs <json>`, the data folder comes with the environment. */
import fs, { appendFileSync, existsSync, readFileSync, statSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

import { loadConfig } from '../../src/config.mjs';
import { importPack, recoverImports } from '../../src/take-in.mjs';

const o = JSON.parse(process.argv[2]);
const steps = [];
const at = (label) => {
  steps.push(label);
  if (steps.length === o.dieAt) process.kill(process.pid, 'SIGKILL');
};
/*
 * What a disk does at times. `noLinks`: it has no hard links. `keeps`, a file to remember them in: whatever got its place by
 * a link is kept open by the system from then on, for whoever comes next too, and nothing can be put there (Windows).
 * `dieInPlace`: this process ends at that one of the files it was about to put where it had taken the place, empty.
 */
let places = 0;
const { linkSync, renameSync } = fs;
const there = (f) => statSync(f, { bigint: true, throwIfNoEntry: false });
const refused = (what, f) => Object.assign(new Error(`EPERM: operation not permitted, ${what} '${f}'`), { code: 'EPERM' });
fs.linkSync = (from, to) => {
  if (o.noLinks) throw refused('link', to);
  linkSync(from, to);
  if (o.keeps) appendFileSync(o.keeps, `${there(to).ino}\n`);
};
fs.renameSync = (from, to) => {
  const now = there(to);
  if (now?.size === 0n) { places += 1; if (places === o.dieInPlace) process.kill(process.pid, 'SIGKILL'); }
  if (now && o.keeps && existsSync(o.keeps) && readFileSync(o.keeps, 'utf8').split('\n').includes(String(now.ino))) throw refused('rename', to);
  renameSync(from, to);
};
syncBuiltinESMExports();

const cfg = loadConfig();
const report = o.recover ? await recoverImports(cfg, { at }) : await importPack(cfg, o.pack, { map: o.map, only: o.only ?? null, taken: o.taken ?? null, at });
process.stdout.write(JSON.stringify({ steps, report, places }));
