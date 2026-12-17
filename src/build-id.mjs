import { createHash } from 'node:crypto';
import { readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = dirname(fileURLToPath(import.meta.url));

/*
 * Which code a backend runs: a hash of the size and modified time of every module under src/.
 * A newly opened ACVX compares it with the backend already listening on its port; when they
 * differ (an update or a patched file since that backend started), it replaces the old backend
 * instead of joining it. Taken once per process: the running code does not change under it.
 */
export function buildId(root = SRC) {
  const hash = createHash('sha1');
  const walk = (dir) => {
    let names;
    try { names = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const d of names.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const p = join(dir, d.name);
      if (d.isDirectory()) { if (d.name !== 'node_modules') walk(p); continue; }
      if (!d.name.endsWith('.mjs')) continue;
      try {
        const s = statSync(p);
        hash.update(`${relative(root, p)}\0${s.size}\0${Math.trunc(s.mtimeMs)}\n`);
      } catch { /* removed while reading */ }
    }
  };
  walk(root);
  return hash.digest('hex').slice(0, 16);
}

let own = null;
/** The build of the code this process loaded (taken on first use). */
export function ownBuildId() {
  own ??= buildId();
  return own;
}
