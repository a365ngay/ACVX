/*
 * What an agent's code may read (code-mcp.mjs): files of the chat's project folder, and never one that looks like it
 * holds a secret. The code runs without asking you, so this is stricter than the agent's own file tools.
 *
 * A path is judged as it is written before anything is opened: only asking whether \\host\share is there already goes
 * out to that host. For the same reason no link is followed, wherever it leads.
 */
import { execFile } from 'node:child_process';
import { lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { delimiter, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { SECRET } from '../web/files.mjs';

const HIDDEN = new RegExp(`^(${[
  // folders and files of tools that keep a sign-in
  '\\.git', '\\.ssh', '\\.aws', '\\.azure', '\\.gnupg', '\\.kube', '\\.docker', '\\.gcloud', '\\.?auth\\.json', '\\.credentials(\\..*)?', '\\.htpasswd', '\\.pgpass', '\\.my\\.cnf',
  '\\.vault-token', '\\.yarnrc(\\.yml)?', '\\.npmrc.*', '\\.netrc.*', '_netrc', '\\.git-credentials.*', '\\.?kubeconfig.*', '\\.mcp\\.json', 'settings\\.local\\.json', 'gradle\\.properties', 'nuget\\.config',
  // settings that are different on each computer, or on the one that serves
  'env', '.*\\.env([-_.].*)?', '\\.envrc.*', 'appsettings\\..+\\.json', 'local\\.settings\\.json', 'application-.*\\.(properties|ya?ml)', 'wp-config.*\\.php', 'database\\.yml', 'master\\.key', 'web\\..+\\.config',
  // keys, and what says of itself that it is a secret
  'id_(rsa|dsa|ecdsa|ed25519).*', '.*\\.(pem|key|pfx|p12|p8|ppk|asc|gpg|kdbx?|keystore|jks|ovpn)([-_.~].*)?', '.*\\.tfvars.*', '.*\\.tfstate.*', '.*service[-_]?account.*\\.json',
  '.*(secret|credential|password|passwd|private[-_]?key|api[-_]?key|access[-_]?token)s?.*\\.(json|ya?ml|toml|ini|cfg|conf|config|properties|xml|txt|csv|bak|old)', 'secrets?', 'credentials?',
].join('|')})$`, 'i');
const SKIP = /^(node_modules|bower_components|\.venv|venv|__pycache__|\.next|\.nuxt|\.angular|\.turbo|\.cache|\.gradle|target|dist|build|coverage)$/i;
const FILE_MAX = 1024 * 1024; // a file to read
const SOME_MAX = 4 * 1024 * 1024; // in one answer
const RUN_MAX = 256 * 1024 * 1024; // in one run
const LIST_MAX = 50_000;

const secret = (rel) => rel.split('/').some((x) => SECRET.test(x) || HIDDEN.test(x));
const outside = (rel) => rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel);

/** The file or folder `p` of the project; throws where it may not be read. */
export function inside(root, p) {
  // a stream of a file on Windows (.env::$DATA) is the file under a name no rule knows
  if (/^[\\/]{2}|[\0\r\n]/.test(p) || p.replace(/^[a-z]:[\\/]/i, '').includes(':')) throw new Error(`Not a path of the project: ${p}`);
  const written = relative(root, resolve(root, p));
  if (outside(written)) throw new Error(`Not allowed (outside the project): ${p}`);
  if (written && secret(written.split(sep).join('/'))) throw new Error(`Not allowed (it may hold secrets): ${p}`);
  let at = root;
  for (const part of written ? written.split(sep) : []) {
    at = join(at, part);
    const st = lstatSync(at, { throwIfNoEntry: false });
    if (!st) throw new Error(`Not found: ${p}`);
    if (st.isSymbolicLink()) throw new Error(`Not allowed (a link): ${p}`);
  }
  // the names as they are on the disk: a short name of Windows (SECRET~1.JSO), or one that ends in a dot, is another there
  const rel = relative(realpathSync.native(root), realpathSync.native(at));
  if (outside(rel) || secret(rel.split(sep).join('/'))) throw new Error(`Not allowed (outside the project, or it may hold secrets): ${p}`);
  return { abs: at, rel: rel.split(sep).join('/') };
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

/** Git by its whole path, from PATH and never from the project: Windows looks in the current folder first. */
export function gitProgram(root, env = process.env) {
  const path = Object.entries(env).find(([k]) => k.toUpperCase() === 'PATH')?.[1] ?? '';
  for (const dir of path.split(delimiter).map((d) => d.replace(/^"|"$/g, ''))) {
    if (!dir || !isAbsolute(dir) || !outside(relative(root, dir))) continue;
    const file = join(dir, process.platform === 'win32' ? 'git.exe' : 'git');
    if (statSync(file, { throwIfNoEntry: false })?.isFile()) return file;
  }
  return null;
}

/** The files git knows or would add. Nothing the repository names is run for it. null: no git here. */
const gitFiles = (root) => new Promise((done) => {
  const git = gitProgram(root);
  if (!git) { done(null); return; }
  execFile(git, ['-c', 'core.fsmonitor=false', 'ls-files', '-co', '--exclude-standard', '-z'],
    { cwd: root, windowsHide: true, timeout: 15_000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', NoDefaultCurrentDirectoryInExePath: '1' } },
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

/** Whether a file is reached without a link: git goes through a junction of Windows, and names what is behind it. */
function direct(root) {
  const dirs = new Map([['', true]]);
  const ok = (dir) => {
    if (!dirs.has(dir)) {
      const up = dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : '';
      const st = ok(up) ? lstatSync(join(root, dir), { throwIfNoEntry: false }) : null;
      dirs.set(dir, Boolean(st && !st.isSymbolicLink()));
    }
    return dirs.get(dir);
  };
  return (file) => ok(file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '');
}

/** What the code can call, each with its arguments as data. The list is not filtered here: a glob can take for ever. */
export function projectCalls(given) {
  const root = realpathSync.native(given);
  let left = RUN_MAX;
  const take = (p) => {
    if (left <= 0) throw new Error(`This run has read too much (at most ${RUN_MAX / 1024 / 1024} MB).`);
    const t = text(root, p);
    left -= t.length;
    return t;
  };
  return {
    async files() {
      const all = (await gitFiles(root) ?? walk(root)).filter((f) => !secret(f)).filter(direct(root)).sort();
      if (all.length > LIST_MAX) throw new Error(`Too many files in this project (${all.length}). Use project.dir and project.read.`);
      return all;
    },
    dir({ path }) {
      const { abs, rel } = inside(root, String(path));
      return readdirSync(abs, { withFileTypes: true }).filter((e) => !secret(rel ? `${rel}/${e.name}` : e.name)).slice(0, LIST_MAX).map((e) => ({ name: e.name, dir: e.isDirectory() }));
    },
    read: ({ path }) => take(String(path)),
    /** Of these files the first ones that fit in one answer; one that cannot be read is left out. */
    some({ paths }) {
      const texts = [];
      let size = 0;
      let next = 0;
      for (const p of Array.isArray(paths) ? paths.slice(0, 200) : []) {
        next += 1;
        try { const t = take(String(p)); size += t.length; texts.push([p, t]); } catch (e) { if (left <= 0) throw e; /* else too large, not text, gone */ }
        if (size > SOME_MAX) break;
      }
      if (!next) throw new Error('No files were named.');
      return { next, texts };
    },
  };
}
