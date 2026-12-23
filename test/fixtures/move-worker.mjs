/* An ACVX that gives a project another folder and may be ended while it does (relocate-cut.test.mjs). `node move-worker.mjs <json>`, the data folder comes with the environment. */
import { loadConfig } from '../../src/config.mjs';
import { recoverMove, relocateProject } from '../../src/relocate.mjs';

const o = JSON.parse(process.argv[2]);
const steps = [];
const at = (label) => {
  steps.push(label);
  if (steps.length === o.dieAt) process.kill(process.pid, 'SIGKILL');
};
const cfg = loadConfig();
const report = o.recover ? await recoverMove(cfg, { at }) : await relocateProject(cfg, o.from, o.to, { at, ...(o.now ? { now: new Date(o.now) } : {}) }); // now: what the clock of this computer says
process.stdout.write(JSON.stringify({ steps, report }));
