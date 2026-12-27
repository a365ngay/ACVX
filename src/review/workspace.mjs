/*
 * A clean copy of the files of one snapshot (checkpoint.mjs), for the check of a review package: what is in the project's
 * folder and not in the snapshot is not there, and nothing the check writes gets into the project. Neither the project's
 * own .git nor the store of the snapshots is written to: git keeps its list and what it adds beside the copy.
 *
 * Folders of dependencies that Git leaves out are linked in, so a check that writes into node_modules does write there.
 * The files outside Git you named with the command are copied. Beside each copy a note says whose it is; `clearLeft` takes
 * away what a program that ended in the middle left, and nothing without such a note.
 */
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

import { gitDirOf, git, noteOf } from '../checkpoint.mjs';
import { ensureDir, isLink, linkDir, readJsonOr, removeLink, writeJsonAtomic } from '../fsx.mjs';
import { LINK_DIRS } from '../worktree.mjs';

const NAME = /^[0-9a-f]{12}$/;
const note = (root, name) => join(root, `${name}.json`);

/**
 * `tag`: whose it is. Returns { path, tree(), remove(), linked }; `tree()` says what is in it now, by one name. `linked`: folders of
 * dependencies are linked in, and from there a way may lead back into the project's own files (a workspace's packages).
 */
export async function makeWorkspace(cfg, cwd, id, { root, env = process.env, tag, inputs = [], signal = null }) {
  const name = randomBytes(6).toString('hex');
  const path = join(ensureDir(root), name);
  const own = join(root, `${name}.git`);
  writeJsonAtomic(note(root, name), { acvx: 'review', tag, at: Date.now(), pid: process.pid });
  const remove = () => clear(root, name);
  try {
    mkdirSync(path);
    ensureDir(join(own, 'objects'));
    const { gitDir, id: now, large } = await gitDirOf(cfg, cwd, id, { env });
    const run = (args, more) => git(args, { gitDir, cwd: path, signal, ...more, env: { ...env, GIT_INDEX_FILE: join(own, 'index'), GIT_OBJECT_DIRECTORY: join(own, 'objects'), GIT_ALTERNATE_OBJECT_DIRECTORIES: join(gitDir, 'objects') } });
    await run(['read-tree', now]);
    await run(['checkout-index', '-a', '-f', '-q']);
    // a file too large for the store is only a note there: the real one, if it is still that very file
    for (const file of large) {
      const from = join(cwd, file);
      const st = lstatSync(from, { throwIfNoEntry: false });
      const said = (await run(['cat-file', 'blob', `${now}:${file}`])).toString('utf8');
      if (!st?.isFile() || noteOf(st) !== said) throw new Error(`Không chép được tệp lớn ${file} đúng như trong gói`);
      cpSync(from, join(path, file));
    }
    for (const input of inputs) {
      const from = resolve(cwd, input);
      const rel = relative(resolve(cwd), from);
      if (!rel || rel.startsWith('..') || isAbsolute(rel) || !existsSync(from)) continue;
      mkdirSync(dirname(join(path, rel)), { recursive: true });
      cpSync(from, join(path, rel), { recursive: true, force: false }); // what the package has of it stays as the package has it
    }
    const linked = LINK_DIRS.filter((d) => existsSync(join(cwd, d)) && !existsSync(join(path, d)));
    for (const d of linked) linkDir(join(cwd, d), join(path, d));
    // one that is ignored is left out anyway, and git refuses to have it named (`node_modules/` does not ignore a link)
    const but = [];
    for (const d of linked) if (!await run(['check-ignore', '-q', '--', d]).then(() => true, () => false)) but.push(`:(top,exclude,literal)${d}`);
    const tree = async () => {
      await run(['add', '-A', '--', '.', ...but]);
      return (await run(['write-tree'])).toString().trim();
    };
    if (!large.length && await tree() !== (await run(['rev-parse', `${now}^{tree}`])).toString().trim()) throw new Error('Bản sao không giống hệt các tệp của gói');
    return { path, tree, remove, linked: linked.length > 0 };
  } catch (e) { remove(); throw e; }
}

/** Takes away one copy: the links first, so that nothing behind them goes. False: something in it is still open. */
function clear(root, name) {
  const path = join(root, name);
  try {
    for (const d of LINK_DIRS) if (isLink(join(path, d))) removeLink(join(path, d));
    for (const p of [path, join(root, `${name}.git`)]) rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    rmSync(note(root, name), { force: true });
    return true;
  } catch { return false; }
}

/** What earlier programs left. Only while no other ACVX of this computer can be at work there (store.mjs). */
export function clearLeft(root) {
  let names;
  try { names = readdirSync(root); } catch { return 0; }
  let n = 0;
  for (const name of names.filter((x) => NAME.test(x.slice(0, -5)) && x.endsWith('.json')).map((x) => x.slice(0, -5))) {
    let of = null;
    try { of = readJsonOr(note(root, name)); } catch { /* cannot be read: it stays */ }
    if (of?.acvx === 'review' && clear(root, name)) n += 1;
  }
  return n;
}
