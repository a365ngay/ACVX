#!/usr/bin/env node
/*
 * Does the Codex of this computer hold a job of the queue to its limits (src/night/limits.mjs)? No account and no model:
 * `codex sandbox` with an empty home of its own. node tools/night-limits.mjs [--must]   --must: ends with 1 unless it does.
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { tryLimits } from '../src/night/limits.mjs';

const dir = mkdtempSync(join(tmpdir(), 'acvx-limits-'));
const home = join(dir, 'home');
mkdirSync(home);
const r = await tryLimits({ bin: 'codex', env: { ...process.env, CODEX_HOME: home }, root: join(dir, 'work'), secrets: [home] });
console.log(JSON.stringify({ system: `${process.platform} ${process.arch}`, ...r }, null, 1));
rmSync(dir, { recursive: true, force: true });
process.exit(process.argv.includes('--must') && !r.ok ? 1 : 0);
