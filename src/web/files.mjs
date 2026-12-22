/*
 * File viewer backend: read files inside a chat's project folder only.
 * Paths are resolved against the folder and checked after following links (realpath), so
 * "..", absolute paths elsewhere and junctions pointing out are refused. Secret-looking files
 * (.env, keys, credentials, .git) are never served.
 */
import { createReadStream, existsSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { movedPath } from '../path-map.mjs';

export const SECRET = /^(\.env(\..*)?|\.npmrc|\.pypirc|\.netrc|\.git-credentials|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|credentials(\.json)?|secrets?\.(json|ya?ml|toml)|.*\.(pem|key|pfx|p12|kdbx|keystore|jks))$/i;
const SKIP_DIR = /^(\.git|node_modules|\.venv|venv|__pycache__|\.next|dist|build|\.cache)$/i;

export class FileError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** Absolute, real path of `p` (relative to root, or absolute) if it is inside root. `moved`: where root was before; what was said then has that path. */
export function resolveInside(root, p, moved = null) {
  if (!root) throw new FileError(400, 'Chat này chưa có thư mục dự án');
  let realRoot;
  try { realRoot = realpathSync(root); } catch { throw new FileError(404, 'Không tìm thấy thư mục dự án'); }
  const raw = movedPath(moved, String(p ?? '').trim().replace(/^file:\/\/\/?/i, '').replace(/^["'`]|["'`]$/g, ''));
  const target = raw ? (isAbsolute(raw) ? raw : resolve(realRoot, raw)) : realRoot;
  let real;
  try { real = realpathSync(target); } catch { throw new FileError(404, `Không tìm thấy ${raw || 'thư mục'}`); }
  const rel = relative(realRoot, real);
  if (rel.startsWith('..') || isAbsolute(rel)) throw new FileError(403, 'File này nằm ngoài thư mục dự án của chat');
  const parts = rel ? rel.split(sep) : [];
  if (parts.some((x) => SECRET.test(x) || /^\.git$/i.test(x))) throw new FileError(403, 'Không mở file có thể chứa bí mật (.env, khoá, mật khẩu…)');
  return { root: realRoot, abs: real, rel: parts.join('/') };
}

export const KIND = [
  [/\.(png|jpe?g|gif|webp|bmp|ico|avif|svg)$/i, 'image'],
  [/\.(mp4|webm|mov|m4v|ogv)$/i, 'video'],
  [/\.(mp3|wav|ogg|m4a|flac|aac)$/i, 'audio'],
  [/\.pdf$/i, 'pdf'],
  [/\.html?$/i, 'html'],
  [/\.(md|markdown|mdx)$/i, 'markdown'],
  [/\.(csv|tsv)$/i, 'csv'],
  [/\.(xlsx|xlsm)$/i, 'sheet'],
  [/\.(docx|pptx)$/i, 'office'],
  [/\.(doc|ppt|xls|odt|ods|odp|rtf|zip|rar|7z|exe|msi|dll|bin|iso|psd|ai|fig|sketch)$/i, 'binary'],
];
export const kindOf = (name) => KIND.find(([re]) => re.test(name))?.[1] ?? 'text';

export function describe(root, p, moved = null) {
  const { abs, rel } = resolveInside(root, p, moved);
  const st = statSync(abs);
  if (st.isDirectory()) {
    let entries = [];
    try {
      entries = readdirSync(abs, { withFileTypes: true })
        .filter((d) => !SECRET.test(d.name) && !/^\.git$/i.test(d.name))
        .map((d) => {
          let size = null; let mtime = null;
          try { const s = statSync(resolve(abs, d.name)); size = s.size; mtime = s.mtimeMs; } catch { /* unreadable */ }
          return { name: d.name, dir: d.isDirectory(), size, mtime, heavy: d.isDirectory() && SKIP_DIR.test(d.name) };
        })
        .sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name, 'vi', { numeric: true }))
        .slice(0, 2000);
    } catch { throw new FileError(403, 'Không đọc được thư mục này'); }
    return { dir: true, rel, abs, entries };
  }
  return { dir: false, rel, abs, size: st.size, mtime: st.mtimeMs, kind: kindOf(abs) };
}

const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp',
  '.ico': 'image/x-icon', '.avif': 'image/avif', '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.m4v': 'video/mp4', '.ogv': 'video/ogg',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.flac': 'audio/flac', '.aac': 'audio/aac',
  '.pdf': 'application/pdf', '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
};

/**
 * Stream a file (with Range, for video seeking). Everything is served in a CSP sandbox with an
 * opaque origin, so a previewed page or SVG cannot read acm's page or call its API; PDFs are
 * the exception (Chrome's viewer refuses sandboxed frames) and carry no script of ours.
 */
export function sendFile(req, res, abs) {
  const st = statSync(abs);
  const ext = extname(abs).toLowerCase();
  const type = MIME[ext] ?? 'text/plain; charset=utf-8';
  const csp = ext === '.pdf'
    ? "frame-ancestors 'self'"
    : `sandbox${ext === '.html' || ext === '.htm' ? ' allow-scripts' : ''}; default-src 'self' data: blob: 'unsafe-inline'; connect-src 'none'; frame-ancestors 'self'`;
  const headers = {
    'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer', 'content-security-policy': csp, 'accept-ranges': 'bytes',
  };
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
  if (range && st.size > 0) {
    let start = range[1] ? Number(range[1]) : st.size - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : st.size - 1;
    start = Math.max(0, start); end = Math.min(st.size - 1, end);
    if (start > end) { res.writeHead(416, { 'content-range': `bytes */${st.size}` }).end(); return; }
    res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${st.size}`, 'content-length': end - start + 1 });
    if (req.method === 'HEAD') { res.end(); return; }
    createReadStream(abs, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { ...headers, 'content-length': st.size });
  if (req.method === 'HEAD') { res.end(); return; }
  createReadStream(abs).pipe(res);
}

/**
 * Save a text file inside the project (the viewer's editor). Refuses secrets, binaries and
 * files changed on disk since you opened them (mtime check), so nobody's edits are lost.
 */
export function saveText(root, p, text, { mtime = null, create = false, moved = null } = {}) {
  if (typeof text !== 'string' || text.length > 2 * 1024 * 1024) throw new FileError(413, 'Nội dung quá lớn (trên 2 MB)');
  let abs;
  if (create) {
    const dir = resolveInside(root, dirname(String(p)) === '.' ? '' : dirname(String(p))).abs;
    const name = basename(String(p));
    if (!name || SECRET.test(name) || /[<>:"|?*]/.test(name)) throw new FileError(400, 'Tên file không hợp lệ');
    abs = join(dir, name);
    if (existsSync(abs)) throw new FileError(409, 'File đã có');
  } else {
    abs = resolveInside(root, p, moved).abs;
    const st = statSync(abs);
    if (!st.isFile()) throw new FileError(400, 'Không phải file');
    if (kindOf(abs) !== 'text' && kindOf(abs) !== 'markdown' && kindOf(abs) !== 'csv' && kindOf(abs) !== 'html') throw new FileError(400, 'Chỉ sửa được file chữ');
    if (mtime != null && Math.abs(st.mtimeMs - Number(mtime)) > 1) throw new FileError(409, 'File vừa bị thay đổi ở nơi khác. Tải lại rồi sửa tiếp.');
  }
  writeFileSync(abs, text);
  const st = statSync(abs);
  return { rel: relative(realpathSync(root), abs).split(sep).join('/'), mtime: st.mtimeMs, size: st.size };
}
