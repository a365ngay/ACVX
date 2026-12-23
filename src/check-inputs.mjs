/*
 * What a project's check depends on and Git does not follow: a .env.local, a local settings file. You name them
 * with the check command. A result of the check then counts only while they are as they were.
 *
 * Only a mark of each is kept with the result, never what is in it: an HMAC with a key of this computer, which stays
 * in ACVX's folder and is in no exported file. So a mark says "the same" or "not the same" here, and nothing elsewhere.
 */
import { createHmac, randomBytes } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path, { join, resolve } from 'node:path';

import { ensureDir } from './fsx.mjs';

export const INPUTS_MAX = 20;
const FILES_MAX = 300; // in a folder you name: more is a dependency folder, not a setting
const BYTES_MAX = 20e6; // read each time a result is looked at
const NONE = 'none'; // it is not there: that is an answer too
const PIECE = 1 << 20;

function keyOf(cfg) {
  const file = join(ensureDir(cfg.hub), 'check-inputs.key');
  const read = () => { try { const k = readFileSync(file); return k.length === 32 ? k : null; } catch { return null; } };
  const key = read();
  if (key) return key;
  try { writeFileSync(file, randomBytes(32), { mode: 0o600, flag: existsSync(file) ? 'w' : 'wx' }); } catch { /* another ACVX was first */ }
  const made = read();
  if (!made) throw new Error('no key');
  return made;
}

/** The files behind one name: [{ rel, path, size }], [] when it is not there. Throws when it is too much to look at. */
function filesOf(path) {
  let st;
  try { st = statSync(path); } catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return []; throw e; }
  const out = [];
  let bytes = 0;
  const take = (rel, p, size) => {
    bytes += size;
    if (out.push({ rel, path: p }) > FILES_MAX || bytes > BYTES_MAX) throw Object.assign(new Error('too much'), { code: 'EFBIG' });
  };
  if (st.isFile()) take('', path, st.size);
  else if (st.isDirectory()) {
    const walk = (dir, rel) => {
      for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p, `${rel}${e.name}/`); // a link is not followed: it could lead anywhere
        else if (e.isFile()) take(`${rel}${e.name}`, p, statSync(p).size);
      }
    };
    walk(path, '');
  } else throw new Error('not a file');
  return out;
}

function markOf(key, path) {
  const files = filesOf(path);
  if (!files.length && !existsSync(path)) return NONE;
  const sum = createHmac('sha256', key);
  const buf = Buffer.allocUnsafe(PIECE);
  for (const f of files) {
    sum.update(`${f.rel}\0`);
    const fd = openSync(f.path, 'r');
    try {
      let all = 0;
      for (let n; (n = readSync(fd, buf, 0, PIECE, null)) > 0;) { all += n; sum.update(buf.subarray(0, n)); }
      sum.update(`\0${all}\0`);
    } finally { closeSync(fd); }
  }
  return sum.digest('base64url').slice(0, 22);
}

/**
 * The one name of an input: its path below the project, with "/" (its whole path when it lies elsewhere). What is
 * checked, marked and compared is `resolve(cwd, name)`: the same file as the one you named. "\" separates folders on
 * Windows only. Elsewhere it is a letter of a name like any other and stays: made a "/", the name would be another file's.
 * `p`: the path rules (tests give those of the other system).
 */
export const inputName = (cwd, s, p = path) => {
  const abs = p.resolve(cwd, s);
  const rel = p.relative(p.resolve(cwd), abs);
  const name = p.isAbsolute(rel) ? abs : rel;
  return p.sep === '\\' ? name.replaceAll('\\', '/') : name;
};

/** The names as they are kept, each once. Throws with a message for you when one cannot be followed. */
export function checkedInputs(cwd, list) {
  const names = (Array.isArray(list) ? list : []).map((x) => String(x ?? '').trim()).filter(Boolean);
  if (names.length > INPUTS_MAX) throw new Error(`Khai báo tối đa ${INPUTS_MAX} tệp ngoài Git`);
  return [...new Set(names.map((s) => {
    if (s.length > 500 || /[\0-\x1f*?"<>|]/.test(s)) throw new Error(`Không theo dõi được "${s.slice(0, 80)}": ghi đường dẫn của một tệp hoặc thư mục, không dùng ký tự thay thế`);
    const name = inputName(cwd, s);
    if (!name || name === '..' || /^(?:\.\.\/)+$/.test(`${name}/`)) throw new Error(`Không theo dõi được "${s}": chọn tệp hoặc thư mục cụ thể, không chọn cả dự án`);
    try { filesOf(resolve(cwd, s)); } catch (e) {
      throw new Error(e.code === 'EFBIG' ? `"${s}" quá lớn để so sánh mỗi lần. Chọn tệp cụ thể hoặc thư mục nhỏ hơn ${FILES_MAX} tệp và 20 MB.` : `Không đọc được "${s}"`);
    }
    return name;
  }))];
}

/** How each input is now: { name: mark }. One that cannot be looked at is never "the same". */
export function markInputs(cfg, cwd, names) {
  if (!names?.length) return {};
  let key;
  try { key = keyOf(cfg); } catch { return Object.fromEntries(names.map((n) => [n, null])); }
  return Object.fromEntries(names.map((n) => { try { return [n, markOf(key, resolve(cwd, n))]; } catch { return [n, null]; } }));
}

/** The names in `now` that are not known to be as they were in `before`. */
export const inputsMoved = (before, now) => Object.keys(now).filter((n) => now[n] === null || before?.[n] !== now[n]);
