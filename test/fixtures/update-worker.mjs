/*
 * An ACVX that keeps one program current, with an npm that is a stand-in (cli-update-lock.test.mjs). `node update-worker.mjs <json>`:
 * rounds: how many versions to go through, together with another one, each round begun by the test; hang/slow: how the stand-in behaves.
 */
import { existsSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { createCliUpdates, run } from '../../src/cli-update.mjs';
import { loadConfig } from '../../src/config.mjs';

const o = JSON.parse(process.argv[2]);
let latest = o.latest;
const npm = async (args, timeout, started) => (args[0] === 'view' ? { code: 0, out: `${latest}\n` }
  : run(process.execPath, [o.npm, o.dir, args.at(-1).split('@').at(-1), JSON.stringify(o.how ?? {})], { env: process.env, timeout, started }));
const cfg = loadConfig();
const updates = createCliUpdates({ cfg: () => cfg, busy: () => false, npm, ...(o.installMs ? { installMs: o.installMs } : {}) });
const version = () => updates.list().find((c) => c.id === 'claude');
const quiet = async () => { while (updates.working()) await updates.working().done; };

for (let i = 1; i <= (o.rounds ?? 1); i += 1) {
  if (o.rounds) {
    writeFileSync(join(o.gate, `ready-${i}-${o.name}`), '');
    while (!existsSync(join(o.gate, `go-${i}`))) await sleep(2);
    latest = `2.1.${100 + i}`;
  }
  const one = createCliUpdates({ cfg: () => cfg, busy: () => false, npm, ...(o.installMs ? { installMs: o.installMs } : {}) });
  await one.check(true);
  for (let n = 0; n < 200 && version().version !== latest; n += 1) { // what is refused now is asked for again
    one.want('claude');
    while (one.working()) await one.working().done;
    if (version().version !== latest) await sleep(20);
  }
  await quiet();
  // under its name only when it is whole: the test reads it the moment it is there
  if (o.rounds) { const done = join(o.gate, `done-${i}-${o.name}`); writeFileSync(`${done}.part`, version().version); renameSync(`${done}.part`, done); }
}
process.stdout.write(JSON.stringify(version()));
process.exit(0);
