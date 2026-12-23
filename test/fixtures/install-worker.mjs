/*
 * An ACVX that installs a program, with an npm that is a stand-in (cli-update-lock.test.mjs). `node install-worker.mjs <json>`:
 * npm: the stand-in (fake-npm-cli.mjs); id: which program; rounds, gate, name: that many installs together with another one,
 * each begun by the test.
 */
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { installCli } from '../../src/cli-install.mjs';

const o = JSON.parse(process.argv[2]);
const npm = { command: process.execPath, prefix: [o.npm] };
for (let i = 1; i <= (o.rounds ?? 1); i += 1) {
  if (o.rounds) {
    writeFileSync(join(o.gate, `ready-${i}-${o.name}`), '');
    while (!existsSync(join(o.gate, `go-${i}`))) await sleep(2);
    process.env.FAKE_VERSION = `2.1.${100 + i}`;
  }
  await installCli(o.id ?? 'claude', { env: process.env, log: () => {}, npm });
  if (o.rounds) writeFileSync(join(o.gate, `done-${i}-${o.name}`), '');
}
process.exit(0);
