/* What ACVX and this computer have left, and how careful ACVX is with it. */
import { cpus, freemem, totalmem } from 'node:os';

export const RESOURCE_MODES = ['balanced', 'eco'];
export const resourceMode = (cfg) => (RESOURCE_MODES.includes(cfg?.resources?.mode) ? cfg.resources.mode : 'balanced');
/** Sparing: the tasks of a team one after the other, and nothing is read ahead. */
export const isEco = (cfg) => resourceMode(cfg) === 'eco';

let last = null;
const times = () => cpus().reduce((n, c) => { const all = Object.values(c.times).reduce((a, b) => a + b, 0); return { all: n.all + all, idle: n.idle + c.times.idle }; }, { all: 0, idle: 0 });

/** `cpu`: how busy the computer was since the last look, in percent; null at the first. `own`: memory of ACVX's server, without the agents. */
export function resourcesNow() {
  const now = times();
  const cpu = last && now.all > last.all ? Math.round(100 * (1 - (now.idle - last.idle) / (now.all - last.all))) : null;
  last = now;
  return { cpu: cpu === null ? null : Math.min(100, Math.max(0, cpu)), own: process.memoryUsage.rss(), free: freemem(), total: totalmem() };
}
