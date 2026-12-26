/*
 * What an agent's code may read (code-mcp.mjs): files of the chat's project folder, and never one that looks like it
 * holds a secret. The code runs without asking you, so this is stricter than the agent's own file tools.
 */
import { execFile } from 'node:child_process';
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join, matchesGlob } from 'node:path';

import { resolveInside, SECRET } from '../web/files.mjs';

const HIDDEN = /^(\.git|\.ssh|\.aws|\.azure|\.gnupg|\.kube|\.docker|\.envrc|\.?auth\.json|\.credentials(\..*)?|\.htpasswd|.*\.(tfvars|tfstate|ppk|asc)|.*service[-_]?account.*\.json)$/i;
const SKIP = /^(node_modules|bower_components|\.venv|venv|__pycache__|\.next|\.nuxt|\.angular|\.turbo|\.cache|\.gradle|target|dist|build|coverage)$/i;
const FILE_MAX = 1024 * 1024; // a file to read
const SOME_MAX = 8 * 1024 * 1024; // in one answer
const LIST_MAX = 50_000;

const secret = (rel) => rel.split('/').some((x) => SECRET.test(x) || HIDDEN.test(x));

/** The file or folder `p` of the project, by its real name; throws where it may not be read. */
export function inside(root, p) {
  // a stream of a file on Windows (.env::$DATA) is the file under a name no rule knows
  if (p.includes('\0') || p.replace(/^[a-z]:[\\/]/i, '').includes(':')) throw new Error(`Not a path of the project: ${p}`);
  let at;
  try {
    at = resolveInside(root, p);
    // a short name of Windows (SECRET~1.JSO) becomes the whole one
    at = resolveInside(realpathSync.native(root), realpathSync.native(at.abs));
  } catch (e) {
    throw new Error(e.status === 404 ? `Not found: ${p}` : `Not allowed (outside the project, or it may hold secrets): ${p}`);
  }
  if (secret(at.rel)) throw new Error(`Not allowed (it may hold secrets): ${p}`);
  return at;
}

function text(root, p) {
  const { abs } = inside(root, p);
  const st = statSync(abs);
  if (!st.isFile()) throw new Error(`Not a file: ${p}`);
  if (st.size > FILE_MAX) throw new Error(`Too large (${st.size} bytes, at most ${FILE_MAX}): ${p}`);
  const data = readFileSync(abs);
  if (data.includes(0)) throw new Error(`Not a text file: ${p}`);
  return data.toString('utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
}

/** The files git knows or would add. Nothing the repository names is run for it. null: no git here. */
const gitFiles = (root) => new Promise((done) => {
  execFile('git', ['-c', 'core.fsmonitor=false', 'ls-files', '-co', '--exclude-standard', '-z'],
    { cwd: root, windowsHide: true, timeout: 15_000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } },
    (error, out) => done(error ? null : [...new Set(out.split('\0').filter((x) => x && !x.endsWith('/')))]));
});

function walk(root) {
  const files = [];
  const queue = [''];
  while (queue.length && files.length < LIST_MAX) {
    const rel = queue.shift();
    let entries;
    try { entries = readdirSync(join(root, rel), { withFileTypes: true }); } catch { continue; }
    if (rel && entries.some((e) => e.name === '.git')) continue; // another project
    for (const e of entries) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!SKIP.test(e.name) && !HIDDEN.test(e.name)) queue.push(p); } else if (e.isFile()) files.push(p);
    }
  }
  return files;
}

/** What the code can call, each with its arguments as data. */
export function projectCalls(root) {
  let all = null; // the list, for one run
  return {
    async files({ glob }) {
      all ??= (await gitFiles(root) ?? walk(root)).filter((f) => !secret(f)).sort();
      const g = String(glob).replace(/\\/g, '/').replace(/^\.\//, '');
      const hits = g === '**/*' || g === '**' ? all : all.filter((f) => matchesGlob(f, g));
      if (hits.length > LIST_MAX) throw new Error(`Too many files (${hits.length}). Use a narrower glob.`);
      return hits;
    },
    dir({ path }) {
      const { abs, rel } = inside(root, String(path));
      return readdirSync(abs, { withFileTypes: true }).filter((e) => !secret(rel ? `${rel}/${e.name}` : e.name)).map((e) => ({ name: e.name, dir: e.isDirectory() }));
    },
    read: ({ path }) => text(root, String(path)),
    /** Of these files the first ones that fit in one answer; one that cannot be read is left out. */
    some({ paths }) {
      const texts = [];
      let size = 0;
      let next = 0;
      for (const p of Array.isArray(paths) ? paths.slice(0, 200) : []) {
        next += 1;
        try { const t = text(root, String(p)); size += t.length; texts.push([p, t]); } catch { /* too large, not text, gone */ }
        if (size > SOME_MAX) break;
      }
      if (!next) throw new Error('No files were named.');
      return { next, texts };
    },
  };
}
